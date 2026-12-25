import { sql, type SQL } from 'drizzle-orm';

const TZ = 'Asia/Ho_Chi_Minh';

/**
 * 0h (giờ Việt Nam) của ngày `ymd` (cộng thêm `plusDays` ngày) dưới dạng timestamptz.
 * Lọc `cột >= vnDayStart(từ) and cột < vnDayStart(đến, 1)` cho đúng kết quả của
 * `(cột at time zone TZ)::date between từ and đến` nhưng để cột đứng một mình nên dùng được chỉ mục.
 */
export function vnDayStart(ymd: string, plusDays = 0): SQL {
  return sql`((${ymd}::date + ${plusDays}::int)::timestamp at time zone ${TZ})`;
}
