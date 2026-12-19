/** Bộ sao lưu gọn v3 `.qlbsbak.tar.zst`: không JSON, storage zstd, tương thích bộ cũ. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  archiveCompression,
  backupFileName,
  backupStem,
  bundleArtifactNames,
  cleanupBackupTemporaryArtifacts,
  compactBundleFileName,
  createPortableBundleStream,
  discoverBackupBundles,
  importPortableBundle,
  isCompactBundleName,
  manifestFileName,
  pgdumpArtifactName,
  portableBundleFileName,
  restoreStorageArchive,
  rotateBackups,
  storageArchiveFileName,
  validateStorageArchive,
  verifyBackupBundle,
  writeStorageArchive,
  type BackupManifestV3,
} from '../src/modules/backups/backup-writer';

const sha256 = (content: Buffer | string) => createHash('sha256').update(content).digest('hex');
const hasZstd = spawnSync('zstd', ['--version']).status === 0;

/** Dựng bộ gọn tối thiểu trên đĩa với archive tệp zstd thật. */
async function makeCompactBundle(root: string, fileName: string): Promise<BackupManifestV3> {
  const backups = join(root, 'backups');
  const uploads = join(root, 'uploads');
  mkdirSync(join(uploads, 'hsba'), { recursive: true });
  mkdirSync(backups, { recursive: true });
  writeFileSync(join(uploads, 'hsba', 'a.pdf'), 'pdf-bytes-'.repeat(200));
  writeFileSync(join(uploads, 'face.jpg'), Buffer.alloc(4096, 7));
  const storage = await writeStorageArchive(uploads, join(backups, storageArchiveFileName(fileName)), {
    compression: 'zstd',
  });
  const pgdump = Buffer.from('PGDMP-fake-custom-zstd');
  writeFileSync(join(backups, pgdumpArtifactName(fileName)), pgdump);
  const manifest: BackupManifestV3 = {
    format: 'qlbs-backup-bundle',
    version: 3,
    createdAt: new Date().toISOString(),
    database: { tables: 2, totalRows: 3, counts: { users: 2, assets: 1 } },
    pgdump: {
      fileName: pgdumpArtifactName(fileName),
      size: pgdump.length,
      sha256: sha256(pgdump),
      format: 'pg_dump-custom',
      compression: 'zstd',
      tocEntries: 10,
    },
    storage: {
      fileName: storageArchiveFileName(fileName),
      size: storage.size,
      sha256: sha256(readFileSync(join(backups, storageArchiveFileName(fileName)))),
      files: storage.files,
      compression: 'zstd',
    },
    schema: { migrations: ['0066_dong_bo_rang_buoc_xoa_mem_tai_san.sql'], postgresVersion: 'PostgreSQL 16' },
    verification: { status: 'ok', checkedAt: new Date().toISOString(), method: 'SHA-256 từng phần + pg_restore --list' },
  };
  writeFileSync(join(backups, manifestFileName(fileName)), JSON.stringify(manifest, null, 2));
  return manifest;
}

test('tên bộ gọn .qlbsbak.tar.zst: stem/thành phần/gói di động rõ ràng, không JSON', () => {
  const name = compactBundleFileName('thu-cong');
  assert.match(name, /^qlbs-.+-thu-cong\.qlbsbak\.tar\.zst$/);
  assert.equal(isCompactBundleName(name), true);
  assert.equal(portableBundleFileName(name), name);
  assert.equal(storageArchiveFileName(name), `${backupStem(name)}.storage.tar.zst`);
  assert.deepEqual(bundleArtifactNames(name), [
    pgdumpArtifactName(name),
    storageArchiveFileName(name),
    manifestFileName(name),
  ]);
  assert.ok(!bundleArtifactNames(name).some((artifact) => artifact.includes('.json.gz')));
  // Bộ cũ giữ nguyên tên/đuôi.
  const legacy = backupFileName('cu');
  assert.match(legacy, /\.json\.gz$/);
  assert.equal(storageArchiveFileName(legacy), `${backupStem(legacy)}.storage.tar.gz`);
  assert.equal(portableBundleFileName(legacy), `${backupStem(legacy)}.bundle.tar.gz`);
});

