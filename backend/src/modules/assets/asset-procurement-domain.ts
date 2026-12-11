import { BadRequestException } from '@nestjs/common';

export interface PurchaseOrderLineInput {
  name?: unknown;
  quantity?: unknown;
  unitCost?: unknown;
  code?: unknown;
  bookId?: unknown;
  categoryId?: unknown;
  classification?: unknown;
  unit?: unknown;
}

export interface NormalizedPurchaseOrderLine {
  code: string;
  name: string;
  description: string;
  quantity: number;
  unitCost: number;
  unit: string;
  classification: 'ASSET' | 'CCDC' | 'SPARE_PART' | 'CONSUMABLE' | 'LEASED' | 'CIP';
  bookId: number | null;
  categoryId: number | null;
}

/** Chuẩn hoá PO line trước khi ghi vào bảng quan hệ; nhận cả payload một dòng đời cũ. */
export function normalizePurchaseOrderLines(input: unknown): NormalizedPurchaseOrderLine[] {
  if (!Array.isArray(input) || input.length === 0) throw new BadRequestException('PO cần ít nhất một dòng hàng');
  if (input.length > 500) throw new BadRequestException('PO không được vượt quá 500 dòng hàng');
  let totalCents = 0;
  const lines = input.map((raw: any, index): NormalizedPurchaseOrderLine => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException(`Dòng PO ${index + 1} không hợp lệ`);
    const name = String(raw.name ?? raw.itemName ?? '').trim();
    const description = String(raw.description ?? '').trim();
    const code = String(raw.code ?? raw.itemCode ?? '').trim();
    const classification = String(raw.classification ?? 'ASSET').trim().toUpperCase();
    const unit = String(raw.unit ?? 'cái').trim();
    const classifications = ['ASSET', 'CCDC', 'SPARE_PART', 'CONSUMABLE', 'LEASED', 'CIP'];
    const quantity = Number(raw.quantity);
    const unitCost = Number(raw.unitCost ?? 0);
    if (!name || name.length > 300) throw new BadRequestException(`Dòng PO ${index + 1}: tên hàng bắt buộc, tối đa 300 ký tự`);
    if (!classifications.includes(classification)) throw new BadRequestException(`Dòng PO ${index + 1}: phân loại tiếp nhận không hợp lệ`);
    if (!unit || unit.length > 40) throw new BadRequestException(`Dòng PO ${index + 1}: đơn vị tính bắt buộc, tối đa 40 ký tự`);
    if (code.length > 100 || description.length > 2000) throw new BadRequestException(`Dòng PO ${index + 1}: mã hàng hoặc mô tả quá dài`);
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new BadRequestException(`Dòng PO ${index + 1}: số lượng phải là số nguyên dương`);
    if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 9_999_999_999_999_999) throw new BadRequestException(`Dòng PO ${index + 1}: đơn giá không hợp lệ`);
    const cents = Math.round(unitCost * 100) * quantity;
    if (!Number.isSafeInteger(cents) || cents > 999_999_999_999_999_999) throw new BadRequestException(`Dòng PO ${index + 1}: thành tiền vượt giới hạn`);
    totalCents += cents;
    if (!Number.isSafeInteger(totalCents) || totalCents > 999_999_999_999_999_999) throw new BadRequestException('Tổng tiền PO vượt giới hạn');
    const optionalId = (value: unknown, label: string) => {
      if (value == null || value === '') return null;
      const id = Number(value);
      if (!Number.isSafeInteger(id) || id < 1) throw new BadRequestException(`Dòng PO ${index + 1}: ${label} không hợp lệ`);
      return id;
    };
    return { code, name, description, quantity, unitCost: Math.round(unitCost * 100) / 100, unit, classification: classification as NormalizedPurchaseOrderLine['classification'], bookId: optionalId(raw.bookId, 'sổ quản lý'), categoryId: optionalId(raw.categoryId, 'loại tài sản') };
  });
  return lines;
}

export interface ReceiptLineInput {
  lineIndex: number;
  acceptedQty: number;
  rejectedQty: number;
  rejectionNote: string;
  serialNumbers: string[];
  warehouseId: number | null;
  binId: number | null;
}

export interface PlannedReceiptLine extends ReceiptLineInput {
  orderedQty: number;
  previouslyResolvedQty: number;
  remainingQty: number;
  unitCost: number;
  name: string;
  unit: string;
  classification: NormalizedPurchaseOrderLine['classification'];
}

