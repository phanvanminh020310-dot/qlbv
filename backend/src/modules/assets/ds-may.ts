import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { normalizeKey } from '../users/user-import.parser';

export const separator = ' › ';
/** Nhóm nội bộ cho cột một tầng của sổ gốc. Khi hiển thị và xuất Excel, các nhóm này được ẩn. */
export const syntheticGroups = ['Nhận diện', 'Sử dụng', 'Kỹ thuật', 'Nguồn gốc', 'Mở rộng'];
/** Cột A→R của sổ DSMay theo đúng thứ tự Excel, mỗi cột gắn nhóm nội bộ để lưu ổn định. */
const profile: [string, string][] = [
  ['Nhận diện', 'Mã Nhóm'],
  ['Sử dụng', 'Khoa'],
  ['Sử dụng', 'Vị trí cụ thể'],
  ['Nhận diện', 'Loại máy'],
  ['Nhận diện', 'Tên máy BV'],
  ['Kỹ thuật', 'Thông số nhà sản xuất'],
  ['Kỹ thuật', 'RAM'],
  ['Kỹ thuật', 'Drive'],
  ['Kỹ thuật', 'Màn Hình'],
  ['Nguồn gốc', 'Đơn Giá'],
  ['Nguồn gốc', 'Nguồn cấp Máy móc trang thiết bị'],
  ['Nguồn gốc', 'Nguồn kinh phí'],
  ['Kỹ thuật', 'Serial'],
  ['Kỹ thuật', 'Model'],
  ['Sử dụng', 'Cơ quan Quản lý'],
  ['Sử dụng', 'Ngày Lắp máy'],
  ['Sử dụng', 'Tình Trạng'],
];
const known = new Map(profile.map(([group, label]) => [normalizeKey(label), group + separator + label] as const));
export const defaultRegisterColumns = [
  ...known.values(),
  'Mở rộng › Số lượng KK ngày 01.1.2024',
  'Số lượng tăng giảm › Tăng',
  'Số lượng tăng giảm › Giảm',
  'Số lượng KK 0h ngày 01.01.2025 › SL sổ sách',
  'Số lượng KK 0h ngày 01.01.2025 › Thực tế kiểm kê › SL thực tế',
  'Số lượng KK 0h ngày 01.01.2025 › Thực tế kiểm kê › Thành tiền',
  'Số lượng chênh lệch › Thừa',
  'Số lượng chênh lệch › Thiếu',
  ...[1, 2, 3, 4, 5].map((i) => 'Phân cấp chất lượng › ' + i),
  'Phân bố › Kho cấp bộ',
  'Phân bố › Kho đơn vị',
  'Phân bố › Cơ sở sản xuất',
  'SL không thích hợp với n.vụ › Đề nghị điều đi',
  'SL không thích hợp với n.vụ › Xin thanh lý',
  'Ghi chú › Ghi chú',
];
export const field = (label: string) => known.get(normalizeKey(label)) ?? 'Ghi chú' + separator + label;
export const registerCodeHeader = 'Mã tài sản QLBV';
export type Cells = Record<string, string>;
export type RegisterLine = { line: number; code: string; cells: Cells; name: string };

/* ------------------------------------------------------------------ Vai trò cột */

export type Role =
  | 'GROUP_CODE' | 'DEPT' | 'LOCATION' | 'TYPE' | 'NAME' | 'SPEC' | 'RAM' | 'DRIVE' | 'MONITOR'
  | 'PRICE' | 'SOURCE' | 'FUNDING' | 'SERIAL' | 'MODEL' | 'AGENCY' | 'DATE' | 'STATUS'
  | 'OPEN' | 'INC' | 'DEC' | 'BOOK' | 'ACTUAL' | 'AMOUNT' | 'SURPLUS' | 'SHORT'
  | 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'DIST' | 'TRANSFER' | 'DISPOSE' | 'NOTE' | '';

