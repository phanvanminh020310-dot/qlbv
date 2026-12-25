/** Chính sách giữ nhiều tầng, kiểm tra đĩa và thay kho tệp có đường lui. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertFreeDiskSpace,
  describeRetention,
  manifestFileName,
  restoreStorageArchive,
  rotateBackups,
  selectRetainedBackups,
  writeStorageArchive,
} from '../src/modules/backups/backup-writer';

const DAY = 86_400_000;
/** 23:30 giờ Việt Nam = 16:30 UTC, đúng lịch chạy thật. */
const END = Date.UTC(2026, 11, 24, 16, 30);
const nightly = (daysAgo: number) => {
  const time = END - daysAgo * DAY;
  return { name: `qlbs-${new Date(time).toISOString().replace(/[:.]/g, '-')}.qlbsbak.tar.zst`, sortTimeMs: time };
};
const policy = { keepLast: 3, daily: 7, weekly: 4, monthly: 6 };

test('một năm sao lưu hằng đêm: giữ đủ mốc ngày, tuần, tháng', () => {
  const { required, longTerm } = selectRetainedBackups(Array.from({ length: 365 }, (_, i) => nightly(i)), policy);
  const kept = new Set([...required, ...longTerm]);
  for (let i = 0; i < 7; i++) assert.ok(kept.has(nightly(i).name), `thiếu bản ${i} ngày trước`);
  // Chủ nhật các tuần trước và ngày cuối các tháng trước
  for (const day of ['2026-12-20', '2026-12-13', '2026-12-06', '2026-11-30', '2026-10-31', '2026-09-30', '2026-08-31', '2026-07-31']) {
    assert.ok([...kept].some((name) => name.includes(day)), `thiếu mốc ${day}`);
  }
  assert.ok(kept.size <= 3 + 7 + 4 + 6);
});

test('bản tải lên và bản trước phục hồi không đẩy mất bản tự động', () => {
  const aux = [1, 2, 3, 4, 5].map((n) => ({
    name: `qlbs-2026-12-25T0${n}-00-00-000Z-${n % 2 ? 'truoc-phuc-hoi' : 'tai-len-day-du'}.qlbsbak.tar.zst`,
    sortTimeMs: Date.UTC(2026, 11, 25, n),
  }));
  const { required } = selectRetainedBackups([...aux, nightly(0), nightly(1), nightly(2), nightly(3)], { keepLast: 3 });
  assert.ok([0, 1, 2].every((i) => required.has(nightly(i).name)));
  assert.equal([...required].filter((n) => /truoc|tai-len/.test(n)).length, 3);
});

function fakeBundles(dir: string, days: number) {
  for (let i = 0; i < days; i++) {
    const { name, sortTimeMs } = nightly(i);
    writeFileSync(join(dir, manifestFileName(name)), JSON.stringify({
      format: 'qlbs-backup-bundle', version: 3, createdAt: new Date(sortTimeMs).toISOString(),
      database: { tables: 0, totalRows: 0, counts: {} }, pgdump: { fileName: 'x', sha256: 'a'.repeat(64) }, storage: { fileName: 'y', sha256: 'b'.repeat(64) }, schema: { migrations: [] },
    }));
  }
}

test('đĩa gần đầy chỉ bỏ bản dài hạn cũ nhất, đủ chỗ thì dừng, không đụng nhóm mới nhất', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qlbs-retention-'));
  try {
    fakeBundles(dir, 10);
    let free = 0;
    const removed = rotateBackups(dir, { keepLast: 3, daily: 10, minFreeBytes: 2 }, [], () => free++);
    assert.deepEqual(removed, [nightly(9).name, nightly(8).name]);
    assert.equal(rotateBackups(dir, { keepLast: 3, daily: 10, minFreeBytes: 2 }, [], () => 0).length, 5);
    assert.equal(readdirSync(dir).length, 3, 'đĩa vẫn đầy cũng luôn còn 3 bộ mới nhất');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('thiếu đĩa thì dừng trước với lời giải thích', () => {
  assert.throws(() => assertFreeDiskSpace('/', 1000, 'thử', 10), /Không đủ dung lượng đĩa để thử/);
  assert.doesNotThrow(() => assertFreeDiskSpace('/', 1000, 'thử', null));
  assert.equal(describeRetention({ keepLast: 3 }), 'giữ 3 bộ mới nhất');
});

// tar của Git Bash trên Windows hiểu "C:" là tên máy chủ nên không đọc được đường dẫn tạm.
const canTar = spawnSync('gzip', ['--version']).status === 0
  && spawnSync('tar', ['-cf', join(tmpdir(), 'qlbs-thu-tar.tar'), '-C', __dirname, 'backup-retention.test.ts']).status === 0;
test('thay kho tệp: thành công thì đúng bản sao lưu, archive hỏng thì kho cũ nguyên vẹn', { skip: !canTar }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'qlbs-swap-'));
  try {
    const source = join(root, 'nguon');
    const live = join(root, 'kho');
    mkdirSync(join(source, 'hsba'), { recursive: true });
    mkdirSync(join(live, 'hsba'), { recursive: true });
    writeFileSync(join(source, 'hsba', 'a.pdf'), 'bản sao lưu');
    writeFileSync(join(live, 'hsba', 'a.pdf'), 'đang dùng');
    writeFileSync(join(live, 'moi.jpg'), 'chỉ có ở kho hiện tại');
    const archive = join(root, 'x.storage.tar.gz');
    await writeStorageArchive(source, archive);

    const broken = join(root, 'hong.storage.tar.gz');
    writeFileSync(broken, readFileSync(archive).subarray(0, 40));
    await assert.rejects(restoreStorageArchive(broken, live));
    assert.equal(readFileSync(join(live, 'hsba', 'a.pdf'), 'utf8'), 'đang dùng');
    assert.deepEqual(readdirSync(live).sort(), ['hsba', 'moi.jpg']);

    await restoreStorageArchive(archive, live);
    assert.equal(readFileSync(join(live, 'hsba', 'a.pdf'), 'utf8'), 'bản sao lưu');
    assert.equal(existsSync(join(live, 'moi.jpg')), false);
    assert.deepEqual(readdirSync(live), ['hsba'], 'không để sót thư mục tráo');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
