/**
 * Ghi / xoay vòng bộ sao lưu QLBS.
 *
 * Bộ gọn hiện hành (v3, tên `.qlbsbak.tar.zst`): chỉ gồm pg_dump custom nén
 * zstd + archive tệp lưu trữ tar.zst + manifest — KHÔNG còn sinh JSON.gz
 * trùng dữ liệu như giai đoạn chuyển đổi v2 song song. Trên đĩa ba thành
 * phần nằm cạnh nhau theo cùng stem; khi tải bộ đầy đủ chúng được đóng
 * thành đúng một tệp `.qlbsbak.tar.zst`. Bộ cũ `.json.gz` (v1 JSON, v2
 * JSON+pg_dump song song, gói di động `.bundle.tar.gz`) vẫn đọc/kiểm
 * chứng/nhập/phục hồi tương thích ngược. Chỉ các tên tệp do QLBS tạo mới
 * nằm trong phạm vi xoay vòng/xoá rác; không bao giờ quét hay xoá tùy tiện
 * thư mục uploads.
 */
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { sql } from 'drizzle-orm';
import { once } from 'events';
import * as fs from 'fs';
import type { Readable } from 'stream';
import * as path from 'path';
import * as zlib from 'zlib';

/** Đối tượng thực thi SQL (db.db hoặc tx của drizzle) */
export interface SqlExecutor {
  execute: (query: ReturnType<typeof sql.raw>) => Promise<unknown>;
}

const PAGE = 2000;

/**
 * Tên bộ sao lưu hiển thị trên giao diện: bộ gọn v3 `.qlbsbak.tar.zst`
 * hoặc bộ cũ `.json(.gz)`. Với bộ gọn đây là tên của gói di động một tệp;
 * trên đĩa các thành phần nằm cạnh nhau theo stem (pg_dump + storage
 * tar.zst + manifest), không có tệp trùng tên gói.
 */
export const BACKUP_FILE_RE = /^qlbs-(?!.*\.manifest\.json$)[A-Za-z0-9._-]+(?:\.json(?:\.gz)?|\.qlbsbak\.tar\.zst)$/;
export const COMPACT_BUNDLE_SUFFIX = '.qlbsbak.tar.zst';
const STORAGE_ARCHIVE_RE = /^qlbs-[A-Za-z0-9._-]+\.storage\.tar\.(?:gz|zst)$/;
const PGDUMP_RE = /^qlbs-[A-Za-z0-9._-]+\.database\.pgdump$/;
const MANIFEST_RE = /^qlbs-[A-Za-z0-9._-]+\.manifest\.json$/;
const TEMP_ARTIFACT_RE = /^(?:qlbs-[A-Za-z0-9._-]+|\.upload-[A-Za-z0-9._-]+)(?:\.[A-Za-z0-9_-]+)*\.(?:partial|building|tmp)$/;
/** Hard-link/copy giữ archive nguồn trong lúc restore nếu một backup chạy dở đã xoay vòng file gốc. */
const RESTORE_SOURCE_HOLD_RE = /^qlbs-restore-source-[A-Za-z0-9_-]+\.hold$/;
/** Thư mục tráo tạm trong STORAGE_DIR khi phục hồi (moi- = bản đang giải nén, cu- = tệp đang dùng). */
const STORAGE_SWAP_PREFIX = '.qlbs-phuc-hoi-';
/** Marker riêng cho ghi tệp người dùng theo kiểu atomic write; không khớp tên tệp người dùng bình thường. */
const STORAGE_WRITE_TEMP_RE = /^[A-Za-z0-9._-]+\.qlbs-write-[0-9a-f-]{36}\.partial$/;

export interface BackupManifest {
  format: 'qlbs-backup-bundle';
  version: 1;
  createdAt: string;
  database: { fileName: string; size: number; sha256: string; tables: number; totalRows: number };
  storage: { fileName: string; size: number; sha256: string; files: number };
}

/** Manifest bundle v2: thêm phần pg_dump custom-zstd, metadata schema và kết quả kiểm chứng. */
export interface BackupManifestV2 {
  format: 'qlbs-backup-bundle';
  version: 2;
  createdAt: string;
  database: { fileName: string; size: number; sha256: string; tables: number; totalRows: number; counts?: Record<string, number> };
  pgdump: {
    fileName: string;
    size: number;
    sha256: string;
    format: 'pg_dump-custom';
    compression: 'zstd';
    tocEntries?: number;
  };
  storage: { fileName: string; size: number; sha256: string; files: number };
  schema: { migrations: string[]; postgresVersion?: string };
  verification?: { status: 'ok' | 'failed' | 'unchecked'; checkedAt: string; method: string; detail?: string };
}

/**
 * Manifest bundle gọn v3: không còn phần JSON nên `database` chỉ giữ số
 * liệu đối chiếu (bảng/dòng/counts); lõi CSDL là pg_dump, tệp lưu trữ nén
 * zstd thay gzip.
 */
export interface BackupManifestV3 {
  format: 'qlbs-backup-bundle';
  version: 3;
  createdAt: string;
  database: { tables: number; totalRows: number; counts: Record<string, number> };
  pgdump: {
    fileName: string;
    size: number;
    sha256: string;
    format: 'pg_dump-custom';
    compression: 'zstd';
    tocEntries?: number;
  };
  storage: { fileName: string; size: number; sha256: string; files: number; compression: 'zstd' };
  schema: { migrations: string[]; postgresVersion?: string };
  verification?: { status: 'ok' | 'failed' | 'unchecked'; checkedAt: string; method: string; detail?: string };
}

export type AnyBackupManifest = BackupManifest | BackupManifestV2 | BackupManifestV3;

export interface BackupBundleResult {
  fileName: string;
  database: { counts: Record<string, number>; totalRows: number; size: number };
  storage: { fileName: string; size: number; files: number };
  manifestFileName: string;
}

