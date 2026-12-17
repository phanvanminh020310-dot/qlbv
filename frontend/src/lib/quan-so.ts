/** Kiểu dữ liệu phân hệ Tổng hợp quân số hằng ngày. */
export interface AbsenceCategory {
  code: string;
  label: string;
  weight: number;
  detailRequired: boolean;
}

export interface DeptStrength {
  departmentId: number;
  code: string;
  name: string;
  label: string;
  status: 'CHUA_NHAP' | 'DA_NHAP' | 'DA_KY';
  total: number;
  present: number;
  types: { employeeTypeId: number | null; typeCode: string; typeName: string; quantity: number; sortOrder: number }[];
  absences: { category: string; userId: number; personName: string; personTitle: string; detailReason: string }[];
  signedName: string;
  signedTitle: string;
  signedAt: string | null;
  signNote: string;
  changedAfterSign: boolean;
  updatedAt: string | null;
  unlocked: boolean;
}

export interface DayStrength {
  date: string;
  today: string;
  locked: boolean;
  confirmedName: string;
  confirmedAt: string | null;
  categories: AbsenceCategory[];
  employeeTypes: { id: number; code: string; name: string; sortOrder: number }[];
  departments: DeptStrength[];
  totals: {
    total: number;
    present: number;
    signed: number;
    entered: number;
    departmentCount: number;
    byType: { employeeTypeId: number; typeCode: string; typeName: string; quantity: number }[];
    byCategory: { code: string; label: string; count: number }[];
  };
}

export const STATUS_LABEL: Record<DeptStrength['status'], string> = {
  CHUA_NHAP: 'Chưa nhập',
  DA_NHAP: 'Đã nhập',
  DA_KY: 'Đã ký',
};
