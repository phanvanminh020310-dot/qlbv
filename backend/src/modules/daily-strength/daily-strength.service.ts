/**
 * Phân hệ TỔNG HỢP QUÂN SỐ HẰNG NGÀY.
 * - Dòng quân số load từ danh mục loại nhân viên, cột từ danh mục khoa/phòng.
 * - Tổng quân số + quân số có mặt do server tự tính.
 * - Qua ngày tự khóa; điều phối mở khóa tạm (hết hạn cuối ngày) hoặc KHTH sửa trực tiếp có lý do.
 * - Ký xác nhận theo mẫu phiếu trình ký: tài khoản đăng nhập + băm SHA-256 + audit.
 */
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { DbService, type Executor } from '../../db/db.service';
import {
  dailyStrengthAbsences,
  dailyStrengthAudits,
  dailyStrengthColumns,
  dailyStrengthDays,
  dailyStrengthEntries,
  dailyStrengthEntryTypes,
  dailyStrengthUnlocks,
  departments,
  employeeTypes,
  users,
} from '../../db/schema';
import { today } from '../../common/utils/date.util';
import type { AccessContext } from '../../common/types/access-context';
import {
  ABSENCE_CATEGORIES,
  isLockedDate,
  presentStrength,
  signHash,
  totalStrength,
  validateEntryInput,
} from './daily-strength.logic';