function backupStampLabel(label?: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const clean = String(label ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `qlbs-${stamp}${clean ? `-${clean}` : ''}`;
}

/** Tên bộ cũ JSON.gz — chỉ còn dùng cho tải lên JSON và bản an toàn của đường phục hồi cũ. */
export function backupFileName(label?: string): string {
  return `${backupStampLabel(label)}.json.gz`;
}

/** Tên bộ gọn v3: một gói `.qlbsbak.tar.zst` khi tải về/tải lên. */
export function compactBundleFileName(label?: string): string {
  return `${backupStampLabel(label)}${COMPACT_BUNDLE_SUFFIX}`;
}

export function isCompactBundleName(fileName: string): boolean {
  return fileName.endsWith(COMPACT_BUNDLE_SUFFIX);
}

/** Stem chung của mọi thành phần để xoay vòng luôn xoá đủ dữ liệu + tệp đính kèm. */
export function backupStem(fileName: string): string {
  if (!BACKUP_FILE_RE.test(fileName)) throw new Error(`Tên bản sao lưu không hợp lệ: ${fileName}`);
  return fileName.replace(/(?:\.json(?:\.gz)?|\.qlbsbak\.tar\.zst)$/, '');
}

/** Archive tệp lưu trữ: bộ gọn nén zstd, bộ cũ gzip như trước. */
export function storageArchiveFileName(fileName: string): string {
  return `${backupStem(fileName)}.storage.tar.${isCompactBundleName(fileName) ? 'zst' : 'gz'}`;
}

/** Tên archive storage thực có trên đĩa (chịu được cả hai đuôi khi đối chiếu bộ cũ/mới). */
export function existingStorageArchiveName(backupsDir: string, fileName: string): string | null {
  const stem = backupStem(fileName);
  for (const candidate of [`${stem}.storage.tar.zst`, `${stem}.storage.tar.gz`]) {
    if (fs.existsSync(path.join(backupsDir, candidate))) return candidate;
  }
  return null;
}

export function manifestFileName(fileName: string): string {
  return `${backupStem(fileName)}.manifest.json`;
}

/**
 * Một tệp vận chuyển ngoài máy chủ: bộ gọn chính là `.qlbsbak.tar.zst`
 * (pg_dump + storage tar.zst + manifest); bộ cũ đóng `.bundle.tar.gz`.
 */
export function portableBundleFileName(fileName: string): string {
  return isCompactBundleName(fileName) ? fileName : `${backupStem(fileName)}.bundle.tar.gz`;
}

export function pgdumpArtifactName(fileName: string): string {
  return `${backupStem(fileName)}.database.pgdump`;
}

/** Thành phần chuẩn trên đĩa của một bộ (bộ gọn không có tệp trùng tên gói). */
export function bundleArtifactNames(fileName: string): string[] {
  if (isCompactBundleName(fileName)) {
    return [pgdumpArtifactName(fileName), storageArchiveFileName(fileName), manifestFileName(fileName)];
  }
  return [fileName, pgdumpArtifactName(fileName), storageArchiveFileName(fileName), manifestFileName(fileName)];
}

/** Mọi tên có thể thuộc một bộ (kể cả đuôi storage còn lại) — dùng khi xoá/xoay vòng. */
export function allBundleArtifactNames(fileName: string): string[] {
  const stem = backupStem(fileName);
  return [
    fileName,
    `${stem}.database.pgdump`,
    `${stem}.storage.tar.gz`,
    `${stem}.storage.tar.zst`,
    `${stem}.manifest.json`,
  ];
}

export interface DiscoveredBackupBundle {
  /** Tên hiển thị: `.qlbsbak.tar.zst` (gọn) hoặc `.json(.gz)` (cũ). */
  name: string;
  stem: string;
  compact: boolean;
  manifest: AnyBackupManifest | null;
  /** Mốc sắp xếp xoay vòng: createdAt trong manifest nếu đọc được, else mtime tệp chính/manifest. */
  sortTimeMs: number;
}

/**
 * Liệt kê mọi bộ sao lưu trong thư mục: bộ cũ nhận diện bằng tệp JSON
 * chính, bộ gọn bằng manifest v3 (không có tệp JSON). Stem nào đã có JSON
 * thì là bộ cũ kể cả khi manifest là v2 song song.
 */
export function discoverBackupBundles(dir: string): DiscoveredBackupBundle[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir);
  const bundles = new Map<string, DiscoveredBackupBundle>();
  for (const name of entries) {
    if (!BACKUP_FILE_RE.test(name) || isCompactBundleName(name)) continue;
    const stem = backupStem(name);
    const manifest = readManifestIfPresent(dir, name);
    bundles.set(stem, {
      name,
      stem,
      compact: false,
      manifest,
      // Tệp JSON chính không bao giờ bị ghi lại nên mtime là mốc tạo thật.
      sortTimeMs: fs.statSync(path.join(dir, name)).mtimeMs,
    });
  }
  for (const name of entries) {
    if (!MANIFEST_RE.test(name)) continue;
    const stem = name.replace(/\.manifest\.json$/, '');
    if (bundles.has(stem)) continue;
    const compactName = `${stem}${COMPACT_BUNDLE_SUFFIX}`;
    const manifest = readManifestIfPresent(dir, compactName);
    if (manifest?.version !== 3) continue;
    const createdMs = Date.parse(manifest.createdAt);
    bundles.set(stem, {
      name: compactName,
      stem,
      compact: true,
      manifest,
      sortTimeMs: Number.isFinite(createdMs) ? createdMs : fs.statSync(path.join(dir, name)).mtimeMs,
    });
  }
  return [...bundles.values()].sort((a, b) => b.sortTimeMs - a.sortTimeMs);
}

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args[0] ?? ''} thất bại${stderr.trim() ? `: ${stderr.trim()}` : ''}`));
    });
  });
}

/**
 * Chạy pipeline hai lệnh (vd `tar -cf - . | zstd -9`) không qua shell:
 * stdout của lệnh đầu nối stdin lệnh sau, lỗi bất kỳ phía nào đều reject.
 * Khi `captureStdout` thì trả stdout của lệnh cuối dạng text.
 */
function runPipeline(
  first: { command: string; args: string[] },
  second: { command: string; args: string[] },
  options: { captureStdout?: boolean } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const a = spawn(first.command, first.args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const b = spawn(second.command, second.args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      a.kill();
      b.kill();
      reject(error);
    };
    a.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    b.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    a.stdout.on('data', (chunk: Buffer) => {
      if (!b.stdin.write(chunk)) {
        a.stdout.pause();
        b.stdin.once('drain', () => a.stdout.resume());
      }
    });
    a.stdout.on('end', () => b.stdin.end());
    b.stdin.on('error', () => { /* phía sau đã chết; lỗi thật lấy từ mã thoát */ });
    if (options.captureStdout) {
      b.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    } else {
      b.stdout.resume();
    }
    a.once('error', fail);
    b.once('error', fail);
    let aCode: number | null = null;
    let bCode: number | null = null;
    const maybeDone = () => {
      if (settled || aCode === null || bCode === null) return;
      settled = true;
      if (aCode === 0 && bCode === 0) resolve(stdout);
      else reject(new Error(`${first.command} | ${second.command} thất bại${stderr.trim() ? `: ${stderr.trim().slice(0, 500)}` : ''}`));
    };
    a.once('close', (code) => { aCode = code ?? 1; maybeDone(); });
    b.once('close', (code) => { bCode = code ?? 1; maybeDone(); });
  });
}

/** Định dạng nén của archive theo magic byte (chịu được tên `.hold`/staging không đuôi chuẩn). */
export function archiveCompression(archivePath: string): 'gzip' | 'zstd' {
  const fd = fs.openSync(archivePath, 'r');
  const head = Buffer.alloc(4);
  try {
    fs.readSync(fd, head, 0, 4, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (head[0] === 0x1f && head[1] === 0x8b) return 'gzip';
  if (head.equals(Buffer.from([0x28, 0xb5, 0x2f, 0xfd]))) return 'zstd';
  throw new Error('Archive không phải định dạng gzip/zstd của QLBS');
}

/** Lệnh giải nén archive ra stdout theo định dạng thật của tệp. */
function decompressCommand(archivePath: string): { command: string; args: string[] } {
  return archiveCompression(archivePath) === 'zstd'
    ? { command: 'zstd', args: ['-dc', archivePath] }
    : { command: 'gzip', args: ['-dc', archivePath] };
}

function runCapture(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} ${args[0] ?? ''} thất bại${stderr.trim() ? `: ${stderr.trim()}` : ''}`));
    });
  });
}

