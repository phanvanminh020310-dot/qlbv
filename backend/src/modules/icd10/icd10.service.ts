import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { buildPage } from '../../common/dto/query.dto';
import {
  assertFilterColumn,
  columnFilterConditions,
  columnSortOrder,
  distinctFilterValues,
  prepareFilterValuesListQuery,
  type FilterValuesQuery,
} from '../../common/excel-column-filter';
import { escapeLike } from '../../common/user-options';
import { DbService } from '../../db/db.service';
import { auditLogs, icd10Codes } from '../../db/schema';
import { normalizeText, parseIcd10 } from './icd10.util';

@Injectable()
export class Icd10Service {
  constructor(private readonly db: DbService) {}
  /** Danh sách trắng cột lọc Excel (dùng chung list/export/filter-values). */
  private icdExprs() {
    return { code: icd10Codes.code, name: icd10Codes.name, chapterCode: icd10Codes.chapterCode,
      chapterName: icd10Codes.chapterName, blockCode: icd10Codes.blockCode, level: icd10Codes.level,
      isLeaf: icd10Codes.isLeaf, active: icd10Codes.active };
  }

  /** Điều kiện danh sách ICD10 — list/export/filter-values dùng chung. */
  private listWhere(q: any): SQL[] {
    const where: SQL[] = [];
    const term = String(q.q ?? '').trim();
    if (term) {
      const n = normalizeText(term).replace(/[%_\\]/g, '\\$&');
      where.push(or(ilike(icd10Codes.codeNormalized, `${escapeLike(term.toUpperCase())}%`),
        ilike(icd10Codes.nameNormalized, `%${n}%`)) as SQL);
    }
    if (q.chapter) where.push(eq(icd10Codes.chapterCode, String(q.chapter)));
    if (q.active !== undefined && q.active !== '') where.push(eq(icd10Codes.active, q.active === true || q.active === 'true'));
    where.push(...columnFilterConditions(q.colFilters, this.icdExprs()));
    return where;
  }

  /** Giá trị phân biệt cho popup lọc cột ICD10. */
  async filterValues(query: FilterValuesQuery) {
    const { column, valueQ, offset, limit, listQuery } = prepareFilterValuesListQuery(query, {
      chapterCode: ['chapter'], chapterName: ['chapter'], active: ['active'],
    });
    const expr = assertFilterColumn(column, this.icdExprs());
    const labels = column === 'active' ? { true: 'Đang dùng', false: 'Ngừng dùng' }
      : column === 'isLeaf' ? { true: 'Mã chi tiết', false: 'Mã nhóm' } : undefined;
    return distinctFilterValues(this.db.db, icd10Codes, expr, this.listWhere(listQuery), { valueQ, offset, limit, labels });
  }

