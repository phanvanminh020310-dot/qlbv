/**
 * Quy tắc hiển thị ô chấm công dùng chung cho bảng chấm công trực (thuần, không phụ thuộc React để kiểm thử).
 *
 * Nghỉ bù trực (ký hiệu vai trò REST: NB, NB2…) theo kiểu "trừ lần":
 *   1. Ngày nghỉ bù phải là NGÀY LÀM VIỆC — không phải Thứ Bảy/Chủ nhật (trừ ngày làm bù), không phải ngày lễ.
 *   2. Nhập tự do (không bắt buộc liền sau ca Trực), miễn còn ca Trực chưa được bù và còn hạn. Mỗi lần nghỉ bù trừ
 *      vào ca Trực GẦN NHẤT còn chưa bù; nghỉ bù tính vào ngày thường/nghỉ/lễ theo ca Trực đó.
 * Máy chủ tính sẵn `restCredits` (ngày nào còn nhập được và sẽ trừ ca Trực nào) và kiểm tra lại khi lưu.
 */
export interface RestDayInfo {
  date: string;
  /** Ngày nghỉ: lễ, hoặc cuối tuần không phải ngày làm bù (do máy chủ tính sẵn trong bảng tháng). */
  isRest: boolean;
  isWeekend?: boolean;
  holidayName?: string;
  /** (Máy chủ cũ) các ngày có ca Trực được nghỉ bù vào ngày này. */
  restDutyDates?: readonly string[];
}

/** Ca Trực còn được bù tại một ngày (máy chủ tính). */
export interface RestCredit { amount: number; dutyDate: string; available: number }

export type RestEntryState =
  | { allowed: true; reason: null; message: string; credit?: RestCredit }
  | { allowed: false; reason: 'NON_WORKING_DAY' | 'NO_CREDIT'; message: string };

/** Ngày liền trước (YYYY-MM-DD), qua được ranh giới tháng/năm. */
export function prevDay(date: string): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

export const shortDay = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/** Tên loại ngày nghỉ để báo cho người nhập. */
export function restDayLabel(day: RestDayInfo): string {
  if (day.holidayName) return `ngày lễ (${day.holidayName})`;
  const weekday = new Date(`${day.date}T00:00:00Z`).getUTCDay();
  return weekday === 0 ? 'Chủ nhật — ngày nghỉ' : weekday === 6 ? 'Thứ Bảy — ngày nghỉ' : 'ngày nghỉ';
}

const weekdayName = (date: string) => ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][new Date(`${date}T00:00:00Z`).getUTCDay()];
const num = (value: number) => String(Math.round(value * 1000) / 1000).replace('.', ',');

export const REST_EXPIRY_LABEL: Record<string, string> = {
  MONTH_BRIDGE: 'ca Trực chỉ được bù trong tháng; ca Trực cuối cùng của tháng được bù vào lần nhập đầu tiên của tháng sau (nếu lần đó là ca Trực thì ca tháng cũ hết hạn, không cộng dồn)',
  NEXT_MONTH: 'ca Trực được bù đến hết tháng sau',
  NONE: 'ca Trực được bù không giới hạn thời gian',
};

