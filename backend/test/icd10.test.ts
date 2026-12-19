import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeText, parseIcd10 } from '../src/modules/icd10/icd10.util';
test('parseIcd10 chuẩn hóa mã, chương, mã cha, ký hiệu', () => {
  const a = parseIcd10('a00.0', 'Bệnh tả');
  assert.equal(a?.codeNormalized, 'A00.0'); assert.equal(a?.parentCode, 'A00'); assert.equal(a?.chapterCode, 'I');
  const b = parseIcd10('A06.4†', 'Áp xe gan do a-míp');
  assert.equal(b?.codeNormalized, 'A06.4'); assert.equal(b?.marker, '†');
  assert.equal(parseIcd10('18', '22'), null);
  assert.equal(normalizeText('Viêm phổi'), 'viem phoi');
});
