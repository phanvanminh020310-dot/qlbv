import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePurchaseOrderLines, planPurchaseReceipt, purchaseOrderReceiptStatus } from '../src/modules/assets/asset-procurement-domain';

test('PO line: chuẩn hoá nhiều dòng, làm tròn đơn giá và tương thích dòng legacy', () => {
  assert.deepEqual(normalizePurchaseOrderLines([{ name: ' Máy A ', quantity: 2, unitCost: 100.105 }, { itemName: 'Máy B', quantity: 1, unitCost: 50, itemCode: 'B' }]), [
    { code: '', name: 'Máy A', description: '', quantity: 2, unitCost: 100.11, unit: 'cái', classification: 'ASSET', bookId: null, categoryId: null },
    { code: 'B', name: 'Máy B', description: '', quantity: 1, unitCost: 50, unit: 'cái', classification: 'ASSET', bookId: null, categoryId: null },
  ]);
});

test('PO line: chặn danh sách rỗng, trường bắt buộc, số lượng sai và tổng vượt giới hạn', () => {
  for (const lines of [[], [{ name: '', quantity: 1 }], [{ name: 'Máy', quantity: 0 }], [{ name: 'Máy', quantity: 1, unitCost: -1 }], [{ name: 'Máy', quantity: 2, unitCost: 9_999_999_999_999_999 }]]) {
    assert.throws(() => normalizePurchaseOrderLines(lines));
  }
});

test('PO line: phân loại hàng và đơn vị tính rõ ràng, serial chỉ dành cho asset/CCDC', () => {
  const [part] = normalizePurchaseOrderLines([{ name: 'Vòng bi', classification: 'SPARE_PART', unit: 'bộ', quantity: 4 }]);
  assert.equal(part.classification, 'SPARE_PART');
  assert.equal(part.unit, 'bộ');
  assert.throws(() => normalizePurchaseOrderLines([{ name: 'Sai', classification: 'OTHER', quantity: 1 }]), /phân loại tiếp nhận không hợp lệ/);
  assert.throws(() => planPurchaseReceipt([{ name: 'Vòng bi', classification: 'SPARE_PART', quantity: 1 }], new Map(), [{ lineIndex: 0, acceptedQty: 1, serialNumbers: ['SN-1'] }]), /serial chỉ nhập cho tài sản\/CCDC/);
});

test('nhận hàng: cho phép nhận một phần, giữ lại số lượng còn thiếu', () => {
  const plan = planPurchaseReceipt(
    [{ name: 'Laptop', quantity: 5, unitCost: 12_000_000 }],
    new Map([[0, 1]]),
    [{ lineIndex: 0, acceptedQty: 2, rejectedQty: 1, rejectionNote: 'Móp vỏ' }],
  );
  assert.deepEqual(plan[0], {
    lineIndex: 0, acceptedQty: 2, rejectedQty: 1, rejectionNote: 'Móp vỏ', serialNumbers: [], warehouseId: null, binId: null,
    orderedQty: 5, previouslyResolvedQty: 1, remainingQty: 4, unitCost: 12_000_000, name: 'Laptop', unit: 'cái', classification: 'ASSET',
  });
});

test('nhận hàng: mặc định nhận phần còn lại, bỏ qua dòng đã xử lý hết', () => {
  const plan = planPurchaseReceipt(
    [{ name: 'A', quantity: 2 }, { name: 'B', quantity: 4 }],
    new Map([[0, 2], [1, 1]]),
  );
  assert.deepEqual(plan.map(({ lineIndex, acceptedQty }) => ({ lineIndex, acceptedQty })), [{ lineIndex: 1, acceptedQty: 3 }]);
});

