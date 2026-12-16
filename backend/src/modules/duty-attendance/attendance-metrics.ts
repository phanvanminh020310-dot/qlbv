import type { DutyAttendanceCalculationRole, DutyAttendanceRestSource } from '../../db/schema';

export type AttendanceDayClass = 'WEEKDAY' | 'WEEKEND' | 'HOLIDAY';

/** Cấu hình tối thiểu của ký hiệu dùng cho tổng hợp nghiệp vụ và ghép nghỉ bù trực. */
export type AttendancePairingCode = {
  code: string;
  countValue: string | number;
  calculationRole: DutyAttendanceCalculationRole;
  deductsWorkday: boolean;
  restSource?: DutyAttendanceRestSource;
};
/**
 * Một ký hiệu trong dòng thời gian của một nhân viên. `current = false` là dữ liệu
 * ngoài bảng đang xem (khoa khác/tháng khác): dùng cho ca Trực ngày liền trước và số tích lũy.
 */
export type AttendancePairingEntry = { date: string; code: string; current?: boolean };
type MetricCode = AttendancePairingCode;
type MetricEntry = AttendancePairingEntry;

export const ATTENDANCE_SYSTEM_METRICS = [
  { key: 'SYS_NGAY_CONG', label: 'Ngày công', description: 'Thứ Hai–Sáu (và ngày làm bù) trong những ngày nhân viên thuộc khoa/phòng này, trừ ngày lễ và các ký hiệu được đánh dấu “trừ Ngày công”. Chuyển khoa giữa tháng thì mỗi khoa chỉ tính phần ngày của mình.' },
  { key: 'SYS_TRUC_NGAY_THUONG', label: 'Trực ngày thường', description: 'Ký hiệu vai trò Trực vào ngày làm việc.' },
  { key: 'SYS_TRUC_NGAY_NGHI', label: 'Trực ngày nghỉ', description: 'Ký hiệu vai trò Trực vào Thứ Bảy/Chủ nhật không phải ngày lễ.' },
  { key: 'SYS_TRUC_NGAY_LE', label: 'Trực ngày lễ', description: 'Ký hiệu vai trò Trực vào ngày lễ; ngày lễ luôn ưu tiên hơn cuối tuần.' },
  { key: 'SYS_LAM_THEM_NGAY_THUONG', label: 'Làm thêm ngày thường', description: '(Ca Trực đơn độc ngày thường trong tháng − nghỉ bù trực ngày thường trong tháng, kể cả nghỉ bù cho ca Trực tháng trước) ÷ 2.' },
  { key: 'SYS_LAM_THEM_NGAY_NGHI', label: 'Làm thêm ngày nghỉ', description: '(Ca Trực đơn độc ngày nghỉ trong tháng − nghỉ bù trực ngày nghỉ trong tháng, kể cả nghỉ bù cho ca Trực tháng trước) ÷ 2.' },
  { key: 'SYS_LAM_THEM_NGAY_LE', label: 'Làm thêm ngày lễ', description: '(Ca Trực đơn độc ngày lễ trong tháng − nghỉ bù trực ngày lễ trong tháng, kể cả nghỉ bù cho ca Trực tháng trước) ÷ 2.' },
  { key: 'SYS_NGHI_BU_TRUC_NGAY_THUONG', label: 'Nghỉ bù trực ngày thường', description: 'Nghỉ bù (NB = 1, NB2 = 0,5…) trong tháng được trừ vào một ca Trực ngày thường — mỗi lần nghỉ bù trừ ca Trực gần nhất còn chưa bù, kể cả ca Trực cuối cùng của tháng trước (trong hạn).' },
  { key: 'SYS_NGHI_BU_TRUC_NGAY_NGHI', label: 'Nghỉ bù trực ngày nghỉ', description: 'Nghỉ bù trong tháng được trừ vào một ca Trực Thứ Bảy/Chủ nhật.' },
  { key: 'SYS_NGHI_BU_TRUC_NGAY_LE', label: 'Nghỉ bù trực ngày lễ', description: 'Nghỉ bù trong tháng được trừ vào một ca Trực ngày lễ.' },
  { key: 'SYS_TANG_CUONG_NGAY_THUONG', label: 'Tăng cường ngày thường', description: 'Ký hiệu vai trò Tăng cường vào ngày làm việc.' },
  { key: 'SYS_TANG_CUONG_NGAY_NGHI', label: 'Tăng cường ngày nghỉ', description: 'Ký hiệu vai trò Tăng cường vào ngày nghỉ.' },
  { key: 'SYS_TANG_CUONG_NGAY_LE', label: 'Tăng cường ngày lễ', description: 'Ký hiệu vai trò Tăng cường vào ngày lễ.' },
  { key: 'SYS_NGHI_BU_CHUA_GAN', label: 'Nghỉ bù không đúng quy tắc', description: 'Nghỉ bù trong tháng vượt số ca Trực còn chưa bù (trong hạn), hoặc nhập vào ngày nghỉ/lễ — chỉ còn ở dữ liệu cũ; cần rà soát.' },
  { key: 'SYS_TRUC_CHUA_NGHI_BU', label: 'Trực chưa nghỉ bù', description: 'Ca Trực trong tháng (ở khoa/phòng này) chưa được trừ bởi nghỉ bù nào, tính đến hiện tại — để đối chiếu/thanh toán ca Trực không nghỉ bù.' },
  { key: 'SYS_TRUC_TICH_LUY', label: 'Tổng Trực tích lũy', description: 'Tổng ca Trực (theo giá trị đếm) của nhân viên từ trước đến nay, mọi khoa/phòng — chỉ để tham khảo.' },
  { key: 'SYS_NGHI_BU_TICH_LUY', label: 'Tổng nghỉ bù tích lũy', description: 'Tổng nghỉ bù (NB = 1, NB2 = 0,5…) của nhân viên từ trước đến nay, mọi khoa/phòng — chỉ để tham khảo.' },
] as const;