export async function sha256File(fullPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const input = fs.createReadStream(fullPath);
    input.on('error', reject);
    input.on('data', (chunk) => hash.update(chunk));
    input.on('end', () => resolve(hash.digest('hex')));
  });
}

function countFiles(dir: string): number {
  let count = 0;
  if (!fs.existsSync(dir)) return count;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFiles(full);
    else if (entry.isFile()) count++;
  }
  return count;
}

export function writeJsonAtomically(fullPath: string, value: unknown): void {
  const temporary = `${fullPath}.partial`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporary, fullPath);
}

/**
 * Đọc mọi bảng trong schema public qua `exec` và ghi ra `fullPath` (gzip, dạng luồng).
 * Gọi bên trong một giao dịch để có ảnh chụp nhất quán. Danh sách bảng là động nên
 * mọi bảng public được thêm bởi migration tương lai cũng tự xuất hiện trong backup.
 */
export async function writeBackup(
  exec: SqlExecutor,
  fullPath: string,
  options: { version?: number } = {},
): Promise<{ counts: Record<string, number>; totalRows: number; size: number }> {
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const tmpPath = `${fullPath}.partial`;
  const gzip = zlib.createGzip({ level: 6 });
  const out = fs.createWriteStream(tmpPath, { mode: 0o600 });
  const done = new Promise<void>((resolve, reject) => {
    out.on('finish', resolve);
    out.on('error', reject);
    gzip.on('error', reject);
  });
  gzip.pipe(out);
  const write = async (chunk: string): Promise<void> => {
    if (!gzip.write(chunk)) await once(gzip, 'drain');
  };

  const counts: Record<string, number> = {};
  let totalRows = 0;
  try {
    const res = await exec.execute(
      sql.raw(
        "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
      ),
    );
    const tables = ((res as { rows?: { table_name: string }[] }).rows ?? [])
      .map((r) => r.table_name)
      .filter((t) => /^[a-z_][a-z0-9_]*$/.test(t));

    await write(`{"format":"qlbs-backup","version":${options.version ?? 2},"createdAt":${JSON.stringify(new Date().toISOString())},"tables":{`);
    for (let ti = 0; ti < tables.length; ti++) {
      const table = tables[ti]!;
      await write(`${ti ? ',' : ''}${JSON.stringify(table)}:[`);
      let n = 0;
      // Đọc tuần tự theo vị trí vật lý (ctid) — mỗi lô tiếp nối lô trước, không dùng OFFSET
      // (OFFSET quét lại từ đầu mỗi lô → chậm theo bình phương số dòng với bảng lớn).
      let last = '(0,0)';
      for (;;) {
        const page = await exec.execute(
          sql.raw(`select ctid::text as "__qlbs_ctid", * from "${table}" where ctid > '${last}'::tid order by ctid limit ${PAGE}`),
        );
        const rows = ((page as { rows?: Record<string, unknown>[] }).rows ?? []) as Record<string, unknown>[];
        for (const row of rows) {
          last = String(row['__qlbs_ctid']);
          delete row['__qlbs_ctid'];
          await write(`${n ? ',' : ''}${JSON.stringify(row)}`);
          n++;
        }
        if (rows.length < PAGE) break;
      }
      await write(']');
      counts[table] = n;
      totalRows += n;
    }
    await write(`},"counts":${JSON.stringify(counts)}}`);
    gzip.end();
    await done;
    fs.renameSync(tmpPath, fullPath);
  } catch (err) {
    gzip.destroy();
    out.destroy();
    fs.rmSync(tmpPath, { force: true });
    throw err;
  }
  return { counts, totalRows, size: fs.statSync(fullPath).size };
}

/**
 * Nén đầy đủ STORAGE_DIR; tar/zstd/gzip gọi bằng argv, không dùng shell.
 * Bộ gọn dùng zstd mức 9 (đo thật trên dexx: nhỏ hơn gzip ~0,5 MB, nhanh
 * hơn); mặc định gzip cho đường cũ/bản an toàn của phục hồi JSON.
 */
