/**
 * Logic thuần của phân hệ BHYT: máy trạng thái ca, nhận diện cột Excel, phạm vi bác sĩ.
 * Tách riêng để kiểm thử không cần CSDL.
 */

export const BHYT_STATUSES = ['DANG_XU_LY', 'DA_XAC_NHAN_LOI', 'CHO_DOI_CHIEU', 'DA_KET_THUC'] as const;
export type BhytStatus = (typeof BHYT_STATUSES)[number];

export const BHYT_STATUS_LABELS: Record<BhytStatus, string> = {
  DANG_XU_LY: 'Đang xử lý',
  DA_XAC_NHAN_LOI: 'Đã xác nhận lỗi',
  CHO_DOI_CHIEU: 'Chờ đối chiếu',
  DA_KET_THUC: 'Đã kết thúc ca',
};

export type BhytAction = 'confirm-error' | 'fix-done' | 'reconcile' | 'revert';

/** Bước tiến duy nhất hợp lệ từ mỗi trạng thái (null = đã kết thúc). */
export const NEXT_STATUS: Record<BhytStatus, BhytStatus | null> = {
  DANG_XU_LY: 'DA_XAC_NHAN_LOI',
  DA_XAC_NHAN_LOI: 'CHO_DOI_CHIEU',
  CHO_DOI_CHIEU: 'DA_KET_THUC',
  DA_KET_THUC: null,
};

/** Hoàn lùi một bước (null = đang ở bước đầu, không lùi được). */
export const PREV_STATUS: Record<BhytStatus, BhytStatus | null> = {
  DANG_XU_LY: null,
  DA_XAC_NHAN_LOI: 'DANG_XU_LY',
  CHO_DOI_CHIEU: 'DA_XAC_NHAN_LOI',
  DA_KET_THUC: 'CHO_DOI_CHIEU',
};

export const ACTION_FROM: Record<Exclude<BhytAction, 'revert'>, BhytStatus> = {
  'confirm-error': 'DANG_XU_LY',
  'fix-done': 'DA_XAC_NHAN_LOI',
  reconcile: 'CHO_DOI_CHIEU',
};

export const ACTION_LABELS: Record<BhytAction, string> = {
  'confirm-error': 'Xác nhận lỗi',
  'fix-done': 'Sửa hoàn tất',
  reconcile: 'Xác nhận đối chiếu',
  revert: 'Hoàn lùi',
};

/** Trạng thái đích của một hành động, hoặc null nếu hành động không hợp lệ ở trạng thái hiện tại. */
export function transitionTarget(status: string, action: BhytAction): BhytStatus | null {
  if (!BHYT_STATUSES.includes(status as BhytStatus)) return null;
  const cur = status as BhytStatus;
  if (action === 'revert') return PREV_STATUS[cur];
  return ACTION_FROM[action] === cur ? NEXT_STATUS[cur] : null;
}

export interface BhytActor {
  id: number;
  permissions: string[];
  isSuperAdmin?: boolean;
}

export const hasPerm = (actor: BhytActor, code: string) =>
  !!actor.isSuperAdmin || actor.permissions.includes(code);

/**
 * BHYT-BS: có quyền doctor nhưng không có quyền quản trị/gán/đối chiếu
 * → backend ép phạm vi chỉ ca được gán cho chính mình.
 * Người chỉ có bhyt.view (lãnh đạo xem) thấy toàn bộ nhưng không thao tác.
 */
export function isDoctorScoped(actor: BhytActor): boolean {
  return (
    hasPerm(actor, 'bhyt.doctor') &&
    !hasPerm(actor, 'bhyt.manage') &&
    !hasPerm(actor, 'bhyt.assign') &&
    !hasPerm(actor, 'bhyt.reconcile')
  );
}

/** Quyền thực hiện một hành động trên một ca cụ thể. */
export function canDoAction(
  actor: BhytActor,
  action: BhytAction,
  caseRow: { status: string; assigneeId: number | null },
): boolean {
  if (transitionTarget(caseRow.status, action) === null) return false;
  const manage = hasPerm(actor, 'bhyt.manage');
  switch (action) {
    case 'revert':
      return manage; // hoàn lùi mọi bước: chỉ quyền BHYT quản trị
    case 'reconcile':
      return manage || hasPerm(actor, 'bhyt.reconcile');
    case 'confirm-error':
    case 'fix-done':
      return manage || (hasPerm(actor, 'bhyt.doctor') && caseRow.assigneeId === actor.id);
  }
}

/* ------------------------------------------------------------ Ánh xạ cột Excel */

export const BHYT_FIELDS = [
  'maLk', 'maThuoc', 'tenHoatChat', 'tenThuoc', 'maBenhHis', 'maBenhYeuCau', 'maLoi', 'moTa',
] as const;
export type BhytField = (typeof BHYT_FIELDS)[number];

export const BHYT_FIELD_LABELS: Record<BhytField, string> = {
  maLk: 'Mã KCB (MA_LK)',
  maThuoc: 'Mã thuốc',
  tenHoatChat: 'Tên hoạt chất',
  tenThuoc: 'Tên thuốc',
  maBenhHis: 'Mã bệnh HIS',
  maBenhYeuCau: 'Mã bệnh yêu cầu',
  maLoi: 'Mã lỗi',
  moTa: 'Mô tả (MO_TA)',
};

