import type { DataScope } from '../../db/schema/types';

/**
 * Ngữ cảnh truy cập được gắn vào `request.user` sau khi xác thực.
 * Mọi quyết định phân quyền và giới hạn dữ liệu đều dựa trên đối tượng này.
 */
export interface AccessContext {
  id: number;
  username: string;
  fullName: string;
  title: string;
  departmentId: number | null;
  departmentName: string;
  /** Mã các vai trò đang có */
  roles: string[];
  /** Mã toàn bộ quyền hiệu lực (hợp nhất từ các vai trò) */
  permissions: string[];
  /** Phạm vi dữ liệu HIỆU LỰC: rộng nhất trong các vai trò, trừ khi có ngoại lệ phạm vi còn hạn */
  dataScope: DataScope;
  /** Phạm vi nền từ vai trò (trước ngoại lệ phạm vi) — để hiển thị nguồn phạm vi */
  baseDataScope?: DataScope;
  /** Nguồn phạm vi hiệu lực: vai trò nền, ngoại lệ theo tài khoản, hay Quản trị tối cao */
  scopeSource?: 'ROLE' | 'OVERRIDE' | 'SUPER_ADMIN';
  /**
   * Danh sách khoa được phép truy cập theo phạm vi hiệu lực.
   * ALL: danh sách nền (kiểm tra dùng dataScope); DEPT: đúng các khoa này;
   * OWN: rỗng. Khi có ngoại lệ, danh sách này là chốt cuối — không tự cộng khoa chính.
   */
  departmentIds: number[];
  /** Quản trị tối cao — bỏ qua mọi kiểm tra quyền */
  isSuperAdmin: boolean;
  /** Phiên đăng nhập (để thu hồi token) */
  sessionId: string;
}

export interface JwtPayload {
  sub: number;
  username: string;
  sid: string;
  /** access | refresh */
  typ: 'access' | 'refresh';
  iat?: number;
  exp?: number;
}

/** Thông tin máy khách — phục vụ nhật ký kiểm toán */
export interface ClientMeta {
  ip: string;
  userAgent: string;
}

export const SUPER_ADMIN_ROLE = 'SUPER_ADMIN';

/** Áp ngoại lệ quyền theo tài khoản: GRANT thêm trước, DENY thu hồi sau (DENY thắng), hết hạn bỏ qua. */
export function applyPermissionOverrides(
  base: string[],
  overrides: { code: string; effect: 'GRANT' | 'DENY'; expiresAt?: Date | null }[],
  now = new Date(),
): string[] {
  const effective = new Set(base);
  const active = overrides.filter((o) => !o.expiresAt || o.expiresAt > now);
  for (const o of active) if (o.effect === 'GRANT') effective.add(o.code);
  for (const o of active) if (o.effect === 'DENY') effective.delete(o.code);
  return [...effective].sort();
}

export const SCOPE_RANK: Record<DataScope, number> = { OWN: 1, DEPT: 2, ALL: 3 };

export interface ScopeOverrideInput {
  scope: DataScope;
  /** Khoa áp dụng khi scope=DEPT; rỗng = giữ danh sách khoa nền */
  departmentIds?: number[] | null;
  expiresAt?: Date | null;
}

export interface ResolvedScope {
  dataScope: DataScope;
  departmentIds: number[];
  source: 'ROLE' | 'OVERRIDE' | 'SUPER_ADMIN';
  /** Ngoại lệ đang có hiệu lực (chưa hết hạn) hay không */
  overrideActive: boolean;
}

/**
 * Tính phạm vi dữ liệu hiệu lực từ MỘT nguồn sự thật duy nhất:
 * vai trò nền (phạm vi rộng nhất + khoa được gán) và ngoại lệ phạm vi theo
 * tài khoản còn hạn (nếu có). Ngoại lệ thay thế hẳn phạm vi nền (mở rộng
 * hoặc thu hẹp đều được, có lý do/thời hạn/audit ở tầng ghi), hết hạn tự
 * quay về vai trò nền. Cấp thêm quyền chức năng KHÔNG đi qua đây nên không
 * bao giờ tự mở phạm vi. SUPER_ADMIN luôn toàn viện.
 */
export function resolveEffectiveScope(input: {
  baseScope: DataScope;
  baseDepartmentIds: number[];
  isSuperAdmin?: boolean;
  override?: ScopeOverrideInput | null;
  now?: Date;
}): ResolvedScope {
  const base = [...new Set(input.baseDepartmentIds)];
  if (input.isSuperAdmin) {
    return { dataScope: 'ALL', departmentIds: base, source: 'SUPER_ADMIN', overrideActive: false };
  }
  const o = input.override;
  const now = input.now ?? new Date();
  if (!o || (o.expiresAt && o.expiresAt <= now)) {
    return { dataScope: input.baseScope, departmentIds: base, source: 'ROLE', overrideActive: false };
  }
  if (o.scope === 'ALL') {
    return { dataScope: 'ALL', departmentIds: base, source: 'OVERRIDE', overrideActive: true };
  }
  if (o.scope === 'OWN') {
    return { dataScope: 'OWN', departmentIds: [], source: 'OVERRIDE', overrideActive: true };
  }
  const listed = [...new Set((o.departmentIds ?? []).filter((id) => Number.isInteger(id) && id > 0))];
  return {
    dataScope: 'DEPT',
    departmentIds: listed.length ? listed : base,
    source: 'OVERRIDE',
    overrideActive: true,
  };
}

/**
 * Danh sách khoa dùng cho các kiểm tra phạm vi ở API. Đây là điểm ép phạm vi
 * trung tâm: mọi service lọc theo khoa phải đi qua đây thay vì tự cộng khoa
 * chính, để ngoại lệ thu hẹp (OWN, hoặc DEPT không gồm khoa chính) có hiệu
 * lực thật. Không có ngoại lệ: giữ nguyên hành vi cũ (khoa được gán + khoa
 * chính — danh sách nền vốn đã gồm khoa chính).
 */
export function scopedDepartmentIds(
  user: Pick<AccessContext, 'dataScope' | 'departmentIds' | 'departmentId' | 'scopeSource'>,
): number[] {
  if (user.dataScope === 'OWN' && user.scopeSource === 'OVERRIDE') return [];
  if (user.scopeSource === 'OVERRIDE') return [...new Set(user.departmentIds ?? [])];
  const ids = new Set(user.departmentIds ?? []);
  if (user.departmentId) ids.add(user.departmentId);
  return [...ids];
}
