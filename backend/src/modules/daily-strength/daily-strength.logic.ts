/** Logic thuần của phân hệ Tổng hợp quân số hằng ngày — tách riêng để kiểm thử. */
import { createHash } from 'node:crypto';

export const ABSENCE_CATEGORIES = [
  { code: 'NGHI_BU_SANG', label: 'Nghỉ bù sáng', weight: 0.5, detailRequired: false },
  { code: 'NGHI_BU_CHIEU', label: 'Nghỉ bù chiều', weight: 0.5, detailRequired: false },
  { code: 'NGHI_BU_CA_NGAY', label: 'Nghỉ bù cả ngày', weight: 1, detailRequired: false },
  { code: 'PHEP', label: 'Phép', weight: 1, detailRequired: false },
  { code: 'NAM_VIEN', label: 'Nằm viện', weight: 1, detailRequired: false },
  { code: 'TAI_NHA', label: 'Tại nhà', weight: 1, detailRequired: false },
  { code: 'CONG_TAC', label: 'Công tác', weight: 1, detailRequired: true },
  { code: 'DI_HOC', label: 'Đi học', weight: 1, detailRequired: true },
  { code: 'THAI_SAN', label: 'Thai sản', weight: 1, detailRequired: false },
  { code: 'CHE_DO', label: 'Chế độ', weight: 1, detailRequired: false },
  { code: 'KHAC', label: 'Khác', weight: 1, detailRequired: true },
] as const;

export type AbsenceCategory = (typeof ABSENCE_CATEGORIES)[number]['code'];
export const ABSENCE_CODES = new Set<string>(ABSENCE_CATEGORIES.map((c) => c.code));
export const DETAIL_REQUIRED = new Set<string>(
  ABSENCE_CATEGORIES.filter((c) => c.detailRequired).map((c) => c.code),
);
const WEIGHT = new Map<string, number>(ABSENCE_CATEGORIES.map((c) => [c.code, c.weight]));

/** Ngày đã qua (so với hôm nay giờ Việt Nam) thì tự khóa — kể cả ngày nghỉ/lễ. */
export function isLockedDate(reportDate: string, todayISO: string): boolean {
  return reportDate < todayISO;
}

export function totalStrength(types: { quantity: number }[]): number {
  return types.reduce((sum, t) => sum + t.quantity, 0);
}

/** Quân số có mặt tự tính: Tổng − vắng cả ngày − ½ nghỉ bù nửa buổi. */
export function presentStrength(total: number, absences: { category: string }[]): number {
  const absent = absences.reduce((sum, a) => sum + (WEIGHT.get(a.category) ?? 1), 0);
  return total - absent;
}

export interface EntryContent {
  reportDate: string;
  departmentId: number;
  types: { typeCode: string; quantity: number }[];
  absences: { category: string; userId: number; detailReason: string }[];
}

/** Mã băm SHA-256 nội dung đã ký (mẫu phiếu trình ký) — sửa sau ký sẽ lệch băm. */
export function signHash(content: EntryContent): string {
  const canonical = JSON.stringify({
    d: content.reportDate,
    dept: content.departmentId,
    types: [...content.types]
      .map((t) => [t.typeCode, t.quantity])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    absences: [...content.absences]
      .map((a) => [a.category, a.userId, a.detailReason.trim()])
      .sort((a, b) => Number(a[1]) - Number(b[1])),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function validateEntryInput(
  types: { employeeTypeId: number; quantity: number }[],
  absences: { category: string; userId: number; detailReason?: string }[],
): string[] {
  const errors: string[] = [];
  const seenTypes = new Set<number>();
  for (const t of types) {
    if (!Number.isInteger(t.quantity) || t.quantity < 0) errors.push('Số quân theo loại phải là số nguyên ≥ 0');
    if (seenTypes.has(t.employeeTypeId)) errors.push('Loại nhân viên bị trùng trong một bản ghi');
    seenTypes.add(t.employeeTypeId);
  }
  const seenUsers = new Set<number>();
  for (const a of absences) {
    if (!ABSENCE_CODES.has(a.category)) errors.push(`Lý do vắng không hợp lệ: ${a.category}`);
    if (seenUsers.has(a.userId)) errors.push('Một người chỉ được một lý do vắng trong ngày');
    seenUsers.add(a.userId);
    if (DETAIL_REQUIRED.has(a.category) && !(a.detailReason ?? '').trim()) {
      errors.push('Công tác/Đi học/Khác bắt buộc ghi lý do chi tiết (nơi công tác/trường học)');
    }
  }
  const total = totalStrength(types);
  if (presentStrength(total, absences) < 0) {
    errors.push('Tổng vắng quy đổi vượt quá tổng quân số');
  }
  return [...new Set(errors)];
}
