import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import * as ExcelJS from 'exceljs';
import * as JSZip from 'jszip';
import { buildPage } from '../../common/dto/query.dto';
import {
  assertFilterColumn,
  columnFilterConditions,
  columnSortOrder,
  distinctFilterValues,
  distinctFilterValuesFromRows,
  prepareFilterValuesListQuery,
  type FilterValuesQuery,
} from '../../common/excel-column-filter';
import type { AccessContext } from '../../common/types/access-context';
import { DbService } from '../../db/db.service';
import {
  bhytCaseEvents,
  bhytCases,
  bhytImportConfigs,
  bhytSessions,
  departments,
  permissions,
  rolePermissions,
  roles,
  userRoles,
  users,
} from '../../db/schema';
import { demTong } from '../audit/dem-tong';
import { NotificationCenterService } from '../notifications/notification-center.service';
import {
  ACTION_LABELS,
  BHYT_STATUS_LABELS,
  DEFAULT_MAPPING,
  DEFAULT_SHEET,
  canDoAction,
  caseDedupeKey,
  detectMapping,
  hasPerm,
  isDoctorScoped,
  sanitizeMapping,
  sanitizeSheetConfigs,
  transitionTarget,
  type BhytAction,
  type BhytField,
  type BhytStatus,
  type ColumnMapping,
  type SheetImportConfig,
} from './bhyt.logic';

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_ROWS = 20000;

type CaseRow = typeof bhytCases.$inferSelect;

@Injectable()
export class BhytService {
  constructor(
    private readonly db: DbService,
    private readonly notifyCenter: NotificationCenterService,
  ) {}

  /* ---------------------------------------------------------- Phạm vi dữ liệu */
  private scopeCond(user: AccessContext): SQL | undefined {
    return isDoctorScoped(user) ? eq(bhytCases.assigneeId, user.id) : undefined;
  }

  private assertManage(user: AccessContext) {
    if (!hasPerm(user, 'bhyt.manage')) throw new ForbiddenException('Cần quyền BHYT quản trị (bhyt.manage)');
  }

  /* --------------------------------------------------------------- Phiên */
  /** Cột phiên cho lọc Excel + giá trị phân biệt (khớp trường giao diện hiển thị). */
  private static readonly SESSION_COLUMNS = [
    'name', 'note', 'fileName', 'sheetName', 'createdByName', 'importedAt',
    'totalCases', 'visibleTotal', 'createdAt', 'updatedAt',
  ];

  private async sessionRows(user: AccessContext) {
    const scoped = isDoctorScoped(user);
    const counts = await this.db.db
      .select({
        sessionId: bhytCases.sessionId,
        status: bhytCases.status,
        total: sql<number>`count(*)::int`,
      })
      .from(bhytCases)
      .where(scoped ? eq(bhytCases.assigneeId, user.id) : undefined)
      .groupBy(bhytCases.sessionId, bhytCases.status);
    const bySession = new Map<number, Record<string, number>>();
    for (const c of counts) {
      const m = bySession.get(c.sessionId) ?? {};
      m[c.status] = c.total;
      bySession.set(c.sessionId, m);
    }
    const rows = await this.db.db
      .select({
        id: bhytSessions.id,
        name: bhytSessions.name,
        note: bhytSessions.note,
        fileName: bhytSessions.fileName,
        sheetName: bhytSessions.sheetName,
        sheetNames: bhytSessions.sheetNames,
        importedAt: bhytSessions.importedAt,
        totalCases: bhytSessions.totalCases,
        createdBy: bhytSessions.createdBy,
        createdAt: bhytSessions.createdAt,
        updatedAt: bhytSessions.updatedAt,
        createdByName: users.fullName,
      })
      .from(bhytSessions)
      .leftJoin(users, eq(users.id, bhytSessions.createdBy))
      .orderBy(desc(bhytSessions.createdAt));
    const all = rows
      .filter((r) => !scoped || bySession.has(r.id))
      .map((r) => {
        const statusCounts = bySession.get(r.id) ?? {};
        const visibleTotal = Object.values(statusCounts).reduce((a, b) => a + b, 0);
        return { ...r, statusCounts, visibleTotal };
      });
    return all;
  }

  /** Lọc cột kiểu Excel trên dòng phiên (trong bộ nhớ); excludeKey bỏ lọc của chính cột. */
  private filterSessionRows(all: Awaited<ReturnType<BhytService['sessionRows']>>, q: any, excludeKey?: string) {
    // Đọc bộ lọc một lần, không phân tích lại JSON cho từng phiên.
    const parsed = (() => { try { return JSON.parse(q.colFilters ?? '{}') ?? {}; } catch { return {}; } })();
    const filters = Object.entries<any>(parsed).filter(([key]) => key !== excludeKey);
    return all.filter((r) => {
      return filters.every(([key, f]) => {
        const raw = (r as any)[key];
        const text = raw === null || raw === undefined ? '' : String(raw);
        const v = f?.value === undefined || f?.value === null ? '' : String(f.value);
        switch (f?.op ?? 'contains') {
          case 'empty': return text === '';
          case 'notEmpty': return text !== '';
          case 'in': return Array.isArray(f.values) && f.values.map(String).includes(text);
          case 'eq': return text === v;
          case 'neq': return text !== v;
          case 'startsWith': return text.toLowerCase().startsWith(v.toLowerCase());
          case 'endsWith': return text.toLowerCase().endsWith(v.toLowerCase());
          case 'notContains': return !text.toLowerCase().includes(v.toLowerCase());
          case 'range': case 'between': {
            const n = Number(raw); const lo = f.min ?? f.value; const hi = f.max ?? f.value2;
            return (lo === undefined || lo === '' || n >= Number(lo)) && (hi === undefined || hi === '' || n <= Number(hi));
          }
          case 'gt': return Number(raw) > Number(v);
          case 'gte': return Number(raw) >= Number(v);
          case 'lt': return Number(raw) < Number(v);
          case 'lte': return Number(raw) <= Number(v);
          default: return text.toLowerCase().includes(v.toLowerCase());
        }
      });
    });
  }

