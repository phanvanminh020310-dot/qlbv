/** Hao mòn theo quy định có ngày hiệu lực: kiểm bằng số tính tay + chốt/huỷ thật trên CSDL. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { AccessContext } from '../src/common/types/access-context';
import type { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { AssetBooksService } from '../src/modules/assets/asset-books.service';
import { AssetDepreciationService } from '../src/modules/assets/asset-depreciation.service';
import { AssetsService } from '../src/modules/assets/assets.service';
import { PolicyBook, type PolicyWithRules, type WearAsset } from '../src/modules/assets/depreciation-policy';

const rule = (id: number, name: string, lifeYears: number, annualRate: number, extra = {}) =>
  ({ id, policyId: 2, name, lifeYears, annualRate, keywords: [], categoryIds: [], noThreshold: false, useAssetLife: false, isDefault: false, sortOrder: id, ...extra });
const policy = (id: number, effectiveYear: number, extra = {}) =>
  ({ id, code: `P${id}`, name: `P${id}`, legalBasis: '', effectiveYear, bookIds: [], thresholdCost: 10_000_000, firstYearRule: 'FULL', useAssetRate: false, spreadRemaining: true, active: true, note: '', rules: [], ...extra }) as unknown as PolicyWithRules;
const old = policy(1, 1900, { useAssetRate: true, spreadRemaining: false });
const tt141 = policy(2, 2026, { rules: [rule(1, 'Máy tính', 7, 14.29, { keywords: ['máy tính', 'máy in'] }), rule(2, 'Khác', 5, 20, { isDefault: true }), rule(3, 'Nhà', 25, 4, { keywords: ['nhà cấp iii'], noThreshold: true }), rule(4, 'Điều hoà', 8, 12.5, { categoryIds: [30] })] });
const cats = [{ id: 10, name: 'Máy tính', parentId: null }, { id: 20, name: 'Máy chủ (server)', parentId: null }, { id: 30, name: 'Thiết bị lạnh', parentId: null }, { id: 31, name: 'Máy in nhiệt phòng lạnh', parentId: 30 }, { id: 40, name: 'Nhà cấp III', parentId: null }];
const book = new PolicyBook([old, tt141], cats);
const asset = (startDate: string, extra: Partial<WearAsset> = {}): WearAsset => ({ originalCost: 14_000_000, kind: 'TSCD_HUU_HINH', bookId: 1, categoryId: 10, usefulLifeMonths: 60, annualRate: 20, startDate, accumulated: 0, doneYear: '', ...extra });
const amounts = (b: PolicyBook, a: WearAsset, to: number) => b.wear(a, to).map((w) => [w.year, w.amount]);

test('chuyển thông tư: máy tính 5 năm → 7 năm, phần còn lại chia đều cho số năm còn lại', () => {
  // Dùng từ 2023: 3 năm × 2,8tr = 8,4tr; còn 5,6tr chia 4 năm = 1,4tr/năm.
  assert.deepEqual(amounts(book, asset('2023-05-10'), 2040), [[2023, 2_800_000], [2024, 2_800_000], [2025, 2_800_000], [2026, 1_400_000], [2027, 1_400_000], [2028, 1_400_000], [2029, 1_400_000]]);
  // Mua 2013: đã hết từ 2017, không tính thêm.
  assert.equal(book.wear(asset('2013-01-01'), 2026).at(-1)!.year, 2017);
  // Còn giá trị nhưng đã quá thời gian mới: hết trong 2026.
  assert.deepEqual(amounts(book, asset('2015-01-01', { accumulated: 10_000_000, doneYear: '2025' }), 2030), [[2026, 4_000_000]]);
});

test('tài sản mới 2026: nguyên giá × tỉ lệ, năm cuối lấy phần còn lại, tổng đúng nguyên giá', () => {
  const w = book.wear(asset('2026-11-30'), 2050);
  assert.equal(w[0]!.amount, 2_000_600);
  assert.equal(w.length, 7);
  assert.equal(w.at(-1)!.accumulated, 14_000_000);
  // Thời gian không đổi (5 năm) thì vẫn nguyên giá × 20%.
  assert.deepEqual(amounts(book, asset('2024-01-01', { categoryId: 20 }), 2030).map((x) => x[1]), Array(5).fill(2_800_000));
});

test('ngưỡng 10 triệu, nhà không xét ngưỡng, nhận nhóm: gán tay > loại cha > từ khoá > mặc định', () => {
  assert.equal(book.wear(asset('2020-01-01', { originalCost: 9_999_999 }), 2026).length, 0);
  assert.equal(book.belowThreshold(asset('2026-01-01', { originalCost: 10_000_000 }), 2026), false);
  assert.equal(book.wear(asset('2026-01-01', { originalCost: 5_000_000, categoryId: 40 }), 2026)[0]!.amount, 200_000);
  assert.deepEqual([10, 20, 30, 31, 40, null].map((c) => book.ruleFor(tt141, c).source), ['KEYWORD', 'DEFAULT', 'CATEGORY', 'CATEGORY', 'KEYWORD', 'DEFAULT']);
  assert.equal(book.terms({ ...asset('2026-01-01'), categoryId: null, kind: 'TSCD_VO_HINH', usefulLifeMonths: 36, annualRate: 0 }, 2026).lifeYears, 3);
});

test('thông tư tương lai và quy định riêng của một sổ chỉ cần thêm cấu hình', () => {
  const next = policy(3, 2030, { rules: [rule(9, 'Mới', 10, 10, { isDefault: true })] });
  const duoc = policy(4, 2026, { bookIds: [2], firstYearRule: 'MONTHLY', rules: [rule(8, 'Y tế', 10, 10, { isDefault: true })] });
  const b = new PolicyBook([old, tt141, next, duoc], cats);
  assert.deepEqual([b.policyFor(2025, 1)!.id, b.policyFor(2029, 1)!.id, b.policyFor(2030, 1)!.id, b.policyFor(2031, 2)!.id], [1, 2, 3, 4]);
  const w = b.wear(asset('2026-07-15', { bookId: 2, originalCost: 12_000_000 }), 2060);
  assert.equal(w[0]!.amount, 600_000, '6 tháng của năm đầu');
  assert.equal(w.length, 11);
  assert.equal(w.at(-1)!.accumulated, 12_000_000);
});

test('chốt năm trên CSDL: truy tính, sổ nhập sau chốt bổ sung, không tính trùng, huỷ trả đúng số cũ, khoá quy định đã dùng', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const dir = resolve(__dirname, '../drizzle');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of [...files, '0076_quy_dinh_hao_mon.sql']) for (const part of readFileSync(resolve(dir, f), 'utf8').split('--> statement-breakpoint')) await pg.exec(part);
  await pg.exec(`
    INSERT INTO users (id, username, full_name, password_hash) VALUES (1,'a','A','x'),(2,'b','B','x');
    INSERT INTO asset_categories (id, code, name, path) VALUES (501,'MT','Máy tính','/501/'),(502,'SA','Máy siêu âm','/502/');
    SELECT setval('asset_categories_id_seq', 600);
    INSERT INTO assets (id, code, name, book_id, category_id, original_cost, in_use_date, status, useful_life_months, annual_rate, opening_accumulated, opening_date, accumulated_depreciation) VALUES
      (1,'C1','PC 2023',(select id from asset_books where code='CNTT'),501,14000000,'2023-05-10','DANG_SU_DUNG',60,20,0,null,0),
      (2,'C2','PC rẻ',(select id from asset_books where code='CNTT'),501,9000000,'2023-05-10','DANG_SU_DUNG',60,20,0,null,0),
      (3,'C3','Không giá',(select id from asset_books where code='CNTT'),501,0,'2023-05-10','DANG_SU_DUNG',60,20,0,null,0),
      (4,'C4','PC 2013',(select id from asset_books where code='CNTT'),501,20000000,'2013-05-10','DANG_SU_DUNG',60,20,0,null,0),
      (5,'C5','Có đầu kỳ',(select id from asset_books where code='CNTT'),501,14000000,'2023-05-10','DANG_SU_DUNG',60,20,7000000,'2025-12-31',7000000);
    SELECT setval('assets_id_seq', 100);`);
  const db = drizzle(pg, { schema });
  const dbs = { db } as unknown as DbService;
  const assets = new AssetsService(dbs, { publish() {} } as never, new AssetBooksService(dbs));
  const svc = new AssetDepreciationService(dbs, assets);
  const root = { id: 1, fullName: 'A', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;
  const acc = async () => Object.fromEntries((await pg.query<{ id: number; v: string }>('select id, accumulated_depreciation v from assets order by id')).rows.map((r) => [r.id, Number(r.v)]));
  const before = await acc();

  assert.equal((await svc.policies()).length, 2, 'chạy lại migration không nhân đôi quy định');
  const p = await svc.preview('2026');
  assert.deepEqual(p.lines.map((l) => [l.code, l.catchUp, l.amount]), [['C1', 8_400_000, 1_400_000], ['C4', 20_000_000, 0], ['C5', 0, 1_750_000]]);
  assert.deepEqual([p.skipped.belowThreshold, p.skipped.noCost], [1, 1]);
  assert.deepEqual(await acc(), before, 'xem trước không ghi gì');
  assert.equal((await assets.detail(1, root)).wearPolicy!.accumulated, 9_800_000);

  const run1 = await svc.run('2026', '', root);
  assert.deepEqual(await acc(), { 1: 9_800_000, 2: 0, 3: 0, 4: 20_000_000, 5: 8_750_000 });
  await assert.rejects(() => svc.run('2026', '', root), /Không còn tài sản/);

  // Dược nhập sau khi CNTT đã chốt năm: chốt bổ sung riêng sổ Dược.
  await pg.exec(`INSERT INTO assets (id, code, name, book_id, category_id, original_cost, in_use_date, status, useful_life_months, annual_rate) VALUES (50,'D1','Siêu âm',(select id from asset_books where code='DUOC_TB'),502,500000000,'2026-03-01','DANG_SU_DUNG',60,20)`);
  const duoc = (await pg.query<{ id: number }>(`select id from asset_books where code='DUOC_TB'`)).rows[0]!.id;
  const run2 = await svc.run('2026', 'Dược', root, duoc);
  assert.deepEqual([run2.assetCount, run2.totalAmount], [1, 100_000_000]);
  assert.equal((await svc.runs()).filter((r) => r.status === 'DA_CHOT').length, 2);
  assert.ok((await svc.exportRun(run1.id)).buffer.length > 1000);

  const used = (await svc.policies()).find((x) => x.code === 'TT141-2025')!;
  await assert.rejects(() => svc.savePolicy(used.id, { ...used }), /đã dùng để chốt kỳ 2026/);
  const next = await svc.savePolicy(null, { ...used, code: 'TT-2028', name: 'Thông tư mới', effectiveYear: 2028 });
  assert.equal(next[0]!.code, 'TT-2028');
  await assert.rejects(() => svc.savePolicy(null, { ...used, code: 'SAI', rules: [{ name: 'X', lifeYears: 7, annualRate: 20, isDefault: true }] }), /14\.29/);

  await svc.cancel(run1.id, root);
  assert.deepEqual(await acc(), { ...before, 50: 100_000_000 }, 'huỷ trả cả phần truy tính, không đụng sổ Dược');
});
