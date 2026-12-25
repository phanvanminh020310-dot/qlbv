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