const leafRoles: Record<string, Role> = {
  manhom: 'GROUP_CODE', khoa: 'DEPT', vitricuthe: 'LOCATION', loaimay: 'TYPE', tenmaybv: 'NAME',
  thongsonhasanxuat: 'SPEC', ram: 'RAM', drive: 'DRIVE', manhinh: 'MONITOR', dongia: 'PRICE',
  nguoncapmaymoctrangthietbi: 'SOURCE', nguonkinhphi: 'FUNDING', serial: 'SERIAL', model: 'MODEL',
  coquanquanly: 'AGENCY', ngaylapmay: 'DATE', tinhtrang: 'STATUS', ghichu: 'NOTE',
  slsosach: 'BOOK', slthucte: 'ACTUAL', thanhtien: 'AMOUNT', thua: 'SURPLUS', thieu: 'SHORT',
  denghidieudi: 'TRANSFER', xinthanhly: 'DISPOSE',
};

/** Vai trò nghiệp vụ của một cột (không phụ thuộc kỳ kiểm kê ghi trong tiêu đề). */
export function columnRole(path: string): Role {
  const parts = path.split(separator).map(normalizeKey);
  const leaf = parts.at(-1) ?? '';
  const parent = parts.at(-2) ?? '';
  if (parent === 'phancapchatluong' && /^[1-5]$/.test(leaf)) return ('Q' + leaf) as Role;
  if (parent === 'phanbo') return 'DIST';
  if (parent === 'soluongtanggiam' && leaf === 'tang') return 'INC';
  if (parent === 'soluongtanggiam' && leaf === 'giam') return 'DEC';
  if (leaf.startsWith('soluongkk') && parts.length <= 2) return 'OPEN';
  return leafRoles[leaf] ?? '';
}

export type ColumnType = 'text' | 'number' | 'money' | 'date' | 'select';
const numericRoles = new Set<Role>(['OPEN', 'INC', 'DEC', 'BOOK', 'ACTUAL', 'SURPLUS', 'SHORT', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'DIST', 'TRANSFER', 'DISPOSE']);
export const isNumericRole = (r: Role) => numericRoles.has(r) || r === 'PRICE' || r === 'AMOUNT';
export function defaultType(role: Role): ColumnType {
  if (role === 'PRICE' || role === 'AMOUNT') return 'money';
  if (numericRoles.has(role)) return 'number';
  if (role === 'DATE') return 'date';
  if (role === 'STATUS' || role === 'SOURCE' || role === 'FUNDING' || role === 'AGENCY') return 'select';
  return 'text';
}
/** Danh sách chọn lấy từ Data Validation của sổ gốc, bổ sung giá trị thực tế đã gặp. */
export const defaultOptions: Partial<Record<Role, string[]>> = {
  STATUS: ['Lắp mới', 'Sửa chữa', 'Nâng cấp', 'Thu hồi', 'Thay thế', 'Chuyển Khoa', 'Nhập khoa'],
  SOURCE: ['Đấu thầu', 'Chỉ định thầu', 'Mua lẻ', 'BQP cấp', 'QK7 cấp', 'QĐ34 cấp', 'Cho tặng'],
  FUNDING: ['Trên cấp', 'BV tự cân đối', 'Tài trợ'],
  AGENCY: ['Máy QS', 'Dược Quản lý', 'Khoa tự mua', 'Chưa xác định'],
};
/** Lỗi gõ đã gặp trong sổ gốc → giá trị chuẩn. */
const typos: Partial<Record<Role, Record<string, string>>> = {
  STATUS: { dichuyen: 'Chuyển Khoa', chuyen: 'Chuyển Khoa', lapdat: 'Lắp mới', moi: 'Lắp mới' },
};

/** Chuẩn hoá giá trị chọn: "mua lẻ" → "Mua lẻ", "Sừa chữa" → "Sửa chữa", "Di chuyển" → "Chuyển Khoa". */
export function canonicalValue(role: Role, value: string, options = defaultOptions[role] ?? []): string {
  const v = value.replace(/\s+/g, ' ').trim();
  if (!v) return v;
  const key = normalizeKey(v);
  const hit = options.find((o) => normalizeKey(o) === key) ?? typos[role]?.[key];
  return hit ?? v;
}

