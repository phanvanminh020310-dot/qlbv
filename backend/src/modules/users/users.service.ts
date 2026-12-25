/**
 * Quản lý người dùng — tạo/sửa/xoá, gán vai trò, gán phạm vi khoa, đặt lại mật khẩu.
 * Mọi thao tác đều xoá cache quyền để có hiệu lực tức thì.
 */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { config } from '../../config/env';
import { DbService } from '../../db/db.service';
import { SettingsService } from '../settings/settings.service';
import {
  departments,
  dutyAttendanceDepartmentAssignments,
  employeeTypes,
  loginLogs,
  managementPositions,
  roles,
  userDepartmentScopes,
  userManagementPositions,
  userRoles,
  users,
} from '../../db/schema';
import { buildPage, type Paginated, parseFilters } from '../../common/dto/query.dto';
import { SUPER_ADMIN_ROLE, type AccessContext } from '../../common/types/access-context';
import { AuthService } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { DUTY_STAFF_ROLE_CODE, isDoctorTitle } from './duty-staff-role';
import { escapeLike, searchUserOptions, unaccentIlike } from '../../common/user-options';
import { loadEffectivePermissionState } from '../roles/effective-permissions';
import { bangkokToday } from '../duty/duty-rules';
import type {
  CreateUserDto,
  ResetPasswordDto,
  SetDepartmentScopesDto,
  SetRolesDto,
  UpdateUserDto,
  UserQueryDto,
} from './dto/user.dto';

/** Tên loại nhân viên của người dùng (trống nếu chưa khai báo) — biểu thức dùng chung cho chọn/lọc/sắp xếp. */
const employeeTypeNameExpr = sql<string>`coalesce((select et.name from employee_types et where et.id = "users"."employee_type_id"), '')`;
/**
 * Ngày bắt đầu làm việc suy từ mốc khoa đầu tiên của lịch sử chấm công.
 * Mốc nền 1900-01-01 của nhân viên cũ coi như chưa khai (null) để giữ nguyên
 * hành vi tính cả tháng như trước; không thêm cột vào bảng users vốn liên kết
 * rất nhiều bảng khác.
 */
const workStartDateExpr = sql<string | null>`(select nullif(min(a.effective_from), date '1900-01-01')::text from duty_attendance_department_assignments a where a.user_id = "users"."id")`;

const DEFAULT_RESET_PASSWORD = '1'; // Mật khẩu mặc định khi tạo/đặt lại tài khoản mà không nhập mật khẩu

import { pushFilters, type FilterTarget } from '../../common/filters/apply-filter';
import {
  assertFilterColumn,
  columnFilterConditions,
  distinctFilterValues,
  prepareFilterValuesListQuery,
  stripConvertedFilters,
  type FilterValuesQuery,
} from '../../common/excel-column-filter';
/** Trường lọc nâng cao của danh sách người dùng. */
const USER_FILTERS: Record<string, FilterTarget> = {
  manv: { expr: users.manv, type: 'text' },
  username: { expr: users.username, type: 'text' },
  fullName: { expr: users.fullName, type: 'text' },
  title: { expr: users.title, type: 'text' },
  managementPosition: { expr: users.managementPosition, type: 'text' },
  employeeTypeName: { expr: employeeTypeNameExpr, type: 'text' },
  active: { expr: users.active, type: 'bool' },
};

/** Các cột cho phép sắp xếp ở danh sách người dùng (chống SQL injection qua tên trường) */
const USER_SORTABLE = {
  id: users.id,
  manv: users.manv,
  username: users.username,
  fullName: users.fullName,
  title: users.title,
  managementPosition: users.managementPosition,
  employeeTypeName: employeeTypeNameExpr,
  email: users.email,
  phone: users.phone,
  departmentName: departments.name,
  active: users.active,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
} as const;

/** Thứ tự: mặc định = đang dùng trước + tên; có yêu cầu thì theo cột, kèm tiebreak ổn định */
function userOrderBy(query: { sortBy?: string; sortDir?: 'asc' | 'desc' }) {
  const col = USER_SORTABLE[(query.sortBy ?? '') as keyof typeof USER_SORTABLE];
  if (!col) return [desc(users.active), asc(users.fullName)];
  const dir = query.sortDir === 'desc' ? desc : asc;
  return [dir(col), asc(users.id)];
}