test('nhận hàng: chặn nhận vượt số lượng PO, dòng trùng, số lượng lẻ/âm và đơn giá sai', () => {
  const lines = [{ name: 'Máy', quantity: 2, unitCost: 100 }];
  assert.throws(() => planPurchaseReceipt(lines, new Map([[0, 1]]), [{ lineIndex: 0, acceptedQty: 2, rejectedQty: 0 }]), /còn 1 đơn vị/);
  assert.throws(() => planPurchaseReceipt(lines, new Map(), [{ lineIndex: 0, acceptedQty: 1 }, { lineIndex: 0, acceptedQty: 1 }]), /gửi lặp/);
  assert.throws(() => planPurchaseReceipt(lines, new Map(), [{ lineIndex: 0, acceptedQty: 1.5 }]), /số nguyên/);
  assert.throws(() => planPurchaseReceipt(lines, new Map(), [{ lineIndex: 0, acceptedQty: -1, rejectedQty: 1 }]), /số nguyên/);
  assert.throws(() => planPurchaseReceipt([{ ...lines[0], unitCost: -2 }], new Map(), [{ lineIndex: 0, acceptedQty: 1 }]), /đơn giá/);
  assert.throws(() => planPurchaseReceipt(lines, new Map(), [{ lineIndex: 0, acceptedQty: 0, rejectedQty: 1 }]), /lý do/);
  assert.throws(() => planPurchaseReceipt([{ ...lines[0], quantity: 1.5 }], new Map(), [{ lineIndex: 0, acceptedQty: 1 }]), /số nguyên dương/);
  assert.throws(() => planPurchaseReceipt(lines, new Map([[0, 3]]), [{ lineIndex: 0, acceptedQty: 1 }]), /nhận cũ vượt/);
});

test('nhận hàng: serial tuỳ chọn nhưng nếu nhập phải khớp từng chiếc đạt và duy nhất không phân biệt hoa thường', () => {
  const lines = [{ name: 'Máy', quantity: 3, unitCost: 100 }];
  const plan = planPurchaseReceipt(lines, new Map(), [{ lineIndex: 0, acceptedQty: 2, rejectedQty: 0, serialNumbers: [' sn-a ', 'SN-B'] }]);
  assert.deepEqual(plan[0].serialNumbers, ['sn-a', 'SN-B']);
  assert.throws(() => planPurchaseReceipt(lines, new Map(), [{ lineIndex: 0, acceptedQty: 2, serialNumbers: ['ONLY-ONE'] }]), /số serial phải bằng/);
  assert.throws(() => planPurchaseReceipt([{ ...lines[0], quantity: 4 }, { ...lines[0], quantity: 4 }], new Map(), [
    { lineIndex: 0, acceptedQty: 1, serialNumbers: ['SN-DUP'] }, { lineIndex: 1, acceptedQty: 1, serialNumbers: ['sn-dup'] },
  ]), /bị lặp trong phiếu/);
});

test('nhận hàng: kho và bin tuỳ chọn nhưng nếu truyền phải là ID dương hợp lệ', () => {
  const plan = planPurchaseReceipt([{ quantity: 1 }], new Map(), [{ lineIndex: 0, acceptedQty: 1, warehouseId: 3, binId: 7 }]);
  assert.equal(plan[0].warehouseId, 3);
  assert.equal(plan[0].binId, 7);
  assert.throws(() => planPurchaseReceipt([{ quantity: 1 }], new Map(), [{ lineIndex: 0, acceptedQty: 1, warehouseId: 0 }]), /kho không hợp lệ/);
  assert.throws(() => planPurchaseReceipt([{ quantity: 1 }], new Map(), [{ lineIndex: 0, acceptedQty: 1, binId: -1 }]), /vị trí kho không hợp lệ/);
});

test('nhận hàng: trạng thái theo số lượng đã xử lý; phân biệt chưa nhận, dở dang và hoàn tất', () => {
  const lines = [{ quantity: 3 }, { quantity: 2 }];
  assert.equal(purchaseOrderReceiptStatus(lines, new Map()), 'APPROVED');
  assert.equal(purchaseOrderReceiptStatus(lines, new Map([[0, 2]])), 'PARTIALLY_RECEIVED');
  assert.equal(purchaseOrderReceiptStatus(lines, new Map([[0, 3], [1, 2]])), 'RECEIVED');
});
