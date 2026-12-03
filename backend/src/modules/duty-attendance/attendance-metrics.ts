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
  { key: 'SYS_NGHI_BU_TRUC_NGAY_THUONG', label: 'Nghỉ bù trực ngày thường', description: 'Nghỉ bù (NB = 1, NB2 = 0,5…) nhập vào ngày làm việc đầu tiên sau một ca Trực ngày thường — kể cả ca Trực ở tháng trước.' },
  { key: 'SYS_NGHI_BU_TRUC_NGAY_NGHI', label: 'Nghỉ bù trực ngày nghỉ', description: 'Nghỉ bù nhập vào ngày làm việc đầu tiên sau một ca Trực ngày nghỉ (Trực Thứ Bảy/Chủ nhật → nghỉ bù Thứ Hai).' },
  { key: 'SYS_NGHI_BU_TRUC_NGAY_LE', label: 'Nghỉ bù trực ngày lễ', description: 'Nghỉ bù nhập vào ngày làm việc đầu tiên sau một ca Trực ngày lễ.' },
  { key: 'SYS_TANG_CUONG_NGAY_THUONG', label: 'Tăng cường ngày thường', description: 'Ký hiệu vai trò Tăng cường vào ngày làm việc.' },
  { key: 'SYS_TANG_CUONG_NGAY_NGHI', label: 'Tăng cường ngày nghỉ', description: 'Ký hiệu vai trò Tăng cường vào ngày nghỉ.' },
  { key: 'SYS_TANG_CUONG_NGAY_LE', label: 'Tăng cường ngày lễ', description: 'Ký hiệu vai trò Tăng cường vào ngày lễ.' },
  { key: 'SYS_NGHI_BU_CHUA_GAN', label: 'Nghỉ bù không đúng quy tắc', description: 'Nghỉ bù trong tháng mà ngày liền trước không có ca Trực (hoặc vượt số ca Trực ngày đó) — chỉ còn ở dữ liệu cũ; cần rà soát.' },
  { key: 'SYS_TRUC_TICH_LUY', label: 'Tổng Trực tích lũy', description: 'Tổng ca Trực (theo giá trị đếm) của nhân viên từ trước đến nay, mọi khoa/phòng — chỉ để tham khảo.' },
  { key: 'SYS_NGHI_BU_TICH_LUY', label: 'Tổng nghỉ bù tích lũy', description: 'Tổng nghỉ bù (NB = 1, NB2 = 0,5…) của nhân viên từ trước đến nay, mọi khoa/phòng — chỉ để tham khảo.' },
] as const;

/**
 * Mã biến cũ không còn hiển thị nhưng vẫn được tính để công thức/ràng buộc đã lưu không lỗi:
 * - SYS_NGHI_TRUC_NGAY_* là tên cũ của SYS_NGHI_BU_TRUC_NGAY_* (migration 0048 đã đổi trong cấu hình);
 * - SYS_NGHI_TANG_CUONG_NGAY_* luôn bằng 0 (Tăng cường không phát sinh nghỉ bù);
 * - SYS_CON_DUOC_BU = Trực tích lũy − nghỉ bù tích lũy (quy tắc số dư cũ, không còn dùng để chặn).
 */
