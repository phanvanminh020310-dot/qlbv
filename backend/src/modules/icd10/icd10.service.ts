import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { buildPage } from '../../common/dto/query.dto';
import { DbService } from '../../db/db.service';
import { icd10Codes } from '../../db/schema';
import { normalizeText, parseIcd10 } from './icd10.util';

@Injectable()
export class Icd10Service {
  constructor(private readonly db: DbService) {}
  async list(q: any) {
    const where: SQL[] = [];
    const term = String(q.q ?? '').trim();
    if (term) {
      const n = normalizeText(term).replace(/[%_\\]/g, '\\$&');
      where.push(or(ilike(icd10Codes.codeNormalized, `${term.toUpperCase()}%`),
        ilike(icd10Codes.nameNormalized, `%${n}%`)) as SQL);
    }
    if (q.chapter) where.push(eq(icd10Codes.chapterCode, String(q.chapter)));
    if (q.active !== undefined && q.active !== '') where.push(eq(icd10Codes.active, q.active === true || q.active === 'true'));
    const cond = where.length ? and(...where) : undefined;
    const [{ total } = { total: 0 }] = await this.db.db.select({ total: sql<number>`count(*)::int` }).from(icd10Codes).where(cond);
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(200, Math.max(1, Number(q.pageSize ?? 50)));
    const sortCol = q.sortBy === 'name' ? icd10Codes.name : icd10Codes.codeNormalized;
    const rows = await this.db.db.select().from(icd10Codes).where(cond)
      .orderBy(q.sortDir === 'desc' ? desc(sortCol) : asc(sortCol))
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
  /** Gợi ý nhanh cho ô chọn liên kết: ưu tiên mã khớp chính xác/tiền tố, rồi tên không dấu. */
  search(q: string, limit = 20) {
    const term = String(q ?? '').trim();
    if (!term) return [];
    const n = normalizeText(term).replace(/[%_\\]/g, '\\$&');
    return this.db.db.select({ id: icd10Codes.id, code: icd10Codes.code, codeNormalized: icd10Codes.codeNormalized, name: icd10Codes.name })
      .from(icd10Codes)
      .where(and(eq(icd10Codes.active, true),
        or(ilike(icd10Codes.codeNormalized, `${term.toUpperCase()}%`), ilike(icd10Codes.nameNormalized, `%${n}%`)) as SQL))
      .orderBy(sql`case when ${icd10Codes.codeNormalized} = ${term.toUpperCase()} then 0
        when ${icd10Codes.codeNormalized} ilike ${term.toUpperCase() + '%'} then 1 else 2 end`,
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
    return row;
  }
  async update(id: number, dto: any) {
    const [cur] = await this.db.db.select().from(icd10Codes).where(eq(icd10Codes.id, id)).limit(1);
    if (!cur) throw new NotFoundException('Không tìm thấy mã ICD10');
    const parsed = parseIcd10(String(dto.code ?? cur.code), String(dto.name ?? cur.name));
    if (!parsed) throw new BadRequestException('Mã ICD10 hoặc tên không hợp lệ');
    const [row] = await this.db.db.update(icd10Codes)
      .set({ ...parsed, ...(dto.active !== undefined ? { active: dto.active } : {}), updatedAt: new Date() })
      .where(eq(icd10Codes.id, id)).returning();
    return row;
  }
  async remove(id: number) {
    const [row] = await this.db.db.update(icd10Codes)
      .set({ active: false, updatedAt: new Date() }).where(eq(icd10Codes.id, id)).returning();
    if (!row) throw new NotFoundException('Không tìm thấy mã ICD10');
    return { message: `Đã ngừng dùng mã ${row.code} (giữ dữ liệu để liên kết cũ không mất)` };
  }
  async exportRows() {
    return this.db.db.select({ code: icd10Codes.code, name: icd10Codes.name,
      chapter: icd10Codes.chapterCode, chapterName: icd10Codes.chapterName, active: icd10Codes.active })
      .from(icd10Codes).orderBy(asc(icd10Codes.codeNormalized));
  }
}
