import { BadRequestException, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import * as ExcelJS from 'exceljs';
import type { AccessContext } from '../../common/types/access-context';
import { DbService } from '../../db/db.service';
import {
  assetCategories,
  assetFundingSources,
  assetLocations,
  assetRegisterColumns,
  assetRegisterRows,
  assets,
  departments,
} from '../../db/schema';
import { normalizeVN } from '../hsba/hsba.service';
import { randomUUID } from 'node:crypto';
import { normalizeKey } from '../users/user-import.parser';
import { AssetsService, type AssetListQuery } from './assets.service';
import { defaultRegisterColumns, field, parseDsMay, registerCodeHeader, separator, type Cells } from './ds-may';

type Options = { dryRun: boolean; updateExisting: boolean };
type Catalog = { id: number; code: string; name: string; shortName?: string | null; departmentId?: number | null };
function lookup(rows: Catalog[]) {
  // Tên trùng giữa hai mục cần được đối chiếu thủ công.
  const index = new Map<string, Catalog | null>();
  for (const row of rows) {
    for (const v of [row.code, row.name, row.shortName]) {
      if (!v) continue;
      const key = normalizeKey(v);
      index.set(key, index.has(key) && index.get(key)?.id !== row.id ? null : row);
    }
  }
  return (v: string) => index.get(normalizeKey(v));
}

@Injectable()
export class AssetRegisterService {
  constructor(
    private readonly db: DbService,
    private readonly service: AssetsService,
  ) {}

  async columns() {
    const fields = await this.db.db.select().from(assetRegisterColumns).orderBy(asc(assetRegisterColumns.id));
    return [...new Set([...fields.map((c) => c.path), ...defaultRegisterColumns])];
  }

  private filter(query: AssetListQuery, user: AccessContext) {
    const keyword = normalizeVN(query.q ?? '');
    return and(
      ...this.service.buildWhere({ ...query, q: '', includeDeleted: false }, user),
      keyword
        ? or(
            sql`to_tsvector('simple', ${assetRegisterRows.searchText}) @@ plainto_tsquery('simple', ${keyword})`,
            sql`${assets.searchText} like ${'%' + keyword + '%'}`,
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

  async save(input: { cells?: Cells; previous?: Cells }, user: AccessContext, id?: number) {
    if (!input?.cells || typeof input.cells !== 'object' || Array.isArray(input.cells))
      throw new BadRequestException('Thiếu tiêu chí.');
    const columns = [...new Set([...defaultRegisterColumns, ...Object.keys(input.cells)])];
    const clear = Object.keys(input.cells).filter((k) => input.cells![k] === '' && !!input.previous?.[k]);
    if (
      columns.some((k) => !k.includes(separator) || k.length > 240) ||
      Object.values(input.cells).some((v) => typeof v !== 'string')
    ) {
      throw new BadRequestException('Mỗi tiêu chí cần có nhóm, tên và giá trị văn bản.');
    }
    const code = id ? (await this.service.getRaw(id, user)).code : 'DS-' + randomUUID().toUpperCase();
    const grid = [
      [registerCodeHeader, ...columns],
      [code, ...columns.map((k) => input.cells![k] ?? '')],
    ];
    const result = await this.import(
      grid,
      { dryRun: false, updateExisting: !!id },
      user,
      id ? { id, previous: input.previous, clear } : undefined,
    );
    if (result.dryRun)
      throw new BadRequestException(result.rows?.flatMap((r) => r.errors).join(' ') || 'Dữ liệu không hợp lệ.');
    return { code };
  }

  async workbook(query: AssetListQuery, user: AccessContext, template = false) {
    const columns = await this.columns();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('DSMay', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
    ws.addRow([registerCodeHeader, ...columns]).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF115E59' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
    });
    ws.getRow(1).height = 54;
    ws.columns.forEach((c) => {
      c.width = 25;
    });
    if (!template) {
      const where = this.filter(query, user);
      const records = await this.db.db
        .select({ code: assets.code, cells: assetRegisterRows.cells })
        .from(assetRegisterRows)
        .innerJoin(assets, eq(assets.id, assetRegisterRows.assetId))
        .where(where)
        .orderBy(asc(assets.id));
      for (const r of records) {
        ws.addRow([
          r.code,
          ...columns.map((c) => {
            const value = r.cells[c];
            if (!value) return null;
            const numeric =
              c === field('Đơn Giá') ||
              /^(Số lượng|Phân cấp chất lượng|Phân bố|SL không thích hợp|Mở rộng › Số lượng KK)/i.test(c);
            return numeric && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
          }),
        ]);
      }
    }
    ws.autoFilter = { from: 'A1', to: { row: Math.max(1, ws.rowCount), column: columns.length + 1 } };
    const guide = wb.addWorksheet('Hướng dẫn');
    guide.getColumn(1).width = 110;
    for (const line of [
      'Nhập mỗi dòng một hồ sơ thiết bị hoặc một lô theo sổ gốc.',
      'Giữ mã tài sản QLBV trong bản xuất để cập nhật đúng hồ sơ khi thay đổi thông tin.',
      'Thêm cột theo dạng Nhóm › Tiêu chí. Có thể thêm nhiều cấp và kỳ kiểm kê mới.',
      'Ô trống khi nhập lại giữ giá trị hiện có. Số 0 là một giá trị.',
      'Các cột kiểm kê, đơn giá và thành tiền phản ánh sổ nguồn. Nghiệp vụ tài chính quản lý trên hồ sơ tài sản.',
    ])
      guide.addRow([line]);
    return {
      fileName: template ? 'mau-DSMay.xlsx' : 'so-DSMay.xlsx',
      buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    };
  }

  async import(
    grid: string[][],
    opts: Options,
    user: AccessContext,
    edit?: { id: number; previous?: Cells; clear: string[] },
  ) {
    const { columns, rows } = parseDsMay(grid);
    const [depts, cats, locs, funds] = await Promise.all([
      this.db.db.select().from(departments).where(isNull(departments.deletedAt)),
      this.db.db.select().from(assetCategories).where(eq(assetCategories.active, true)),
      this.db.db.select().from(assetLocations).where(eq(assetLocations.active, true)),
      this.db.db.select().from(assetFundingSources).where(eq(assetFundingSources.active, true)),
    ]);
    const dept = lookup(depts),
      category = lookup(cats),
      funding = lookup(funds);
    const locations = new Map<number, ReturnType<typeof lookup>>();
    const result = await this.db.db.transaction(async (tx) => {
      if (!opts.dryRun) await tx.execute(sql`select pg_advisory_xact_lock(hashtext('asset_register_import'))`);
      const matchQuery = tx
        .select({
          id: assets.id,
          code: assets.code,
          departmentId: assets.departmentId,
          custodianId: assets.custodianId,
          cells: assetRegisterRows.cells,
        })
        .from(assets)
        .leftJoin(assetRegisterRows, eq(assets.id, assetRegisterRows.assetId))
        .where(
          and(
            isNull(assets.deletedAt),
            inArray(
              sql`upper(${assets.code})`,
              rows.map((r) => r.code),
            ),
          ),
        )
        .orderBy(asc(assets.id));
      const found = await (opts.dryRun ? matchQuery : matchQuery.for('update', { of: assets }));
      const existing = new Map(found.map((r) => [r.code.toUpperCase(), r]));
      const seen = new Set<string>();
      const planned = rows.map((r) => {
        const previous = existing.get(r.code);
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
        const copy = (label: string, key: string) => {
          const path = field(label);
          if (path in r.cells && r.cells[path] !== old[path]) body[key] = r.cells[path];
        };
        const machineName = field('Tên máy BV');
        if (!previous || (machineName in r.cells && r.cells[machineName] !== old[machineName])) body.name = r.name;
        copy('Model', 'model');
        copy('Serial', 'serialNumber');
        copy('Thông số nhà sản xuất', 'specifications');
        copy('Ghi chú', 'note');
        const dep = dept(r.cells[field('Khoa')] ?? '');
        if (!this.service.canSeeAll(user) && (!dep || !this.service.scopeDeptIds(user).includes(dep.id)))
          errors.push('Khoa chưa khớp hoặc ngoài phạm vi quản lý.');
        const deptId = dep?.id ?? 0;
        if (!locations.has(deptId))
          locations.set(deptId, lookup(locs.filter((l) => !l.departmentId || l.departmentId === deptId)));
        const refs = [
          ['Khoa', 'departmentId', dept],
          ['Loại máy', 'categoryId', category],
          ['Vị trí cụ thể', 'locationId', locations.get(deptId)!],
          ['Nguồn kinh phí', 'fundingSourceId', funding],
        ] as const;
        for (const [label, key, find] of refs) {
          const value = r.cells[field(label)];
          if (!value) {
            if (edit?.clear.includes(field(label))) body[key] = null;
            continue;
          }
          const item = find(value);
          if (!item && previous && old[field(label)] !== value) body[key] = null;
          if (!item) warnings.push(`${label}: ${value} (giữ trong sổ, chưa liên kết danh mục)`);
          else if (value !== old[field(label)]) body[key] = item.id;
        }
        const date = r.cells[field('Ngày Lắp máy')];
        if (edit?.clear.includes(field('Ngày Lắp máy'))) body.inUseDate = null;
        if (date && date !== old[field('Ngày Lắp máy')]) {
          const iso = date.replace(
            /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
            (_, d, m, y) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`,
          );
          const parsed = new Date(iso + 'T00:00:00Z');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso)
            errors.push('Ngày lắp máy không hợp lệ.');
          else body.inUseDate = iso;
        }
        const action = errors.length ? 'error' : previous ? 'update' : 'create';
        return { ...r, body, previous, action, errors, warnings };
      });
      const summary = {
        total: rows.length,
        create: planned.filter((r) => r.action === 'create').length,
        update: planned.filter((r) => r.action === 'update').length,
        error: planned.filter((r) => r.errors.length).length,
        columns,
        newSuppliers: [],
        sheet: 'DSMay',
      };
      if (opts.dryRun || summary.error) {
        return {
          dryRun: true,
          blocked: !!summary.error,
          summary,
          rows: planned.map(({ line, code, name, action, errors, warnings }) => ({
            line,
            code,
            name,
            action,
            errors,
            warnings,
          })),
        };
      }
      await tx
        .insert(assetRegisterColumns)
        .values(columns.map((path) => ({ path })))
        .onConflictDoNothing();
      for (const r of planned) {
        try {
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
            await this.service.addEvent(tx, id, 'DS_MAY', 'Nhập sổ thiết bị DSMay', { line: r.line }, user);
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
}
