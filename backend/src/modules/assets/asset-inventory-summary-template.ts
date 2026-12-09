import type { ElementStyle, PrintDocument, PrintElement, TableColumnSpec } from '../../db/schema/printing';
import { vnMoneyWords } from '../../common/utils/vn-number-words';
import {
  INVENTORY_SUMMARY_SIGNATURE_POSITIONS,
  SIGNATURE_KEY_RE,
  signatureSlotTraits,
  type InventorySummaryPrintInput,
  type SummaryCommitteeMember,
  type SummaryNumbers,
  type SummaryRow,
} from './asset-inventory-summary';

export interface InventorySummarySignaturePosition {
  key: string;
  title: string;
  role: string;
  chair: boolean;
}

const PAGE_W = 297;
const PAGE_H = 210;
const MARGIN_X = 10;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FONT = 'Times New Roman';
const EMPTY_STYLE: ElementStyle = { fontFamily: FONT, color: '#000000', fontSize: 9, lineHeight: 1.1 };

/**
 * Mẫu ban đầu cho “Bảng tổng hợp kiểm kê”. Mẫu được tạo thành PrintDocument thông thường để
 * người dùng chỉnh sửa bằng Trình thiết kế; bản PDF hệ thống cũ vẫn là đường lui an toàn.
 */
export function defaultInventorySummaryDocument(): PrintDocument {
  const elements: PrintElement[] = [];
  const text = (
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    value: string,
    style: ElementStyle = {},
    extra: Partial<PrintElement> = {},
  ): PrintElement => ({ id, type: 'text', x, y, w, h, text: value, style: { ...EMPTY_STYLE, ...style }, ...extra });

  elements.push(
    text('parent-org', MARGIN_X, 5, 130, 4.5, '{parentOrgName}', { align: 'center', fontSize: 9.5, textTransform: 'uppercase', autoShrink: true }),
    text('hospital', MARGIN_X, 10, 130, 4.5, '{hospitalName}', { align: 'center', bold: true, fontSize: 9.5, textTransform: 'uppercase', autoShrink: true }),
    text('report-title', MARGIN_X, 18, CONTENT_W, 7, '{title}', { align: 'center', bold: true, fontSize: 14, autoShrink: true }),
    text('report-subtitle', MARGIN_X, 25, CONTENT_W, 5, '{subtitle}', { align: 'center', italic: true, fontSize: 9.5, autoShrink: true }),
    text('scope', MARGIN_X, 30, CONTENT_W, 5, 'Phạm vi: {scopeText}', { align: 'center', fontSize: 8.5, autoShrink: true }),
    text('draft', MARGIN_X, 35, CONTENT_W, 5, '{draftText}', { align: 'center', italic: true, color: '#b91c1c', fontSize: 8.5, autoShrink: true }),
    {
      id: 'summary-table',
      type: 'table',
      name: 'Bảng tổng hợp kiểm kê (có thể sửa cột và tiêu đề)',
      x: MARGIN_X,
      y: 42,
      w: CONTENT_W,
      h: 106,
      meta: { shrink: true },
      style: { ...EMPTY_STYLE, fontSize: 5.8, wrap: true, verticalAlign: 'middle' },
      table: {
        dataSource: 'rows',
        repeatHeader: true,
        minRowHeight: 5.3,
        pushDown: true,
        headerStyle: { fontSize: 5.8, bold: true, align: 'center', verticalAlign: 'middle', backgroundColor: '#e2e8f0', wrap: true },
        bodyStyle: { fontSize: 5.8, verticalAlign: 'middle', wrap: true },
        columns: summaryTableColumns(),
      },
    },
    text('total-cost', MARGIN_X + 5, 151, CONTENT_W - 10, 5, 'Thành tiền: {totalCostText}', { bold: true, fontSize: 9.5, autoShrink: true }),
    text('total-words', MARGIN_X + 5, 157, CONTENT_W - 10, 6, 'Bằng chữ: {totalCostWords}', { italic: true, fontSize: 9, autoShrink: true }),
    text('place-date', MARGIN_X + 5, 165, CONTENT_W - 10, 5, '{placeDateText}', { align: 'right', italic: true, fontSize: 9.5 }),
  );

  const slotWidth = CONTENT_W / INVENTORY_SUMMARY_SIGNATURE_POSITIONS.length;
  INVENTORY_SUMMARY_SIGNATURE_POSITIONS.forEach((slot, index) => {
    const x = MARGIN_X + index * slotWidth;
    elements.push(
      text(`signature-title-${slot.key}`, x, 172, slotWidth, 6, slot.title, {
        align: 'center', bold: true, fontSize: 8.2, autoShrink: true,
      }, { meta: { inventorySignatureTitleKey: slot.key } }),
      text(`signature-names-${slot.key}`, x + 1, 192, slotWidth - 2, 9, `{signatureSlots.${slot.key}.names}`, {
        align: 'center', bold: true, fontSize: 8.5, autoShrink: true, wrap: true,
      }, { meta: { inventorySignatureNameKey: slot.key } }),
    );
  });

  return {
    paperSize: 'A4',
    orientation: 'landscape',
    margins: { top: 7, right: MARGIN_X, bottom: 7, left: MARGIN_X },
    grid: { size: 1, show: true, snap: true },
    defaultStyle: { ...EMPTY_STYLE, fontSize: 9 },
    pageNumbering: { show: true, position: 'bottom-right', format: 'Trang {page}/{pages}' },
    pages: [{ id: 'inventory-summary-page', name: 'Bảng tổng hợp kiểm kê', elements }],
    variables: [
      { key: 'parentOrgName', label: 'Cơ quan chủ quản', type: 'text', group: 'Thông tin đơn vị' },
      { key: 'hospitalName', label: 'Tên bệnh viện', type: 'text', group: 'Thông tin đơn vị' },
      { key: 'title', label: 'Tiêu đề bảng tổng hợp', type: 'text', group: 'Thông tin kiểm kê' },
      { key: 'subtitle', label: 'Tên và mã đợt kiểm kê', type: 'text', group: 'Thông tin kiểm kê' },
      { key: 'scopeText', label: 'Phạm vi kiểm kê', type: 'text', group: 'Thông tin kiểm kê' },
      { key: 'draftText', label: 'Cảnh báo đợt chưa hoàn tất', type: 'text', group: 'Thông tin kiểm kê' },
      { key: 'snapshotDate', label: 'Ngày chốt sổ', type: 'date', group: 'Thông tin kiểm kê' },
      { key: 'placeDateText', label: 'Địa danh, ngày … tháng … năm …', type: 'text', group: 'Thông tin kiểm kê' },
      { key: 'totalCostText', label: 'Tổng thành tiền', type: 'text', group: 'Tổng cộng' },
      { key: 'totalCostWords', label: 'Tổng tiền bằng chữ', type: 'text', group: 'Tổng cộng' },
      { key: 'total.book', label: 'Tổng số lượng theo sổ', type: 'integer', group: 'Tổng cộng' },
      { key: 'total.real', label: 'Tổng số lượng thực tế', type: 'integer', group: 'Tổng cộng' },
      { key: 'total.realCost', label: 'Tổng thành tiền', type: 'integer', group: 'Tổng cộng' },
      ...INVENTORY_SUMMARY_SIGNATURE_POSITIONS.map((slot) => ({
        key: `signatureSlots.${slot.key}.names`,
        label: `Người ký — ${slot.title}`,
        type: 'text',
        group: 'Người ký (tên thay đổi theo đợt; chức danh nằm cố định trong mẫu)',
      })),
    ],
  };
}

