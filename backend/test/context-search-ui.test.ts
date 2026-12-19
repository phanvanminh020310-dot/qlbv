import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

/**
 * Ô tìm kiếm trên cùng phải theo ngữ cảnh phân hệ: ở BHYT tìm ca BHYT,
 * ở HSBA tìm phiếu HSBA, ở tài sản tìm tài sản… không còn mặc định HSBA.
 */
const registry = readFileSync(
  resolve(__dirname, '../../frontend/src/lib/context-search.ts'),
  'utf8',
);
const topbar = readFileSync(
  resolve(__dirname, '../../frontend/src/components/layout/topbar.tsx'),
  'utf8',
);

test('đăng ký ngữ cảnh tìm kiếm phủ các phân hệ chính, mỗi phân hệ gọi API của chính nó', () => {
  const expected: Array<[string, string, string]> = [
    ['bhyt', "'/bhyt'", '/bhyt/cases?q='],
    ['hsba', "'/ho-so-benh-an'", '/hsba/requests?q='],
    ['assets', "'/tai-san'", '/assets?q='],
    ['tasks', "'/cong-viec'", '/tasks?q='],
    ['icd10', "'/quan-tri/ma-icd10'", '/icd10-codes/search?q='],
    ['users', "'/quan-tri/nguoi-dung'", '/users?q='],
    ['departments', "'/quan-tri/khoa-phong'", '/departments?q='],
    ['reports', "'/bao-cao'", '/reports/templates?q='],
  ];
  for (const [key, prefix, api] of expected) {
    assert.ok(registry.includes(`key: '${key}'`), `thiếu phạm vi ${key}`);
    assert.ok(registry.includes(prefix), `thiếu tiền tố route ${prefix}`);
    assert.ok(registry.includes(api), `phạm vi ${key} phải gọi ${api}`);
  }
  // BHYT tôn trọng phạm vi bác sĩ nhờ API ca sẵn có + quyền bhyt.*
  assert.ok(registry.includes('bhyt.doctor'));
  // Placeholder đổi theo phân hệ, không còn placeholder HSBA dùng cho mọi nơi
  assert.ok(registry.includes('Tìm ca BHYT'));
  assert.ok(registry.includes('Tìm tài sản'));
  assert.ok(!topbar.includes('Tìm phiếu sửa HSBA (tên BN'));
});

test('topbar phân giải ngữ cảnh theo route, debounce gợi ý, Enter về danh sách của phân hệ', () => {
  assert.ok(topbar.includes('resolveContextSearch(pathname)'));
  assert.ok(topbar.includes('scope.placeholder'));
  assert.ok(topbar.includes('scope.search(kw)'));
  assert.ok(topbar.includes('scope.listHref(kw)'));
  assert.ok(topbar.includes('}, 300);'), 'gợi ý phải debounce 300ms');
  assert.ok(topbar.includes('ArrowDown') && topbar.includes('ArrowUp') && topbar.includes('Escape'));
  // Không còn nhánh mặc định đẩy mọi tìm kiếm về HSBA
  assert.ok(!topbar.includes("router.push(`/ho-so-benh-an?q="));
  // Quét mã tài sản chỉ còn trong ngữ cảnh tài sản
  assert.ok(topbar.includes("scope?.key === 'assets'"));
});