/** Các nhãn hiển thị theo tầng: bỏ nhóm nội bộ để tiêu đề giống sổ gốc. */
export function displayLevels(path: string): string[] {
  const parts = path.split(separator);
  if (syntheticGroups.includes(parts[0]) && parts.length > 1) return parts.slice(1);
  if (parts.length === 2 && normalizeKey(parts[0]) === normalizeKey(parts[1])) return [parts[0]];
  return parts;
}

/* ------------------------------------------------------------------ Số và công thức */

/** "9.380.000", "9,380,000", "3669120.37", "1 200" → số. Không phải số → null. */
export function parseNumber(value: string | undefined | null): number | null {
  let v = String(value ?? '').replace(/[\s\u00a0₫đ]/gi, '').trim();
  if (!v) return null;
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(v)) v = v.replace(/[.,]/g, '');
  else if (/^-?\d+,\d+$/.test(v)) v = v.replace(',', '.');
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
const fmt = (n: number) => String(Math.round(n * 100) / 100);

export type RoleIndex = Partial<Record<Role, string>>;
/** Cột đầu tiên mang mỗi vai trò (theo thứ tự cột). */
export function roleIndex(paths: string[]): RoleIndex {
  const out: RoleIndex = {};
  for (const p of paths) {
    const r = columnRole(p);
    if (r && !out[r]) out[r] = p;
  }
  return out;
}

/**
 * Công thức của sổ gốc: W = S + T − U, X = W × K, AJ (xin thanh lý) = U.
 * Chỉ tính lại khi người dùng sửa ô đầu vào trên web; số liệu nhập từ Excel giữ nguyên.
 */
export function applyFormulas(cells: Cells, previous: Cells | undefined, roles: RoleIndex): Cells {
  const out = { ...cells };
  const changed = (r: Role) => !!roles[r] && (out[roles[r]!] ?? '') !== (previous?.[roles[r]!] ?? '');
  const get = (r: Role) => (roles[r] ? parseNumber(out[roles[r]!]) : null);
  if ((changed('OPEN') || changed('INC') || changed('DEC')) && roles.ACTUAL && get('OPEN') !== null) {
    out[roles.ACTUAL] = fmt((get('OPEN') ?? 0) + (get('INC') ?? 0) - (get('DEC') ?? 0));
  }
  if (changed('DEC') && roles.DISPOSE && previous?.[roles.DISPOSE] === previous?.[roles.DEC!]) {
    out[roles.DISPOSE] = out[roles.DEC!] ?? '';
  }
  const actual = get('ACTUAL');
  if (roles.AMOUNT && actual !== null && (changed('OPEN') || changed('INC') || changed('DEC') || changed('ACTUAL') || changed('PRICE'))) {
    out[roles.AMOUNT] = fmt(actual * (get('PRICE') ?? 0));
  }
  return out;
}

/** Kiểm tra như cột AK: SL thực tế phải bằng tổng các cấp chất lượng. */
export function qualityMismatch(cells: Cells, roles: RoleIndex): boolean {
  const grades = (['Q1', 'Q2', 'Q3', 'Q4', 'Q5'] as Role[]).map((r) => (roles[r] ? parseNumber(cells[roles[r]!]) : null));
  const actual = roles.ACTUAL ? parseNumber(cells[roles.ACTUAL]) : null;
  if (actual === null || grades.every((g) => g === null)) return false;
  return actual !== grades.reduce<number>((s, g) => s + (g ?? 0), 0);
}

/* ------------------------------------------------------------------ Đọc sheet DSMay */

function columnPath(levels: string[]) {
  const parts = levels.filter((v, i) => v && levels.indexOf(v) === i);
  if (!parts.length) return '';
  if (parts.length > 1) return parts.join(separator);
  const [title] = parts;
  if (title.includes(separator)) return title;
  if (normalizeKey(title) === 'ghichu') return field('Ghi chú');
  return known.get(normalizeKey(title)) ?? 'Mở rộng' + separator + title;
}

