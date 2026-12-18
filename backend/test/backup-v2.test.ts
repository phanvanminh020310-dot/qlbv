/** Bundle sao lưu v2: manifest pg_dump, tương thích ngược v1, mã hoá di động, trạng thái quá hạn. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import * as zlib from 'node:zlib';
import {
  backupFileName,
  bundleArtifactNames,
  cleanupBackupTemporaryArtifacts,
  createPortableBundleStream,
  importPortableBundle,
  manifestFileName,
  pgdumpArtifactName,
  readManifestIfPresent,
  rotateBackups,
  storageArchiveFileName,
  verifyBackupBundle,
  type BackupManifestV2,
} from '../src/modules/backups/backup-writer';
import {
  cleanPgRestoreMessage,
  computeBackupStatus,
  decryptFileTo,
  deriveEncryptionKey,
  encryptStream,
  parseDatabaseUrl,
  PgToolError,
} from '../src/modules/backups/backup-v2';
import { preflightSchemaCompatibility } from '../src/modules/backups/backup-validator';

const sha256 = (content: Buffer | string) => createHash('sha256').update(content).digest('hex');

/** Dựng một bộ bundle v2 tối thiểu trên đĩa (pg_dump giả lập bằng bytes cố định). */
function makeV2Bundle(dir: string, fileName: string): BackupManifestV2 {
  mkdirSync(dir, { recursive: true });
  const database = zlib.gzipSync(JSON.stringify({ format: 'qlbs-backup', version: 3, tables: { users: [{ id: 1 }] }, counts: { users: 1 } }));
  const pgdump = Buffer.from('PGDMP-fake-custom-format-zstd-bytes');
  const storage = zlib.gzipSync('fake-storage-tar');
  writeFileSync(join(dir, fileName), database);
  writeFileSync(join(dir, pgdumpArtifactName(fileName)), pgdump);
  writeFileSync(join(dir, storageArchiveFileName(fileName)), storage);
  const manifest: BackupManifestV2 = {
    format: 'qlbs-backup-bundle',
    version: 2,
    createdAt: new Date().toISOString(),
    database: { fileName, size: database.length, sha256: sha256(database), tables: 1, totalRows: 1, counts: { users: 1 } },
    pgdump: {
      fileName: pgdumpArtifactName(fileName),
      size: pgdump.length,
      sha256: sha256(pgdump),
      format: 'pg_dump-custom',
      compression: 'zstd',
      tocEntries: 42,
    },
    storage: { fileName: storageArchiveFileName(fileName), size: storage.length, sha256: sha256(storage), files: 1 },
    schema: { migrations: ['0065_tong_hop_quan_so_hang_ngay.sql', '0066_dong_bo_rang_buoc_xoa_mem_tai_san.sql'], postgresVersion: 'PostgreSQL 16' },
    verification: { status: 'ok', checkedAt: new Date().toISOString(), method: 'SHA-256 từng phần + pg_restore --list' },
  };
  writeFileSync(join(dir, manifestFileName(fileName)), JSON.stringify(manifest, null, 2));
  return manifest;
}

test('manifest v2 kiểm chứng SHA-256 từng phần, sửa pg_dump là bị phát hiện', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qlbs-backup-v2-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fileName = backupFileName('test-v2');
  makeV2Bundle(root, fileName);

  const manifest = await verifyBackupBundle(root, fileName);
  assert.equal(manifest.version, 2);
  assert.equal(readManifestIfPresent(root, fileName)?.version, 2);

  writeFileSync(join(root, pgdumpArtifactName(fileName)), 'bi-sua-doi');
  await assert.rejects(() => verifyBackupBundle(root, fileName), /SHA-256 thất bại/);
});