/**
 * Mã biến cũ không còn hiển thị nhưng vẫn được tính để công thức/ràng buộc đã lưu không lỗi:
 * - SYS_NGHI_TRUC_NGAY_* là tên cũ của SYS_NGHI_BU_TRUC_NGAY_* (migration 0048 đã đổi trong cấu hình);
 * - SYS_NGHI_TANG_CUONG_NGAY_* luôn bằng 0 (Tăng cường không phát sinh nghỉ bù);
 * - SYS_CON_DUOC_BU = Trực tích lũy − nghỉ bù tích lũy (quy tắc số dư cũ, không còn dùng để chặn);
 * - SYS_LAM_THEO_NGAY_LE là tên cũ của SYS_LAM_THEM_NGAY_LE (migration 0064 đã đổi trong cấu hình).
 */
export const ATTENDANCE_LEGACY_METRIC_KEYS = [
  'SYS_NGHI_TRUC_NGAY_THUONG', 'SYS_NGHI_TRUC_NGAY_NGHI', 'SYS_NGHI_TRUC_NGAY_LE',
  'SYS_NGHI_TANG_CUONG_NGAY_THUONG', 'SYS_NGHI_TANG_CUONG_NGAY_NGHI', 'SYS_NGHI_TANG_CUONG_NGAY_LE',
  'SYS_CON_DUOC_BU',
  'SYS_LAM_THEO_NGAY_LE',
] as const;

/** Mọi mã biến hệ thống được nhận trong công thức (đang hiển thị + mã cũ tương thích). */
export const ATTENDANCE_SYSTEM_METRIC_KEYS = new Set<string>([...ATTENDANCE_SYSTEM_METRICS.map((metric) => metric.key), ...ATTENDANCE_LEGACY_METRIC_KEYS]);

const rounded = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
const count = (value: string | number) => {
  const number = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? rounded(number) : 0;
};
const toDate = (value: string) => new Date(`${value}T00:00:00Z`);