  async list(q: any) {
    const icdExprs = this.icdExprs();
    const where = this.listWhere(q);
    const cond = where.length ? and(...where) : undefined;
    const [{ total } = { total: 0 }] = await this.db.db.select({ total: sql<number>`count(*)::int` }).from(icd10Codes).where(cond);
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(200, Math.max(1, Number(q.pageSize ?? 50)));
    const sortCol = q.sortBy === 'name' ? icd10Codes.name : icd10Codes.codeNormalized;
    const rows = await this.db.db.select().from(icd10Codes).where(cond)
      .orderBy(columnSortOrder(q.sortBy, q.sortDir, icdExprs) ?? (q.sortDir === 'desc' ? desc(sortCol) : asc(sortCol)))
      .limit(pageSize).offset((page - 1) * pageSize);
    return buildPage(rows, total, page, pageSize);
  }
  chapters() {
    return this.db.db.select({ chapterCode: icd10Codes.chapterCode, chapterName: icd10Codes.chapterName,
      total: sql<number>`count(*)::int` }).from(icd10Codes)
      .groupBy(icd10Codes.chapterCode, icd10Codes.chapterName).orderBy(asc(icd10Codes.chapterCode));
  }
  async lookup(code: string) {
    const normalized = code.trim().toUpperCase().replace(/[†*]$/, '');
    const [row] = await this.db.db.select().from(icd10Codes)
      .where(eq(icd10Codes.codeNormalized, normalized)).limit(1);
    if (!row) throw new NotFoundException(`Không tìm thấy mã ICD10 "${code}"`);
    return row;
  }
  /** Tra cứu nhiều mã một lượt (chi tiết ca BHYT): trả cả mã không có trong danh mục. */
  async lookupBatch(codesIn: string[]) {
    const codes = [...new Set((codesIn ?? []).map((c) => String(c).trim().toUpperCase().replace(/[†*]$/, '')).filter(Boolean))].slice(0, 200);
    if (!codes.length) return [];
    const rows = await this.db.db.select({ code: icd10Codes.code, codeNormalized: icd10Codes.codeNormalized,
      name: icd10Codes.name, chapterCode: icd10Codes.chapterCode, chapterName: icd10Codes.chapterName,
      isLeaf: icd10Codes.isLeaf, active: icd10Codes.active })
      .from(icd10Codes).where(inArray(icd10Codes.codeNormalized, codes));
    const byCode = new Map(rows.map((r) => [r.codeNormalized, r]));
    return codes.map((code) => {
      const r = byCode.get(code);
      return r ? { ...r, code, found: true } : { code, found: false, name: null };
    });
  }
  /** Gợi ý nhanh cho ô chọn liên kết: ưu tiên mã khớp chính xác/tiền tố, rồi tên không dấu. */
  search(q: string, limit = 20) {
    const term = String(q ?? '').trim();
    if (!term) return [];
    const n = normalizeText(term).replace(/[%_\\]/g, '\\$&');
    return this.db.db.select({ id: icd10Codes.id, code: icd10Codes.code, codeNormalized: icd10Codes.codeNormalized, name: icd10Codes.name })
      .from(icd10Codes)
      .where(and(eq(icd10Codes.active, true),
        or(ilike(icd10Codes.codeNormalized, `${escapeLike(term.toUpperCase())}%`), ilike(icd10Codes.nameNormalized, `%${n}%`)) as SQL))
      .orderBy(sql`case when ${icd10Codes.codeNormalized} = ${term.toUpperCase()} then 0
        when ${icd10Codes.codeNormalized} ilike ${escapeLike(term.toUpperCase()) + '%'} then 1 else 2 end`,
        asc(icd10Codes.codeNormalized))
      .limit(Math.min(50, Math.max(1, limit)));
  }
  async create(dto: any) {
    const parsed = parseIcd10(String(dto.code ?? ''), String(dto.name ?? ''));
    if (!parsed) throw new BadRequestException('Mã ICD10 hoặc tên không hợp lệ');
    const [dup] = await this.db.db.select({ id: icd10Codes.id }).from(icd10Codes)
      .where(eq(icd10Codes.codeNormalized, parsed.codeNormalized)).limit(1);
    if (dup) throw new ConflictException(`Mã ICD10 "${parsed.codeNormalized}" đã tồn tại`);
    const [row] = await this.db.db.insert(icd10Codes)
      .values({ ...parsed, active: dto.active ?? true, source: 'Nhập tay', version: '' }).returning();
    if (parsed.parentCode) await this.refreshLeaf(parsed.parentCode);
    return row;
  }
  async update(id: number, dto: any) {
    const [cur] = await this.db.db.select().from(icd10Codes).where(eq(icd10Codes.id, id)).limit(1);
    if (!cur) throw new NotFoundException('Không tìm thấy mã ICD10');
    const parsed = parseIcd10(String(dto.code ?? cur.code), String(dto.name ?? cur.name));
    if (!parsed) throw new BadRequestException('Mã ICD10 hoặc tên không hợp lệ');
    const [dup] = await this.db.db.select({ id: icd10Codes.id }).from(icd10Codes)
      .where(and(eq(icd10Codes.codeNormalized, parsed.codeNormalized), ne(icd10Codes.id, id))).limit(1);
    if (dup) throw new ConflictException(`Mã ICD10 "${parsed.codeNormalized}" đã tồn tại`);
    const [row] = await this.db.db.update(icd10Codes)
      .set({ ...parsed,
        ...(dto.chapterCode ? { chapterCode: String(dto.chapterCode) } : {}),
        ...(dto.chapterName ? { chapterName: String(dto.chapterName) } : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}), updatedAt: new Date() })
      .where(eq(icd10Codes.id, id)).returning();
    if (parsed.parentCode) await this.refreshLeaf(parsed.parentCode);
    if (cur.parentCode && cur.parentCode !== parsed.parentCode) await this.refreshLeaf(cur.parentCode);
    return row;
  }
  async remove(id: number) {
    const [row] = await this.db.db.update(icd10Codes)
      .set({ active: false, updatedAt: new Date() }).where(eq(icd10Codes.id, id)).returning();
    if (!row) throw new NotFoundException('Không tìm thấy mã ICD10');
    return { message: `Đã ngừng dùng mã ${row.code} (giữ dữ liệu để liên kết cũ không mất)` };
  }
  async exportRows(q: any = {}) {
    const where = this.listWhere(q);
    return this.db.db.select({ code: icd10Codes.code, name: icd10Codes.name,
      chapter: icd10Codes.chapterCode, chapterName: icd10Codes.chapterName, active: icd10Codes.active })
      .from(icd10Codes).where(where.length ? and(...where) : undefined).orderBy(asc(icd10Codes.codeNormalized));
  }
  async detail(id: number) {
    const [row] = await this.db.db.select().from(icd10Codes).where(eq(icd10Codes.id, id)).limit(1);
    if (!row) throw new NotFoundException('Không tìm thấy mã ICD10');
    const parent = row.parentCode ? (await this.db.db.select().from(icd10Codes)
      .where(eq(icd10Codes.codeNormalized, row.parentCode)).limit(1))[0] ?? null : null;
    const children = await this.db.db.select().from(icd10Codes)
      .where(eq(icd10Codes.parentCode, row.codeNormalized)).orderBy(asc(icd10Codes.codeNormalized)).limit(200);
    const history = await this.db.db.select({ id: auditLogs.id, action: auditLogs.action,
      description: auditLogs.description, fullName: auditLogs.fullName, username: auditLogs.username, createdAt: auditLogs.createdAt })
      .from(auditLogs).where(and(eq(auditLogs.entity, 'icd10_code'), eq(auditLogs.entityId, String(id))))
      .orderBy(desc(auditLogs.createdAt)).limit(20);
    return { ...row, parent, children, history };
  }
  async setStatus(id: number, active: boolean) {
    const [row] = await this.db.db.update(icd10Codes).set({ active, updatedAt: new Date() })
      .where(eq(icd10Codes.id, id)).returning();
    if (!row) throw new NotFoundException('Không tìm thấy mã ICD10');
    return row;
  }
  /** Xóa hẳn: chỉ khi không có mã con và không bảng nào tham chiếu (quét khóa ngoại động). */
  async removePermanent(id: number) {
    const [row] = await this.db.db.select().from(icd10Codes).where(eq(icd10Codes.id, id)).limit(1);
    if (!row) throw new NotFoundException('Không tìm thấy mã ICD10');
    const [{ n: childCount } = { n: 0 }] = await this.db.db.select({ n: sql<number>`count(*)::int` })
      .from(icd10Codes).where(eq(icd10Codes.parentCode, row.codeNormalized));
    if (childCount > 0) throw new ConflictException(`Mã ${row.code} có ${childCount} mã con, chỉ được ngừng dùng`);
    const fks: any = await this.db.db.execute(sql`
      select tc.table_name as tbl, kcu.column_name as col
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu on tc.constraint_name = kcu.constraint_name
      join information_schema.constraint_column_usage ccu on tc.constraint_name = ccu.constraint_name
      where tc.constraint_type = 'FOREIGN KEY' and ccu.table_name = 'icd10_codes'`);
    for (const fk of (fks.rows ?? fks)) {
      const r: any = await this.db.db.execute(sql.raw(
        `select count(*)::int as n from "${fk.tbl}" where "${fk.col}" = ${Number(id)}`));
      const n = (r.rows ?? r)[0]?.n ?? 0;
      if (n > 0) throw new ConflictException(`Mã ${row.code} đang được ${n} bản ghi ở bảng ${fk.tbl} tham chiếu, chỉ được ngừng dùng`);
    }
    await this.db.db.delete(icd10Codes).where(eq(icd10Codes.id, id));
    if (row.parentCode) await this.refreshLeaf(row.parentCode);
    return { message: `Đã xóa hẳn mã ${row.code}` };
  }
  private async refreshLeaf(codeNormalized: string) {
    const [{ n } = { n: 0 }] = await this.db.db.select({ n: sql<number>`count(*)::int` })
      .from(icd10Codes).where(eq(icd10Codes.parentCode, codeNormalized));
    await this.db.db.update(icd10Codes).set({ isLeaf: n === 0 })
      .where(eq(icd10Codes.codeNormalized, codeNormalized));
  }
  /** Xem trước nhập CSV/Excel: phân loại thêm mới / cập nhật / trùng trong file / lỗi. */
  async importPreview(rowsIn: any[]) {
    const seen = new Set<string>(); const items: any[] = [];
    let create = 0, update = 0, dupInFile = 0, invalid = 0;
    const parsedRows = (rowsIn ?? []).slice(0, 30000).map((r) => ({ r, parsed: parseIcd10(String(r.code ?? ''), String(r.name ?? '')) }));
    // Tra tên hiện có theo lô: tệp 30.000 mã trước đây là 30.000 truy vấn nối tiếp.
    const codes = [...new Set(parsedRows.flatMap(({ parsed }) => (parsed ? [parsed.codeNormalized] : [])))];
    const currentNames = new Map<string, string>();
    for (let i = 0; i < codes.length; i += 5000) {
      const found = await this.db.db.select({ code: icd10Codes.codeNormalized, name: icd10Codes.name }).from(icd10Codes)
        .where(inArray(icd10Codes.codeNormalized, codes.slice(i, i + 5000)));
      for (const f of found) currentNames.set(f.code, f.name);
    }
    for (const [i, { r, parsed }] of parsedRows.entries()) {
      if (!parsed) { invalid++; items.push({ row: i + 1, code: r.code, name: r.name, status: 'invalid' }); continue; }
      if (seen.has(parsed.codeNormalized)) { dupInFile++; items.push({ row: i + 1, ...parsed, status: 'dup-file' }); continue; }
      seen.add(parsed.codeNormalized);
      const curName = currentNames.get(parsed.codeNormalized);
      if (curName !== undefined) { update++; items.push({ row: i + 1, ...parsed, status: curName === parsed.name ? 'unchanged' : 'update' }); }
      else { create++; items.push({ row: i + 1, ...parsed, status: 'create' }); }
    }
    return { total: items.length, create, update, dupInFile, invalid, items: items.slice(0, 200) };
  }
  async importApply(rowsIn: any[]) {
    const seen = new Set<string>(); let created = 0, updated = 0, skipped = 0;
    const parsedRows: NonNullable<ReturnType<typeof parseIcd10>>[] = [];
    for (const r of (rowsIn ?? []).slice(0, 30000)) {
      const parsed = parseIcd10(String(r.code ?? ''), String(r.name ?? ''));
      if (!parsed || seen.has(parsed.codeNormalized)) { skipped++; continue; }
      seen.add(parsed.codeNormalized);
      parsedRows.push(parsed);
    }
    await this.db.db.transaction(async (tx) => {
      // Mã trong lô đã lọc trùng nên ghi gộp an toàn; vẫn một giao dịch như trước.
      for (let i = 0; i < parsedRows.length; i += 500) {
        const res = await tx.insert(icd10Codes)
          .values(parsedRows.slice(i, i + 500).map((parsed) => ({ ...parsed, active: true, source: 'Nhập file', version: '' })))
          .onConflictDoUpdate({ target: icd10Codes.codeNormalized,
            set: { code: sql`excluded.code`, name: sql`excluded.name`, nameNormalized: sql`excluded.name_normalized`, updatedAt: new Date() } })
          .returning({ createdAt: icd10Codes.createdAt, updatedAt: icd10Codes.updatedAt });
        for (const row of res) {
          if (Math.abs(row.createdAt.getTime() - row.updatedAt.getTime()) < 1000) created++; else updated++;
        }
      }
    });
    return { created, updated, skipped };
  }
}