export const ATTENDANCE_LEGACY_METRIC_KEYS = [
  'SYS_NGHI_TRUC_NGAY_THUONG', 'SYS_NGHI_TRUC_NGAY_NGHI', 'SYS_NGHI_TRUC_NGAY_LE',
  'SYS_NGHI_TANG_CUONG_NGAY_THUONG', 'SYS_NGHI_TANG_CUONG_NGAY_NGHI', 'SYS_NGHI_TANG_CUONG_NGAY_LE',
  'SYS_CON_DUOC_BU',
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

export type AttendanceRestDay = {
  /** Ngày nghỉ bù */
  date: string;
  /** Ngày liền trước ngày nghỉ bù (ngày ca Trực theo quy tắc gốc) */
  dutyDate: string;
  /**
   * Các ngày có ca Trực được bù vào ngày này, từ gần đến xa: ngày liền trước, rồi lùi tiếp qua các
   * ngày nghỉ/lễ liền kề tới (và gồm) ngày làm việc gần nhất — vd nghỉ bù Thứ Hai ← Trực CN, T7, T6.
   */
  dutyDates: string[];
  /** Các ngày trong `dutyDates` thực sự có ca Trực (xa → gần) */
  dutyDays: string[];
  /** Tổng giá trị nghỉ bù trong ngày (NB = 1, NB2 = 0,5…) */
  rest: number;
  /**
   * Mức nghỉ bù tối đa của ngày này = giá trị ca Trực của MỘT ngày (ngày có nhiều ca nhất) trong `dutyDates`.
   * Nhiều ngày Trực trước cùng một ngày nghỉ bù (vd Trực T6 và CN → Thứ Hai) KHÔNG cộng dồn: chỉ mở quyền
   * nhập nghỉ bù ngày đó, người dùng tự chọn NB hoặc NB2.
   */
  duty: number;
  /** Phần nghỉ bù hợp lệ = min(rest, duty) */
  paired: number;
  /** Phân bổ phần hợp lệ cho từng ngày Trực (ưu tiên ngày gần nhất) — để phân loại ngày thường/nghỉ/lễ */
  allocations: Array<{ dutyDate: string; paired: number }>;
  /** Phần nghỉ bù không hợp lệ: không có ca Trực trong khoảng được bù, hoặc rơi vào ngày nghỉ/lễ */
  excess: number;
  /** Ngày nghỉ bù là ngày nghỉ (Thứ Bảy/Chủ nhật không làm bù) hoặc ngày lễ → không được nghỉ bù */
  nonWorkingDay: boolean;
};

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
 * Quy tắc nghỉ bù trực: nghỉ bù chỉ được nhập vào NGÀY LÀM VIỆC ĐẦU TIÊN sau một ca Trực (Trực thứ Hai →
 * nghỉ bù thứ Ba; để sang thứ Tư là không hợp lệ). Ngày nghỉ/lễ ngay sau ca Trực được bỏ qua: Trực Thứ Sáu,
 * Thứ Bảy, Chủ nhật → nghỉ bù Thứ Hai tuần sau (sang Thứ Ba là quá hạn); Trực Thứ Hai mà Thứ Ba–Thứ Năm là
 * lễ → nghỉ bù Thứ Sáu. Ngày nghỉ bù có thể thuộc tháng sau hoặc khoa khác (chuyển khoa). Tổng nghỉ bù trong
 * ngày không vượt giá trị ca Trực của một ngày trong khoảng được bù (`restDutyWindow`) — nhiều ngày Trực trong
 * khoảng KHÔNG cộng dồn; phần hợp lệ được gán cho ca Trực gần nhất trước (giữ nguyên kết quả cũ của quy tắc ngày
 * liền sau) và phân loại theo loại ngày của ca Trực đó.
 * Nghỉ bù vào ngày nghỉ/lễ (`isWorkingDay(date) = false`) luôn không hợp lệ.
 * `entries` là toàn bộ ký hiệu của MỘT nhân viên; `restFilter` chọn ký hiệu nghỉ bù được xét
 * (vd chỉ của khoa đang xem), còn ca Trực luôn lấy mọi khoa.
 */
export function pairAttendanceRest(input: { codes: AttendancePairingCode[]; entries: AttendancePairingEntry[]; restFilter?: (entry: AttendancePairingEntry) => boolean; isWorkingDay?: (date: string) => boolean }): AttendanceRestDay[] {
  const codes = new Map(input.codes.map((code) => [code.code.toUpperCase(), code]));
  const dutyByDate = new Map<string, number>();
  const restByDate = new Map<string, number>();
  for (const entry of input.entries) {
    const code = codes.get(entry.code.toUpperCase());
    if (code?.calculationRole === 'DUTY') dutyByDate.set(entry.date, rounded((dutyByDate.get(entry.date) ?? 0) + count(code.countValue)));
    else if (code?.calculationRole === 'REST' && (!input.restFilter || input.restFilter(entry))) restByDate.set(entry.date, rounded((restByDate.get(entry.date) ?? 0) + count(code.countValue)));
  }
  return [...restByDate.entries()]
    .filter(([, rest]) => rest > 0)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, rest]) => {
      const dutyDates = restDutyWindow(date, input.isWorkingDay);
      const duty = rounded(Math.max(0, ...dutyDates.map((item) => dutyByDate.get(item) ?? 0)));
      const nonWorkingDay = input.isWorkingDay ? !input.isWorkingDay(date) : false;
      const paired = nonWorkingDay ? 0 : rounded(Math.min(rest, duty));
      const allocations: AttendanceRestDay['allocations'] = [];
      let left = paired;
      for (const dutyDate of dutyDates) {
        const take = rounded(Math.min(left, dutyByDate.get(dutyDate) ?? 0));
        if (take > 0) allocations.push({ dutyDate, paired: take });
        left = rounded(left - take);
        if (left <= 0) break;
      }
      const dutyDays = dutyDates.filter((item) => (dutyByDate.get(item) ?? 0) > 0).reverse();
      return { date, dutyDate: dutyDates[0]!, dutyDates, dutyDays, rest, duty, paired, allocations, excess: rounded(rest - paired), nonWorkingDay };
    });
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
  /** Toàn bộ ký hiệu của nhân viên (mọi tháng, mọi khoa): cần cho ca Trực ngày liền trước và số tích lũy. */
  entries: MetricEntry[];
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
  for (const day of pairAttendanceRest({ codes: input.codes, entries: input.entries, restFilter: isCurrent, isWorkingDay })) {
    for (const item of day.allocations) values[metricKey('SYS_NGHI_BU_TRUC', attendanceDayClass(item.dutyDate, holidaySet, workdaySet))] += item.paired;
    if (day.excess > 0) {
      values.SYS_NGHI_BU_CHUA_GAN += day.excess;
      warnings.push(day.nonWorkingDay
        ? `Ngày ${formatDay(day.date)}: nghỉ bù vào ${holidaySet.has(day.date) ? 'ngày lễ' : 'ngày nghỉ cuối tuần'} — nghỉ bù trực chỉ nhập vào ngày làm việc`
        : day.duty > 0
        ? day.dutyDays.length > 1
          ? `Ngày ${formatDay(day.date)}: nghỉ bù ${formatNumber(day.rest)} vượt mức được bù (${formatNumber(day.duty)}) cho ca Trực ngày ${day.dutyDays.map(formatDay).join(', ')} — nhiều ca Trực chỉ bù một lần`
          : `Ngày ${formatDay(day.date)}: nghỉ bù ${formatNumber(day.rest)} vượt số ca Trực ngày ${formatDay(day.dutyDays[0] ?? day.dutyDate)} (${formatNumber(day.duty)})`
        : day.dutyDates.length > 1
        ? `Ngày ${formatDay(day.date)}: nghỉ bù nhưng ${restWindowLabel(day.dutyDates, formatDay)} không có ca Trực`
        : `Ngày ${formatDay(day.date)}: nghỉ bù nhưng ngày liền trước (${formatDay(day.dutyDate)}) không có ca Trực`);
    }
  }
  // Tên cũ của biến nghỉ bù trực — giữ đồng giá trị cho công thức đã lưu trước khi đổi tên.
  values.SYS_NGHI_TRUC_NGAY_THUONG = values.SYS_NGHI_BU_TRUC_NGAY_THUONG;
  values.SYS_NGHI_TRUC_NGAY_NGHI = values.SYS_NGHI_BU_TRUC_NGAY_NGHI;
  values.SYS_NGHI_TRUC_NGAY_LE = values.SYS_NGHI_BU_TRUC_NGAY_LE;

  for (const key of Object.keys(values)) values[key] = rounded(values[key]);
  return { values, warnings };
}