export function restEntryState(day: RestDayInfo, credit: RestCredit | undefined, expiry?: string): RestEntryState {
  if (day.isRest) {
    return { allowed: false, reason: 'NON_WORKING_DAY', message: `Ngày ${shortDay(day.date)} là ${restDayLabel(day)} nên không nhập nghỉ bù trực — chọn một ngày làm việc khác.` };
  }
  if (!credit || credit.amount <= 0) {
    return { allowed: false, reason: 'NO_CREDIT', message: `Không còn ca Trực nào chưa được nghỉ bù trước ngày ${shortDay(day.date)} (${REST_EXPIRY_LABEL[expiry ?? 'MONTH_BRIDGE'] ?? REST_EXPIRY_LABEL.MONTH_BRIDGE}).` };
  }
  return {
    allowed: true, reason: null, credit,
    message: `Còn ${num(credit.available)} ca Trực chưa nghỉ bù. Nghỉ bù ngày này sẽ trừ vào ca Trực gần nhất: ${credit.dutyDate ? `${weekdayName(credit.dutyDate)} ${shortDay(credit.dutyDate)}` : '—'}. NB và NB2 đều dùng hết trọn 1 ca Trực.`,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Làm nổi bật GIAO ĐIỂM nhân viên × ngày khi rê chuột (hoặc đang thao tác bằng bàn phím) trên bảng chấm công:
 *   - DÒNG nhân viên: phủ nền xanh nhạt + vạch nhấn bên TRÁI (ô đầu dòng) và bên PHẢI (ô cuối dòng); không kẻ trên/dưới.
 *   - CỘT ngày: phủ nền xanh nhạt + vạch nhấn TRÊN (ô tiêu đề ngày) và DƯỚI (ô dòng cuối); không kẻ trái/phải.
 *   - Ô giao nhau (ô đang nhập): nền đậm hơn + khung xanh 2px → biết chắc đang chấm đúng người, đúng ngày.
 * Dùng bóng đổ “inset” (vẽ trên nền, DƯỚI nội dung) nên chữ/ký hiệu/màu ô giữ nguyên, không bị mờ.
 * Cột được đánh dấu bằng thuộc tính `data-hcol` trên <table> (đặt trực tiếp qua DOM, không render lại bảng);
 * mỗi ô ngày (th/td) mang `data-col="YYYY-MM-DD"`. Chạy y hệt trong chế độ toàn màn hình.
 * ---------------------------------------------------------------------------------------------- */
export const ATTENDANCE_BOARD_CLASS = 'att-board';
const ACCENT = '#476277';
const TINT = 'rgb(14 165 233 / 0.11)';
const TINT_STRONG = 'rgb(14 165 233 / 0.22)';
const fill = (color: string) => `inset 0 0 0 9999px ${color}`;

/** CSS làm nổi bật dòng + cột; `dates` là các ngày đang hiển thị trên bảng. */
export function attendanceHoverCss(dates: readonly string[]): string {
  const b = `.${ATTENDANCE_BOARD_CLASS}`;
  const row = `${b} tbody tr:is(:hover,:focus-within)`;
  const rules = [
    `${row} > td{box-shadow:${fill(TINT)}}`,
    `${row} > td:first-child{box-shadow:inset 4px 0 0 0 ${ACCENT},${fill(TINT)}}`,
    `${row} > td:last-child{box-shadow:inset -4px 0 0 0 ${ACCENT},${fill(TINT)}}`,
  ];
  for (const date of new Set(dates)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const col = `${b}[data-hcol="${date}"]`;
    const cell = `[data-col="${date}"]`;
    rules.push(
      `${col} ${cell}{box-shadow:${fill(TINT)}}`,
      `${col} thead ${cell}[data-col-top]{box-shadow:inset 0 4px 0 0 ${ACCENT},${fill(TINT)}}`,
      `${col} tbody tr:last-child > ${cell}{box-shadow:inset 0 -4px 0 0 ${ACCENT},${fill(TINT)}}`,
      `${col} tbody tr:is(:hover,:focus-within) > ${cell}{box-shadow:inset 0 0 0 2px ${ACCENT},${fill(TINT_STRONG)}}`,
    );
  }
  return rules.join('\n');
}

/** Ngày (cột) mà con trỏ / tiêu điểm đang ở trong bảng, hoặc null nếu ở cột không phải ngày. */
export function attendanceHoverColumn(target: EventTarget | null, table: Element): string | null {
  const element = target && typeof (target as Element).closest === 'function' ? (target as Element).closest('[data-col]') : null;
  return element && table.contains(element) ? element.getAttribute('data-col') : null;
}

/** Đặt/bỏ cột đang làm nổi bật trên <table> (chỉ đổi khi khác, không render lại React). */
export function setAttendanceHoverColumn(table: HTMLElement | null, date: string | null): void {
  if (!table) return;
  if (date) { if (table.dataset.hcol !== date) table.dataset.hcol = date; }
  else if (table.dataset.hcol !== undefined) delete table.dataset.hcol;
}
