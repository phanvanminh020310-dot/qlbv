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

/**
 * Làm nổi bật cả dòng nhân viên khi rê chuột (hoặc đang thao tác bằng bàn phím) — áp cho TỪNG ô vì các ô
 * có nền riêng (cột dính, ngày nghỉ/lễ…). Dùng bóng đổ “inset”: vẽ trên nền nhưng DƯỚI nội dung, nên chỉ phủ
 * một lớp xanh rất nhạt và kẻ viền trên/dưới; chữ, ký hiệu và màu ô giữ nguyên, không bị mờ/chìm.
 * Chạy y hệt ở chế độ toàn màn hình (bảng nằm trong phần tử toàn màn hình).
 */
export const ATTENDANCE_ROW_HOVER_CELL =
  'group-hover/row:shadow-[inset_0_2px_0_0_#0ea5e9,inset_0_-2px_0_0_#0ea5e9,inset_0_0_0_9999px_#0ea5e91f] group-focus-within/row:shadow-[inset_0_2px_0_0_#0ea5e9,inset_0_-2px_0_0_#0ea5e9,inset_0_0_0_9999px_#0ea5e91f]';
/** Ô đầu dòng có thêm vạch nhấn bên trái để mắt dễ bám theo dòng đang chấm. */
export const ATTENDANCE_ROW_HOVER_FIRST_CELL =
  'group-hover/row:shadow-[inset_4px_0_0_0_#0284c7,inset_0_2px_0_0_#0ea5e9,inset_0_-2px_0_0_#0ea5e9,inset_0_0_0_9999px_#0ea5e91f] group-focus-within/row:shadow-[inset_4px_0_0_0_#0284c7,inset_0_2px_0_0_#0ea5e9,inset_0_-2px_0_0_#0ea5e9,inset_0_0_0_9999px_#0ea5e91f]';
/** Tên nhân viên đậm màu hơn khi dòng được làm nổi bật. */
export const ATTENDANCE_ROW_HOVER_NAME = 'group-hover/row:text-sky-900 group-focus-within/row:text-sky-900';
