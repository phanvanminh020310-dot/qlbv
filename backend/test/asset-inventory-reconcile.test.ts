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
import { AssetInventorySyncService } from '../src/modules/assets/asset-inventory-sync.service';
import { AssetTransactionsService } from '../src/modules/assets/asset-transactions.service';
import { AssetsService } from '../src/modules/assets/assets.service';

/**
 * Cảnh lệch kiểu dữ liệu thật qlbv: đợt đang chạy còn dòng của hồ sơ đã xoá mềm,
 * hồ sơ ra khỏi phạm vi, tài sản thuộc phạm vi chưa có dòng, dòng Thừa thuộc phạm vi.
 * Đối soát phải đưa mẫu số hiệu lực khớp danh sách tài sản thuộc phạm vi, giữ tombstone
 * đối chiếu, chạy lại lần hai 0 thay đổi; khoá số liệu không biến tombstone thành Thiếu;
 * chứng từ điều chuyển duyệt/huỷ duyệt đồng bộ ngay trong cùng giao dịch.
 */
test('đối soát kiểm kê: mẫu số hiệu lực khớp phạm vi, idempotent, finish không biến tombstone thành thiếu, chứng từ điều chuyển đồng bộ', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const run = async (file: string) => {
    for (const part of readFileSync(resolve(__dirname, '../drizzle', file), 'utf8').split('--> statement-breakpoint')) await pg.exec(part);
  };
  for (const m of readdirSync(resolve(__dirname, '../drizzle')).filter((f) => f.endsWith('.sql')).sort()) await run(m);
  await pg.exec(`
    INSERT INTO users (id, username, full_name, password_hash) VALUES (1, 'admin', 'Quản trị', 'x'), (2, 'duyet', 'Người duyệt', 'x');
    INSERT INTO departments (id, code, name) VALUES (901, 'A1', 'A1 - Khoa Nội'), (902, 'B5', 'B5 - Gây mê');
    INSERT INTO assets (id, code, name, department_id, book_id, original_cost, acquisition_date, condition, status, deleted_at) VALUES
      (1, 'CNTT-MT-1', 'Máy 1', 901, (select id from asset_books where code='CNTT'), 100, '2024-01-01', 'TOT', 'DANG_SU_DUNG', NULL),
      (2, 'CNTT-MT-2', 'Máy 2', 901, (select id from asset_books where code='CNTT'), 200, '2024-01-01', 'TOT', 'DANG_SU_DUNG', NULL),
      (3, 'CNTT-MT-3~DEL3', 'Máy 3 đã xoá', 901, (select id from asset_books where code='CNTT'), 300, '2024-01-01', 'TOT', 'DANG_SU_DUNG', now()),
      (9, 'CNTT-MT-9~DEL9', 'Máy 9 đã xoá', 901, (select id from asset_books where code='CNTT'), 900, '2024-01-01', 'TOT', 'DANG_SU_DUNG', now()),
      (4, 'CNTT-MT-4', 'Máy 4 khoa khác', 902, (select id from asset_books where code='CNTT'), 400, '2024-01-01', 'TOT', 'DANG_SU_DUNG', NULL),
      (5, 'CNTT-MT-5', 'Máy 5 chưa có dòng', 901, (select id from asset_books where code='CNTT'), 500, '2024-01-01', 'TOT', 'DANG_SU_DUNG', NULL),
      (6, 'CNTT-MT-6', 'Máy 6 thừa thuộc phạm vi', 901, (select id from asset_books where code='CNTT'), 600, '2024-01-01', 'TOT', 'DANG_SU_DUNG', NULL),
      (7, 'CNTT-MT-7', 'Máy 7 thừa ngoài phạm vi', 902, (select id from asset_books where code='CNTT'), 700, '2024-01-01', 'TOT', 'DANG_SU_DUNG', NULL),
      (8, 'CNTT-MT-8', 'Máy 8 sổ cũ', 901, (select id from asset_books where code='CNTT'), 800, '2024-01-01', 'TOT', 'DANG_SU_DUNG', NULL);
    INSERT INTO asset_inventories (id, code, name, status, scope, snapshot_at, created_by, created_by_name) VALUES
      (1, 'KK-2026-001', 'Kiểm kê lệch', 'DANG_KIEM_KE', '{"departmentIds":[901],"includeStore":false}', now(), 1, 'Quản trị');
    INSERT INTO asset_inventory_items
      (id, inventory_id, asset_id, expected, book_department_id, book_condition, book_status, book_cost, book_value, check_state, actual_department_id, actual_condition, result, scanned_code) VALUES
      (1, 1, 1, true, 901, 'TOT', 'DANG_SU_DUNG', 100, 100, 'CO', 901, 'TOT', 'KHOP', ''),
      (2, 1, 2, true, 901, 'TOT', 'DANG_SU_DUNG', 200, 200, 'CHUA_KIEM', NULL, '', '', ''),
      (3, 1, 3, true, 901, 'TOT', 'DANG_SU_DUNG', 300, 300, 'CHUA_KIEM', NULL, '', '', ''),
      (9, 1, 9, true, 901, 'TOT', 'DANG_SU_DUNG', 900, 900, 'CHUA_KIEM', NULL, '', '', ''),
      (4, 1, 4, true, 902, 'TOT', 'DANG_SU_DUNG', 400, 400, 'CHUA_KIEM', NULL, '', '', ''),
      (6, 1, 6, false, 901, 'TOT', 'DANG_SU_DUNG', 600, 600, 'CO', 901, 'TOT', 'THUA', 'CNTT-MT-6'),
      (7, 1, 7, false, 902, 'TOT', 'DANG_SU_DUNG', 700, 700, 'CO', 902, 'TOT', 'THUA', 'CNTT-MT-7'),
      (8, 1, 8, true, 902, 'TOT', 'DANG_SU_DUNG', 999, 999, 'CHUA_KIEM', NULL, '', '', '');
    SELECT setval('assets_id_seq', 100); SELECT setval('asset_inventory_items_id_seq', 100); SELECT setval('asset_inventories_id_seq', 100);
  `);
  const db = drizzle(pg, { schema });
  const dbs = { db } as unknown as DbService;
  const books = new AssetBooksService(dbs);
  const assets = new AssetsService(dbs, { publish() {} } as never, books);
  const sync = new AssetInventorySyncService(dbs);
  const txs = new AssetTransactionsService(dbs, assets, { publish() {} } as never);
  const svc = new AssetInventoryService(dbs, assets, txs, { get: async (_k: string, d: unknown) => d } as never, { publish() {} } as never, sync);
  const admin = { id: 1, fullName: 'Quản trị', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;
  const approver = { id: 2, fullName: 'Người duyệt', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;
  const q = async <T = Record<string, unknown>>(sqlText: string) => (await pg.query<T>(sqlText)).rows;
  const itemOf = async (assetId: number) =>
    (await q(`select * from asset_inventory_items where inventory_id=1 and asset_id=${assetId}`))[0]!;

  // Trước đối soát: mẫu số thô 6 dòng expected nhưng tài sản thuộc phạm vi chỉ 5 (1,2,5,6,8)
  const [raw] = await q<{ expected: number; scope_assets: number }>(`
    select (select count(*)::int from asset_inventory_items where inventory_id=1 and expected) as expected,
           (select count(*)::int from assets where deleted_at is null and status='DANG_SU_DUNG' and department_id=901) as scope_assets`);
  assert.equal(raw!.expected, 6, 'trước sync mẫu số lệch (gồm hồ sơ đã xoá/ngoài phạm vi, thiếu máy 5/6)');
  assert.equal(raw!.scope_assets, 5);

  // Đối soát lần 1
  const c1 = await sync.reconcileInventory(1, 'Hệ thống (đối soát khi khởi động)');
  assert.ok(c1);
  assert.equal(c1.markedDeleted, 2, 'hai hồ sơ đã xoá mềm thành DA_XOA');
  assert.equal(c1.markedOutOfScope, 1, 'máy khoa khác thành NGOAI_PHAM_VI');
  assert.equal(c1.added, 1, 'máy 5 thuộc phạm vi được bổ sung');
  assert.equal(c1.promoted, 1, 'máy 6 Thừa thuộc phạm vi được nâng vào sổ');
  assert.equal(c1.refreshed, 1, 'máy 8 làm tươi book*');
  assert.equal(c1.effectiveExpected, 5, 'mẫu số hiệu lực giảm 6 → 5, khớp tài sản thuộc phạm vi');
  assert.equal(c1.scopeAssets, 5);
  assert.equal(c1.effectiveTotal, 6, 'tổng hiệu lực = 5 theo sổ + 1 Thừa còn tồn tại (máy 7)');
  assert.equal((await itemOf(3)).sync_state, 'DA_XOA');
  assert.equal((await itemOf(3)).scanned_code, 'CNTT-MT-3', 'tombstone giữ mã gốc');
  assert.equal((await itemOf(4)).sync_state, 'NGOAI_PHAM_VI');
  assert.equal((await itemOf(5)).sync_state, 'BO_SUNG');
  assert.equal((await itemOf(5)).check_state, 'CHUA_KIEM', 'bổ sung chưa kiểm');
  assert.equal((await itemOf(6)).expected, true);
  assert.equal((await itemOf(6)).result, 'KHOP', 'nâng Thừa giữ trạng thái đã thấy, tính lại kết quả');
  const item8 = await itemOf(8);
  assert.equal(item8.book_department_id, 901);
  assert.equal(Number(item8.book_cost), 800);
  assert.equal((item8.snapshot as { book: { departmentId: number; cost: number } }).book.departmentId, 902, 'snapshot chốt sổ giữ nguyên');
  assert.equal((item8.snapshot as { book: { cost: number } }).book.cost, 999);

  // Idempotent: lần hai 0 thay đổi, audit counts chỉ ghi một dòng
  const c2 = await sync.reconcileInventory(1, 'Hệ thống (đối soát khi khởi động)');
  assert.equal(c2!.changed, 0, 'đối soát lần hai không thay đổi gì');
  const audits = await q(`select id from audit_logs where entity='INVENTORY' and entity_id='1'`);
  assert.equal(audits.length, 1, 'audit counts ghi một dòng cho đợt có thay đổi');

  // Thống kê/tiến độ khoa chỉ tính dòng hiệu lực
  const detail = await svc.detail(1, admin);
  assert.equal(detail.stats.expected, 5);
  assert.equal(detail.stats.checked, 2);
  assert.equal(detail.stats.pending, 3);
  assert.equal(detail.stats.THUA, 1);
  assert.equal(detail.stats.deletedCount, 2);
  assert.equal(detail.stats.outOfScopeCount, 1);
  assert.equal(detail.stats.effectiveTotal, 6);
  assert.equal(detail.byDepartment.reduce((sum, r) => sum + r.expected, 0), 5, 'tiến độ khoa cộng lại bằng mẫu số hiệu lực');

  // Kiểm kê hàng loạt bỏ qua tombstone
  const bulk = await svc.bulkPreview(1, { itemIds: [3, 2] }, admin);
  assert.equal(bulk.total, 1, 'bulk check chỉ nhận dòng hiệu lực');

  // Chứng từ điều chuyển duyệt → ra khỏi phạm vi ngay; huỷ duyệt → trở lại sổ đợt
  const tx = (await txs.create(
    { type: 'DIEU_CHUYEN', toDepartmentId: 902, items: [{ assetId: 1 }] },
    admin,
  )) as { id: number };
  await txs.approve(tx.id, approver);
  assert.equal((await itemOf(1)).sync_state, 'NGOAI_PHAM_VI', 'điều chuyển khỏi phạm vi đồng bộ ngay khi duyệt');
  assert.equal((await svc.detail(1, admin)).stats.expected, 4, 'mẫu số giảm ngay sau chứng từ');
  await txs.cancelApproved(tx.id, approver, 'Duyệt nhầm để kiểm tra đồng bộ');
  assert.equal((await itemOf(1)).sync_state, 'BO_SUNG', 'huỷ chứng từ đưa hồ sơ trở lại phạm vi');
  assert.equal((await svc.detail(1, admin)).stats.expected, 5);

  // Dòng đã kiểm và đã lập chứng từ báo hỏng: thu hồi/đổi hồ sơ sau đó không ghi đè
  // sổ sách + kết quả tại thời điểm kiểm (vẫn Có + Khác tình trạng, không thành Khớp/Sai vị trí)
  await pg.exec(`
    UPDATE assets SET status='HONG', condition='HONG' WHERE id=1;
    UPDATE asset_inventory_items
       SET check_state='CO', actual_department_id=901, actual_condition='HONG',
           result='SAI_TINH_TRANG', resolution='BAO_HONG', resolution_tx_id=999
     WHERE inventory_id=1 AND asset_id=1;
  `);
  const cResolved = await sync.reconcileInventory(1, 'Hệ thống (đối soát khi khởi động)');
  assert.equal(cResolved!.changed, 0, 'đối soát không ghi đè dòng đã lập chứng từ xử lý');
  assert.equal((await itemOf(1)).book_condition, 'TOT');
  assert.equal((await itemOf(1)).result, 'SAI_TINH_TRANG');

  // Quét mã hồ sơ đã xoá: trỏ tombstone, không tạo dòng Chưa có hồ sơ
  const scanDeleted = await svc.scan(1, { scans: [{ code: 'CNTT-MT-3', method: 'MANUAL' }] }, admin);
  assert.equal(scanDeleted.results[0]!.outcome, 'DELETED');
  assert.equal((scanDeleted.stats as { KHONG_RO: number }).KHONG_RO, 0);

  // Tài sản thuộc phạm vi lọt qua đường ghi lạ (chèn thẳng) rồi quét: vào sổ đợt, không thành Thừa
  await pg.exec(`INSERT INTO assets (id, code, name, department_id, book_id, original_cost, acquisition_date, condition, status)
    VALUES (10, 'CNTT-MT-10', 'Máy 10', 901, (select id from asset_books where code='CNTT'), 1000, '2024-01-01', 'TOT', 'DANG_SU_DUNG')`);
  const scanNew = await svc.scan(1, { scans: [{ code: 'CNTT-MT-10', method: 'MANUAL' }] }, admin);
  assert.equal(scanNew.results[0]!.outcome, 'FOUND');
  assert.equal((await itemOf(10)).expected, true);
  assert.equal((await itemOf(10)).sync_state, 'BO_SUNG');

  // Khoá số liệu: chưa kiểm hiệu lực thành Thiếu, tombstone không thành Thiếu
  const finished = await svc.finish(1, {}, admin);
  assert.equal(finished.status, 'CHO_DUYET');
  assert.equal(finished.stats.expected, 6);
  assert.equal(finished.stats.THIEU, 3, 'chỉ máy 2/5/8 chưa kiểm thành Thiếu');
  assert.equal(finished.stats.deletedCount, 2);
  assert.equal((await itemOf(3)).result, '', 'DA_XOA không biến thành Thiếu');
  assert.equal((await itemOf(4)).result, '', 'NGOAI_PHAM_VI không biến thành Thiếu');

  // Xử lý chênh lệch không đụng tombstone
  await assert.rejects(() => svc.resolve(1, { action: 'GHI_NHAN', itemIds: [3, 4] }, admin), /Không có dòng nào phù hợp/);

  // Excel + bản in tổng hợp vẫn xuất được với tombstone ở phụ lục
  const excel = await svc.export(1, admin);
  assert.equal(excel.buffer.subarray(0, 2).toString(), 'PK');
  const pdf = await svc.renderSummary(1, admin, {});
  assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
});
