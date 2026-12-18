/**
 * Sao lưu & phục hồi đầy đủ từ giao diện.
 *
 * - Mỗi backup mới có JSON CSDL + archive STORAGE_DIR (tệp HSBA, phông, ảnh mặt)
 *   trong BACKUPS_DIR (Docker: ./data/backups trên máy chủ).
 * - Phục hồi CSDL chạy trong MỘT giao dịch; archive storage được kiểm tra trước,
 *   phục hồi trong maintenance và luôn có archive an toàn trước phục hồi.
 * - Backup JSON cũ/tải lên vẫn được đọc tương thích; ảnh khuôn mặt vẫn được dựng
 *   lại từ avatar_data trong CSDL như cơ chế trước đây.
 */
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import * as fs from 'fs';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import type { Readable } from 'stream';
import * as zlib from 'zlib';
import { config } from '../../config/env';
import { DbService } from '../../db/db.service';
import { scheduledJobs, userBiometrics } from '../../db/schema';
import { CacheService } from '../../infra/cache/cache.service';
import { MaintenanceService } from '../../infra/maintenance/maintenance.service';
import { QueueService } from '../../infra/queue/queue.service';
import {
  backupFileName,
  bundleArtifactNames,
  createPortableBundleStream,
  cleanupBackupTemporaryArtifacts,
  cleanupStorageWriteTemporaryArtifacts,
  importPortableBundle,
  manifestFileName,
  pgdumpArtifactName,
  readManifestIfPresent,
  restoreStorageArchive,
  rotateBackups,
  storageArchiveFileName,
  validateStorageArchive,
  verifyBackupBundle,
  writeBackup,
  writeBackupBundle,
  writeJsonAtomically,
  writeStorageArchive,
  type BackupManifestV2,
  type SqlExecutor,
} from './backup-writer';
import {
  cleanPgRestoreMessage,
  computeBackupStatus,
  decryptFileTo,
  encryptStream,
  pgRestoreListCount,
  pgToolsStatus,
  runPgRestore,
  upgradeBundleToV2,
  PgToolError,
} from './backup-v2';
import { spawn } from 'child_process';
import { preflightSchemaCompatibility, validateBackupForRestore } from './backup-validator';
import { AuditService } from '../audit/audit.service';
import { SchedulerService } from '../scheduler/scheduler.service';
import { SettingsService } from '../settings/settings.service';
import type { AccessContext } from '../../common/types/access-context';

/** Tên tệp hợp lệ (chặn đi ra ngoài thư mục sao lưu) */
const FILE_RE = /^qlbs-(?!.*\.manifest\.json$)[A-Za-z0-9._-]+\.json(\.gz)?$/;
/** Bảng không bao giờ ghi đè khi phục hồi: lịch sử migration phải khớp với mã nguồn hiện tại */
const NEVER_RESTORE = new Set(['_qlbs_migrations']);
/** Cụm từ người dùng phải gõ để xác nhận phục hồi */
export const RESTORE_CONFIRM_TEXT = 'PHUC HOI';
/** Khoá cache cần xoá sau khi phục hồi (giữ nguyên phiên đăng nhập và hàng đợi) */
const CACHE_PREFIXES = ['auth:ctx:', 'dashboard:', 'dept:', 'hsba:', 'report:', 'setting:', 'warm:', 'digest:', 'tag:'];
const INSERT_BATCH = 500;
/** Số lần thử phục hồi khi tranh khoá, và thời gian chờ khoá mỗi lần */
const RESTORE_ATTEMPTS = 3;
const LOCK_WAIT_SECONDS = 10;

/** Mã lỗi PostgreSQL (drizzle bọc lỗi gốc trong `cause`) */
function pgErrorCode(err: unknown): string | undefined {
  let e = err as { code?: unknown; cause?: unknown } | undefined;
  for (let i = 0; i < 4 && e; i++) {
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e.code;
    e = e.cause as typeof e;
  }
  return undefined;
}

function pgConstraintName(err: unknown): string | undefined {
  let e = err as { constraint?: unknown; cause?: unknown } | undefined;
  for (let i = 0; i < 5 && e; i++) {
    if (typeof e.constraint === 'string' && e.constraint) return e.constraint;
    e = e.cause as typeof e;
  }
  return undefined;
}

interface BackupFile {
  format?: string;
  version?: number;
  createdAt?: string;
  tables: Record<string, Record<string, unknown>[]>;
  counts?: Record<string, number>;
}

interface ColumnInfo {
  table_name: string;
  column_name: string;
  is_generated: string;
  identity_generation: string | null;
  column_default: string | null;
}

@Injectable()
export class BackupsService {
  private readonly logger = new Logger(BackupsService.name);
  private restoring = false;

  constructor(
    private readonly db: DbService,
    private readonly cache: CacheService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    private readonly scheduler: SchedulerService,
    private readonly maintenance: MaintenanceService,
    private readonly settings: SettingsService,
  ) {}

  private get dir(): string {
    return config.storage.backupsDir;
  }

  /** Đường dẫn tuyệt đối an toàn của một tệp sao lưu */
  private resolve(name: string): string {
    const base = path.basename(String(name ?? ''));
    if (!FILE_RE.test(base)) throw new BadRequestException('Tên tệp sao lưu không hợp lệ');
    const full = path.join(this.dir, base);
    if (!fs.existsSync(full)) throw new NotFoundException(`Không tìm thấy bản sao lưu ${base}`);
    return full;
  }

  /**
   * Giữ inode archive nguồn trong suốt restore. Điều này chặn race rất hẹp với
   * một db.backup đã bắt đầu trước maintenance và đang xoay vòng file gốc.
   * Hard link không tốn thêm dung lượng; copy là phương án dự phòng an toàn.
   */
  private holdStorageArchive(source: string): string {
    const held = path.join(this.dir, `qlbs-restore-source-${Date.now()}-${process.pid}.hold`);
    try {
      fs.linkSync(source, held);
    } catch {
      fs.copyFileSync(source, held);
      fs.chmodSync(held, 0o600);
    }
    return held;
  }

  /* ------------------------------------------------------------------ Danh sách */

