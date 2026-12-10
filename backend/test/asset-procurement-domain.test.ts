import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planPurchaseReceipt, purchaseOrderReceiptStatus } from '../src/modules/assets/asset-procurement-domain';

test('nhận hàng: cho phép nhận một phần, giữ lại số lượng còn thiếu', () => {
  const plan = planPurchaseReceipt(
    [{ name: 'Laptop', quantity: 5, unitCost: 12_000_000 }],
    new Map([[0, 1]]),
    [{ lineIndex: 0, acceptedQty: 2, rejectedQty: 1, rejectionNote: 'Móp vỏ' }],
  );
  assert.deepEqual(plan[0], {
    lineIndex: 0, acceptedQty: 2, rejectedQty: 1, rejectionNote: 'Móp vỏ',
    orderedQty: 5, previouslyResolvedQty: 1, remainingQty: 4, unitCost: 12_000_000, name: 'Laptop',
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

test('nhận hàng: trạng thái theo số lượng đã xử lý; phân biệt chưa nhận, dở dang và hoàn tất', () => {
  const lines = [{ quantity: 3 }, { quantity: 2 }];
  assert.equal(purchaseOrderReceiptStatus(lines, new Map()), 'APPROVED');
  assert.equal(purchaseOrderReceiptStatus(lines, new Map([[0, 2]])), 'PARTIALLY_RECEIVED');
  assert.equal(purchaseOrderReceiptStatus(lines, new Map([[0, 3], [1, 2]])), 'RECEIVED');
});