export interface SaveEntryDto {
  types: { employeeTypeId: number; quantity: number }[];
  absences: { category: string; userId: number; detailReason?: string }[];
  /** Lý do bắt buộc khi KHTH sửa trực tiếp ngày đã khóa */
  reason?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class DailyStrengthService {
  constructor(private readonly dbService: DbService) {}

  private get db() {
    return this.dbService.db;
  }

  private assertDate(date: string): void {
    if (!DATE_RE.test(date) || Number.isNaN(Date.parse(date))) {
      throw new BadRequestException('Ngày không hợp lệ (định dạng YYYY-MM-DD)');
    }
    if (date > today()) throw new BadRequestException('Không nhập quân số cho ngày tương lai');
  }

  private can(user: AccessContext, permission: string): boolean {
    return user.isSuperAdmin || user.permissions.includes(permission);
  }

  /** Khoa người dùng được thao tác: ALL = mọi khoa; còn lại theo phạm vi được gán + khoa chính. */
  private scopedDepartmentIds(user: AccessContext): number[] | null {
    if (user.isSuperAdmin || user.dataScope === 'ALL') return null;
    const ids = new Set([...(user.departmentIds ?? []), ...(user.departmentId ? [user.departmentId] : [])]);
    return [...ids];
  }

  private assertDeptScope(user: AccessContext, departmentId: number): void {
    const scoped = this.scopedDepartmentIds(user);
    if (scoped && !scoped.includes(departmentId)) {
      throw new ForbiddenException('Khoa này không thuộc phạm vi được gán của tài khoản');
    }
  }

  private async ensureColumns(exec: Executor): Promise<void> {
    await exec.execute(sql`
      INSERT INTO daily_strength_columns (department_id, label, sort_order, active)
      SELECT d.id, COALESCE(NULLIF(d.short_name, ''), d.code), d.sort_order, true
      FROM departments d
      WHERE d.active = true AND d.deleted_at IS NULL AND d.report_enabled = true
      ON CONFLICT (department_id) DO NOTHING
    `);
  }

  private async columnDepartments(exec: Executor) {
    await this.ensureColumns(exec);
    return exec
      .select({
        departmentId: departments.id,
        code: departments.code,
        name: departments.name,
        shortName: departments.shortName,
        label: dailyStrengthColumns.label,
        sortOrder: dailyStrengthColumns.sortOrder,
        active: dailyStrengthColumns.active,
      })
      .from(dailyStrengthColumns)
      .innerJoin(departments, eq(departments.id, dailyStrengthColumns.departmentId))
      .where(and(eq(departments.active, true), isNull(departments.deletedAt)))
      .orderBy(asc(dailyStrengthColumns.sortOrder), asc(departments.name));
  }

  private async activeTypes(exec: Executor) {
    return exec
      .select()
      .from(employeeTypes)
      .where(eq(employeeTypes.active, true))
      .orderBy(asc(employeeTypes.sortOrder), asc(employeeTypes.name));
  }

  private async getOrCreateDay(exec: Executor, date: string) {
    const [existing] = await exec
      .select()
      .from(dailyStrengthDays)
      .where(eq(dailyStrengthDays.reportDate, date))
      .limit(1);
    if (existing) return existing;
    const [created] = await exec
      .insert(dailyStrengthDays)
      .values({ reportDate: date })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
    const [row] = await exec
      .select()
      .from(dailyStrengthDays)
      .where(eq(dailyStrengthDays.reportDate, date))
      .limit(1);
    return row;
  }

  private async audit(
    exec: Executor,
    dayId: number | null,
    departmentId: number | null,
    action: string,
    detail: string,
    user: AccessContext,
    ip: string,
  ): Promise<void> {
    await exec.insert(dailyStrengthAudits).values({
      dayId,
      departmentId,
      action,
      detail,
      actorId: user.id,
      actorName: user.fullName,
      ip,
    });
  }

  /** Dữ liệu một ngày: cột khoa, dòng loại, bản ghi từng khoa, trạng thái khóa/ký, cột Cộng. */
  async getDay(date: string, user: AccessContext) {
    this.assertDate(date);
    const exec = this.db;
    const [columns, types] = await Promise.all([this.columnDepartments(exec), this.activeTypes(exec)]);
    const scoped = this.scopedDepartmentIds(user);
    const visibleColumns = columns.filter(
      (c) => c.active && (!scoped || scoped.includes(c.departmentId) || this.can(user, 'daily-strength.summary.view')),
    );
    const [day] = await exec
      .select()
      .from(dailyStrengthDays)
      .where(eq(dailyStrengthDays.reportDate, date))
      .limit(1);

    const entries = day
      ? await exec
          .select()
          .from(dailyStrengthEntries)
          .where(eq(dailyStrengthEntries.dayId, day.id))
      : [];
    const entryIds = entries.map((e) => e.id);
    const [entryTypes, absences, unlocks] = entryIds.length
      ? await Promise.all([
          exec.select().from(dailyStrengthEntryTypes).where(inArray(dailyStrengthEntryTypes.entryId, entryIds)),
          exec.select().from(dailyStrengthAbsences).where(inArray(dailyStrengthAbsences.entryId, entryIds)),
          day
            ? exec
                .select()
                .from(dailyStrengthUnlocks)
                .where(and(eq(dailyStrengthUnlocks.dayId, day.id), gte(dailyStrengthUnlocks.expiresAt, new Date())))
            : Promise.resolve([] as { departmentId: number | null }[]),
        ])
      : [[], [], []];

    const byDept = new Map(entries.map((e) => [e.departmentId, e]));
    const locked = isLockedDate(date, today());
    const departmentsOut = visibleColumns.map((col) => {
      const entry = byDept.get(col.departmentId);
      const myTypes = entry ? entryTypes.filter((t) => t.entryId === entry.id) : [];
      const myAbsences = entry ? absences.filter((a) => a.entryId === entry.id) : [];
      const total = entry?.totalStrength ?? 0;
      const unlocked = unlocks.some((u) => u.departmentId === null || u.departmentId === col.departmentId);
      return {
        departmentId: col.departmentId,
        code: col.code,
        name: col.name,
        label: col.label || col.shortName || col.code,
        status: !entry ? 'CHUA_NHAP' : entry.signedAt ? 'DA_KY' : 'DA_NHAP',
        total,
        present: presentStrength(total, myAbsences),
        types: myTypes.map((t) => ({
          employeeTypeId: t.employeeTypeId,
          typeCode: t.typeCode,
          typeName: t.typeName,
          quantity: t.quantity,
          sortOrder: t.sortOrder,
        })),
        absences: myAbsences.map((a) => ({
          category: a.category,
          userId: a.userId,
          personName: a.personName,
          personTitle: a.personTitle,
          detailReason: a.detailReason,
        })),
        signedBy: entry?.signedBy ?? null,
        signedName: entry?.signedName ?? '',
        signedTitle: entry?.signedTitle ?? '',
        signedAt: entry?.signedAt ?? null,
        signNote: entry?.signNote ?? '',
        changedAfterSign: entry?.changedAfterSign ?? false,
        updatedAt: entry?.updatedAt ?? null,
        unlocked,
      };
    });

    const totalsByType = types.map((t) => ({
      employeeTypeId: t.id,
      typeCode: t.code,
      typeName: t.name,
      quantity: departmentsOut.reduce(
        (sum, d) => sum + (d.types.find((x) => x.employeeTypeId === t.id)?.quantity ?? 0),
        0,
      ),
    }));
    return {
      date,
      today: today(),
      locked,
      confirmedBy: day?.confirmedBy ?? null,
      confirmedName: day?.confirmedName ?? '',
      confirmedAt: day?.confirmedAt ?? null,
      categories: ABSENCE_CATEGORIES,
      employeeTypes: types.map((t) => ({ id: t.id, code: t.code, name: t.name, sortOrder: t.sortOrder })),
      departments: departmentsOut,
      totals: {
        total: departmentsOut.reduce((s, d) => s + d.total, 0),
        present: departmentsOut.reduce((s, d) => s + d.present, 0),
        signed: departmentsOut.filter((d) => d.status === 'DA_KY').length,
        entered: departmentsOut.filter((d) => d.status !== 'CHUA_NHAP').length,
        departmentCount: departmentsOut.length,
        byType: totalsByType,
        byCategory: ABSENCE_CATEGORIES.map((c) => ({
          code: c.code,
          label: c.label,
          count: departmentsOut.reduce((s, d) => s + d.absences.filter((a) => a.category === c.code).length, 0),
        })),
      },
    };
  }

  /** Nhân viên của một khoa để chọn vắng — chỉ trong phạm vi tài khoản. */
  async staffOfDepartment(departmentId: number, user: AccessContext) {
    this.assertDeptScope(user, departmentId);
    const rows = await this.db
      .select({
        id: users.id,
        fullName: users.fullName,
        title: users.title,
        employeeTypeId: users.employeeTypeId,
      })
      .from(users)
      .where(and(eq(users.departmentId, departmentId), eq(users.active, true), isNull(users.deletedAt)))
      .orderBy(asc(users.fullName));
    return rows;
  }

  /** Số khai gần nhất trước ngày này của khoa (điền sẵn) + biên chế thực tế theo loại để cảnh báo mềm. */
  async entryPrefill(date: string, departmentId: number, user: AccessContext) {
    this.assertDate(date);
    this.assertDeptScope(user, departmentId);
    const [prev] = await this.db
      .select({ entryId: dailyStrengthEntries.id, reportDate: dailyStrengthDays.reportDate })
      .from(dailyStrengthEntries)
      .innerJoin(dailyStrengthDays, eq(dailyStrengthDays.id, dailyStrengthEntries.dayId))
      .where(
        and(
          eq(dailyStrengthEntries.departmentId, departmentId),
          sql`${dailyStrengthDays.reportDate} < ${date}`,
        ),
      )
      .orderBy(desc(dailyStrengthDays.reportDate))
      .limit(1);
    const previousTypes = prev
      ? await this.db
          .select()
          .from(dailyStrengthEntryTypes)
          .where(eq(dailyStrengthEntryTypes.entryId, prev.entryId))
      : [];
    const headcount = await this.db
      .select({ employeeTypeId: users.employeeTypeId, count: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.departmentId, departmentId), eq(users.active, true), isNull(users.deletedAt)))
      .groupBy(users.employeeTypeId);
    return {
      previousDate: prev?.reportDate ?? null,
      previousTypes: previousTypes.map((t) => ({ employeeTypeId: t.employeeTypeId, quantity: t.quantity })),
      headcount: headcount.map((h) => ({ employeeTypeId: h.employeeTypeId, count: Number(h.count) })),
    };
  }

