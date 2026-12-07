import assert from 'node:assert/strict';
import { test } from 'node:test';
import { taskDueInput } from '../../frontend/src/lib/task-due-input';

test('hạn công việc: có ngày, giờ hoặc bỏ trống; không âm thầm mất nhập liệu', () => {
  assert.equal(taskDueInput('2027-01-05', '17:30'), '2027-01-05T10:30:00.000Z');
  assert.equal(taskDueInput('2027-01-05', ''), '2027-01-05T16:59:00.000Z');
  assert.equal(taskDueInput('', ''), null);
  assert.throws(() => taskDueInput('', '17:30'), /chọn ngày/);
  assert.throws(() => taskDueInput('', '', true), /đầy đủ/);
  assert.throws(() => taskDueInput('abc', ''), /không hợp lệ/);
});
