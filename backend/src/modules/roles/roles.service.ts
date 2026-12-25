/**
 * Vai trò & phân quyền (RBAC).
 *
 * - Vai trò hệ thống (isSystem) không cho xoá, chỉ sửa mô tả và tập quyền.
 * - Gán quyền cho vai trò bằng danh sách mã quyền; gán vai trò cho người dùng hàng loạt.
 * - Mọi thay đổi đều xoá cache ngữ cảnh để có hiệu lực ngay.
 */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, ilike, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import { auditLogs, departments, permissions, rolePermissions, roles, userPermissionOverrides, userRoles, userScopeOverrides, users } from '../../db/schema';
import { buildPage, type AdvancedQueryDto, type Paginated, parseFilters } from '../../common/dto/query.dto';
import { SCOPE_RANK, SUPER_ADMIN_ROLE, scopedDepartmentIds, type AccessContext } from '../../common/types/access-context';
import { pushFilters, type FilterTarget } from '../../common/filters/apply-filter';
import { CacheService } from '../../infra/cache/cache.service';
import { AuthService } from '../auth/auth.service';
import { loadEffectivePermissionState, type EffectivePermissionEntry } from './effective-permissions';
import { searchUserOptions } from '../../common/user-options';
import type { Executor } from '../../db/db.service';

export interface CreateRoleDto {
  code: string;
  name: string;
  description?: string;
  dataScope?: 'OWN' | 'DEPT' | 'ALL';
  priority?: number;
  color?: string;
  sortOrder?: number;
  active?: boolean;
  /** Mã các quyền gán kèm */
  permissionCodes?: string[];
}

export type UpdateRoleDto = Partial<CreateRoleDto>;
export function assertCanGrant(actor: AccessContext | undefined, permissionCodes: string[], dataScope?: keyof typeof SCOPE_RANK) {
  if (!actor || actor.isSuperAdmin) return;
  const owned = new Set(actor.permissions);
  const excess = permissionCodes.filter((code) => !owned.has(code));
  if (excess.length) throw new ForbiddenException(`Không thể cấp quyền vượt quyền của chính mình: ${excess.join(', ')}`);
  if (dataScope && SCOPE_RANK[dataScope] > SCOPE_RANK[actor.dataScope]) {
    throw new ForbiddenException('Không thể cấp phạm vi dữ liệu rộng hơn phạm vi của chính mình');
  }
}

/** Trường lọc nâng cao của danh sách vai trò. */
const ROLE_FILTERS: Record<string, FilterTarget> = {
  dataScope: { expr: roles.dataScope, type: 'text' },
  isSystem: { expr: roles.isSystem, type: 'bool' },
  active: { expr: roles.active, type: 'bool' },
};

@Injectable()
export class RolesService {
  constructor(
    private readonly db: DbService,
    private readonly cache: CacheService,
    private readonly auth: AuthService,
  ) {}

  async list(query: AdvancedQueryDto): Promise<Paginated<Record<string, unknown>>> {
    const where: SQL[] = [];
    if (query.q?.trim()) {
      const like = `%${query.q.trim()}%`;
      where.push(or(ilike(roles.name, like), ilike(roles.code, like), ilike(roles.description, like)) as SQL);
    }
    if (query.activeOnly) where.push(eq(roles.active, true));
    pushFilters(where, parseFilters(query.filters), ROLE_FILTERS);
    const condition = where.length ? and(...where) : undefined;

    const [countRow] = await this.db.db
      .select({ total: sql<number>`count(*)::int` })
      .from(roles)
      .where(condition);

    const rows = await this.db.db
      .select({
        id: roles.id,
        code: roles.code,
        name: roles.name,
        description: roles.description,
        dataScope: roles.dataScope,
        isSystem: roles.isSystem,
        priority: roles.priority,
        color: roles.color,
        sortOrder: roles.sortOrder,
        active: roles.active,
        createdAt: roles.createdAt,
        permissionCount: sql<number>`(
          select count(*)::int from role_permissions rp where rp.role_id = "roles"."id"
        )`,
        userCount: sql<number>`(
          select count(*)::int from user_roles ur where ur.role_id = "roles"."id"
        )`,
      })
      .from(roles)
      .where(condition)
      .orderBy(asc(roles.priority), asc(roles.sortOrder), asc(roles.name))
      .limit(query.limit)
      .offset(query.offset);

    // Với vai trò SUPER_ADMIN: số quyền = toàn bộ danh mục (ngầm định toàn quyền)
    const totalPerms = (await this.db.db.select({ total: sql<number>`count(*)::int` }).from(permissions))[0]?.total ?? 0;
    const items = rows.map((r) =>
      r.code === SUPER_ADMIN_ROLE ? { ...r, permissionCount: totalPerms } : r,
    );

    return buildPage(items, countRow?.total ?? 0, query.page, query.pageSize);
  }

