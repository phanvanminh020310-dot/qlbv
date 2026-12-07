/** Hạn nhập theo giờ Việt Nam; chọn riêng ngày thì tính đến cuối ngày. */
export function taskDueInput(date: string, time: string, incomplete = false): string | null {
  if (incomplete) throw new Error('Vui lòng nhập đầy đủ ngày và giờ hạn hoàn thành');
  if (!date && time) throw new Error('Vui lòng chọn ngày hạn hoàn thành');
  if (!date) return null;
  const value = new Date(`${date}T${time || '23:59'}:00+07:00`);
  if (Number.isNaN(value.getTime())) throw new Error('Hạn hoàn thành không hợp lệ');
  return value.toISOString();
}