export async function writeStorageArchive(
  storageDir: string,
  archivePath: string,
  options: { compression?: 'gzip' | 'zstd' } = {},
): Promise<{ size: number; files: number }> {
  fs.mkdirSync(storageDir, { recursive: true });
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });
  const tmpPath = `${archivePath}.partial`;
  fs.rmSync(tmpPath, { force: true });
  try {
    // Không tạo bộ backup không thể phục hồi an toàn khi STORAGE_DIR bị đặt symlink/special file.
    assertRegularStorageTree(storageDir);
    // tar lưu đường dẫn tương đối từ STORAGE_DIR, nhờ đó không thể ghi đè ra ngoài khi phục hồi.
    if (options.compression === 'zstd') {
      await runPipeline(
        { command: 'tar', args: ['-C', storageDir, '-cf', '-', '.'] },
        { command: 'zstd', args: ['-q', '-9', '-f', '-o', tmpPath] },
      );
    } else {
      await run('tar', ['-C', storageDir, '-czf', tmpPath, '.']);
    }
    fs.chmodSync(tmpPath, 0o600);
    fs.renameSync(tmpPath, archivePath);
    return { size: fs.statSync(archivePath).size, files: countFiles(storageDir) };
  } catch (error) {
    fs.rmSync(tmpPath, { force: true });
    throw error;
  }
}

function assertSafeArchiveEntries(entries: string[]): void {
  for (const raw of entries) {
    const item = raw.replace(/^\.\//, '');
    if (!item || item === '.') continue;
    if (path.posix.isAbsolute(item) || item.split('/').includes('..') || item.includes('\0')) {
      throw new Error(`Archive storage có đường dẫn không an toàn: ${raw}`);
    }
  }
}

function assertSafeArchiveTypes(verboseEntries: string[]): void {
  for (const line of verboseEntries) {
    if (!line) continue;
    // tar -tv: '-' = regular file, 'd' = directory. Từ chối hard/symlink, device,
    // fifo và bất kỳ kiểu lạ nào trước khi tar được phép giải nén vào staging.
    if (line[0] !== '-' && line[0] !== 'd') {
      throw new Error(`Archive storage chứa kiểu tệp không được phép: ${line}`);
    }
  }
}

function assertRegularStorageTree(dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) {
      throw new Error(`Archive storage chứa kiểu tệp không được phép: ${entry.name}`);
    }
    if (stat.isDirectory()) assertRegularStorageTree(full);
  }
}

/** Kiểm tra archive (gzip cũ hoặc zstd mới) trước khi phục hồi CSDL để backup hỏng không thể làm nửa chừng. */
export async function validateStorageArchive(archivePath: string): Promise<void> {
  const decompress = decompressCommand(archivePath);
  const [listing, verboseListing] = await Promise.all([
    runPipeline(decompress, { command: 'tar', args: ['-tf', '-'] }, { captureStdout: true }),
    runPipeline(decompress, { command: 'tar', args: ['-tvf', '-'] }, { captureStdout: true }),
  ]);
  assertSafeArchiveEntries(listing.split(/\r?\n/));
  assertSafeArchiveTypes(verboseListing.split(/\r?\n/));
}

/**
 * Thay nội dung STORAGE_DIR bằng archive đã kiểm tra. Hàm chỉ dùng trong chế độ
 * phục hồi có bảo trì; không được gọi bởi các tác vụ dọn rác hằng ngày.
 */
