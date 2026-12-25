/** Danh mục loại nhân viên (Quân nhân, Nhân viên hợp đồng…); người dùng liên kết qua users.employee_type_id. */
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, ne, or, sql, type SQL } from 'drizzle-orm';
import { buildPage, parseFilters, type Paginated } from '../../common/dto/query.dto';
import {
  assertFilterColumn,
  columnFilterConditions,
  columnSortOrder,
  distinctFilterValues,
  prepareFilterValuesListQuery,
  stripConvertedFilters,
  type FilterValuesQuery,
} from '../../common/excel-column-filter';
import { pushFilters } from '../../common/filters/apply-filter';
import { DbService } from '../../db/db.service';
import { employeeTypes, users } from '../../db/schema';
import type { CreateEmployeeTypeDto, EmployeeTypeQueryDto, UpdateEmployeeTypeDto } from './employee-types.dto';

const SORTABLE = {
  code: employeeTypes.code,
  name: employeeTypes.name,
  sortOrder: employeeTypes.sortOrder,
  createdAt: employeeTypes.createdAt,
} as const;

@Injectable()
export class EmployeeTypesService {
  constructor(private readonly db: DbService) {}

  private userCountExpr() {
    // Ghi rõ tên bảng: drizzle bỏ tiền tố bảng khi chỉ select một bảng → "id" sẽ bị hiểu nhầm là u.id.
    return sql<number>`(select count(*)::int from ${users} u where u.employee_type_id = "employee_types"."id" and u.deleted_at is null)`;
  }

  /** Danh sách trắng cột lọc Excel (dùng chung list + filter-values). */
  private columnExprs(): Record<string, unknown> {
    return {
      code: employeeTypes.code, name: employeeTypes.name, sortOrder: employeeTypes.sortOrder,
      active: employeeTypes.active, note: employeeTypes.note, userCount: this.userCountExpr(),
      createdAt: employeeTypes.createdAt, updatedAt: employeeTypes.updatedAt,
    };
  }

  /** Điều kiện danh sách — list/filter-values dùng chung. */
  private listWhere(query: EmployeeTypeQueryDto): SQL[] {
    const where: SQL[] = [];
    if (query.q?.trim()) {
      const like = `%${query.q.trim()}%`;
      where.push(or(ilike(employeeTypes.name, like), ilike(employeeTypes.code, like), ilike(employeeTypes.note, like)) as SQL);
    }
    if (query.activeOnly) where.push(eq(employeeTypes.active, true));
    // Lọc sâu filters= (trừ bản chuyển đổi trùng cột colFilters) + lọc cột Excel.
    const targets = Object.fromEntries(
      Object.entries(this.columnExprs()).map(([k, expr]) => [k, { expr, type: k === 'active' ? 'bool' as const : 'text' as const }]),
    );
    pushFilters(where, parseFilters(stripConvertedFilters(query.filters, query.colFilters)), targets);
    where.push(...columnFilterConditions(query.colFilters, this.columnExprs()));
    return where;
  }

  /** Giá trị phân biệt cho popup lọc cột Excel. */
  async filterValues(query: FilterValuesQuery) {
    const { column, valueQ, offset, limit, listQuery } = prepareFilterValuesListQuery(query, {
      active: ['activeOnly'],
    });
    const expr = assertFilterColumn(column, this.columnExprs());
    const dto = {
      ...listQuery,
      activeOnly: listQuery.activeOnly === undefined ? undefined
        : listQuery.activeOnly === true || listQuery.activeOnly === 'true' || listQuery.activeOnly === '1',
    } as unknown as EmployeeTypeQueryDto;
    const labels = column === 'active' ? { true: 'Đang dùng', false: 'Ngừng' } : undefined;
    return distinctFilterValues(this.db.db, employeeTypes, expr, this.listWhere(dto), { valueQ, offset, limit, labels });
  }