  async all() {
    return this.db.db
      .select({
        id: roles.id,
        code: roles.code,
        name: roles.name,
        color: roles.color,
        dataScope: roles.dataScope,
        active: roles.active,
      })
      .from(roles)
      .where(eq(roles.active, true))
      .orderBy(asc(roles.priority), asc(roles.name));
  }

  async findOne(id: number) {
    const [role] = await this.db.db.select().from(roles).where(eq(roles.id, id)).limit(1);
    if (!role) throw new NotFoundException('Không tìm thấy vai trò');
    const perms = await this.db.db
      .select({ id: permissions.id, code: permissions.code, name: permissions.name, module: permissions.module, action: permissions.action })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(rolePermissions.roleId, id))
      .orderBy(asc(permissions.module), asc(permissions.code));
    // Chỉ tính tài khoản đang dùng: tài khoản đã xoá mềm không còn chặn việc xoá vai trò
    const members = await this.db.db
      .select({ id: users.id, username: users.username, fullName: users.fullName, title: users.title })
      .from(userRoles)
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(and(eq(userRoles.roleId, id), isNull(users.deletedAt)))
      .orderBy(asc(users.fullName));
    return { ...role, permissions: perms, members };
  }

  private async resolvePermissionIds(codes: string[]): Promise<number[]> {
    if (codes.length === 0) return [];
    const rows = await this.db.db
      .select({ id: permissions.id, code: permissions.code })
      .from(permissions)
      .where(inArray(permissions.code, codes));
    const found = new Set(rows.map((r) => r.code));
    const missing = codes.filter((c) => !found.has(c));
    if (missing.length > 0) {
      throw new BadRequestException(`Quyền không tồn tại: ${missing.join(', ')}`);
    }
    return rows.map((r) => r.id);
  }

  async create(dto: CreateRoleDto, actor?: AccessContext) {
    assertCanGrant(actor, dto.permissionCodes ?? [], dto.dataScope ?? 'OWN');
    const code = dto.code.trim().toUpperCase().replace(/\s+/g, '_');
    const dup = await this.db.db.select({ id: roles.id }).from(roles).where(eq(roles.code, code)).limit(1);
    if (dup.length > 0) throw new ConflictException(`Mã vai trò "${code}" đã tồn tại`);

    const [role] = await this.db.db
      .insert(roles)
      .values({
        code,
        name: dto.name.trim(),
        description: dto.description ?? '',
        dataScope: dto.dataScope ?? 'OWN',
        priority: dto.priority ?? 100,
        color: dto.color ?? '#0ea5e9',
        sortOrder: dto.sortOrder ?? 0,
        active: dto.active ?? true,
        isSystem: false,
      })
      .returning();

    if (dto.permissionCodes?.length) {
      const ids = await this.resolvePermissionIds(dto.permissionCodes);
      if (ids.length > 0) {
        await this.db.db
          .insert(rolePermissions)
          .values(ids.map((permissionId) => ({ roleId: role.id, permissionId })))
          .onConflictDoNothing();
      }
    }
    await this.auth.invalidateUserCache();
    return this.findOne(role.id);
  }

  async update(id: number, dto: UpdateRoleDto, actor?: AccessContext) {
    assertCanGrant(actor, dto.permissionCodes ?? [], dto.dataScope);
    const role = await this.findOne(id);
    if (role.code === SUPER_ADMIN_ROLE) {
      // Vai trò tối cao bất biến về mặt an ninh: chỉ cho chỉnh mô tả/màu hiển thị
      await this.db.db
        .update(roles)
        .set({
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.color !== undefined ? { color: dto.color } : {}),
          updatedAt: new Date(),
        })
        .where(eq(roles.id, id));
      await this.auth.invalidateUserCache();
      return this.findOne(id);
    }
    if (role.isSystem && dto.code && dto.code.toUpperCase() !== role.code) {
      throw new BadRequestException('Không thể đổi mã của vai trò hệ thống');
    }
    if (role.isSystem && dto.active === false) {
      throw new BadRequestException('Không thể vô hiệu hoá vai trò hệ thống');
    }
    await this.db.db
      .update(roles)
      .set({
        ...(dto.code ? { code: dto.code.trim().toUpperCase().replace(/\s+/g, '_') } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.dataScope !== undefined ? { dataScope: dto.dataScope } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.color !== undefined ? { color: dto.color } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
        updatedAt: new Date(),
      })
      .where(eq(roles.id, id));

    if (dto.permissionCodes) await this.setPermissions(id, dto.permissionCodes, actor);
    await this.auth.invalidateUserCache();
    return this.findOne(id);
  }

  /** Gán lại toàn bộ tập quyền của vai trò */
  async setPermissions(roleId: number, permissionCodes: string[], actor?: AccessContext) {
    assertCanGrant(actor, permissionCodes);
    const role = await this.findOne(roleId);
    if (role.code === SUPER_ADMIN_ROLE) {
      throw new BadRequestException('Vai trò Quản trị tối cao mặc định toàn quyền — không thể điều chỉnh');
    }
    const ids = await this.resolvePermissionIds(permissionCodes);
    await this.db.transaction(async (tx) => {
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (ids.length > 0) {
        await tx
          .insert(rolePermissions)
          .values(ids.map((permissionId) => ({ roleId, permissionId })))
          .onConflictDoNothing();
      }
    });
    await this.audit(actor, 'UPDATE', 'role', String(roleId), `Cập nhật tập quyền vai trò ${role.code}: ${role.permissions.length} → ${ids.length} quyền`, role.permissions.map((p) => p.code), permissionCodes);
    await this.auth.invalidateUserCache();
    return { message: `Đã cập nhật ${ids.length} quyền cho vai trò`, permissionCount: ids.length };
  }

  /** Thêm/bớt một quyền (dùng cho checkbox trên giao diện) */
  async togglePermission(roleId: number, permissionCode: string, granted: boolean, actor?: AccessContext) {
    if (granted) assertCanGrant(actor, [permissionCode]);
    const [roleRow] = await this.db.db
      .select({ code: roles.code })
      .from(roles)
      .where(eq(roles.id, roleId))
      .limit(1);
    if (roleRow?.code === SUPER_ADMIN_ROLE) {
      throw new BadRequestException('Vai trò Quản trị tối cao mặc định toàn quyền — không thể điều chỉnh');
    }
    const [perm] = await this.db.db
      .select({ id: permissions.id })
      .from(permissions)
      .where(eq(permissions.code, permissionCode))
      .limit(1);
    if (!perm) throw new NotFoundException(`Quyền "${permissionCode}" không tồn tại`);
    if (granted) {
      await this.db.db
        .insert(rolePermissions)
        .values({ roleId, permissionId: perm.id })
        .onConflictDoNothing();
    } else {
      await this.db.db
        .delete(rolePermissions)
        .where(and(eq(rolePermissions.roleId, roleId), eq(rolePermissions.permissionId, perm.id)));
    }
    await this.audit(actor, 'UPDATE', 'role', String(roleId), `${granted ? 'Thêm' : 'Bỏ'} quyền ${permissionCode} của vai trò ${roleRow?.code ?? roleId}`);
    await this.auth.invalidateUserCache();
    return { message: granted ? 'Đã thêm quyền' : 'Đã bỏ quyền' };
  }

  async remove(id: number) {
    const role = await this.findOne(id);
    if (role.isSystem) throw new BadRequestException('Không thể xoá vai trò hệ thống');
    if (role.members.length > 0) {
      throw new BadRequestException(
        `Vai trò đang gán cho ${role.members.length} người dùng — hãy gỡ trước khi xoá`,
      );
    }
    await this.db.db.delete(roles).where(eq(roles.id, id));
    await this.auth.invalidateUserCache();
    return { message: `Đã xoá vai trò ${role.name}` };
  }

  /** Gán vai trò cho danh sách người dùng */
  async assignToUsers(roleId: number, userIds: number[], granted: boolean, actor?: AccessContext) {
    const role = await this.findOne(roleId);
    if (granted) {
      if (role.code === SUPER_ADMIN_ROLE && !actor?.isSuperAdmin) throw new ForbiddenException('Chỉ Quản trị tối cao mới được gán vai trò Quản trị tối cao');
      assertCanGrant(actor, role.permissions.map((p) => p.code), role.dataScope);
      if (actor && !actor.isSuperAdmin && userIds.includes(actor.id)) throw new ForbiddenException('Không thể tự gán thêm vai trò cho chính mình — hãy nhờ người quản trị khác');
    }
    if (userIds.length === 0) return { message: 'Không có người dùng nào được chọn' };
    const existing = await this.db.db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, userIds), isNull(users.deletedAt)));
    const ids = existing.map((u) => u.id);
    if (ids.length === 0) throw new BadRequestException('Không tìm thấy người dùng hợp lệ');

    if (granted) {
      await this.db.db
        .insert(userRoles)
        .values(ids.map((userId) => ({ userId, roleId })))
        .onConflictDoNothing();
    } else {
      await this.db.db
        .delete(userRoles)
        .where(and(eq(userRoles.roleId, roleId), inArray(userRoles.userId, ids)));
    }
    await this.auth.invalidateUserCache();
    return {
      message: granted ? `Đã gán vai trò cho ${ids.length} người dùng` : `Đã gỡ vai trò khỏi ${ids.length} người dùng`,
      affected: ids.length,
    };
  }

  private async audit(actor: AccessContext | undefined, action: string, entity: string, entityId: string, description: string, before?: unknown, after?: unknown, executor: Executor = this.db.db) {
    await executor.insert(auditLogs).values({
      userId: actor?.id ?? null, username: actor?.username ?? '', fullName: actor?.fullName ?? '',
      action, module: 'ADMIN', entity, entityId, description,
      beforeData: (before ?? null) as never, afterData: (after ?? null) as never,
      departmentId: actor?.departmentId ?? null,
    }).catch(() => undefined);
  }

  /** Quyền hiệu lực cuối cùng của một tài khoản + nguồn từng quyền (vai trò/ngoại lệ), nhóm theo phân hệ. */
  async effectivePermissions(userId: number) {
    return loadEffectivePermissionState(this.db.db, userId);
  }

  /**
   * Kế hoạch sao chép quyền: đồng bộ quyền HIỆU LỰC của người đích theo người nguồn
   * bằng ngoại lệ GRANT/DENY — không đổi vai trò của người đích.
   * Quyền đích cần có mà vai trò nền chưa có => GRANT; quyền đích không được có mà
   * vai trò nền có => DENY; còn lại gỡ ngoại lệ thừa/hết hạn để trạng thái sạch.
   */
  private async permissionCopyPlan(targetUserId: number, sourceUserId: number, actor?: AccessContext) {
    if (!Number.isInteger(sourceUserId) || sourceUserId <= 0 || !Number.isInteger(targetUserId) || targetUserId <= 0) {
      throw new BadRequestException('Thiếu tài khoản nguồn (sourceUserId) hoặc tài khoản đích hợp lệ');
    }
    if (targetUserId === sourceUserId) {
      throw new BadRequestException('Không thể sao chép quyền từ chính mình sang chính mình');
    }
    const [source, target] = await Promise.all([
      loadEffectivePermissionState(this.db.db, sourceUserId),
      loadEffectivePermissionState(this.db.db, targetUserId),
    ]);
    if (source.isSuperAdmin) {
      throw new BadRequestException('Không sao chép quyền từ tài khoản Quản trị tối cao — hãy gán vai trò cụ thể thay vì dán toàn quyền');
    }
    if (target.isSuperAdmin) {
      throw new BadRequestException('Tài khoản đích là Quản trị tối cao, giữ toàn quyền ngầm — không áp ngoại lệ sao chép');
    }
    const sourceByCode = new Map(source.permissions.map((p) => [p.code, p]));
    const brief = (p: EffectivePermissionEntry) => ({
      code: p.code, name: p.name, module: p.module, group: p.group, action: p.action,
    });
    const grant: ReturnType<typeof brief>[] = [];
    const revoke: ReturnType<typeof brief>[] = [];
    const unchanged: ReturnType<typeof brief>[] = [];
    const changes: {
      code: string; name: string; module: string; action: string;
      change: 'GRANT' | 'DENY' | 'REMOVE_OVERRIDE';
      fromEffective: boolean; toEffective: boolean;
    }[] = [];
    for (const t of target.permissions) {
      const desired = sourceByCode.get(t.code)?.effective ?? false;
      if (desired && !t.effective) grant.push(brief(t));
      else if (!desired && t.effective) revoke.push(brief(t));
      else unchanged.push(brief(t));
      const needed: 'GRANT' | 'DENY' | null = desired && !t.baseEffective ? 'GRANT' : !desired && t.baseEffective ? 'DENY' : null;
      if (needed === null && t.override) {
        changes.push({ ...brief(t), change: 'REMOVE_OVERRIDE', fromEffective: t.effective, toEffective: desired });
      } else if (needed !== null && t.override?.effect !== needed) {
        changes.push({ ...brief(t), change: needed, fromEffective: t.effective, toEffective: desired });
      } else if (needed !== null && t.override?.expired) {
        changes.push({ ...brief(t), change: needed, fromEffective: t.effective, toEffective: desired });
      }
    }
    // Quy tắc hiện có: không cấp quyền vượt quyền người thao tác (GRANT ngoại lệ).
    // Áp cho mọi quyền sẽ được cấp thêm hiệu lực, kể cả gỡ DENY để vai trò nền có hiệu lực lại.
    const exceedsActorPermissions = actor && !actor.isSuperAdmin
      ? grant.map((p) => p.code).filter((code) => !actor.permissions.includes(code))
      : [];
    return {
      source: source.user,
      target: target.user,
      sourceRoles: source.roles,
      targetRoles: target.roles,
      grant,
      revoke,
      unchanged,
      changes,
      counts: {
        grant: grant.length,
        revoke: revoke.length,
        unchanged: unchanged.length,
        sourceEffective: source.effectiveCount,
        targetEffective: target.effectiveCount,
        total: target.totalCount,
      },
      exceedsActorPermissions,
      canApply: exceedsActorPermissions.length === 0,
    };
  }

  /** Xem trước diff sao chép quyền (không ghi dữ liệu). */
  async permissionCopyPreview(targetUserId: number, sourceUserId: number, actor?: AccessContext) {
    if (!Number.isInteger(sourceUserId) || sourceUserId <= 0) {
      throw new BadRequestException('Thiếu tài khoản nguồn (sourceUserId)');
    }
    return this.permissionCopyPlan(targetUserId, sourceUserId, actor);
  }

  /**
   * Áp dụng sao chép/dán quyền: ghi ngoại lệ GRANT/DENY (kèm lý do + thời hạn tuỳ chọn)
   * và audit trong cùng một giao dịch; vai trò của người đích giữ nguyên.
   */
  async applyPermissionCopy(
    targetUserId: number,
    dto: { sourceUserId: number; reason: string; expiresAt?: string | null },
    actor?: AccessContext,
  ) {
    const reason = (dto.reason ?? '').trim();
    if (reason.length < 5) throw new BadRequestException('Sao chép quyền bắt buộc ghi lý do rõ ràng');
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) {
      throw new BadRequestException('Thời hạn ngoại lệ sao chép phải ở tương lai');
    }
    const plan = await this.permissionCopyPlan(targetUserId, dto.sourceUserId, actor);
    if (plan.exceedsActorPermissions.length) {
      throw new ForbiddenException(
        `Không thể cấp quyền vượt quyền của chính mình: ${plan.exceedsActorPermissions.join(', ')}`,
      );
    }
    const targetState = await loadEffectivePermissionState(this.db.db, targetUserId);
    const permIdByCode = new Map(targetState.permissions.map((p) => [p.code, p.id]));
    const before = targetState.overrides;
    await this.db.transaction(async (tx) => {
      for (const change of plan.changes) {
        const permissionId = permIdByCode.get(change.code);
        if (!permissionId) continue;
        if (change.change === 'REMOVE_OVERRIDE') {
          await tx.delete(userPermissionOverrides).where(and(
            eq(userPermissionOverrides.userId, targetUserId),
            eq(userPermissionOverrides.permissionId, permissionId),
          ));
        } else {
          await tx.insert(userPermissionOverrides)
            .values({ userId: targetUserId, permissionId, effect: change.change, reason, expiresAt, grantedBy: actor?.id ?? null })
            .onConflictDoUpdate({
              target: [userPermissionOverrides.userId, userPermissionOverrides.permissionId],
              set: { effect: change.change, reason, expiresAt, grantedBy: actor?.id ?? null, updatedAt: new Date() },
            });
        }
      }
      // Ngoại lệ đã đúng hiệu lực cần thiết nhưng lý do/thời hạn cũ: cập nhật theo lần dán này
      // để toàn bộ ngoại lệ đồng bộ cùng một lý do/thời hạn, dễ truy vết và thu hồi.
      const changedCodes = new Set(plan.changes.map((c) => c.code));
      for (const o of targetState.overrides) {
        if (changedCodes.has(o.code) || o.expired) continue;
        await tx.update(userPermissionOverrides)
          .set({ reason, expiresAt, grantedBy: actor?.id ?? null, updatedAt: new Date() })
          .where(eq(userPermissionOverrides.id, o.id));
      }
      await this.audit(actor, 'UPDATE', 'user_permission_override', String(targetUserId),
        `Dán quyền sao chép từ ${plan.source.username} (${plan.source.fullName}) sang ${plan.target.username} (${plan.target.fullName}): ` +
        `cấp thêm ${plan.counts.grant}, thu hồi ${plan.counts.revoke}, giữ nguyên ${plan.counts.unchanged}. Lý do: ${reason}`,
        before,
        {
          sourceUserId: dto.sourceUserId, reason, expiresAt,
          grant: plan.grant.map((p) => p.code), revoke: plan.revoke.map((p) => p.code),
          changes: plan.changes,
        },
        tx);
    });
    await this.auth.invalidateUserCache(targetUserId);
    const effective = await loadEffectivePermissionState(this.db.db, targetUserId);
    return {
      message: `Đã dán quyền từ ${plan.source.fullName} sang ${plan.target.fullName}: cấp thêm ${plan.counts.grant}, thu hồi ${plan.counts.revoke}, giữ nguyên ${plan.counts.unchanged}`,
      ...plan,
      effectiveCount: effective.effectiveCount,
      totalCount: effective.totalCount,
      overrides: effective.overrides,
    };
  }

  /** Cấp/thu ngoại lệ quyền theo tài khoản — bắt buộc lý do, DENY thắng vai trò. */
  async setOverride(userId: number, dto: { permissionCode: string; effect: 'GRANT' | 'DENY'; reason: string; expiresAt?: string | null }, actor?: AccessContext) {
    const reason = (dto.reason ?? '').trim();
    if (reason.length < 5) throw new BadRequestException('Ngoại lệ quyền bắt buộc ghi lý do rõ ràng');
    if (dto.effect === 'GRANT') assertCanGrant(actor, [dto.permissionCode]);
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) throw new BadRequestException('Thời hạn ngoại lệ phải ở tương lai');
    const eff = await this.effectivePermissions(userId);
    if (eff.isSuperAdmin) throw new BadRequestException('Tài khoản Quản trị tối cao giữ toàn quyền ngầm — không áp ngoại lệ');
    const [perm] = await this.db.db.select({ id: permissions.id }).from(permissions).where(eq(permissions.code, dto.permissionCode)).limit(1);
    if (!perm) throw new NotFoundException(`Quyền "${dto.permissionCode}" không tồn tại`);
    const [before] = await this.db.db.select().from(userPermissionOverrides)
      .where(and(eq(userPermissionOverrides.userId, userId), eq(userPermissionOverrides.permissionId, perm.id))).limit(1);
    await this.db.db.insert(userPermissionOverrides)
      .values({ userId, permissionId: perm.id, effect: dto.effect, reason, expiresAt, grantedBy: actor?.id ?? null })
      .onConflictDoUpdate({ target: [userPermissionOverrides.userId, userPermissionOverrides.permissionId],
        set: { effect: dto.effect, reason, expiresAt, grantedBy: actor?.id ?? null, updatedAt: new Date() } });
    await this.audit(actor, 'UPDATE', 'user_permission_override', String(userId),
      `${dto.effect === 'GRANT' ? 'Cấp ngoại lệ' : 'Thu hồi ngoại lệ'} quyền ${dto.permissionCode} cho ${eff.user.username}: ${reason}`,
      before ?? null, { permissionCode: dto.permissionCode, effect: dto.effect, reason, expiresAt });
    await this.auth.invalidateUserCache(userId);
    return this.effectivePermissions(userId);
  }


  /**
   * Đặt ngoại lệ PHẠM VI dữ liệu cho một tài khoản (thay phạm vi nền của vai trò).
   * Chặt chẽ: lý do bắt buộc; MỞ RỘNG hơn phạm vi nền bắt buộc thời hạn tương lai;
   * người thao tác không đặt được phạm vi rộng hơn phạm vi hiệu lực của chính mình
   * (kể cả danh sách khoa khi DEPT); không áp cho Quản trị tối cao; audit trước/sau.
   * Cấp quyền chức năng (setOverride) không đụng tới phạm vi.
   */
  async setScopeOverride(
    userId: number,
    dto: { scope: 'OWN' | 'DEPT' | 'ALL'; departmentIds?: number[] | null; reason: string; expiresAt?: string | null },
    actor?: AccessContext,
  ) {
    const reason = (dto.reason ?? '').trim();
    if (reason.length < 5) throw new BadRequestException('Ngoại lệ phạm vi bắt buộc ghi lý do rõ ràng');
    if (!['OWN', 'DEPT', 'ALL'].includes(dto.scope)) throw new BadRequestException('Phạm vi không hợp lệ (OWN/DEPT/ALL)');
    const state = await this.effectivePermissions(userId);
    if (state.isSuperAdmin) throw new BadRequestException('Tài khoản Quản trị tối cao luôn toàn viện — không áp ngoại lệ phạm vi');
    const departmentIds = [...new Set((dto.departmentIds ?? []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
    if (dto.scope === 'DEPT' && departmentIds.length) {
      const rows = await this.db.db.select({ id: departments.id }).from(departments)
        .where(and(inArray(departments.id, departmentIds), isNull(departments.deletedAt)));
      if (rows.length !== departmentIds.length) throw new BadRequestException('Danh sách khoa của ngoại lệ phạm vi có khoa không tồn tại');
    }
    const baseScope = state.scope.baseScope;
    const widening =
      SCOPE_RANK[dto.scope] > SCOPE_RANK[baseScope] ||
      (dto.scope === 'DEPT' && baseScope === 'DEPT' &&
        departmentIds.some((id) => !state.scope.baseDepartmentIds.includes(id)));
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) {
      throw new BadRequestException('Thời hạn ngoại lệ phạm vi phải ở tương lai');
    }
    if (widening && !expiresAt) {
      throw new BadRequestException('Mở rộng phạm vi dữ liệu bắt buộc đặt thời hạn (hết hạn tự quay về phạm vi vai trò)');
    }
    if (actor && !actor.isSuperAdmin) {
      if (SCOPE_RANK[dto.scope] > SCOPE_RANK[actor.dataScope]) {
        throw new ForbiddenException('Không thể đặt phạm vi rộng hơn phạm vi hiệu lực của chính mình');
      }
      if (dto.scope === 'DEPT' && actor.dataScope === 'DEPT' && departmentIds.length) {
        const mine = new Set(scopedDepartmentIds(actor));
        const excess = departmentIds.filter((id) => !mine.has(id));
        if (excess.length) throw new ForbiddenException('Không thể đặt phạm vi gồm khoa ngoài phạm vi của chính mình');
      }
    }
    const [before] = await this.db.db.select().from(userScopeOverrides)
      .where(eq(userScopeOverrides.userId, userId)).limit(1);
    const values = {
      userId,
      scope: dto.scope,
      departmentIds: dto.scope === 'DEPT' ? departmentIds : [],
      reason,
      expiresAt,
      grantedBy: actor?.id ?? null,
    };
    await this.db.db.insert(userScopeOverrides).values(values)
      .onConflictDoUpdate({
        target: [userScopeOverrides.userId],
        set: { ...values, updatedAt: new Date() },
      });
    await this.audit(actor, 'UPDATE', 'user_scope_override', String(userId),
      `Đặt ngoại lệ phạm vi ${dto.scope}${dto.scope === 'DEPT' && departmentIds.length ? ` (khoa ${departmentIds.join(', ')})` : ''} cho ${state.user.username} (nền ${baseScope}): ${reason}`,
      before ?? { scope: baseScope, departmentIds: state.scope.baseDepartmentIds },
      { ...values, expiresAt });
    await this.auth.invalidateUserCache(userId);
    return this.effectivePermissions(userId);
  }

  /** Gỡ ngoại lệ phạm vi — tài khoản quay về phạm vi nền của vai trò. */
  async removeScopeOverride(userId: number, actor?: AccessContext) {
    const [before] = await this.db.db.select().from(userScopeOverrides)
      .where(eq(userScopeOverrides.userId, userId)).limit(1);
    if (!before) throw new NotFoundException('Tài khoản không có ngoại lệ phạm vi');
    await this.db.db.delete(userScopeOverrides).where(eq(userScopeOverrides.id, before.id));
    await this.audit(actor, 'DELETE', 'user_scope_override', String(userId),
      `Gỡ ngoại lệ phạm vi của tài khoản #${userId} — quay về phạm vi vai trò nền`, before, null);
    await this.auth.invalidateUserCache(userId);
    return this.effectivePermissions(userId);
  }

  async removeOverride(userId: number, permissionCode: string, actor?: AccessContext) {
    const [perm] = await this.db.db.select({ id: permissions.id }).from(permissions).where(eq(permissions.code, permissionCode)).limit(1);
    if (!perm) throw new NotFoundException(`Quyền "${permissionCode}" không tồn tại`);
    const [before] = await this.db.db.select().from(userPermissionOverrides)
      .where(and(eq(userPermissionOverrides.userId, userId), eq(userPermissionOverrides.permissionId, perm.id))).limit(1);
    if (!before) throw new NotFoundException('Tài khoản không có ngoại lệ quyền này');
    await this.db.db.delete(userPermissionOverrides).where(eq(userPermissionOverrides.id, before.id));
    await this.audit(actor, 'DELETE', 'user_permission_override', String(userId),
      `Gỡ ngoại lệ quyền ${permissionCode} của tài khoản #${userId}`, before, null);
    await this.auth.invalidateUserCache(userId);
    return this.effectivePermissions(userId);
  }

  /**
   * Danh sách tài khoản gọn cho ô chọn: tìm phía máy chủ trên toàn bộ tài khoản
   * theo tên/tài khoản/MANV/khoa/chức danh. Mặc định tối đa 500, trần 1000 —
   * không còn giới hạn cứng 50 làm mất người khi tìm.
   */
  async userOptions(q = '', limit?: number) {
    return searchUserOptions(this.db.db, q, limit);
  }

  /** Ma trận vai trò × quyền phục vụ giao diện phân quyền */
  async matrix() {
    const allRoles = await this.db.db
      .select({ id: roles.id, code: roles.code, name: roles.name, description: roles.description, color: roles.color, dataScope: roles.dataScope, isSystem: roles.isSystem, priority: roles.priority, userCount: sql<number>`(select count(*)::int from user_roles ur join users u on u.id = ur.user_id where ur.role_id = "roles"."id" and u.deleted_at is null)` })
      .from(roles)
      .where(eq(roles.active, true))
      .orderBy(asc(roles.priority));
    const links = await this.db.db
      .select({ roleCode: roles.code, permissionCode: permissions.code })
      .from(rolePermissions)
      .innerJoin(roles, eq(roles.id, rolePermissions.roleId))
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId));
    const catalog = await this.db.db
      .select()
      .from(permissions)
      .orderBy(asc(permissions.module), asc(permissions.sortOrder), asc(permissions.code));

    const granted = new Map<string, Set<string>>();
    for (const l of links) {
      const set = granted.get(l.roleCode) ?? new Set<string>();
      set.add(l.permissionCode);
      granted.set(l.roleCode, set);
    }
    return {
      roles: allRoles,
      permissions: catalog,
      granted: Object.fromEntries([...granted.entries()].map(([k, v]) => [k, [...v]])),
    };
  }

  /** Nhân bản vai trò (tiện tạo vai trò mới giống vai trò có sẵn) */
  async duplicate(id: number, newCode: string, newName?: string, actor?: AccessContext) {
    const source = await this.findOne(id);
    return this.create({
      code: newCode,
      name: newName ?? `${source.name} (bản sao)`,
      description: source.description,
      dataScope: source.dataScope,
      priority: source.priority,
      color: source.color,
      permissionCodes: source.permissions.map((p) => p.code),
    }, actor);
  }

  async deleteMany(ids: number[]) {
    let removed = 0;
    const errors: { id: number; message: string }[] = [];
    for (const id of ids) {
      try {
        await this.remove(id);
        removed++;
      } catch (err) {
        errors.push({ id, message: (err as Error).message });
      }
    }
    return { removed, errors };
  }

  async countUsersByRole() {
    return this.db.db
      .select({ roleId: userRoles.roleId, total: sql<number>`count(*)::int` })
      .from(userRoles)
      .where(and(ne(userRoles.roleId, 0), sql`1=1`))
      .groupBy(userRoles.roleId)
      .orderBy(desc(sql`count(*)`));
  }
}