  async saveEntry(date: string, departmentId: number, dto: SaveEntryDto, user: AccessContext, ip: string) {
    this.assertDate(date);
    this.assertDeptScope(user, departmentId);
    const types = dto.types ?? [];
    const absences = dto.absences ?? [];
    const errors = validateEntryInput(types, absences);
    if (errors.length) throw new BadRequestException(errors.join('; '));

    const locked = isLockedDate(date, today());
    const khthDirect = this.can(user, 'daily-strength.summary.edit');
    if (locked && khthDirect && !(dto.reason ?? '').trim()) {
      throw new BadRequestException('KHTH sửa trực tiếp ngày đã khóa bắt buộc ghi lý do');
    }

    return this.dbService.transaction(async (tx) => {
      const day = await this.getOrCreateDay(tx, date);
      if (locked && !khthDirect) {
        const [unlock] = await tx
          .select()
          .from(dailyStrengthUnlocks)
          .where(
            and(
              eq(dailyStrengthUnlocks.dayId, day.id),
              gte(dailyStrengthUnlocks.expiresAt, new Date()),
              sql`(${dailyStrengthUnlocks.departmentId} IS NULL OR ${dailyStrengthUnlocks.departmentId} = ${departmentId})`,
            ),
          )
          .limit(1);
        if (!unlock) {
          throw new ForbiddenException(
            'Ngày này đã tự khóa (qua ngày). Đề nghị điều phối/KHTH mở khóa tạm hoặc KHTH sửa trực tiếp.',
          );
        }
      }

      const catalog = await this.activeTypes(tx);
      const catalogById = new Map(catalog.map((t) => [t.id, t]));
      for (const t of types) {
        if (!catalogById.has(t.employeeTypeId)) {
          throw new BadRequestException('Loại nhân viên không có trong danh mục đang hoạt động');
        }
      }
      // Người vắng phải là nhân viên đang hoạt động của đúng khoa này.
      if (absences.length) {
        const staff = await tx
          .select({ id: users.id, fullName: users.fullName, title: users.title })
          .from(users)
          .where(
            and(
              inArray(users.id, absences.map((a) => a.userId)),
              eq(users.departmentId, departmentId),
              eq(users.active, true),
              isNull(users.deletedAt),
            ),
          );
        if (staff.length !== absences.length) {
          throw new BadRequestException('Người vắng phải là nhân viên thuộc đúng khoa/phòng này');
        }
        var staffById = new Map(staff.map((s) => [s.id, s]));
      } else {
        var staffById = new Map<number, { id: number; fullName: string; title: string }>();
      }

      const total = totalStrength(types);
      const [existing] = await tx
        .select()
        .from(dailyStrengthEntries)
        .where(and(eq(dailyStrengthEntries.dayId, day.id), eq(dailyStrengthEntries.departmentId, departmentId)))
        .limit(1);
      const wasSigned = Boolean(existing?.signedAt);
      let entryId: number;
      if (existing) {
        entryId = existing.id;
        await tx
          .update(dailyStrengthEntries)
          .set({
            totalStrength: total,
            // Sửa sau ký → chữ ký mất hiệu lực, phải ký lại
            signedBy: null,
            signedName: '',
            signedTitle: '',
            signedAt: null,
            signHash: '',
            signIp: '',
            signNote: '',
            changedAfterSign: wasSigned || existing.changedAfterSign,
            updatedBy: user.id,
            updatedAt: new Date(),
          })
          .where(eq(dailyStrengthEntries.id, entryId));
        await tx.delete(dailyStrengthEntryTypes).where(eq(dailyStrengthEntryTypes.entryId, entryId));
        await tx.delete(dailyStrengthAbsences).where(eq(dailyStrengthAbsences.entryId, entryId));
      } else {
        const [created] = await tx
          .insert(dailyStrengthEntries)
          .values({ dayId: day.id, departmentId, totalStrength: total, updatedBy: user.id })
          .returning({ id: dailyStrengthEntries.id });
        entryId = created.id;
      }
      if (types.length) {
        await tx.insert(dailyStrengthEntryTypes).values(
          types.map((t) => {
            const cat = catalogById.get(t.employeeTypeId)!;
            return {
              entryId,
              employeeTypeId: t.employeeTypeId,
              typeCode: cat.code,
              typeName: cat.name,
              quantity: t.quantity,
              sortOrder: cat.sortOrder,
            };
          }),
        );
      }
      if (absences.length) {
        await tx.insert(dailyStrengthAbsences).values(
          absences.map((a) => ({
            entryId,
            category: a.category,
            userId: a.userId,
            personName: staffById.get(a.userId)?.fullName ?? '',
            personTitle: staffById.get(a.userId)?.title ?? '',
            detailReason: (a.detailReason ?? '').trim(),
            createdBy: user.id,
          })),
        );
      }
      await this.audit(
        tx,
        day.id,
        departmentId,
        locked && khthDirect ? 'KHTH_EDIT' : 'UPDATE',
        `Tổng quân số ${total}, vắng ${absences.length} người${wasSigned ? '; sửa sau ký — chữ ký mất hiệu lực' : ''}${
          dto.reason ? `; lý do: ${dto.reason.trim()}` : ''
        }`,
        user,
        ip,
      );
      return { ok: true, total, present: presentStrength(total, absences), changedAfterSign: wasSigned };
    });
  }