/** Cột nhập có thể đổi vị trí. Mẫu cũ có 3 hàng tiêu đề gộp và 1 hàng ký hiệu A, B, C. */
export function parseDsMay(grid: string[][]) {
  const header = grid.findIndex(
    (row, i) =>
      i < 30 &&
      row.some((v) => normalizeKey(v.split(separator).at(-1) ?? '') === 'manhom') &&
      row.some((v) => normalizeKey(v.split(separator).at(-1) ?? '') === 'loaimay'),
  );
  if (header < 0) throw new BadRequestException('Sheet DSMay thiếu tiêu đề Mã Nhóm hoặc Loại máy.');
  const top = grid[header];
  const stt = top.findIndex((v) => normalizeKey(v) === 'stt');
  const codeIndex = top.findIndex((v) => normalizeKey(v) === normalizeKey(registerCodeHeader));
  let start = header + 1;
  while (stt >= 0 && normalizeKey(grid[start]?.[stt] ?? '') === 'stt') start++;
  if (stt >= 0 && grid[start]?.[stt] === 'A' && grid[start].includes('B')) start++;
  const levels = grid.slice(header, start);
  if (levels.at(-1)?.[stt] === 'A') levels.pop();
  const width = grid.reduce((n, row) => Math.max(n, row.length), 0);
  if (width > 256 || grid.length - start > 5000)
    throw new BadRequestException('DSMay hỗ trợ tối đa 256 cột và 5000 dòng mỗi lần nhập.');
  const columns = Array.from({ length: width }, (_, i) =>
    i === stt || i === codeIndex
      ? ''
      : columnPath(levels.map((r) => (r[i] ?? '').replace(/\s+/g, ' ').trim())),
  );
  // Cột không có tiêu đề (vd AL "Thu hồi bàn giao…") được gộp vào Ghi chú thay vì tạo tiêu chí rác.
  const loose = columns.map((p, i) => (!p && i !== stt && i !== codeIndex ? i : -1)).filter((i) => i >= 0);
  const note = field('Ghi chú');
  const paths = columns.filter(Boolean);
  if (new Set(paths).size !== paths.length)
    throw new BadRequestException('DSMay có tiêu đề trùng trong cùng nhóm. Hãy đặt tên riêng cho từng tiêu chí.');
  if (paths.some((p) => p.length > 240)) throw new BadRequestException('Tiêu đề tiêu chí dài quá 240 ký tự.');
  const roles = roleIndex(paths);
  const rows: RegisterLine[] = [];
  const occurrences = new Map<string, number>();
  for (let i = start; i < grid.length; i++) {
    const cells: Cells = Object.fromEntries(columns.flatMap((path, j) => (path && grid[i][j] ? [[path, grid[i][j]]] : [])));
    if (!Object.keys(cells).length) continue;
    const extra = loose.map((j) => grid[i][j]?.trim()).filter(Boolean);
    // Cột kiểm tra "Sai" là công thức; web tự tính lại.
    if (cells[note] === 'Sai') delete cells[note];
    if (extra.length) cells[note] = [cells[note], ...extra].filter(Boolean).join(' · ');
    const name = cells[field('Tên máy BV')] || cells[field('Loại máy')] || cells[field('Thông số nhà sản xuất')] || '';
    // Mẫu cũ thiếu mã duy nhất. Mã này ổn định khi nhập lại tệp; bản xuất luôn mang mã tường minh.
    const identity = [
      'Mã Nhóm',
      'Khoa',
      'Vị trí cụ thể',
      'Loại máy',
      'Tên máy BV',
      'Serial',
      'Thông số nhà sản xuất',
    ].map((k) => (cells[field(k)] ?? '').trim().toLowerCase());
    const hash = createHash('sha256').update(JSON.stringify(identity)).digest('hex').slice(0, 16).toUpperCase();
    const ordinal = (occurrences.get(hash) ?? 0) + 1;
    occurrences.set(hash, ordinal);
    const code = grid[i][codeIndex]?.trim().toUpperCase() || `DS-${hash}-${ordinal}`;
    rows.push({ line: i + 1, code, cells, name });
  }
  if (!rows.length) throw new BadRequestException('Sheet DSMay chưa có dòng thiết bị.');
  normalizeRows(rows, roles);
  return { columns: paths, rows, headerLine: header + 1, codeIndex, width };
}

