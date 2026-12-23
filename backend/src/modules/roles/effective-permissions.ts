/**
 * Tính quyền hiệu lực của một tài khoản từ một nguồn sự thật duy nhất:
 * vai trò nền (đang hoạt động) + ngoại lệ GRANT/DENY theo tài khoản (DENY thắng,
 * hết hạn bỏ qua). Dùng chung cho màn hình quyền hiệu lực (roles + users) và
 * sao chép/dán quyền để ba nơi không bao giờ lệch nhau.
 */
import { NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Executor } from '../../db/db.service';
import {
  departments,
  managementPositions,
  permissions,
  rolePermissions,
  roles,
  userManagementPositions,
  userDepartmentScopes,
  userPermissionOverrides,
  userScopeOverrides,
  userRoles,
  users,
} from '../../db/schema';
import { SUPER_ADMIN_ROLE, resolveEffectiveScope } from '../../common/types/access-context';

export type PermissionSourceType = 'ROLE' | 'GRANT_OVERRIDE' | 'DENY_OVERRIDE' | 'SUPER_ADMIN';

export interface EffectivePermissionEntry {
  id: number;
  code: string;
  name: string;
  module: string;
  /** Bí danh của module — nhóm/phân hệ để dựng bảng tích theo nhóm. */
  group: string;
  action: string;
  description: string;
  isSystem: boolean;
  sortOrder: number;
  /** Quyền có từ vai trò nền (trước ngoại lệ). */
  baseEffective: boolean;
  /** Trạng thái cuối cùng sau ngoại lệ GRANT/DENY còn hạn. */
  effective: boolean;
  /** Mã các vai trò đóng góp quyền này. */
  fromRoles: string[];
  /** Nguồn dạng chuỗi (tương thích giao diện cũ): mã vai trò / 'NGOẠI LỆ CẤP' / 'NGOẠI LỆ THU HỒI' / 'SUPER_ADMIN'. */
  sources: string[];
  sourceTypes: PermissionSourceType[];
  override: {
    id: number;
    effect: 'GRANT' | 'DENY';
    reason: string;
    expiresAt: Date | null;
    expired: boolean;
    grantedBy: number | null;
  } | null;
}

export interface EffectivePermissionState {
  user: {
    id: number;
    username: string;
    fullName: string;
    manv: string;
    employeeCode: string;
    title: string;
    jobTitle: string;
    departmentId: number | null;
    departmentName: string;
    managementPosition: string;
    managementPositions: string[];
    active: boolean;
  };
  roles: { id: number; code: string; name: string; dataScope: 'OWN' | 'DEPT' | 'ALL'; color: string }[];
  isSuperAdmin: boolean;
  /** Phạm vi HIỆU LỰC (sau ngoại lệ phạm vi còn hạn) */
  dataScope: 'OWN' | 'DEPT' | 'ALL';
  scope: {
    baseScope: 'OWN' | 'DEPT' | 'ALL';
    baseDepartmentIds: number[];
    baseDepartments: { id: number; name: string }[];
    effectiveScope: 'OWN' | 'DEPT' | 'ALL';
    effectiveDepartmentIds: number[];
    effectiveDepartments: { id: number; name: string }[];
    source: 'ROLE' | 'OVERRIDE' | 'SUPER_ADMIN';
    override: {
      id: number;
      scope: 'OWN' | 'DEPT' | 'ALL';
      departmentIds: number[];
      departments: { id: number; name: string }[];
      reason: string;
      expiresAt: Date | null;
      expired: boolean;
      grantedBy: number | null;
      createdAt: Date;
      updatedAt: Date;
    } | null;
  };
  overrides: {
    id: number;
    code: string;
    effect: 'GRANT' | 'DENY';
    reason: string;
    expiresAt: Date | null;
    expired: boolean;
    grantedBy: number | null;
    createdAt: Date;
    updatedAt: Date;
  }[];
  /** Toàn bộ danh mục quyền kèm trạng thái hiệu lực + nguồn từng quyền. */
  permissions: EffectivePermissionEntry[];
  groups: { module: string; group: string; total: number; effectiveCount: number; permissionCodes: string[] }[];
  effectiveCount: number;
  totalCount: number;
}