/** Validate và chuẩn hóa phiếu nhận từng phần; rejected cũng được tính là đã xử lý khỏi PO. */
export function planPurchaseReceipt(
  orderLines: PurchaseOrderLineInput[],
  previousResolvedByLine: ReadonlyMap<number, number>,
  requested?: Array<Partial<ReceiptLineInput>>,
): PlannedReceiptLine[] {
  if (!Array.isArray(orderLines) || orderLines.length === 0) throw new BadRequestException('PO chưa có dòng hàng');
  for (const [lineIndex, line] of orderLines.entries()) {
    const quantity = Number(line.quantity ?? 1);
    const unitCost = Number(line.unitCost ?? 0);
    if (!Number.isInteger(quantity) || quantity < 1) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: số lượng đặt phải là số nguyên dương`);
    if (!Number.isFinite(unitCost) || unitCost < 0) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: đơn giá không hợp lệ`);
  }
  const picks: Array<Partial<ReceiptLineInput>> = requested ?? orderLines.map((line, lineIndex) => ({
    lineIndex,
    acceptedQty: Math.max(0, Number(line.quantity ?? 1) - (previousResolvedByLine.get(lineIndex) ?? 0)),
    rejectedQty: 0,
    rejectionNote: '',
    serialNumbers: [],
    warehouseId: null,
    binId: null,
  })).filter((line) => line.acceptedQty > 0);
  if (!Array.isArray(picks) || picks.length === 0) throw new BadRequestException('Phiếu nhận cần ít nhất một dòng');
  const seen = new Set<number>();
  const serialSet = new Set<string>();
  const result: PlannedReceiptLine[] = [];
  for (const raw of picks) {
    const lineIndex = Number(raw.lineIndex);
    const line = orderLines[lineIndex];
    if (!Number.isInteger(lineIndex) || lineIndex < 0 || !line) throw new BadRequestException(`Dòng PO ${String(raw.lineIndex)} không tồn tại`);
    if (seen.has(lineIndex)) throw new BadRequestException(`Dòng PO ${lineIndex + 1} bị gửi lặp`);
    seen.add(lineIndex);
    const acceptedQty = Number(raw.acceptedQty ?? 0);
    const rejectedQty = Number(raw.rejectedQty ?? 0);
    if (!Number.isInteger(acceptedQty) || acceptedQty < 0 || !Number.isInteger(rejectedQty) || rejectedQty < 0 || acceptedQty + rejectedQty <= 0) {
      throw new BadRequestException(`Dòng PO ${lineIndex + 1}: số lượng nhận đạt/không đạt phải là số nguyên không âm và tổng phải lớn hơn 0`);
    }
    const classification = String(line.classification ?? 'ASSET').toUpperCase() as NormalizedPurchaseOrderLine['classification'];
    const unit = String(line.unit ?? 'cái');
    if (!['ASSET', 'CCDC', 'SPARE_PART', 'CONSUMABLE', 'LEASED', 'CIP'].includes(classification)) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: phân loại tiếp nhận không hợp lệ`);
    const orderedQty = Math.max(1, Math.trunc(Number(line.quantity ?? 1)));
    const previouslyResolvedQty = Math.max(0, Math.trunc(previousResolvedByLine.get(lineIndex) ?? 0));
    if (previouslyResolvedQty > orderedQty) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: tổng nhận cũ vượt số lượng đặt; cần kiểm tra dữ liệu phiếu nhận`);
    const remainingQty = orderedQty - previouslyResolvedQty;
    if (acceptedQty + rejectedQty > remainingQty) {
      throw new BadRequestException(`Dòng PO ${lineIndex + 1}: còn ${Math.max(0, remainingQty)} đơn vị chưa nhận; không thể ghi nhận ${acceptedQty + rejectedQty}`);
    }
    if (rejectedQty > 0 && !String(raw.rejectionNote ?? '').trim()) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: hàng không đạt cần ghi rõ lý do`);
    if (raw.serialNumbers !== undefined && !Array.isArray(raw.serialNumbers)) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: danh sách serial không hợp lệ`);
    const serialNumbers = (raw.serialNumbers ?? []).map((value: unknown) => String(value ?? '').trim()).filter(Boolean);
    if (serialNumbers.some((value) => value.length > 160)) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: serial dài quá 160 ký tự`);
    if (serialNumbers.length > 0 && !['ASSET', 'CCDC'].includes(classification)) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: serial chỉ nhập cho tài sản/CCDC`);
    if (serialNumbers.length > 0 && serialNumbers.length !== acceptedQty) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: số serial phải bằng số lượng đạt, hoặc để trống toàn bộ`);
    for (const value of serialNumbers) {
      const normalized = value.toUpperCase();
      if (serialSet.has(normalized)) throw new BadRequestException(`Serial ${value} bị lặp trong phiếu nhận`);
      serialSet.add(normalized);
    }
    const unitCost = Number(line.unitCost ?? 0);
    if (!Number.isFinite(unitCost) || unitCost < 0) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: đơn giá không hợp lệ`);
    const warehouseId = raw.warehouseId == null ? null : Number(raw.warehouseId);
    const binId = raw.binId == null ? null : Number(raw.binId);
    if (warehouseId !== null && (!Number.isInteger(warehouseId) || warehouseId < 1)) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: kho không hợp lệ`);
    if (binId !== null && (!Number.isInteger(binId) || binId < 1)) throw new BadRequestException(`Dòng PO ${lineIndex + 1}: vị trí kho không hợp lệ`);
    result.push({

      lineIndex,
      acceptedQty,
      rejectedQty,
      rejectionNote: String(raw.rejectionNote ?? '').trim().slice(0, 1000),
      serialNumbers,
      warehouseId,
      binId,
      orderedQty,
      previouslyResolvedQty,
      remainingQty,
      unitCost,
      name: String(line.name ?? 'Tài sản').trim() || 'Tài sản',
      unit,
      classification,
    });
  }
  return result;
}

export function purchaseOrderReceiptStatus(orderLines: PurchaseOrderLineInput[], resolvedByLine: ReadonlyMap<number, number>): 'APPROVED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' {
  const total = orderLines.reduce((n, line, i) => n + Math.max(1, Math.trunc(Number(line.quantity ?? 1))), 0);
  const resolved = orderLines.reduce((n, line, i) => n + Math.min(Math.max(1, Math.trunc(Number(line.quantity ?? 1))), Math.max(0, Math.trunc(resolvedByLine.get(i) ?? 0))), 0);
  return resolved <= 0 ? 'APPROVED' : resolved < total ? 'PARTIALLY_RECEIVED' : 'RECEIVED';
}
