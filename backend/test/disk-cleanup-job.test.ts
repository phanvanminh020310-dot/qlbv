import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import test from 'node:test';
import { SCHEDULED_JOBS } from '../src/db/seed-data';

test('tác vụ Dọn đĩa hệ thống có trong danh sách định kỳ', () => {
  const job = SCHEDULED_JOBS.find((j) => j.code === 'DON_DIA_HE_THONG');
  assert.ok(job);
  assert.equal(job.handler, 'system.disk-cleanup');
  assert.equal(job.cron, '0 4 * * 0');
  assert.equal(job.active, true);
});

test('handler dọn đĩa có xem trước và không đụng uploads', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/modules/scheduler/handlers.ts'), 'utf8');
  assert.match(src, /handlers\.set\('system\.disk-cleanup'/);
  assert.match(src, /payload\?\.\['dryRun'\]/);
  const block = src.slice(src.indexOf("handlers.set('system.disk-cleanup'"), src.indexOf('Nhật ký'));
  assert.doesNotMatch(block, /rmSync\(config\.storage\.dir|uploads/);
});

test('migration 0067 chỉ đăng ký tác vụ, không xoá dữ liệu', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../drizzle/0067_tac_vu_don_dia_he_thong.sql'), 'utf8');
  assert.match(sql, /DON_DIA_HE_THONG/);
  assert.match(sql, /ON CONFLICT \("code"\) DO NOTHING/);
  assert.doesNotMatch(sql, /\bDELETE\b|\bDROP\b|\bTRUNCATE\b/i);
});

test('script dọn đĩa máy chủ giữ rollback và không xoá volume', () => {
  const sh = fs.readFileSync(path.join(__dirname, '../../deploy/disk-cleanup.sh'), 'utf8');
  assert.match(sh, /KEEP_ROLLBACK=2/);
  assert.match(sh, /KEEP_IMAGES=3/);
  assert.match(sh, /--max-used-space 10GB/);
  assert.doesNotMatch(sh, /volume (rm|prune)|system prune/);
});