  async sign(date: string, departmentId: number, note: string, user: AccessContext, ip: string) {
    this.assertDate(date);
    this.assertDeptScope(user, departmentId);
    if (isLockedDate(date, today()) && !user.permissions.includes('daily-strength.summary.edit')) {
      throw new ForbiddenException('Ngày đã khóa — không ký được nữa, cần KHTH mở khóa tạm');
    }
    return this.dbService.transaction(async (tx) => {
      const day = await this.getOrCreateDay(tx, date);
      const [entry] = await tx
        .select()
        .from(dailyStrengthEntries)
        .where(and(eq(dailyStrengthEntries.dayId, day.id), eq(dailyStrengthEntries.departmentId, departmentId)))
        .limit(1);
      if (!entry) throw new NotFoundException('Khoa chưa nhập quân số ngày này, chưa ký được');
      const [types, absences] = await Promise.all([
        tx.select().from(dailyStrengthEntryTypes).where(eq(dailyStrengthEntryTypes.entryId, entry.id)),
        tx.select().from(dailyStrengthAbsences).where(eq(dailyStrengthAbsences.entryId, entry.id)),
      ]);
      const hash = signHash({
        reportDate: date,
        departmentId,
        types: types.map((t) => ({ typeCode: t.typeCode, quantity: t.quantity })),
        absences: absences.map((a) => ({ category: a.category, userId: a.userId, detailReason: a.detailReason })),
      });
      await tx
        .update(dailyStrengthEntries)
        .set({
          signedBy: user.id,
          signedName: user.fullName,
          signedTitle: user.title ?? '',
          signedAt: new Date(),
          signHash: hash,
          signIp: ip,
          signNote: (note ?? '').trim(),
          changedAfterSign: false,
          updatedAt: new Date(),
        })
        .where(eq(dailyStrengthEntries.id, entry.id));
      await this.audit(tx, day.id, departmentId, 'SIGN', `Ký xác nhận quân số${note ? `: ${note.trim()}` : ''}`, user, ip);
      return { ok: true, signHash: hash };
    });
  }

