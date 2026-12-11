import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

test('phục hồi backup dùng timeout lớn hơn 60 giây nhưng ngắn hơn proxy Next 15 phút', () => {
  const page = readFileSync(resolve(__dirname, '../../frontend/src/app/(app)/quan-tri/sao-luu/page.tsx'), 'utf8');
  assert.match(page, /apiFetch<RestoreResult>\([^]*?timeoutMs:\s*14\s*\*\s*60\s*\*\s*1000/);
});