export async function restoreStorageArchive(archivePath: string, storageDir: string): Promise<void> {
  await validateStorageArchive(archivePath);
  fs.mkdirSync(storageDir, { recursive: true });
  // Giải nén ngay trong ổ chứa kho tệp để bước thay thế chỉ là đổi tên: hết đĩa hay archive hỏng
  // thì lỗi xảy ra khi kho thật còn nguyên. Không đụng mount root của Docker.
  const token = `${Date.now()}-${process.pid}`;
  const incoming = path.join(storageDir, `${STORAGE_SWAP_PREFIX}moi-${token}`);
  const previous = path.join(storageDir, `${STORAGE_SWAP_PREFIX}cu-${token}`);
  const moveAll = (from: string, to: string, skip: (name: string) => boolean = () => false) => {
    for (const name of fs.readdirSync(from)) if (!skip(name)) fs.renameSync(path.join(from, name), path.join(to, name));
  };
  const isSwap = (name: string) => name.startsWith(STORAGE_SWAP_PREFIX);
  try {
    fs.mkdirSync(incoming, { mode: 0o700 });
    await runPipeline(decompressCommand(archivePath), { command: 'tar', args: ['-xf', '-', '-C', incoming] });
    assertRegularStorageTree(incoming);
    // Bộ sao lưu chụp lúc còn thư mục tráo dở của lần trước: không đưa nó trở lại.
    for (const name of fs.readdirSync(incoming)) if (isSwap(name)) fs.rmSync(path.join(incoming, name), { recursive: true, force: true });
  } catch (error) {
    fs.rmSync(incoming, { recursive: true, force: true });
    throw error;
  }
  fs.mkdirSync(previous, { mode: 0o700 });
  try {
    moveAll(storageDir, previous, isSwap);
    moveAll(incoming, storageDir);
  } catch (error) {
    // Trả nguyên trạng: phần mới quay về thư mục tạm, phần cũ về chỗ cũ. Nếu ngay cả bước này lỗi
    // thì KHÔNG xoá `previous` — đó là bản duy nhất của tệp đang dùng.
    moveAll(storageDir, incoming, isSwap);
    moveAll(previous, storageDir);
    fs.rmSync(previous, { recursive: true, force: true });
    fs.rmSync(incoming, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(incoming, { recursive: true, force: true });
  fs.rmSync(previous, { recursive: true, force: true });
}

/**
 * Tạo bộ backup đầy đủ. Tệp JSON và storage archive được tạo ở trạng thái staging;
 * chỉ khi cả hai thành công mới xuất hiện với tên chính thức và mới đủ điều kiện xoay vòng.
 */
export async function writeBackupBundle(
  exec: SqlExecutor,
  options: { backupsDir: string; storageDir: string; fileName: string },
): Promise<BackupBundleResult> {
  const { backupsDir, storageDir, fileName } = options;
  if (!BACKUP_FILE_RE.test(fileName)) throw new Error(`Tên bản sao lưu không hợp lệ: ${fileName}`);
  fs.mkdirSync(backupsDir, { recursive: true });
  const databasePath = path.join(backupsDir, fileName);
  const storageName = storageArchiveFileName(fileName);
  const storagePath = path.join(backupsDir, storageName);
  const manifestName = manifestFileName(fileName);
  const manifestPath = path.join(backupsDir, manifestName);
  const databaseStaging = `${databasePath}.building`;
  const storageStaging = `${storagePath}.building`;
  const ownArtifacts = [
    databasePath, `${databaseStaging}.partial`, databaseStaging,
    storagePath, `${storageStaging}.partial`, storageStaging,
    manifestPath, `${manifestPath}.partial`,
  ];

  try {
    const database = await writeBackup(exec, databaseStaging, { version: 3 });
    const storage = await writeStorageArchive(storageDir, storageStaging);
    // Storage xuất hiện trước JSON chính: giao diện không bao giờ thấy một JSON mới mà thiếu tệp đi kèm.
    fs.renameSync(storageStaging, storagePath);
    fs.renameSync(databaseStaging, databasePath);
    const manifest: BackupManifest = {
      format: 'qlbs-backup-bundle',
      version: 1,
      createdAt: new Date().toISOString(),
      database: {
        fileName,
        size: database.size,
        sha256: await sha256File(databasePath),
        tables: Object.keys(database.counts).length,
        totalRows: database.totalRows,
      },
      storage: {
        fileName: storageName,
        size: storage.size,
        sha256: await sha256File(storagePath),
        files: storage.files,
      },
    };
    writeJsonAtomically(manifestPath, manifest);
    return { fileName, database, storage: { fileName: storageName, ...storage }, manifestFileName: manifestName };
  } catch (error) {
    // Tên backup chứa timestamp nên không đụng vào bundle đã có từ lần khác.
    for (const artifact of ownArtifacts) fs.rmSync(artifact, { force: true });
    throw error;
  }
}

export function parseManifest(fullPath: string): AnyBackupManifest {
  let data: unknown;
  try {
    data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch {
    throw new Error('Manifest của bộ backup không hợp lệ');
  }
  const manifest = data as Partial<Omit<BackupManifestV2, 'version'>> & {
    version?: number;
    database?: { fileName?: unknown; sha256?: unknown; counts?: unknown };
  };
  const validHash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
  const baseOk =
    manifest.format === 'qlbs-backup-bundle'
    && (manifest.version === 1 || manifest.version === 2 || manifest.version === 3)
    && !!manifest.database && !!manifest.storage
    && typeof manifest.storage.fileName === 'string'
    && validHash(manifest.storage.sha256);
  // v1/v2: phần JSON có tệp + hash riêng. v3 gọn: không JSON, bắt buộc pg_dump + counts.
  const databaseOk = manifest.version === 3
    ? !!manifest.database?.counts && typeof manifest.database.counts === 'object'
    : typeof manifest.database?.fileName === 'string' && validHash(manifest.database.sha256);
  const pgdumpOk = manifest.version === 1
    || (!!manifest.pgdump && typeof manifest.pgdump.fileName === 'string' && validHash(manifest.pgdump.sha256));
  if (!baseOk || !databaseOk || !pgdumpOk) {
    throw new Error('Manifest của bộ backup thiếu thông tin kiểm tra toàn vẹn');
  }
  return manifest as AnyBackupManifest;
}

/** Kiểm tra manifest SHA-256 mọi thành phần của bộ backup trước khi tải/nhập/phục hồi. */
export async function verifyBackupBundle(backupsDir: string, fileName: string): Promise<AnyBackupManifest> {
  const manifest = parseManifest(path.join(backupsDir, manifestFileName(fileName)));
  const storageName = storageArchiveFileName(fileName);
  if (manifest.storage.fileName !== storageName) {
    throw new Error('Manifest không khớp tên các thành phần của bộ backup');
  }
  const parts: { name: string; sha256: string }[] = [
    { name: storageName, sha256: manifest.storage.sha256 },
  ];
  if (manifest.version === 3) {
    if (!isCompactBundleName(fileName)) {
      throw new Error('Manifest không khớp tên các thành phần của bộ backup');
    }
  } else {
    if (manifest.database.fileName !== fileName) {
      throw new Error('Manifest không khớp tên các thành phần của bộ backup');
    }
    parts.push({ name: fileName, sha256: manifest.database.sha256 });
  }
  if (manifest.version === 2 || manifest.version === 3) {
    if (manifest.pgdump.fileName !== pgdumpArtifactName(fileName)) {
      throw new Error('Manifest không khớp tên các thành phần của bộ backup');
    }
    parts.push({ name: manifest.pgdump.fileName, sha256: manifest.pgdump.sha256 });
  }
  for (const part of parts) {
    const full = path.join(backupsDir, part.name);
    if (!fs.existsSync(full)) throw new Error('Bộ backup thiếu một thành phần đi kèm (CSDL, pg_dump hoặc archive storage)');
    if ((await sha256File(full)) !== part.sha256) {
      throw new Error('Kiểm tra SHA-256 thất bại: bộ backup có thể bị hỏng hoặc bị thay đổi');
    }
  }
  return manifest;
}

/** Đọc manifest nếu có (không kiểm hash) — dùng cho danh sách/trạng thái, lỗi thì coi như chưa có. */
export function readManifestIfPresent(backupsDir: string, fileName: string): AnyBackupManifest | null {
  try {
    return parseManifest(path.join(backupsDir, manifestFileName(fileName)));
  } catch {
    return null;
  }
}

/**
 * Tạo stream gói di động một tệp để sao chép ra ổ ngoài mà không tạo thêm
 * file lớn trên máy chủ: bộ gọn đóng `.qlbsbak.tar.zst` (tar + zstd-9,
 * thành phần bên trong vốn đã nén nên lớp ngoài chủ yếu để gom một tệp),
 * bộ cũ đóng `.bundle.tar.gz` như trước.
 */
export function createPortableBundleStream(backupsDir: string, fileName: string): { stream: Readable; fileName: string } {
  const required = isCompactBundleName(fileName)
    ? [pgdumpArtifactName(fileName), storageArchiveFileName(fileName), manifestFileName(fileName)]
    : [fileName, storageArchiveFileName(fileName), manifestFileName(fileName)];
  if (required.some((name) => !fs.existsSync(path.join(backupsDir, name)))) {
    throw new Error('Bộ backup chưa đủ CSDL, archive storage và manifest để tải dạng di động');
  }
  const artifacts = bundleArtifactNames(fileName).filter((name) => fs.existsSync(path.join(backupsDir, name)));
  if (!isCompactBundleName(fileName)) {
    const child = spawn('tar', ['-C', backupsDir, '-czf', '-', ...artifacts], { stdio: ['ignore', 'pipe', 'pipe'] });
    const stream = child.stdout;
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.once('error', (error) => stream.destroy(error));
    child.once('close', (code) => {
      if (code !== 0) stream.destroy(new Error(`Không thể đóng gói bộ backup${stderr.trim() ? `: ${stderr.trim()}` : ''}`));
    });
    return { stream, fileName: portableBundleFileName(fileName) };
  }
  const tar = spawn('tar', ['-C', backupsDir, '-cf', '-', ...artifacts], { stdio: ['ignore', 'pipe', 'pipe'] });
  const zstd = spawn('zstd', ['-q', '-9', '-c'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const stream = zstd.stdout;
  let stderr = '';
  tar.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
  zstd.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
  tar.stdout.on('data', (chunk: Buffer) => {
    if (!zstd.stdin.write(chunk)) {
      tar.stdout.pause();
      zstd.stdin.once('drain', () => tar.stdout.resume());
    }
  });
  tar.stdout.on('end', () => zstd.stdin.end());
  zstd.stdin.on('error', () => { /* lỗi thật lấy từ mã thoát */ });
  tar.once('error', (error) => stream.destroy(error));
  zstd.once('error', (error) => stream.destroy(error));
  tar.once('close', (code) => {
    if (code !== 0) stream.destroy(new Error(`Không thể đóng gói bộ backup${stderr.trim() ? `: ${stderr.trim().slice(0, 500)}` : ''}`));
  });
  zstd.once('close', (code) => {
    if (code !== 0 && !stream.destroyed) stream.destroy(new Error(`Không thể đóng gói bộ backup${stderr.trim() ? `: ${stderr.trim().slice(0, 500)}` : ''}`));
  });
  return { stream, fileName: portableBundleFileName(fileName) };
}

/**
 * Nhập một gói di động đã tải từ QLBS: bộ gọn `.qlbsbak.tar.zst` (manifest
 * v3 + pg_dump + storage tar.zst) hoặc bộ cũ `.bundle.tar.gz` (JSON +
 * storage tar.gz + manifest v1/v2, v2 thêm pg_dump). Archive ngoài được
 * kiểm tra kiểu/path, manifest SHA-256 phải khớp mọi thành phần trước khi
 * công bố tên mới. Trả về tên bộ đã nhập; `targetFileName` chỉ dùng khi
 * cùng loại (gọn/cũ) với gói nguồn, không truyền thì tự đặt tên tải lên.
 */
export async function importPortableBundle(
  portablePath: string,
  backupsDir: string,
  targetFileName?: string,
): Promise<string> {
  if (targetFileName && !BACKUP_FILE_RE.test(targetFileName)) {
    throw new Error(`Tên bản sao lưu không hợp lệ: ${targetFileName}`);
  }
  fs.mkdirSync(backupsDir, { recursive: true });
  await validateStorageArchive(portablePath);
  const stage = path.join(backupsDir, `qlbs-bundle-import-stage-${Date.now()}-${process.pid}.tmp`);
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true, mode: 0o700 });
  let finalName: string | null = null;
  try {
    await runPipeline(decompressCommand(portablePath), { command: 'tar', args: ['-xf', '-', '-C', stage] });
    assertRegularStorageTree(stage);
    const sourceFiles = fs.readdirSync(stage);
    // Bộ gọn không có tệp JSON chính: nhận diện bằng đúng một manifest.
    const sourceManifests = sourceFiles.filter((name) => MANIFEST_RE.test(name));
    if (sourceManifests.length !== 1) throw new Error('Gói di động phải có đúng một manifest QLBS');
    const sourceManifest = sourceManifests[0]!;
    const sourceStem = sourceManifest.replace(/\.manifest\.json$/, '');
    const manifest = parseManifest(path.join(stage, sourceManifest));
    const compact = manifest.version === 3;
    const sourceName = compact
      ? `${sourceStem}${COMPACT_BUNDLE_SUFFIX}`
      : (sourceFiles.find((name) => name === `${sourceStem}.json.gz` || name === `${sourceStem}.json`) ?? `${sourceStem}.json.gz`);
    const sourceStorage = storageArchiveFileName(sourceName);
    const sourcePgdump = pgdumpArtifactName(sourceName);
    const allowed = new Set(
      compact
        ? [sourcePgdump, sourceStorage, sourceManifest]
        : [sourceName, sourceStorage, sourceManifest, sourcePgdump],
    );
    if (
      !sourceFiles.includes(sourceStorage)
      || (!compact && !sourceFiles.includes(sourceName))
      || sourceFiles.some((name) => !allowed.has(name))
    ) throw new Error('Gói di động thiếu thành phần đi kèm hoặc chứa tệp không được phép');

    if (manifest.storage.fileName !== sourceStorage) {
      throw new Error('Manifest không khớp tên tệp trong gói di động');
    }
    const parts: { name: string; sha256: string }[] = [
      { name: sourceStorage, sha256: manifest.storage.sha256 },
    ];
    if (manifest.version === 3) {
      if (manifest.pgdump.fileName !== sourcePgdump || !sourceFiles.includes(sourcePgdump)) {
        throw new Error('Gói di động thiếu phần pg_dump của bộ gọn');
      }
      parts.push({ name: sourcePgdump, sha256: manifest.pgdump.sha256 });
    } else {
      if (manifest.database.fileName !== sourceName) {
        throw new Error('Manifest không khớp tên tệp trong gói di động');
      }
      parts.push({ name: sourceName, sha256: manifest.database.sha256 });
      if (manifest.version === 2) {
        if (manifest.pgdump.fileName !== sourcePgdump || !sourceFiles.includes(sourcePgdump)) {
          throw new Error('Gói di động thiếu phần pg_dump của bundle v2');
        }
        parts.push({ name: sourcePgdump, sha256: manifest.pgdump.sha256 });
      } else if (sourceFiles.includes(sourcePgdump)) {
        throw new Error('Gói di động chứa pg_dump nhưng manifest là định dạng cũ');
      }
    }
    for (const part of parts) {
      if ((await sha256File(path.join(stage, part.name))) !== part.sha256) {
        throw new Error('Kiểm tra SHA-256 thất bại: gói backup có thể bị hỏng hoặc không đồng bộ');
      }
    }
    await validateStorageArchive(path.join(stage, sourceStorage));

    finalName =
      targetFileName && isCompactBundleName(targetFileName) === compact
        ? targetFileName
        : compact
          ? compactBundleFileName('tai-len-day-du')
          : backupFileName('tai-len-day-du');
    const targetStorage = storageArchiveFileName(finalName);
    const targetManifest = manifestFileName(finalName);
    const copyPart = (source: string, target: string) => {
      fs.copyFileSync(path.join(stage, source), path.join(backupsDir, target));
      fs.chmodSync(path.join(backupsDir, target), 0o600);
    };
    // Manifest công bố sau cùng: danh sách chỉ thấy bộ khi đã đủ thành phần.
    if (manifest.version === 3) {
      const targetPgdump = pgdumpArtifactName(finalName);
      copyPart(sourcePgdump, targetPgdump);
      copyPart(sourceStorage, targetStorage);
      writeJsonAtomically(path.join(backupsDir, targetManifest), {
        ...manifest,
        pgdump: { ...manifest.pgdump, fileName: targetPgdump },
        storage: { ...manifest.storage, fileName: targetStorage },
      } satisfies BackupManifestV3);
    } else if (manifest.version === 2) {
      const targetPgdump = pgdumpArtifactName(finalName);
      copyPart(sourceName, finalName);
      copyPart(sourcePgdump, targetPgdump);
      copyPart(sourceStorage, targetStorage);
      writeJsonAtomically(path.join(backupsDir, targetManifest), {
        ...manifest,
        database: { ...manifest.database, fileName: finalName },
        pgdump: { ...manifest.pgdump, fileName: targetPgdump },
        storage: { ...manifest.storage, fileName: targetStorage },
      } satisfies BackupManifestV2);
    } else {
      copyPart(sourceName, finalName);
      copyPart(sourceStorage, targetStorage);
      writeJsonAtomically(path.join(backupsDir, targetManifest), {
        ...manifest,
        database: { ...manifest.database, fileName: finalName },
        storage: { ...manifest.storage, fileName: targetStorage },
      } satisfies BackupManifest);
    }
    return finalName;
  } catch (error) {
    if (finalName) {
      for (const artifact of allBundleArtifactNames(finalName)) fs.rmSync(path.join(backupsDir, artifact), { force: true });
    }
    throw error;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/**
 * Chính sách giữ bản sao lưu nhiều tầng (ông – cha – con).
 *
 * Trước đây chỉ giữ N bộ mới nhất, trong khi bản tải lên và bản an toàn trước phục hồi cũng
 * chiếm suất: vài lần thao tác trong ngày là đẩy hết bản tự động cũ, dữ liệu hỏng âm thầm vài
 * ngày mới phát hiện thì không còn điểm nào để quay lại.
 */
export interface BackupRetentionPolicy {
  /** Số bộ mới nhất luôn giữ — tính riêng cho mọi loại và cho riêng bản tự động/thủ công. */
  keepLast: number;
  /** Mỗi ngày giữ một bản, trong bấy nhiêu ngày gần nhất có bản sao lưu. */
  daily?: number;
  /** Mỗi tuần (thứ Hai → Chủ nhật) giữ một bản. */
  weekly?: number;
  /** Mỗi tháng giữ một bản. */
  monthly?: number;
  /** Đĩa trống dưới mức này thì bỏ dần bản dài hạn cũ nhất; không bao giờ đụng tới nhóm keepLast. */
  minFreeBytes?: number;
}

/** Bản sinh ra do thao tác tay (tải lên, bản an toàn trước phục hồi) không đại diện cho một ngày làm việc. */
function isAuxiliaryBundle(name: string): boolean {
  return /-(?:truoc-phuc-hoi|tai-len[a-z-]*)\./.test(name);
}

/** Các mốc ngày/tuần/tháng theo giờ Việt Nam (không có giờ mùa hè). */
function retentionKeys(timeMs: number): { day: string; week: string; month: string } {
  const local = new Date(timeMs + 7 * 3_600_000);
  const day = local.toISOString().slice(0, 10);
  const monday = new Date(local);
  monday.setUTCDate(local.getUTCDate() - ((local.getUTCDay() + 6) % 7));
  return { day, week: monday.toISOString().slice(0, 10), month: day.slice(0, 7) };
}

/** Chia các bộ (mới → cũ) thành nhóm bắt buộc giữ và nhóm giữ dài hạn. Hàm thuần để kiểm thử được. */
export function selectRetainedBackups(
  bundles: { name: string; sortTimeMs: number }[],
  policy: BackupRetentionPolicy,
): { required: Set<string>; longTerm: Set<string> } {
  const count = (value: number | undefined) => Math.max(0, Math.floor(Number.isFinite(value) ? Number(value) : 0));
  const keepLast = Math.max(1, count(policy.keepLast));
  const sorted = [...bundles].sort((a, b) => b.sortTimeMs - a.sortTimeMs);
  const regular = sorted.filter((bundle) => !isAuxiliaryBundle(bundle.name));
  const required = new Set([...sorted.slice(0, keepLast), ...regular.slice(0, keepLast)].map((bundle) => bundle.name));
  const longTerm = new Set<string>();
  for (const [key, limit] of [['day', count(policy.daily)], ['week', count(policy.weekly)], ['month', count(policy.monthly)]] as const) {
    const seen = new Set<string>();
    for (const bundle of regular) {
      if (seen.size >= limit) break;
      const period = retentionKeys(bundle.sortTimeMs)[key];
      if (seen.has(period)) continue;
      seen.add(period); // danh sách mới → cũ nên đây là bản cuối cùng của kỳ
      if (!required.has(bundle.name)) longTerm.add(bundle.name);
    }
  }
  return { required, longTerm };
}

/** Diễn giải chính sách bằng lời cho nhật ký và giao diện. */
export function describeRetention(policy: BackupRetentionPolicy): string {
  const tiers = [
    policy.daily ? `${policy.daily} ngày` : '',
    policy.weekly ? `${policy.weekly} tuần` : '',
    policy.monthly ? `${policy.monthly} tháng` : '',
  ].filter(Boolean);
  return `giữ ${policy.keepLast} bộ mới nhất${tiers.length ? `, thêm mỗi kỳ một bản trong ${tiers.join(' / ')}` : ''}`;
}

/** Dung lượng còn trống tại thư mục; null nếu hệ tệp không cho biết. */
export function freeDiskBytes(dir: string): number | null {
  try {
    const stat = fs.statfsSync(dir);
    return Number(stat.bavail) * Number(stat.bsize);
  } catch {
    return null;
  }
}

/** Dừng sớm với lời giải thích rõ ràng thay vì để đĩa đầy giữa chừng (làm treo cả CSDL). */
export function assertFreeDiskSpace(dir: string, neededBytes: number, purpose: string, free = freeDiskBytes(dir)): void {
  if (free === null || free >= neededBytes) return;
  throw new Error(
    `Không đủ dung lượng đĩa để ${purpose}: cần khoảng ${formatBytes(neededBytes)}, chỉ còn trống ${formatBytes(free)}. ` +
      'Chưa có dữ liệu nào bị thay đổi — hãy giải phóng đĩa rồi thử lại.',
  );
}

/** Tổng dung lượng các thành phần của một bộ trên đĩa. */
export function bundleSizeOnDisk(dir: string, fileName: string): number {
  return bundleArtifactNames(fileName).reduce((sum, artifact) => {
    try {
      return sum + fs.statSync(path.join(dir, artifact)).size;
    } catch {
      return sum;
    }
  }, 0);
}

/**
 * Xoay vòng bản sao lưu. Truyền số = chỉ giữ N bộ mới nhất (hành vi cũ);
 * truyền chính sách = giữ thêm bản theo ngày/tuần/tháng.
 */
export function rotateBackups(
  dir: string,
  keep: number | BackupRetentionPolicy,
  protect: string[] = [],
  freeBytes: (dir: string) => number | null = freeDiskBytes,
): string[] {
  if (!fs.existsSync(dir)) return [];
  const bundles = discoverBackupBundles(dir);
  let required: Set<string>;
  let longTerm = new Set<string>();
  if (typeof keep === 'number') {
    const safeKeep = Math.max(1, Math.floor(Number.isFinite(keep) ? keep : 1));
    required = new Set(bundles.slice(0, safeKeep).map((bundle) => bundle.name));
  } else {
    ({ required, longTerm } = selectRetainedBackups(bundles, keep));
  }
  for (const name of protect) required.add(name);
  const removed: string[] = [];
  const drop = (name: string) => {
    for (const artifact of allBundleArtifactNames(name)) fs.rmSync(path.join(dir, artifact), { force: true });
    removed.push(name);
  };
  for (const bundle of bundles) if (!required.has(bundle.name) && !longTerm.has(bundle.name)) drop(bundle.name);
  const minFree = typeof keep === 'number' ? 0 : (keep.minFreeBytes ?? 0);
  if (minFree > 0) {
    // Cũ nhất trước; dừng ngay khi đủ chỗ.
    for (const bundle of [...bundles].reverse()) {
      if (!longTerm.has(bundle.name) || required.has(bundle.name)) continue;
      const free = freeBytes(dir);
      if (free === null || free >= minFree) break;
      drop(bundle.name);
    }
  }
  return removed;
}

/** Dọn duy nhất file staging/orphan do backup bị ngắt; không chạm dữ liệu người dùng trong uploads. */
export function cleanupBackupTemporaryArtifacts(dir: string, olderThanMs: number): { removed: number; freedBytes: number } {
  if (!fs.existsSync(dir)) return { removed: 0, freedBytes: 0 };
  let removed = 0;
  let freedBytes = 0;
  const now = Date.now();
  // Bộ gọn nhận diện bằng manifest v3 nên thành phần của nó không phải mồ côi.
  const hasPrimary = new Set(discoverBackupBundles(dir).map((bundle) => bundle.stem));
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    const isAllowedTemporary = TEMP_ARTIFACT_RE.test(name);
    const isAllowedStageDirectory = stat.isDirectory() && /^qlbs-(?:restore|bundle-import)-stage-[A-Za-z0-9_-]+\.tmp$/.test(name);
    const isRestoreSourceHold = stat.isFile() && RESTORE_SOURCE_HOLD_RE.test(name);
    // Hard-link kế thừa mtime của archive gốc, nên dùng ctime (thời điểm link được tạo) để
    // không dọn nhầm trong lần phục hồi đang chạy.
    const artifactAge = now - (isRestoreSourceHold ? stat.ctimeMs : stat.mtimeMs);
    if ((!stat.isFile() && !isAllowedStageDirectory) || artifactAge < olderThanMs) continue;
    const orphanSidecar = (STORAGE_ARCHIVE_RE.test(name) || MANIFEST_RE.test(name) || PGDUMP_RE.test(name))
      && !hasPrimary.has(name.replace(/\.(?:storage\.tar\.(?:gz|zst)|manifest\.json|database\.pgdump)$/, ''));
    if (!isAllowedTemporary && !isAllowedStageDirectory && !isRestoreSourceHold && !orphanSidecar) continue;
    try {
      if (stat.isDirectory()) fs.rmSync(full, { recursive: true, force: true });
      else fs.unlinkSync(full);
      removed++;
      freedBytes += stat.isFile() ? stat.size : 0;
    } catch {
      // Storage cleanup ghi log ở lớp gọi; bỏ qua file vừa đổi quyền/thay đổi song song.
    }
  }
  return { removed, freedBytes };
}

/**
 * Dọn duy nhất temporary file có marker QLBS trong STORAGE_DIR. Không dùng glob,
 * không xoá tệp đã hoàn tất, không follow symlink; vì thế không thể đụng HSBA,
 * ảnh mặt, phông hoặc bất kỳ tài liệu người dùng nào đang sống.
 */
export function cleanupStorageWriteTemporaryArtifacts(dir: string, olderThanMs: number): { removed: number; freedBytes: number } {
  if (!fs.existsSync(dir)) return { removed: 0, freedBytes: 0 };
  let removed = 0;
  let freedBytes = 0;
  const cutoff = Date.now() - olderThanMs;
  const walk = (current: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(full);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        walk(full);
        continue;
      }
      if (!stat.isFile() || !STORAGE_WRITE_TEMP_RE.test(entry.name) || stat.mtimeMs >= cutoff) continue;
      try {
        fs.unlinkSync(full);
        removed++;
        freedBytes += stat.size;
      } catch {
        // Không ảnh hưởng backup/restore nếu file vừa được tiến trình ghi đổi trạng thái.
      }
    }
  };
  walk(dir);
  return { removed, freedBytes };
}

export function formatBytes(size: number): string {
  if (size >= 1024 ** 3) return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`;
  return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}