  async unlock(date: string, departmentId: number | null, reason: string, user: AccessContext, ip: string) {
    this.assertDate(date);
    if (!reason?.trim()) throw new BadRequestException('Mở khóa tạm bắt buộc ghi lý do');
    return this.dbService.transaction(async (tx) => {
      const day = await this.getOrCreateDay(tx, date);
      // Hết hạn cuối ngày hôm nay (giờ Việt Nam ≈ UTC+7)
      const now = new Date();
      const vn = new Date(now.getTime() + 7 * 3600_000);
      const expiresAt = new Date(
        Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), 23, 59, 59) - 7 * 3600_000,
      );
      const [created] = await tx
        .insert(dailyStrengthUnlocks)
        .values({ dayId: day.id, departmentId, unlockedBy: user.id, reason: reason.trim(), expiresAt })
        .returning();
      await this.audit(
        tx,
        day.id,
        departmentId,
        'UNLOCK',
        `Mở khóa tạm ${departmentId ? 'một khoa' : 'toàn viện'} đến cuối ngày: ${reason.trim()}`,
        user,
        ip,
      );
      return { ok: true, expiresAt: created.expiresAt };
    });
  }

  async confirmDay(date: string, user: AccessContext, ip: string) {
    this.assertDate(date);
    return this.dbService.transaction(async (tx) => {
      const day = await this.getOrCreateDay(tx, date);
      await tx
        .update(dailyStrengthDays)
        .set({ confirmedBy: user.id, confirmedName: user.fullName, confirmedAt: new Date(), updatedAt: new Date() })
        .where(eq(dailyStrengthDays.id, day.id));
      await this.audit(tx, day.id, null, 'CONFIRM', 'KHTH xác nhận tổng hợp quân số ngày', user, ip);
      return { ok: true };
    });
  }

  async history(from: string, to: string, user: AccessContext) {
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const rows = await this.db
      .select({
        reportDate: dailyStrengthDays.reportDate,
        confirmedName: dailyStrengthDays.confirmedName,
        total: sql<number>`coalesce(sum(${dailyStrengthEntries.totalStrength}),0)::int`,
        entered: sql<number>`count(${dailyStrengthEntries.id})::int`,
        signed: sql<number>`count(${dailyStrengthEntries.signedAt})::int`,
      })
      .from(dailyStrengthDays)
      .leftJoin(dailyStrengthEntries, eq(dailyStrengthEntries.dayId, dailyStrengthDays.id))
      .where(and(gte(dailyStrengthDays.reportDate, from), lte(dailyStrengthDays.reportDate, to)))
      .groupBy(dailyStrengthDays.reportDate, dailyStrengthDays.confirmedName)
      .orderBy(desc(dailyStrengthDays.reportDate));
    void user;
    return rows;
  }

  async absencesOfUser(userId: number, month: string, user: AccessContext) {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException('Tháng không hợp lệ (YYYY-MM)');
    const [person] = await this.db
      .select({ id: users.id, fullName: users.fullName, departmentId: users.departmentId })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!person) throw new NotFoundException('Không tìm thấy nhân viên');
    if (person.departmentId) this.assertDeptScope(user, person.departmentId);
    return this.db
      .select({
        reportDate: dailyStrengthDays.reportDate,
        category: dailyStrengthAbsences.category,
        detailReason: dailyStrengthAbsences.detailReason,
        departmentId: dailyStrengthEntries.departmentId,
      })
      .from(dailyStrengthAbsences)
      .innerJoin(dailyStrengthEntries, eq(dailyStrengthEntries.id, dailyStrengthAbsences.entryId))
      .innerJoin(dailyStrengthDays, eq(dailyStrengthDays.id, dailyStrengthEntries.dayId))
      .where(
        and(
          eq(dailyStrengthAbsences.userId, userId),
          sql`to_char(${dailyStrengthDays.reportDate}, 'YYYY-MM') = ${month}`,
        ),
      )
      .orderBy(asc(dailyStrengthDays.reportDate));
  }

  async getColumns(user: AccessContext) {
    void user;
    return this.columnDepartments(this.db);
  }

  async saveColumns(
    items: { departmentId: number; label: string; sortOrder: number; active: boolean }[],
    user: AccessContext,
    ip: string,
  ) {
    return this.dbService.transaction(async (tx) => {
      await this.ensureColumns(tx);
      for (const item of items) {
        await tx
          .insert(dailyStrengthColumns)
          .values({
            departmentId: item.departmentId,
            label: (item.label ?? '').trim(),
            sortOrder: item.sortOrder ?? 0,
            active: item.active !== false,
          })
          .onConflictDoUpdate({
            target: dailyStrengthColumns.departmentId,
            set: {
              label: (item.label ?? '').trim(),
              sortOrder: item.sortOrder ?? 0,
              active: item.active !== false,
              updatedAt: new Date(),
            },
          });
      }
      await this.audit(tx, null, null, 'CONFIG', `Cập nhật cấu hình cột quân số (${items.length} khoa)`, user, ip);
      return { ok: true };
    });
  }

  /** Xuất Excel bố cục như sổ giấy (không kèm dòng quân số có mặt — chỉ hiện trên màn hình). */
  async exportExcel(date: string, user: AccessContext): Promise<{ buffer: Buffer; fileName: string }> {
    const data = await this.getDay(date, user);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Tổng hợp quân số');
    const [y, m, d] = date.split('-');
    ws.mergeCells(1, 1, 1, data.departments.length + 2);
    ws.getCell(1, 1).value = `TỔNG HỢP QUÂN SỐ HẰNG NGÀY — Ngày ${d} tháng ${m} năm ${y}`;
    ws.getCell(1, 1).font = { bold: true, size: 14 };
    ws.getCell(1, 1).alignment = { horizontal: 'center' };
    const header = ['Nội dung', ...data.departments.map((x) => x.label), 'Cộng'];
    const headerRow = ws.addRow(header);
    headerRow.font = { bold: true };
    headerRow.alignment = { horizontal: 'center', wrapText: true };
    const addRow = (label: string, values: (string | number)[], bold = false) => {
      const row = ws.addRow([label, ...values]);
      if (bold) row.font = { bold: true };
      row.alignment = { vertical: 'middle', wrapText: true };
      return row;
    };
    addRow('Tổng quân số', [...data.departments.map((x) => x.total), data.totals.total], true);
    for (const t of data.employeeTypes) {
      addRow(
        t.name,
        [
          ...data.departments.map((x) => x.types.find((v) => v.employeeTypeId === t.id)?.quantity ?? 0),
          data.totals.byType.find((v) => v.employeeTypeId === t.id)?.quantity ?? 0,
        ],
      );
    }
    for (const c of ABSENCE_CATEGORIES) {
      addRow(c.label, [
        ...data.departments.map((x) =>
          x.absences
            .filter((a) => a.category === c.code)
            .map((a) => (a.detailReason ? `${a.personName} (${a.detailReason})` : a.personName))
            .join(', '),
        ),
        data.totals.byCategory.find((v) => v.code === c.code)?.count ?? 0,
      ]);
    }
    addRow('Ký tên', [
      ...data.departments.map((x) => (x.signedAt ? x.signedName : '')),
      `${data.totals.signed}/${data.totals.departmentCount}`,
    ]);
    ws.getColumn(1).width = 22;
    data.departments.forEach((_, i) => {
      ws.getColumn(i + 2).width = 16;
    });
    ws.getColumn(data.departments.length + 2).width = 10;
    ws.pageSetup = { orientation: 'landscape', paperSize: 8 as ExcelJS.PaperSize /* A3 */, fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
    ws.pageSetup.printTitlesRow = '1:2';
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return { buffer, fileName: `Tong-hop-quan-so-${date}.xlsx` };
  }
}
