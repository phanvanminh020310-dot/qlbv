/**
 * Tổng số dòng của danh sách phân trang, chỉ đếm khi thật sự cần.
 *
 * `count(*)` phải duyệt mọi dòng khớp bộ lọc nên thường là phần chậm nhất của một danh sách lớn.
 * Khi trang vừa đọc không đầy thì tổng đã biết chắc (offset + số dòng), khỏi quét thêm lần nữa.
 * Trang rỗng ở offset > 0 (người dùng nhảy quá trang cuối) vẫn phải đếm mới biết tổng.
 */
export async function demTong(
  soDong: number,
  trang: { limit: number; offset: number },
  dem: () => Promise<number>,
): Promise<number> {
  if (soDong < trang.limit && (trang.offset === 0 || soDong > 0)) return trang.offset + soDong;
  return dem();
}
