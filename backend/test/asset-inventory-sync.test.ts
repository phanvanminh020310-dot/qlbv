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
import { AssetInventoryService } from '../src/modules/assets/asset-inventory.service';
import { AssetAuditService } from '../src/modules/assets/asset-audit.service';
import { syncRunningInventories } from '../src/modules/assets/asset-inventory-sync';
import { AssetTransactionsService } from '../src/modules/assets/asset-transactions.service';
import { AssetsService } from '../src/modules/assets/assets.service';

test('đồng bộ có kiểm soát: thêm mới tự vào đợt, sửa giữ chốt sổ, xoá cảnh báo + đánh dấu, phụ lục in, đợt khoá không đồng bộ', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const run = async (file: string) => {
    for (const part of readFileSync(resolve(__dirname, '../drizzle', file), 'utf8').split('--> statement-breakpoint')) await pg.exec(part);
  };
  for (const m of readdirSync(resolve(__dirname, '../drizzle')).filter((f) => f.endsWith('.sql')).sort()) await run(m);
  await pg.exec(`
    INSERT INTO departments (id, code, name) VALUES (901, 'A1', 'A1 - Khoa Nội'), (902, 'B5', 'B5 - Gây mê');
    INSERT INTO assets (id, code, name, department_id, book_id, original_cost, acquisition_date, condition, status) VALUES
      (1, 'CNTT-MT-1', 'Máy tính 1', 901, (select id from asset_books where code='CNTT'), 100, '2024-01-01', 'TOT', 'DANG_SU_DUNG'),
      (2, 'CNTT-MT-2', 'Máy tính 2', 902, (select id from asset_books where code='CNTT'), 200, '2024-01-01', 'TOT', 'DANG_SU_DUNG');
    INSERT INTO asset_inventories (id, code, name, status, scope, snapshot_at, created_by_name) VALUES
      (1, 'KK-SYNC', 'Kiểm kê đồng bộ', 'DANG_KIEM_KE', '{"departmentIds":[901]}', now(), 'Quản trị'),
      (2, 'KK-DONE', 'Kiểm kê đã hoàn tất', 'HOAN_TAT', '{"departmentIds":[901]}', now(), 'Quản trị');
    INSERT INTO asset_inventory_items (id, inventory_id, asset_id, expected, book_department_id, book_condition, book_cost, check_state, result) VALUES
      (1, 1, 1, true, 901, 'TOT', 100, 'CHUA_KIEM', ''),
      (2, 2, 1, true, 901, 'TOT', 100, 'CO', 'KHOP');
    SELECT setval('assets_id_seq', 100); SELECT setval('asset_inventory_items_id_seq', 100); SELECT setval('asset_inventories_id_seq', 100);
  `);
  const db = drizzle(pg, { schema });
  const dbs = { db } as unknown as DbService;
  const books = new AssetBooksService(dbs);
  const assets = new AssetsService(dbs, { publish() {} } as never, books);
  const svc = new AssetInventoryService(dbs, assets, {} as never, { get: async (_k: string, d: unknown) => d } as never, { publish() {} } as never);
  const admin = { id: 1, fullName: 'Quản trị', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;
  const itemsOf = async (inv: number) => (await pg.query<Record<string, unknown>>(
    `select asset_id, expected, check_state, sync_state, sync_note, book_department_id, snapshot from asset_inventory_items where inventory_id=${inv} order by id`,
  )).rows;

  // Thêm mới thuộc phạm vi (khoa A1) → tự vào đợt đang chạy, chưa kiểm, đánh dấu bổ sung; đợt hoàn tất không đồng bộ
  const created = await assets.create({ name: 'Quét vân tay mới', departmentId: 901, originalCost: 500 }, admin) as { id: number };
  let rows = await itemsOf(1);
  assert.equal(rows.length, 2);
  assert.equal(rows[1]!.asset_id, created.id);
  assert.equal(rows[1]!.expected, true);
  assert.equal(rows[1]!.check_state, 'CHUA_KIEM');
  assert.equal(rows[1]!.sync_state, 'BO_SUNG');
  assert.equal((await itemsOf(2)).length, 1, 'đợt đã hoàn tất không đồng bộ');

  // Thêm mới ngoài phạm vi (khoa B5) → không vào đợt
  await assets.create({ name: 'Máy khoa khác', departmentId: 902, originalCost: 300 }, admin);
  assert.equal((await itemsOf(1)).length, 2);

  // Sửa hồ sơ tài sản trong đợt: dòng cập nhật theo, snapshot giữ giá trị chốt sổ + lịch sử
  await assets.update(1, { name: 'Máy tính 1 (đã sửa)', condition: 'KHA' }, admin);
  rows = await itemsOf(1);
  const snap = rows[0]!.snapshot as { book: { name: string; condition: string }; changes: unknown[] };
  assert.equal(snap.book.name, 'Máy tính 1', 'giữ tên lúc chốt sổ');
  assert.equal(snap.book.condition, 'TOT');
  assert.equal(snap.changes.length, 1);
  assert.match(String(rows[0]!.sync_note), /đã sửa trong đợt/);

  // Quét thêm tài sản ngoài sổ (Thừa) ở khoa thực tế B5 → tiến độ tính theo khoa thực tế
  await svc.scan(1, { scans: [{ code: 'CNTT-MT-2', departmentId: 902, method: 'MANUAL' }] }, admin);
  const detail = await svc.detail(1, admin);
  const b5 = detail.byDepartment.find((d) => d.departmentId === 902);
  assert.ok(b5 && b5.extra === 1, 'dòng Thừa tính tiến độ theo khoa thực tế');

  // Xoá tài sản đang trong đợt: chưa xác nhận → chặn cảnh báo; xác nhận → đánh dấu, dòng còn nguyên
  await assert.rejects(() => assets.remove(created.id, admin), /đợt kiểm kê đang chạy/);
  await assets.remove(created.id, admin, true);
  rows = await itemsOf(1);
  const deleted = rows.find((r) => r.asset_id === created.id)!;
  assert.equal(deleted.sync_state, 'DA_XOA');
  assert.match(String(deleted.sync_note), /đã bị xoá trong đợt/);

  // Bản in tổng hợp có phụ lục (PDF hợp lệ), in theo khoa thực tế của dòng Thừa không lỗi
  const pdf = await svc.renderSummary(1, admin, {});
  assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
  const pdfB5 = await svc.renderSummary(1, admin, { departmentIds: [902] });
  assert.equal(pdfB5.buffer.subarray(0, 5).toString(), '%PDF-');
});

