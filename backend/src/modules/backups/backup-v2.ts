/**
 * Bundle sao lưu v2 (giai đoạn 1 theo phương án sao lưu 18/12/2026, mục 5.2):
 * lõi CSDL là `pg_dump` custom nén zstd (giữ nguyên kiểu dữ liệu + schema,
 * sinh/phục hồi streaming, không nạp RAM), tệp đính kèm tar.gz như trước,
 * manifest SHA-256 từng phần kèm metadata migration. Phần JSON.gz cũ vẫn
 * được sinh song song trong giai đoạn chuyển đổi và đường phục hồi cũ giữ
 * nguyên cho bundle cũ.
 *
 * File di động (.bundle.tar.gz) có thể mã hoá AES-256-GCM khi cấu hình
 * BACKUP_ENCRYPTION_KEY (khoá 32 byte base64/hex, hoặc cụm mật khẩu được
 * băm SHA-256 thành khoá). Không tự chế thuật toán: dùng AES-GCM của
 * Node/OpenSSL, IV ngẫu nhiên 12 byte, thẻ xác thực 16 byte ở cuối tệp.
 * Mất khoá = không giải mã được file .enc.
 */
import { spawn, spawnSync } from 'child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Transform, type Readable } from 'stream';
import { pipeline } from 'stream/promises';
import {
  backupStem,
  manifestFileName,
  sha256File,
  writeJsonAtomically,
  type BackupManifest,
  type BackupManifestV2,
} from './backup-writer';

export function pgdumpFileName(fileName: string): string {
  return `${backupStem(fileName)}.database.pgdump`;
}

export interface PgConnection {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
}

/** Tách DATABASE_URL thành tham số argv + PGPASSWORD (không đưa mật khẩu vào argv/log). */
export function parseDatabaseUrl(url: string): PgConnection {
  const parsed = new URL(url);
  return {
    host: decodeURIComponent(parsed.hostname || 'localhost'),
    port: parsed.port || '5432',
    user: decodeURIComponent(parsed.username || 'postgres'),
    password: decodeURIComponent(parsed.password || ''),
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '') || 'postgres'),
  };
}

function pgEnv(conn: PgConnection): NodeJS.ProcessEnv {
  return { ...process.env, PGPASSWORD: conn.password, PGCONNECT_TIMEOUT: '15' };
}

function runPg(
  command: string,
  args: string[],
  conn: PgConnection,
  extraEnv: NodeJS.ProcessEnv = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...pgEnv(conn), ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < 2_000_000) stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 200_000) stderr += chunk.toString();
    });
    child.once('error', (error: NodeJS.ErrnoException) => {
      reject(
        new Error(
          error.code === 'ENOENT'
            ? `Máy chủ thiếu công cụ ${command} (cần postgresql16-client trong ảnh API)`
            : `${command} không khởi động được: ${error.message}`,
        ),
      );
    });
    child.once('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new PgToolError(command, code, stderr));
    });
  });
}

/** Lỗi pg_dump/pg_restore: giữ stderr cho nhật ký máy chủ, giao diện chỉ nhận thông báo sạch. */
export class PgToolError extends Error {
  constructor(
    readonly tool: string,
    readonly exitCode: number | null,
    readonly stderr: string,
  ) {
    super(`${tool} thất bại (mã ${exitCode ?? 'không rõ'})`);
    this.name = 'PgToolError';
  }
}

