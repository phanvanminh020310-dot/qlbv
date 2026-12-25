import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { AccessContext } from '../src/common/types/access-context';
import type { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { AssetBooksService } from '../src/modules/assets/asset-books.service';
import { AssetInventoryService } from '../src/modules/assets/asset-inventory.service';
import { AssetsService } from '../src/modules/assets/assets.service';

test('kiểm kê hàng loạt: xem trước, không ghi đè dòng đã kiểm, bỏ qua dòng đã lập chứng từ, ghi lịch sử', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const run = async (file: string) => {
    for (const part of readFileSync(resolve(__dirname, '../drizzle', file), 'utf8').split('--> statement-breakpoint')) await pg.exec(part);
  };
  for (const m of ['0000_init_khoi_tao.sql', '0006_phan_he_tai_san.sql', '0007_kiem_ke_tai_san.sql', '0049_so_thiet_bi_cntt.sql', '0050_so_thiet_bi_lien_ket.sql', '0051_so_quan_ly_tai_san.sql', '0053_tang_cuong_toan_ven_tai_san.sql', '0054_bo_rang_buoc_xoa_mem_tai_san.sql']) await run(m);
  await pg.exec(`
    INSERT INTO departments (id, code, name) VALUES (901, 'A1', 'A1 - Khoa Nội'), (902, 'B5', 'B5 - Gây mê');
    INSERT INTO assets (id, code, name, department_id, book_id, original_cost, acquisition_date, condition, status) VALUES
      (1, 'CNTT-MT-1', 'Máy tính 1', 901, (select id from asset_books where code='CNTT'), 100, '2024-01-01', 'TOT', 'DANG_SU_DUNG'),
      (2, 'CNTT-MT-2', 'Máy tính 2', 902, (select id from asset_books where code='CNTT'), 100, '2024-01-01', 'TOT', 'DANG_SU_DUNG'),
      (3, 'CNTT-MT-3', 'Máy tính 3', 901, (select id from asset_books where code='CNTT'), 100, '2024-01-01', 'TOT', 'DANG_SU_DUNG'),
      (4, 'CNTT-MT-4', 'Máy tính 4', 901, (select id from asset_books where code='CNTT'), 100, '2024-01-01', 'TOT', 'DANG_SU_DUNG');
    INSERT INTO asset_inventories (id, code, name, status, scope, created_by_name)
      VALUES (1, 'KK-BULK', 'Kiểm kê thử hàng loạt', 'DANG_KIEM_KE', '{}', 'Quản trị');
    INSERT INTO asset_inventory_items (id, inventory_id, asset_id, expected, book_department_id, book_condition, check_state, result, checked_by_name, resolution_tx_id) VALUES
      (1, 1, 1, true, 901, 'TOT', 'CHUA_KIEM', '', '', null),
      (2, 1, 2, true, 902, 'TOT', 'CHUA_KIEM', '', '', null),
      (3, 1, 3, true, 901, 'TOT', 'CO', 'KHOP', 'Người cũ', null),
      (4, 1, 4, true, 901, 'TOT', 'CHUA_KIEM', '', '', 99);
  `);
  const db = drizzle(pg, { schema });
  const dbs = { db } as unknown as DbService;
  const books = new AssetBooksService(dbs);
  const assets = new AssetsService(dbs, { publish() {} } as never, books);
  const svc = new AssetInventoryService(dbs, assets, {} as never, { get: async (_k: string, d: unknown) => d } as never, { publish() {} } as never);
  const admin = { id: 1, fullName: 'Quản trị', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;

  const preview = await svc.bulkPreview(1, { itemIds: [1, 2, 3, 4] }, admin);
  assert.equal(preview.total, 4);
  assert.equal(preview.eligible, 2);
  assert.equal(preview.skippedAlreadyChecked, 1);
  assert.equal(preview.skippedResolved, 1);
  assert.equal(preview.departments, 2);

  const r = await svc.bulkMark(1, { itemIds: [1, 2, 3, 4], checkState: 'CO', actualCondition: 'KHA', checkedByName: 'Nguyễn Văn Kiểm', note: 'Kiểm tại phòng' }, admin);
  assert.equal(r.updated, 2);
  const rows = (await pg.query<{ id: number; check_state: string; result: string; actual_condition: string; checked_by_name: string; note: string }>(
    `select id, check_state, result, actual_condition, checked_by_name, note from asset_inventory_items order by id`,
  )).rows;
  assert.deepEqual(rows.map((x) => x.check_state), ['CO', 'CO', 'CO', 'CHUA_KIEM']);
  assert.equal(rows[0]!.result, 'SAI_TINH_TRANG');
  assert.equal(rows[0]!.checked_by_name, 'Nguyễn Văn Kiểm');
  assert.equal(rows[0]!.note, 'Kiểm tại phòng');
  assert.equal(rows[2]!.checked_by_name, 'Người cũ', 'dòng đã kiểm không bị ghi đè khi không chọn ghi đè');
  const events = (await pg.query<{ c: number }>(`select count(*)::int c from asset_events where event_type='INVENTORY'`)).rows[0]!.c;
  assert.equal(events, 2);

  // Chọn tất cả theo lọc + ghi đè rõ ràng mới đụng dòng đã kiểm, vẫn bỏ qua dòng đã lập chứng từ
  const r2 = await svc.bulkMark(1, { selectAllFiltered: true, filter: { departmentId: '901' }, checkState: 'KHONG_THAY', overwriteChecked: true }, admin);
  assert.equal(r2.updated, 2);
  const after = (await pg.query<{ id: number; check_state: string }>(`select id, check_state from asset_inventory_items order by id`)).rows;
  assert.deepEqual(after.map((x) => x.check_state), ['KHONG_THAY', 'CO', 'KHONG_THAY', 'CHUA_KIEM']);
});