test('đối chiếu tự vá phần lệch cũ, đi theo chứng từ, không tạo thiếu/sai vị trí giả', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  for (const m of readdirSync(resolve(__dirname, '../drizzle')).filter((f) => f.endsWith('.sql')).sort()) {
    for (const part of readFileSync(resolve(__dirname, '../drizzle', m), 'utf8').split('--> statement-breakpoint')) await pg.exec(part);
  }
  // Tái hiện đúng tình trạng máy thật: tài sản đã xoá/sửa/thêm TRƯỚC khi có đồng bộ, dòng kiểm kê không hề được đánh dấu.
  await pg.exec(`
    INSERT INTO departments (id, code, name) VALUES (901, 'A1', 'Khoa A'), (902, 'B5', 'Khoa B');
    INSERT INTO users (id, username, full_name, password_hash) VALUES (1,'root','Quản trị','x');
    INSERT INTO assets (id, code, name, department_id, book_id, original_cost, acquisition_date, condition, status, deleted_at)
      SELECT v.id, v.code, v.name, v.dept, (select id from asset_books where code='CNTT'), v.cost, '2024-01-01', 'TOT', 'DANG_SU_DUNG', v.del::timestamptz
      FROM (VALUES (1,'M1','Còn nguyên',901,100,null),(2,'M2~DEL2','Đã xoá',901,200,'2026-12-25'),(3,'M3','Đã đổi khoa',902,300,null),(4,'M4','Thêm sau',901,400,null),(5,'M5','Đã đếm',901,500,null)) v(id,code,name,dept,cost,del);
    INSERT INTO asset_inventories (id, code, name, status, scope, snapshot_at, created_by_name, blind) VALUES (1, 'KK-1', 'Đợt lớn', 'DANG_KIEM_KE', '{}', now(), 'QT', false), (2, 'KK-0', 'Đã khoá', 'CHO_DUYET', '{}', now(), 'QT', false);
    INSERT INTO asset_inventory_items (inventory_id, asset_id, expected, book_department_id, book_status, book_condition, book_cost, book_value, check_state, result, actual_department_id, actual_condition) VALUES
      (1,1,true,901,'DANG_SU_DUNG','TOT',100,100,'CHUA_KIEM','',null,''),(1,2,true,901,'DANG_SU_DUNG','TOT',200,200,'CHUA_KIEM','',null,''),
      (1,3,true,901,'DANG_SU_DUNG','TOT',300,300,'CHUA_KIEM','',null,''),(1,5,true,901,'DANG_SU_DUNG','TOT',500,500,'CO','KHOP',901,'TOT'),
      (2,2,true,901,'DANG_SU_DUNG','TOT',200,200,'KHONG_THAY','THIEU',null,'');
    SELECT setval('assets_id_seq', 100);
  `);
  const db = drizzle(pg, { schema });
  const dbs = { db } as unknown as DbService;
  const quiet = { publish() {} } as never;
  const assets = new AssetsService(dbs, quiet, new AssetBooksService(dbs), new AssetAuditService(dbs));
  const txs = new AssetTransactionsService(dbs, assets, quiet);
  const svc = new AssetInventoryService(dbs, assets, txs, { get: async (_k: string, d: unknown) => d } as never, quiet);
  const root = { id: 1, fullName: 'Quản trị', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;
  const item = async (assetId: number) => (await pg.query<Record<string, unknown>>(`select * from asset_inventory_items where inventory_id=1 and asset_id=${assetId}`)).rows[0]!;

  // Chỉ cần mở đợt là số liệu tự đúng.
  const d = await svc.detail(1, root);
  assert.equal(d.stats.expected, 4, '5 tài sản trừ 1 đã xoá');
  assert.equal(d.stats.expectedCost, 100 + 300 + 400 + 500);
  assert.equal((await item(2)).sync_state, 'DA_XOA');
  assert.equal((await item(3)).book_department_id, 902);
  assert.equal(((await item(3)).snapshot as { book: { departmentId: number } }).book.departmentId, 901, 'vẫn giữ số lúc chốt sổ');
  assert.equal((await item(4)).sync_state, 'BO_SUNG');
  assert.deepEqual((await svc.items(1, {}, root)).items.map((i) => i.assetId).sort(), [1, 3, 4, 5]);
  assert.deepEqual((await svc.items(1, { removed: 'true' }, root)).items.map((i) => [i.assetId, i.code]), [[2, 'M2']]);
  assert.equal(await db.transaction((tx) => syncRunningInventories(tx as never)), 0, 'đối chiếu lần hai không còn gì để sửa');
  assert.equal((await pg.query<{ s: string }>(`select sync_state s from asset_inventory_items where inventory_id=2`)).rows[0]!.s, '', 'đợt đã khoá giữ nguyên');

  // Điều chuyển + báo hỏng bằng chứng từ sau khi đã đếm: vẫn KHỚP, sổ đi theo.
  const move = await txs.create({ type: 'DIEU_CHUYEN', toDepartmentId: 902, items: [{ assetId: 5 }] }, root) as unknown as { id: number };
  await txs.approve(move.id, root);
  assert.deepEqual([(await item(5)).book_department_id, (await item(5)).result], [902, 'KHOP']);
  const broken = await txs.create({ type: 'BAO_HONG', items: [{ assetId: 5 }] }, root) as unknown as { id: number };
  await txs.approve(broken.id, root);
  assert.deepEqual([(await item(5)).book_condition, (await item(5)).actual_condition, (await item(5)).result], ['HONG', 'HONG', 'KHOP']);
  await txs.cancelApproved(broken.id, root, 'nhầm');
  assert.equal((await item(5)).book_condition, 'TOT');

  // Báo mất khi chưa đếm → ra khỏi danh sách; quét thấy lại → tính là thừa.
  const lost = await txs.create({ type: 'BAO_MAT', items: [{ assetId: 1 }] }, root) as unknown as { id: number };
  await txs.approve(lost.id, root);
  assert.equal((await item(1)).sync_state, 'NGOAI_PHAM_VI');
  assert.equal((await svc.detail(1, root)).stats.expected, 3);
  await svc.scan(1, { scans: [{ code: 'M1' }] }, root);
  assert.deepEqual([(await item(1)).result, (await item(1)).sync_state], ['THUA', '']);

  // Xoá ngay trước lúc khoá sổ bằng đường không qua phần mềm: khoá sổ vẫn không báo thiếu oan.
  await pg.exec(`update assets set deleted_at = now(), code = 'M3~DEL3' where id = 3`);
  const done = await svc.finish(1, {}, root);
  assert.equal(done.stats.THIEU, 1, 'chỉ còn M4 chưa kiểm');
  const pdf = await svc.renderSummary(1, root, {});
  assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
});