  async list() {
    fs.mkdirSync(this.dir, { recursive: true });
    const items = fs
      .readdirSync(this.dir)
      .filter((f) => FILE_RE.test(f))
      .map((f) => {
        const st = fs.statSync(path.join(this.dir, f));
        const storageName = storageArchiveFileName(f);
        const storagePath = path.join(this.dir, storageName);
        const storageSize = fs.existsSync(storagePath) ? fs.statSync(storagePath).size : 0;
        const pgdumpPath = path.join(this.dir, pgdumpArtifactName(f));
        const pgdumpSize = fs.existsSync(pgdumpPath) ? fs.statSync(pgdumpPath).size : 0;
        const manifest = readManifestIfPresent(this.dir, f);
        const verification = manifest?.version === 2 ? (manifest.verification ?? null) : null;
        return {
          name: f,
          // size là bộ đầy đủ để dashboard phản ánh đúng chỗ đĩa, không chỉ JSON CSDL.
          size: st.size + storageSize + pgdumpSize,
          databaseSize: st.size,
          pgdumpSize,
          // v2-pgdump: có phần pg_dump custom-zstd; json: định dạng cũ vẫn phục hồi được
          format: pgdumpSize > 0 && manifest?.version === 2 ? 'v2-pgdump' : 'json',
          verificationStatus: verification?.status ?? null,
          verificationCheckedAt: verification?.checkedAt ?? null,
          storageName: storageSize ? storageName : null,
          storageSize,
          storageIncluded: storageSize > 0,
          createdAt: manifest?.createdAt ?? st.mtime.toISOString(),
          kind: f.includes('truoc-phuc-hoi') ? 'pre-restore' : f.includes('tai-len') ? 'uploaded' : 'normal',
          // Bản cũ (JSON không nén, trước bản vá) chỉ chứa 17 bảng danh mục → không phục hồi được
          legacy: !f.endsWith('.gz'),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const totalSize = items.reduce((s, i) => s + i.size, 0);
    let diskFree: number | null = null;
    try {
      const st = fs.statfsSync(this.dir);
      diskFree = Number(st.bavail) * Number(st.bsize);
    } catch {
      /* statfs không khả dụng */
    }
    const [keepCount, exportRetentionDays, temporaryRetentionHours] = await Promise.all([
      this.settings.backupKeepCount(),
      this.settings.exportRetentionDays(),
      this.settings.backupTemporaryRetentionHours(),
    ]);
    return {
      dir: this.dir,
      items,
      total: items.length,
      totalSize,
      diskFree,
      restoring: this.restoring,
      retention: { keepCount, exportRetentionDays, temporaryRetentionHours },
    };
  }

  /* ------------------------------------------------------------ Đọc nội dung */

  private async load(full: string): Promise<BackupFile> {
    const raw = fs.readFileSync(full);
    let text: string;
    try {
      text = (full.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString('utf8');
    } catch {
      throw new BadRequestException('Tệp sao lưu bị hỏng (không giải nén được)');
    }
    let data: BackupFile;
    try {
      data = JSON.parse(text) as BackupFile;
    } catch {
      throw new BadRequestException('Tệp sao lưu bị hỏng (JSON không hợp lệ)');
    }
    if (!data || typeof data !== 'object' || !data.tables || typeof data.tables !== 'object') {
      throw new BadRequestException('Tệp không phải bản sao lưu QLBS');
    }
    return data;
  }

  /** Thông tin chi tiết một bản sao lưu: thời điểm, số dòng từng bảng, có phục hồi được không */
  async detail(name: string) {
    const full = this.resolve(name);
    const base = path.basename(full);
    const manifest = readManifestIfPresent(this.dir, base);
    const storageName = storageArchiveFileName(base);
    const storagePath = path.join(this.dir, storageName);
    const storageSize = fs.existsSync(storagePath) ? fs.statSync(storagePath).size : 0;
    const pgdumpPath = path.join(this.dir, pgdumpArtifactName(base));
    const pgdumpSize = fs.existsSync(pgdumpPath) ? fs.statSync(pgdumpPath).size : 0;
    const isV2 = manifest?.version === 2 && pgdumpSize > 0;
    // Bundle v2: counts nằm trong manifest nên không phải nạp toàn bộ JSON vào RAM để xem chi tiết.
    let counts: Record<string, number>;
    let createdAt: string;
    let version: number;
    let check: { ok: boolean; reason?: string };
    if (isV2 && manifest.database.counts) {
      counts = manifest.database.counts;
      createdAt = manifest.createdAt;
      version = 2;
      check = { ok: true };
    } else {
      const data = await this.load(full);
      counts = {};
      for (const [t, rows] of Object.entries(data.tables)) counts[t] = Array.isArray(rows) ? rows.length : 0;
      createdAt = data.createdAt ?? fs.statSync(full).mtime.toISOString();
      version = data.version ?? 1;
      check = isV2 ? { ok: true } : this.restorable(data);
    }
    return {
      name: base,
      size: fs.statSync(full).size + storageSize + pgdumpSize,
      databaseSize: fs.statSync(full).size,
      pgdumpSize,
      format: isV2 ? 'v2-pgdump' : 'json',
      createdAt,
      version,
      tables: Object.keys(counts).length,
      totalRows: Object.values(counts).reduce((sum, n) => sum + n, 0),
      counts,
      migrations: manifest?.version === 2 ? manifest.schema.migrations : undefined,
      verification: manifest?.version === 2 ? (manifest.verification ?? null) : null,
      storage: {
        included: storageSize > 0,
        // Chỉ bộ có manifest SHA-256 mới được đóng/tải một-file và nhập lại qua giao diện.
        portable: storageSize > 0 && fs.existsSync(path.join(this.dir, manifestFileName(base))),
        fileName: storageSize ? storageName : null,
        size: storageSize,
      },
      restorable: check.ok,
      reason: check.reason,
    };
  }

  /**
   * Trạng thái sao lưu cho trang quản trị: bản gần nhất, dung lượng, định dạng,
   * kết quả kiểm chứng, cảnh báo quá hạn (chống hỏng âm thầm kiểu GitLab 2017).
   */
  async status() {
    const list = await this.list();
    const latestItem = list.items.find((item) => item.kind !== 'pre-restore' && !item.legacy) ?? null;
    const status = computeBackupStatus({
      latest: latestItem
        ? {
            name: latestItem.name,
            createdAt: latestItem.createdAt,
            size: latestItem.size,
            format: latestItem.format,
            verificationStatus: latestItem.verificationStatus,
            verificationCheckedAt: latestItem.verificationCheckedAt,
          }
        : null,
      total: list.total,
      totalSize: list.totalSize,
      diskFree: list.diskFree,
      overdueHours: config.backup.overdueHours,
    });
    return {
      ...status,
      encryptionConfigured: Boolean(config.backup.encryptionKey),
      pgTools: pgToolsStatus(),
      restoring: this.restoring,
    };
  }

  /** Kiểm chứng toàn vẹn một bộ: SHA-256 từng phần + pg_restore --list; ghi kết quả vào manifest v2. */
  async verify(name: string, user: AccessContext) {
    const full = this.resolve(name);
    const base = path.basename(full);
    if (!fs.existsSync(path.join(this.dir, manifestFileName(base)))) {
      throw new BadRequestException('Bản sao lưu định dạng cũ không có manifest SHA-256 nên không kiểm chứng được. Hãy tạo bản sao lưu mới.');
    }
    const checkedAt = new Date().toISOString();
    try {
      const manifest = await verifyBackupBundle(this.dir, base);
      let detail = 'SHA-256 khớp mọi thành phần';
      if (manifest.version === 2) {
        const tocEntries = await pgRestoreListCount(config.database.url, path.join(this.dir, manifest.pgdump.fileName));
        detail += `; mục lục pg_dump đọc được (${tocEntries} đối tượng)`;
        const updated: BackupManifestV2 = {
          ...manifest,
          verification: { status: 'ok', checkedAt, method: 'SHA-256 từng phần + pg_restore --list', detail },
        };
        writeJsonAtomically(path.join(this.dir, manifestFileName(base)), updated);
      }
      await this.audit.log({
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        action: 'VERIFY',
        module: 'BACKUP',
        entity: 'backup_file',
        entityId: base,
        description: `Kiểm chứng toàn vẹn bộ sao lưu ${base}: đạt (${detail})`,
      });
      return { message: `Kiểm chứng đạt: ${detail}`, status: 'ok' as const, checkedAt, detail };
    } catch (error) {
      const manifest = readManifestIfPresent(this.dir, base);
      if (manifest?.version === 2) {
        writeJsonAtomically(path.join(this.dir, manifestFileName(base)), {
          ...manifest,
          verification: {
            status: 'failed',
            checkedAt,
            method: 'SHA-256 từng phần + pg_restore --list',
            detail: error instanceof Error ? error.message : 'Kiểm chứng thất bại',
          },
        } satisfies BackupManifestV2);
      }
      await this.audit.log({
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        action: 'VERIFY',
        module: 'BACKUP',
        entity: 'backup_file',
        entityId: base,
        description: `Kiểm chứng toàn vẹn bộ sao lưu ${base}: THẤT BẠI`,
      });
      throw new BadRequestException(
        `Kiểm chứng thất bại: ${error instanceof Error ? error.message : 'bộ sao lưu có thể bị hỏng'}. Đừng dùng bản này để phục hồi; hãy tạo bản sao lưu mới.`,
      );
    }
  }

  private restorable(data: BackupFile): { ok: boolean; reason?: string } {
    if ((data.version ?? 1) < 2 || data.format !== 'qlbs-backup') {
      return {
        ok: false,
        reason:
          'Bản sao lưu theo định dạng cũ chỉ gồm 17 bảng danh mục (thiếu phiếu HSBA, chữ ký, nhật ký…) — phục hồi sẽ làm mất dữ liệu nên bị chặn.',
      };
    }
    for (const must of ['users', 'roles', 'permissions']) {
      if (!Array.isArray(data.tables[must]) || data.tables[must].length === 0) {
        return { ok: false, reason: `Bản sao lưu thiếu dữ liệu bảng ${must}` };
      }
    }
    return { ok: true };
  }

  download(name: string): { stream: fs.ReadStream; fileName: string; size: number } {
    const full = this.resolve(name);
    return { stream: fs.createReadStream(full), fileName: path.basename(full), size: fs.statSync(full).size };
  }

  downloadStorage(name: string): { stream: fs.ReadStream; fileName: string; size: number } {
    const full = this.resolve(name);
    const storageName = storageArchiveFileName(path.basename(full));
    const storagePath = path.join(this.dir, storageName);
    if (!fs.existsSync(storagePath)) throw new NotFoundException('Bản sao lưu này chưa có gói tệp lưu trữ đi kèm');
    return { stream: fs.createReadStream(storagePath), fileName: storageName, size: fs.statSync(storagePath).size };
  }

  /**
   * Một file di động tự đủ để cất ngoài máy chủ và nhập lại đầy đủ sau này.
   * Khi cấu hình BACKUP_ENCRYPTION_KEY, file xuất ra được mã hoá AES-256-GCM
   * (.bundle.tar.gz.enc); máy nhập lại phải cấu hình cùng khoá.
   */
  async downloadPortableBundle(name: string): Promise<{ stream: Readable; fileName: string }> {
    const full = this.resolve(name);
    try {
      await verifyBackupBundle(this.dir, path.basename(full));
      const bundle = createPortableBundleStream(this.dir, path.basename(full));
      if (config.backup.encryptionKey) {
        return { stream: encryptStream(bundle.stream, config.backup.encryptionKey), fileName: `${bundle.fileName}.enc` };
      }
      return bundle;
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Không thể đóng gói bộ backup');
    }
  }

  /* ------------------------------------------------------------ Tạo / xoá / tải lên */

  /** Tìm tác vụ định kỳ dùng hàm db.backup để ghi chung lịch sử chạy */
  private async backupJob() {
    const [job] = await this.db.db.select().from(scheduledJobs).where(eq(scheduledJobs.handler, 'db.backup')).limit(1);
    return job;
  }

  async create(user: AccessContext, label?: string) {
    const job = await this.backupJob();
    const payload = { ...((job?.payload as Record<string, unknown> | null) ?? {}), ...(label ? { label } : {}) };
    const result = await this.queue.runNow('db.backup', payload, user.id, {
      jobId: job?.id,
      jobCode: job?.code ?? 'BACKUP_THU_CONG',
    });
    return result as { message: string; fileName: string; size: number };
  }

  /** Chạy ngay chính sách retention đã cấu hình, không tạo thêm backup và không đụng uploads. */
  async cleanup(user: AccessContext) {
    const [keep, temporaryHours] = await Promise.all([
      this.settings.backupKeepCount(),
      this.settings.backupTemporaryRetentionHours(),
    ]);
    const removed = rotateBackups(this.dir, keep);
    const temporary = cleanupBackupTemporaryArtifacts(this.dir, temporaryHours * 3_600_000);
    const storageTemporary = cleanupStorageWriteTemporaryArtifacts(config.storage.dir, temporaryHours * 3_600_000);
    const message = `Đã áp dụng chính sách lưu trữ: giữ ${keep} bộ backup mới nhất, xoá ${removed.length} bộ cũ và ${temporary.removed + storageTemporary.removed} tệp dở dang có marker QLBS.`;
    await this.audit.log({
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      action: 'CLEANUP',
      module: 'BACKUP',
      entity: 'backup_retention',
      entityId: String(keep),
      description: message,
      afterData: {
        keep,
        removed,
        temporaryRemoved: temporary.removed,
        temporaryFreedBytes: temporary.freedBytes,
        storageTemporaryRemoved: storageTemporary.removed,
        storageTemporaryFreedBytes: storageTemporary.freedBytes,
      },
    });
    return { message, keep, removed, temporary, storageTemporary };
  }

  remove(name: string, user: AccessContext) {
    const full = this.resolve(name);
    const base = path.basename(full);
    for (const artifact of bundleArtifactNames(base)) fs.rmSync(path.join(this.dir, artifact), { force: true });
    void this.audit.log({
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      action: 'DELETE',
      module: 'BACKUP',
      entity: 'backup_file',
      entityId: base,
      description: `Xoá bộ sao lưu ${base} (CSDL và tệp lưu trữ đi kèm nếu có)`,
    });
    return { message: `Đã xoá bộ sao lưu ${base}` };
  }

  /** Nhận tệp sao lưu tải lên (luồng nhị phân thô), kiểm tra hợp lệ rồi lưu vào thư mục sao lưu */
  async upload(stream: Readable, originalName: string, user: AccessContext) {
    fs.mkdirSync(this.dir, { recursive: true });
    const lower = String(originalName ?? '').toLowerCase();
    if (!lower.endsWith('.json.gz') && !lower.endsWith('.json')) {
      throw new BadRequestException('Chỉ nhận tệp .json.gz (hoặc .json) do QLBS tạo ra');
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const tmp = path.join(this.dir, `.upload-${stamp}.partial`);
    const maxBytes = 1024 * 1024 * 1024; // 1 GB
    let received = 0;
    stream.on('data', (chunk: Buffer) => {
      received += chunk.length;
      if (received > maxBytes) stream.destroy(new Error('Tệp vượt quá 1 GB'));
    });
    try {
      await pipeline(stream, fs.createWriteStream(tmp));
      if (received === 0) throw new BadRequestException('Tệp rỗng');
      // Chuẩn hoá: luôn lưu dạng .json.gz
      const isGzip = (() => {
        const fd = fs.openSync(tmp, 'r');
        const b = Buffer.alloc(2);
        fs.readSync(fd, b, 0, 2, 0);
        fs.closeSync(fd);
        return b[0] === 0x1f && b[1] === 0x8b;
      })();
      const finalName = `qlbs-${stamp}-tai-len.json.gz`;
      const finalPath = path.join(this.dir, finalName);
      if (isGzip) fs.renameSync(tmp, finalPath);
      else {
        await pipeline(fs.createReadStream(tmp), zlib.createGzip({ level: 6 }), fs.createWriteStream(finalPath));
        fs.rmSync(tmp, { force: true });
      }
      let info;
      try {
        info = await this.detail(finalName);
      } catch (err) {
        fs.rmSync(finalPath, { force: true });
        throw err;
      }
      void this.audit.log({
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        action: 'UPLOAD',
        module: 'BACKUP',
        entity: 'backup_file',
        entityId: finalName,
        description: `Tải lên bản sao lưu ${originalName} → ${finalName}`,
      });
      return { message: `Đã tải lên ${originalName}`, ...info };
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }

  /**
   * Nhập một gói .bundle.tar.gz do nút “Tải bộ đầy đủ” tạo. Khác với JSON cũ,
   * endpoint này bắt buộc manifest SHA-256 cho cả CSDL và storage trước khi nhận.
   */
  async uploadPortableBundle(stream: Readable, originalName: string, user: AccessContext) {
    fs.mkdirSync(this.dir, { recursive: true });
    const lowerName = String(originalName ?? '').toLowerCase();
    const encrypted = lowerName.endsWith('.bundle.tar.gz.enc');
    if (!encrypted && !lowerName.endsWith('.bundle.tar.gz')) {
      throw new BadRequestException('Chỉ nhận tệp .bundle.tar.gz (hoặc bản đã mã hoá .bundle.tar.gz.enc) được tải từ QLBS');
    }
    if (encrypted && !config.backup.encryptionKey) {
      throw new BadRequestException(
        'Tệp bundle đã mã hoá nhưng máy này chưa cấu hình BACKUP_ENCRYPTION_KEY. Hãy cấu hình cùng khoá với máy đã tạo tệp rồi tải lên lại.',
      );
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const temporary = path.join(this.dir, `.upload-${stamp}.bundle.partial`);
    const maxBytes = 20 * 1024 * 1024 * 1024; // 20 GiB: gói có thể chứa toàn bộ tệp HSBA.
    let received = 0;
    stream.on('data', (chunk: Buffer) => {
      received += chunk.length;
      if (received > maxBytes) stream.destroy(new Error('Gói backup vượt quá 20 GiB'));
    });
    const finalName = backupFileName('tai-len-day-du');
    const decrypted = `${temporary}.decrypted`;
    try {
      await pipeline(stream, fs.createWriteStream(temporary, { mode: 0o600 }));
      if (received === 0) throw new BadRequestException('Tệp rỗng');
      let bundlePath = temporary;
      if (encrypted) {
        try {
          await decryptFileTo(temporary, decrypted, config.backup.encryptionKey);
        } catch (error) {
          throw new BadRequestException(error instanceof Error ? error.message : 'Không giải mã được bundle');
        }
        bundlePath = decrypted;
      }
      try {
        await importPortableBundle(bundlePath, this.dir, finalName);
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Gói backup không hợp lệ');
      }
      let info;
      try {
        info = await this.detail(finalName);
      } catch (error) {
        for (const artifact of bundleArtifactNames(finalName)) fs.rmSync(path.join(this.dir, artifact), { force: true });
        throw error;
      }
      void this.audit.log({
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        action: 'UPLOAD',
        module: 'BACKUP',
        entity: 'backup_bundle',
        entityId: finalName,
        description: `Tải lên bộ backup đầy đủ ${originalName} → ${finalName}`,
      });
      return { message: `Đã tải lên và kiểm tra bộ backup đầy đủ ${originalName}`, ...info };
    } finally {
      fs.rmSync(temporary, { force: true });
      fs.rmSync(decrypted, { force: true });
    }
  }

  /* ------------------------------------------------------------------ Phục hồi */

  async restore(name: string, confirm: string, user: AccessContext, meta: { ip?: string; userAgent?: string }) {
    if (String(confirm ?? '').trim().toUpperCase() !== RESTORE_CONFIRM_TEXT) {
      throw new BadRequestException(`Hãy gõ đúng "${RESTORE_CONFIRM_TEXT}" để xác nhận phục hồi`);
    }
    if (this.restoring || this.maintenance.current()) {
      throw new ConflictException('Đang có một lần phục hồi khác chạy, vui lòng đợi');
    }
    const full = this.resolve(name);
    // Bundle v2 (có phần pg_dump): phục hồi streaming bằng pg_restore.
    // Bundle cũ JSON.gz đi đường phục hồi cũ nguyên trạng ở dưới.
    const manifest = readManifestIfPresent(this.dir, path.basename(full));
    if (manifest?.version === 2 && fs.existsSync(path.join(this.dir, manifest.pgdump.fileName))) {
      return this.restoreV2(full, manifest, user, meta);
    }
    this.restoring = true;
    const started = Date.now();
    let heldStorageArchive: string | null = null;
    try {
      // 1) Đọc & kiểm tra bản sao lưu vào bộ nhớ trước (tệp có thể bị xoay vòng xoá sau đó)
      const data = await this.load(full);
      const check = this.restorable(data);
      if (!check.ok) throw new BadRequestException(check.reason);
      // Preflight schema TRƯỚC khi bật bảo trì/khoá bảng: báo rõ điểm lệch
      // (ràng buộc cũ còn sót, phiên bản migration hai máy khác nhau) thay vì
      // để phục hồi chạy dở rồi lỗi giữa chừng với thông báo khó hiểu.
      await this.preflightRestore(data);
      // Backup từ phiên bản mới có archive toàn bộ uploads. Bản cũ vẫn phục hồi
      // như trước (dữ liệu khuôn mặt nằm trong DB và được dựng lại ở bước cuối).
      const sourceName = path.basename(full);
      const sourceStoragePath = path.join(this.dir, storageArchiveFileName(sourceName));
      const hasStorageArchive = fs.existsSync(sourceStoragePath);
      if (hasStorageArchive) {
        // Bundle mới phải qua SHA-256; backup legacy/pre-restore chưa có manifest vẫn được
        // hỗ trợ để không cắt đường khôi phục, nhưng archive luôn được kiểm tra an toàn.
        if (fs.existsSync(path.join(this.dir, manifestFileName(sourceName)))) {
          await verifyBackupBundle(this.dir, sourceName);
        }
        await validateStorageArchive(sourceStoragePath);
        heldStorageArchive = this.holdStorageArchive(sourceStoragePath);
        await validateStorageArchive(heldStorageArchive);
      }

      // 2) Bật bảo trì: yêu cầu mới của người khác nhận 503 "đang phục hồi" thay vì treo/ghi mất.
      //    Chờ các thao tác ghi đang xử lý dở hoàn tất (tối đa 10 giây).
      await this.maintenance.start(
        'restore',
        'Hệ thống đang phục hồi dữ liệu từ bản sao lưu — thao tác tạm dừng trong ít phút. Trang sẽ tự tải lại khi xong.',
        user.fullName || user.username,
      );
      const stillRunning = await this.maintenance.drain(10_000);
      if (stillRunning > 0) this.logger.warn(`Còn ${stillRunning} yêu cầu ghi chưa xong sau 10 giây — tiếp tục, khoá bảng sẽ chờ chúng`);

      // 3) Phục hồi — tự thử lại khi tranh khoá (deadlock / hết thời gian chờ khoá)
      const safetyName = backupFileName('truoc-phuc-hoi');
      const safetyPath = path.join(this.dir, safetyName);
      const safetyStoragePath = path.join(this.dir, storageArchiveFileName(safetyName));
      // Khi phục hồi bộ đầy đủ, chụp trước cả STORAGE_DIR để không mất tệp HSBA/
      // ảnh nếu xảy ra lỗi copy filesystem sau khi CSDL đã khôi phục.
      if (hasStorageArchive) await writeStorageArchive(config.storage.dir, safetyStoragePath);
      let summary: Awaited<ReturnType<BackupsService['applyRestore']>> | undefined;
      for (let attempt = 1; ; attempt++) {
        try {
          summary = await this.applyRestore(data, safetyPath);
          break;
        } catch (err) {
          // Giao dịch đã quay lui → dữ liệu hiện tại còn nguyên, bản an toàn dở dang không cần giữ
          fs.rmSync(safetyPath, { force: true });
          fs.rmSync(safetyStoragePath, { force: true });
          const code = pgErrorCode(err);
          const retryable = code === '40P01' || code === '55P03' || code === '40001';
          // Deadlock: thử lại tối đa 3 lần. Hết giờ chờ khoá (có truy vấn chạy lâu): chỉ thử thêm
          // 1 lần — tránh khoá hệ thống quá lâu với người dùng khác.
          const maxAttempts = code === '55P03' ? 2 : RESTORE_ATTEMPTS;
          if (retryable && attempt < maxAttempts) {
            this.logger.warn(`Phục hồi lần ${attempt} gặp tranh khoá (${code}) — thử lại`);
            await new Promise((r) => setTimeout(r, 1500 * attempt));
            continue;
          }
          if (retryable) {
            throw new ServiceUnavailableException(
              'Hệ thống đang bận: có thao tác chạy lâu (ví dụ báo cáo lớn) đang giữ dữ liệu. Dữ liệu CHƯA thay đổi — vui lòng thử lại sau ít phút.',
            );
          }
          // Lỗi dữ liệu/ràng buộc: trả thông báo sạch (chỉ mã + tên ràng buộc),
          // không lộ câu SQL/tham số/dữ liệu bản ghi ra giao diện. Chi tiết ở nhật ký.
          const constraint = pgConstraintName(err);
          this.logger.error(
            `Phục hồi thất bại (${code ?? 'không rõ mã'}${constraint ? `, ràng buộc ${constraint}` : ''}): dữ liệu hiện tại giữ nguyên nhờ giao dịch quay lui`,
          );
          throw new BadRequestException(
            `Phục hồi không thành công: dữ liệu trong bản sao lưu vi phạm ràng buộc của cơ sở dữ liệu máy đích` +
              `${constraint ? ` (${constraint})` : ''}. Dữ liệu hiện tại giữ nguyên. ` +
              'Hãy kiểm tra hai máy có cùng phiên bản/cấu trúc không rồi thử lại; chi tiết nằm trong nhật ký máy chủ.',
          );
        }
      }

      // 4) Với backup v3, phục hồi đúng snapshot STORAGE_DIR (tệp HSBA, fonts,
      // ảnh). Nếu lỗi copy, thử trả lại storage trước phục hồi từ archive an toàn.
      let storageRestored = false;
      if (hasStorageArchive) {
        try {
          await restoreStorageArchive(heldStorageArchive!, config.storage.dir);
          storageRestored = true;
        } catch (err) {
          this.logger.error(`Không thể phục hồi STORAGE_DIR từ ${path.basename(sourceStoragePath)}: ${err instanceof Error ? err.message : String(err)}`);
          let storageRolledBack = false;
          let databaseRolledBack = false;
          try {
            await restoreStorageArchive(safetyStoragePath, config.storage.dir);
            storageRolledBack = true;
            this.logger.error('Đã trả lại STORAGE_DIR trước phục hồi từ bản an toàn.');
          } catch (rollbackErr) {
            this.logger.error(`Không thể trả STORAGE_DIR an toàn: ${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}`);
          }
          try {
            // applyRestore không cần chụp thêm snapshot: safetyPath chính là trạng thái
            // trước restore, vẫn còn nguyên và maintenance vẫn đang chặn mọi ghi mới.
            await this.applyRestore(await this.load(safetyPath));
            databaseRolledBack = true;
            await this.scheduler.syncSchedules().catch((syncErr: Error) => this.logger.warn(`Không đồng bộ được lịch sau rollback: ${syncErr.message}`));
            this.logger.error('Đã trả lại CSDL trước phục hồi từ bản an toàn.');
          } catch (rollbackErr) {
            this.logger.error(`Không thể trả CSDL an toàn: ${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}`);
          }
          throw new ServiceUnavailableException(
            storageRolledBack && databaseRolledBack
              ? 'Không thể thay thế kho tệp từ backup; CSDL và kho tệp đã được trả lại trạng thái trước phục hồi. Hãy kiểm tra dung lượng/nhật ký rồi thử lại.'
              : 'Không thể thay thế kho tệp và rollback chưa hoàn tất. Không thực hiện thao tác mới; hãy liên hệ quản trị viên để phục hồi lại từ bản an toàn.',
          );
        }
      }

      await this.afterRestore();

      // Xoay vòng theo cấu hình chung; không bao giờ xoá bản an toàn vừa tạo.
      const keep = await this.settings.backupKeepCount();
      rotateBackups(this.dir, keep, [safetyName]);

      const durationMs = Date.now() - started;
      const message = `Đã phục hồi ${summary.tables} bảng · ${summary.rows.toLocaleString('vi-VN')} dòng${storageRestored ? ' · toàn bộ tệp lưu trữ đi kèm' : ' · ảnh khuôn mặt từ CSDL'} từ ${path.basename(full)} (${(durationMs / 1000).toFixed(1)}s). Bản an toàn trước phục hồi: ${safetyName}`;
      this.logger.warn(message);
      await this.audit.log({
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        action: 'RESTORE',
        module: 'BACKUP',
        entity: 'database',
        entityId: path.basename(full),
        description: message,
        afterData: { counts: summary.counts, skipped: summary.skipped, emptied: summary.emptied, storageRestored },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return { message, durationMs, safetyBackup: safetyName, storageRestored, ...summary };
    } finally {
      if (heldStorageArchive) fs.rmSync(heldStorageArchive, { force: true });
      this.restoring = false;
      await this.maintenance.end();
    }
  }

  /** Sau phục hồi (cả hai đường): xoá cache nghiệp vụ, dựng lại ảnh khuôn mặt, đồng bộ lịch. */
  private async afterRestore(): Promise<void> {
    for (const p of CACHE_PREFIXES) await this.cache.delByPrefix(p).catch(() => 0);
    try {
      const bios = await this.db.db
        .select({ userId: userBiometrics.userId, avatarData: userBiometrics.avatarData })
        .from(userBiometrics);
      const facesDir = path.join(config.storage.dir, 'faces');
      fs.mkdirSync(facesDir, { recursive: true });
      let restoredAvatars = 0;
      for (const b of bios) {
        if (b.avatarData) {
          let raw = b.avatarData;
          if (raw.includes(',')) raw = raw.split(',')[1];
          if (raw) {
            fs.writeFileSync(path.join(facesDir, `user_${b.userId}_avatar.jpg`), Buffer.from(raw, 'base64'));
            restoredAvatars++;
          }
        }
      }
      if (restoredAvatars > 0) {
        this.logger.log(`Đã tự động khôi phục ${restoredAvatars} tệp ảnh chân dung sinh trắc học ra đĩa.`);
      }
    } catch (err) {
      this.logger.warn(`Lỗi khôi phục tệp ảnh sinh trắc học ra đĩa sau khi phục hồi: ${err}`);
    }
    await this.scheduler.syncSchedules().catch((err: Error) => this.logger.warn(`Đồng bộ lịch tác vụ: ${err.message}`));
  }

  /** Migration đang áp dụng trên máy đích (rỗng nếu chưa có bảng lịch sử). */
  private async appliedMigrations(): Promise<string[]> {
    try {
      const res = (await this.db.db.execute(sql.raw('select name from "_qlbs_migrations" order by name'))) as {
        rows?: { name: string }[];
      };
      return (res.rows ?? []).map((row) => row.name);
    } catch {
      return [];
    }
  }

  /**
   * Phục hồi bundle v2 bằng pg_restore streaming (không nạp RAM):
   * kiểm chứng SHA-256 + preflight schema trước bảo trì, chụp bản an toàn
   * đầy đủ (JSON + pg_dump + storage) trước khi ghi, pg_restore trong một
   * giao dịch nên lỗi là quay lui toàn bộ. Bản sao lưu cũ hơn máy đích thì
   * chạy lại migration còn thiếu ngay sau phục hồi để schema khớp mã nguồn.
   */
  private async restoreV2(
    full: string,
    manifest: BackupManifestV2,
    user: AccessContext,
    meta: { ip?: string; userAgent?: string },
  ) {
    const sourceName = path.basename(full);
    this.restoring = true;
    const started = Date.now();
    let heldStorageArchive: string | null = null;
    let heldDump: string | null = null;
    try {
      try {
        await verifyBackupBundle(this.dir, sourceName);
      } catch (error) {
        throw new BadRequestException(
          `Chưa thể phục hồi: ${error instanceof Error ? error.message : 'bộ sao lưu không toàn vẹn'}. Dữ liệu hiện tại chưa thay đổi. Hãy chọn bản khác hoặc tạo bản sao lưu mới.`,
        );
      }
      const appliedBefore = await this.appliedMigrations();
      await this.preflightRestore({ tables: {} }, manifest.schema.migrations);
      const sourceStoragePath = path.join(this.dir, storageArchiveFileName(sourceName));
      const hasStorageArchive = fs.existsSync(sourceStoragePath);
      if (hasStorageArchive) {
        await validateStorageArchive(sourceStoragePath);
        heldStorageArchive = this.holdStorageArchive(sourceStoragePath);
        await validateStorageArchive(heldStorageArchive);
      }
      const dumpPath = path.join(this.dir, manifest.pgdump.fileName);
      // Giữ inode pg_dump nguồn như archive storage, tránh xoay vòng xoá giữa chừng.
      heldDump = this.holdStorageArchive(dumpPath);
      try {
        await pgRestoreListCount(config.database.url, heldDump);
      } catch (error) {
        fs.rmSync(heldDump, { force: true });
        heldDump = null;
        this.logger.error(`pg_restore --list không đọc được ${manifest.pgdump.fileName}: ${error instanceof PgToolError ? error.stderr.slice(0, 500) : String(error)}`);
        throw new BadRequestException(
          'Chưa thể phục hồi: phần pg_dump của bản sao lưu bị hỏng hoặc thuộc phiên bản PostgreSQL không tương thích. Dữ liệu hiện tại chưa thay đổi. Hãy chọn bản sao lưu khác.',
        );
      }

      await this.maintenance.start(
        'restore',
        'Hệ thống đang phục hồi dữ liệu từ bản sao lưu — thao tác tạm dừng trong ít phút. Trang sẽ tự tải lại khi xong.',
        user.fullName || user.username,
      );
      const stillRunning = await this.maintenance.drain(10_000);
      if (stillRunning > 0) this.logger.warn(`Còn ${stillRunning} yêu cầu ghi chưa xong sau 10 giây — tiếp tục phục hồi v2`);

      // Bản an toàn đầy đủ trước phục hồi (hiện trong danh sách, phục hồi lại được bằng cả hai đường).
      const safetyName = backupFileName('truoc-phuc-hoi');
      const safetyStoragePath = path.join(this.dir, storageArchiveFileName(safetyName));
      try {
        const safety = await this.db.db.transaction(
          async (tx) => {
            const exec = tx as unknown as SqlExecutor;
            const snapRes = (await exec.execute(sql.raw('select pg_export_snapshot() as snapshot, version() as version'))) as {
              rows?: { snapshot: string; version: string }[];
            };
            const created = await writeBackupBundle(exec, {
              backupsDir: this.dir,
              storageDir: config.storage.dir,
              fileName: safetyName,
            });
            await upgradeBundleToV2({
              backupsDir: this.dir,
              fileName: safetyName,
              databaseUrl: config.database.url,
              snapshot: snapRes.rows?.[0]?.snapshot,
              migrations: appliedBefore,
              postgresVersion: snapRes.rows?.[0]?.version,
              counts: created.database.counts,
              totalRows: created.database.totalRows,
            });
            return created;
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
        this.logger.log(`Bản an toàn trước phục hồi v2: ${safetyName} (${safety.database.totalRows} dòng)`);
      } catch (error) {
        for (const artifact of bundleArtifactNames(safetyName)) fs.rmSync(path.join(this.dir, artifact), { force: true });
        fs.rmSync(heldDump, { force: true });
        heldDump = null;
        this.logger.error(`Không tạo được bản an toàn trước phục hồi: ${error instanceof PgToolError ? error.stderr.slice(0, 500) : String(error)}`);
        throw new ServiceUnavailableException(
          'Chưa thể phục hồi vì không tạo được bản sao lưu an toàn của dữ liệu hiện tại. Dữ liệu chưa thay đổi — hãy kiểm tra dung lượng đĩa/nhật ký rồi thử lại.',
        );
      }

      try {
        await runPgRestore(config.database.url, heldDump!);
      } catch (error) {
        this.logger.error(
          `pg_restore thất bại, giao dịch đã quay lui: ${error instanceof PgToolError ? error.stderr.slice(0, 1000) : String(error)}`,
        );
        throw new BadRequestException(cleanPgRestoreMessage(error));
      } finally {
        fs.rmSync(heldDump, { force: true });
        heldDump = null;
      }

      // Bản sao lưu cũ hơn máy đích: schema vừa bị đưa về cũ, chạy migration còn
      // thiếu ngay để khớp mã nguồn đang chạy (không đợi khởi động lại API).
      const missingMigrations = appliedBefore.filter((name) => !manifest.schema.migrations.includes(name));
      let migrationNote = '';
      if (missingMigrations.length) {
        const migrated = await this.runMigrations();
        migrationNote = migrated
          ? ` Đã chạy lại ${missingMigrations.length} migration còn thiếu để schema khớp phiên bản hiện tại.`
          : ` Lưu ý: chưa chạy được ${missingMigrations.length} migration còn thiếu — hãy khởi động lại API (hoặc chạy cập nhật) ngay để schema khớp mã nguồn.`;
        if (!migrated) this.logger.error(`Chạy migration sau phục hồi v2 thất bại: ${missingMigrations.join(', ')}`);
      }

      let storageRestored = false;
      if (hasStorageArchive) {
        try {
          await restoreStorageArchive(heldStorageArchive!, config.storage.dir);
          storageRestored = true;
        } catch (err) {
          this.logger.error(`Không thể phục hồi STORAGE_DIR từ ${sourceName}: ${err instanceof Error ? err.message : String(err)}`);
          let storageRolledBack = false;
          let databaseRolledBack = false;
          try {
            await restoreStorageArchive(safetyStoragePath, config.storage.dir);
            storageRolledBack = true;
          } catch (rollbackErr) {
            this.logger.error(`Không thể trả STORAGE_DIR an toàn: ${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}`);
          }
          try {
            await runPgRestore(config.database.url, path.join(this.dir, pgdumpArtifactName(safetyName)));
            databaseRolledBack = true;
          } catch (rollbackErr) {
            this.logger.error(`Không thể trả CSDL an toàn: ${rollbackErr instanceof PgToolError ? rollbackErr.stderr.slice(0, 500) : String(rollbackErr)}`);
          }
          throw new ServiceUnavailableException(
            storageRolledBack && databaseRolledBack
              ? 'Không thể thay thế kho tệp từ backup; CSDL và kho tệp đã được trả lại trạng thái trước phục hồi. Hãy kiểm tra dung lượng/nhật ký rồi thử lại.'
              : 'Không thể thay thế kho tệp và rollback chưa hoàn tất. Không thực hiện thao tác mới; hãy liên hệ quản trị viên để phục hồi lại từ bản an toàn.',
          );
        }
      }

      await this.afterRestore();
      const keep = await this.settings.backupKeepCount();
      rotateBackups(this.dir, keep, [safetyName]);

      const counts = manifest.database.counts ?? {};
      const tables = Object.values(counts).filter((n) => n > 0).length;
      const rows = manifest.database.totalRows;
      const durationMs = Date.now() - started;
      const message =
        `Đã phục hồi ${tables} bảng · ${rows.toLocaleString('vi-VN')} dòng${storageRestored ? ' · toàn bộ tệp lưu trữ đi kèm' : ''} ` +
        `từ ${sourceName} bằng pg_restore (${(durationMs / 1000).toFixed(1)}s). Bản an toàn trước phục hồi: ${safetyName}.${migrationNote}`;
      this.logger.warn(message);
      await this.audit.log({
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        action: 'RESTORE',
        module: 'BACKUP',
        entity: 'database',
        entityId: sourceName,
        description: message,
        afterData: { format: 'v2-pgdump', counts, storageRestored, missingMigrations },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return { message, durationMs, safetyBackup: safetyName, storageRestored, tables, rows, counts, skipped: [], emptied: [] };
    } finally {
      if (heldStorageArchive) fs.rmSync(heldStorageArchive, { force: true });
      if (heldDump) fs.rmSync(heldDump, { force: true });
      this.restoring = false;
      await this.maintenance.end();
    }
  }

  /** Chạy scripts/migrate.ts như lúc khởi động API; trả false nếu thất bại (chi tiết ở nhật ký). */
  private runMigrations(): Promise<boolean> {
    return new Promise((resolve) => {
      const child = spawn('npx', ['tsx', 'scripts/migrate.ts'], {
        cwd: path.resolve(__dirname, '..', '..', '..'),
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      child.once('error', () => resolve(false));
      child.once('close', (code) => {
        if (code !== 0) this.logger.error(`migrate.ts sau phục hồi lỗi (mã ${code}): ${output.slice(-1000)}`);
        resolve(code === 0);
      });
    });
  }

  /** Kiểm tra tương thích schema máy đích với bản sao lưu, không ghi gì. */
  private async preflightRestore(data: BackupFile, backupMigrationsOverride?: string[]): Promise<void> {
    const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] }).rows ?? []) as T[];
    const constraintRows = rowsOf<{ conname: string }>(
      await this.db.db.execute(
        sql.raw(`select conname from pg_constraint k join pg_namespace n on n.oid = k.connamespace where n.nspname = 'public'`),
      ),
    );
    let appliedMigrations: string[] = [];
    try {
      const migRows = rowsOf<{ name: string }>(
        await this.db.db.execute(sql.raw(`select name from "_qlbs_migrations" order by name`)),
      );
      appliedMigrations = migRows.map((r) => r.name);
    } catch {
      // Máy đích chưa có bảng lịch sử migration: bỏ qua so phiên bản, vẫn kiểm ràng buộc.
    }
    const backupMigrations = backupMigrationsOverride ?? (Array.isArray(data.tables?._qlbs_migrations)
      ? data.tables._qlbs_migrations
          .map((row) => (typeof row?.name === 'string' ? row.name : ''))
          .filter(Boolean)
      : undefined);
    const report = preflightSchemaCompatibility({
      existingConstraints: constraintRows.map((r) => r.conname),
      appliedMigrations,
      backupMigrations,
    });
    for (const warning of report.warnings) this.logger.warn(`Preflight phục hồi: ${warning}`);
    if (!report.ok) {
      throw new BadRequestException(
        `Chưa thể phục hồi vì cấu trúc hai máy chưa tương thích: ${report.errors.join(' ')} Dữ liệu hiện tại chưa thay đổi.`,
      );
    }
  }

  private async applyRestore(data: BackupFile, safetyPath?: string) {
    return this.db.db.transaction(async (tx) => {
      const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] }).rows ?? []) as T[];

      const colRows = rowsOf<ColumnInfo>(
        await tx.execute(sql.raw(`
          select c.table_name, c.column_name, c.is_generated, c.identity_generation, c.column_default
          from information_schema.columns c
          join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
          where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
          order by c.table_name, c.ordinal_position`)),
      );
      const columns = new Map<string, ColumnInfo[]>();
      for (const c of colRows) columns.set(c.table_name, [...(columns.get(c.table_name) ?? []), c]);
      const allTables = [...columns.keys()].filter((t) => /^[a-z_][a-z0-9_]*$/.test(t));
      const current = allTables.filter((t) => !NEVER_RESTORE.has(t));

      // Khoá độc quyền TOÀN BỘ bảng trước khi làm gì khác: chờ tối đa 10 giây cho các giao
      // dịch đang chạy xong; sau đó không ai đọc/ghi chen vào được cho tới khi phục hồi xong.
      await tx.execute(sql.raw(`set local lock_timeout = '${LOCK_WAIT_SECONDS}s'`));
      await tx.execute(sql.raw(`lock table ${allTables.map((t) => `"${t}"`).join(', ')} in access exclusive mode`));
      await tx.execute(sql.raw('set local lock_timeout = 0'));

      // Fail-closed trước khi chụp bản an toàn/làm trống dữ liệu: backup chứa
      // bảng/cột lạ, counts lệch hoặc thiếu bảng đang có dữ liệu đều bị chặn.
      // Bảng mới vắng mặt trong backup cũ chỉ được phép khi bảng đích đang trống.
      const missingTables = current.filter((t) => !Object.prototype.hasOwnProperty.call(data.tables, t));
      const currentRowCounts: Record<string, number> = {};
      for (const table of missingTables) {
        const res = rowsOf<{ n: number }>(
          await tx.execute(sql.raw(`select count(*)::int as n from "${table}"`)),
        );
        currentRowCounts[table] = res[0]?.n ?? 0;
      }
      const validation = validateBackupForRestore(data, columns, {
        neverRestore: NEVER_RESTORE,
        currentRowCounts,
      });
      for (const warning of validation.warnings) this.logger.warn(`Kiểm tra bản sao lưu: ${warning}`);
      if (!validation.ok) {
        throw new BadRequestException(
          `Bản sao lưu không tương thích an toàn với schema hiện tại: ${validation.errors.slice(0, 5).join('; ')}`,
        );
      }

      // Bản an toàn chụp NGAY TRONG giao dịch đang giữ khoá → không lọt thay đổi nào
      // giữa lúc sao lưu an toàn và lúc thay dữ liệu. Khi rollback lỗi storage, bản an toàn
      // đã tồn tại nên không tạo thêm một snapshot trung gian không cần thiết.
      if (safetyPath) {
        const safety = await writeBackup(tx as unknown as SqlExecutor, safetyPath);
        this.logger.log(`Bản an toàn trước phục hồi: ${path.basename(safetyPath)} (${safety.totalRows} dòng)`);
      }

      // Thứ tự chèn theo khoá ngoại: bảng cha trước, bảng con sau
      const fks = rowsOf<{ child: string; parent: string }>(
        await tx.execute(sql.raw(`
          select cl.relname as child, pl.relname as parent
          from pg_constraint k
          join pg_class cl on cl.oid = k.conrelid
          join pg_class pl on pl.oid = k.confrelid
          join pg_namespace n on n.oid = cl.relnamespace
          where k.contype = 'f' and n.nspname = 'public'`)),
      );
      const order = topoSort(current, fks);

      // Tắt kiểm tra khoá ngoại trong giao dịch nếu có quyền (tài khoản chủ CSDL của Docker có).
      // Dùng savepoint để nếu không có quyền thì bỏ qua, vẫn phục hồi theo thứ tự khoá ngoại.
      let fkRelaxed = false;
      try {
        await tx.transaction(async (sp) => {
          await sp.execute(sql.raw('set local session_replication_role = replica'));
        });
        fkRelaxed = true;
      } catch {
        this.logger.warn('Không tắt được kiểm tra khoá ngoại tạm thời — phục hồi theo thứ tự phụ thuộc');
      }

      // Làm trống mọi bảng (trừ migration) trong một lệnh — không CASCADE ra ngoài tập này
      if (current.length) {
        await tx.execute(sql.raw(`truncate table ${current.map((t) => `"${t}"`).join(', ')} restart identity`));
      }

      const counts: Record<string, number> = {};
      const skipped = validation.unknownTables;
      const emptied = validation.missingTables;
      let rows = 0;

      for (const table of order) {
        const src = data.tables[table];
        if (!Array.isArray(src) || src.length === 0) {
          counts[table] = 0;
          continue;
        }
        const cols = columns.get(table) ?? [];
        const insertable = cols.filter((c) => c.is_generated !== 'ALWAYS');
        // Chỉ chèn các cột có trong bản sao lưu → cột mới thêm sau này nhận giá trị mặc định.
        // Validator đã quét toàn bộ dòng, tránh mất cột thưa chỉ xuất hiện sau mẫu đầu.
        const present = new Set(validation.presentColumns[table] ?? []);
        const use = insertable.filter((c) => present.has(c.column_name)).map((c) => c.column_name);
        if (use.length === 0) {
          counts[table] = 0;
          continue;
        }
        const colList = use.map((c) => `"${c}"`).join(', ');
        const overriding = cols.some((c) => c.identity_generation === 'ALWAYS' && use.includes(c.column_name))
          ? 'overriding system value'
          : '';
        for (let i = 0; i < src.length; i += INSERT_BATCH) {
          const batch = JSON.stringify(src.slice(i, i + INSERT_BATCH));
          await tx.execute(
            sql`insert into ${sql.raw(`"${table}" (${colList}) ${overriding}`)} select ${sql.raw(colList)} from json_populate_recordset(null::${sql.raw(`"${table}"`)}, ${batch}::json)`,
          );
        }
        counts[table] = src.length;
        rows += src.length;
      }

      // Đặt lại bộ đếm tự tăng (serial/identity) theo giá trị lớn nhất vừa phục hồi
      for (const table of current) {
        for (const c of columns.get(table) ?? []) {
          const isSerial = (c.column_default ?? '').startsWith('nextval(') || !!c.identity_generation;
          if (!isSerial) continue;
          await tx.execute(
            sql.raw(
              `select setval(pg_get_serial_sequence('"${table}"', '${c.column_name}'), coalesce((select max("${c.column_name}") from "${table}"), 0) + 1, false)`,
            ),
          );
        }
      }

      // Lượt chạy tác vụ đang dở trong bản sao lưu (vd chính lần sao lưu đó) sẽ không bao giờ kết thúc
      if (columns.has('job_runs')) {
        await tx.execute(
          sql.raw(
            `update job_runs set status = 'CANCELLED', finished_at = coalesce(finished_at, now()), message = 'Bị gián đoạn — dữ liệu được phục hồi từ bản sao lưu' where status in ('RUNNING', 'PENDING')`,
          ),
        );
      }

      // Kiểm tra toàn vẹn khoá ngoại nếu đã tạm tắt: vi phạm → huỷ toàn bộ giao dịch
      if (fkRelaxed) {
        const bad = await this.findFkViolations(tx);
        if (bad.length) {
          throw new BadRequestException(
            `Dữ liệu trong bản sao lưu vi phạm ràng buộc khoá ngoại (${bad.slice(0, 5).join('; ')}) — đã huỷ, dữ liệu hiện tại giữ nguyên`,
          );
        }
      }

      return { tables: Object.values(counts).filter((n) => n > 0).length, rows, counts, skipped, emptied };
    });
  }

  /** Dò các dòng có khoá ngoại trỏ tới bản ghi không tồn tại (chỉ khoá ngoại 1 cột) */
  private async findFkViolations(tx: { execute: (q: ReturnType<typeof sql.raw>) => Promise<unknown> }): Promise<string[]> {
    const res = await tx.execute(
      sql.raw(`
        select cl.relname as child, a.attname as col, pl.relname as parent, pa.attname as pcol
        from pg_constraint k
        join pg_class cl on cl.oid = k.conrelid
        join pg_class pl on pl.oid = k.confrelid
        join pg_namespace n on n.oid = cl.relnamespace
        join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
        join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = k.confkey[1]
        where k.contype = 'f' and n.nspname = 'public' and array_length(k.conkey, 1) = 1`),
    );
    const list = ((res as { rows?: { child: string; col: string; parent: string; pcol: string }[] }).rows ?? []);
    const bad: string[] = [];
    for (const f of list) {
      const r = await tx.execute(
        sql.raw(
          `select count(*)::int as n from "${f.child}" c where c."${f.col}" is not null and not exists (select 1 from "${f.parent}" p where p."${f.pcol}" = c."${f.col}")`,
        ),
      );
      const n = ((r as { rows?: { n: number }[] }).rows ?? [])[0]?.n ?? 0;
      if (n > 0) bad.push(`${f.child}.${f.col} → ${f.parent}: ${n} dòng`);
    }
    return bad;
  }
}

/** Sắp xếp bảng theo phụ thuộc khoá ngoại (cha trước con); vòng lặp/tự tham chiếu được bỏ qua */
function topoSort(tables: string[], fks: { child: string; parent: string }[]): string[] {
  const set = new Set(tables);
  const deps = new Map<string, Set<string>>();
  for (const t of tables) deps.set(t, new Set());
  for (const { child, parent } of fks) {
    if (child !== parent && set.has(child) && set.has(parent)) deps.get(child)!.add(parent);
  }
  const out: string[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (t: string): void => {
    if (state.get(t) === 2 || state.get(t) === 1) return;
    state.set(t, 1);
    for (const p of deps.get(t) ?? []) visit(p);
    state.set(t, 2);
    out.push(t);
  };
  for (const t of [...tables].sort()) visit(t);
  return out;
}