/** Chuẩn hoá chữ hoa/thường và lỗi gõ ở các cột danh sách chọn, sau khi đã tính mã ổn định. */
export function normalizeRows(rows: { cells: Cells }[], roles: RoleIndex) {
  for (const role of ['STATUS', 'SOURCE', 'FUNDING', 'AGENCY'] as Role[]) {
    const path = roles[role];
    if (!path) continue;
    for (const r of rows) if (r.cells[path]) r.cells[path] = canonicalValue(role, r.cells[path]);
  }
  // Loại máy: gộp các cách viết ("máy tính", "Máy Tính") về dạng phổ biến nhất, viết hoa chữ đầu.
  const typePath = roles.TYPE;
  if (typePath) {
    const variants = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const v = r.cells[typePath]?.replace(/\s+/g, ' ').trim();
      if (!v) continue;
      const key = normalizeKey(v);
      const m = variants.get(key) ?? new Map<string, number>();
      m.set(v, (m.get(v) ?? 0) + 1);
      variants.set(key, m);
    }
    const best = new Map(
      [...variants].map(([k, m]) => {
        // Cùng số lần: ưu tiên dạng "Máy tính" (chỉ hoa chữ đầu) hơn "Máy Tính"/"MÁY TÍNH".
        const cap = (v: string) => v[0].toUpperCase() + v.slice(1);
        const sentence = (v: string) => Number(cap(v) === v[0].toUpperCase() + v.slice(1).toLowerCase());
        const sorted = [...m].sort((a, b) => b[1] - a[1] || sentence(b[0]) - sentence(a[0]));
        return [k, cap(sorted[0][0])] as const;
      }),
    );
    for (const r of rows) {
      const v = r.cells[typePath];
      if (v) r.cells[typePath] = best.get(normalizeKey(v)) ?? v;
    }
  }
  const date = roles.DATE;
  if (date) {
    for (const r of rows) {
      const v = r.cells[date];
      const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) r.cells[date] = `${m[3]}/${m[2]}/${m[1]}`;
    }
  }
}

/* ------------------------------------------------------------------ Sheet DMMay, dskhoa */

export type ModelLine = { code: string; name: string; group: string; unit: string; unitPrice: number; order: number };
const units = new Set(['cai', 'met', 'bo', 'chiec', 'm', 'he', 'hethong']);
/** DMMay: hàng tiêu đề mục (vd "MÁY TÍNH BÀN") là nhóm; cột Nhóm đôi khi ghi ĐVT nên dùng nhóm mục khi đó. */
export function parseDmMay(grid: string[][]): ModelLine[] {
  const header = grid.findIndex((r, i) => i < 15 && r.some((v) => normalizeKey(v) === 'maloai'));
  if (header < 0) return [];
  const h = grid[header].map(normalizeKey);
  const at = (k: string[]) => h.findIndex((v) => k.includes(v));
  const code = at(['maloai']), name = at(['tenmay', 'ten']), group = at(['nhom']), price = at(['dongia']);
  const out = new Map<string, ModelLine>();
  let section = '';
  for (let i = header + 1; i < grid.length; i++) {
    const row = grid[i] ?? [];
    const c = (row[code] ?? '').trim().toUpperCase();
    const n = (row[name] ?? '').replace(/\s+/g, ' ').trim();
    if (!c) {
      if (n) section = n[0] + n.slice(1).toLowerCase();
      continue;
    }
    if (!/^[A-Z]{1,4}\d{1,5}$/.test(c) || out.has(c)) continue;
    let g = (row[group] ?? '').replace(/\s+/g, ' ').trim();
    const unit = units.has(normalizeKey(g)) ? g[0].toUpperCase() + g.slice(1) : 'Cái';
    if (!g || units.has(normalizeKey(g))) g = section.replace(/^(thiết bị|hệ thống)\s+/i, '') || 'Khác';
    g = groupSynonyms[normalizeKey(g)] ?? g;
    out.set(c, { code: c, name: n || c, group: g[0].toUpperCase() + g.slice(1), unit, unitPrice: parseNumber(row[price]) ?? 0, order: out.size + 1 });
  }
  // "Máy tinh"/"máy tính", "Thiết bị mang"/"Thiết bị mạng": gộp về cách viết phổ biến nhất.
  const counts = new Map<string, Map<string, number>>();
  for (const m of out.values()) {
    const k = normalizeKey(m.group);
    const v = counts.get(k) ?? new Map<string, number>();
    v.set(m.group, (v.get(m.group) ?? 0) + 1);
    counts.set(k, v);
  }
  for (const m of out.values()) m.group = [...counts.get(normalizeKey(m.group))!].sort((a, b) => b[1] - a[1])[0][0];
  return [...out.values()];
}
const groupSynonyms: Record<string, string> = { network: 'Thiết bị mạng', wifi: 'Modem', tablet: 'Máy tính bảng', khac: 'Khác' };