  async list(query: EmployeeTypeQueryDto): Promise<Paginated<Record<string, unknown>>> {
    const where = this.listWhere(query);
    const condition = where.length ? and(...where) : undefined;
    const [{ total } = { total: 0 }] = await this.db.db.select({ total: sql<number>`count(*)::int` }).from(employeeTypes).where(condition);
    const sortCol = SORTABLE[(query.sortBy ?? '') as keyof typeof SORTABLE];
    const order = sortCol ? [query.sortDir === 'asc' ? asc(sortCol) : desc(sortCol)] : [asc(employeeTypes.sortOrder), asc(employeeTypes.name)];
    const page = Math.max(1, query.page ?? 1);
    const pageSize = query.all ? 10_000 : Math.min(500, Math.max(1, query.pageSize ?? 20));
    const rows = await this.db.db
      .select({
        id: employeeTypes.id,
        code: employeeTypes.code,
        name: employeeTypes.name,
        sortOrder: employeeTypes.sortOrder,
        active: employeeTypes.active,
        note: employeeTypes.note,
        userCount: this.userCountExpr(),
        createdAt: employeeTypes.createdAt,
        updatedAt: employeeTypes.updatedAt,
      })
      .from(employeeTypes)
      .where(condition)
      .orderBy(...order)
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return buildPage(rows, total, page, pageSize);
  }

  /** Danh sách gọn cho ô chọn ở hồ sơ người dùng, sắp theo sort_order. */
  options() {
    return this.db.db
      .select({ id: employeeTypes.id, code: employeeTypes.code, name: employeeTypes.name, sortOrder: employeeTypes.sortOrder })
      .from(employeeTypes)
      .where(eq(employeeTypes.active, true))
      .orderBy(asc(employeeTypes.sortOrder), asc(employeeTypes.name));
  }

  async findOne(id: number) {
    const [row] = await this.db.db.select().from(employeeTypes).where(eq(employeeTypes.id, id)).limit(1);
    if (!row) throw new NotFoundException('Không tìm thấy loại nhân viên');
    return row;
  }

  private async assertUnique(code: string | undefined, name: string | undefined, exceptId?: number) {
    const conditions: SQL[] = [];
    if (code) conditions.push(eq(sql`lower(${employeeTypes.code})`, code.toLowerCase()));
    if (name) conditions.push(eq(sql`lower(${employeeTypes.name})`, name.toLowerCase()));
    if (!conditions.length) return;
    const condition = exceptId ? and(or(...conditions), ne(employeeTypes.id, exceptId)) : or(...conditions);
    const [duplicate] = await this.db.db.select({ code: employeeTypes.code, name: employeeTypes.name }).from(employeeTypes).where(condition).limit(1);
    if (!duplicate) return;
    if (code && duplicate.code.toLowerCase() === code.toLowerCase()) throw new ConflictException(`Mã loại nhân viên "${code}" đã tồn tại`);
    throw new ConflictException(`Loại nhân viên "${duplicate.name}" đã tồn tại`);
  }

  async create(dto: CreateEmployeeTypeDto) {
    const code = dto.code.trim().toUpperCase();
    const name = dto.name.trim();
    await this.assertUnique(code, name);
    let sortOrder = dto.sortOrder;
    if (sortOrder === undefined) {
      const [max] = await this.db.db.select({ max: sql<number>`coalesce(max(${employeeTypes.sortOrder}), 0)::int` }).from(employeeTypes);
      sortOrder = (max?.max ?? 0) + 1;
    }
    const [row] = await this.db.db.insert(employeeTypes).values({ code, name, sortOrder, active: dto.active ?? true, note: dto.note ?? '' }).returning();
    return row;
  }

  async update(id: number, dto: UpdateEmployeeTypeDto) {
    await this.findOne(id);
    const code = dto.code?.trim().toUpperCase();
    const name = dto.name?.trim();
    await this.assertUnique(code, name, id);
    const [row] = await this.db.db
      .update(employeeTypes)
      .set({
        ...(code ? { code } : {}),
        ...(name ? { name } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
        ...(dto.note !== undefined ? { note: dto.note } : {}),
        updatedAt: new Date(),
      })
      .where(eq(employeeTypes.id, id))
      .returning();
    return row;
  }

  async remove(id: number) {
    const current = await this.findOne(id);
    const [{ total } = { total: 0 }] = await this.db.db.select({ total: sql<number>`count(*)::int` }).from(users).where(eq(users.employeeTypeId, id));
    if (total > 0) throw new ConflictException(`Đang có ${total} người dùng thuộc loại "${current.name}" — hãy đổi loại nhân viên của các hồ sơ đó hoặc tắt "Đang sử dụng"`);
    await this.db.db.delete(employeeTypes).where(eq(employeeTypes.id, id));
    return { message: `Đã xoá loại nhân viên "${current.name}"` };
  }
}
