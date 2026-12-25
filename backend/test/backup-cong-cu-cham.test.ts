/** Công cụ pg_dump trả lời chậm một lần không được khiến máy chủ tưởng là thiếu mãi. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toolVersion } from '../src/modules/backups/backup-v2';

const fake = (results: object[]) => {
  let calls = 0;
  const run = (() => results[Math.min(calls++, results.length - 1)]) as never;
  return { run, calls: () => calls };
};
const slow = { status: null, stdout: '', error: Object.assign(new Error('chậm'), { code: 'ETIMEDOUT' }) };
const missing = { status: null, stdout: '', error: Object.assign(new Error('thiếu'), { code: 'ENOENT' }) };
const good = { status: 0, stdout: 'pg_dump (PostgreSQL) 16.15\n' };

test('quá giờ thì thử lại, không nhớ kết quả hỏng, chỉ nhớ kết quả tốt', () => {
  assert.equal(toolVersion('cc1', fake([slow, good]).run), 'pg_dump (PostgreSQL) 16.15');
  assert.equal(toolVersion('cc2', fake([slow, slow]).run), null);
  assert.equal(toolVersion('cc2', fake([good]).run), 'pg_dump (PostgreSQL) 16.15');
  const later = fake([missing]);
  assert.equal(toolVersion('cc2', later.run), 'pg_dump (PostgreSQL) 16.15');
  assert.equal(later.calls(), 0);
  const none = fake([missing, good]);
  assert.equal(toolVersion('cc3', none.run), null);
  assert.equal(none.calls(), 1);
});
