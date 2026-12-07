import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resolve } from 'node:path';

test('bảng chấm công chỉ có nút xuất Excel và giữ nút In', () => {
  const page = readFileSync(resolve(process.cwd(), '../frontend/src/app/(app)/cham-cong-truc/page.tsx'), 'utf8');
  const exports = page.split('\n').find((line) => line.includes('{canExport && <><Button'));
  assert.ok(exports);
  assert.ok(exports.includes("openExport('xlsx')"));
  assert.ok(!exports.includes("openExport('docx')"));
  assert.ok(!exports.includes("openExport('pdf')"));
  assert.ok(page.includes('<PrintButton docType="BANG_CHAM_CONG"'));
});