  async listSessions(user: AccessContext, q: any = {}): Promise<any> {
    const filtered = this.filterSessionRows(await this.sessionRows(user), q);
    if (q.sortBy) {
      const dir = q.sortDir === 'desc' ? -1 : 1;
      filtered.sort((a, b) => dir * String((a as any)[q.sortBy] ?? '').localeCompare(String((b as any)[q.sortBy] ?? ''), 'vi', { numeric: true }));
    }
    if (q.page !== undefined || q.pageSize !== undefined) {
      const page = Math.max(1, Number(q.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 5)));
      return buildPage(filtered.slice((page - 1) * pageSize, page * pageSize), filtered.length, page, pageSize);
    }
    return filtered;
  }

  /** Giá trị phân biệt cho popup lọc cột của bảng phiên (scope bác sĩ như danh sách). */
  async sessionFilterValues(user: AccessContext, query: FilterValuesQuery) {
    const { column, valueQ, offset, limit, listQuery } = prepareFilterValuesListQuery(query);
    assertFilterColumn(column, Object.fromEntries(BhytService.SESSION_COLUMNS.map((k) => [k, true])));
    const rows = this.filterSessionRows(await this.sessionRows(user), listQuery, column);
    return distinctFilterValuesFromRows(rows as unknown as Record<string, unknown>[], column, { valueQ, offset, limit });
  }

  async createSession(user: AccessContext, dto: any) {
    this.assertManage(user);
    const name = String(dto?.name ?? '').trim();
    if (!name) throw new BadRequestException('Nhập tên phiên làm việc');
    const [row] = await this.db.db
      .insert(bhytSessions)
      .values({ name, note: String(dto?.note ?? '').trim(), createdBy: user.id })
      .returning();
    return row;
  }

  async updateSession(user: AccessContext, id: number, dto: any) {
    this.assertManage(user);
    const name = String(dto?.name ?? '').trim();
    if (!name) throw new BadRequestException('Nhập tên phiên làm việc');
    const [row] = await this.db.db
      .update(bhytSessions)
      .set({ name, note: String(dto?.note ?? '').trim(), updatedAt: new Date() })
      .where(eq(bhytSessions.id, id))
      .returning();
    if (!row) throw new NotFoundException('Không tìm thấy phiên làm việc');
    return row;
  }

  async deleteSession(user: AccessContext, id: number) {
    this.assertManage(user);
    const [session] = await this.db.db.select().from(bhytSessions).where(eq(bhytSessions.id, id)).limit(1);
    if (!session) throw new NotFoundException('Không tìm thấy phiên làm việc');
    const byStatus = await this.db.db
      .select({ status: bhytCases.status, total: sql<number>`count(*)::int` })
      .from(bhytCases)
      .where(eq(bhytCases.sessionId, id))
      .groupBy(bhytCases.status);
    const blocked = byStatus.filter((r) => r.status !== 'DANG_XU_LY');
    const blockedTotal = blocked.reduce((a, r) => a + r.total, 0);
    if (blockedTotal > 0) {
      const detail = blocked
        .map((r) => `${BHYT_STATUS_LABELS[r.status as BhytStatus] ?? r.status}: ${r.total} ca`)
        .join(', ');
      throw new ConflictException(
        `Không xoá được phiên: còn ${blockedTotal} ca không ở trạng thái Đang xử lý (${detail}). Chỉ xoá được phiên khi mọi ca đang xử lý.`,
      );
    }
    const deletable = byStatus.find((r) => r.status === 'DANG_XU_LY')?.total ?? 0;
    await this.db.db.transaction(async (tx) => {
      const caseIds = tx.select({ id: bhytCases.id }).from(bhytCases).where(eq(bhytCases.sessionId, id));
      await tx.delete(bhytCaseEvents).where(sql`${bhytCaseEvents.caseId} in (${caseIds})`);
      await tx.delete(bhytCases).where(eq(bhytCases.sessionId, id));
      await tx.delete(bhytSessions).where(eq(bhytSessions.id, id));
    });
    return { message: `Đã xoá phiên "${session.name}" cùng ${deletable} ca đang xử lý`, deletedCases: deletable };
  }

  /* ---------------------------------------------------- Cấu hình nhập Excel */
  /** Danh sách sheet + ánh xạ của một dòng cấu hình; cấu hình cũ một sheet tự thành danh sách 1 phần tử. */
  private configSheets(row: any): SheetImportConfig[] {
    if (!row) return [{ sheetName: DEFAULT_SHEET, columnMapping: { ...DEFAULT_MAPPING } }];
    return sanitizeSheetConfigs(row.sheets, row.sheetName || DEFAULT_SHEET, row.columnMapping);
  }

  async getImportConfig(user: AccessContext) {
    const [mine] = await this.db.db
      .select()
      .from(bhytImportConfigs)
      .where(eq(bhytImportConfigs.userId, user.id))
      .limit(1);
    const [global] = await this.db.db
      .select()
      .from(bhytImportConfigs)
      .where(isNull(bhytImportConfigs.userId))
      .limit(1);
    const pick = mine ?? global;
    const sheets = this.configSheets(pick);
    return {
      // sheetName/columnMapping = sheet đầu tiên, giữ tương thích giao diện/API cũ một sheet.
      sheetName: sheets[0]?.sheetName || DEFAULT_SHEET,
      columnMapping: sheets[0]?.columnMapping ?? sanitizeMapping(DEFAULT_MAPPING),
      sheets,
      source: mine ? 'mine' : global ? 'global' : 'default',
      hasMine: !!mine,
      hasGlobal: !!global,
    };
  }

  async saveImportConfig(user: AccessContext, dto: any) {
    const scope = dto?.scope === 'global' ? 'global' : 'mine';
    if (scope === 'global') this.assertManage(user);
    else if (!hasPerm(user, 'bhyt.manage') && !hasPerm(user, 'bhyt.assign')) {
      throw new ForbiddenException('Cần quyền BHYT để lưu cấu hình nhập');
    }
    const sheets = sanitizeSheetConfigs(dto?.sheets, dto?.sheetName ?? DEFAULT_SHEET, dto?.columnMapping);
    if (!sheets.length) throw new BadRequestException('Chưa chọn sheet nào để lưu cấu hình');
    const sheetName = sheets[0].sheetName;
    const columnMapping = sheets[0].columnMapping;
    const userId = scope === 'global' ? null : user.id;
    const cond = userId === null ? isNull(bhytImportConfigs.userId) : eq(bhytImportConfigs.userId, userId);
    const [existing] = await this.db.db.select().from(bhytImportConfigs).where(cond).limit(1);
    if (existing) {
      const [row] = await this.db.db
        .update(bhytImportConfigs)
        .set({ sheetName, columnMapping, sheets, updatedAt: new Date() })
        .where(eq(bhytImportConfigs.id, existing.id))
        .returning();
      return { ...row, sheets, scope };
    }
    const [row] = await this.db.db
      .insert(bhytImportConfigs)
      .values({ userId, sheetName, columnMapping, sheets })
      .returning();
    return { ...row, sheets, scope };
  }

  /* ------------------------------------------------------------- Đọc Excel */
  private async loadWorkbook(dto: any): Promise<{ wb: ExcelJS.Workbook; fileName: string }> {
    const b64 = String(dto?.contentBase64 ?? '');
    if (!b64) throw new BadRequestException('Chưa chọn file Excel');
    if (b64.length > MAX_FILE_BYTES * 1.4) throw new BadRequestException('File vượt quá 15 MB');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length === 0 || buf.length > MAX_FILE_BYTES) {
      throw new BadRequestException('File trống hoặc vượt quá 15 MB');
    }
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buf as any);
    } catch {
      // File xuất từ HIS dùng tiền tố namespace (x:workbook, x:sheet…) khiến ExcelJS
      // không nhận diện được sheet — chuẩn hoá bỏ tiền tố trong zip rồi đọc lại.
      try {
        const normalized = await this.normalizeXlsxNamespaces(buf);
        await wb.xlsx.load(normalized as any);
      } catch {
        throw new BadRequestException('Không đọc được file — hãy chọn file Excel .xlsx hợp lệ');
      }
    }
    return { wb, fileName: String(dto?.fileName ?? 'file.xlsx') };
  }

  private async normalizeXlsxNamespaces(buf: Buffer): Promise<Buffer> {
    const zip = await JSZip.loadAsync(buf);
    for (const name of Object.keys(zip.files)) {
      if (!name.endsWith('.xml') || !(name.startsWith('xl/') || name === 'docProps/app.xml')) continue;
      const file = zip.file(name);
      if (!file) continue;
      const xml = (await file.async('string'))
        .replace(/^\uFEFF/, '')
        .replace(/<(\/?)[A-Za-z0-9_]+:/g, '<$1')
        .replace(/\sxmlns:(?!r=)[A-Za-z0-9_]+="[^"]*"/g, '');
      zip.file(name, xml);
    }
    return zip.generateAsync({ type: 'nodebuffer' });
  }

  private sheetRows(ws: ExcelJS.Worksheet): { headers: string[]; rows: string[][] } {
    const cellText = (v: unknown): string => {
      if (v === null || v === undefined) return '';
      if (typeof v === 'object') {
        const o = v as any;
        if (o.richText) return o.richText.map((t: any) => t.text).join('');
        if (o.text) return String(o.text);
        if (o.result !== undefined) return String(o.result ?? '');
        if (o instanceof Date) return o.toISOString().slice(0, 10);
        return '';
      }
      return String(v);
    };
    const all: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals: string[] = [];
      const max = Math.max(row.cellCount, 1);
      for (let c = 1; c <= max; c++) vals.push(cellText(row.getCell(c).value).trim());
      all.push(vals);
    });
    const headers = (all[0] ?? []).map((h, i) => h || `Cột ${i + 1}`);
    const rows = all.slice(1).filter((r) => r.some((c) => c !== ''));
    return { headers, rows };
  }

  /** Liệt kê sheet + tiêu đề + xem trước thô + ánh xạ gợi ý (theo cấu hình đã lưu, từng sheet). */
  async inspectExcel(user: AccessContext, dto: any) {
    this.assertManage(user);
    const { wb, fileName } = await this.loadWorkbook(dto);
    const config = await this.getImportConfig(user);
    const savedBySheet = new Map(config.sheets.map((x) => [x.sheetName, x.columnMapping]));
    const sheets = wb.worksheets.map((ws) => {
      const { headers, rows } = this.sheetRows(ws);
      return {
        name: ws.name,
        headers,
        rowCount: rows.length,
        preview: rows.slice(0, 10),
        // Ánh xạ đã lưu riêng cho sheet này; chưa có thì dùng ánh xạ chung để tự nhận diện.
        suggestedMapping: detectMapping(headers, savedBySheet.get(ws.name) ?? config.columnMapping),
      };
    });
    if (!sheets.length) throw new BadRequestException('File không có sheet nào');
    const preferredSheets = config.sheets.map((x) => x.sheetName).filter((n) => sheets.some((sh) => sh.name === n));
    if (!preferredSheets.length) {
      preferredSheets.push(
        (sheets.find((sh) => sh.name === DEFAULT_SHEET) ?? sheets[0]).name,
      );
    }
    return { fileName, sheets, preferredSheet: preferredSheets[0], preferredSheets, config };
  }

  /**
   * Các sheet người dùng chọn nhập (nhiều sheet cùng file), mỗi sheet ánh xạ riêng.
   * Tương thích cũ: chỉ gửi sheetName + columnMapping thì coi như chọn một sheet.
   * Sheet đã chọn mà không có trong file → báo lỗi rõ, không tự nhảy sang sheet khác.
   */
  private resolveSheetSelections(
    wb: ExcelJS.Workbook,
    dto: any,
  ): { ws: ExcelJS.Worksheet; sheetName: string; mapping: ColumnMapping; headers: string[]; rows: string[][] }[] {
    const selections = sanitizeSheetConfigs(dto?.sheets, dto?.sheetName, dto?.columnMapping);
    if (!selections.length) throw new BadRequestException('Chưa chọn sheet nào để nhập');
    return selections.map((sel) => {
      const ws = wb.getWorksheet(sel.sheetName);
      if (!ws) {
        throw new BadRequestException(
          `Không tìm thấy sheet "${sel.sheetName}" trong file (file có: ${wb.worksheets.map((w) => w.name).join(', ')})`,
        );
      }
      const { headers, rows } = this.sheetRows(ws);
      const mapping = Object.values(sel.columnMapping).some(Boolean)
        ? sel.columnMapping
        : detectMapping(headers, dto?.columnMapping);
      return { ws, sheetName: ws.name, mapping, headers, rows };
    });
  }

  private parseMappedRows(
    headers: string[],
    rows: string[][],
    mapping: ColumnMapping,
    sheetName = '',
  ): { valid: Record<BhytField, string>[]; invalid: { row: number; reason: string }[] } {
    const idx = {} as Record<BhytField, number>;
    (Object.keys(mapping) as BhytField[]).forEach((f) => {
      idx[f] = mapping[f] ? headers.indexOf(mapping[f]) : -1;
    });
    if (idx.maLk < 0) throw new BadRequestException(`Sheet "${sheetName}": chưa ánh xạ cột Mã KCB (MA_LK) — cột bắt buộc`);
    const valid: Record<BhytField, string>[] = [];
    const invalid: { row: number; reason: string }[] = [];
    rows.slice(0, MAX_ROWS).forEach((r, i) => {
      const rec = {} as Record<BhytField, string>;
      (Object.keys(mapping) as BhytField[]).forEach((f) => {
        rec[f] = idx[f] >= 0 ? (r[idx[f]] ?? '').trim() : '';
      });
      if (!rec.maLk) invalid.push({ row: i + 2, reason: 'Thiếu mã KCB (MA_LK)' });
      else valid.push(rec);
    });
    return { valid, invalid };
  }

  /**
   * Xem trước nhập nhiều sheet: đếm nạp được / trùng / lỗi theo từng sheet và tổng.
   * Chống trùng xét cả trong từng sheet, giữa các sheet đã chọn và ca đã có trong phiên.
   */
  async previewImport(user: AccessContext, dto: any) {
    this.assertManage(user);
    const { wb } = await this.loadWorkbook(dto);
    const selections = this.resolveSheetSelections(wb, dto);
    const sessionId = Number(dto?.sessionId) || null;
    const existingKeys = sessionId ? await this.existingKeys(sessionId) : new Set<string>();
    const seen = new Set<string>();
    const perSheet: any[] = [];
    const preview: any[] = [];
    const invalidRows: any[] = [];
    for (const sel of selections) {
      const { valid, invalid } = this.parseMappedRows(sel.headers, sel.rows, sel.mapping, sel.sheetName);
      let duplicates = 0;
      let importable = 0;
      for (const r of valid) {
        const k = caseDedupeKey(r);
        if (seen.has(k) || existingKeys.has(k)) duplicates++;
        else {
          seen.add(k);
          importable++;
          if (preview.length < 50) preview.push({ ...r, sourceSheet: sel.sheetName });
        }
      }
      perSheet.push({
        sheetName: sel.sheetName,
        totalRows: sel.rows.length,
        importable,
        duplicates,
        invalid: invalid.length,
        invalidRows: invalid.slice(0, 20).map((r) => ({ ...r, sheetName: sel.sheetName })),
      });
      invalidRows.push(...perSheet[perSheet.length - 1].invalidRows);
    }
    const sum = (key: string) => perSheet.reduce((a, x) => a + x[key], 0);
    return {
      sheetName: selections.map((x) => x.sheetName).join(', '),
      sheetNames: selections.map((x) => x.sheetName),
      sheets: perSheet,
      totalRows: sum('totalRows'),
      importable: sum('importable'),
      duplicates: sum('duplicates'),
      invalid: sum('invalid'),
      invalidRows: invalidRows.slice(0, 20),
      preview,
    };
  }

  private async existingKeys(sessionId: number): Promise<Set<string>> {
    const rows = await this.db.db
      .select({
        maLk: bhytCases.maLk, maThuoc: bhytCases.maThuoc, tenHoatChat: bhytCases.tenHoatChat,
        tenThuoc: bhytCases.tenThuoc, maBenhHis: bhytCases.maBenhHis,
        maBenhYeuCau: bhytCases.maBenhYeuCau, maLoi: bhytCases.maLoi, moTa: bhytCases.moTa,
      })
      .from(bhytCases)
      .where(eq(bhytCases.sessionId, sessionId));
    return new Set(rows.map(caseDedupeKey));
  }

  /**
   * Nhập nhiều sheet của cùng một file Excel vào một phiên có sẵn, hoặc tạo phiên mới.
   * Một transaction, chèn theo lô 500; dòng giống hệt ca đã có trong phiên hoặc trùng
   * giữa các sheet đã chọn bị bỏ qua; mỗi ca ghi nguồn sheet (source_sheet) + mô tả (mo_ta).
   */
  async importExcel(user: AccessContext, dto: any) {
    this.assertManage(user);
    const { wb, fileName } = await this.loadWorkbook(dto);
    const selections = this.resolveSheetSelections(wb, dto).map((sel) => ({
      ...sel,
      ...this.parseMappedRows(sel.headers, sel.rows, sel.mapping, sel.sheetName),
    }));

    const result = await this.db.db.transaction(async (tx) => {
      let sessionId = Number(dto?.sessionId) || null;
      let existingSheetNames: string[] = [];
      if (sessionId) {
        const [sess] = await tx.select({ id: bhytSessions.id, sheetNames: bhytSessions.sheetNames })
          .from(bhytSessions).where(eq(bhytSessions.id, sessionId)).limit(1);
        if (!sess) throw new NotFoundException('Không tìm thấy phiên làm việc');
        existingSheetNames = Array.isArray(sess.sheetNames) ? (sess.sheetNames as string[]) : [];
      } else {
        const name =
          String(dto?.sessionName ?? '').trim() ||
          fileName.replace(/\.(xlsx|xls)$/i, '') ||
          'Phiên BHYT';
        const [sess] = await tx
          .insert(bhytSessions)
          .values({ name, createdBy: user.id })
          .returning({ id: bhytSessions.id });
        sessionId = sess.id;
      }
      const existing = new Set(
        (
          await tx
            .select({
              maLk: bhytCases.maLk, maThuoc: bhytCases.maThuoc, tenHoatChat: bhytCases.tenHoatChat,
              tenThuoc: bhytCases.tenThuoc, maBenhHis: bhytCases.maBenhHis,
              maBenhYeuCau: bhytCases.maBenhYeuCau, maLoi: bhytCases.maLoi, moTa: bhytCases.moTa,
            })
            .from(bhytCases)
            .where(eq(bhytCases.sessionId, sessionId))
        ).map(caseDedupeKey),
      );
      const seen = new Set<string>();
      const now = new Date();
      const perSheet: any[] = [];
      for (const sel of selections) {
        const toInsert: Record<BhytField, string>[] = [];
        let duplicates = 0;
        for (const r of sel.valid) {
          const k = caseDedupeKey(r);
          if (seen.has(k) || existing.has(k)) duplicates++;
          else {
            seen.add(k);
            toInsert.push(r);
          }
        }
        for (let i = 0; i < toInsert.length; i += 500) {
          const batch = toInsert.slice(i, i + 500);
          const inserted = await tx
            .insert(bhytCases)
            .values(
              batch.map((r) => ({
                sessionId: sessionId!,
                maLk: r.maLk,
                maThuoc: r.maThuoc,
                tenHoatChat: r.tenHoatChat,
                tenThuoc: r.tenThuoc,
                maBenhHis: r.maBenhHis,
                maBenhYeuCau: r.maBenhYeuCau,
                maLoi: r.maLoi,
                moTa: r.moTa,
                sourceSheet: sel.sheetName,
                status: 'DANG_XU_LY',
              })),
            )
            .returning({ id: bhytCases.id });
          await tx.insert(bhytCaseEvents).values(
            inserted.map((c) => ({
              caseId: c.id,
              eventType: 'IMPORT',
              toStatus: 'DANG_XU_LY',
              actorId: user.id,
              actorName: user.fullName,
              note: `Nhập từ ${fileName} · sheet ${sel.sheetName}`,
            })),
          );
        }
        perSheet.push({
          sheetName: sel.sheetName,
          totalRows: sel.rows.length,
          imported: toInsert.length,
          duplicates,
          invalid: sel.invalid.length,
          invalidRows: sel.invalid.slice(0, 20).map((r) => ({ ...r, sheetName: sel.sheetName })),
        });
      }
      const [{ total } = { total: 0 }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(bhytCases)
        .where(eq(bhytCases.sessionId, sessionId));
      // Phiên nhập thêm sheet sau này: gộp danh sách sheet, không mất sheet đã nhập trước.
      const sheetNames = [...existingSheetNames];
      for (const sel of selections) if (!sheetNames.includes(sel.sheetName)) sheetNames.push(sel.sheetName);
      await tx
        .update(bhytSessions)
        .set({ fileName, sheetName: sheetNames.join(', '), sheetNames, importedAt: now, totalCases: total, updatedAt: now })
        .where(eq(bhytSessions.id, sessionId));
      if (dto?.saveConfig) {
        await this.saveImportConfigInTx(tx, user, {
          scope: dto.saveConfig === 'global' ? 'global' : 'mine',
          sheets: selections.map((sel) => ({ sheetName: sel.sheetName, columnMapping: sel.mapping })),
        });
      }
      const sum = (key: string) => perSheet.reduce((a, x) => a + x[key], 0);
      return {
        sessionId,
        sheetName: sheetNames.join(', '),
        sheetNames,
        sheets: perSheet,
        fileName,
        importedAt: now,
        totalRows: sum('totalRows'),
        imported: sum('imported'),
        duplicates: sum('duplicates'),
        invalid: sum('invalid'),
        invalidRows: perSheet.flatMap((x) => x.invalidRows).slice(0, 20),
        sessionTotalCases: total,
      };
    });
    return result;
  }

  private async saveImportConfigInTx(tx: any, user: AccessContext, dto: any) {
    const sheets = sanitizeSheetConfigs(dto.sheets, dto.sheetName, dto.columnMapping);
    if (!sheets.length) return;
    const userId = dto.scope === 'global' ? null : user.id;
    const cond = userId === null ? isNull(bhytImportConfigs.userId) : eq(bhytImportConfigs.userId, userId);
    const [existing] = await tx.select().from(bhytImportConfigs).where(cond).limit(1);
    const values = {
      sheetName: sheets[0].sheetName,
      columnMapping: sheets[0].columnMapping,
      sheets,
      updatedAt: new Date(),
    };
    if (existing) {
      await tx.update(bhytImportConfigs).set(values).where(eq(bhytImportConfigs.id, existing.id));
    } else {
      await tx.insert(bhytImportConfigs).values({ userId, ...values });
    }
  }

  /* ---------------------------------------------------------- Danh sách ca */
  /** Danh sách trắng cột lọc Excel của ca BHYT (dùng chung list + filter-values). */
  private caseExprs(): Record<string, unknown> {
    return {
      maLk: bhytCases.maLk, maThuoc: bhytCases.maThuoc, tenHoatChat: bhytCases.tenHoatChat,
      tenThuoc: bhytCases.tenThuoc, maLoi: bhytCases.maLoi, moTa: bhytCases.moTa,
      sourceSheet: bhytCases.sourceSheet, status: bhytCases.status,
      assigneeName: sql`(select full_name from users u2 where u2.id = ${bhytCases.assigneeId})`,
      sessionName: sql`(select name from bhyt_sessions s2 where s2.id = ${bhytCases.sessionId})`,
      createdAt: bhytCases.createdAt, updatedAt: bhytCases.updatedAt,
    };
  }

  /** Điều kiện danh sách ca (scope bác sĩ + mọi bộ lọc) — list và filter-values dùng chung. */
  private caseWhere(user: AccessContext, q: any): SQL[] {
    const where: SQL[] = [];
    const scope = this.scopeCond(user);
    if (scope) where.push(scope);
    if (q.sessionId) where.push(eq(bhytCases.sessionId, Number(q.sessionId)));
    if (q.status) where.push(eq(bhytCases.status, String(q.status)));
    if (q.maLoi) where.push(eq(bhytCases.maLoi, String(q.maLoi)));
    if (q.assigneeId === 'none') where.push(isNull(bhytCases.assigneeId));
    else if (q.assigneeId && !isDoctorScoped(user)) {
      where.push(eq(bhytCases.assigneeId, Number(q.assigneeId)));
    }
    const term = String(q.q ?? '').trim().replace(/[%_\\]/g, '\\$&');
    if (term) {
      where.push(
        or(
          ilike(bhytCases.maLk, `%${term}%`),
          ilike(bhytCases.maThuoc, `%${term}%`),
          ilike(bhytCases.tenThuoc, `%${term}%`),
          ilike(bhytCases.tenHoatChat, `%${term}%`),
          ilike(bhytCases.moTa, `%${term}%`),
          ilike(bhytCases.sourceSheet, `%${term}%`),
        ) as SQL,
      );
    }
    where.push(...columnFilterConditions(q.colFilters, this.caseExprs()));
    return where;
  }

  /** Giá trị phân biệt cho popup lọc cột của bảng ca (scope bác sĩ như danh sách). */
  async caseFilterValues(user: AccessContext, query: FilterValuesQuery) {
    const { column, valueQ, offset, limit, listQuery } = prepareFilterValuesListQuery(query, {
      status: ['status'], maLoi: ['maLoi'], assigneeName: ['assigneeId'],
    });
    const expr = assertFilterColumn(column, this.caseExprs());
    return distinctFilterValues(this.db.db, bhytCases, expr, this.caseWhere(user, listQuery), {
      valueQ, offset, limit,
      labels: column === 'status' ? BHYT_STATUS_LABELS : undefined,
    });
  }

  async listCases(user: AccessContext, q: any) {
    const caseExprs = this.caseExprs();
    const where = this.caseWhere(user, q);
    const cond = where.length ? and(...where) : undefined;
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(200, Math.max(1, Number(q.pageSize ?? 50)));
    const rows = await this.db.db
      .select({
        id: bhytCases.id,
        sessionId: bhytCases.sessionId,
        sessionName: bhytSessions.name,
        maLk: bhytCases.maLk,
        maThuoc: bhytCases.maThuoc,
        tenHoatChat: bhytCases.tenHoatChat,
        tenThuoc: bhytCases.tenThuoc,
        maLoi: bhytCases.maLoi,
        moTa: bhytCases.moTa,
        sourceSheet: bhytCases.sourceSheet,
        status: bhytCases.status,
        assigneeId: bhytCases.assigneeId,
        assigneeName: users.fullName,
        createdAt: bhytCases.createdAt,
        updatedAt: bhytCases.updatedAt,
      })
      .from(bhytCases)
      .leftJoin(bhytSessions, eq(bhytSessions.id, bhytCases.sessionId))
      .leftJoin(users, eq(users.id, bhytCases.assigneeId))
      .where(cond)
      .orderBy(columnSortOrder(q.sortBy, q.sortDir, caseExprs) ?? desc(bhytCases.createdAt), desc(bhytCases.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const total = await demTong(rows.length, { limit: pageSize, offset: (page - 1) * pageSize }, async () => {
      const [row] = await this.db.db
        .select({ total: sql<number>`count(*)::int` })
        .from(bhytCases)
        .where(cond);
      return row?.total ?? 0;
    });
    return buildPage(
      rows.map((r) => ({ ...r, statusLabel: BHYT_STATUS_LABELS[r.status as BhytStatus] ?? r.status })),
      total,
      page,
      pageSize,
    );
  }

  /** Số ca theo trạng thái + danh sách mã lỗi (trong phạm vi người dùng) cho bộ lọc kiểu Excel. */
  async stats(user: AccessContext, q: any = {}) {
    const where: SQL[] = [];
    const scope = this.scopeCond(user);
    if (scope) where.push(scope);
    if (q.sessionId) where.push(eq(bhytCases.sessionId, Number(q.sessionId)));
    const cond = where.length ? and(...where) : undefined;
    const byStatus = await this.db.db
      .select({ status: bhytCases.status, total: sql<number>`count(*)::int` })
      .from(bhytCases)
      .where(cond)
      .groupBy(bhytCases.status);
    const errorCodes = await this.db.db
      .select({ maLoi: bhytCases.maLoi, total: sql<number>`count(*)::int` })
      .from(bhytCases)
      .where(cond)
      .groupBy(bhytCases.maLoi)
      .orderBy(asc(bhytCases.maLoi));
    const statusCounts: Record<string, number> = {};
    let total = 0;
    for (const r of byStatus) {
      statusCounts[r.status] = r.total;
      total += r.total;
    }
    return { total, statusCounts, errorCodes: errorCodes.filter((e) => e.maLoi) };
  }

  private async loadCase(user: AccessContext, id: number): Promise<CaseRow> {
    const [row] = await this.db.db.select().from(bhytCases).where(eq(bhytCases.id, id)).limit(1);
    if (!row) throw new NotFoundException('Không tìm thấy ca BHYT');
    if (isDoctorScoped(user) && row.assigneeId !== user.id) {
      throw new ForbiddenException('Ca này không được gán cho bạn');
    }
    return row;
  }

  async caseDetail(user: AccessContext, id: number) {
    const row = await this.loadCase(user, id);
    const [session] = await this.db.db
      .select({ id: bhytSessions.id, name: bhytSessions.name, fileName: bhytSessions.fileName, sheetName: bhytSessions.sheetName, sheetNames: bhytSessions.sheetNames, importedAt: bhytSessions.importedAt })
      .from(bhytSessions)
      .where(eq(bhytSessions.id, row.sessionId))
      .limit(1);
    // Tên năm người liên quan lấy trong một truy vấn.
    const peopleIds = [...new Set([row.assigneeId, row.assignedBy, row.confirmedErrorBy, row.fixedBy, row.reconciledBy]
      .filter((v): v is number => !!v))];
    const people = new Map(
      (peopleIds.length
        ? await this.db.db
            .select({ id: users.id, fullName: users.fullName, title: users.title })
            .from(users)
            .where(inArray(users.id, peopleIds))
        : []
      ).map((u) => [u.id, u]),
    );
    const nameOf = (uid: number | null) => (uid ? (people.get(uid) ?? null) : null);
    const events = await this.db.db
      .select()
      .from(bhytCaseEvents)
      .where(eq(bhytCaseEvents.caseId, id))
      .orderBy(asc(bhytCaseEvents.createdAt), asc(bhytCaseEvents.id));
    const actions = (['confirm-error', 'fix-done', 'reconcile', 'revert'] as BhytAction[]).filter((a) =>
      canDoAction(user, a, row),
    );
    return {
      ...row,
      statusLabel: BHYT_STATUS_LABELS[row.status as BhytStatus] ?? row.status,
      session: session ?? null,
      assignee: nameOf(row.assigneeId),
      assignedByUser: nameOf(row.assignedBy),
      confirmedErrorByUser: nameOf(row.confirmedErrorBy),
      fixedByUser: nameOf(row.fixedBy),
      reconciledByUser: nameOf(row.reconciledBy),
      events: events.map((e) => ({
        ...e,
        fromStatusLabel: e.fromStatus ? (BHYT_STATUS_LABELS[e.fromStatus as BhytStatus] ?? e.fromStatus) : null,
        toStatusLabel: e.toStatus ? (BHYT_STATUS_LABELS[e.toStatus as BhytStatus] ?? e.toStatus) : null,
      })),
      availableActions: actions,
      canAssign: hasPerm(user, 'bhyt.assign') || hasPerm(user, 'bhyt.manage'),
    };
  }

  /** Danh sách nhân viên để gán (SearchSelect phía client lọc không dấu). */
  async assignees(user: AccessContext) {
    if (!hasPerm(user, 'bhyt.assign') && !hasPerm(user, 'bhyt.manage')) {
      throw new ForbiddenException('Cần quyền gán ca BHYT');
    }
    const rows = await this.db.db
      .select({
        id: users.id,
        fullName: users.fullName,
        username: users.username,
        title: users.title,
        departmentName: departments.name,
      })
      .from(users)
      .leftJoin(departments, eq(departments.id, users.departmentId))
      .where(and(eq(users.active, true), isNull(users.deletedAt)))
      .orderBy(asc(users.fullName))
      .limit(1000);
    const doctorIds = new Set(
      (
        await this.db.db
          .select({ userId: userRoles.userId })
          .from(userRoles)
          .innerJoin(roles, eq(roles.id, userRoles.roleId))
          .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
          .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
          .where(eq(permissions.code, 'bhyt.doctor'))
      ).map((r) => r.userId),
    );
    return rows
      .map((r) => ({ ...r, isDoctor: doctorIds.has(r.id) }))
      .sort((a, b) => Number(b.isDoctor) - Number(a.isDoctor) || a.fullName.localeCompare(b.fullName, 'vi'));
  }

  async assignCase(user: AccessContext, id: number, dto: any) {
    if (!hasPerm(user, 'bhyt.assign') && !hasPerm(user, 'bhyt.manage')) {
      throw new ForbiddenException('Cần quyền gán ca BHYT (bhyt.assign)');
    }
    const row = await this.loadCase(user, id);
    const assigneeId = dto?.assigneeId ? Number(dto.assigneeId) : null;
    let assigneeName = '';
    if (assigneeId) {
      const [u] = await this.db.db
        .select({ id: users.id, fullName: users.fullName, active: users.active })
        .from(users)
        .where(eq(users.id, assigneeId))
        .limit(1);
      if (!u || !u.active) throw new BadRequestException('Nhân viên được gán không tồn tại hoặc đã ngừng dùng');
      assigneeName = u.fullName;
    }
    const now = new Date();
    await this.db.db.transaction(async (tx) => {
      await tx
        .update(bhytCases)
        .set({ assigneeId, assignedAt: assigneeId ? now : null, assignedBy: user.id, updatedAt: now })
        .where(eq(bhytCases.id, id));
      await tx.insert(bhytCaseEvents).values({
        caseId: id,
        eventType: assigneeId ? 'ASSIGN' : 'UNASSIGN',
        fromStatus: row.status,
        toStatus: row.status,
        assigneeId,
        actorId: user.id,
        actorName: user.fullName,
        note: String(dto?.note ?? '').trim() || (assigneeId ? `Gán cho ${assigneeName}` : 'Bỏ gán nhân viên'),
      });
    });
    if (assigneeId && assigneeId !== user.id) {
      await this.notifyCenter.notify([assigneeId], {
        title: 'Ca BHYT mới được gán cho bạn',
        body: `Mã KCB ${row.maLk}${row.maThuoc ? ` · thuốc ${row.maThuoc}` : ''}${row.maLoi ? ` · mã lỗi ${row.maLoi}` : ''} — ${BHYT_STATUS_LABELS[row.status as BhytStatus] ?? row.status}`,
        level: 'INFO',
        link: `/bhyt?case=${id}`,
        module: 'BHYT',
        entityId: String(id),
      });
    }
    return this.caseDetail(user, id);
  }

  /** Người dùng có quyền bhyt.manage (để thông báo khi bác sĩ sửa hoàn tất). */
  private async manageUserIds(excludeId: number): Promise<number[]> {
    const rows = await this.db.db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(and(eq(permissions.code, 'bhyt.manage'), eq(users.active, true)));
    return [...new Set(rows.map((r) => r.userId))].filter((id) => id !== excludeId);
  }

  async transition(user: AccessContext, id: number, dto: any) {
    const action = String(dto?.action ?? '') as BhytAction;
    if (!['confirm-error', 'fix-done', 'reconcile', 'revert'].includes(action)) {
      throw new BadRequestException('Hành động không hợp lệ');
    }
    const row = await this.loadCase(user, id);
    const target = transitionTarget(row.status, action);
    if (!target) {
      throw new ConflictException(
        `Không thể "${ACTION_LABELS[action]}" khi ca đang ở trạng thái "${BHYT_STATUS_LABELS[row.status as BhytStatus] ?? row.status}"`,
      );
    }
    if (!canDoAction(user, action, row)) {
      throw new ForbiddenException(
        action === 'revert'
          ? 'Chỉ quyền BHYT quản trị mới hoàn lùi được'
          : action === 'reconcile'
            ? 'Cần quyền đối chiếu BHYT (bhyt.reconcile)'
            : 'Chỉ bác sĩ được gán ca hoặc quyền BHYT quản trị mới thao tác bước này',
      );
    }
    const now = new Date();
    const patch: Partial<CaseRow> = { status: target, updatedAt: now };
    // Dấu thời gian từng bước: tiến thì ghi, hoàn lùi thì xoá dấu của bước vừa lùi.
    if (action === 'confirm-error') { patch.confirmedErrorAt = now; patch.confirmedErrorBy = user.id; }
    if (action === 'fix-done') { patch.fixedAt = now; patch.fixedBy = user.id; }
    if (action === 'reconcile') { patch.reconciledAt = now; patch.reconciledBy = user.id; }
    if (action === 'revert') {
      if (row.status === 'DA_XAC_NHAN_LOI') { patch.confirmedErrorAt = null; patch.confirmedErrorBy = null; }
      if (row.status === 'CHO_DOI_CHIEU') { patch.fixedAt = null; patch.fixedBy = null; }
      if (row.status === 'DA_KET_THUC') { patch.reconciledAt = null; patch.reconciledBy = null; }
    }
    const note = String(dto?.note ?? '').trim();
    await this.db.db.transaction(async (tx) => {
      await tx.update(bhytCases).set(patch).where(eq(bhytCases.id, id));
      await tx.insert(bhytCaseEvents).values({
        caseId: id,
        eventType: action === 'revert' ? 'REVERT' : 'STATUS',
        fromStatus: row.status,
        toStatus: target,
        assigneeId: row.assigneeId,
        actorId: user.id,
        actorName: user.fullName,
        note: note || ACTION_LABELS[action],
      });
    });
    if (action === 'fix-done') {
      const recipients = await this.manageUserIds(user.id);
      await this.notifyCenter.notify(recipients, {
        title: 'Ca BHYT đã sửa hoàn tất — chờ đối chiếu',
        body: `Mã KCB ${row.maLk}${row.maThuoc ? ` · thuốc ${row.maThuoc}` : ''} do ${user.fullName} sửa hoàn tất`,
        level: 'SUCCESS',
        link: `/bhyt?case=${id}`,
        module: 'BHYT',
        entityId: String(id),
      });
    }
    if (action === 'revert' && row.assigneeId && row.assigneeId !== user.id) {
      await this.notifyCenter.notify([row.assigneeId], {
        title: 'Ca BHYT được hoàn lùi',
        body: `Mã KCB ${row.maLk} lùi về "${BHYT_STATUS_LABELS[target]}" bởi ${user.fullName}`,
        level: 'WARNING',
        link: `/bhyt?case=${id}`,
        module: 'BHYT',
        entityId: String(id),
      });
    }
    return this.caseDetail(user, id);
  }

  async updateNote(user: AccessContext, id: number, dto: any) {
    const row = await this.loadCase(user, id);
    if (!hasPerm(user, 'bhyt.manage') && row.assigneeId !== user.id) {
      throw new ForbiddenException('Chỉ người được gán ca hoặc quyền BHYT quản trị mới ghi chú');
    }
    const note = String(dto?.note ?? '').trim();
    await this.db.db.transaction(async (tx) => {
      await tx.update(bhytCases).set({ note, updatedAt: new Date() }).where(eq(bhytCases.id, id));
      await tx.insert(bhytCaseEvents).values({
        caseId: id,
        eventType: 'NOTE',
        fromStatus: row.status,
        toStatus: row.status,
        assigneeId: row.assigneeId,
        actorId: user.id,
        actorName: user.fullName,
        note: note || '(xoá ghi chú)',
      });
    });
    return this.caseDetail(user, id);
  }
}
