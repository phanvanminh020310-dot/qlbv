/**
 * Chuẩn lọc/sắp xếp cột kiểu Excel dùng chung cho mọi bảng QLBS.
 *
 * Một cột = một `ColumnFilterState`. Toàn bộ bảng = `Record<key, ColumnFilterState>`
 * và được gửi lên máy chủ qua query `colFilters` (chuỗi JSON) bằng
 * `serializeColFilters`. Xem `docs/table-filter-standard.md` để biết hợp đồng
 * phía máy chủ (danh sách trắng key, ngữ nghĩa từng `op`).
 *
 * Tệp này thuần logic (không React) để dùng được cả ở trang, hook và test.
 */
import { normalizeVN } from './utils';

/** Kiểu dữ liệu của cột — quyết định nhãn sắp xếp và danh sách toán tử lọc. */
export type ExcelColumnType = 'text' | 'select' | 'bool' | 'number' | 'money' | 'date';

export type ExcelSortDir = 'asc' | 'desc';

/**
 * Toán tử lọc của một cột:
 * - `eq` bằng · `neq` khác · `gt` lớn hơn · `gte` lớn hơn hoặc bằng
 * - `lt` nhỏ hơn · `lte` nhỏ hơn hoặc bằng · `between` trong khoảng (gồm hai đầu)
 * - `contains` chứa · `notContains` không chứa · `startsWith` bắt đầu bằng · `endsWith` kết thúc bằng
 * - `empty` trống · `notEmpty` không trống
 * - `in` thuộc danh sách giá trị đã tích (`values`; phần tử `''` = ô trống)
 * - `notIn` loại trừ các giá trị trong `values` (bỏ tích vài giá trị từ trạng
 *   thái "chọn tất cả" khi chưa tải hết danh sách; `''` trong `values` = loại ô trống)
 * - `color` lọc theo màu (`values` là các mã màu đã chọn)
 */
export type ExcelFilterOp =
  | 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'between'
  | 'contains' | 'notContains' | 'startsWith' | 'endsWith'
  | 'empty' | 'notEmpty' | 'in' | 'notIn' | 'color';

/**
 * Trạng thái sắp xếp + lọc của MỘT cột. Mọi trường đều tuỳ chọn;
 * `{}` (hoặc `undefined`) nghĩa là cột không sắp xếp, không lọc.
 * - `value`/`value2`: giá trị điều kiện (`value2` chỉ dùng cho `between`).
 *   Số lưu dạng chuỗi như người dùng nhập (chấp nhận `1.234.567,89`),
 *   ngày lưu ISO `yyyy-mm-dd`.
 * - `values`: danh sách đã tích cho `in`/`color`, danh sách bị loại trừ cho `notIn`.
 */
export interface ColumnFilterState {
  sort?: ExcelSortDir;
  op?: ExcelFilterOp;
  value?: string;
  value2?: string;
  values?: string[];
}

export type ColumnFilters = Record<string, ColumnFilterState>;

/** Toán tử không cần giá trị đi kèm. */
const VALUELESS_OPS: ReadonlySet<ExcelFilterOp> = new Set(['empty', 'notEmpty']);
/** Toán tử dùng `values` thay vì `value`. */
const LIST_OPS: ReadonlySet<ExcelFilterOp> = new Set(['in', 'notIn', 'color']);
/** Toán tử so sánh thứ tự — chỉ hợp với số/ngày (chữ dùng eq/contains…). */
const ORDER_OPS: ReadonlySet<ExcelFilterOp> = new Set(['gt', 'gte', 'lt', 'lte', 'between']);

const ALL_OPS: readonly ExcelFilterOp[] = [
  'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between',
  'contains', 'notContains', 'startsWith', 'endsWith',
  'empty', 'notEmpty', 'in', 'notIn', 'color',
];

/** Nhãn tiếng Việt của toán tử, đổi theo kiểu cột (vd "Bằng" / "Bằng ngày"). */
export function excelFilterOpLabel(op: ExcelFilterOp, type: ExcelColumnType = 'text'): string {
  const numeric = type === 'number' || type === 'money';
  const date = type === 'date';
  switch (op) {
    case 'eq': return date ? 'Bằng ngày' : 'Bằng';
    case 'neq': return date ? 'Khác ngày' : 'Khác';
    case 'gt': return date ? 'Sau ngày' : 'Lớn hơn';
    case 'gte': return date ? 'Từ ngày' : 'Lớn hơn hoặc bằng';
    case 'lt': return date ? 'Trước ngày' : 'Nhỏ hơn';
    case 'lte': return date ? 'Đến ngày' : 'Nhỏ hơn hoặc bằng';
    case 'between': return date ? 'Trong khoảng ngày' : 'Trong khoảng';
    case 'contains': return 'Chứa';
    case 'notContains': return 'Không chứa';
    case 'startsWith': return 'Bắt đầu bằng';
    case 'endsWith': return 'Kết thúc bằng';
    case 'empty': return 'Trống';
    case 'notEmpty': return 'Không trống';
    case 'in': return 'Thuộc các giá trị đã chọn';
    case 'notIn': return 'Loại trừ các giá trị đã bỏ chọn';
    case 'color': return 'Theo màu';
    default: return numeric ? 'Bằng' : 'Bằng';
  }
}

