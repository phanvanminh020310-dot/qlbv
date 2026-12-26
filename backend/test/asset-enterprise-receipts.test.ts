import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { PGlite } from '@electric-sql/pglite';
import type { AccessContext } from '../src/common/types/access-context';
import type { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { AssetEnterpriseService } from '../src/modules/assets/asset-enterprise.service';

const MIGRATIONS = [
  '0000_init_khoi_tao.sql', '0006_phan_he_tai_san.sql', '0049_so_thiet_bi_cntt.sql', '0050_so_thiet_bi_lien_ket.sql',
  '0051_so_quan_ly_tai_san.sql', '0053_tang_cuong_toan_ven_tai_san.sql', '0054_bo_rang_buoc_xoa_mem_tai_san.sql',
  '0055_asset_enterprise.sql', '0056_asset_enterprise_complete.sql', '0057_asset_partial_receipts.sql', '0058_asset_receipt_serials.sql', '0059_asset_receipt_warehouse.sql', '0060_asset_purchase_order_lines.sql', '0061_asset_purchase_technical_inspection.sql', '0062_asset_receipt_classification.sql',
  '0007_kiem_ke_tai_san.sql', '0074_dong_bo_kiem_ke_tai_san.sql', '0075_kiem_ke_dong_hieu_luc.sql',
];

test('PO nhận từng phần: tạo tài sản chỉ cho hàng đạt, chống retry trùng, ghi nhận hàng lỗi và kết thúc PO', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  for (const file of MIGRATIONS) {
    const sql = readFileSync(resolve(__dirname, '../drizzle', file), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint')) if (statement.trim()) await pg.exec(statement);
  }
  await pg.exec("INSERT INTO users(id,username,full_name,password_hash) VALUES(1,'maker','Người lập','x'),(2,'approver','Người duyệt','x')");
  const db = drizzle(pg, { schema });
  const service = new AssetEnterpriseService({ db } as unknown as DbService);
  const maker = { id: 1, fullName: 'Người lập', isSuperAdmin: false } as unknown as AccessContext;
  const approver = { id: 2, fullName: 'Người duyệt', isSuperAdmin: false } as unknown as AccessContext;
  const passedChecklist = ['model_serial', 'appearance', 'specifications', 'functional_test', 'warranty'].map((key) => ({ key, passed: true }));
  const po = await service.create('purchaseOrders', {
    code: 'PO-RECV-TEST', supplierName: 'Nhà cung cấp thử', totalAmount: 300,
    items: [{ name: 'Máy tính', quantity: 3, unitCost: 100 }], status: 'RECEIVED', approvedBy: 2,
  }, maker);
  assert.equal(po.status, 'DRAFT', 'không cho caller tự dựng trạng thái duyệt/nhận');
  assert.deepEqual(po.items.map((line: any) => ({ lineNumber: line.lineNumber, name: line.name, quantity: line.quantity, unitCost: line.unitCost })), [{ lineNumber: 1, name: 'Máy tính', quantity: 3, unitCost: 100 }]);
  assert.equal(po.totalAmount, 300, 'tổng PO được tính từ dòng chuẩn hoá, không lấy số client tự gửi');
  const poLineRows = await db.select().from(schema.assetPurchaseOrderLines).where(eq(schema.assetPurchaseOrderLines.purchaseOrderId, po.id));
  assert.equal(poLineRows.length, 1, 'mỗi dòng hàng được lưu thành dòng quan hệ riêng');
  const editable = await service.create('purchaseOrders', { code: 'PO-LINES-EDIT', items: [{ name: 'Máy A', quantity: 2, unitCost: 10 }, { name: 'Máy B', quantity: 1, unitCost: 5 }] }, maker);
  assert.equal(editable.totalAmount, 25, 'tự cộng thành tiền các dòng');
  const edited = await service.update('purchaseOrders', editable.id, { items: [{ code: 'C', name: 'Máy C', quantity: 3, unitCost: 7 }], totalAmount: 999 }, maker);
  assert.equal(edited.totalAmount, 21);
  assert.deepEqual(edited.items.map((line: any) => [line.lineNumber, line.code, line.name, line.quantity]), [[1, 'C', 'Máy C', 3]], 'thay dòng PO nháp nguyên tử, đánh lại số dòng');
  await assert.rejects(() => service.update('purchaseOrders', editable.id, { items: [] }, maker), /ít nhất một dòng hàng/);
  assert.equal((await service.list('purchaseOrders')).find((order: any) => order.id === editable.id).items.length, 1, 'từ chối cập nhật rỗng không làm mất dòng cũ');
  await service.approvePurchaseOrder(po.id, approver);
  await assert.rejects(() => service.update('purchaseOrders', po.id, { items: [{ name: 'Dòng đã đổi', quantity: 99, unitCost: 1 }], status: 'DRAFT' }, maker), /không sửa trực tiếp/);
  const [mainWarehouse] = await db.select().from(schema.warehouses).where(eq(schema.warehouses.code, 'MAIN'));
  const [altWarehouse] = await db.insert(schema.warehouses).values({ code: 'WH-ALT', name: 'Kho thiết bị mới', siteId: mainWarehouse.siteId }).returning();
  const [altBin] = await db.insert(schema.warehouseBins).values({ warehouseId: altWarehouse.id, code: 'A-01', name: 'Kệ A01' }).returning();
  const first = await service.receivePurchaseOrder(po.id, approver, {
    requestKey: 'arrival-1', lines: [{ lineIndex: 0, acceptedQty: 1, rejectedQty: 1, rejectionNote: 'Móp vỏ khi giao', serialNumbers: ['SN-001'], warehouseId: altWarehouse.id, binId: altBin.id }],
  });
  assert.equal(first.status, 'PARTIALLY_RECEIVED');
  assert.equal(first.assets.length, 1, 'chỉ hàng đạt sinh hồ sơ tài sản');
  const firstAssetId = first.assets[0].id;
  assert.equal(first.assets[0].status, 'CHO_NGHIEM_THU', 'nhận đạt ban đầu chưa đồng nghĩa đạt nghiệm thu kỹ thuật');
  assert.equal((await service.list('inspections')).length, 1, 'mỗi tài sản nhận được có một phiếu nghiệm thu chờ xử lý');
  await assert.rejects(() => service.assignAsset(firstAssetId, { custodianName: 'Người dùng' }, approver), /chưa đạt nghiệm thu kỹ thuật/);
  await assert.rejects(() => service.completeTechnicalInspection(firstAssetId, { outcome: 'REJECTED' }, approver), /cần ghi rõ lỗi/);
  await assert.rejects(() => service.completeTechnicalInspection(firstAssetId, { outcome: 'ACCEPTED' }, approver), /thiếu checklist/);
  await assert.rejects(() => service.completeTechnicalInspection(firstAssetId, { outcome: 'ACCEPTED', checklist: [{ key: 'functional_test', passed: false }] }, approver), /thiếu checklist hoặc còn tiêu chí không đạt/);
  const rejectedInspection = await service.completeTechnicalInspection(firstAssetId, { outcome: 'REJECTED', note: 'Không đạt độ ổn định khi chạy thử', checklist: [{ key: 'functional_test', passed: false }] }, approver);
  assert.equal(rejectedInspection.attemptNo, 1);
  assert.equal((await db.select().from(schema.assets).where(eq(schema.assets.id, firstAssetId)))[0].status, 'HONG');
  const acceptedInspection = await service.completeTechnicalInspection(firstAssetId, { outcome: 'ACCEPTED', note: 'Đã khắc phục và chạy thử đạt', checklist: passedChecklist }, approver);
  assert.equal(acceptedInspection.attemptNo, 2, 'lần kiểm tra lại được ghi thêm, không ghi đè lịch sử không đạt');
  const inspectionHistory = await db.select().from(schema.assetPurchaseOrderInspections).where(eq(schema.assetPurchaseOrderInspections.assetId, firstAssetId)).orderBy(schema.assetPurchaseOrderInspections.attemptNo);
  assert.deepEqual(inspectionHistory.map((row: any) => row.outcome), ['REJECTED', 'ACCEPTED'], 'kết quả đã kết thúc không giữ lần pending giả');
  assert.equal((await db.select().from(schema.assets).where(eq(schema.assets.id, firstAssetId)))[0].status, 'TRONG_KHO');
  await service.assignAsset(firstAssetId, { custodianName: 'Người dùng', reason: 'Kiểm tra đã đạt' }, approver);
  assert.equal((await service.list('inspections')).length, 0, 'tài sản đạt không còn trong hàng đợi nghiệm thu');
  const replay = await service.receivePurchaseOrder(po.id, approver, {
    requestKey: 'arrival-1', lines: [{ lineIndex: 0, acceptedQty: 1, rejectedQty: 1, rejectionNote: 'Móp vỏ khi giao', serialNumbers: ['SN-001'], warehouseId: altWarehouse.id, binId: altBin.id }],
  });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.assets.length, 1);
  const second = await service.receivePurchaseOrder(po.id, approver, {
    requestKey: 'arrival-2', lines: [{ lineIndex: 0, acceptedQty: 1, rejectedQty: 0, serialNumbers: ['SN-002'] }],
  });
  assert.equal(second.status, 'RECEIVED_WITH_REJECTS', 'PO kết thúc nhưng giữ cờ có hàng lỗi');
  assert.equal(second.assets.length, 1);
  assert.equal(second.assets[0].status, 'CHO_NGHIEM_THU');
  await service.completeTechnicalInspection(second.assets[0].id, { outcome: 'ACCEPTED', checklist: passedChecklist }, approver);
  assert.equal((await service.list('inspections')).length, 0);
  const assets = await db.select().from(schema.assets);
  assert.equal(assets.length, 2);
  assert.deepEqual(assets.map((a) => a.code).sort(), ['PO-RECV-TEST-L1-01', 'PO-RECV-TEST-L1-02']);
  assert.deepEqual(assets.map((a) => a.serialNumber).sort(), ['SN-001', 'SN-002']);
  assert.ok(mainWarehouse);
  const firstAsset = assets.find((asset) => asset.serialNumber === 'SN-001')!;
  const secondAsset = assets.find((asset) => asset.serialNumber === 'SN-002')!;
  assert.equal(firstAsset.warehouseId, altWarehouse.id, 'gắn đúng kho đã chọn khi nhận');
  assert.equal(firstAsset.warehouseBinId, altBin.id, 'gắn đúng kệ/bin đã chọn');
  assert.equal(secondAsset.warehouseId, mainWarehouse.id, 'khi không truyền kho thì dùng kho MAIN mặc định');
  assert.ok(assets.every((asset) => asset.siteId === mainWarehouse.siteId), 'hồ sơ tài sản kế thừa cơ sở của kho');
  assert.ok(assets.every((asset) => asset.legalEntityId != null), 'hồ sơ tài sản kế thừa pháp nhân của cơ sở');
  assert.deepEqual((await db.select().from(schema.assetIdentifiers).where(eq(schema.assetIdentifiers.type, 'SERIAL'))).map((x) => x.value).sort(), ['SN-001', 'SN-002']);
  const receipts = await db.select().from(schema.assetPurchaseReceipts);
  const lines = await db.select().from(schema.assetPurchaseReceiptLines);
  assert.equal(receipts.length, 2);
  assert.equal(lines.reduce((n, line) => n + line.rejectedQty, 0), 1);
  assert.equal((await db.select().from(schema.assetGlEntries)).length, 0, 'nhận kho không tự ghi bút toán GL/vốn hóa');
  const listed = (await service.list('purchaseOrders')).find((order: any) => order.id === po.id)!;
  assert.equal(listed.status, 'RECEIVED_WITH_REJECTS');
  assert.deepEqual(listed.receiptSummary, [{ lineIndex: 0, acceptedQty: 2, rejectedQty: 1 }]);
  const otherPo = await service.create('purchaseOrders', { code: 'PO-RECV-OTHER', supplierName: 'NCC khác', items: [{ name: 'Máy khác', quantity: 1, unitCost: 50 }] }, maker);
  await service.approvePurchaseOrder(otherPo.id, approver);
  await assert.rejects(() => service.receivePurchaseOrder(otherPo.id, approver, { requestKey: 'duplicate-sn', lines: [{ lineIndex: 0, acceptedQty: 1, serialNumbers: ['sn-001'] }] }), /đã được gắn với một tài sản khác/);
  assert.equal((await db.select().from(schema.assets)).length, 2, 'serial trùng bị chặn nguyên tử, không tạo tài sản dở dang');
  const mixedPo = await service.create('purchaseOrders', { code: 'PO-MIXED-CLASS', supplierName: 'NCC phân loại', items: [
    { code: 'SP-01', name: 'Vòng bi', classification: 'SPARE_PART', unit: 'cái', quantity: 5, unitCost: 10 },
    { code: 'CS-01', name: 'Khẩu trang', classification: 'CONSUMABLE', unit: 'hộp', quantity: 2, unitCost: 25 },
    { name: 'Thiết bị thuê', classification: 'LEASED', quantity: 1, unitCost: 100 },
    { name: 'Máy trong dự án', classification: 'CIP', quantity: 1, unitCost: 200 },
  ] }, maker);
  await service.approvePurchaseOrder(mixedPo.id, approver);
  const mixedReceipt = await service.receivePurchaseOrder(mixedPo.id, approver, { requestKey: 'mixed-receipt', lines: [
    { lineIndex: 0, acceptedQty: 5 }, { lineIndex: 1, acceptedQty: 2 }, { lineIndex: 2, acceptedQty: 1 }, { lineIndex: 3, acceptedQty: 1 },
  ] });
  assert.equal(mixedReceipt.assets.length, 0, 'không tạo asset cho phụ tùng, vật tư, thuê và CIP');
  const parts = await db.select().from(schema.spareParts);
  assert.deepEqual(parts.map((part: any) => [part.code, part.itemKind, part.unit, part.stockQty]).sort(), [['CS-01', 'CONSUMABLE', 'hộp', 2], ['SP-01', 'SPARE_PART', 'cái', 5]]);
  const stockMoves = await db.select().from(schema.sparePartMovements).where(eq(schema.sparePartMovements.purchaseOrderId, mixedPo.id));
  assert.equal(stockMoves.length, 2);
  assert.ok(stockMoves.every((movement: any) => movement.purchaseReceiptId === mixedReceipt.receiptId && movement.warehouseId === mainWarehouse.id));
  const mixedReceiptLines = await db.select().from(schema.assetPurchaseReceiptLines).where(eq(schema.assetPurchaseReceiptLines.receiptId, mixedReceipt.receiptId));
  assert.deepEqual(mixedReceiptLines.map((line: any) => line.classification), ['SPARE_PART', 'CONSUMABLE', 'LEASED', 'CIP']);
  assert.equal((await db.select().from(schema.assets)).length, 2, 'chỉ các dòng phân loại tài sản/CCDC sinh hồ sơ tài sản');
  const mismatchedPartPo = await service.create('purchaseOrders', { code: 'PO-MISMATCH-KIND', items: [{ code: 'SP-01', name: 'Vòng bi tiêu hao', classification: 'CONSUMABLE', quantity: 1, unitCost: 10 }] }, maker);
  await service.approvePurchaseOrder(mismatchedPartPo.id, approver);
  await assert.rejects(() => service.receivePurchaseOrder(mismatchedPartPo.id, approver, { requestKey: 'kind-conflict', lines: [{ lineIndex: 0, acceptedQty: 1 }] }), /đã thuộc phân loại SPARE_PART/);
  assert.equal((await db.select().from(schema.spareParts).where(eq(schema.spareParts.code, 'SP-01')))[0].stockQty, 5, 'xung đột phân loại rollback cả phần cộng tồn');
  assert.equal((await db.select().from(schema.assetPurchaseReceipts).where(eq(schema.assetPurchaseReceipts.purchaseOrderId, mismatchedPartPo.id))).length, 0, 'không để phiếu nhận một phần khi loại tồn không khớp');
});