/**
 * Các vị trí ký lấy từ chính thiết kế đang áp dụng — **không** giới hạn danh sách cố định:
 *  - ô chức danh: phần tử chữ có meta.inventorySignatureTitleKey = <khoá> (nút “+ Vị trí ký” trong Trình thiết kế tạo sẵn);
 *  - hoặc chỉ cần một ô chữ chứa biến {signatureSlots.<khoá>.names} — khi đó chức danh lấy từ ô chữ ngay phía trên cùng cột.
 * Thêm / bớt / đổi tên / kéo vị trí ngay trong Trình thiết kế; thứ tự = trái → phải (Chủ tịch luôn được xếp cuối khi chọn).
 */
export function inventorySummarySignaturePositions(document: PrintDocument): InventorySummarySignaturePosition[] {
  const elements = [
    ...(document.pages ?? []).flatMap((page) => page.elements ?? []),
    ...(document.header?.elements ?? []),
    ...(document.footer?.elements ?? []),
  ];
  const found = new Map<string, { title: string; x: number; y: number }>();
  for (const element of elements) {
    const key = element.meta?.['inventorySignatureTitleKey'];
    if (typeof key !== 'string' || !SIGNATURE_KEY_RE.test(key) || element.meta?.['hidden'] === true) continue;
    const title = String(element.text ?? '').trim().replace(/\s+/g, ' ');
    if (title) found.set(key, { title, x: element.x ?? 0, y: element.y ?? 0 });
  }
  // Ô tên tự thêm (biến {signatureSlots.khoa.names}) mà không có ô chức danh gắn khoá → lấy ô chữ gần nhất phía trên
  const NAMES_RE = /\{signatureSlots\.([a-z][a-z0-9_]{0,39})\.names\}/g;
  for (const element of elements) {
    if (element.meta?.['hidden'] === true) continue;
    for (const match of String(element.text ?? '').matchAll(NAMES_RE)) {
      const key = match[1]!;
      if (found.has(key)) continue;
      const cx = (element.x ?? 0) + (element.w ?? 0) / 2;
      const above = elements
        .filter((other) => other !== element && other.type === 'text' && !String(other.text ?? '').includes('{') && (other.y ?? 0) < (element.y ?? 0)
          && (other.x ?? 0) <= cx && (other.x ?? 0) + (other.w ?? 0) >= cx && String(other.text ?? '').trim() && !/ký,? ghi rõ/i.test(String(other.text)))
        .sort((p, q) => (q.y ?? 0) - (p.y ?? 0))[0];
      found.set(key, { title: String(above?.text ?? key).trim().replace(/\s+/g, ' '), x: element.x ?? 0, y: element.y ?? 0 });
    }
  }
  return [...found.entries()]
    // cùng hàng (lệch dọc < 15 mm) thì xếp trái → phải, khác hàng thì hàng trên trước
    .sort((p, q) => Math.round(p[1].y / 15) - Math.round(q[1].y / 15) || p[1].x - q[1].x)
    .map(([key, v]) => ({ key, title: v.title, ...signatureSlotTraits(key, v.title) }));
}