/**
 * Toán tử hiện trong mục "Bộ lọc số/chữ/ngày" của popup (không gồm
 * `in`/`notIn`/`color` vì các mục đó có khu vực riêng: danh sách tích chọn
 * và dải màu).
 */
export function excelConditionOps(type: ExcelColumnType): ExcelFilterOp[] {
  if (type === 'number' || type === 'money' || type === 'date') {
    return ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'];
  }
  return ['eq', 'neq', 'contains', 'notContains', 'startsWith', 'endsWith', 'empty', 'notEmpty'];
}

/** Nhãn sắp xếp kiểu Excel theo kiểu cột: A→Z / nhỏ→lớn / cũ→mới. */
export function excelSortLabel(dir: ExcelSortDir, type: ExcelColumnType = 'text'): string {
  if (type === 'number' || type === 'money') return dir === 'asc' ? 'Sắp xếp từ nhỏ đến lớn' : 'Sắp xếp từ lớn đến nhỏ';
  if (type === 'date') return dir === 'asc' ? 'Sắp xếp từ cũ đến mới' : 'Sắp xếp từ mới đến cũ';
  return dir === 'asc' ? 'Sắp xếp A → Z' : 'Sắp xếp Z → A';
}

/**
 * Chuẩn hoá một trạng thái cột: bỏ trường rỗng/thừa, khử trùng `values`.
 * Trả `undefined` khi cột không còn sắp xếp lẫn lọc.
 * Lưu ý: `values: ['']` (chỉ chọn ô trống) là lọc thật, được giữ nguyên.
 */
export function cleanColumnFilter(state?: ColumnFilterState | null): ColumnFilterState | undefined {
  if (!state || typeof state !== 'object') return undefined;
  const out: ColumnFilterState = {};
  if (state.sort === 'asc' || state.sort === 'desc') out.sort = state.sort;
  const op = state.op && ALL_OPS.includes(state.op) ? state.op : undefined;
  if (op) {
    if (VALUELESS_OPS.has(op)) {
      out.op = op;
    } else if (LIST_OPS.has(op)) {
      const values = [...new Set((state.values ?? []).map((v) => String(v)))];
      if (values.length) { out.op = op; out.values = values; }
    } else if (op === 'between') {
      const value = state.value?.trim() ?? '';
      const value2 = state.value2?.trim() ?? '';
      if (value || value2) {
        out.op = op;
        if (value) out.value = value;
        if (value2) out.value2 = value2;
      }
    } else {
      const value = state.value?.trim() ?? '';
      if (value) { out.op = op; out.value = value; }
    }
  }
  return out.sort || out.op ? out : undefined;
}

/** Cột có đang lọc thật không (không tính sắp xếp). */
export function isColumnFilterActive(state?: ColumnFilterState | null): boolean {
  return Boolean(cleanColumnFilter(state)?.op);
}

/** Số cột đang lọc trong toàn bảng (để hiện badge "Lọc nâng cao (n)"). */
export function countActiveColumnFilters(filters: ColumnFilters): number {
  return Object.values(filters).filter((s) => isColumnFilterActive(s)).length;
}

/**
 * Ghi trạng thái một cột vào bản đồ toàn bảng (trả bản đồ mới, không sửa bản cũ).
 * Nếu cột này nhận `sort` thì tự xoá `sort` của mọi cột khác — một bảng chỉ
 * sắp xếp theo một cột tại một thời điểm, giống Excel và `sortBy/sortDir` hiện hữu.
 */
export function setColumnFilterState(
  filters: ColumnFilters,
  key: string,
  next?: ColumnFilterState | null,
): ColumnFilters {
  const cleaned = cleanColumnFilter(next);
  const out: ColumnFilters = {};
  for (const [k, v] of Object.entries(filters)) {
    if (k === key) continue;
    const c = cleanColumnFilter(v);
    if (!c) continue;
    if (cleaned?.sort && c.sort) delete c.sort;
    if (c.sort || c.op) out[k] = c;
  }
  if (cleaned) out[key] = cleaned;
  return out;
}