export function groupPermissions(perms: EffectivePermissionEntry[]) {
  const map = new Map<string, { module: string; group: string; total: number; effectiveCount: number; permissionCodes: string[] }>();
  for (const p of perms) {
    const g = map.get(p.module) ?? { module: p.module, group: p.module, total: 0, effectiveCount: 0, permissionCodes: [] };
    g.total += 1;
    if (p.effective) g.effectiveCount += 1;
    g.permissionCodes.push(p.code);
    map.set(p.module, g);
  }
  return [...map.values()];
}

export async function loadEffectivePermissionState(
  db: Executor,
  userId: number,
): Promise<EffectivePermissionState> {
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      manv: users.manv,
      title: users.title,
      managementPosition: users.managementPosition,
      departmentId: users.departmentId,
      departmentName: departments.name,
      active: users.active,
    })
    .from(users)
    .leftJoin(departments, eq(departments.id, users.departmentId))
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);
  if (!user) throw new NotFoundException('Không tìm thấy tài khoản');

  const roleRows = await db
    .select({ id: roles.id, code: roles.code, name: roles.name, dataScope: roles.dataScope, color: roles.color })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(userRoles.userId, userId), eq(roles.active, true)))
    .orderBy(asc(roles.priority));
  const positionRows = await db
    .select({ name: managementPositions.name })
    .from(userManagementPositions)
    .innerJoin(managementPositions, eq(managementPositions.id, userManagementPositions.managementPositionId))
    .where(eq(userManagementPositions.userId, userId))
    .orderBy(asc(managementPositions.sortOrder));
  const isSuperAdmin = roleRows.some((r) => r.code === SUPER_ADMIN_ROLE);

  const catalog = await db
    .select()
    .from(permissions)
    .orderBy(asc(permissions.module), asc(permissions.sortOrder), asc(permissions.code));

  const fromRoles = new Map<string, string[]>();
  if (!isSuperAdmin && roleRows.length) {
    const links = await db
      .select({ code: permissions.code, roleCode: roles.code })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .innerJoin(roles, eq(roles.id, rolePermissions.roleId))
      .where(inArray(rolePermissions.roleId, roleRows.map((r) => r.id)));
    for (const l of links) fromRoles.set(l.code, [...(fromRoles.get(l.code) ?? []), l.roleCode]);
  }

  const now = new Date();
  const overrideRows = await db
    .select({
      id: userPermissionOverrides.id,
      code: permissions.code,
      effect: userPermissionOverrides.effect,
      reason: userPermissionOverrides.reason,
      expiresAt: userPermissionOverrides.expiresAt,
      grantedBy: userPermissionOverrides.grantedBy,
      createdAt: userPermissionOverrides.createdAt,
      updatedAt: userPermissionOverrides.updatedAt,
    })
    .from(userPermissionOverrides)
    .innerJoin(permissions, eq(permissions.id, userPermissionOverrides.permissionId))
    .where(eq(userPermissionOverrides.userId, userId))
    .orderBy(asc(permissions.code));
  const overrides = overrideRows.map((o) => ({ ...o, expired: !!o.expiresAt && o.expiresAt <= now }));
  const overrideByCode = new Map(overrides.map((o) => [o.code, o]));

  const entries: EffectivePermissionEntry[] = catalog.map((p) => {
    const roleCodes = fromRoles.get(p.code) ?? [];
    const override = overrideByCode.get(p.code) ?? null;
    const baseEffective = isSuperAdmin || roleCodes.length > 0;
    let effective = baseEffective;
    if (!isSuperAdmin && override && !override.expired) {
      effective = override.effect === 'GRANT' ? true : false;
    }
    const sources: string[] = isSuperAdmin ? ['SUPER_ADMIN'] : [...roleCodes];
    const sourceTypes: PermissionSourceType[] = isSuperAdmin
      ? ['SUPER_ADMIN']
      : roleCodes.length
        ? ['ROLE']
        : [];
    if (!isSuperAdmin && override && !override.expired) {
      sources.push(override.effect === 'GRANT' ? 'NGOẠI LỆ CẤP' : 'NGOẠI LỆ THU HỒI');
      sourceTypes.push(override.effect === 'GRANT' ? 'GRANT_OVERRIDE' : 'DENY_OVERRIDE');
    }
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      module: p.module,
      group: p.module,
      action: p.action,
      description: p.description,
      isSystem: p.isSystem,
      sortOrder: p.sortOrder,
      baseEffective,
      effective,
      fromRoles: roleCodes,
      sources,
      sourceTypes,
      override: override
        ? {
            id: override.id,
            effect: override.effect,
            reason: override.reason,
            expiresAt: override.expiresAt,
            expired: override.expired,
            grantedBy: override.grantedBy,
          }
        : null,
    };
  });

  const rank = { OWN: 1, DEPT: 2, ALL: 3 } as const;
  const baseScope = isSuperAdmin
    ? 'ALL'
    : roleRows.reduce<keyof typeof rank>((a, r) => (rank[r.dataScope] > rank[a] ? r.dataScope : a), 'OWN');

  const deptScopeRows = await db
    .select({ departmentId: userDepartmentScopes.departmentId })
    .from(userDepartmentScopes)
    .where(eq(userDepartmentScopes.userId, userId));
  const baseDepartmentIds = [...new Set([
    ...(user.departmentId ? [user.departmentId] : []),
    ...deptScopeRows.map((r) => r.departmentId),
  ])];
  const [scopeOverrideRow] = await db
    .select()
    .from(userScopeOverrides)
    .where(eq(userScopeOverrides.userId, userId))
    .limit(1);
  const resolved = resolveEffectiveScope({
    baseScope,
    baseDepartmentIds,
    isSuperAdmin,
    override: scopeOverrideRow
      ? { scope: scopeOverrideRow.scope, departmentIds: scopeOverrideRow.departmentIds, expiresAt: scopeOverrideRow.expiresAt }
      : null,
    now,
  });
  const dataScope = resolved.dataScope;
  const deptNameIds = [...new Set([
    ...baseDepartmentIds,
    ...resolved.departmentIds,
    ...(scopeOverrideRow?.departmentIds ?? []),
  ])];
  const deptNameRows = deptNameIds.length
    ? await db.select({ id: departments.id, name: departments.name }).from(departments)
        .where(inArray(departments.id, deptNameIds))
    : [];
  const deptName = new Map(deptNameRows.map((d) => [d.id, d.name]));
  const named = (ids: number[]) => ids.map((id) => ({ id, name: deptName.get(id) ?? `#${id}` }));
  const scope = {
    baseScope,
    baseDepartmentIds,
    baseDepartments: named(baseDepartmentIds),
    effectiveScope: resolved.dataScope,
    effectiveDepartmentIds: resolved.departmentIds,
    effectiveDepartments: named(resolved.departmentIds),
    source: resolved.source,
    override: scopeOverrideRow
      ? {
          id: scopeOverrideRow.id,
          scope: scopeOverrideRow.scope,
          departmentIds: scopeOverrideRow.departmentIds ?? [],
          departments: named(scopeOverrideRow.departmentIds ?? []),
          reason: scopeOverrideRow.reason,
          expiresAt: scopeOverrideRow.expiresAt,
          expired: !!scopeOverrideRow.expiresAt && scopeOverrideRow.expiresAt <= now,
          grantedBy: scopeOverrideRow.grantedBy,
          createdAt: scopeOverrideRow.createdAt,
          updatedAt: scopeOverrideRow.updatedAt,
        }
      : null,
  };

  return {
    user: {
      ...user,
      employeeCode: user.manv,
      jobTitle: user.title,
      departmentName: user.departmentName ?? '',
      managementPosition: positionRows.map((r) => r.name).join(', ') || user.managementPosition || '',
      managementPositions: positionRows.map((r) => r.name),
    },
    roles: roleRows,
    isSuperAdmin,
    dataScope,
    scope,
    overrides,
    permissions: entries,
    groups: groupPermissions(entries),
    effectiveCount: entries.filter((p) => p.effective).length,
    totalCount: entries.length,
  };
}