export function buildInventorySummaryTemplateData(
  input: InventorySummaryPrintInput,
  committee: SummaryCommitteeMember[],
  document: PrintDocument,
): { canRender: boolean; reason?: string; data: Record<string, unknown>; rows: Record<string, unknown>[] } {
  const positions = inventorySummarySignaturePositions(document);
  const byKey = new Map(positions.map((slot) => [slot.key, slot]));
  const namesByKey = new Map<string, string[]>();
  for (const slot of positions) namesByKey.set(slot.key, []);
  const titleToKey = new Map<string, string>();
  for (const slot of positions) titleToKey.set(normalizeTitle(slot.title), slot.key);
  for (const slot of INVENTORY_SUMMARY_SIGNATURE_POSITIONS) {
    if (!byKey.has(slot.key)) continue;
    titleToKey.set(normalizeTitle(slot.title), slot.key);
    // Vai trò chung “Uỷ viên” không xác định được một vị trí; chỉ dùng các vai trò duy nhất.
    if (slot.key === 'secretary' || slot.key === 'chair') titleToKey.set(normalizeTitle(slot.role), slot.key);
  }

  const people = committee.filter((member) => member.name?.trim());
  let invalidReason: string | undefined;
  for (const member of people) {
    const selectedTitle = (member.signTitle || member.role || member.position || '').trim();
    const key = member.positionKey || titleToKey.get(normalizeTitle(selectedTitle));
    if (!key || !byKey.has(key)) {
      invalidReason = `Không tìm được vị trí ký trong mẫu cho ${member.name}`;
      break;
    }
    const displayName = [member.rank?.trim(), member.name.trim()].filter(Boolean).join(' ');
    namesByKey.get(key)!.push(displayName);
  }
  if (!people.length) invalidReason = 'Đợt kiểm kê chưa có thành viên Hội đồng; dùng bản in hệ thống để giữ phần ký mặc định.';

  const signatureSlots = Object.fromEntries(
    positions.map((slot) => [slot.key, { names: (namesByKey.get(slot.key) ?? []).join('\n') }]),
  );
  const rows = flattenSummaryRows(input);
  const totalCost = Math.round(input.total.realCost).toLocaleString('vi-VN', { maximumFractionDigits: 0 });
  const data: Record<string, unknown> = {
    parentOrgName: input.parentOrgName,
    hospitalName: input.hospitalName,
    title: input.title,
    subtitle: input.subtitle,
    scopeText: input.scopeText,
    snapshotDate: input.snapshotDate,
    draftText: input.draft ? '(Đợt kiểm kê chưa hoàn tất — số liệu tạm tính)' : '',
    placeDateText: input.placeDateText,
    valueByBook: !!input.valueByBook,
    total: input.total,
    totalCostText: `${totalCost} đồng${input.valueByBook ? ' (tạm tính theo sổ sách — đợt chưa quét kiểm kê)' : ''}`,
    totalCostWords: `${vnMoneyWords(input.total.realCost)}.`,
    signatureSlots,
    rows,
  };
  return { canRender: !invalidReason, ...(invalidReason ? { reason: invalidReason } : {}), data, rows };
}