test('bundle v2 đóng gói di động và nhập lại đủ 4 thành phần, manifest đổi tên đúng', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qlbs-backup-v2-portable-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sourceDir = join(root, 'source');
  const targetDir = join(root, 'target');
  mkdirSync(targetDir, { recursive: true });
  // Storage archive phải là tar.gz thật để qua validateStorageArchive khi nhập.
  const fileName = backupFileName('test-portable');
  makeV2Bundle(sourceDir, fileName);
  const { execFileSync } = await import('node:child_process');
  const uploads = join(root, 'uploads');
  mkdirSync(join(uploads, 'hsba'), { recursive: true });
  writeFileSync(join(uploads, 'hsba', 'a.pdf'), 'pdf-bytes');
  execFileSync('tar', ['-C', uploads, '-czf', join(sourceDir, storageArchiveFileName(fileName)), '.']);
  const manifest = JSON.parse(readFileSync(join(sourceDir, manifestFileName(fileName)), 'utf8')) as BackupManifestV2;
  manifest.storage.sha256 = sha256(readFileSync(join(sourceDir, storageArchiveFileName(fileName))));
  manifest.storage.size = readFileSync(join(sourceDir, storageArchiveFileName(fileName))).length;
  writeFileSync(join(sourceDir, manifestFileName(fileName)), JSON.stringify(manifest, null, 2));

  const portablePath = join(root, 'bundle.tar.gz');
  const { stream } = createPortableBundleStream(sourceDir, fileName);
  const { createWriteStream } = await import('node:fs');
  await pipeline(stream, createWriteStream(portablePath));

  const targetName = backupFileName('tai-len-day-du');
  await importPortableBundle(portablePath, targetDir, targetName);
  for (const artifact of bundleArtifactNames(targetName)) {
    assert.ok(existsSync(join(targetDir, artifact)), `thiếu ${artifact} sau nhập`);
  }
  const imported = await verifyBackupBundle(targetDir, targetName);
  assert.equal(imported.version, 2);
  if (imported.version === 2) assert.equal(imported.pgdump.fileName, pgdumpArtifactName(targetName));
});

test('bundle cũ v1 (JSON.gz) vẫn kiểm chứng và đọc manifest tương thích ngược', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qlbs-backup-v1-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fileName = backupFileName('test-v1');
  const database = zlib.gzipSync(JSON.stringify({ format: 'qlbs-backup', version: 3, tables: {}, counts: {} }));
  const storage = zlib.gzipSync('storage');
  writeFileSync(join(root, fileName), database);
  writeFileSync(join(root, storageArchiveFileName(fileName)), storage);
  writeFileSync(
    join(root, manifestFileName(fileName)),
    JSON.stringify({
      format: 'qlbs-backup-bundle',
      version: 1,
      createdAt: new Date().toISOString(),
      database: { fileName, size: database.length, sha256: sha256(database), tables: 0, totalRows: 0 },
      storage: { fileName: storageArchiveFileName(fileName), size: storage.length, sha256: sha256(storage), files: 0 },
    }),
  );
  const manifest = await verifyBackupBundle(root, fileName);
  assert.equal(manifest.version, 1);
});

test('mã hoá AES-256-GCM bundle di động: giải mã đúng khoá, sai khoá/hỏng tệp bị chặn sạch', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qlbs-backup-enc-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const plain = join(root, 'bundle.tar.gz');
  const encrypted = join(root, 'bundle.tar.gz.enc');
  const decrypted = join(root, 'decrypted.tar.gz');
  const content = Buffer.alloc(200_000, 7);
  writeFileSync(plain, content);
  const key = Buffer.alloc(32, 3).toString('base64');
  assert.equal(deriveEncryptionKey(key).length, 32);
  assert.equal(deriveEncryptionKey('cum-mat-khau-dai').length, 32);

  const { createWriteStream } = await import('node:fs');
  await pipeline(encryptStream(createReadStream(plain), key), createWriteStream(encrypted));
  assert.notDeepEqual(readFileSync(encrypted).subarray(20, 40), content.subarray(0, 20));
  await decryptFileTo(encrypted, decrypted, key);
  assert.deepEqual(readFileSync(decrypted), content);

  await assert.rejects(
    () => decryptFileTo(encrypted, join(root, 'sai-khoa.out'), Buffer.alloc(32, 9).toString('base64')),
    /Không giải mã được bundle/,
  );
  assert.equal(existsSync(join(root, 'sai-khoa.out')), false, 'không để lại tệp giải mã dở');

  const tampered = readFileSync(encrypted);
  tampered[tampered.length - 20] ^= 0xff;
  writeFileSync(encrypted, tampered);
  await assert.rejects(() => decryptFileTo(encrypted, join(root, 'hong.out'), key), /Không giải mã được bundle/);
});