/** Thông báo sạch tiếng Việt cho lỗi pg_restore, không lộ SQL/dữ liệu bản ghi. */
export function cleanPgRestoreMessage(error: unknown): string {
  const stderr = error instanceof PgToolError ? error.stderr : '';
  if (/password authentication failed|no password supplied/i.test(stderr)) {
    return 'Phục hồi không thành công: máy chủ không xác thực được với cơ sở dữ liệu. Dữ liệu hiện tại giữ nguyên. Hãy kiểm tra cấu hình kết nối CSDL rồi thử lại.';
  }
  if (/could not connect|connection refused|timeout expired/i.test(stderr)) {
    return 'Phục hồi không thành công: không kết nối được tới cơ sở dữ liệu. Dữ liệu hiện tại giữ nguyên. Hãy kiểm tra dịch vụ CSDL rồi thử lại.';
  }
  if (/lock timeout|canceling statement due to lock timeout|deadlock detected/i.test(stderr)) {
    return 'Hệ thống đang bận: có thao tác chạy lâu đang giữ dữ liệu. Dữ liệu CHƯA thay đổi — vui lòng thử lại sau ít phút.';
  }
  if (/invalid (archive|file)|unsupported version|input file is too short|zstd|corrupt/i.test(stderr)) {
    return 'Phục hồi không thành công: tệp pg_dump trong bản sao lưu bị hỏng hoặc thuộc phiên bản PostgreSQL không tương thích. Dữ liệu hiện tại giữ nguyên. Hãy chọn bản sao lưu khác.';
  }
  const constraint = stderr.match(/constraint "([^"]+)"/)?.[1];
  if (constraint) {
    return `Phục hồi không thành công: dữ liệu trong bản sao lưu vi phạm ràng buộc của cơ sở dữ liệu máy đích (${constraint}). Dữ liệu hiện tại giữ nguyên. Hãy kiểm tra hai máy có cùng phiên bản/cấu trúc không rồi thử lại; chi tiết nằm trong nhật ký máy chủ.`;
  }
  return 'Phục hồi không thành công do lỗi cơ sở dữ liệu. Dữ liệu hiện tại giữ nguyên nhờ giao dịch quay lui. Hãy kiểm tra hai máy có cùng phiên bản không rồi thử lại; chi tiết nằm trong nhật ký máy chủ.';
}

let toolsCache: { pgDump: string | null; pgRestore: string | null } | null = null;

/** Phiên bản pg_dump/pg_restore trên máy chủ (null nếu thiếu binary). */
export function pgToolsStatus(): { pgDump: string | null; pgRestore: string | null } {
  if (toolsCache) return toolsCache;
  const version = (command: string): string | null => {
    try {
      const result = spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 5000 });
      return result.status === 0 ? result.stdout.trim().split('\n')[0] ?? null : null;
    } catch {
      return null;
    }
  };
  toolsCache = { pgDump: version('pg_dump'), pgRestore: version('pg_restore') };
  return toolsCache;
}

/**
 * Sinh phần pg_dump custom nén zstd, ghi thẳng ra tệp (streaming).
 * `snapshot` (pg_export_snapshot trong giao dịch đang mở) giúp phần pg_dump
 * cùng một ảnh chụp nhất quán với phần JSON sinh trong cùng giao dịch.
 */