function flattenSummaryRows(input: InventorySummaryPrintInput): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (let sectionIndex = 0; sectionIndex < input.sections.length; sectionIndex++) {
    const section = input.sections[sectionIndex]!;
    rows.push({
      ...summaryNumbers(section),
      stt: roman(sectionIndex + 1),
      code: '',
      name: section.name,
      unit: '',
      unitPrice: null,
      note: '',
      __style: { bold: true, backgroundColor: '#F8CBAD' },
    });
    section.rows.forEach((row, rowIndex) => rows.push({
      ...summaryNumbers(row),
      stt: String(rowIndex + 1),
      code: row.code,
      name: row.name,
      unit: row.unit,
      unitPrice: row.unitPrice,
      note: row.note,
      __style: {},
    }));
  }
  if (!input.sections.length) {
    rows.push({
      stt: '', code: '', name: 'Không có dữ liệu kiểm kê', unit: '', unitPrice: null,
      ...summaryNumbers(input.total), note: '', __style: { italic: true, align: 'center' },
    });
  }
  rows.push({
    ...summaryNumbers(input.total),
    stt: '', code: '', name: 'TỔNG CỘNG', unit: '', unitPrice: null, note: '',
    __style: { bold: true, backgroundColor: '#e2e8f0' },
  });
  return rows;
}

function summaryNumbers(value: SummaryNumbers | SummaryRow): SummaryNumbers {
  return {
    opening: value.opening,
    increase: value.increase,
    decrease: value.decrease,
    book: value.book,
    real: value.real,
    realCost: value.realCost,
    surplus: value.surplus,
    shortage: value.shortage,
    g1: value.g1,
    g2: value.g2,
    g3: value.g3,
    g4: value.g4,
    g5: value.g5,
    storeTop: value.storeTop,
    storeUnit: value.storeUnit,
    factory: value.factory,
    transfer: value.transfer,
    dispose: value.dispose,
  };
}

function summaryTableColumns(): TableColumnSpec[] {
  const columns: Array<{ path: string; title: string; width: number; align: 'left' | 'center' | 'right'; type?: string }> = [
    { path: 'stt', title: 'TT', width: 7, align: 'center' },
    { path: 'code', title: 'Mã số', width: 15, align: 'center' },
    { path: 'name', title: 'Danh mục', width: 54, align: 'left' },
    { path: 'unit', title: 'ĐVT', width: 9, align: 'center' },
    { path: 'unitPrice', title: 'Đơn giá', width: 16, align: 'right', type: 'integer' },
    { path: 'opening', title: 'SL đầu năm', width: 12, align: 'center', type: 'integer' },
    { path: 'increase', title: 'Tăng', width: 7, align: 'center', type: 'integer' },
    { path: 'decrease', title: 'Giảm', width: 7, align: 'center', type: 'integer' },
    { path: 'book', title: 'SL sổ sách', width: 10, align: 'center', type: 'integer' },
    { path: 'real', title: 'SL thực tế', width: 10, align: 'center', type: 'integer' },
    { path: 'realCost', title: 'Thành tiền', width: 18, align: 'right', type: 'integer' },
    { path: 'surplus', title: 'Thừa', width: 7, align: 'center', type: 'integer' },
    { path: 'shortage', title: 'Thiếu', width: 7, align: 'center', type: 'integer' },
    ...[1, 2, 3, 4, 5].map((grade) => ({ path: `g${grade}`, title: `CL ${grade}`, width: 6, align: 'center' as const, type: 'integer' })),
    { path: 'storeTop', title: 'Kho cấp bộ', width: 8, align: 'center', type: 'integer' },
    { path: 'storeUnit', title: 'Kho đơn vị', width: 8, align: 'center', type: 'integer' },
    { path: 'factory', title: 'Cơ sở SX', width: 10, align: 'center', type: 'integer' },
    { path: 'transfer', title: 'Điều đi', width: 10, align: 'center', type: 'integer' },
    { path: 'dispose', title: 'Xin thanh lý', width: 8, align: 'center', type: 'integer' },
    { path: 'note', title: 'Ghi chú', width: 20, align: 'left' },
  ];
  return columns.map((column) => ({
    id: `summary-${column.path}`,
    title: column.title,
    width: column.width,
    align: column.align,
    binding: { source: 'row', path: column.path, ...(column.type ? { format: { type: column.type } } : {}) },
  }));
}

function normalizeTitle(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
}

function roman(value: number): string {
  const numerals = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  return numerals[value] ?? String(value);
}
