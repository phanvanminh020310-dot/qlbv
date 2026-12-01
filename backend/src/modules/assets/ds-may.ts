import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { normalizeKey } from '../users/user-import.parser';

export const separator = ' › ';
const groups: Record<string, string[]> = {
  'Nhận diện': ['Mã Nhóm', 'Loại máy', 'Tên máy BV'],
  'Sử dụng': ['Khoa', 'Vị trí cụ thể', 'Cơ quan Quản lý', 'Ngày Lắp máy', 'Tình Trạng'],
  'Kỹ thuật': ['Thông số nhà sản xuất', 'RAM', 'Drive', 'Màn Hình', 'Serial', 'Model'],
  'Nguồn gốc': ['Đơn Giá', 'Nguồn cấp Máy móc trang thiết bị', 'Nguồn kinh phí'],
};
const known = new Map(
  Object.entries(groups).flatMap(([group, labels]) =>
    labels.map((label) => [normalizeKey(label), group + separator + label] as const),
  ),
);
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

function columnPath(levels: string[], index: number) {
  const parts = levels.filter((v, i) => v && levels.indexOf(v) === i);
  if (!parts.length) return 'Mở rộng' + separator + 'Cột ' + (index + 1);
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
      : columnPath(
          levels.map((r) => (r[i] ?? '').replace(/\s+/g, ' ').trim()),
          i,
        ),
  );
  const paths = columns.filter(Boolean);
  if (new Set(paths).size !== paths.length)
    throw new BadRequestException('DSMay có tiêu đề trùng trong cùng nhóm. Hãy đặt tên riêng cho từng tiêu chí.');
  if (paths.some((p) => p.length > 240)) throw new BadRequestException('Tiêu đề tiêu chí dài quá 240 ký tự.');
  const rows: RegisterLine[] = [];
  const occurrences = new Map<string, number>();
  for (let i = start; i < grid.length; i++) {
    const cells = Object.fromEntries(columns.flatMap((path, j) => (path && grid[i][j] ? [[path, grid[i][j]]] : [])));
    if (!Object.keys(cells).length) continue;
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
  return { columns: paths, rows, headerLine: header + 1, codeIndex, width };
}