/** Xoá lọc của một cột nhưng giữ nguyên sắp xếp của nó (nút "Xoá lọc từ …"). */
export function clearColumnFilterKeepSort(
  filters: ColumnFilters,
  key: string,
): ColumnFilters {
  return setColumnFilterState(filters, key, { sort: filters[key]?.sort });
}

/** Chiều sắp xếp tiếp theo khi bấm tiêu đề cột: chưa → tăng → giảm → chưa. */
export function nextSortDir(current?: ExcelSortDir): ExcelSortDir | undefined {
  return current === undefined ? 'asc' : current === 'asc' ? 'desc' : undefined;
}

/** Cột đang sắp xếp (nếu có) — để trang trích sang `sortBy/sortDir` kiểu cũ. */
export function extractColumnSort(
  filters: ColumnFilters,
): { sortBy: string; sortDir: ExcelSortDir } | undefined {
  for (const [key, state] of Object.entries(filters)) {
    const sort = cleanColumnFilter(state)?.sort;
    if (sort) return { sortBy: key, sortDir: sort };
  }
  return undefined;
}

/**
 * Tuần tự hoá toàn bộ lọc cột thành chuỗi JSON cho query `colFilters`.
 * Trả `''` khi không cột nào lọc/sắp xếp (trang tự bỏ tham số rỗng).
 * `includeSort: false` khi trang đã trích sắp xếp sang `sortBy/sortDir` riêng.
 *
 * Ví dụ: `{"originalCost":{"op":"between","value":"1000000","value2":"5000000"},
 *          "status":{"sort":"asc","op":"in","values":["ACTIVE",""]}}`
 */
export function serializeColFilters(
  filters: ColumnFilters,
  options?: { includeSort?: boolean },
): string {
  const includeSort = options?.includeSort ?? true;
  const out: ColumnFilters = {};
  for (const [key, state] of Object.entries(filters)) {
    const c = cleanColumnFilter(state);
    if (!c) continue;
    if (!includeSort) delete c.sort;
    if (c.sort || c.op) out[key] = c;
  }
  return Object.keys(out).length ? JSON.stringify(out) : '';
}

/** Đọc ngược `colFilters` từ URL/query; chuỗi hỏng/rỗng → `{}` (không ném lỗi). */
export function parseColFilters(raw?: string | null): ColumnFilters {
  if (!raw) return {};
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return {}; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: ColumnFilters = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const c = cleanColumnFilter(value as ColumnFilterState);
    if (c) out[key] = c;
  }
  // Chỉ giữ một cột sắp xếp (cột đầu tiên gặp) nếu URL bị sửa tay.
  let sortSeen = false;
  for (const state of Object.values(out)) {
    if (!state.sort) continue;
    if (sortSeen) delete state.sort;
    else sortSeen = true;
  }
  return out;
}

/** Mô tả ngắn tiếng Việt của lọc/sắp xếp một cột (tooltip, chip, aria-label). */
export function describeColumnFilter(
  state?: ColumnFilterState | null,
  type: ExcelColumnType = 'text',
): string {
  const c = cleanColumnFilter(state);
  if (!c) return '';
  const parts: string[] = [];
  if (c.sort) parts.push(excelSortLabel(c.sort, type).replace(/^Sắp xếp /, 'sắp xếp '));
  if (c.op) {
    if (c.op === 'in' || c.op === 'notIn') {
      const labels = (c.values ?? []).map((v) => (v === '' ? '(Trống)' : v));
      const verb = c.op === 'in' ? 'chọn' : 'loại trừ';
      parts.push(`${verb} ${labels.length} giá trị: ${labels.slice(0, 3).join(', ')}${labels.length > 3 ? '…' : ''}`);
    } else if (c.op === 'color') {
      parts.push(`lọc theo ${(c.values ?? []).length} màu`);
    } else if (VALUELESS_OPS.has(c.op)) {
      parts.push(excelFilterOpLabel(c.op, type).toLowerCase());
    } else if (c.op === 'between') {
      parts.push(`${excelFilterOpLabel(c.op, type).toLowerCase()} ${c.value ?? '…'} – ${c.value2 ?? '…'}`);
    } else {
      parts.push(`${excelFilterOpLabel(c.op, type).toLowerCase()} “${c.value ?? ''}”`);
    }
  }
  return parts.join(' · ');
}

/** Đọc số người dùng nhập kiểu Việt (`1.234.567,89`) lẫn kiểu máy (`1234.56`). */
export function parseExcelNumber(raw?: string | number | null): number {
  if (typeof raw === 'number') return raw;
  if (raw === null || raw === undefined) return Number.NaN;
  let s = String(raw).trim().replace(/\s/g, '');
  if (!s) return Number.NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return Number(s);
}