test('archive tệp zstd: ghi/kiểm tra/phục hồi roundtrip, nhận diện theo magic byte', async (t) => {
  if (!hasZstd) return t.skip('máy kiểm thử thiếu zstd (ảnh API có sẵn)');
  const root = mkdtempSync(join(tmpdir(), 'qlbs-backup-compact-storage-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const uploads = join(root, 'uploads');
  mkdirSync(join(uploads, 'fonts'), { recursive: true });
  writeFileSync(join(uploads, 'fonts', 'Hospital.ttf'), 'font-bytes'.repeat(500));
  const archive = join(root, 'x.storage.tar.zst');
  const written = await writeStorageArchive(uploads, archive, { compression: 'zstd' });
  assert.equal(written.files, 1);
  assert.equal(archiveCompression(archive), 'zstd');
  await validateStorageArchive(archive);
  // Tên giữ inode lúc phục hồi không còn đuôi chuẩn vẫn đọc đúng định dạng.
  const held = join(root, 'qlbs-restore-source-1.hold');
  writeFileSync(held, readFileSync(archive));
  assert.equal(archiveCompression(held), 'zstd');
  const restored = join(root, 'restored');
  await restoreStorageArchive(held, restored);
  assert.equal(readFileSync(join(restored, 'fonts', 'Hospital.ttf'), 'utf8'), 'font-bytes'.repeat(500));
});

test('bộ gọn: kiểm chứng SHA-256, đóng gói .qlbsbak.tar.zst và nhập lại đủ 3 thành phần', async (t) => {
  if (!hasZstd) return t.skip('máy kiểm thử thiếu zstd (ảnh API có sẵn)');
  const root = mkdtempSync(join(tmpdir(), 'qlbs-backup-compact-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fileName = compactBundleFileName('gon');
  await makeCompactBundle(root, fileName);
  const backups = join(root, 'backups');

  const manifest = await verifyBackupBundle(backups, fileName);
  assert.equal(manifest.version, 3);
  const discovered = discoverBackupBundles(backups);
  assert.equal(discovered.length, 1);
  assert.equal(discovered[0]?.name, fileName);
  assert.equal(discovered[0]?.compact, true);

  const exported = join(root, fileName);
  const portable = createPortableBundleStream(backups, fileName);
  assert.equal(portable.fileName, fileName);
  await pipeline(portable.stream, createWriteStream(exported));
  assert.equal(archiveCompression(exported), 'zstd');

  const targetDir = join(root, 'target');
  const importedName = await importPortableBundle(exported, targetDir);
  assert.match(importedName, /\.qlbsbak\.tar\.zst$/);
  for (const artifact of bundleArtifactNames(importedName)) {
    assert.ok(existsSync(join(targetDir, artifact)), `thiếu ${artifact} sau nhập`);
  }
  assert.equal(existsSync(join(targetDir, `${backupStem(importedName)}.json.gz`)), false, 'không sinh JSON khi nhập bộ gọn');
  const imported = await verifyBackupBundle(targetDir, importedName);
  assert.equal(imported.version, 3);
  if (imported.version === 3) assert.deepEqual(imported.database.counts, { users: 2, assets: 1 });

  // Sửa một thành phần là kiểm chứng phát hiện.
  writeFileSync(join(backups, pgdumpArtifactName(fileName)), 'bi-sua');
  await assert.rejects(() => verifyBackupBundle(backups, fileName), /SHA-256 thất bại/);
});

test('xoay vòng hỗn hợp gọn + cũ và dọn rác không xoá nhầm bộ gọn', async (t) => {
  if (!hasZstd) return t.skip('máy kiểm thử thiếu zstd (ảnh API có sẵn)');
  const root = mkdtempSync(join(tmpdir(), 'qlbs-backup-compact-rotate-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const compactName = compactBundleFileName('gon-moi');
  await makeCompactBundle(root, compactName);
  const backups = join(root, 'backups');
  // Bộ cũ JSON.gz cũ hơn.
  const legacyName = 'qlbs-2026-01-01T00-00-00-000Z.json.gz';
  writeFileSync(join(backups, legacyName), 'json-cu');
  writeFileSync(join(backups, storageArchiveFileName(legacyName)), 'storage-cu');
  const past = new Date(Date.now() - 86_400_000);
  utimesSync(join(backups, legacyName), past, past);
  utimesSync(join(backups, storageArchiveFileName(legacyName)), past, past);

  // Dọn rác quá hạn: thành phần bộ gọn không phải mồ côi nên giữ nguyên.
  for (const artifact of bundleArtifactNames(compactName)) {
    utimesSync(join(backups, artifact), past, past);
  }
  cleanupBackupTemporaryArtifacts(backups, 3_600_000);
  for (const artifact of bundleArtifactNames(compactName)) {
    assert.ok(existsSync(join(backups, artifact)), `dọn rác xoá nhầm ${artifact}`);
  }

  const removed = rotateBackups(backups, 1);
  assert.deepEqual(removed, [legacyName]);
  assert.equal(existsSync(join(backups, legacyName)), false);
  for (const artifact of bundleArtifactNames(compactName)) {
    assert.ok(existsSync(join(backups, artifact)), `xoay vòng xoá nhầm ${artifact}`);
  }
});
