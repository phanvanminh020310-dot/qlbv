/**
 * Quy tắc hiển thị ô chấm công dùng chung cho bảng chấm công trực (thuần, không phụ thuộc React để kiểm thử).
 *
 * Nghỉ bù trực (ký hiệu vai trò REST: NB, NB2…) chỉ nhập được khi CẢ HAI điều kiện đúng:
 *   1. Ngày đó là NGÀY LÀM VIỆC — không phải Thứ Bảy/Chủ nhật (trừ ngày làm bù) và không phải ngày lễ.
 *      Vd Trực Thứ Bảy → Chủ nhật là ngày nghỉ nên không có nghỉ bù; Trực Thứ Hai mà Thứ Ba là lễ cũng vậy.
 *   2. Ngày liền trước có ca Trực (kể cả ngày cuối tháng trước, kể cả ở khoa khác).
 * Máy chủ kiểm tra lại đúng hai điều kiện này khi lưu.
 */
export interface RestDayInfo {
  date: string;
  /** Ngày nghỉ: lễ, hoặc cuối tuần không phải ngày làm bù (do máy chủ tính sẵn trong bảng tháng). */
  isRest: boolean;
  isWeekend?: boolean;
  holidayName?: string;
}

export type RestEntryState =
  | { allowed: true; dutyBefore: string; reason: null; message: string }
  | { allowed: false; dutyBefore: string; reason: 'NON_WORKING_DAY' | 'NO_DUTY_BEFORE'; message: string };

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

export function restEntryState(day: RestDayInfo, dutyDates: readonly string[] | undefined): RestEntryState {
  const dutyBefore = prevDay(day.date);
  if (day.isRest) {
    return { allowed: false, dutyBefore, reason: 'NON_WORKING_DAY', message: `Ngày ${shortDay(day.date)} là ${restDayLabel(day)} nên không nhập nghỉ bù trực — nghỉ bù chỉ nhập vào ngày làm việc.` };
  }
  if (!(dutyDates ?? []).includes(dutyBefore)) {
    return { allowed: false, dutyBefore, reason: 'NO_DUTY_BEFORE', message: `Nghỉ bù trực chỉ nhập được ngay ngày liền sau ca Trực — ngày ${shortDay(dutyBefore)} chưa có Trực.` };
  }
  return { allowed: true, dutyBefore, reason: null, message: `Ngày ${shortDay(dutyBefore)} có ca Trực → ngày này được nhập nghỉ bù trực (NB / NB2), tính theo loại ngày của ca Trực.` };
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
const ACCENT = '#0284c7';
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
