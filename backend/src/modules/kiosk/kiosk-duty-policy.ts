type ScheduledDutyFacePolicy = {
  dutyDate: string;
  kioskFaceAuthExemptWeekdays?: unknown;
};

/**
 * Kiosk is bypassed only when every currently active assignment is explicitly
 * exempt for its scheduled weekday. Missing legacy settings and malformed dates
 * fail closed and retain face verification.
 */
export function isKioskFaceAuthExemptOnDuty(entries: readonly ScheduledDutyFacePolicy[]): boolean {
  if (entries.length === 0) return false;
  return entries.every((entry) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.dutyDate)) return false;
    const date = new Date(`${entry.dutyDate}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== entry.dutyDate) return false;
    const weekday = date.getUTCDay();
    return Array.isArray(entry.kioskFaceAuthExemptWeekdays)
      && entry.kioskFaceAuthExemptWeekdays.includes(weekday);
  });
}