/** Ánh xạ trường → tên cột trong file (chuỗi rỗng = không dùng). */
export type ColumnMapping = Record<BhytField, string>;

export const DEFAULT_MAPPING: ColumnMapping = {
  maLk: 'MA_LK',
  maThuoc: 'MA_THUOC',
  tenHoatChat: 'TEN_HOAT_CHAT',
  tenThuoc: 'TEN_THUOC',
  maBenhHis: 'MÃ BỆNH HIS',
  maBenhYeuCau: 'MÃ BỆNH YÊU CẦU',
  maLoi: 'MÃ LỖI',
  moTa: 'MO_TA',
};

export const DEFAULT_SHEET = 'WARN_DM07';

/** Bỏ dấu + thường hoá + gộp khoảng trắng/gạch dưới để so khớp tiêu đề cột. */
export const foldHeader = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();

const HEADER_ALIASES: Record<BhytField, string[]> = {
  maLk: ['ma lk', 'ma kcb', 'ma lien ket', 'ma ho so'],
  maThuoc: ['ma thuoc'],
  tenHoatChat: ['ten hoat chat', 'hoat chat'],
  tenThuoc: ['ten thuoc'],
  maBenhHis: ['ma benh his', 'benh his', 'ma icd his', 'icd his'],
  maBenhYeuCau: ['ma benh yeu cau', 'benh yeu cau', 'ma icd yeu cau', 'ma benh dung'],
  maLoi: ['ma loi', 'ma ly do', 'loi'],
  moTa: ['mo ta', 'mo ta loi', 'noi dung loi', 'noi dung'],
};

/**
 * Tự nhận diện ánh xạ từ hàng tiêu đề của sheet.
 * Ưu tiên cấu hình đã lưu (nếu cột còn tồn tại trong file), sau đó khớp bí danh.
 */
export function detectMapping(headers: string[], saved?: Partial<ColumnMapping> | null): ColumnMapping {
  const folded = headers.map((h) => foldHeader(h ?? ''));
  const used = new Set<number>();
  const out = {} as ColumnMapping;
  for (const field of BHYT_FIELDS) {
    let idx = -1;
    const savedName = saved?.[field];
    if (savedName) idx = folded.findIndex((h, i) => h === foldHeader(savedName) && !used.has(i));
    if (idx < 0) {
      for (const alias of HEADER_ALIASES[field]) {
        idx = folded.findIndex((h, i) => h === alias && !used.has(i));
        if (idx >= 0) break;
      }
    }
    if (idx >= 0) used.add(idx);
    out[field] = idx >= 0 ? headers[idx] : '';
  }
  return out;
}

/** Chuẩn hoá ánh xạ người dùng gửi lên: chỉ giữ trường hợp lệ, giá trị là tên cột. */
export function sanitizeMapping(raw: unknown): ColumnMapping {
  const src = (raw ?? {}) as Record<string, unknown>;
  const out = {} as ColumnMapping;
  for (const field of BHYT_FIELDS) out[field] = String(src[field] ?? '').trim();
  return out;
}

/**
 * Khoá chống trùng trong một phiên: chỉ dòng giống hệt mọi trường đã ánh xạ mới là trùng
 * (file HIS có nhiều dòng cùng MA_LK + thuốc nhưng khác mã bệnh/tên thuốc — vẫn là ca riêng;
 * nhập lại cùng file vào cùng phiên không nhân đôi).
 */
export const caseDedupeKey = (r: Record<BhytField, string>) =>
  BHYT_FIELDS.map((f) => (r[f] ?? '').trim().toUpperCase()).join('|');

/** Một sheet được chọn nhập kèm ánh xạ cột riêng của sheet đó. */
export interface SheetImportConfig {
  sheetName: string;
  columnMapping: ColumnMapping;
}

/**
 * Chuẩn hoá danh sách sheet + ánh xạ (cấu hình mới nhiều sheet).
 * Tương thích cấu hình cũ một sheet: raw rỗng/không hợp lệ thì dùng sheet + ánh xạ dự phòng.
 * Bỏ sheet trùng tên, giữ thứ tự người dùng chọn.
 */
export function sanitizeSheetConfigs(
  raw: unknown,
  fallbackSheet?: string,
  fallbackMapping?: Partial<ColumnMapping> | null,
): SheetImportConfig[] {
  const out: SheetImportConfig[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const sheetName = String((item as any)?.sheetName ?? (item as any)?.name ?? '').trim();
      if (!sheetName || seen.has(sheetName)) continue;
      seen.add(sheetName);
      out.push({ sheetName, columnMapping: sanitizeMapping((item as any)?.columnMapping) });
    }
  }
  if (!out.length && fallbackSheet?.trim()) {
    out.push({ sheetName: fallbackSheet.trim(), columnMapping: sanitizeMapping(fallbackMapping) });
  }
  return out;
}
