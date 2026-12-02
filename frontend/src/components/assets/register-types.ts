/** Kiểu dữ liệu dùng chung cho Sổ thiết bị CNTT (DSMay). */
export type ColumnType = 'text' | 'number' | 'money' | 'date' | 'select';
export interface ColumnMeta {
  id: number | null;
  path: string;
  levels: string[];
  role: string;
  type: ColumnType;
  options: string[];
  hidden: boolean;
  order: number;
  note: string;
}
export interface SheetRow {
  id: number;
  code: string;
  name: string;
  status: string;
  condition: string;
  originalCost: number;
  departmentId: number | null;
  departmentName: string | null;
  cells: Record<string, string>;
  mismatch?: boolean;
}
export interface SheetData {
  columns: ColumnMeta[];
  rows: SheetRow[];
}
export interface MapEntry {
  value: string;
  count: number;
  target: { id: number; label: string; via: string } | null;
  create?: string;
}
export interface MappingSummary {
  departments: MapEntry[];
  categories: MapEntry[];
  funding: MapEntry[];
  locationsToCreate: number;
  models: number;
}

export const STATUS_LABEL: Record<string, string> = {
  TRONG_KHO: 'Trong kho',
  DANG_SU_DUNG: 'Đang sử dụng',
  DANG_SUA_CHUA: 'Đang sửa chữa',
  HONG: 'Hỏng',
  CHO_THANH_LY: 'Chờ thanh lý',
  DA_THANH_LY: 'Đã thanh lý',
  MAT: 'Mất',
};
export const VIA_LABEL: Record<string, string> = {
  alias: 'Đã chọn',
  direct: 'Trùng mã/tên',
  dskhoa: 'Theo dskhoa',
  synonym: 'Gợi ý',
};

export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();

/** "9.380.000", "9380000", "3,5" → số; không phải số → null */
export function toNumber(v: string | undefined | null): number | null {
  let s = String(v ?? '').replace(/[\s\u00a0₫]/g, '');
  if (!s) return null;
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
export const isNumeric = (c: ColumnMeta) => c.type === 'number' || c.type === 'money';
export const fmtNumber = (n: number, money = false) =>
  n.toLocaleString('vi-VN', { maximumFractionDigits: money ? 0 : 2 });

/** dd/mm/yyyy → yyyymmdd để sắp xếp */
export const dateKey = (v: string) => {
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}` : v;
};

export const ROLE_WIDTH: Record<string, number> = {
  GROUP_CODE: 76, DEPT: 70, LOCATION: 170, TYPE: 120, NAME: 104, SPEC: 280, RAM: 90, DRIVE: 100, MONITOR: 110,
  PRICE: 112, SOURCE: 120, FUNDING: 120, SERIAL: 150, MODEL: 120, AGENCY: 110, DATE: 100, STATUS: 110, NOTE: 200,
  AMOUNT: 120,
};
export const columnWidth = (c: ColumnMeta) => ROLE_WIDTH[c.role] ?? (isNumeric(c) ? 76 : 130);

export function excelLetter(i: number) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