function cellText(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell);
}

function isBlankCell(cell: unknown): boolean {
  return cell === null || cell === undefined || (typeof cell === 'string' && cell.trim() === '');
}

/**
 * Kiểm tra một ô có khớp lọc của cột không — dùng cho bảng lọc tại trình duyệt
 * (dữ liệu đã tải hết). Bảng phân trang phía máy chủ thì gửi `colFilters` lên API
 * thay vì lọc tại đây. Chữ so không phân biệt hoa/thường và dấu tiếng Việt;
 * ô trống không khớp mọi điều kiện so sánh (kể cả `neq`/`notContains`),
 * chỉ khớp `empty`, `in` có chứa `''`, hoặc `notIn` không chứa `''`
 * (loại trừ vài giá trị thì ô trống vẫn còn) — giống Excel.
 */
export function matchesColumnFilter(
  cell: unknown,
  state?: ColumnFilterState | null,
  type: ExcelColumnType = 'text',
): boolean {
  const c = cleanColumnFilter(state);
  if (!c?.op) return true;
  const blank = isBlankCell(cell);
  if (c.op === 'empty') return blank;
  if (c.op === 'notEmpty') return !blank;
  if (c.op === 'in') return (c.values ?? []).includes(blank ? '' : cellText(cell));
  if (c.op === 'notIn') return !(c.values ?? []).includes(blank ? '' : cellText(cell));
  if (c.op === 'color') return !blank && (c.values ?? []).includes(cellText(cell));
  if (blank) return false;

  if (type === 'number' || type === 'money') {
    const n = parseExcelNumber(cell as string | number);
    const a = parseExcelNumber(c.value);
    const b = parseExcelNumber(c.value2);
    if (Number.isNaN(n)) return false;
    switch (c.op) {
      case 'eq': return n === a;
      case 'neq': return n !== a;
      case 'gt': return n > a;
      case 'gte': return n >= a;
      case 'lt': return n < a;
      case 'lte': return n <= a;
      case 'between': return (Number.isNaN(a) || n >= a) && (Number.isNaN(b) || n <= b);
      default: break; // contains… trên số: rơi xuống so chữ bên dưới
    }
  }
  if (type === 'date' && (ORDER_OPS.has(c.op) || c.op === 'eq' || c.op === 'neq')) {
    const d = cellText(cell).slice(0, 10);
    const a = (c.value ?? '').slice(0, 10);
    const b = (c.value2 ?? '').slice(0, 10);
    switch (c.op) {
      case 'eq': return d === a;
      case 'neq': return d !== a;
      case 'gt': return d > a;
      case 'gte': return d >= a;
      case 'lt': return d < a;
      case 'lte': return d <= a;
      case 'between': return (!a || d >= a) && (!b || d <= b);
      default: return true;
    }
  }
  const hay = normalizeVN(cellText(cell));
  const needle = normalizeVN(c.value ?? '');
  switch (c.op) {
    case 'eq': return hay === needle;
    case 'neq': return hay !== needle;
    case 'contains': return hay.includes(needle);
    case 'notContains': return !hay.includes(needle);
    case 'startsWith': return hay.startsWith(needle);
    case 'endsWith': return hay.endsWith(needle);
    default: return true;
  }
}

/**
 * So sánh hai ô để sắp xếp tại trình duyệt: ô trống luôn xuống cuối
 * (cả tăng lẫn giảm, giống Excel), chữ theo thứ tự tiếng Việt.
 * Dùng: `rows.sort((a, b) => compareExcelValues(a[key], b[key], type, dir))`.
 */
export function compareExcelValues(
  a: unknown,
  b: unknown,
  type: ExcelColumnType = 'text',
  dir: ExcelSortDir = 'asc',
): number {
  const blankA = isBlankCell(a);
  const blankB = isBlankCell(b);
  if (blankA && blankB) return 0;
  if (blankA) return 1;
  if (blankB) return -1;
  let cmp: number;
  if (type === 'number' || type === 'money') {
    const na = parseExcelNumber(a as string | number);
    const nb = parseExcelNumber(b as string | number);
    cmp = Number.isNaN(na) || Number.isNaN(nb)
      ? cellText(a).localeCompare(cellText(b), 'vi')
      : na - nb;
  } else if (type === 'date') {
    cmp = cellText(a).localeCompare(cellText(b));
  } else {
    cmp = cellText(a).localeCompare(cellText(b), 'vi', { numeric: true, sensitivity: 'base' });
  }
  return dir === 'asc' ? cmp : -cmp;
}