export type KhoaLine = { code: string; fullName: string; shortName: string; admin: string; head: string };
/** Bảng dskhoa trong sổ (mã khoa → tên đầy đủ, tên tắt). Dùng làm từ điển đồng nghĩa, không tạo khoa mới. */
export function parseDsKhoa(grid: string[][]): KhoaLine[] {
  const out: KhoaLine[] = [];
  for (const row of grid.slice(1)) {
    const [code, admin, head, fullName, shortName] = (row ?? []).map((v) => (v ?? '').replace(/\s+/g, ' ').trim());
    if (!code || !fullName || code.length > 12) continue;
    out.push({ code, fullName, shortName: shortName ?? '', admin: admin ?? '', head: head ?? '' });
  }
  return out;
}

/** Bảng dskhoa của sổ "2026 - Trang thiết bị CNTT mới" — dùng khi tệp nhập hoặc dữ liệu cũ không kèm sheet này. */
export const defaultDsKhoa: KhoaLine[] = [
  ['A1', 'KHOA NỘI TỔNG HỢP', 'Khoa A1'],
  ['A2', 'KHOA THẦN KINH - TÂM THẦN', 'Khoa A2'],
  ['A3', 'KHOA NỘI THẬN LỌC MÁU', 'Khoa A3'],
  ['A4', 'KHOA YHCT - PHCN', 'Khoa A4'],
  ['A5', 'KHOA TRUYỀN NHIỄM - DA LIỄU - DỊ ỨNG', 'Khoa A5'],
  ['B1', 'KHOA CHẤN THƯƠNG - CHỈNH HÌNH', 'Khoa B1'],
  ['B2', 'KHOA NGOẠI TỔNG HỢP', 'Khoa B2'],
  ['B3', 'KHOA CHUYÊN KHOA', 'Khoa B3'],
  ['B4', 'KHOA PHỤ SẢN - NHI', 'Khoa B4'],
  ['B5', 'KHOA GÂY MÊ HỒI SỨC', 'Khoa B5'],
  ['C1', 'KHOA CĐHA - CĐCN', 'Khoa C1'],
  ['C2', 'KHOA XÉT NGHIỆM - GIẢI PHẪU BỆNH', 'Khoa C2'],
  ['CC', 'KHOA CẤP CỨU', 'Khoa CC'],
  ['KB', 'KHOA KHÁM BỆNH', 'Khoa KB'],
  ['DU', 'KHOA DƯỢC TRANG BỊ', 'Khoa D-TB'],
  ['TC', 'TÀI CHÍNH', 'Ban TC'],
  ['TMHC', 'BAN THAM MƯU HÀNH CHÍNH', 'Ban TMHC'],
  ['CT', 'BAN CHÍNH TRỊ', 'Ban CT'],
  ['KHTH', 'BAN KẾ HOẠCH TỔNG HỢP', 'Ban KHTH'],
  ['DD', 'BAN ĐIỀU DƯỠNG - DINH DƯỠNG', 'Ban ĐD-DD'],
].map(([code, fullName, shortName]) => ({ code, fullName, shortName, admin: '', head: '' }));