test('trạng thái sao lưu cảnh báo quá hạn, chưa có bản, kiểm chứng thất bại', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  const fresh = computeBackupStatus({
    latest: { name: 'a', createdAt: '2026-12-19T01:00:00Z', size: 10, format: 'v2-pgdump', verificationStatus: 'ok', verificationCheckedAt: '2026-12-19T01:00:00Z' },
    total: 3, totalSize: 30, diskFree: 100 * 1024 ** 3, overdueHours: 30, now,
  });
  assert.equal(fresh.overdue, false);
  assert.deepEqual(fresh.warnings, []);

  const stale = computeBackupStatus({
    latest: { name: 'a', createdAt: '2026-12-17T01:00:00Z', size: 10, format: 'json', verificationStatus: null, verificationCheckedAt: null },
    total: 1, totalSize: 10, diskFree: 100 * 1024 ** 3, overdueHours: 30, now,
  });
  assert.equal(stale.overdue, true);
  assert.match(stale.warnings.join(' '), /quá hạn|giờ tuổi/);
  assert.match(stale.warnings.join(' '), /chưa được kiểm chứng/);

  const none = computeBackupStatus({ latest: null, total: 0, totalSize: 0, diskFree: null, overdueHours: 30, now });
  assert.equal(none.overdue, true);

  const failed = computeBackupStatus({
    latest: { name: 'a', createdAt: '2026-12-19T01:00:00Z', size: 10, format: 'v2-pgdump', verificationStatus: 'failed', verificationCheckedAt: '2026-12-19T02:00:00Z' },
    total: 1, totalSize: 10, diskFree: 100 * 1024 ** 3, overdueHours: 30, now,
  });
  assert.match(failed.warnings.join(' '), /THẤT BẠI/);
});

test('lỗi pg_restore trả thông báo sạch, không lộ SQL/dữ liệu; preflight dùng migration trong manifest', () => {
  const constraintError = new PgToolError('pg_restore', 1, 'pg_restore: error: COPY failed: violates check constraint "assets_deleted_not_active" DETAIL: row (1, secret)');
  const message = cleanPgRestoreMessage(constraintError);
  assert.match(message, /assets_deleted_not_active/);
  assert.doesNotMatch(message, /secret|COPY/);

  const corrupt = cleanPgRestoreMessage(new PgToolError('pg_restore', 1, 'pg_restore: error: invalid archive'));
  assert.match(corrupt, /bị hỏng/);

  const report = preflightSchemaCompatibility({
    existingConstraints: [],
    appliedMigrations: ['0065_a.sql'],
    backupMigrations: ['0065_a.sql', '0066_b.sql'],
  });
  assert.equal(report.ok, false);
});

test('xoay vòng và dọn rác xoá đủ phần pg_dump của bundle v2', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qlbs-backup-v2-rotate-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const oldName = backupFileName('cu');
  const newName = backupFileName('moi');
  makeV2Bundle(root, oldName);
  makeV2Bundle(root, newName);
  const past = new Date(Date.now() - 86_400_000);
  utimesSync(join(root, oldName), past, past);
  const removed = rotateBackups(root, 1);
  assert.deepEqual(removed, [oldName]);
  for (const artifact of bundleArtifactNames(oldName)) assert.equal(existsSync(join(root, artifact)), false);
  assert.ok(existsSync(join(root, pgdumpArtifactName(newName))));

  // pg_dump mồ côi (không còn JSON chính) cũng được dọn khi quá hạn.
  const orphan = 'qlbs-2026-01-01T00-00-00-000Z.database.pgdump';
  writeFileSync(join(root, orphan), 'orphan');
  utimesSync(join(root, orphan), past, past);
  cleanupBackupTemporaryArtifacts(root, 3_600_000);
  assert.equal(existsSync(join(root, orphan)), false);
});

test('parseDatabaseUrl tách đúng tham số, mật khẩu không nằm trong argv', () => {
  const conn = parseDatabaseUrl('postgresql://qlbs:p%40ss%3Aword@postgres:5432/qlbs');
  assert.deepEqual(conn, { host: 'postgres', port: '5432', user: 'qlbs', password: 'p@ss:word', database: 'qlbs' });
});
