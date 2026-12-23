/**
 * Tìm tài khoản gọn cho ô chọn (thẻ Quyền theo tài khoản, sao chép quyền…).
 * Tìm phía máy chủ trên TOÀN BỘ tài khoản theo tên/tài khoản/MANV/khoa/chức danh —
 * không nạp sẵn 50 người đầu rồi lọc ở giao diện (người thứ 51 trở đi sẽ mất).
 */
import { and, asc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../db/db.service';
import { departments, users } from '../db/schema';

/** Thoát ký tự đặc biệt của LIKE để từ khoá chứa %/_ không biến thành mẫu khớp rộng. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}


const VN_FROM = 'àÀáÁảẢãÃạẠăĂằẰắẮẳẲẵẴặẶâÂầẦấẤẩẨẫẪậẬèÈéÉẻẺẽẼẹẸêÊềỀếẾểỂễỄệỆìÌíÍỉỈĩĨịỊòÒóÓỏỎõÕọỌôÔồỒốỐổỔỗỖộỘơƠờỜớỚởỞỡỠợỢùÙúÚủỦũŨụỤưƯừỪứỨửỬữỮựỰỳỲýÝỷỶỹỸỵỴđĐ';
const VN_TO = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeeeeeeeiiiiiiiiiioooooooooooooooooooooooooooooooooouuuuuuuuuuuuuuuuuuuuuuyyyyyyyyyydd';

/** Bỏ dấu tiếng Việt + thường hoá để tìm "nguyen van" khớp "Nguyễn Văn". */
export function normalizeSearchText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

/** Điều kiện LIKE không dấu phía PostgreSQL bằng translate (không cần extension unaccent). */
export function unaccentIlike(column: unknown, keyword: string): SQL {
  const like = `%${escapeLike(normalizeSearchText(keyword.trim()))}%`;
  return sql`translate(lower(coalesce(${column}::text, '')), ${VN_FROM}, ${VN_TO}) like ${like}`;
}

export interface UserOption {
  id: number;
  username: string;
  fullName: string;
  manv: string;
  employeeCode: string;
  title: string;
  jobTitle: string;
  departmentId: number | null;
  departmentName: string;
  active: boolean;
}

/**
 * Mặc định trả tối đa 500 (đủ toàn bộ ~419 tài khoản hiện tại), trần 1000.
 * Truyền limit tường minh khi ô chọn chỉ cần vài gợi ý đầu.
 */
export async function searchUserOptions(
  db: Executor,
  q = '',
  limit?: number,
): Promise<UserOption[]> {
  const capped = Math.min(1000, Math.max(1, Math.floor(limit ?? 500) || 500));
  const keyword = q.trim();
  const like = `%${escapeLike(keyword)}%`;
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      manv: users.manv,
      title: users.title,
      departmentId: users.departmentId,
      departmentName: departments.name,
      active: users.active,
    })
    .from(users)
    .leftJoin(departments, eq(departments.id, users.departmentId))
    .where(
      and(
        isNull(users.deletedAt),
        eq(users.active, true),
        keyword
          ? (or(
              ilike(users.fullName, like),
              ilike(users.username, like),
              ilike(users.manv, like),
              ilike(users.title, like),
              ilike(departments.name, like),
            ) as SQL)
          : undefined,
      ),
    )
    .orderBy(asc(users.fullName), asc(users.id))
    .limit(capped);
  return rows.map((r) => ({
    ...r,
    employeeCode: r.manv,
    jobTitle: r.title,
    departmentName: r.departmentName ?? '',
  }));
}
