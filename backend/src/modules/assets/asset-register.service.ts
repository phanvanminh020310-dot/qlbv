import { BadRequestException, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import * as ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import type { AccessContext } from '../../common/types/access-context';
import { DbService, type Tx } from '../../db/db.service';
import {
  assetCategories,
  assetDepreciationLines,
  assetDepreciationRuns,
  assetFundingSources,
  assetLocations,
  assetModels,
  assetRegisterAliases,
  assetRegisterColumns,
  assetRegisterRows,
  assetTransactionItems,
  assetTransactions,
  assets,
  departments,
} from '../../db/schema';
import { normalizeVN } from '../hsba/hsba.service';
import { normalizeKey } from '../users/user-import.parser';
import { AssetsService, type AssetListQuery } from './assets.service';
import {
  applyFormulas,
  type Cells,
  columnRole,
  type ColumnType,
  defaultOptions,
  defaultRegisterColumns,
  defaultType,
  displayLevels,
  field,
  isNumericRole,
  type KhoaLine,
  type ModelLine,
  parseDsMay,
  parseNumber,
  qualityMismatch,
  registerCodeHeader,
  type Role,
  roleIndex,
  separator,
} from './ds-may';
import { categoryMatcher, deptMatcher, fundingMatcher, type Match, slug, stripKey } from './register-matching';

type Options = { dryRun: boolean; updateExisting: boolean; relink?: boolean };
export type RegisterExtras = { models?: ModelLine[]; khoa?: KhoaLine[] };
export type AliasKind = 'DEPT' | 'CATEGORY' | 'FUNDING';
export type ColumnMeta = {
  id: number | null;
  path: string;
  levels: string[];
  role: Role;
  type: ColumnType;
  options: string[];
  hidden: boolean;
  order: number;
  note: string;
};
type MapEntry = { value: string; count: number; target: { id: number; label: string; via: string } | null; create?: string };
const conditionByGrade = ['TOT', 'KHA', 'TRUNG_BINH', 'KEM', 'HONG'];
const softStatuses = ['TRONG_KHO', 'DANG_SU_DUNG'];
const isoDate = (v: string) => {
  const iso = v.replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (_, d, m, y) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`);
  const parsed = new Date(iso + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
};

@Injectable()
export class AssetRegisterService {
  constructor(
    private readonly db: DbService,
    private readonly service: AssetsService,
  ) {}

  /* ------------------------------------------------------------ Tiêu chí (cột) */

  async schema(): Promise<ColumnMeta[]> {
    const rows = await this.db.db.select().from(assetRegisterColumns).orderBy(asc(assetRegisterColumns.id));
    const byPath = new Map(rows.map((r) => [r.path, r]));
    const paths = [...new Set([...rows.map((r) => r.path), ...defaultRegisterColumns])];
    return paths
      .map((path) => {
        const r = byPath.get(path);
        const role = columnRole(path);
        const def = defaultRegisterColumns.indexOf(path);
        return {
          id: r?.id ?? null,
          path,
          levels: displayLevels(path),
          role,
          type: (r?.dataType || defaultType(role)) as ColumnType,
          options: r?.options?.length ? r.options : (defaultOptions[role] ?? []),
          hidden: r?.hidden ?? false,
          order: r?.sortOrder || (def >= 0 ? (def + 1) * 10 : 10000 + (r?.id ?? 0)),
          note: r?.note ?? '',
        };
      })
      .sort((a, b) => a.order - b.order || a.path.localeCompare(b.path));
  }

  async columns() {
    return (await this.schema()).map((c) => c.path);
  }

  /** Thêm/sửa tiêu chí: kiểu dữ liệu, danh sách chọn, ẩn, thứ tự. Không đổi tên đường dẫn để giữ dữ liệu cũ. */
  async saveColumn(body: { path?: string; dataType?: string; options?: unknown; hidden?: boolean; note?: string; sortOrder?: number }) {
    const path = String(body?.path ?? '').replace(/\s+/g, ' ').trim();
    const parts = path.split(separator).map((p) => p.trim());
    if (parts.length < 2 || parts.some((p) => !p) || path.length > 240)
      throw new BadRequestException('Tiêu chí cần dạng "Nhóm › Tiêu chí" (tối đa 240 ký tự).');
    const types = ['', 'text', 'number', 'money', 'date', 'select'];
    if (body.dataType !== undefined && !types.includes(body.dataType)) throw new BadRequestException('Kiểu dữ liệu không hợp lệ.');
    const options = Array.isArray(body.options)
      ? [...new Set(body.options.map((o) => String(o).trim()).filter(Boolean))].slice(0, 200)
      : undefined;
    const set = {
      ...(body.dataType !== undefined ? { dataType: body.dataType } : {}),
      ...(options ? { options } : {}),
      ...(typeof body.hidden === 'boolean' ? { hidden: body.hidden } : {}),
      ...(typeof body.note === 'string' ? { note: body.note.slice(0, 500) } : {}),
      ...(Number.isInteger(body.sortOrder) ? { sortOrder: Number(body.sortOrder) } : {}),
    };
    const fallback = (await this.schema()).find((c) => c.path === path);
    await this.db.db
      .insert(assetRegisterColumns)
      .values({ path, sortOrder: fallback?.order ?? 10000, ...set })
      .onConflictDoUpdate({ target: assetRegisterColumns.path, set: Object.keys(set).length ? set : { path } });
    return (await this.schema()).find((c) => c.path === path);
  }

  /* ------------------------------------------------------------ Đọc */

  private filter(query: AssetListQuery, user: AccessContext) {
    const keyword = normalizeVN(query.q ?? '');
    return and(
      ...this.service.buildWhere({ ...query, q: '', includeDeleted: false }, user),
      keyword
        ? or(
            sql`to_tsvector('simple', ${assetRegisterRows.searchText}) @@ plainto_tsquery('simple', ${keyword})`,
            sql`${assets.searchText} like ${'%' + keyword + '%'}`,
            sql`${assetRegisterRows.searchText} like ${'%' + keyword + '%'}`,
          )
        : undefined,
    );
  }

  async list(query: AssetListQuery, user: AccessContext) {
    const where = this.filter(query, user);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
    const page = Math.max(1, Number(query.page) || 1);
    const [items, [total]] = await Promise.all([
      this.db.db
        .select({ id: assets.id, code: assets.code, name: assets.name, cells: assetRegisterRows.cells })
        .from(assetRegisterRows)
        .innerJoin(assets, eq(assets.id, assetRegisterRows.assetId))
        .where(where)
        .orderBy(asc(assets.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      this.db.db
        .select({ n: sql<number>`count(*)::int` })
        .from(assetRegisterRows)
        .innerJoin(assets, eq(assets.id, assetRegisterRows.assetId))
        .where(where),
    ]);
    return { items, total: total.n };
  }

  private records(query: AssetListQuery, user: AccessContext) {
    return this.db.db
      .select({
        id: assets.id,
        code: assets.code,
        name: assets.name,
        status: assets.status,
        condition: assets.condition,
        originalCost: assets.originalCost,
        departmentId: assets.departmentId,
        departmentName: departments.name,
        departmentCode: departments.code,
        headName: departments.headName,
        cells: assetRegisterRows.cells,
      })
      .from(assetRegisterRows)
      .innerJoin(assets, eq(assets.id, assetRegisterRows.assetId))
      .leftJoin(departments, eq(departments.id, assets.departmentId))
      .where(this.filter(query, user))
      .orderBy(asc(assets.id))
      .limit(10000);
  }

  /** Toàn bộ sổ trong phạm vi người dùng — bảng kiểu Excel lọc/sắp/nhóm ngay trên trình duyệt. */
  async sheet(query: AssetListQuery, user: AccessContext) {
    const [columns, rows] = await Promise.all([this.schema(), this.records(query, user)]);
    const roles = roleIndex(columns.map((c) => c.path));
    return {
      columns,
      rows: rows.map(({ headName: _h, departmentCode: _c, ...r }) => ({ ...r, mismatch: qualityMismatch(r.cells, roles) || undefined })),
    };
  }

  /* ------------------------------------------------------------ Ghi từ web */

  async save(input: { cells?: Cells; previous?: Cells }, user: AccessContext, id?: number) {
    if (!input?.cells || typeof input.cells !== 'object' || Array.isArray(input.cells))
      throw new BadRequestException('Thiếu tiêu chí.');
    const columns = [...new Set([...(await this.columns()), ...Object.keys(input.cells)])];
    if (
      columns.some((k) => !k.includes(separator) || k.length > 240) ||
      Object.values(input.cells).some((v) => typeof v !== 'string')
    ) {
      throw new BadRequestException('Mỗi tiêu chí cần có nhóm, tên và giá trị văn bản.');
    }
    // Công thức như sổ gốc: W = S + T − U, X = W × K.
    const cells = applyFormulas(input.cells, input.previous, roleIndex(columns));
    const clear = Object.keys(cells).filter((k) => cells[k] === '' && !!input.previous?.[k]);
    const code = id ? (await this.service.getRaw(id, user)).code : 'DS-' + randomUUID().toUpperCase();
    const grid = [
      [registerCodeHeader, ...columns],
      [code, ...columns.map((k) => cells[k] ?? '')],
    ];
    const result = await this.import(
      grid,
      { dryRun: false, updateExisting: !!id },
      user,
      id ? { id, previous: input.previous, clear } : undefined,
    );
    if (result.dryRun)
      throw new BadRequestException(result.rows?.flatMap((r) => r.errors).join(' ') || 'Dữ liệu không hợp lệ.');
    const [saved] = await this.db.db
      .select({ id: assets.id, cells: assetRegisterRows.cells })
      .from(assets)
      .innerJoin(assetRegisterRows, eq(assetRegisterRows.assetId, assets.id))
      .where(and(isNull(assets.deletedAt), sql`upper(${assets.code}) = ${code}`));
    return { code, id: saved?.id, cells: saved?.cells, warnings: result.rows?.flatMap((r) => r.warnings) ?? [] };
  }

  /* ------------------------------------------------------------ Đối chiếu danh mục */

  private async catalogs() {
    const [depts, cats, funds, locs, aliases, models] = await Promise.all([
      this.db.db
        .select({ id: departments.id, code: departments.code, name: departments.name, shortName: departments.shortName })
        .from(departments)
        .where(isNull(departments.deletedAt))
        .orderBy(asc(departments.code)),
      this.db.db.select().from(assetCategories).where(eq(assetCategories.active, true)).orderBy(asc(assetCategories.path)),
      this.db.db.select().from(assetFundingSources).where(eq(assetFundingSources.active, true)),
      this.db.db.select().from(assetLocations).where(eq(assetLocations.active, true)),
      this.db.db.select().from(assetRegisterAliases),
      this.db.db.select().from(assetModels).orderBy(asc(assetModels.sortOrder)),
    ]);
    const aliasMap = (kind: AliasKind) =>
      new Map(aliases.filter((a) => a.kind === kind).map((a) => [a.aliasKey, a.targetId] as const));
    return { depts, cats, funds, locs, aliases, models, aliasMap };
  }

  /** Bảng đối chiếu trên dữ liệu đã lưu: giá trị trong sổ, số dòng, mục khớp hiện tại. */
  async mapping(user: AccessContext) {
    const [c, rows, columns] = await Promise.all([this.catalogs(), this.records({}, user), this.columns()]);
    const roles = roleIndex(columns);
    const dept = deptMatcher(c.depts, c.aliasMap('DEPT'));
    const category = categoryMatcher(c.cats, c.aliasMap('CATEGORY'));
    const funding = fundingMatcher(c.funds, c.aliasMap('FUNDING'));
    const models = new Map(c.models.map((m) => [m.code.toUpperCase(), m]));
    const groupOf = (cells: Cells) => {
      const m = models.get((cells[roles.GROUP_CODE ?? ''] ?? '').toUpperCase());
      return m?.groupName || cells[roles.TYPE ?? ''] || '';
    };
    const collect = (pick: (cells: Cells) => string, find: (v: string) => Match | null, create = false) => {
      const counts = new Map<string, number>();
      for (const r of rows) {
        const v = pick(r.cells)?.trim();
        if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      return [...counts]
        .map(([value, count]): MapEntry => {
          const m = find(value);
          return { value, count, target: m, ...(create && !m ? { create: 'CNTT-' + slug(value) } : {}) };
        })
        .sort((a, b) => Number(!!a.target) - Number(!!b.target) || b.count - a.count);
    };
    const linked = rows.filter((r) => r.departmentId).length;
    return {
      total: rows.length,
      linked,
      departments: collect((x) => x[roles.DEPT ?? ''], dept),
      categories: collect(groupOf, category, true),
      funding: collect((x) => x[roles.FUNDING ?? ''], funding),
      options: {
        DEPT: c.depts.map((d) => ({ id: d.id, label: d.name + (d.code ? ` (${d.code})` : '') })),
        CATEGORY: c.cats.map((x) => ({ id: x.id, label: '— '.repeat(Math.max(0, x.level - 1)) + x.name + ` (${x.code})` })),
        FUNDING: c.funds.map((x) => ({ id: x.id, label: x.name + ` (${x.code})` })),
      },
    };
  }

  async setAlias(body: { kind?: string; alias?: string; targetId?: number | null }, user: AccessContext) {
    const kind = String(body?.kind ?? '') as AliasKind;
    const alias = String(body?.alias ?? '').replace(/\s+/g, ' ').trim();
    if (!['DEPT', 'CATEGORY', 'FUNDING'].includes(kind) || !alias || alias.length > 200)
      throw new BadRequestException('Thiếu loại đối chiếu hoặc giá trị.');
    const aliasKey = normalizeKey(alias);
    if (!body.targetId) {
      await this.db.db
        .delete(assetRegisterAliases)
        .where(and(eq(assetRegisterAliases.kind, kind), eq(assetRegisterAliases.aliasKey, aliasKey)));
      return { ok: true };
    }
    const table = kind === 'DEPT' ? departments : kind === 'CATEGORY' ? assetCategories : assetFundingSources;
    const [target] = await this.db.db.select({ id: table.id }).from(table).where(eq(table.id, Number(body.targetId)));
    if (!target) throw new BadRequestException('Mục đích không tồn tại.');
    if (kind === 'DEPT' && !this.service.canSeeAll(user) && !this.service.scopeDeptIds(user).includes(target.id))
      throw new BadRequestException('Khoa ngoài phạm vi quản lý.');
    await this.db.db
      .insert(assetRegisterAliases)
      .values({ kind, alias, aliasKey, targetId: target.id, createdBy: user.id })
      .onConflictDoUpdate({
        target: [assetRegisterAliases.kind, assetRegisterAliases.aliasKey],
        set: { alias, targetId: target.id, createdBy: user.id },
      });
    return { ok: true };
  }

  /** Chạy lại liên kết trên dữ liệu đã nhập: điền khoa, loại, vị trí, nguồn KP, nguyên giá, trạng thái còn trống. */
  async relink(user: AccessContext, dryRun: boolean) {
    const [columns, rows] = await Promise.all([this.columns(), this.records({}, user)]);
    if (!rows.length) return { dryRun, blocked: false, summary: { total: 0, create: 0, update: 0, error: 0, columns, newSuppliers: [], sheet: 'DSMay' }, rows: [] };
    const grid = [[registerCodeHeader, ...columns], ...rows.map((r) => [r.code, ...columns.map((p) => r.cells[p] ?? '')])];
    return this.import(grid, { dryRun, updateExisting: true, relink: true }, user);
  }

  async models() {
    return this.db.db
      .select({
        id: assetModels.id,
        code: assetModels.code,
        name: assetModels.name,
        groupName: assetModels.groupName,
        unit: assetModels.unit,
        unitPrice: assetModels.unitPrice,
        categoryId: assetModels.categoryId,
        categoryName: assetCategories.name,
      })
      .from(assetModels)
      .leftJoin(assetCategories, eq(assetCategories.id, assetModels.categoryId))
      .orderBy(asc(assetModels.sortOrder), asc(assetModels.code));
  }

  /* ------------------------------------------------------------ Tổng hợp KK_THTB */

  async summary(query: AssetListQuery, user: AccessContext) {
    const [columns, rows, models] = await Promise.all([this.columns(), this.records(query, user), this.models()]);
    const roles = roleIndex(columns);
    const num = (cells: Cells, r: Role) => (roles[r] ? (parseNumber(cells[roles[r]!]) ?? 0) : 0);
    const keys = ['open', 'inc', 'dec', 'book', 'actual', 'amount', 'surplus', 'short', 'q1', 'q2', 'q3', 'q4', 'q5'] as const;
    type Totals = Record<(typeof keys)[number], number>;
    const zero = (): Totals => Object.fromEntries(keys.map((k) => [k, 0])) as Totals;
    const byModel = new Map(models.map((m) => [m.code.toUpperCase(), m]));
    const items = new Map<string, { code: string; name: string; unit: string; price: number; group: string; totals: Totals }>();
    const add = (code: string, group: string, name: string, unit: string, price: number) => {
      if (!items.has(code)) items.set(code, { code, name, unit, price, group, totals: zero() });
      return items.get(code)!;
    };
    if (!query.departmentId) for (const m of models) add(m.code.toUpperCase(), m.groupName || 'Khác', m.name, m.unit, m.unitPrice);
    for (const r of rows) {
      const code = (r.cells[roles.GROUP_CODE ?? ''] ?? '').trim().toUpperCase() || '(chưa có mã)';
      const m = byModel.get(code);
      const price = num(r.cells, 'PRICE') || m?.unitPrice || 0;
      const item = add(code, m?.groupName || r.cells[roles.TYPE ?? ''] || 'Khác', m?.name || r.cells[roles.TYPE ?? ''] || code, m?.unit || 'Cái', m?.unitPrice || price);
      const t = item.totals;
      const actual = roles.ACTUAL && r.cells[roles.ACTUAL] ? num(r.cells, 'ACTUAL') : num(r.cells, 'OPEN') + num(r.cells, 'INC') - num(r.cells, 'DEC');
      t.open += num(r.cells, 'OPEN');
      t.inc += num(r.cells, 'INC');
      t.dec += num(r.cells, 'DEC');
      t.book += num(r.cells, 'BOOK');
      t.actual += actual;
      t.amount += roles.AMOUNT && r.cells[roles.AMOUNT] ? num(r.cells, 'AMOUNT') : actual * price;
      t.surplus += num(r.cells, 'SURPLUS');
      t.short += num(r.cells, 'SHORT');
      for (const i of [1, 2, 3, 4, 5]) t[`q${i}` as keyof Totals] += num(r.cells, `Q${i}` as Role);
    }
    const sections = new Map<string, { group: string; totals: Totals; items: (typeof items extends Map<string, infer V> ? V : never)[] }>();
    for (const it of items.values()) {
      const s = sections.get(it.group) ?? { group: it.group, totals: zero(), items: [] };
      s.items.push(it);
      for (const k of keys) s.totals[k] += it.totals[k];
      sections.set(it.group, s);
    }
    const total = zero();
    for (const s of sections.values()) for (const k of keys) total[k] += s.totals[k];
    const period = (r: Role) => (roles[r] ? displayLevels(roles[r]!)[0] : '');
    return {
      periods: { open: period('OPEN'), actual: period('ACTUAL') },
      sections: [...sections.values()].sort((a, b) => b.totals.actual - a.totals.actual || a.group.localeCompare(b.group)),
      total,
      rows: rows.length,
    };
  }

  /* ------------------------------------------------------------ Xuất Excel đúng mẫu sổ */

  async workbook(query: AssetListQuery, user: AccessContext, template = false) {
    const schema = await this.schema();
    const columns = schema.map((c) => c.path);
    const roles = roleIndex(columns);
    const records = template ? [] : await this.records(query, user);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'QLBV';
    const ws = wb.addWorksheet('DSMay', {
      views: [{ state: 'frozen', xSplit: Math.min(7, columns.length + 1), ySplit: 10 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '7:10' },
    });
    const width = columns.length + 2;
    const thin = { style: 'thin' as const, color: { argb: 'FF9CA3AF' } };
    const border = { top: thin, left: thin, bottom: thin, right: thin };
    const title = (row: number, text: string, size: number, bold = true) => {
      ws.mergeCells(row, 1, row, Math.min(width, 18));
      const cell = ws.getCell(row, 1);
      cell.value = text;
      cell.font = { bold, size, name: 'Times New Roman' };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    };
    const today = new Date();
    const dd = (n: number) => String(n).padStart(2, '0');
    title(1, 'Phụ lục 1.18', 12);
    title(2, 'MÁY TÍNH, CÁC VẬT CHẤT CNTT ĐƯỢC LẬP DANH MỤC QUẢN LÝ THEO ĐÚNG QUY ĐỊNH', 14);
    title(3, `TÍNH ĐẾN 0H NGÀY ${dd(today.getDate())}/${dd(today.getMonth() + 1)}/${today.getFullYear()}`, 12);
    title(4, '(Kèm theo biên bản bàn giao số          /BB-BV4 ngày .../…/……...)', 11, false);
    // Tiêu đề 3 tầng (hàng 7–9) + hàng ký hiệu cột (hàng 10) như sổ gốc.
    const levels = schema.map((c) => {
      const l = c.levels.length > 3 ? [...c.levels.slice(0, 2), c.levels.slice(2).join(' / ')] : c.levels;
      return l;
    });
    const head = (row: number, col: number, value: string) => {
      const cell = ws.getCell(row, col);
      cell.value = value;
    };
    head(7, 1, 'STT');
    ws.mergeCells(7, 1, 9, 1);
    levels.forEach((l, i) => {
      const col = i + 2;
      l.forEach((v, depth) => head(7 + depth, col, v));
      if (l.length < 3) ws.mergeCells(7 + l.length - 1, col, 9, col);
    });
    for (const depth of [0, 1]) {
      let i = 0;
      while (i < levels.length) {
        const key = (k: number) => (levels[k].length > depth + 1 ? levels[k].slice(0, depth + 1).join('\u0000') : null);
        const k0 = key(i);
        let j = i;
        while (k0 !== null && j + 1 < levels.length && key(j + 1) === k0) j++;
        if (k0 !== null && j > i) ws.mergeCells(7 + depth, i + 2, 7 + depth, j + 2);
        i = j + 1;
      }
    }
    head(7, width, registerCodeHeader);
    ws.mergeCells(7, width, 9, width);
    let profileCount = 0;
    const codes = ['A', ...schema.map((c, i) => {
      if (c.path.startsWith('Nhận diện') || c.path.startsWith('Sử dụng') || c.path.startsWith('Kỹ thuật') || c.path.startsWith('Nguồn gốc'))
        return String.fromCharCode(66 + profileCount++ % 25);
      return String(i + 1 - profileCount);
    }), ''];
    ws.getRow(10).values = codes;
    for (let r = 7; r <= 10; r++) {
      const row = ws.getRow(r);
      row.height = r === 10 ? 18 : r === 7 ? 40 : 30;
      for (let c = 1; c <= width; c++) {
        const cell = row.getCell(c);
        cell.font = { bold: r < 10, italic: r === 10, size: r === 10 ? 9 : 10, name: 'Times New Roman' };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = border;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: r === 10 ? 'FFF3F4F6' : 'FFE6F2EF' } };
      }
    }
    const widths: Partial<Record<Role, number>> = {
      GROUP_CODE: 8, DEPT: 7, LOCATION: 26, TYPE: 15, NAME: 14, SPEC: 42, RAM: 11, DRIVE: 12, MONITOR: 13, PRICE: 14,
      SOURCE: 14, FUNDING: 13, SERIAL: 18, MODEL: 14, AGENCY: 12, DATE: 12, STATUS: 12, NOTE: 24, AMOUNT: 14,
    };
    ws.getColumn(1).width = 5;
    schema.forEach((c, i) => {
      ws.getColumn(i + 2).width = widths[c.role] ?? (isNumericRole(c.role) ? 8 : 16);
    });
    ws.getColumn(width).width = 26;
    const letter = (r: Role) => (roles[r] ? ws.getColumn(columns.indexOf(roles[r]!) + 2).letter : '');
    records.forEach((rec, n) => {
      const rowNo = 11 + n;
      const values: ExcelJS.CellValue[] = [n + 1];
      schema.forEach((c) => {
        const raw = rec.cells[c.path];
        if (!raw) return values.push(null);
        const v = c.type === 'number' || c.type === 'money' || isNumericRole(c.role) ? parseNumber(raw) : null;
        if (v !== null) return values.push(v);
        if (c.type === 'date') {
          const iso = isoDate(raw);
          if (iso) return values.push(new Date(iso + 'T00:00:00Z'));
        }
        values.push(raw);
      });
      values.push(rec.code);
      const row = ws.addRow(values);
      // Giữ công thức sống khi số liệu khớp: W = S + T − U, X = W × K.
      const s = letter('OPEN'), t = letter('INC'), u = letter('DEC'), w = letter('ACTUAL'), k = letter('PRICE'), x = letter('AMOUNT');
      const num = (r: Role) => (roles[r] ? (parseNumber(rec.cells[roles[r]!]) ?? 0) : 0);
      if (w && s && rec.cells[roles.OPEN!] !== undefined && num('ACTUAL') === num('OPEN') + num('INC') - num('DEC') && rec.cells[roles.ACTUAL!]) {
        row.getCell(w).value = { formula: `${s}${rowNo}+${t ? t + rowNo : 0}-${u ? u + rowNo : 0}`, result: num('ACTUAL') };
      }
      if (x && w && k && rec.cells[roles.AMOUNT!] && Math.abs(num('AMOUNT') - num('ACTUAL') * num('PRICE')) < 1) {
        row.getCell(x).value = { formula: `${w}${rowNo}*${k}${rowNo}`, result: num('AMOUNT') };
      }
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        if (col > width) return;
        cell.border = border;
        cell.font = { size: 10, name: 'Times New Roman' };
        cell.alignment = { vertical: 'middle', wrapText: col > 1 && schema[col - 2]?.role === 'SPEC' };
        const meta = schema[col - 2];
        if (meta?.type === 'money' || meta?.role === 'PRICE' || meta?.role === 'AMOUNT') cell.numFmt = '#,##0';
        if (meta?.type === 'date') cell.numFmt = 'dd/mm/yyyy';
      });
    });
    ws.autoFilter = { from: { row: 10, column: 1 }, to: { row: Math.max(10, ws.rowCount), column: width } };

    if (!template) {
      await this.summarySheet(wb, query, user, border);
      this.disposalSheet(wb, records, roles, border);
    }
    await this.catalogSheets(wb, records, border);
    const guide = wb.addWorksheet('Hướng dẫn');
    guide.getColumn(1).width = 120;
    for (const line of [
      'Sheet DSMay giữ đúng bố cục sổ gốc: tiêu đề 3 tầng (hàng 7–9), hàng ký hiệu cột (hàng 10), dữ liệu từ hàng 11.',
      'Giữ cột "Mã tài sản QLBV" để cập nhật đúng hồ sơ khi nhập lại. Dòng không có mã sẽ được thêm mới.',
      'Khoa: ghi mã như sheet dskhoa (A1, B4, KHTH…). Hệ thống đối chiếu với khoa đã khai báo, không tạo khoa mới.',
      'Mã Nhóm: mã trong sheet DMMay (vd C063, P015). Đơn giá trống sẽ lấy theo DMMay.',
      'Công thức: SL thực tế = KK đầu kỳ + Tăng − Giảm; Thành tiền = SL thực tế × Đơn giá.',
      'Thêm tiêu chí mới: thêm cột với tiêu đề nhiều tầng (Nhóm / Tiêu chí). Ô trống khi nhập lại giữ giá trị đang có.',
    ])
      guide.addRow([line]);
    return {
      fileName: template ? 'mau-DSMay.xlsx' : 'so-DSMay.xlsx',
      buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    };
  }

  private async summarySheet(wb: ExcelJS.Workbook, query: AssetListQuery, user: AccessContext, border: Partial<ExcelJS.Borders>) {
    const data = await this.summary(query, user);
    const ws = wb.addWorksheet('KK_THTB', { views: [{ state: 'frozen', ySplit: 10 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.mergeCells('A2:R2');
    ws.getCell('A2').value = 'TỔNG HỢP KIỂM KÊ TRANG THIẾT BỊ CNTT';
    ws.getCell('A2').font = { bold: true, size: 14, name: 'Times New Roman' };
    ws.getCell('A2').alignment = { horizontal: 'center' };
    const h1 = ['TT', 'Mã Số', 'Danh mục', 'ĐVT', 'Đơn giá', data.periods.open || 'Số lượng KK đầu kỳ', 'Số lượng tăng giảm', '', data.periods.actual || 'Số lượng KK', '', '', 'Số lượng chênh lệch', '', 'Phân cấp chất lượng', '', '', '', ''];
    const h2 = ['', '', '', '', '', '', 'Tăng', 'Giảm', 'SL sổ sách', 'Thực tế kiểm kê', '', 'Thừa', 'Thiếu', 1, 2, 3, 4, 5];
    const h3 = ['', '', '', '', '', '', '', '', '', 'SL thực tế', 'Thành tiền', '', '', '', '', '', '', ''];
    ws.getRow(7).values = h1;
    ws.getRow(8).values = h2;
    ws.getRow(9).values = h3;
    ws.getRow(10).values = ['A', 'B', 'C', 'D', 'E', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
    for (const c of ['A', 'B', 'C', 'D', 'E', 'F']) ws.mergeCells(`${c}7:${c}9`);
    ws.mergeCells('G7:H7');
    ws.mergeCells('I7:K7');
    ws.mergeCells('L7:M7');
    ws.mergeCells('N7:R7');
    for (const c of ['G', 'H', 'I', 'L', 'M', 'N', 'O', 'P', 'Q', 'R']) ws.mergeCells(`${c}8:${c}9`);
    ws.mergeCells('J8:K8');
    for (let r = 7; r <= 10; r++)
      ws.getRow(r).eachCell({ includeEmpty: true }, (cell, c) => {
        if (c > 18) return;
        cell.font = { bold: r < 10, size: 10, name: 'Times New Roman' };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = border;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F2EF' } };
      });
    [5, 10, 34, 7, 13, 10, 8, 8, 9, 9, 15, 7, 7, 6, 6, 6, 6, 6].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    const k = ['open', 'inc', 'dec', 'book', 'actual', 'amount', 'surplus', 'short', 'q1', 'q2', 'q3', 'q4', 'q5'] as const;
    const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
    data.sections.forEach((s, si) => {
      const head = ws.addRow([roman[si] ?? si + 1, '', s.group, '', null, ...k.map((key) => s.totals[key])]);
      head.font = { bold: true, name: 'Times New Roman', size: 10 };
      head.eachCell({ includeEmpty: true }, (cell, c) => {
        if (c <= 18) cell.border = border;
        if (c <= 18) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      });
      s.items.forEach((it, i) => {
        const row = ws.addRow([i + 1, it.code, it.name, it.unit, it.price, ...k.map((key) => it.totals[key])]);
        row.getCell(11).value = { formula: `J${row.number}*E${row.number}`, result: it.totals.actual * it.price };
        row.eachCell({ includeEmpty: true }, (cell, c) => {
          if (c <= 18) cell.border = border;
          cell.font = { name: 'Times New Roman', size: 10 };
        });
      });
    });
    const tot = ws.addRow(['', '', 'Tổng cộng', '', null, ...k.map((key) => data.total[key])]);
    tot.font = { bold: true, name: 'Times New Roman', size: 10 };
    tot.eachCell({ includeEmpty: true }, (cell, c) => c <= 18 && (cell.border = border));
    for (const c of [5, 11]) ws.getColumn(c).numFmt = '#,##0';
  }

  private disposalSheet(
    wb: ExcelJS.Workbook,
    records: Awaited<ReturnType<AssetRegisterService['records']>>,
    roles: ReturnType<typeof roleIndex>,
    border: Partial<ExcelJS.Borders>,
  ) {
    const ws = wb.addWorksheet('DS thanh ly');
    ws.mergeCells('A1:J1');
    ws.getCell('A1').value = 'DANH SÁCH TRANG THIẾT BỊ CNTT ĐỀ NGHỊ THANH LÝ';
    ws.getCell('A1').font = { bold: true, size: 13, name: 'Times New Roman' };
    ws.getCell('A1').alignment = { horizontal: 'center' };
    const header = ws.addRow(['STT', 'Tên hiện vật', 'Đơn vị', 'Nguồn cung cấp', 'Tháng/năm mua', 'Đơn giá', 'SL', 'Thành tiền', 'Đơn giá hiện tại', 'Phụ ghi']);
    header.font = { bold: true, name: 'Times New Roman', size: 10 };
    header.eachCell((c) => {
      c.border = border;
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });
    const get = (cells: Cells, r: Role) => (roles[r] ? (cells[roles[r]!] ?? '') : '');
    let n = 0;
    for (const r of records) {
      const qty = parseNumber(get(r.cells, 'DISPOSE')) ?? 0;
      if (qty <= 0 && r.status !== 'CHO_THANH_LY') continue;
      const price = parseNumber(get(r.cells, 'PRICE')) ?? 0;
      const date = get(r.cells, 'DATE').match(/(\d{1,2})\/(\d{4})$/);
      const row = ws.addRow([
        ++n,
        [get(r.cells, 'TYPE'), get(r.cells, 'SPEC') || r.name].filter(Boolean).join(' – '),
        get(r.cells, 'DEPT') || r.departmentCode || '',
        get(r.cells, 'SOURCE'),
        date ? `${date[1].padStart(2, '0')}/${date[2]}` : '',
        price,
        qty || 1,
        price * (qty || 1),
        null,
        get(r.cells, 'NOTE'),
      ]);
      row.eachCell({ includeEmpty: true }, (c, col) => col <= 10 && (c.border = border));
    }
    [5, 50, 10, 16, 12, 14, 6, 14, 14, 24].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    for (const c of [6, 8, 9]) ws.getColumn(c).numFmt = '#,##0';
  }

  private async catalogSheets(wb: ExcelJS.Workbook, records: Awaited<ReturnType<AssetRegisterService['records']>>, border: Partial<ExcelJS.Borders>) {
    const [models, c] = await Promise.all([this.models(), this.catalogs()]);
    const dm = wb.addWorksheet('DMMay');
    dm.addRow(['DANH MỤC MÁY']).font = { bold: true, size: 13 };
    const h = dm.addRow(['STT', 'Mã Loại', 'Tên Máy', 'Nhóm', 'ĐVT', 'Đơn giá', 'Loại tài sản']);
    h.font = { bold: true };
    h.eachCell((x) => (x.border = border));
    models.forEach((m, i) => dm.addRow([i + 1, m.code, m.name, m.groupName, m.unit, m.unitPrice, m.categoryName ?? '']).eachCell((x) => (x.border = border)));
    [5, 10, 50, 16, 8, 14, 30].forEach((w, i) => (dm.getColumn(i + 1).width = w));
    dm.getColumn(6).numFmt = '#,##0';
    // dskhoa: mã ghi trong sổ ↔ khoa đã khai báo trong hệ thống (chỉ đọc).
    const kh = wb.addWorksheet('dskhoa');
    const hk = kh.addRow(['Khoa Ban', 'Tên khoa trong hệ thống', 'Mã hệ thống', 'Tên tắt', 'Chủ nhiệm khoa']);
    hk.font = { bold: true };
    const byId = new Map(c.depts.map((d) => [d.id, d]));
    const seen = new Map<string, number | null>();
    const deptPath = roleIndex(await this.columns()).DEPT ?? '';
    for (const r of records) {
      const v = (r.cells[deptPath] ?? '').trim();
      if (v && !seen.has(v)) seen.set(v, r.departmentId);
    }
    for (const a of c.aliases.filter((x) => x.kind === 'DEPT')) if (!seen.has(a.alias)) seen.set(a.alias, a.targetId);
    const heads = new Map(records.map((r) => [r.departmentId, r.headName]));
    for (const [code, id] of [...seen].sort((a, b) => a[0].localeCompare(b[0]))) {
      const d = id ? byId.get(id) : undefined;
      kh.addRow([code, d?.name ?? '(chưa đối chiếu)', d?.code ?? '', d?.shortName ?? '', (id && heads.get(id)) || '']);
    }
    [10, 40, 14, 16, 28].forEach((w, i) => (kh.getColumn(i + 1).width = w));
  }

  /* ------------------------------------------------------------ Nhập */

  async import(
    grid: string[][],
    opts: Options,
    user: AccessContext,
    edit?: { id: number; previous?: Cells; clear: string[] },
    extras: RegisterExtras = {},
  ) {
    const { columns, rows } = parseDsMay(grid);
    const roles = roleIndex(columns);
    const p = (r: Role) => roles[r] ?? '';
    const c = await this.catalogs();
    const dept = deptMatcher(c.depts, c.aliasMap('DEPT'), extras.khoa);
    const category = categoryMatcher(c.cats, c.aliasMap('CATEGORY'));
    const funding = fundingMatcher(c.funds, c.aliasMap('FUNDING'));
    const deptById = new Map(c.depts.map((d) => [d.id, d]));
    const catName = new Map(c.cats.map((x) => [x.id, x.name]));
    // DMMay trong tệp nhập được ưu tiên hơn danh mục đã lưu.
    const models = new Map<string, { group: string; unitPrice: number; categoryId: number | null }>(
      c.models.map((m) => [m.code.toUpperCase(), { group: m.groupName, unitPrice: m.unitPrice, categoryId: m.categoryId }]),
    );
    for (const m of extras.models ?? []) models.set(m.code, { group: m.group, unitPrice: m.unitPrice, categoryId: models.get(m.code)?.categoryId ?? null });
    const locIndex = new Map<string, number>();
    for (const l of c.locs) {
      const key = (l.departmentId ?? 0) + '|' + stripKey(l.name);
      if (!locIndex.has(key)) locIndex.set(key, l.id);
    }
    const mapping = {
      departments: new Map<string, MapEntry>(),
      categories: new Map<string, MapEntry>(),
      funding: new Map<string, MapEntry>(),
      locationsToCreate: new Set<string>(),
    };
    const tally = (m: Map<string, MapEntry>, value: string, target: Match | null, create?: string) => {
      const e = m.get(value) ?? { value, count: 0, target, ...(create ? { create } : {}) };
      e.count++;
      m.set(value, e);
    };
    const result = await this.db.db.transaction(async (tx) => {
      if (!opts.dryRun) await tx.execute(sql`select pg_advisory_xact_lock(hashtext('asset_register_import'))`);
      const matchQuery = tx
        .select({
          id: assets.id,
          code: assets.code,
          departmentId: assets.departmentId,
          custodianId: assets.custodianId,
          categoryId: assets.categoryId,
          locationId: assets.locationId,
          fundingSourceId: assets.fundingSourceId,
          originalCost: assets.originalCost,
          quantity: assets.quantity,
          status: assets.status,
          condition: assets.condition,
          inUseDate: assets.inUseDate,
          acquisitionDate: assets.acquisitionDate,
          cells: assetRegisterRows.cells,
        })
        .from(assets)
        .leftJoin(assetRegisterRows, eq(assets.id, assetRegisterRows.assetId))
        .where(and(isNull(assets.deletedAt), inArray(sql`upper(${assets.code})`, rows.map((r) => r.code))))
        .orderBy(asc(assets.id));
      const found = await (opts.dryRun ? matchQuery : matchQuery.for('update', { of: assets }));
      const existing = new Map(found.map((r) => [r.code.toUpperCase(), r]));
      const locked = await this.lockedIds(tx, found.map((r) => r.id));
      const seen = new Set<string>();
      const planned = rows.map((r) => {
        const previous = existing.get(r.code);
        const isLocked = !!previous && locked.has(previous.id);
        const errors: string[] = [];
        const warnings = Object.entries(r.cells)
          .filter(([, v]) => /^#(?:REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!)$/.test(v))
          .map(([k, v]) => `${k}: lỗi công thức ${v} trong sổ gốc`);
        if (!r.name) errors.push('Thiếu tên máy, loại máy hoặc thông số nhận diện.');
        if (seen.has(r.code)) errors.push('Trùng mã tài sản trong tệp.');
        seen.add(r.code);
        if (
          edit &&
          (!previous?.cells ||
            previous.id !== edit.id ||
            !edit.previous ||
            Object.keys(previous.cells).length !== Object.keys(edit.previous).length ||
            Object.entries(previous.cells).some(([k, v]) => edit.previous![k] !== v))
        ) {
          errors.push('Hồ sơ đã thay đổi. Mở lại trước khi lưu.');
        }
        for (const path of edit?.clear ?? []) r.cells[path] = '';
        if (previous) {
          try {
            this.service.assertInScope(user, previous);
          } catch {
            errors.push('Mã tài sản ngoài phạm vi quản lý.');
          }
          if (!opts.updateExisting) errors.push('Mã đã tồn tại. Bật cập nhật để nhập lại.');
        }
        const body: Record<string, unknown> = { code: r.code };
        const old = previous?.cells ?? {};
        const cell = (role: Role) => (roles[role] ? (r.cells[roles[role]!] ?? '').trim() : '');
        const changed = (...rs: Role[]) => rs.some((role) => !!roles[role] && roles[role]! in r.cells && r.cells[roles[role]!] !== old[roles[role]!]);
        const cleared = (role: Role) => !!roles[role] && !!edit?.clear.includes(roles[role]!);
        /** Ghi trường hồ sơ khi: thêm mới, ô trong sổ vừa đổi, hoặc trường hồ sơ đang trống (liên kết lại dữ liệu cũ). */
        const want = (key: keyof NonNullable<typeof previous>, ...rs: Role[]) =>
          !previous || changed(...rs) || previous[key] === null || previous[key] === undefined || previous[key] === '';
        const controlled = (label: string) => {
          warnings.push(`${label}: tài sản đã phát sinh nghiệp vụ — giữ nguyên trên hồ sơ, hãy lập chứng từ nếu cần đổi.`);
        };
        const copy = (role: Role, key: string) => {
          const path = roles[role];
          if (path && path in r.cells && r.cells[path] !== old[path]) body[key] = r.cells[path];
        };
        const machineName = field('Tên máy BV');
        if (!previous || (machineName in r.cells && r.cells[machineName] !== old[machineName])) body.name = r.name;
        copy('MODEL', 'model');
        copy('SERIAL', 'serialNumber');
        copy('SPEC', 'specifications');
        copy('NOTE', 'note');

        // Khoa: chỉ liên kết khoa đã khai báo.
        const deptValue = cell('DEPT');
        const dm = deptValue ? dept(deptValue) : null;
        if (deptValue) tally(mapping.departments, deptValue, dm);
        if (deptValue && !dm) warnings.push(`Khoa: ${deptValue} chưa khớp khoa đã khai báo — chọn ở bảng đối chiếu.`);
        if (!this.service.canSeeAll(user) && (!dm || !this.service.scopeDeptIds(user).includes(dm.id)))
          errors.push('Khoa chưa khớp hoặc ngoài phạm vi quản lý.');
        let deptId = previous?.departmentId ?? null;
        if (cleared('DEPT') && previous?.departmentId) {
          if (isLocked) controlled('Khoa');
          else (body.departmentId = null), (deptId = null);
        } else if (dm && dm.id !== previous?.departmentId && want('departmentId', 'DEPT')) {
          if (isLocked) controlled('Khoa');
          else (body.departmentId = dm.id), (deptId = dm.id);
        }
        if (!previous) deptId = dm?.id ?? null;

        // Loại: Mã Nhóm → DMMay → nhóm máy → loại tài sản; dự phòng theo Loại máy.
        const model = models.get(cell('GROUP_CODE').toUpperCase());
        const group = model?.group || cell('TYPE');
        let categoryKey: string | null = null;
        if (group) {
          const cm = model?.categoryId && catName.has(model.categoryId)
            ? { id: model.categoryId, label: catName.get(model.categoryId)!, via: 'direct' as const }
            : category(group);
          tally(mapping.categories, group, cm, cm ? undefined : 'CNTT-' + slug(group));
          if (want('categoryId', 'GROUP_CODE', 'TYPE')) {
            if (cm) {
              if (cm.id !== previous?.categoryId) body.categoryId = cm.id;
            } else categoryKey = group;
          }
        }
        if (cleared('TYPE') && cleared('GROUP_CODE')) body.categoryId = null;

        // Vị trí: tìm trong khoa đã liên kết, chưa có thì tạo dưới khoa đó.
        const locValue = cell('LOCATION');
        let locationKey: string | null = null;
        if (cleared('LOCATION') && previous?.locationId) {
          if (isLocked) controlled('Vị trí');
          else body.locationId = null;
        } else if (locValue && deptId && want('locationId', 'LOCATION', 'DEPT')) {
          const id = locIndex.get(deptId + '|' + stripKey(locValue));
          if (isLocked && id !== previous?.locationId) controlled('Vị trí');
          else if (id) {
            if (id !== previous?.locationId) body.locationId = id;
          } else {
            locationKey = deptId + '|' + locValue;
            mapping.locationsToCreate.add(deptId + '|' + stripKey(locValue));
          }
        } else if (locValue && !deptId) warnings.push(`Vị trí: ${locValue} (chờ khoa được đối chiếu)`);

        // Nguồn kinh phí: chỉ ánh xạ vào nguồn đã có.
        const fundValue = cell('FUNDING');
        if (fundValue) {
          const fm = funding(fundValue);
          tally(mapping.funding, fundValue, fm);
          if (!fm) warnings.push(`Nguồn kinh phí: ${fundValue} chưa khớp — chọn ở bảng đối chiếu.`);
          else if (fm.id !== previous?.fundingSourceId && want('fundingSourceId', 'FUNDING')) body.fundingSourceId = fm.id;
        } else if (cleared('FUNDING')) body.fundingSourceId = null;

        // Nguyên giá = Đơn giá × số lượng (Đơn giá trống → theo DMMay).
        const num = (role: Role) => parseNumber(cell(role));
        const price = num('PRICE') ?? (model?.unitPrice || null);
        const qty = Math.max(1, Math.trunc(num('ACTUAL') ?? 1));
        if (price !== null) {
          const cost = Math.round(price * qty);
          const fill = !previous || changed('PRICE', 'ACTUAL') || !previous.originalCost;
          if (fill && previous && (cost !== previous.originalCost || qty !== previous.quantity) && isLocked) controlled('Nguyên giá');
          else if (fill && (!previous || cost !== previous.originalCost)) body.originalCost = cost;
          if (fill && !isLocked && qty !== (previous?.quantity ?? 1)) body.quantity = qty;
        }

        // Ngày lắp máy → ngày đưa vào sử dụng, ngày mua khi còn trống.
        const date = cell('DATE');
        if (cleared('DATE')) {
          if (isLocked) controlled('Ngày lắp máy');
          else body.inUseDate = null;
        }
        if (date) {
          const iso = isoDate(date);
          if (!iso) errors.push('Ngày lắp máy không hợp lệ.');
          else {
            if (want('inUseDate', 'DATE') && iso !== previous?.inUseDate) {
              if (isLocked) controlled('Ngày lắp máy');
              else body.inUseDate = iso;
            }
            if (!previous?.acquisitionDate) body.acquisitionDate = iso;
          }
        }

        // Tình trạng kỹ thuật theo phân cấp chất lượng 1–5 (số lượng nhiều nhất).
        const grades = [1, 2, 3, 4, 5].map((i) => num(`Q${i}` as Role) ?? 0);
        const top = grades.indexOf(Math.max(...grades));
        if (grades[top] > 0) {
          const cond = conditionByGrade[top];
          if (cond !== previous?.condition && (!previous || changed('Q1', 'Q2', 'Q3', 'Q4', 'Q5') || previous.condition === 'TOT'))
            body.condition = cond;
        }

        // Trạng thái vòng đời: chỉ chạm trạng thái "mềm" (trong kho / đang dùng) của tài sản chưa có nghiệp vụ.
        const actual = num('ACTUAL');
        const derived =
          (num('DISPOSE') ?? 0) > 0 && actual === 0
            ? 'CHO_THANH_LY'
            : normalizeKey(cell('STATUS')) === 'thuhoi'
              ? 'TRONG_KHO'
              : (num('Q5') ?? 0) > 0 && actual === num('Q5')
                ? 'HONG'
                : deptId
                  ? 'DANG_SU_DUNG'
                  : 'TRONG_KHO';
        if (!previous) body.status = derived;
        else if (
          !isLocked &&
          softStatuses.includes(previous.status) &&
          derived !== previous.status &&
          (opts.relink || 'departmentId' in body || changed('STATUS', 'DISPOSE', 'ACTUAL', 'Q5', 'DEPT'))
        )
          body.status = derived;

        const action = errors.length ? 'error' : previous ? 'update' : 'create';
        return { ...r, body, previous, action, errors, warnings, categoryKey, locationKey, deptMatch: dm, deptValue };
      });
      const list = (m: Map<string, MapEntry>) =>
        [...m.values()].sort((a, b) => Number(!!a.target) - Number(!!b.target) || b.count - a.count);
      const summary = {
        total: rows.length,
        create: planned.filter((r) => r.action === 'create').length,
        update: planned.filter((r) => r.action === 'update').length,
        error: planned.filter((r) => r.errors.length).length,
        columns,
        newSuppliers: [],
        sheet: 'DSMay',
        mapping: {
          departments: list(mapping.departments),
          categories: list(mapping.categories),
          funding: list(mapping.funding),
          locationsToCreate: mapping.locationsToCreate.size,
          models: extras.models?.length ?? 0,
        },
        changes: {
          departments: planned.filter((r) => 'departmentId' in r.body && r.body.departmentId).length,
          originalCost: planned.filter((r) => 'originalCost' in r.body).length,
          status: planned.filter((r) => r.previous && 'status' in r.body).length,
          categories: planned.filter((r) => 'categoryId' in r.body || r.categoryKey).length,
          locations: planned.filter((r) => 'locationId' in r.body || r.locationKey).length,
        },
      };
      if (opts.dryRun || summary.error) {
        return {
          dryRun: true,
          blocked: !!summary.error,
          summary,
          rows: planned.map(({ line, code, name, action, errors, warnings }) => ({ line, code, name, action, errors, warnings })),
        };
      }
      // Thứ tự cột theo vị trí trong tệp (bỏ qua khi liên kết lại hoặc sửa một dòng).
      const keepOrder = opts.relink || !!edit || grid[0]?.[0] === registerCodeHeader;
      await tx
        .insert(assetRegisterColumns)
        .values(columns.map((path, i) => ({ path, sortOrder: keepOrder ? 0 : (i + 1) * 10 })))
        .onConflictDoUpdate(
          keepOrder
            ? { target: assetRegisterColumns.path, set: { path: sql`excluded.path` } }
            : { target: assetRegisterColumns.path, set: { sortOrder: sql`excluded.sort_order` } },
        );
      const ensureCategory = this.categoryCreator(tx, category);
      const ensureLocation = this.locationCreator(tx, deptById);
      await this.saveModels(tx, extras.models ?? [], ensureCategory);
      // Lưu ánh xạ khoa tìm được qua dskhoa để lần sau và chiều web → Excel dùng đúng mã.
      const learned = new Map<string, { alias: string; targetId: number }>();
      for (const r of planned) if (r.deptMatch?.via === 'dskhoa') learned.set(normalizeKey(r.deptValue), { alias: r.deptValue, targetId: r.deptMatch.id });
      if (learned.size)
        await tx
          .insert(assetRegisterAliases)
          .values([...learned].map(([aliasKey, v]) => ({ kind: 'DEPT', aliasKey, ...v, createdBy: user.id })))
          .onConflictDoNothing();
      for (const r of planned) {
        try {
          if (r.categoryKey) r.body.categoryId = await ensureCategory(r.categoryKey);
          if (r.locationKey) {
            const id = await ensureLocation(r.locationKey);
            if (id !== r.previous?.locationId) r.body.locationId = id;
          }
          const id = r.previous?.id ?? (await this.service.createRecords(tx, r.body, user, true))[0];
          if (r.previous && Object.keys(r.body).some((key) => key !== 'code'))
            await this.service.updateRecord(tx, id, r.body, user, false);
          const changed = !r.previous?.cells || Object.entries(r.cells).some(([k, v]) => r.previous?.cells?.[k] !== v);
          if (changed) {
            const searchText = normalizeVN(Object.values({ ...r.previous?.cells, ...r.cells }).join(' '));
            await tx
              .insert(assetRegisterRows)
              .values({ assetId: id, cells: r.cells, searchText })
              .onConflictDoUpdate({
                target: assetRegisterRows.assetId,
                set: { searchText, cells: sql`${assetRegisterRows.cells} || excluded.cells` },
              });
            await this.service.addEvent(tx, id, 'DS_MAY', opts.relink ? 'Liên kết lại sổ DSMay' : 'Nhập sổ thiết bị DSMay', { line: r.line }, user);
          }
        } catch (e) {
          throw new BadRequestException(`Dòng ${r.line}: ${(e as Error).message}. Đã hoàn tác toàn bộ lần nhập.`);
        }
      }
      return { dryRun: false, summary: { ...summary, created: summary.create, updated: summary.update, failed: 0 } };
    });
    if (!result.dryRun) this.service.pingChanged('asset.register-import', { count: rows.length });
    return result;
  }

  private async lockedIds(tx: Tx, ids: number[]) {
    if (!ids.length) return new Set<number>();
    const list = sql.join(ids.map((id) => sql`${id}`), sql`, `);
    const res = await tx.execute<{ id: number }>(sql`
      select distinct i.asset_id as id from ${assetTransactionItems} i join ${assetTransactions} t on t.id = i.transaction_id
        where i.asset_id in (${list}) and t.status = 'DA_DUYET' and t.type <> 'GHI_TANG'
      union
      select distinct l.asset_id as id from ${assetDepreciationLines} l join ${assetDepreciationRuns} r on r.id = l.run_id
        where l.asset_id in (${list}) and r.status = 'DA_CHOT'`);
    return new Set(res.rows.map((r) => Number(r.id)));
  }

  /** Loại tài sản cho nhóm máy chưa khớp: tạo mục con dưới CNTT (mã CNTT-<NHÓM>), không trùng mã đã có. */
  private categoryCreator(tx: Tx, match: (v: string) => Match | null) {
    const cache = new Map<string, number>();
    return async (group: string) => {
      const key = normalizeKey(group);
      if (cache.has(key)) return cache.get(key)!;
      const hit = match(group);
      if (hit) {
        cache.set(key, hit.id);
        return hit.id;
      }
      const code = 'CNTT-' + slug(group);
      const [dup] = await tx.select({ id: assetCategories.id }).from(assetCategories).where(sql`lower(${assetCategories.code}) = lower(${code})`);
      if (dup) {
        cache.set(key, dup.id);
        return dup.id;
      }
      const [parent] = await tx
        .select()
        .from(assetCategories)
        .where(and(sql`lower(${assetCategories.code}) = 'cntt'`, isNull(assetCategories.parentId)));
      const [row] = await tx
        .insert(assetCategories)
        .values({
          code,
          name: normalizeKey(group) === 'khac' ? 'Thiết bị CNTT khác' : group,
          parentId: parent?.id ?? null,
          level: parent ? parent.level + 1 : 1,
          kind: parent?.kind ?? 'TSCD_HUU_HINH',
          group: parent?.group ?? 'CNTT',
          depreciationMethod: parent?.depreciationMethod ?? 'STRAIGHT_LINE_YEARLY',
          usefulLifeMonths: parent?.usefulLifeMonths ?? 60,
          annualRate: parent?.annualRate ?? 20,
          sortOrder: 100,
          note: 'Tạo từ sổ thiết bị DSMay',
        })
        .returning({ id: assetCategories.id });
      await tx
        .update(assetCategories)
        .set({ path: `${parent?.path || (parent ? `/${parent.id}/` : '/')}${row.id}/` })
        .where(eq(assetCategories.id, row.id));
      cache.set(key, row.id);
      return row.id;
    };
  }

  /** Vị trí cụ thể: tạo dưới khoa đã liên kết, mã <MÃ KHOA>-<VỊ TRÍ>, tự thêm hậu tố khi trùng. */
  private locationCreator(tx: Tx, depts: Map<number, { code: string }>) {
    const cache = new Map<string, number>();
    return async (key: string) => {
      const [deptId, ...rest] = key.split('|');
      const name = rest.join('|').replace(/\s+/g, ' ').trim();
      const cacheKey = deptId + '|' + stripKey(name);
      if (cache.has(cacheKey)) return cache.get(cacheKey)!;
      const base = ((depts.get(Number(deptId))?.code || 'K' + deptId) + '-' + slug(name, 30)).toUpperCase();
      const taken = new Set(
        (
          await tx
            .select({ code: assetLocations.code })
            .from(assetLocations)
            .where(sql`lower(${assetLocations.code}) like lower(${base}) || '%'`)
        ).map((r) => r.code.toLowerCase()),
      );
      let code = base;
      for (let i = 2; taken.has(code.toLowerCase()); i++) code = `${base}-${i}`;
      const [row] = await tx
        .insert(assetLocations)
        .values({ code, name, departmentId: Number(deptId), kind: 'PHONG', note: 'Tạo từ sổ thiết bị DSMay' })
        .returning({ id: assetLocations.id });
      await tx.update(assetLocations).set({ path: `/${row.id}/` }).where(eq(assetLocations.id, row.id));
      cache.set(cacheKey, row.id);
      return row.id;
    };
  }

  /** DMMay: thêm/cập nhật theo Mã loại, giữ nguyên mục không có trong tệp. */
  private async saveModels(tx: Tx, list: ModelLine[], ensureCategory: (group: string) => Promise<number>) {
    if (!list.length) return;
    const current = new Map(
      (await tx.select({ id: assetModels.id, code: assetModels.code }).from(assetModels)).map((m) => [m.code.toUpperCase(), m.id]),
    );
    for (const m of list) {
      const values = {
        name: m.name,
        groupName: m.group,
        unit: m.unit,
        unitPrice: m.unitPrice,
        categoryId: await ensureCategory(m.group),
        sortOrder: m.order,
        updatedAt: new Date(),
      };
      const id = current.get(m.code);
      if (id) await tx.update(assetModels).set(values).where(eq(assetModels.id, id));
      else await tx.insert(assetModels).values({ code: m.code, ...values });
    }
  }
}