export async function writePgDump(
  databaseUrl: string,
  targetPath: string,
  options: { snapshot?: string } = {},
): Promise<{ size: number; sha256: string; tocEntries: number }> {
  const conn = parseDatabaseUrl(databaseUrl);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.partial`;
  fs.rmSync(tmpPath, { force: true });
  try {
    await runPg(
      'pg_dump',
      [
        '-h', conn.host, '-p', conn.port, '-U', conn.user, '-d', conn.database,
        '-Fc', '-Z', 'zstd:3', '--no-owner', '--no-privileges',
        ...(options.snapshot ? [`--snapshot=${options.snapshot}`] : []),
        '-f', tmpPath,
      ],
      conn,
    );
    fs.chmodSync(tmpPath, 0o600);
    const tocEntries = await pgRestoreListCount(databaseUrl, tmpPath);
    fs.renameSync(tmpPath, targetPath);
    return { size: fs.statSync(targetPath).size, sha256: await sha256File(targetPath), tocEntries };
  } catch (error) {
    fs.rmSync(tmpPath, { force: true });
    throw error;
  }
}

/** Đọc mục lục archive bằng pg_restore --list: chứng minh tệp đọc được, đếm đối tượng. */
export async function pgRestoreListCount(databaseUrl: string, dumpPath: string): Promise<number> {
  const conn = parseDatabaseUrl(databaseUrl);
  const { stdout } = await runPg('pg_restore', ['--list', dumpPath], conn);
  return stdout.split('\n').filter((line) => line && !line.startsWith(';')).length;
}

/**
 * Phục hồi streaming bằng pg_restore trong MỘT giao dịch: --clean gỡ đối
 * tượng cũ, lỗi bất kỳ đều quay lui toàn bộ, dữ liệu hiện tại giữ nguyên.
 */
export async function runPgRestore(databaseUrl: string, dumpPath: string): Promise<void> {
  const conn = parseDatabaseUrl(databaseUrl);
  await runPg(
    'pg_restore',
    [
      '-h', conn.host, '-p', conn.port, '-U', conn.user, '-d', conn.database,
      '--clean', '--if-exists', '--no-owner', '--no-privileges',
      '--single-transaction', '--exit-on-error',
      dumpPath,
    ],
    conn,
    { PGOPTIONS: '-c lock_timeout=15s -c statement_timeout=0' },
  );
}

/**
 * Nâng một bộ sao lưu vừa tạo (JSON + storage + manifest v1) thành bundle v2:
 * thêm phần pg_dump, ghi lại manifest v2 kèm migration + kết quả kiểm chứng
 * (SHA-256 từng phần + pg_restore --list đọc được mục lục).
 */
export async function upgradeBundleToV2(options: {
  backupsDir: string;
  fileName: string;
  databaseUrl: string;
  snapshot?: string;
  migrations: string[];
  postgresVersion?: string;
  counts: Record<string, number>;
  totalRows: number;
}): Promise<{ manifest: BackupManifestV2; pgdumpSize: number }> {
  const { backupsDir, fileName } = options;
  const manifestPath = path.join(backupsDir, manifestFileName(fileName));
  const v1 = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
  const pgdumpName = pgdumpFileName(fileName);
  const pgdump = await writePgDump(options.databaseUrl, path.join(backupsDir, pgdumpName), {
    snapshot: options.snapshot,
  });
  const manifest: BackupManifestV2 = {
    format: 'qlbs-backup-bundle',
    version: 2,
    createdAt: v1.createdAt,
    database: { ...v1.database, counts: options.counts },
    pgdump: {
      fileName: pgdumpName,
      size: pgdump.size,
      sha256: pgdump.sha256,
      format: 'pg_dump-custom',
      compression: 'zstd',
      tocEntries: pgdump.tocEntries,
    },
    storage: v1.storage,
    schema: { migrations: options.migrations, postgresVersion: options.postgresVersion },
    verification: {
      status: 'ok',
      checkedAt: new Date().toISOString(),
      method: 'SHA-256 từng phần + pg_restore --list',
      detail: `Mục lục pg_dump đọc được (${pgdump.tocEntries} đối tượng)`,
    },
  };
  writeJsonAtomically(manifestPath, manifest);
  return { manifest, pgdumpSize: pgdump.size };
}

/* ---------------------------------------------------------- Mã hoá di động */

const ENCRYPTION_MAGIC = Buffer.from('QLBSENC1', 'ascii'); // 8 byte + IV 12 byte, thẻ GCM 16 byte cuối tệp

/** Khoá AES-256 từ cấu hình: base64/hex 32 byte dùng thẳng, chuỗi khác băm SHA-256. */
export function deriveEncryptionKey(configured: string): Buffer {
  const value = String(configured ?? '').trim();
  if (!value) throw new Error('Chưa cấu hình BACKUP_ENCRYPTION_KEY');
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex');
  const base64 = Buffer.from(value, 'base64');
  if (base64.length === 32 && base64.toString('base64').replace(/=+$/, '') === value.replace(/=+$/, '')) return base64;
  return createHash('sha256').update(value, 'utf8').digest();
}

/** Luồng mã hoá AES-256-GCM: đầu ra = magic + IV + ciphertext + thẻ xác thực. */
export function encryptStream(source: Readable, configuredKey: string): Readable {
  const key = deriveEncryptionKey(configuredKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const header = Buffer.concat([ENCRYPTION_MAGIC, iv]);
  let headerSent = false;
  const transform = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      try {
        const encrypted = cipher.update(chunk);
        callback(null, headerSent ? encrypted : Buffer.concat([header, encrypted]));
        headerSent = true;
      } catch (error) {
        callback(error as Error);
      }
    },
    flush(callback) {
      try {
        const tail = Buffer.concat([cipher.final(), cipher.getAuthTag()]);
        callback(null, headerSent ? tail : Buffer.concat([header, tail]));
      } catch (error) {
        callback(error as Error);
      }
    },
  });
  source.on('error', (error) => transform.destroy(error));
  return source.pipe(transform);
}

/** Giải mã tệp .enc ra tệp đích (streaming); sai khoá/hỏng tệp → lỗi sạch, không để lại tệp đích. */
export async function decryptFileTo(encryptedPath: string, targetPath: string, configuredKey: string): Promise<void> {
  const key = deriveEncryptionKey(configuredKey);
  const size = fs.statSync(encryptedPath).size;
  const headerLength = ENCRYPTION_MAGIC.length + 12;
  if (size < headerLength + 16) throw new Error('Tệp mã hoá không hợp lệ (quá ngắn)');
  const fd = fs.openSync(encryptedPath, 'r');
  const header = Buffer.alloc(headerLength);
  const tag = Buffer.alloc(16);
  try {
    fs.readSync(fd, header, 0, headerLength, 0);
    fs.readSync(fd, tag, 0, 16, size - 16);
  } finally {
    fs.closeSync(fd);
  }
  if (!header.subarray(0, ENCRYPTION_MAGIC.length).equals(ENCRYPTION_MAGIC)) {
    throw new Error('Tệp không phải bundle QLBS đã mã hoá (.bundle.tar.gz.enc)');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(ENCRYPTION_MAGIC.length));
  decipher.setAuthTag(tag);
  const tmpPath = `${targetPath}.partial`;
  try {
    await pipeline(
      fs.createReadStream(encryptedPath, { start: headerLength, end: size - 17 }),
      decipher,
      fs.createWriteStream(tmpPath, { mode: 0o600 }),
    );
    fs.renameSync(tmpPath, targetPath);
  } catch {
    fs.rmSync(tmpPath, { force: true });
    throw new Error(
      'Không giải mã được bundle: sai BACKUP_ENCRYPTION_KEY hoặc tệp bị hỏng/bị thay đổi. Hãy kiểm tra khoá mã hoá của máy này có trùng với máy đã tạo tệp không.',
    );
  }
}

/* ------------------------------------------------------------- Trạng thái */

export interface BackupStatusInput {
  /** Bản sao lưu thường mới nhất (không tính bản an toàn trước phục hồi). */
  latest: { name: string; createdAt: string; size: number; format: string; verificationStatus: string | null; verificationCheckedAt: string | null } | null;
  total: number;
  totalSize: number;
  diskFree: number | null;
  overdueHours: number;
  now?: Date;
}

export interface BackupStatus extends Omit<BackupStatusInput, 'now'> {
  latestAgeHours: number | null;
  overdue: boolean;
  warnings: string[];
}

/** Tính trạng thái/cảnh báo quá hạn (dead-man switch chống hỏng âm thầm). */
export function computeBackupStatus(input: BackupStatusInput): BackupStatus {
  const now = input.now ?? new Date();
  const warnings: string[] = [];
  let latestAgeHours: number | null = null;
  let overdue = false;
  if (!input.latest) {
    overdue = true;
    warnings.push('Chưa có bản sao lưu nào. Hãy bấm “Sao lưu ngay” để tạo bản đầu tiên.');
  } else {
    latestAgeHours = Math.max(0, (now.getTime() - new Date(input.latest.createdAt).getTime()) / 3_600_000);
    overdue = latestAgeHours > input.overdueHours;
    if (overdue) {
      warnings.push(
        `Bản sao lưu gần nhất đã ${latestAgeHours.toFixed(1)} giờ tuổi (ngưỡng ${input.overdueHours} giờ) — lịch sao lưu tự động có thể đang hỏng. Hãy kiểm tra tác vụ định kỳ db.backup.`,
      );
    }
    if (input.latest.verificationStatus === 'failed') {
      warnings.push('Kiểm chứng toàn vẹn bản gần nhất THẤT BẠI — đừng tin bản này, hãy tạo bản sao lưu mới và kiểm tra ổ đĩa.');
    } else if (!input.latest.verificationStatus) {
      warnings.push('Bản gần nhất chưa được kiểm chứng toàn vẹn (định dạng cũ). Mở chi tiết và bấm “Kiểm chứng” hoặc tạo bản mới.');
    }
  }
  if (input.diskFree !== null && input.diskFree < 2 * 1024 ** 3) {
    warnings.push('Ổ đĩa chứa sao lưu còn dưới 2 GB trống — sao lưu có thể thất bại vì hết chỗ.');
  }
  return { ...input, latestAgeHours, overdue, warnings };
}