/** Ngày liền trước (YYYY-MM-DD, theo lịch, qua được ranh giới tháng/năm). */
export function previousDate(date: string) {
  const value = toDate(date);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

/** Ngày liền sau (YYYY-MM-DD). */
export function nextDate(date: string) {
  const value = toDate(date);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

/**
 * Ngày lễ ưu tiên hơn cuối tuần. Ngày làm bù/hoán đổi chỉ chuyển ngày cuối tuần thành
 * ngày làm việc và không được phép lấn át một ngày lễ đang tồn tại.
 */
export function attendanceDayClass(date: string, holidayDates: Set<string>, workdayDates: Set<string> = new Set()): AttendanceDayClass {
  if (holidayDates.has(date)) return 'HOLIDAY';
  if (workdayDates.has(date)) return 'WEEKDAY';
  const weekday = toDate(date).getUTCDay();
  return weekday === 0 || weekday === 6 ? 'WEEKEND' : 'WEEKDAY';
}

const metricKey = (prefix: 'SYS_TRUC' | 'SYS_NGHI_BU_TRUC' | 'SYS_TANG_CUONG', dayClass: AttendanceDayClass) =>
  `${prefix}_${dayClass === 'WEEKDAY' ? 'NGAY_THUONG' : dayClass === 'WEEKEND' ? 'NGAY_NGHI' : 'NGAY_LE'}`;

export type AttendanceRestBalance = { duty: number; rest: number; remaining: number };

/** Tổng ca Trực và tổng nghỉ bù tích lũy (theo giá trị đếm) — chỉ để tham khảo/hiển thị. */
export function attendanceRestBalance(input: { codes: AttendancePairingCode[]; entries: AttendancePairingEntry[] }): AttendanceRestBalance {
  const codes = new Map(input.codes.map((code) => [code.code.toUpperCase(), code]));
  let duty = 0; let rest = 0;
  for (const entry of input.entries) {
    const code = codes.get(entry.code.toUpperCase());
    if (code?.calculationRole === 'DUTY') duty += count(code.countValue);
    else if (code?.calculationRole === 'REST') rest += count(code.countValue);
  }
  return { duty: rounded(duty), rest: rounded(rest), remaining: rounded(duty - rest) };
}

/** Giới hạn số ngày lùi/tiến qua chuỗi ngày nghỉ liên tiếp (an toàn với lịch nghỉ dài như Tết). */
const REST_WINDOW_LIMIT = 31;

/**
 * Các ngày có ca Trực được bù vào `restDate` (gần → xa): ngày liền trước; nếu ngày đó là ngày nghỉ/lễ thì
 * lùi tiếp cho tới ngày làm việc gần nhất (gồm cả ngày đó). Không truyền `isWorkingDay` → chỉ ngày liền trước.
 */
export function restDutyWindow(restDate: string, isWorkingDay?: (date: string) => boolean): string[] {
  const window: string[] = [];
  let date = restDate;
  for (let step = 0; step < REST_WINDOW_LIMIT; step += 1) {
    date = previousDate(date);
    window.push(date);
    if (!isWorkingDay || isWorkingDay(date)) break;
  }
  return window;
}

/** Ngày được nhập nghỉ bù cho ca Trực ngày `dutyDate`: ngày làm việc đầu tiên sau đó. */
export function nextRestDate(dutyDate: string, isWorkingDay?: (date: string) => boolean): string {
  let date = nextDate(dutyDate);
  for (let step = 1; isWorkingDay && step < REST_WINDOW_LIMIT && !isWorkingDay(date); step += 1) date = nextDate(date);
  return date;
}

/**
 * Hạn dùng ca Trực để nghỉ bù (cấu hình `dutyAttendance.restExpiry`):
 * - MONTH_BRIDGE (mặc định): trong tháng của ca Trực; riêng ca Trực "cuối cùng của tháng" — ca Trực mới nhất của
 *   tháng đó (không nhất thiết rơi vào ngày cuối tháng; VD Trực Thứ Ba 28/07 là ca cuối cùng của tháng 7 nếu sau đó
 *   không còn ca Trực nào trong tháng) — còn được bù bởi LẦN NHẬP GHÉP ĐẦU TIÊN của tháng sau (một ca Trực hoặc một
 *   lần nghỉ bù, vào bất kỳ ngày làm việc nào), không bắt buộc đúng ngày đầu tháng. Nếu lần đó là nghỉ bù thì nó ưu
 *   tiên trừ ca cuối cùng của tháng trước. Nếu lần đó là ca TRỰC thì ca cuối tháng trước HẾT HẠN ngay (không cộng dồn
 *   với ca Trực tháng mới): các lần nghỉ bù sau đó chỉ trừ ca Trực của tháng mới.
 *   (Trước đây chỉ ca có ngày làm việc kế tiếp sang tháng sau mới được cầu — nay mở rộng cho ca Trực cuối cùng của
 *   tháng dù còn ngày làm việc sau nó trong tháng.)
 * - NEXT_MONTH: đến hết tháng liền sau tháng của ca Trực.
 * - NONE: không giới hạn (cộng dồn mãi — chỉ dùng khi đơn vị có quy định riêng).
 */
export const ATTENDANCE_REST_EXPIRY_POLICIES = ['MONTH_BRIDGE', 'NEXT_MONTH', 'NONE'] as const;
export type AttendanceRestExpiry = (typeof ATTENDANCE_REST_EXPIRY_POLICIES)[number];
export const restExpiryOf = (value: unknown): AttendanceRestExpiry => {
  const candidate = String(value ?? '').trim().toUpperCase();
  return (ATTENDANCE_REST_EXPIRY_POLICIES as readonly string[]).includes(candidate) ? candidate as AttendanceRestExpiry : 'MONTH_BRIDGE';
};
/** Diễn giải hạn nghỉ bù để đưa vào thông báo. */
export const restExpiryLabel = (policy: AttendanceRestExpiry) =>
  policy === 'NONE' ? 'ca Trực được bù không giới hạn thời gian'
  : policy === 'NEXT_MONTH' ? 'ca Trực được bù đến hết tháng sau'
  : 'ca Trực chỉ được bù trong tháng; ca Trực cuối cùng của tháng được bù vào lần nhập đầu tiên của tháng sau (nếu lần đó là ca Trực thì ca tháng cũ hết hạn, không cộng dồn)';

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

/**
 * Ca Trực ngày `dutyDate` còn được dùng để nghỉ bù vào ngày `restDate` (> dutyDate) không.
 * `firstRestInMonth`: lần NHẬP GHÉP đầu tiên của người đó trong tháng của `restDate` — ca Trực hoặc nghỉ bù, tính trên
 * ngày làm việc (nơi gọi truyền mốc này) — với MONTH_BRIDGE, ca Trực cuối cùng của tháng trước chỉ còn hạn tới lần đó.
 * Bỏ trống = coi `restDate` là lần đầu.
 * `isLastDutyOfMonth`: ca Trực này có phải ca Trực cuối cùng của tháng của nó không (do nơi gọi tính từ toàn bộ
 * lịch Trực) — ca cuối cùng của tháng được cầu sang lần nghỉ bù đầu tiên của tháng sau dù không rơi vào ngày cuối tháng.
 */
export function restCreditValid(dutyDate: string, restDate: string, policy: AttendanceRestExpiry = 'MONTH_BRIDGE', isWorkingDay?: (date: string) => boolean, firstRestInMonth?: string, isLastDutyOfMonth?: boolean): boolean {
  if (restDate <= dutyDate) return false;
  if (policy === 'NONE') return true;
  const gap = monthIndex(restDate) - monthIndex(dutyDate);
  if (policy === 'NEXT_MONTH') return gap <= 1;
  if (gap === 0) return true;
  // Ca Trực cuối cùng của tháng (không nhất thiết ngày cuối tháng) hoặc ca có ngày làm việc kế tiếp sang tháng sau.
  const monthEndDuty = isLastDutyOfMonth || monthIndex(nextRestDate(dutyDate, isWorkingDay)) > monthIndex(dutyDate);
  return gap === 1 && monthEndDuty && (!firstRestInMonth || restDate <= firstRestInMonth);
}

export type AttendanceRestDay = {
  /** Ngày nghỉ bù */
  date: string;
  /** Tổng giá trị nghỉ bù trong ngày (NB = 1, NB2 = 0,5…) */
  rest: number;
  /** Phần nghỉ bù hợp lệ (đã trừ vào ca Trực) */
  paired: number;
  /** Phân bổ phần hợp lệ cho từng ca Trực — ca Trực GẦN NHẤT còn chưa bù được trừ trước; để phân loại ngày thường/nghỉ/lễ */
  allocations: Array<{ dutyDate: string; paired: number }>;
  /** Phần nghỉ bù không hợp lệ */
  excess: number;
  /** Ngày nghỉ bù là ngày nghỉ (Thứ Bảy/Chủ nhật không làm bù) hoặc ngày lễ → không được nghỉ bù */
  nonWorkingDay: boolean;
  /** Lý do có phần không hợp lệ */
  reason: null | 'NON_WORKING_DAY' | 'NO_CREDIT' | 'DAY_LIMIT';
  /** Tổng ca Trực còn trong hạn trước ngày này (đã và chưa bù) */
  creditTotal: number;
  /** Ca Trực còn chưa bù (trong hạn) ngay trước khi xét nghỉ bù của ngày này */
  available: number;
  /** Ngày có ca Trực trước ngày này (mọi khoa) — để báo lỗi */
  dutyDays: string[];
};

export type AttendanceRestAllocation = {
  /** Mọi ngày nghỉ bù (cả ngoài `restFilter`), theo thứ tự ngày */
  days: Array<AttendanceRestDay & { included: boolean }>;
  /** Phần ca Trực chưa được bù theo từng ngày Trực (sau khi ghép toàn bộ nghỉ bù) */
  remaining: Map<string, number>;
  /** Giá trị ca Trực theo ngày (mọi khoa) */
  dutyByDate: Map<string, number>;
  /** Mức nghỉ bù tối đa trong một ngày */
  dayLimit: number;
};

/**
 * Ghép nghỉ bù trực với ca Trực theo kiểu "trừ lần" (sổ ca Trực chưa bù):
 * - Nghỉ bù nhập TỰ DO vào bất kỳ NGÀY LÀM VIỆC nào sau ca Trực, không bắt buộc liền sau. Thứ Bảy/Chủ nhật (trừ ngày
 *   làm bù) và ngày lễ không nghỉ bù được.
 * - Xét nghỉ bù theo thứ tự ngày; mỗi lần nghỉ bù trừ vào ca Trực GẦN NHẤT trước đó còn chưa được bù và còn hạn
 *   (`restCreditValid`), rồi tới ca xa hơn. Phân loại ngày thường/nghỉ/lễ theo ca Trực được trừ. Ví dụ Trực T2, T4 →
 *   nghỉ bù T6 trừ ca T4 (nghỉ bù trực ngày thường); nghỉ bù T2 tuần sau trừ ca T2 tuần trước; nghỉ bù nữa → không hợp lệ.
 * - Mỗi ngày nghỉ bù (NB = 1 hay NB2 = 0,5) dùng hết MỘT ca Trực: nghỉ bù nửa ngày thì ca Trực đó cũng coi như đã bù
 *   xong, không còn nửa ca để bù tiếp. Giá trị tính vào Nghỉ bù trực ngày thường/nghỉ/lễ vẫn theo giá trị đếm.
 * - Một ngày nghỉ bù tối đa `dayLimit` (= 1 ngày, hoặc giá trị lớn nhất của một ký hiệu nghỉ bù) — không NB + NB2 cùng ngày.
 * - Cầu nối tháng (MONTH_BRIDGE): ca Trực cuối cùng của tháng trước chỉ còn hạn tới LẦN NHẬP GHÉP ĐẦU TIÊN của tháng
 *   sau. Nếu lần nhập đầu tiên của tháng sau là một ca TRỰC thì coi như ca Trực tháng cũ đã hết hạn — phần mềm chỉ tính
 *   ca Trực tháng mới (không cộng dồn 1 ca tháng cũ + 1 ca tháng mới), nên các lần nghỉ bù sau đó trừ ca Trực tháng mới.
 * - Ca Trực và nghỉ bù đi theo người qua mọi khoa; `restFilter` chỉ đánh dấu ngày nào thuộc bảng đang xem.
 */
export function allocateAttendanceRest(input: { codes: AttendancePairingCode[]; entries: AttendancePairingEntry[]; restFilter?: (entry: AttendancePairingEntry) => boolean; isWorkingDay?: (date: string) => boolean; expiry?: AttendanceRestExpiry }): AttendanceRestAllocation {
  const expiry = input.expiry ?? 'MONTH_BRIDGE';
  const codes = new Map(input.codes.map((code) => [code.code.toUpperCase(), code]));
  const dayLimit = Math.max(1, ...input.codes.filter((code) => code.calculationRole === 'REST').map((code) => count(code.countValue)));
  // Số CA Trực theo ngày (mỗi ký hiệu Trực là một ca) — nghỉ bù trừ theo ca, không theo giá trị đếm.
  const dutyByDate = new Map<string, number>();
  const restByDate = new Map<string, number>();
  const includedDates = new Set<string>();
  // Chỉ ký hiệu Trực đơn độc lập được dùng làm nguồn nghỉ bù; T ghép cùng bất kỳ mã nào khác không cấp tín dụng.
  const codesPerDate = new Map<string, Set<string>>();
  for (const entry of input.entries) {
    const set = codesPerDate.get(entry.date) ?? new Set<string>();
    set.add(entry.code.toUpperCase());
    codesPerDate.set(entry.date, set);
  }
  for (const entry of input.entries) {
    const code = codes.get(entry.code.toUpperCase());
    if (code?.calculationRole === 'DUTY') { if (count(code.countValue) > 0 && codesPerDate.get(entry.date)?.size === 1) dutyByDate.set(entry.date, (dutyByDate.get(entry.date) ?? 0) + 1); }
    else if (code?.calculationRole === 'REST') {
      restByDate.set(entry.date, rounded((restByDate.get(entry.date) ?? 0) + count(code.countValue)));
      if (!input.restFilter || input.restFilter(entry)) includedDates.add(entry.date);
    }
  }
  const remaining = new Map(dutyByDate);
  const dutyDates = [...remaining.keys()].sort();
  // Ca Trực cuối cùng của từng tháng (dutyDates đã sắp tăng dần) — được cầu sang lần nghỉ bù đầu tiên của tháng sau.
  const lastDutyByMonth = new Map<string, string>();
  for (const dutyDate of dutyDates) lastDutyByMonth.set(dutyDate.slice(0, 7), dutyDate);
  const restDays = [...restByDate.entries()].filter(([, value]) => value > 0).sort(([left], [right]) => left.localeCompare(right));
  // Lần NHẬP GHÉP (ca Trực hoặc nghỉ bù, ngày làm việc) ĐẦU TIÊN của từng tháng — hạn của ca Trực cuối cùng của tháng
  // trước (MONTH_BRIDGE). Nếu lần nhập đầu tiên của tháng mới là ca Trực thì ca Trực cuối tháng cũ hết hạn ngay: phần
  // nghỉ bù sau đó chỉ trừ ca Trực của tháng mới, không cộng dồn sang ca tháng cũ.
  const firstPairingByMonth = new Map<string, string>();
  // Ca Trực tính mọi ngày (kể cả Trực Thứ Bảy/Chủ nhật); nghỉ bù chỉ tính ngày làm việc (nghỉ bù ngày nghỉ là dữ liệu sai).
  const pairingDates = [...new Set([...dutyDates, ...restDays.filter(([date]) => !input.isWorkingDay || input.isWorkingDay(date)).map(([date]) => date)])].sort();
  for (const date of pairingDates) { const month = date.slice(0, 7); if (!firstPairingByMonth.has(month)) firstPairingByMonth.set(month, date); }
  const days: AttendanceRestAllocation['days'] = [];
  for (const [date, rest] of restDays) {
    const nonWorkingDay = input.isWorkingDay ? !input.isWorkingDay(date) : false;
    const before = dutyDates.filter((dutyDate) => dutyDate < date);
    const valid = before.filter((dutyDate) => restCreditValid(dutyDate, date, expiry, input.isWorkingDay, firstPairingByMonth.get(date.slice(0, 7)), lastDutyByMonth.get(dutyDate.slice(0, 7)) === dutyDate));
    const creditTotal = valid.reduce((sum, dutyDate) => sum + (dutyByDate.get(dutyDate) ?? 0), 0);
    const available = valid.reduce((sum, dutyDate) => sum + (remaining.get(dutyDate) ?? 0), 0);
    const allocations: AttendanceRestDay['allocations'] = [];
    if (!nonWorkingDay) {
      // Một ngày nghỉ bù (NB hay NB2) dùng hết MỘT ca Trực — ca gần nhất còn chưa bù. Riêng lần nghỉ bù đầu tiên của
      // tháng (MONTH_BRIDGE) ưu tiên ca Trực cuối tháng trước (sắp hết hạn) để không mất ca đó.
      const month = date.slice(0, 7);
      const carried = expiry === 'MONTH_BRIDGE' && firstPairingByMonth.get(month) === date ? valid.filter((item) => item.slice(0, 7) < month) : [];
      const order = [...carried.reverse(), ...[...valid].reverse().filter((item) => !carried.includes(item))];
      const dutyDate = order.find((item) => (remaining.get(item) ?? 0) > 0);
      if (dutyDate) {
        allocations.push({ dutyDate, paired: rounded(Math.min(rest, dayLimit)) });
        remaining.set(dutyDate, (remaining.get(dutyDate) ?? 0) - 1);
      }
    }
    const paired = rounded(allocations.reduce((sum, item) => sum + item.paired, 0));
    const excess = rounded(rest - paired);
    const reason = excess <= 0 ? null : nonWorkingDay ? 'NON_WORKING_DAY' : paired > 0 ? 'DAY_LIMIT' : 'NO_CREDIT';
    days.push({ date, rest, paired, allocations, excess, nonWorkingDay, reason, creditTotal, available, dutyDays: before, included: includedDates.has(date) });
  }
  return { days, remaining, dutyByDate, dayLimit };
}

/** Các ngày nghỉ bù thuộc bảng đang xem (`restFilter`), đã ghép theo `allocateAttendanceRest`. */
export function pairAttendanceRest(input: Parameters<typeof allocateAttendanceRest>[0]): AttendanceRestDay[] {
  return allocateAttendanceRest(input).days.filter((day) => day.included).map(({ included: _included, ...day }) => day);
}

/**
 * Mức nghỉ bù còn nhập thêm được vào từng ngày (để giao diện mở/khóa ký hiệu NB): thử thêm một ngày nghỉ bù và xem
 * phần hợp lệ tăng bao nhiêu — không "lấy" ca Trực của một ngày nghỉ bù khác. Kèm ca Trực sẽ bị trừ (gần nhất).
 */
export function attendanceRestCredits(input: { codes: AttendancePairingCode[]; entries: AttendancePairingEntry[]; isWorkingDay?: (date: string) => boolean; expiry?: AttendanceRestExpiry; dates: string[] }): Record<string, { amount: number; dutyDate: string; available: number }> {
  const PROBE = '\u0000NB_THU';
  const restCodes = new Set(input.codes.filter((code) => code.calculationRole === 'REST').map((code) => code.code.toUpperCase()));
  const dutyCodes = new Set(input.codes.filter((code) => code.calculationRole === 'DUTY').map((code) => code.code.toUpperCase()));
  const dutyDates = [...new Set(input.entries.filter((entry) => dutyCodes.has(entry.code.toUpperCase())).map((entry) => entry.date))];
  if (!dutyDates.length) return {};
  const codes = [...input.codes, { code: PROBE, countValue: 1, calculationRole: 'REST' as const, deductsWorkday: false }];
  // Số ca Trực đã được dùng (mỗi ngày nghỉ bù hợp lệ dùng một ca).
  const used = (allocation: AttendanceRestAllocation) => allocation.days.reduce((sum, day) => sum + day.allocations.length, 0);
  const result: Record<string, { amount: number; dutyDate: string; available: number }> = {};
  for (const date of input.dates) {
    if (input.isWorkingDay && !input.isWorkingDay(date)) continue;
    if (!dutyDates.some((dutyDate) => dutyDate < date)) continue;
    // Bỏ nghỉ bù đang có của chính ngày này để biết ngày này được nhập tối đa bao nhiêu (đổi NB ↔ NB2 vẫn được).
    const others = input.entries.filter((entry) => entry.date !== date || !restCodes.has(entry.code.toUpperCase()));
    const base = allocateAttendanceRest({ ...input, codes, entries: others });
    const probe = allocateAttendanceRest({ ...input, codes, entries: [...others, { date, code: PROBE }] });
    if (used(probe) - used(base) < 1) continue;
    const amount = probe.dayLimit;
    const day = probe.days.find((item) => item.date === date)!;
    result[date] = { amount, dutyDate: day.allocations[0]?.dutyDate ?? '', available: day.available };
  }
  return result;
}

/** Mô tả khoảng ngày Trực được bù: “05/12/2026” hoặc “từ 04/12/2026 đến 06/12/2026”. */
export function restWindowLabel(dutyDates: string[], format: (date: string) => string) {
  if (dutyDates.length <= 1) return format(dutyDates[0] ?? '');
  return `từ ${format(dutyDates[dutyDates.length - 1]!)} đến ${format(dutyDates[0]!)}`;
}

const formatNumber = (value: number) => String(rounded(value)).replace('.', ',');
const formatDay = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;

/**
 * Tính các biến nghiệp vụ theo từng người/tháng. Hàm thuần để có thể kiểm thử kế toán độc lập với CSDL/UI.
 * Một ngày lễ trùng cuối tuần được xếp HOLIDAY trước, đúng nguyên tắc thanh toán ngày lễ.
 */
export function calculateAttendanceMetrics(input: {
  monthDates: string[];
  holidayDates: Iterable<string>;
  /** Ngày được quyết định là làm việc bù/hoán đổi, kể cả khi rơi vào cuối tuần. */
  workdayDates?: Iterable<string>;
  /**
   * Những ngày trong tháng nhân viên thuộc khoa/phòng đang tính (theo lịch sử chuyển khoa).
   * Bỏ trống = cả tháng (dữ liệu chưa có lịch sử chuyển khoa).
   */
  memberDates?: Iterable<string>;
  codes: MetricCode[];
  /** Toàn bộ ký hiệu của nhân viên (mọi tháng, mọi khoa): cần cho sổ ca Trực chưa bù và số tích lũy. */
  entries: MetricEntry[];
  /** Hạn dùng ca Trực để nghỉ bù (mặc định MONTH_BRIDGE). */
  restExpiry?: AttendanceRestExpiry;
}) {
  const holidaySet = new Set(input.holidayDates);
  const workdaySet = new Set(input.workdayDates ?? []);
  const memberSet = input.memberDates ? new Set(input.memberDates) : null;
  const values: Record<string, number> = Object.fromEntries([...ATTENDANCE_SYSTEM_METRICS.map((metric) => metric.key), ...ATTENDANCE_LEGACY_METRIC_KEYS].map((key) => [key, 0]));
  const warnings: string[] = [];
  const codes = new Map(input.codes.map((code) => [code.code.toUpperCase(), code]));
  const currentDates = new Set(input.monthDates);
  const isCurrent = (entry: MetricEntry) => entry.current !== false && currentDates.has(entry.date);
  const currentEntries = input.entries.filter(isCurrent);

  for (const date of input.monthDates) {
    const kind = attendanceDayClass(date, holidaySet, workdaySet);
    const member = !memberSet || memberSet.has(date);
    if (kind === 'WEEKDAY' && member) values.SYS_NGAY_CONG += 1;
    // Một ngày có thể có nhiều ký hiệu; từng ký hiệu vẫn được tính theo cấu hình riêng.
    for (const entry of currentEntries.filter((item) => item.date === date)) {
      const code = codes.get(entry.code.toUpperCase());
      if (!code) continue;
      const value = count(code.countValue);
      if (kind === 'WEEKDAY' && member && code.deductsWorkday) values.SYS_NGAY_CONG -= value;
      if (code.calculationRole === 'DUTY') values[metricKey('SYS_TRUC', kind)] += value;
      if (code.calculationRole === 'REINFORCEMENT') values[metricKey('SYS_TANG_CUONG', kind)] += value;
    }
  }
  values.SYS_NGAY_CONG = Math.max(0, values.SYS_NGAY_CONG);

  const balance = attendanceRestBalance({ codes: input.codes, entries: input.entries });
  values.SYS_TRUC_TICH_LUY = balance.duty;
  values.SYS_NGHI_BU_TICH_LUY = balance.rest;
  values.SYS_CON_DUOC_BU = balance.remaining;
  const isWorkingDay = (date: string) => attendanceDayClass(date, holidaySet, workdaySet) === 'WEEKDAY';
  const allocation = allocateAttendanceRest({ codes: input.codes, entries: input.entries, restFilter: isCurrent, isWorkingDay, expiry: input.restExpiry });
  const overtimeDuty = { WEEKDAY: 0, WEEKEND: 0, HOLIDAY: 0 };
  const overtimeRest = { WEEKDAY: 0, WEEKEND: 0, HOLIDAY: 0 };
  const codesPerDate = new Map<string, Set<string>>();
  for (const entry of input.entries) {
    const set = codesPerDate.get(entry.date) ?? new Set<string>(); set.add(entry.code.toUpperCase()); codesPerDate.set(entry.date, set);
  }
  for (const entry of currentEntries) {
    const code = codes.get(entry.code.toUpperCase());
    if (code?.calculationRole === 'DUTY' && codesPerDate.get(entry.date)?.size === 1) {
      const kind = attendanceDayClass(entry.date, holidaySet, workdaySet);
      overtimeDuty[kind] += 1;
    }
  }
  for (const day of allocation.days) {
    if (!day.included) continue;
    for (const item of day.allocations) {
      const kind = attendanceDayClass(item.dutyDate, holidaySet, workdaySet);
      values[metricKey('SYS_NGHI_BU_TRUC', kind)] += item.paired;
      // Làm thêm trừ TOÀN BỘ nghỉ bù trong tháng theo loại ngày của ca Trực được bù — kể cả nghỉ bù cho ca Trực
      // tháng trước (ca đó đã chốt/tính tiền tháng trước, nhưng lần nghỉ bù vẫn phát sinh ở tháng này).
      overtimeRest[kind] += item.paired;
    }
    if (day.excess > 0) {
      values.SYS_NGHI_BU_CHUA_GAN += day.excess;
      warnings.push(day.reason === 'NON_WORKING_DAY'
        ? `Ngày ${formatDay(day.date)}: nghỉ bù vào ${holidaySet.has(day.date) ? 'ngày lễ' : 'ngày nghỉ cuối tuần'} — nghỉ bù trực chỉ nhập vào ngày làm việc`
        : day.reason === 'DAY_LIMIT'
        ? `Ngày ${formatDay(day.date)}: nghỉ bù ${formatNumber(day.rest)} trong một ngày — mỗi ngày chỉ nghỉ bù tối đa ${formatNumber(allocation.dayLimit)} (chọn NB hoặc NB2)`
        : day.creditTotal > 0
        ? `Ngày ${formatDay(day.date)}: nghỉ bù ${formatNumber(day.rest)} vượt số ca Trực còn chưa bù (${formatNumber(day.available)}) — ${restExpiryLabel(input.restExpiry ?? 'MONTH_BRIDGE')}`
        : `Ngày ${formatDay(day.date)}: nghỉ bù nhưng trước đó không có ca Trực nào còn trong hạn — ${restExpiryLabel(input.restExpiry ?? 'MONTH_BRIDGE')}`);
    }
  }
  // Kẹp tại 0: tháng chỉ có nghỉ bù cho ca Trực tháng trước (không Trực) thì làm thêm = 0, không âm.
  values.SYS_LAM_THEM_NGAY_THUONG = Math.max(0, (overtimeDuty.WEEKDAY - overtimeRest.WEEKDAY) / 2);
  values.SYS_LAM_THEM_NGAY_NGHI = Math.max(0, (overtimeDuty.WEEKEND - overtimeRest.WEEKEND) / 2);
  values.SYS_LAM_THEM_NGAY_LE = Math.max(0, (overtimeDuty.HOLIDAY - overtimeRest.HOLIDAY) / 2);

  // Ca Trực trong tháng ở khoa này chưa được nghỉ bù (chia theo tỉ lệ nếu ngày đó có ca Trực ở nhiều khoa).
  const currentDuty = new Map<string, number>();
  for (const entry of currentEntries) {
    const code = codes.get(entry.code.toUpperCase());
    if (code?.calculationRole === 'DUTY' && count(code.countValue) > 0) currentDuty.set(entry.date, (currentDuty.get(entry.date) ?? 0) + 1);
  }
  for (const [date, value] of currentDuty) {
    const total = allocation.dutyByDate.get(date) ?? 0;
    if (total > 0) values.SYS_TRUC_CHUA_NGHI_BU += (allocation.remaining.get(date) ?? 0) * (value / total);
  }
  // Tên cũ của biến nghỉ bù trực — giữ đồng giá trị cho công thức đã lưu trước khi đổi tên.
  values.SYS_NGHI_TRUC_NGAY_THUONG = values.SYS_NGHI_BU_TRUC_NGAY_THUONG;
  values.SYS_NGHI_TRUC_NGAY_NGHI = values.SYS_NGHI_BU_TRUC_NGAY_NGHI;
  values.SYS_NGHI_TRUC_NGAY_LE = values.SYS_NGHI_BU_TRUC_NGAY_LE;
  // Tên cũ của biến làm thêm ngày lễ — giữ đồng giá trị cho công thức đã lưu trước khi đổi tên.
  values.SYS_LAM_THEO_NGAY_LE = values.SYS_LAM_THEM_NGAY_LE;

  for (const key of Object.keys(values)) values[key] = rounded(values[key]);
  return { values, warnings };
}