@Injectable()
export class UsersService {
  constructor(
    private readonly db: DbService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  /** Danh sách trắng cột lọc Excel của người dùng (dùng chung list + filter-values). */
  private userExprs(): Record<string, unknown> {
    return {
      id: users.id,
      manv: users.manv, username: users.username, fullName: users.fullName, title: users.title,
      // Cột Vai trò hiển thị danh sách tên vai trò gộp — giá trị phân biệt là chuỗi gộp đó.
      roles: sql`coalesce((select string_agg(r.name, '; ' order by r.priority)
        from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = "users"."id"), '')`,
      jobTitle: users.title, managementPosition: users.managementPosition,
      employeeTypeName: employeeTypeNameExpr, email: users.email, phone: users.phone,
      departmentName: sql`(select name from departments d2 where d2.id = "users"."department_id")`,
      active: users.active, lastLoginAt: users.lastLoginAt, createdAt: users.createdAt,
    };
  }

  /** Điều kiện danh sách người dùng — list/filter-values dùng chung. */
  private listWhere(query: UserQueryDto): SQL[] {
    const where: SQL[] = [];
    if (!query.includeDeleted) where.push(isNull(users.deletedAt));
    if (query.activeOnly) where.push(eq(users.active, true));
    if (query.active !== undefined) where.push(eq(users.active, query.active));
    if (query.departmentId !== undefined) where.push(eq(users.departmentId, query.departmentId));
    if (query.departmentIds?.length) {
      where.push(inArray(users.departmentId, query.departmentIds.map(Number)));
    }
    // Chức danh chuyên môn: users.title lưu TÊN chức danh, danh mục job_titles là nguồn chọn.
    // Lọc theo id/mã/tên đều đối chiếu tên không phân biệt hoa/thường, phía máy chủ.
    if (query.jobTitleId !== undefined) {
      where.push(sql`lower(btrim("users"."title")) = (select lower(btrim(jt.name)) from job_titles jt where jt.id = ${query.jobTitleId})`);
    }
    const jobTitleKeyword = (query.jobTitle ?? query.title)?.trim();
    if (jobTitleKeyword) {
      where.push(sql`(
        lower(btrim("users"."title")) = lower(${jobTitleKeyword})
        or lower(btrim("users"."title")) = (
          select lower(btrim(jt.name)) from job_titles jt
          where lower(jt.code) = lower(${jobTitleKeyword}) or lower(btrim(jt.name)) = lower(${jobTitleKeyword})
          limit 1
        )
      )`);
    }
    // Chức vụ quản lý/kiêm nhiệm: bảng nối user_management_positions (một người nhiều chức vụ).
    const managementPositionIds = [
      ...(query.managementPositionId !== undefined ? [query.managementPositionId] : []),
      ...(query.managementPositionIds ?? []),
    ];
    if (managementPositionIds.length) {
      const sub = this.db.db
        .select({ userId: userManagementPositions.userId })
        .from(userManagementPositions)
        .where(inArray(userManagementPositions.managementPositionId, managementPositionIds));
      where.push(inArray(users.id, sub));
    }
    if (query.q?.trim()) {
      const like = `%${escapeLike(query.q.trim())}%`;
      where.push(
        or(
          ilike(users.fullName, like),
          unaccentIlike(users.fullName, query.q),
          ilike(users.manv, like),
          ilike(users.username, like),
          ilike(users.title, like),
          ilike(users.managementPosition, like),
          ilike(employeeTypeNameExpr, like),
          ilike(users.email, like),
          ilike(users.phone, like),
          sql`exists (select 1 from departments d where d.id = "users"."department_id" and d.name ilike ${like})`,
          sql`exists (select 1 from departments d where d.id = "users"."department_id" and ${unaccentIlike(sql.raw('d.name'), query.q)})`,
        ) as SQL,
      );
    }
    pushFilters(where, parseFilters(stripConvertedFilters(query.filters, (query as any).colFilters)), USER_FILTERS);
    where.push(...columnFilterConditions((query as any).colFilters, this.userExprs()));

    if (query.roleCode) {
      const sub = this.db.db
        .select({ userId: userRoles.userId })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(eq(roles.code, query.roleCode));
      where.push(inArray(users.id, sub));
    }

    return where;
  }

  /** Giá trị phân biệt cho popup lọc cột người dùng. */
  async filterValues(query: FilterValuesQuery) {
    const { column, valueQ, offset, limit, listQuery } = prepareFilterValuesListQuery(query, {
      active: ['active', 'activeOnly'],
      departmentName: ['departmentId', 'departmentIds'],
      title: ['jobTitleId', 'jobTitle', 'title'],
      jobTitle: ['jobTitleId', 'jobTitle', 'title'],
      managementPosition: ['managementPositionId', 'managementPositionIds'],
    });
    const expr = assertFilterColumn(column, this.userExprs());
    // Query thô từ URL: ép kiểu như DTO của danh sách (số/boolean/danh sách dạng chuỗi).
    const asBool = (v: unknown) => (v === undefined ? undefined : v === true || v === 'true' || v === '1');
    const asNum = (v: unknown) => (v === undefined || v === '' ? undefined : Number(v));
    const asNumList = (v: unknown) => (v === undefined || v === '' ? undefined
      : (Array.isArray(v) ? v : String(v).split(',')).map(Number).filter((n) => Number.isInteger(n) && n > 0));
    const dto = {
      ...listQuery,
      departmentId: asNum(listQuery.departmentId),
      departmentIds: Array.isArray(listQuery.departmentIds) ? listQuery.departmentIds
        : listQuery.departmentIds ? String(listQuery.departmentIds).split(',') : undefined,
      jobTitleId: asNum(listQuery.jobTitleId),
      managementPositionId: asNum(listQuery.managementPositionId),
      managementPositionIds: asNumList(listQuery.managementPositionIds),
      active: asBool(listQuery.active), activeOnly: asBool(listQuery.activeOnly),
      includeDeleted: asBool(listQuery.includeDeleted),
    } as unknown as UserQueryDto;
    const labels = column === 'active' ? { true: 'Đang làm việc', false: 'Đã nghỉ' } : undefined;
    return distinctFilterValues(this.db.db, users, expr, this.listWhere(dto), { valueQ, offset, limit, labels });
  }

  async list(query: UserQueryDto): Promise<Paginated<Record<string, unknown>>> {
    const condition = and(...this.listWhere(query));

    const [countRow] = await this.db.db
      .select({ total: sql<number>`count(*)::int` })
      .from(users)
      .where(condition);

    const rows = await this.db.db
      .select({
        id: users.id,
        manv: users.manv,
        username: users.username,
        fullName: users.fullName,
        title: users.title,
        jobTitle: users.title,
        jobTitleId: sql<number | null>`(select jt.id from job_titles jt where lower(btrim(jt.name)) = lower(btrim("users"."title")) limit 1)`,
        employeeCode: users.manv,
        managementPosition: users.managementPosition,
        employeeTypeId: users.employeeTypeId,
        employeeTypeName: employeeTypeNameExpr,
        email: users.email,
        phone: users.phone,
        departmentId: users.departmentId,
        departmentName: departments.name,
        workStartDate: workStartDateExpr,
        active: users.active,
        mustChangePassword: users.mustChangePassword,
        twoFactorEnabled: users.twoFactorEnabled,
        lastLoginAt: users.lastLoginAt,
        lockedUntil: users.lockedUntil,
        failedLoginCount: users.failedLoginCount,
        note: users.note,
        createdAt: users.createdAt,
        roles: sql<string>`coalesce((
          select string_agg(r.name || '|' || r.code || '|' || r.color, ';;' order by r.priority)
          from user_roles ur join roles r on r.id = ur.role_id
          where ur.user_id = ${users.id}
        ), '')`,
      })
      .from(users)
      .leftJoin(departments, eq(departments.id, users.departmentId))
      .where(condition)
      .orderBy(...userOrderBy(query))
      .limit(query.limit)
      .offset(query.offset);

    const managementRows = rows.length
      ? await this.db.db
        .select({ userId: userManagementPositions.userId, id: managementPositions.id, code: managementPositions.code, name: managementPositions.name, sortOrder: managementPositions.sortOrder })
        .from(userManagementPositions)
        .innerJoin(managementPositions, eq(managementPositions.id, userManagementPositions.managementPositionId))
        .where(inArray(userManagementPositions.userId, rows.map((row) => row.id)))
        .orderBy(asc(userManagementPositions.userId), asc(managementPositions.sortOrder), asc(managementPositions.name))
      : [];
    const managementByUser = new Map<number, Array<{ id: number; code: string; name: string; sortOrder: number }>>();
    for (const position of managementRows) {
      managementByUser.set(position.userId, [...(managementByUser.get(position.userId) ?? []), { id: position.id, code: position.code, name: position.name, sortOrder: position.sortOrder }]);
    }

    const items = rows.map((r) => {
      const roleList = r.roles
        ? r.roles.split(';;').map((chunk) => {
            const [name = '', code = '', color = '#0ea5e9'] = chunk.split('|');
            return { name, code, color };
          })
        : [];
      const { roles: _raw, ...rest } = r;
      const managementPositions = managementByUser.get(r.id) ?? [];
      return {
        ...rest,
        managementPosition: managementPositions.map((position) => position.name).join('; ') || r.managementPosition,
        managementPositionIds: managementPositions.map((position) => position.id),
        managementPositions,
        roles: roleList,
      };
    });

    return buildPage(items, countRow?.total ?? 0, query.page, query.pageSize);
  }

  /**
   * Tìm tài khoản gọn cho ô chọn (Quyền theo tài khoản, sao chép quyền):
   * tìm phía máy chủ trên toàn bộ tài khoản theo tên/tài khoản/MANV/khoa/chức danh.
   * Mặc định tối đa 500, trần 1000 — không giới hạn cứng 50.
   */
  async options(q = '', limit?: number) {
    return searchUserOptions(this.db.db, q, limit);
  }

  async findOne(id: number) {
    const [user] = await this.db.db
      .select({
        id: users.id,
        manv: users.manv,
        username: users.username,
        fullName: users.fullName,
        title: users.title,
        managementPosition: users.managementPosition,
        employeeTypeId: users.employeeTypeId,
        employeeTypeName: employeeTypeNameExpr,
        email: users.email,
        phone: users.phone,
        avatar: users.avatar,
        signatureImage: users.signatureImage,
        departmentId: users.departmentId,
        departmentName: departments.name,
        workStartDate: workStartDateExpr,
        active: users.active,
        mustChangePassword: users.mustChangePassword,
        twoFactorEnabled: users.twoFactorEnabled,
        lastLoginAt: users.lastLoginAt,
        lockedUntil: users.lockedUntil,
        note: users.note,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .leftJoin(departments, eq(departments.id, users.departmentId))
      .where(eq(users.id, id))
      .limit(1);
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');

    const userRoleList = await this.db.db
      .select({ id: roles.id, code: roles.code, name: roles.name, color: roles.color, dataScope: roles.dataScope })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(userRoles.userId, id));

    const scopes = await this.db.db
      .select({ id: departments.id, code: departments.code, name: departments.name })
      .from(userDepartmentScopes)
      .innerJoin(departments, eq(departments.id, userDepartmentScopes.departmentId))
      .where(eq(userDepartmentScopes.userId, id));

    const recentLogins = await this.db.db
      .select({
        success: loginLogs.success,
        ip: loginLogs.ip,
        userAgent: loginLogs.userAgent,
        reason: loginLogs.reason,
        createdAt: loginLogs.createdAt,
      })
      .from(loginLogs)
      .where(eq(loginLogs.userId, id))
      .orderBy(desc(loginLogs.createdAt))
      .limit(10);

    const managementPositionList = await this.db.db
      .select({ id: managementPositions.id, code: managementPositions.code, name: managementPositions.name, sortOrder: managementPositions.sortOrder })
      .from(userManagementPositions)
      .innerJoin(managementPositions, eq(managementPositions.id, userManagementPositions.managementPositionId))
      .where(eq(userManagementPositions.userId, id))
      .orderBy(asc(managementPositions.sortOrder), asc(managementPositions.name));

    return {
      ...user,
      managementPosition: managementPositionList.map((position) => position.name).join('; ') || user.managementPosition,
      managementPositionIds: managementPositionList.map((position) => position.id),
      managementPositions: managementPositionList,
      roles: userRoleList,
      departmentScopes: scopes,
      recentLogins,
    };
  }

  private async resolveRoleIds(codes: string[]): Promise<number[]> {
    if (codes.length === 0) return [];
    const rows = await this.db.db
      .select({ id: roles.id, code: roles.code })
      .from(roles)
      .where(inArray(roles.code, codes));
    const found = new Set(rows.map((r) => r.code));
    const missing = codes.filter((c) => !found.has(c));
    if (missing.length > 0) throw new BadRequestException(`Vai trò không tồn tại: ${missing.join(', ')}`);
    return rows.map((r) => r.id);
  }

  /** Nhận tệp/API cũ có một chuỗi; dấu chấm phẩy, xuống dòng hoặc dấu phẩy biểu diễn nhiều chức vụ. */
  private splitLegacyManagementPositions(value: string | undefined): string[] {
    return [...new Map(
      String(value ?? '')
        .split(/[;,\n]+/)
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => [item.toLocaleLowerCase('vi-VN'), item] as const),
    ).values()];
  }

  /** Tạo danh mục còn thiếu cho API/import cũ, rồi trả về ID theo thứ tự danh mục. */
  private async positionIdsFromLegacyNames(tx: any, names: string[]): Promise<number[]> {
    if (!names.length) return [];
    const existing = await tx
      .select({ id: managementPositions.id, code: managementPositions.code, name: managementPositions.name, sortOrder: managementPositions.sortOrder })
      .from(managementPositions);
    type ManagementPositionRow = { id: number; code: string; name: string; sortOrder: number };
    const byName = new Map<string, ManagementPositionRow>(existing.map((position: ManagementPositionRow) => [position.name.toLocaleLowerCase('vi-VN').trim(), position]));
    const codes = new Set(existing.map((position: ManagementPositionRow) => position.code.toUpperCase()));
    let sortOrder = Math.max(0, ...existing.map((position: ManagementPositionRow) => position.sortOrder));
    let sequence = existing.length;
    for (const name of names) {
      if (byName.has(name.toLocaleLowerCase('vi-VN'))) continue;
      let code: string;
      do code = `CV${String(++sequence).padStart(3, '0')}`;
      while (codes.has(code));
      codes.add(code);
      const [created] = await tx
        .insert(managementPositions)
        .values({ code, name, sortOrder: ++sortOrder })
        .returning({ id: managementPositions.id, code: managementPositions.code, name: managementPositions.name, sortOrder: managementPositions.sortOrder });
      if (created) byName.set(name.toLocaleLowerCase('vi-VN'), created as ManagementPositionRow);
    }
    return names.map((name) => byName.get(name.toLocaleLowerCase('vi-VN'))?.id).filter((id): id is number => id !== undefined);
  }

  /** Ghi bảng nối chuẩn, đồng thời đồng bộ chuỗi tương thích users.management_position. */
  private async syncManagementPositions(tx: any, userId: number, positionIds?: number[], legacyValue?: string): Promise<void> {
    if (positionIds === undefined && legacyValue === undefined) return;
    const ids = positionIds !== undefined
      ? [...new Set(positionIds.map(Number).filter(Number.isInteger))]
      : await this.positionIdsFromLegacyNames(tx, this.splitLegacyManagementPositions(legacyValue));
    const selected = ids.length
      ? await tx.select({ id: managementPositions.id, name: managementPositions.name, sortOrder: managementPositions.sortOrder }).from(managementPositions).where(inArray(managementPositions.id, ids)).orderBy(asc(managementPositions.sortOrder), asc(managementPositions.name))
      : [];
    if (selected.length !== ids.length) throw new BadRequestException('Có chức vụ không tồn tại hoặc đã bị xoá');
    await tx.delete(userManagementPositions).where(eq(userManagementPositions.userId, userId));
    if (selected.length) {
      await tx.insert(userManagementPositions).values(selected.map((position: { id: number }) => ({ userId, managementPositionId: position.id })));
    }
    await tx.update(users).set({ managementPosition: selected.map((position: { name: string }) => position.name).join('; '), updatedAt: new Date() }).where(eq(users.id, userId));
  }

  async create(dto: CreateUserDto, actor: AccessContext) {
    const roleCodes = [...new Set([...(dto.roleCodes ?? []), ...(isDoctorTitle(dto.title) ? [DUTY_STAFF_ROLE_CODE] : [])])];
    // Chặn leo thang: người tạo tài khoản có vai SUPER_ADMIN chỉ khi chính họ là SUPER_ADMIN
    if (!actor.isSuperAdmin && roleCodes.includes(SUPER_ADMIN_ROLE)) {
      throw new ForbiddenException('Chỉ Quản trị tối cao mới tạo được tài khoản có vai trò Quản trị tối cao');
    }
    const username = dto.username.trim().toLowerCase();
    const manv = dto.manv.trim();
    const dup = await this.db.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, username), isNull(users.deletedAt)))
      .limit(1);
    if (dup.length > 0) throw new ConflictException(`Tên đăng nhập "${username}" đã tồn tại`);

    // Độ dài mật khẩu tối thiểu theo cấu hình hệ thống (DTO chỉ chặn chuỗi rỗng)
    if (dto.password !== undefined) {
      const minLen = await this.settings.passwordMinLength();
      if (dto.password.length < minLen) {
        throw new BadRequestException(`Mật khẩu phải có ít nhất ${minLen} ký tự`);
      }
    }

    const password = dto.password ?? DEFAULT_RESET_PASSWORD;
    const [created] = await this.db.db
      .insert(users)
      .values({
        manv,
        username,
        passwordHash: await this.auth.hashPassword(password),
        fullName: dto.fullName.trim(),
        title: dto.title ?? '',
        managementPosition: dto.managementPosition ?? '',
        employeeTypeId: await this.resolveEmployeeType(dto.employeeTypeId),
        email: dto.email ?? '',
        phone: dto.phone ?? '',
        departmentId: dto.departmentId ?? null,
        mustChangePassword: dto.mustChangePassword ?? true,
        note: dto.note ?? '',
        active: dto.active ?? true,
      })
      .returning();

    if (dto.managementPositionIds !== undefined || dto.managementPosition !== undefined) {
      await this.db.db.transaction((tx) => this.syncManagementPositions(tx, created.id, dto.managementPositionIds, dto.managementPosition));
    }

    if (roleCodes.length) {
      const ids = await this.resolveRoleIds(roleCodes);
      if (ids.length > 0) {
        await this.db.db
          .insert(userRoles)
          .values(ids.map((roleId) => ({ userId: created.id, roleId })))
          .onConflictDoNothing();
      }
    }
    if (dto.departmentScopeIds?.length) {
      await this.db.db
        .insert(userDepartmentScopes)
        .values(dto.departmentScopeIds.map((departmentId) => ({ userId: created.id, departmentId })))
        .onConflictDoNothing();
    }
    if (created.departmentId) {
      await this.db.db
        .insert(dutyAttendanceDepartmentAssignments)
        .values({ userId: created.id, departmentId: created.departmentId, effectiveFrom: dto.workStartDate ?? dto.departmentEffectiveFrom ?? bangkokToday(), createdBy: actor.id })
        .onConflictDoNothing();
    }

    await this.auth.invalidateUserCache(created.id);
    return { ...(await this.findOne(created.id)), initialPassword: dto.password ? undefined : password };
  }

  async update(id: number, dto: UpdateUserDto, actor: AccessContext) {
    // Tài khoản có vai SUPER_ADMIN (kể cả admin gốc) chỉ SUPER_ADMIN khác mới được sửa
    await this.assertCanTouchTarget(id, actor);
    const current = await this.findOne(id);

    if (dto.username && dto.username.toLowerCase() !== current.username) {
      const dup = await this.db.db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.username, dto.username.toLowerCase()), ne(users.id, id), isNull(users.deletedAt)))
        .limit(1);
      if (dup.length > 0) throw new ConflictException(`Tên đăng nhập "${dto.username}" đã tồn tại`);
    }

    const nextDepartmentId = dto.departmentId !== undefined ? dto.departmentId ?? null : current.departmentId;
    const changingDepartment = dto.departmentId !== undefined && nextDepartmentId !== current.departmentId;
    const effectiveFrom = dto.departmentEffectiveFrom ?? bangkokToday();
    if (dto.departmentEffectiveFrom && !/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(dto.departmentEffectiveFrom)) {
      throw new BadRequestException('Ngày hiệu lực chuyển khoa không hợp lệ');
    }
    if (dto.workStartDate && !/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(dto.workStartDate)) {
      throw new BadRequestException('Ngày bắt đầu làm việc không hợp lệ');
    }
    await this.db.transaction(async (tx) => {
      // Khai/sửa ngày bắt đầu làm việc = dời mốc khoa đầu tiên. Chỉ mốc đầu tiên
      // thay đổi; các mốc chuyển khoa sau và dữ liệu chấm công cũ giữ nguyên.
      if (dto.workStartDate) {
        const history = await tx
          .select({ id: dutyAttendanceDepartmentAssignments.id, effectiveFrom: dutyAttendanceDepartmentAssignments.effectiveFrom })
          .from(dutyAttendanceDepartmentAssignments)
          .where(eq(dutyAttendanceDepartmentAssignments.userId, id))
          .orderBy(asc(dutyAttendanceDepartmentAssignments.effectiveFrom));
        const first = history[0];
        const second = history[1];
        if (second && dto.workStartDate >= second.effectiveFrom) {
          throw new BadRequestException('Ngày bắt đầu làm việc phải trước ngày chuyển khoa đầu tiên trong lịch sử');
        }
        if (!first) {
          const startDepartmentId = current.departmentId ?? nextDepartmentId;
          if (startDepartmentId) {
            await tx.insert(dutyAttendanceDepartmentAssignments).values({ userId: id, departmentId: startDepartmentId, effectiveFrom: dto.workStartDate, createdBy: actor.id });
          }
        } else if (first.effectiveFrom !== dto.workStartDate) {
          await tx.update(dutyAttendanceDepartmentAssignments)
            .set({ effectiveFrom: dto.workStartDate })
            .where(eq(dutyAttendanceDepartmentAssignments.id, first.id));
        }
      }
      // Chỉ ghi một mốc lịch sử khi thực sự chuyển khoa. Không cập nhật/di chuyển
      // duty_attendance_entries cũ: chúng luôn giữ khoa lúc đã chấm công.
      if (changingDepartment && nextDepartmentId) {
        // Người được nhập từ tệp cũ có thể chưa có mốc. Tạo mốc nền tương thích
        // trước khi ghi chuyển khoa đầu tiên, giống backfill migration và không sửa dữ liệu ngày.
        const [firstAssignment] = await tx
          .select({ id: dutyAttendanceDepartmentAssignments.id })
          .from(dutyAttendanceDepartmentAssignments)
          .where(eq(dutyAttendanceDepartmentAssignments.userId, id))
          .orderBy(asc(dutyAttendanceDepartmentAssignments.effectiveFrom))
          .limit(1);
        if (!firstAssignment && current.departmentId) {
          await tx.insert(dutyAttendanceDepartmentAssignments).values({ userId: id, departmentId: current.departmentId, effectiveFrom: '1900-01-01', createdBy: actor.id });
        }
        const [sameDate] = await tx
          .select({ departmentId: dutyAttendanceDepartmentAssignments.departmentId })
          .from(dutyAttendanceDepartmentAssignments)
          .where(and(eq(dutyAttendanceDepartmentAssignments.userId, id), eq(dutyAttendanceDepartmentAssignments.effectiveFrom, effectiveFrom)))
          .limit(1);
        if (sameDate && sameDate.departmentId !== nextDepartmentId) {
          throw new ConflictException('Ngày hiệu lực này đã có một mốc chuyển khoa khác; không thể ghi đè lịch sử chấm công');
        }
        if (!sameDate) {
          await tx.insert(dutyAttendanceDepartmentAssignments).values({ userId: id, departmentId: nextDepartmentId, effectiveFrom, createdBy: actor.id });
        }
      }
      await tx
        .update(users)
        .set({
          ...(dto.manv !== undefined ? { manv: dto.manv.trim() } : {}),
          ...(dto.username !== undefined ? { username: dto.username.trim().toLowerCase() } : {}),
          ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.employeeTypeId !== undefined ? { employeeTypeId: await this.resolveEmployeeType(dto.employeeTypeId, tx) } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId ?? null } : {}),
          ...(dto.note !== undefined ? { note: dto.note } : {}),
          ...(dto.active !== undefined ? { active: dto.active } : {}),
          ...(dto.mustChangePassword !== undefined ? { mustChangePassword: dto.mustChangePassword } : {}),
          ...(dto.password ? { passwordHash: await this.auth.hashPassword(dto.password) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, id));
      if (dto.managementPositionIds !== undefined || dto.managementPosition !== undefined) {
        await this.syncManagementPositions(tx, id, dto.managementPositionIds, dto.managementPosition);
      }
    });

    if (dto.roleCodes && !actor.isSuperAdmin && !actor.permissions.includes('user.assign-role')) throw new ForbiddenException('Thiếu quyền gán vai trò');
    if (dto.roleCodes) await this.setRoles(id, { roleCodes: dto.roleCodes, replace: true }, actor);
    else await this.assignDutyStaffRoleIfDoctor(id, dto.title ?? current.title);
    if (dto.departmentScopeIds) await this.setDepartmentScopes(id, { departmentIds: dto.departmentScopeIds }, actor);

    await this.auth.invalidateUserCache(id);
    if (dto.password) await this.auth.revokeAllSessions(id);
    return this.findOne(id);
  }


  /** Bác sĩ luôn được bổ sung vai trò xem lịch trực; không tự gỡ vai trò khác. */
  /** Kiểm tra loại nhân viên được chọn có trong danh mục; null/0 = bỏ trống. */
  private async resolveEmployeeType(id: number | null | undefined, executor: Pick<DbService['db'], 'select'> = this.db.db): Promise<number | null> {
    if (id === undefined || id === null || !Number(id)) return null;
    const [row] = await executor.select({ id: employeeTypes.id }).from(employeeTypes).where(eq(employeeTypes.id, Number(id))).limit(1);
    if (!row) throw new BadRequestException('Loại nhân viên không tồn tại trong danh mục');
    return row.id;
  }

  private async assignDutyStaffRoleIfDoctor(userId: number, title: string | null | undefined): Promise<void> {
    if (!isDoctorTitle(title)) return;
    const [role] = await this.db.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.code, DUTY_STAFF_ROLE_CODE))
      .limit(1);
    if (!role) return;
    await this.db.db
      .insert(userRoles)
      .values({ userId, roleId: role.id })
      .onConflictDoNothing();
  }

  /** Xoá mềm — giữ lại lịch sử thao tác của người dùng */

  /** Chặn can thiệp vào tài khoản Quản trị tối cao trừ khi người thao tác cũng là tối cao */
  private async assertCanTouchTarget(id: number, actor?: AccessContext): Promise<void> {
    const targetRoles = await this.db.db
      .select({ code: roles.code })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(userRoles.userId, id));
    const targetisSuper = targetRoles.some((r) => r.code === SUPER_ADMIN_ROLE);
    if (targetisSuper && !(actor?.isSuperAdmin)) {
      throw new ForbiddenException('Chỉ Quản trị tối cao mới được thao tác trên tài khoản Quản trị tối cao');
    }
  }
  async remove(id: number, actor?: AccessContext) {
    const user = await this.findOne(id);
    if (user.username === config.seed.adminUser) {
      throw new ForbiddenException('Không thể xoá tài khoản quản trị gốc');
    }
    if (actor && actor.id === id) {
      throw new BadRequestException('Không thể tự xoá tài khoản đang đăng nhập');
    }
    await this.assertCanTouchTarget(id, actor);
    await this.db.db
      .update(users)
      .set({ active: false, deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, id));
    await this.auth.revokeAllSessions(id);
    await this.auth.invalidateUserCache(id);
    return { message: `Đã xoá người dùng ${user.fullName}` };
  }

  async restore(id: number) {
    const [target] = await this.db.db
      .select({ username: users.username })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    // Tài khoản khác đang hoạt động mà chiếm tên đăng nhập thì không phục hồi được —
    // khoá partial unique ở DB sẽ từ chối lẻ lỗi thô, nên báo rõ ngay từ tầng service
    const [clash] = await this.db.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, target?.username ?? ''), ne(users.id, id), isNull(users.deletedAt)))
      .limit(1);
    if (clash) {
      throw new ConflictException(`Tên đăng nhập "${target?.username ?? ''}" đang thuộc một tài khoản hoạt động khác — sửa tên trước khi phục hồi`);
    }
    await this.db.db
      .update(users)
      .set({ active: true, deletedAt: null, updatedAt: new Date() })
      .where(eq(users.id, id));
    await this.auth.invalidateUserCache(id);
    return this.findOne(id);
  }

  async toggleActive(id: number, active: boolean, actor?: AccessContext) {
    const [u] = await this.db.db
      .select({ username: users.username })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!active && u?.username === config.seed.adminUser) {
      throw new ForbiddenException('Không thể vô hiệu hoá tài khoản quản trị gốc');
    }
    if (!active && actor && actor.id === id) {
      throw new BadRequestException('Không thể tự vô hiệu hoá tài khoản đang đăng nhập');
    }
    if (!active) await this.assertCanTouchTarget(id, actor);
    await this.db.db
      .update(users)
      .set({ active, updatedAt: new Date() })
      .where(eq(users.id, id));
    if (!active) await this.auth.revokeAllSessions(id);
    await this.auth.invalidateUserCache(id);
    return { message: active ? 'Đã kích hoạt tài khoản' : 'Đã vô hiệu hoá tài khoản' };
  }

  /** Đặt lại mật khẩu (quản trị thực hiện) */
  async resetPassword(id: number, dto: ResetPasswordDto, actor?: AccessContext) {
    if (actor && actor.id === id) {
      throw new BadRequestException('Hãy đổi mật khẩu của chính mình ở trang Tài khoản');
    }
    await this.assertCanTouchTarget(id, actor);
    if (dto.newPassword !== undefined) {
      const minLen = await this.settings.passwordMinLength();
      if (dto.newPassword.length < minLen) {
        throw new BadRequestException(`Mật khẩu phải có ít nhất ${minLen} ký tự`);
      }
    }
    const newPassword = dto.newPassword ?? DEFAULT_RESET_PASSWORD;
    await this.db.db
      .update(users)
      .set({
        passwordHash: await this.auth.hashPassword(newPassword),
        mustChangePassword: dto.forceChange ?? true,
        failedLoginCount: 0,
        lockedUntil: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id));
    await this.auth.revokeAllSessions(id);
    return {
      message: 'Đã đặt lại mật khẩu',
      temporaryPassword: dto.newPassword ? undefined : newPassword,
    };
  }

  async unlock(id: number) {
    await this.db.db
      .update(users)
      .set({ lockedUntil: null, failedLoginCount: 0, updatedAt: new Date() })
      .where(eq(users.id, id));
    return { message: 'Đã mở khoá tài khoản' };
  }

  async setRoles(id: number, dto: SetRolesDto, actor?: AccessContext) {
    const target = await this.findOne(id);
    await this.assertCanTouchTarget(id, actor);
    const roleCodes = [...new Set([...(dto.roleCodes ?? []), ...(isDoctorTitle(target.title) ? [DUTY_STAFF_ROLE_CODE] : [])])];
    const ids = await this.resolveRoleIds(roleCodes);

    // Chỉ Quản trị tối cao mới được GÁN vai trò Quản trị tối cao cho ai
    const [superRoleRow] = await this.db.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.code, SUPER_ADMIN_ROLE))
      .limit(1);
    if (superRoleRow && ids.includes(superRoleRow.id) && !actor?.isSuperAdmin) {
      throw new ForbiddenException('Chỉ Quản trị tối cao mới được gán vai trò Quản trị tối cao');
    }

    // Không tự gán thêm vai trò cho chính mình: phải do người quản trị khác thực hiện.
    if (actor && actor.id === id && !actor.isSuperAdmin) {
      const current = await this.db.db.select({ roleId: userRoles.roleId }).from(userRoles).where(eq(userRoles.userId, id));
      const owned = new Set(current.map((r) => r.roleId));
      if (ids.some((roleId) => !owned.has(roleId))) {
        throw new ForbiddenException('Không thể tự gán thêm vai trò cho chính mình — hãy nhờ người quản trị khác');
      }
    }

    // Bảo vệ: không cho gỡ vai trò quản trị tối cao khỏi người dùng cuối cùng
    const [superRole] = await this.db.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.code, SUPER_ADMIN_ROLE))
      .limit(1);
    if (superRole) {
      const hadSuper = await this.db.db
        .select({ total: sql<number>`count(*)::int` })
        .from(userRoles)
        .where(and(eq(userRoles.userId, id), eq(userRoles.roleId, superRole.id)));
      const willHaveSuper = ids.includes(superRole.id);
      if ((hadSuper[0]?.total ?? 0) > 0 && !willHaveSuper) {
        const [remaining] = await this.db.db
          .select({ total: sql<number>`count(*)::int` })
          .from(userRoles)
          .where(eq(userRoles.roleId, superRole.id));
        if ((remaining?.total ?? 0) <= 1) {
          throw new BadRequestException(
            'Đây là tài khoản quản trị tối cao duy nhất — không thể gỡ vai trò này',
          );
        }
      }
    }

    await this.db.transaction(async (tx) => {
      if (dto.replace !== false) {
        await tx.delete(userRoles).where(eq(userRoles.userId, id));
      }
      if (ids.length > 0) {
        await tx
          .insert(userRoles)
          .values(ids.map((roleId) => ({ userId: id, roleId })))
          .onConflictDoNothing();
      }
    });
    await this.auth.invalidateUserCache(id);
    return this.findOne(id);
  }

  /**
   * Quyền hiệu lực của một người dùng — cùng nguồn sự thật với /roles/users/:id/effective
   * (vai trò nền + ngoại lệ GRANT/DENY). Giữ tương thích ngược:
   * - `permissions`: chỉ quyền ĐANG hiệu lực (trước đây thiếu ngoại lệ, nay đã đúng),
   *   Quản trị tối cao vẫn là [{ code: '*' }] và permissionCount = -1 như cũ.
   * - Bổ sung `allPermissions` (toàn bộ danh mục + effective + nguồn từng quyền),
   *   `groups` theo phân hệ, `overrides`, `effectiveCount`, `totalCount`
   *   để dựng bảng tích Cho phép/Xem/Thêm/Sửa/Xóa theo nhóm.
   */
  async effectivePermissions(id: number) {
    const state = await loadEffectivePermissionState(this.db.db, id);
    const ctx = await this.auth.buildSystemContext(id, 'effective-view');
    const effectiveOnly = state.permissions.filter((p) => p.effective);
    return {
      user: state.user,
      isSuperAdmin: state.isSuperAdmin,
      roles: state.roles,
      dataScope: state.dataScope,
      departmentIds: state.scope.effectiveDepartmentIds,
      scope: state.scope,
      permissions: state.isSuperAdmin
        ? [{ code: '*', name: 'Toàn bộ quyền (Quản trị tối cao)', module: '*', group: '*', action: '*', effective: true, fromRoles: [], sources: ['SUPER_ADMIN'], sourceTypes: ['SUPER_ADMIN'], override: null }]
        : effectiveOnly,
      permissionCount: state.isSuperAdmin ? -1 : effectiveOnly.length,
      allPermissions: state.permissions,
      groups: state.groups,
      overrides: state.overrides,
      effectiveCount: state.effectiveCount,
      totalCount: state.totalCount,
    };
  }

  async setDepartmentScopes(id: number, dto: SetDepartmentScopesDto, actor?: AccessContext) {
    await this.findOne(id);
    await this.assertCanTouchTarget(id, actor);
    // Tự thêm khoa cho mình là tự mở rộng dữ liệu được xem; người đã có phạm vi toàn viện thì không thêm gì.
    if (actor && actor.id === id && !actor.isSuperAdmin && actor.dataScope !== 'ALL') {
      const current = await this.db.db.select({ d: userDepartmentScopes.departmentId }).from(userDepartmentScopes).where(eq(userDepartmentScopes.userId, id));
      const owned = new Set(current.map((r) => r.d));
      if (dto.departmentIds.some((d) => !owned.has(d))) {
        throw new ForbiddenException('Không thể tự mở rộng phạm vi khoa của chính mình — hãy nhờ người quản trị khác');
      }
    }
    await this.db.transaction(async (tx) => {
      await tx.delete(userDepartmentScopes).where(eq(userDepartmentScopes.userId, id));
      if (dto.departmentIds.length > 0) {
        await tx
          .insert(userDepartmentScopes)
          .values(dto.departmentIds.map((departmentId) => ({ userId: id, departmentId })))
          .onConflictDoNothing();
      }
    });
    await this.auth.invalidateUserCache(id);
    return this.findOne(id);
  }

  /** Thống kê phục vụ trang quản trị */
  async stats() {
    const [total] = await this.db.db.select({ total: sql<number>`count(*)::int` }).from(users).where(isNull(users.deletedAt));
    const [active] = await this.db.db
      .select({ total: sql<number>`count(*)::int` })
      .from(users)
      .where(and(isNull(users.deletedAt), eq(users.active, true)));
    const [locked] = await this.db.db
      .select({ total: sql<number>`count(*)::int` })
      .from(users)
      .where(and(isNull(users.deletedAt), sql`${users.lockedUntil} > now()`));
    const [neverLoggedin] = await this.db.db
      .select({ total: sql<number>`count(*)::int` })
      .from(users)
      .where(and(isNull(users.deletedAt), isNull(users.lastLoginAt)));
    const byDepartment = await this.db.db
      .select({ departmentId: users.departmentId, departmentName: departments.name, total: sql<number>`count(*)::int` })
      .from(users)
      .leftJoin(departments, eq(departments.id, users.departmentId))
      .where(isNull(users.deletedAt))
      .groupBy(users.departmentId, departments.name)
      .orderBy(desc(sql`count(*)`))
      .limit(20);
    return {
      total: total?.total ?? 0,
      active: active?.total ?? 0,
      locked: locked?.total ?? 0,
      neverLoggedin: neverLoggedin?.total ?? 0,
      byDepartment,
    };
  }
}
