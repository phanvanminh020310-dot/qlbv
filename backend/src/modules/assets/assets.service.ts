/**
 * Hồ sơ tài sản: danh sách (lọc sâu theo cây loại/vị trí, khoa, trạng thái, hạn kiểm định…),
 * chi tiết + dòng thời gian, thêm/sửa/xoá, thêm hàng loạt, tra cứu mã vạch, tổng quan.
 *
 * Phạm vi dữ liệu: người có `asset.view-all` (hoặc SUPER_ADMIN) xem toàn viện;
 * còn lại chỉ thấy tài sản thuộc các khoa trong phạm vi của mình (departmentIds) hoặc mình đang giữ.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { scopedDepartmentIds, type AccessContext } from '../../common/types/access-context';
import { buildPage } from '../../common/dto/query.dto';
import {
  assertFilterColumn,
  columnFilterCondition,
  distinctFilterValues,
  prepareFilterValuesListQuery,
  type FilterValuesQuery,
} from '../../common/excel-column-filter';
import { DbService, type Executor, type Tx } from '../../db/db.service';
import { RealtimeService } from '../realtime/realtime.service';
import {
  assetBookMembers,
  assetBooks,
  assetCategories,
  assetModels,
  assetRegisterRows,
  assetPurchaseOrderInspections,
  assetDepreciationLines,
  assetInventories,
  assetInventoryItems,
  assetDepreciationRuns,
  assetEvents,
  assetFundingSources,
  assetLocations,
  assets,
  assetSuppliers,
  assetTransactionItems,
  assetTransactions,
  departments,
  users,
  type InventoryScope,
} from '../../db/schema';
import { normalizeVN } from '../hsba/hsba.service';
import { AssetAuditService, assertRowVersion } from './asset-audit.service';
import { ACTIVE_STATUSES, ASSET_CONDITION, ASSET_GROUP, ASSET_KIND, ASSET_STATUS, TX_TYPES } from './asset-constants';
import { bookValueOf, METHOD_LABEL, projectSchedule } from './depreciation';
import { AssetBooksService } from './asset-books.service';

export type AssetRow = typeof assets.$inferSelect;

/* ------------------------------------------------------------------ Trường nhập */
type F = 'text' | 'int' | 'intOrNull' | 'money' | 'rate' | 'date' | 'bool' | 'tags' | 'json' | 'grade';
/** Trường sửa tự do trên hồ sơ */
const EDITABLE: Record<string, F> = {
  name: 'text', barcode: 'text', categoryId: 'intOrNull', kind: 'text', model: 'text', serialNumber: 'text',
  manufacturerId: 'intOrNull', supplierId: 'intOrNull', countryOfOrigin: 'text', yearOfManufacture: 'intOrNull',
  specifications: 'text', unit: 'text', fundingSourceId: 'intOrNull', fundingBreakdown: 'json',
  acquisitionDate: 'date', invoiceNo: 'text', contractNo: 'text', warrantyUntil: 'date',
  depreciationMethod: 'text', usefulLifeMonths: 'int', annualRate: 'rate', depreciationStartDate: 'date',
  residualValue: 'money', condition: 'text', parentId: 'intOrNull', riskClass: 'text', registrationNo: 'text',
  requiresCalibration: 'bool', calibrationIntervalMonths: 'int', lastCalibrationDate: 'date', nextCalibrationDate: 'date',
  maintenanceIntervalMonths: 'int', lastMaintenanceDate: 'date', nextMaintenanceDate: 'date',
  attributes: 'json', tags: 'tags', imageUrl: 'text', note: 'text',
  hostname: 'text', acquisitionMethod: 'text', managingAgency: 'text', qualityGrade: 'grade', modelId: 'intOrNull',
};
/** Trường chỉ sửa trực tiếp khi tài sản CHƯA phát sinh nghiệp vụ (nhập số dư ban đầu); sau đó phải qua chứng từ */
const CONTROLLED: Record<string, F> = {
  code: 'text', status: 'text', quantity: 'int', originalCost: 'money', openingAccumulated: 'money', openingDate: 'date',
  inUseDate: 'date', departmentId: 'intOrNull', locationId: 'intOrNull', custodianId: 'intOrNull', custodianName: 'text',
  bookId: 'intOrNull',
};
const LABEL: Record<string, string> = {
  code: 'Mã', name: 'Tên', status: 'Trạng thái', originalCost: 'Nguyên giá', departmentId: 'Khoa/phòng', locationId: 'Vị trí',
  custodianName: 'Người giữ', condition: 'Tình trạng', serialNumber: 'Số serial', model: 'Model', categoryId: 'Loại',
  usefulLifeMonths: 'Thời gian sử dụng (tháng)', annualRate: 'Tỉ lệ hao mòn', depreciationMethod: 'Phương pháp',
  openingAccumulated: 'Hao mòn luỹ kế đầu kỳ', nextCalibrationDate: 'Hạn kiểm định', nextMaintenanceDate: 'Hạn bảo dưỡng',
  warrantyUntil: 'Bảo hành đến', quantity: 'Số lượng', inUseDate: 'Ngày đưa vào sử dụng',
  bookId: 'Sổ quản lý', hostname: 'Tên máy BV', acquisitionMethod: 'Nguồn cấp', managingAgency: 'Cơ quan quản lý',
  qualityGrade: 'Phân cấp chất lượng', modelId: 'Mẫu máy', attributes: 'Thông tin theo sổ',
};

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const todayISO = () => {
  const d = new Date(Date.now() + 7 * 3600_000); // giờ Việt Nam
  return d.toISOString().slice(0, 10);
};
export function addMonthsISO(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

function cleanValue(type: F, v: unknown, key: string): unknown {
  switch (type) {
    case 'text':
      return String(v ?? '').trim();
    case 'int':
      return Math.max(0, Math.trunc(Number(v) || 0));
    case 'intOrNull':
      return v === null || v === '' || v === undefined || !(Number(v) > 0) ? null : Math.trunc(Number(v));
    case 'money': {
      const n = Number(String(v ?? 0).replace(/[^\d.-]/g, ''));
      if (!Number.isFinite(n) || n < 0) throw new BadRequestException(`${LABEL[key] ?? key}: số tiền không hợp lệ`);
      return Math.round(n * 100) / 100;
    }
    case 'rate': {
      const n = Number(v) || 0;
      if (n < 0 || n > 100) throw new BadRequestException('Tỉ lệ hao mòn phải từ 0 đến 100%/năm');
      return n;
    }
    case 'date': {
      const s = String(v ?? '').trim();
      if (!s) return null;
      if (!isDate(s)) throw new BadRequestException(`${LABEL[key] ?? key}: ngày không hợp lệ (${s})`);
      return s;
    }
    case 'bool':
      return v === true || v === 'true' || v === 1 || v === '1';
    case 'tags':
      return (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
    case 'json':
      return v && typeof v === 'object' ? v : type === 'json' && Array.isArray(v) ? v : {};
    case 'grade': {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 5) throw new BadRequestException('Phân cấp chất lượng phải là 1–5');
      return n;
    }
  }
}

export interface AssetListQuery {
  q?: string;
  page?: number;
  pageSize?: number;
  all?: boolean;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  status?: string; // có thể nhiều, cách nhau dấu phẩy; 'ACTIVE' = đang theo dõi
  categoryId?: number;
  locationId?: number;
  departmentId?: number;
  fundingSourceId?: number;
  supplierId?: number;
  group?: string;
  kind?: string;
  condition?: string;
  custodianId?: number;
  due?: 'calibration' | 'maintenance' | 'warranty' | 'overdue';
  dueDays?: number;
  costMin?: number;
  costMax?: number;
  acquiredFrom?: string;
  acquiredTo?: string;
  ids?: string;
  includeDeleted?: boolean;
  /** Sổ quản lý */
  bookId?: number;
  modelId?: number;
  qualityGrade?: number;
  /** Lọc theo từng cột kiểu Excel: JSON {key:{op,value,values,min,max}} — chỉ key trong danh sách trắng. */
  colFilters?: string;
}

@Injectable()
export class AssetsService implements OnModuleInit {
  private readonly logger = new Logger(AssetsService.name);
  /** Nhật ký kiểm toán tài sản (chỉ-ghi-thêm, chặn sửa ở tầng CSDL) */
  readonly audit: AssetAuditService;

  constructor(
    private readonly db: DbService,
    private readonly realtime: RealtimeService,
    readonly books: AssetBooksService = new AssetBooksService(db),
    audit?: AssetAuditService,
  ) {
    this.audit = audit ?? new AssetAuditService(db);
  }

  /** Tạo lại chuỗi tìm kiếm cho hồ sơ vừa được migration chuẩn hoá (search_text rỗng) */
  async onModuleInit() {
    await this.reindexSearch().catch((e) => this.logger.warn(`Không tạo lại được chuỗi tìm kiếm tài sản: ${(e as Error).message}`));
  }

  async reindexSearch(limit = 20_000) {
    const rows = await this.db.db.select().from(assets).where(sql`${assets.searchText} = ''`).limit(limit);
    for (const r of rows) await this.db.db.update(assets).set({ searchText: this.buildSearch(r) }).where(eq(assets.id, r.id));
    return rows.length;
  }

  /** GĐ3: realtime — dữ liệu tài sản vừa thay đổi, các màn hình tự tải lại */
  pingChanged(type: string, data: Record<string, unknown> = {}) {
    this.realtime.publish({ topic: 'asset', type, permission: 'asset.view', data });
  }

  /* ------------------------------------------------------------ Phạm vi */
  canSeeAll(user: AccessContext) {
    return user.isSuperAdmin || user.permissions.includes('asset.view-all');
  }

  scopeDeptIds(user: AccessContext): number[] {
    // Phạm vi hiệu lực trung tâm: ngoại lệ thu hẹp không bị khoa chính mở lại.
    return scopedDepartmentIds(user);
  }

  scopeCondition(user: AccessContext): SQL | undefined {
    if (this.canSeeAll(user)) return undefined;
    const ids = this.scopeDeptIds(user);
    // Thành viên của sổ (quản lý / duyệt / xem) thấy toàn bộ tài sản của sổ đó
    const member = sql`${assets.bookId} in (select ${assetBookMembers.bookId} from ${assetBookMembers} where ${assetBookMembers.userId} = ${user.id})`;
    return (ids.length ? or(inArray(assets.departmentId, ids), eq(assets.custodianId, user.id), member) : or(eq(assets.custodianId, user.id), member)) as SQL;
  }

  /** Như assertInScope nhưng cho phép cả thành viên của sổ */
  async ensureInScope(user: AccessContext, a: Pick<AssetRow, 'departmentId' | 'custodianId' | 'code' | 'bookId'>, executor: Executor = this.db.db) {
    try {
      this.assertInScope(user, a);
    } catch (e) {
      if (a.bookId) {
        const [m] = await executor.select({ id: assetBookMembers.id }).from(assetBookMembers).where(and(eq(assetBookMembers.bookId, a.bookId), eq(assetBookMembers.userId, user.id))).limit(1);
        if (m) return;
      }
      throw e;
    }
  }

  assertInScope(user: AccessContext, a: Pick<AssetRow, 'departmentId' | 'custodianId' | 'code'>) {
    if (this.canSeeAll(user)) return;
    if (a.custodianId === user.id) return;
    if (a.departmentId && this.scopeDeptIds(user).includes(a.departmentId)) return;
    throw new ForbiddenException(`Tài sản ${a.code} không thuộc phạm vi khoa/phòng của bạn`);
  }

  /* ------------------------------------------------------------ Biểu thức dùng chung */
  readonly bookValueExpr = sql<number>`greatest(0, ${assets.originalCost} - ${assets.accumulatedDepreciation})::float8`;

  private selection() {
    const mf = alias(assetSuppliers, 'mf');
    return {
      mf,
      fields: {
        id: assets.id,
        code: assets.code,
        barcode: assets.barcode,
        name: assets.name,
        bookId: assets.bookId,
        bookCode: assetBooks.code,
        bookName: assetBooks.shortName,
        hostname: assets.hostname,
        acquisitionMethod: assets.acquisitionMethod,
        managingAgency: assets.managingAgency,
        qualityGrade: assets.qualityGrade,
        modelId: assets.modelId,
        modelCode: assetModels.code,
        attributes: assets.attributes,
        kind: assets.kind,
        model: assets.model,
        serialNumber: assets.serialNumber,
        unit: assets.unit,
        quantity: assets.quantity,
        status: assets.status,
        condition: assets.condition,
        categoryId: assets.categoryId,
        categoryName: assetCategories.name,
        categoryCode: assetCategories.code,
        group: assetCategories.group,
        departmentId: assets.departmentId,
        departmentName: departments.name,
        locationId: assets.locationId,
        locationName: assetLocations.name,
        custodianId: assets.custodianId,
        custodianName: assets.custodianName,
        supplierId: assets.supplierId,
        supplierName: assetSuppliers.name,
        manufacturerId: assets.manufacturerId,
        manufacturerName: mf.name,
        countryOfOrigin: assets.countryOfOrigin,
        yearOfManufacture: assets.yearOfManufacture,
        fundingSourceId: assets.fundingSourceId,
        fundingSourceName: assetFundingSources.name,
        originalCost: assets.originalCost,
        accumulatedDepreciation: assets.accumulatedDepreciation,
        bookValue: this.bookValueExpr,
        depreciationMethod: assets.depreciationMethod,
        usefulLifeMonths: assets.usefulLifeMonths,
        annualRate: assets.annualRate,
        acquisitionDate: assets.acquisitionDate,
        inUseDate: assets.inUseDate,
        warrantyUntil: assets.warrantyUntil,
        requiresCalibration: assets.requiresCalibration,
        nextCalibrationDate: assets.nextCalibrationDate,
        nextMaintenanceDate: assets.nextMaintenanceDate,
        lastDepreciationPeriod: assets.lastDepreciationPeriod,
        riskClass: assets.riskClass,
        specifications: assets.specifications,
        invoiceNo: assets.invoiceNo,
        contractNo: assets.contractNo,
        registrationNo: assets.registrationNo,
        depreciationStartDate: assets.depreciationStartDate,
        residualValue: assets.residualValue,
        openingAccumulated: assets.openingAccumulated,
        openingDate: assets.openingDate,
        calibrationIntervalMonths: assets.calibrationIntervalMonths,
        lastCalibrationDate: assets.lastCalibrationDate,
        maintenanceIntervalMonths: assets.maintenanceIntervalMonths,
        lastMaintenanceDate: assets.lastMaintenanceDate,
        legalEntityId: assets.legalEntityId,
        siteId: assets.siteId,
        costCenterId: assets.costCenterId,
        currency: assets.currency,
        warehouseId: assets.warehouseId,
        warehouseBinId: assets.warehouseBinId,
        imageUrl: assets.imageUrl,
        note: assets.note,
        categoryGroup: assetCategories.group,
        categoryKind: assetCategories.kind,
        locationCode: assetLocations.code,
        departmentCode: departments.code,
        fundingSourceCode: assetFundingSources.code,
        bookFullName: assetBooks.name,
        tags: assets.tags,
        parentId: assets.parentId,
        lastInventoryAt: assets.lastInventoryAt,
        createdAt: assets.createdAt,
        updatedAt: assets.updatedAt,
        deletedAt: assets.deletedAt,
      },
    };
  }

  private joined(executor: Executor = this.db.db) {
    const { mf, fields } = this.selection();
    return executor
      .select(fields)
      .from(assets)
      .leftJoin(assetCategories, eq(assetCategories.id, assets.categoryId))
      .leftJoin(departments, eq(departments.id, assets.departmentId))
      .leftJoin(assetLocations, eq(assetLocations.id, assets.locationId))
      .leftJoin(assetSuppliers, eq(assetSuppliers.id, assets.supplierId))
      .leftJoin(mf, eq(mf.id, assets.manufacturerId))
      .leftJoin(assetFundingSources, eq(assetFundingSources.id, assets.fundingSourceId))
      .leftJoin(assetBooks, eq(assetBooks.id, assets.bookId))
      .leftJoin(assetModels, eq(assetModels.id, assets.modelId));
  }

  /**
   * Điều kiện tìm kiếm theo từ khoá.
   *
   * ĐO THẬT trên 200.000 tài sản:
   *   • LIKE '%hieu lenovo doi 2020%'  → 57 ms (quét toàn bảng)
   *   • toàn văn tsvector (0053)       → 0,4 ms  (nhanh hơn ~140 lần)
   *
   * Cách làm: dùng `search_tsv` (cột sinh sẵn của PostgreSQL) với `plainto_tsquery`.
   * `websearch_to_tsquery` không dùng vì từ khoá người dùng gõ có thể chứa ký tự đặc biệt.
   *
   * VẪN GIỮ đường dự phòng LIKE cho hai trường hợp:
   *   1. CSDL chưa chạy migration 0053 (cột search_tsv chưa có) — hệ thống vẫn chạy, chỉ chậm hơn.
   *   2. Từ khoá quá ngắn (1–2 ký tự) — tsquery không hữu ích, LIKE chính xác hơn với người dùng
   *      đang gõ dở mã tài sản.
   * Ngoài ra vẫn tìm thêm trên mã/barcode/serial/hostname bằng ILIKE vì người dùng hay dán
   * nguyên số sê-ri (có cả dấu gạch, khoảng trắng) mà toàn văn có thể tách khác.
   */
  keywordCondition(kw: string): SQL {
    const like = `%${kw}%`;
    const tail = or(
      ilike(assets.code, like),
      ilike(assets.barcode, like),
      ilike(assets.serialNumber, like),
      ilike(assets.hostname, like),
    ) as SQL;

    // Cột sinh sẵn chỉ có sau migration 0053 → chỉ dùng khi CSDL đã nâng cấp.
    if (this.hasSearchTsv) {
      const tokens = normalizeVN(kw).split(/\s+/).filter(Boolean);
      if (tokens.length) {
        // plainto_tsquery nối các từ bằng AND — đúng ý người dùng ("dell 2020" = có cả dell và 2020)
        const fts = sql`${assets.searchText} is not null and to_tsvector('simple', ${assets.searchText}) @@ plainto_tsquery('simple', ${tokens.join(' ')})`;
        return or(fts, tail) as SQL;
      }
    }
    const loose = `%${normalizeVN(kw)}%`;
    return or(sql`${assets.searchText} like ${loose}`, tail) as SQL;
  }

  /**
   * CSDL đã có cột `search_tsv` (migration 0053) chưa?
   * Phát hiện một lần rồi ghi nhớ — tránh phải kiểm tra lại mỗi lần tìm kiếm.
   * `null` = chưa kiểm tra.
   */
  private hasSearchTsv: boolean | null = null;

  /** Gọi khi khởi động: xác định CSDL đã nâng cấp chưa. Không chặn khởi động nếu lỗi. */
  async detectSearchCapabilities(): Promise<void> {
    try {
      const r = await this.db.db.execute<{ exists: boolean }>(sql`
        select exists (
          select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'assets' and column_name = 'search_tsv'
        ) as exists`);
      this.hasSearchTsv = Boolean(r.rows[0]?.exists);
    } catch {
      this.hasSearchTsv = false;
    }
  }

  /** Điều kiện lọc (dùng chung cho danh sách, xuất Excel, in tem, thống kê) */
  buildWhere(query: AssetListQuery, user: AccessContext): SQL[] {
    const w: SQL[] = [];
    if (!query.includeDeleted) w.push(isNull(assets.deletedAt));
    const scope = this.scopeCondition(user);
    if (scope) w.push(scope);
    const kw = query.q?.trim();
    if (kw) w.push(this.keywordCondition(kw));
    if (query.ids) {
      const ids = String(query.ids).split(',').map(Number).filter((n) => n > 0);
      if (ids.length) w.push(inArray(assets.id, ids));
    }
    if (query.status) {
      const list = String(query.status).split(',').flatMap((s) => (s === 'ACTIVE' ? ACTIVE_STATUSES : [s])).filter(Boolean);
      if (list.length) w.push(inArray(assets.status, list as never[]));
    }
    if (query.categoryId) {
      w.push(sql`${assets.categoryId} in (select id from ${assetCategories} where path like (select path from ${assetCategories} where id = ${Number(query.categoryId)}) || '%')`);
    }
    if (query.locationId) {
      w.push(sql`${assets.locationId} in (select id from ${assetLocations} where path like (select path from ${assetLocations} where id = ${Number(query.locationId)}) || '%')`);
    }
    if (query.departmentId) w.push(Number(query.departmentId) === -1 ? isNull(assets.departmentId) : eq(assets.departmentId, Number(query.departmentId)));
    if (query.fundingSourceId) w.push(eq(assets.fundingSourceId, Number(query.fundingSourceId)));
    if (query.bookId) w.push(eq(assets.bookId, Number(query.bookId)));
    if (query.modelId) w.push(eq(assets.modelId, Number(query.modelId)));
    if (query.qualityGrade) w.push(eq(assets.qualityGrade, Number(query.qualityGrade)));
    if (query.supplierId) w.push(or(eq(assets.supplierId, Number(query.supplierId)), eq(assets.manufacturerId, Number(query.supplierId))) as SQL);
    if (query.custodianId) w.push(eq(assets.custodianId, Number(query.custodianId)));
    if (query.group) w.push(sql`${assets.categoryId} in (select id from ${assetCategories} where group_code = ${query.group})`);
    if (query.kind) w.push(eq(assets.kind, query.kind));
    if (query.condition) w.push(eq(assets.condition, query.condition));
    if (query.costMin !== undefined && String(query.costMin) !== '') w.push(gte(assets.originalCost, Number(query.costMin)));
    if (query.costMax !== undefined && String(query.costMax) !== '') w.push(lte(assets.originalCost, Number(query.costMax)));
    if (query.acquiredFrom && isDate(query.acquiredFrom)) w.push(gte(assets.acquisitionDate, query.acquiredFrom));
    if (query.acquiredTo && isDate(query.acquiredTo)) w.push(lte(assets.acquisitionDate, query.acquiredTo));
    w.push(...this.columnFilterConditions(query.colFilters));
    if (query.due) {
      const today = todayISO();
      const until = addMonthsISO(today, 0);
      const days = Math.max(0, Number(query.dueDays ?? 30));
      const end = sql`(${until}::date + ${days}::int)`;
      w.push(inArray(assets.status, ACTIVE_STATUSES as never[]));
      if (query.due === 'calibration') w.push(sql`${assets.nextCalibrationDate} is not null and ${assets.nextCalibrationDate} <= ${end}`);
      if (query.due === 'maintenance') w.push(sql`${assets.nextMaintenanceDate} is not null and ${assets.nextMaintenanceDate} <= ${end}`);
      if (query.due === 'warranty') w.push(sql`${assets.warrantyUntil} is not null and ${assets.warrantyUntil} between ${today}::date and ${end}`);
      if (query.due === 'overdue') {
        w.push(sql`(${assets.nextCalibrationDate} < ${today}::date or ${assets.nextMaintenanceDate} < ${today}::date)`);
      }
    }
    return w;
  }


  /** Danh sách trắng cột lọc Excel của tài sản (dùng chung list + filter-values; thêm cột động attr:<key>). */
  private columnExprs(): Record<string, unknown> {
    return {
      code: assets.code, barcode: assets.barcode, name: assets.name, specifications: assets.specifications,
      hostname: assets.hostname, model: assets.model, serialNumber: assets.serialNumber, unit: assets.unit,
      quantity: assets.quantity, kind: assets.kind, status: assets.status, condition: assets.condition,
      qualityGrade: assets.qualityGrade, acquisitionMethod: assets.acquisitionMethod, managingAgency: assets.managingAgency,
      custodianName: assets.custodianName, countryOfOrigin: assets.countryOfOrigin, yearOfManufacture: assets.yearOfManufacture,
      originalCost: assets.originalCost, accumulatedDepreciation: assets.accumulatedDepreciation,
      bookValue: this.bookValueExpr,
      wear: sql`case when ${assets.originalCost} > 0 then ${assets.accumulatedDepreciation} * 100 / ${assets.originalCost} else 0 end`,
      acquisitionDate: assets.acquisitionDate, inUseDate: assets.inUseDate, warrantyUntil: assets.warrantyUntil,
      depreciationMethod: assets.depreciationMethod, usefulLifeMonths: assets.usefulLifeMonths, annualRate: assets.annualRate,
      depreciationStartDate: assets.depreciationStartDate, residualValue: assets.residualValue,
      openingAccumulated: assets.openingAccumulated, openingDate: assets.openingDate,
      lastDepreciationPeriod: assets.lastDepreciationPeriod, riskClass: assets.riskClass, registrationNo: assets.registrationNo,
      invoiceNo: assets.invoiceNo, contractNo: assets.contractNo, requiresCalibration: assets.requiresCalibration,
      calibrationIntervalMonths: assets.calibrationIntervalMonths, lastCalibrationDate: assets.lastCalibrationDate,
      nextCalibrationDate: assets.nextCalibrationDate, maintenanceIntervalMonths: assets.maintenanceIntervalMonths,
      lastMaintenanceDate: assets.lastMaintenanceDate, nextMaintenanceDate: assets.nextMaintenanceDate,
      currency: assets.currency, note: assets.note, imageUrl: assets.imageUrl,
      legalEntityId: assets.legalEntityId, siteId: assets.siteId, costCenterId: assets.costCenterId,
      warehouseId: assets.warehouseId, warehouseBinId: assets.warehouseBinId, parentId: assets.parentId,
      lastInventoryAt: assets.lastInventoryAt, createdAt: assets.createdAt, updatedAt: assets.updatedAt,
      tags: sql`array_to_string(${assets.tags}, ', ')`,
      // Cột tên từ bảng nối: truy vấn con để distinct chỉ cần bảng gốc assets.
      bookName: sql`(select short_name from asset_books b2 where b2.id = ${assets.bookId})`,
      categoryName: sql`(select name from asset_categories c2 where c2.id = ${assets.categoryId})`,
      categoryCode: sql`(select code from asset_categories c2 where c2.id = ${assets.categoryId})`,
      group: sql`(select group_code from asset_categories c2 where c2.id = ${assets.categoryId})`,
      departmentName: sql`(select name from departments d2 where d2.id = ${assets.departmentId})`,
      locationName: sql`(select name from asset_locations l2 where l2.id = ${assets.locationId})`,
      fundingSourceName: sql`(select name from asset_funding_sources f2 where f2.id = ${assets.fundingSourceId})`,
      supplierName: sql`(select name from asset_suppliers s2 where s2.id = ${assets.supplierId})`,
      manufacturerName: sql`(select name from asset_suppliers s2 where s2.id = ${assets.manufacturerId})`,
      modelCode: sql`(select code from asset_models m2 where m2.id = ${assets.modelId})`,
    };
  }

  /** Biểu thức của một cột lọc (gồm cột động attr:<key> theo sổ); cột lạ -> 400. */
  private columnExpr(column: string): unknown {
    if (column.startsWith('attr:')) {
      const attrKey = column.slice(5);
      if (/^[A-Za-z0-9_.-]{1,80}$/.test(attrKey)) {
        return sql`coalesce(${assets.attributes} ->> ${attrKey}, '')`;
      }
    }
    return assertFilterColumn(column, this.columnExprs());
  }

  /** Giá trị phân biệt cho popup lọc cột tài sản (scope sổ/khoa như danh sách). */
  async filterValues(query: FilterValuesQuery, user: AccessContext) {
    const { column, valueQ, offset, limit, listQuery } = prepareFilterValuesListQuery(query, {
      status: ['status'], kind: ['kind'], condition: ['condition'], qualityGrade: ['qualityGrade'],
      departmentName: ['departmentId'], categoryName: ['categoryId'], categoryCode: ['categoryId'],
      group: ['categoryId', 'group'], locationName: ['locationId'],
      fundingSourceName: ['fundingSourceId'], custodianName: ['custodianId'], modelCode: ['modelId'],
      supplierName: ['supplierId'], manufacturerName: ['supplierId'],
      originalCost: ['costMin', 'costMax'], acquisitionDate: ['acquiredFrom', 'acquiredTo'],
    });
    const expr = this.columnExpr(column);
    const labels = column === 'status'
      ? Object.fromEntries(Object.entries(ASSET_STATUS).map(([k, v]) => [k, v.label]))
      : column === 'condition' ? ASSET_CONDITION
      : column === 'kind' ? ASSET_KIND
      : column === 'group' ? ASSET_GROUP
      : column === 'depreciationMethod' ? METHOD_LABEL
      : column === 'requiresCalibration' ? { true: 'Có', false: 'Không' }
      : undefined;
    // bookId giữ nguyên: sổ đang xem là ngữ cảnh, không phải lựa chọn lọc của cột bookName.
    const where = this.buildWhere({ ...listQuery, includeDeleted: false } as AssetListQuery, user);
    return distinctFilterValues(this.db.db, assets, expr, where, { valueQ, offset, limit, labels });
  }

  /** Lọc theo cột kiểu Excel (máy chủ): contains / in / range / empty / notEmpty, key danh sách trắng. */
  columnFilterConditions(raw?: string): SQL[] {
    if (!raw) return [];
    let parsed: Record<string, { op?: string; value?: unknown; values?: unknown[]; min?: unknown; max?: unknown }>;
    try { parsed = JSON.parse(raw); } catch { return []; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const text = (expr: unknown) => sql`coalesce((${expr})::text,'')`;
    const exprs = this.columnExprs();
    // Cột tên từ bảng nối: lọc qua truy vấn con để tổng hợp (aggregate) vẫn chạy.
    const joinedText: Record<string, [string, string, unknown]> = {
      bookName: ['asset_books', 'short_name', assets.bookId],
      categoryName: ['asset_categories', 'name', assets.categoryId],
      categoryCode: ['asset_categories', 'code', assets.categoryId],
      group: ['asset_categories', 'group_code', assets.categoryId],
      departmentName: ['departments', 'name', assets.departmentId],
      locationName: ['asset_locations', 'name', assets.locationId],
      fundingSourceName: ['asset_funding_sources', 'name', assets.fundingSourceId],
      supplierName: ['asset_suppliers', 'name', assets.supplierId],
      manufacturerName: ['asset_suppliers', 'name', assets.manufacturerId],
      modelCode: ['asset_models', 'code', assets.modelId],
    };
    const out: SQL[] = [];
    for (const [key, f] of Object.entries(parsed).slice(0, 40)) {
      if (!f || typeof f !== 'object') continue;
      const op = String(f.op ?? 'contains');
      if (key.startsWith('attr:')) {
        const attrKey = key.slice(5);
        if (!/^[A-Za-z0-9_.-]{1,80}$/.test(attrKey)) continue;
        const expr = sql`coalesce(${assets.attributes} ->> ${attrKey}, '')`;
        if (op === 'empty') out.push(sql`${expr} = ''`);
        else if (op === 'notEmpty') out.push(sql`${expr} <> ''`);
        else if (op === 'in' && Array.isArray(f.values) && f.values.length) out.push(sql`${expr} in (${sql.join(f.values.slice(0, 2000).map((v) => sql`${String(v)}`), sql`, `)})`);
        else if (op === 'range') {
          if (f.min !== undefined && f.min !== '') out.push(sql`nullif(regexp_replace(${expr}, '[^0-9.-]', '', 'g'), '')::numeric >= ${Number(f.min)}`);
          if (f.max !== undefined && f.max !== '') out.push(sql`nullif(regexp_replace(${expr}, '[^0-9.-]', '', 'g'), '')::numeric <= ${Number(f.max)}`);
        } else if (f.value !== undefined && String(f.value) !== '') out.push(sql`${expr} ilike ${`%${String(f.value)}%`}`);
        continue;
      }
      const joined = joinedText[key];
      if (joined) {
        const [table, col, idCol] = joined;
        if (op === 'empty') out.push(sql`${idCol} is null`);
        else if (op === 'notEmpty') out.push(sql`${idCol} is not null`);
        else if (op === 'in' && Array.isArray(f.values) && f.values.length)
          out.push(sql`${idCol} in (select id from ${sql.raw(table)} where ${sql.raw(col)} in (${sql.join(f.values.slice(0, 2000).map((v) => sql`${String(v)}`), sql`, `)}))`);
        else if (f.value !== undefined && String(f.value) !== '')
          out.push(sql`${idCol} in (select id from ${sql.raw(table)} where ${sql.raw(col)} ilike ${`%${String(f.value)}%`})`);
        continue;
      }
      const expr = exprs[key];
      if (!expr) continue;
      const c = columnFilterCondition(expr, f as never);
      if (c) out.push(c);
    }
    return out;
  }

  private orderOf(query: AssetListQuery) {
    const cols: Record<string, unknown> = {
      code: assets.code, name: assets.name, status: assets.status, originalCost: assets.originalCost,
      bookValue: this.bookValueExpr, acquisitionDate: assets.acquisitionDate, departmentName: departments.name,
      categoryName: assetCategories.name, nextCalibrationDate: assets.nextCalibrationDate, hostname: assets.hostname,
      nextMaintenanceDate: assets.nextMaintenanceDate, warrantyUntil: assets.warrantyUntil, createdAt: assets.createdAt,
      updatedAt: assets.updatedAt, specifications: assets.specifications, barcode: assets.barcode,
      hostnameSort: assets.hostname, serialNumber: assets.serialNumber, model: assets.model, unit: assets.unit,
      quantity: assets.quantity, kind: assets.kind, condition: assets.condition, qualityGrade: assets.qualityGrade,
      acquisitionMethod: assets.acquisitionMethod, managingAgency: assets.managingAgency, custodianName: assets.custodianName,
      locationName: assetLocations.name, fundingSourceName: assetFundingSources.name, bookName: assetBooks.shortName,
      supplierName: assetSuppliers.name, manufacturerName: sql`(select name from asset_suppliers mf2 where mf2.id = ${assets.manufacturerId})`,
      countryOfOrigin: assets.countryOfOrigin, yearOfManufacture: assets.yearOfManufacture,
      accumulatedDepreciation: assets.accumulatedDepreciation,
      wear: sql`case when ${assets.originalCost} > 0 then ${assets.accumulatedDepreciation} * 100 / ${assets.originalCost} else 0 end`,
      inUseDate: assets.inUseDate, depreciationMethod: assets.depreciationMethod, usefulLifeMonths: assets.usefulLifeMonths,
      annualRate: assets.annualRate, depreciationStartDate: assets.depreciationStartDate, residualValue: assets.residualValue,
      openingAccumulated: assets.openingAccumulated, openingDate: assets.openingDate, lastDepreciationPeriod: assets.lastDepreciationPeriod,
      riskClass: assets.riskClass, registrationNo: assets.registrationNo, invoiceNo: assets.invoiceNo, contractNo: assets.contractNo,
      requiresCalibration: assets.requiresCalibration, calibrationIntervalMonths: assets.calibrationIntervalMonths,
      lastCalibrationDate: assets.lastCalibrationDate, maintenanceIntervalMonths: assets.maintenanceIntervalMonths,
      lastMaintenanceDate: assets.lastMaintenanceDate, currency: assets.currency, note: assets.note,
      legalEntityId: assets.legalEntityId, siteId: assets.siteId, costCenterId: assets.costCenterId,
      warehouseId: assets.warehouseId, warehouseBinId: assets.warehouseBinId, parentId: assets.parentId,
      lastInventoryAt: assets.lastInventoryAt, modelCode: assetModels.code, categoryCode: assetCategories.code,
      group: assetCategories.group,
    };
    const attrSort = query.sortBy?.startsWith('attr:') && /^[A-Za-z0-9_.-]{1,80}$/.test(query.sortBy.slice(5))
      ? sql`${assets.attributes} ->> ${query.sortBy.slice(5)}` : undefined;
    const col = (attrSort ?? cols[query.sortBy ?? '']) as SQL | undefined;
    if (!col) return [desc(assets.id)];
    return [query.sortDir === 'asc' ? sql`${col} asc nulls last` : sql`${col} desc nulls last`, desc(assets.id)];
  }

  async list(query: AssetListQuery, user: AccessContext) {
    const where = and(...this.buildWhere(query, user));
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = query.all ? 20_000 : Math.min(500, Math.max(1, Number(query.pageSize) || 20));
    const aggregate = this.db.db
      .select({
        total: sql<number>`count(*)::int`,
        cost: sql<number>`coalesce(sum(${assets.originalCost}),0)::float8`,
        accumulated: sql<number>`coalesce(sum(${assets.accumulatedDepreciation}),0)::float8`,
        bookValue: sql<number>`coalesce(sum(greatest(0, ${assets.originalCost} - ${assets.accumulatedDepreciation})),0)::float8`,
      })
      .from(assets)
      .where(where);
    const pageQuery = this.joined()
      .where(where)
      .orderBy(...(this.orderOf(query) as never[]))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [[agg], rows] = await Promise.all([aggregate, pageQuery]);
    return { ...buildPage(rows, agg?.total ?? 0, page, pageSize), summary: agg };
  }

  /** Lấy bản ghi thô + kiểm tra phạm vi */
  async getRaw(id: number, user?: AccessContext, executor: Executor = this.db.db): Promise<AssetRow> {
    const [a] = await executor.select().from(assets).where(and(eq(assets.id, id), isNull(assets.deletedAt)));
    if (!a) throw new NotFoundException('Không tìm thấy tài sản');
    if (user) await this.ensureInScope(user, a, executor);
    return a;
  }

  async detail(id: number, user: AccessContext) {
    const raw = await this.getRaw(id, user);
    const [row] = await this.joined().where(eq(assets.id, id));
    const [register, children, parent, events, txs, lines] = await Promise.all([
      this.db.db.select({ cells: assetRegisterRows.cells }).from(assetRegisterRows).where(eq(assetRegisterRows.assetId, id)),
      this.joined().where(and(eq(assets.parentId, id), isNull(assets.deletedAt))).orderBy(asc(assets.code)),
      raw.parentId ? this.joined().where(eq(assets.id, raw.parentId)).then((r) => r[0] ?? null) : Promise.resolve(null),
      this.db.db.select().from(assetEvents).where(eq(assetEvents.assetId, id)).orderBy(desc(assetEvents.createdAt), desc(assetEvents.id)).limit(300),
      this.db.db
        .select({
          id: assetTransactions.id, code: assetTransactions.code, type: assetTransactions.type, txDate: assetTransactions.txDate,
          status: assetTransactions.status, reason: assetTransactions.reason, amount: assetTransactionItems.amount,
          itemNote: assetTransactionItems.note,
        })
        .from(assetTransactionItems)
        .innerJoin(assetTransactions, eq(assetTransactions.id, assetTransactionItems.transactionId))
        .where(eq(assetTransactionItems.assetId, id))
        .orderBy(desc(assetTransactions.txDate), desc(assetTransactions.id)),
      this.db.db
        .select({
          id: assetDepreciationLines.id, period: assetDepreciationRuns.period, periodType: assetDepreciationRuns.periodType,
          amount: assetDepreciationLines.amount, accumulatedAfter: assetDepreciationLines.accumulatedAfter,
          bookValueAfter: assetDepreciationLines.bookValueAfter, runId: assetDepreciationRuns.id,
        })
        .from(assetDepreciationLines)
        .innerJoin(assetDepreciationRuns, eq(assetDepreciationRuns.id, assetDepreciationLines.runId))
        .where(and(eq(assetDepreciationLines.assetId, id), eq(assetDepreciationRuns.status, 'DA_CHOT')))
        .orderBy(desc(assetDepreciationRuns.period)),
    ]);
    const startDate = raw.depreciationStartDate ?? raw.inUseDate ?? raw.acquisitionDate;
    const schedule = ACTIVE_STATUSES.includes(raw.status)
      ? projectSchedule(
          { ...raw, startDate, accumulated: raw.accumulatedDepreciation },
          raw.lastDepreciationPeriod
            ? nextPeriodAfter(raw.lastDepreciationPeriod)
            : raw.openingDate
              ? nextPeriodAfter(raw.depreciationMethod === 'STRAIGHT_LINE_YEARLY' ? raw.openingDate.slice(0, 4) : raw.openingDate.slice(0, 7))
              : (startDate ?? todayISO()).slice(0, raw.depreciationMethod === 'STRAIGHT_LINE_YEARLY' ? 4 : 7),
        )
      : [];
    const locked = await this.hasHistory(id);
    const book = raw.bookId ? await this.books.get(raw.bookId).catch(() => null) : null;
    return {
      ...row,
      raw,
      book,
      registerCells: register[0]?.cells ?? null,
      methodLabel: METHOD_LABEL[raw.depreciationMethod] ?? raw.depreciationMethod,
      statusLabel: ASSET_STATUS[raw.status]?.label ?? raw.status,
      conditionLabel: ASSET_CONDITION[raw.condition] ?? raw.condition,
      depreciationRemaining: Math.max(0, raw.originalCost - raw.accumulatedDepreciation),
      parent,
      children,
      events,
      transactions: txs.map((t) => ({ ...t, typeLabel: TX_TYPES[t.type]?.label ?? t.type })),
      depreciation: lines,
      schedule,
      locked,
    };
  }

  /** Đã có chứng từ được duyệt hoặc đã chốt khấu hao → khoá các trường nhạy cảm */
  async hasHistory(id: number, executor: Executor = this.db.db): Promise<boolean> {
    const [r] = await executor.execute<{ n: number }>(sql`
      select (exists(select 1 from ${assetTransactionItems} i join ${assetTransactions} t on t.id = i.transaction_id
                     where i.asset_id = ${id} and t.status = 'DA_DUYET' and t.type <> 'GHI_TANG')
           or exists(select 1 from ${assetDepreciationLines} l join ${assetDepreciationRuns} r on r.id = l.run_id
                     where l.asset_id = ${id} and r.status = 'DA_CHOT'))::int as n`).then((r) => r.rows);
    return Number(r?.n) > 0;
  }

  /** Tìm nhanh theo mã tài sản / mã vạch / số serial (quét mã, URL QR /ts/<mã>) */
  async lookup(code: string, user: AccessContext) {
    const c = code.trim();
    if (!c) throw new BadRequestException('Chưa nhập mã');
    const [a] = await this.db.db
      .select({ id: assets.id, departmentId: assets.departmentId, custodianId: assets.custodianId, code: assets.code, bookId: assets.bookId })
      .from(assets)
      .where(and(isNull(assets.deletedAt), or(sql`lower(${assets.code}) = lower(${c})`, sql`lower(${assets.barcode}) = lower(${c})`, sql`lower(${assets.serialNumber}) = lower(${c})`, sql`lower(${assets.hostname}) = lower(${c})`)))
      .orderBy(sql`case when lower(${assets.code}) = lower(${c}) then 0 when lower(${assets.barcode}) = lower(${c}) then 1 when lower(${assets.serialNumber}) = lower(${c}) then 2 else 3 end`)
      .limit(1);
    if (!a) throw new NotFoundException(`Không tìm thấy tài sản có mã "${c}"`);
    await this.ensureInScope(user, a);
    const [row] = await this.joined().where(eq(assets.id, a.id));
    return row;
  }

  /* ------------------------------------------------------------ Sinh mã */
  /**
   * Mã tài sản hệ thống — duy nhất, không bao giờ đổi: <tiền tố sổ>-<tiền tố loại>-<6 số> (vd CNTT-MT-000123).
   * Tiền tố loại trùng tiền tố sổ hoặc trống → <tiền tố sổ>-000123. Số thứ tự tăng riêng theo từng đầu mã.
   */
  async nextCode(tx: Executor, bookPrefix: string, categoryPrefix = '', count = 1): Promise<string[]> {
    const clean = (x: string) => (x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const b = clean(bookPrefix) || 'TS';
    const c = clean(categoryPrefix);
    const head = c && c !== b ? `${b}-${c}-` : `${b}-`;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('asset_code'), hashtext(${head}))`);
    const [r] = await tx
      .execute<{ n: number }>(sql`select coalesce(max(substr(code, ${head.length + 1})::int), 0) as n
        from ${assets} where upper(code) like ${head + '%'} and substr(code, ${head.length + 1}) ~ '^[0-9]{1,9}$'`)
      .then((x) => x.rows);
    const start = Number(r?.n ?? 0);
    return Array.from({ length: count }, (_, i) => `${head}${String(start + i + 1).padStart(6, '0')}`);
  }

  buildSearch(a: Partial<AssetRow>, extra: string[] = []) {
    const attrs = Object.entries(a.attributes ?? {}).filter(([k, v]) => !k.startsWith('_') && (typeof v === 'string' || typeof v === 'number')).map(([, v]) => String(v));
    return normalizeVN(
      [a.code, a.name, a.hostname, a.model, a.serialNumber, a.barcode, a.custodianName, a.registrationNo, a.managingAgency, a.specifications?.slice(0, 200), ...attrs, ...(a.tags ?? []), ...extra].filter(Boolean).join(' '),
    );
  }

  async addEvent(
    tx: Executor,
    assetId: number,
    eventType: string,
    title: string,
    detail: Record<string, unknown>,
    user?: Pick<AccessContext, 'id' | 'fullName'> | null,
    transactionId?: number,
  ) {
    await tx.insert(assetEvents).values({ assetId, eventType, title, detail, transactionId: transactionId ?? null, userId: user?.id ?? null, userName: user?.fullName ?? 'Hệ thống' });
  }

  /* ------------------------------------------------------------ Thêm / sửa / xoá */
  private async categoryDefaults(tx: Executor, categoryId: number | null) {
    if (!categoryId) return null;
    const [c] = await tx.select().from(assetCategories).where(eq(assetCategories.id, categoryId));
    if (!c) throw new BadRequestException('Loại tài sản không tồn tại');
    return c;
  }

  private cleanBody(body: Record<string, unknown>, allowControlled: boolean) {
    const out: Record<string, unknown> = {};
    const spec = allowControlled ? { ...EDITABLE, ...CONTROLLED } : EDITABLE;
    for (const [k, t] of Object.entries(spec)) if (k in body) out[k] = cleanValue(t, body[k], k);
    if ('status' in out && !(String(out.status) in ASSET_STATUS)) throw new BadRequestException('Trạng thái không hợp lệ');
    if ('condition' in out && out.condition && !(String(out.condition) in ASSET_CONDITION)) throw new BadRequestException('Tình trạng không hợp lệ');
    if ('depreciationMethod' in out && !(String(out.depreciationMethod) in METHOD_LABEL)) throw new BadRequestException('Phương pháp khấu hao không hợp lệ');
    if ('fundingBreakdown' in out) {
      const arr = Array.isArray(out.fundingBreakdown) ? (out.fundingBreakdown as { sourceId: unknown; amount: unknown }[]) : [];
      out.fundingBreakdown = arr.map((x) => ({ sourceId: Number(x.sourceId) || 0, amount: Number(x.amount) || 0 })).filter((x) => x.sourceId > 0 && x.amount > 0);
    }
    if ('code' in out) out.code = String(out.code).trim().toUpperCase();
    return out;
  }

  private async assertUniqueCode(tx: Executor, code: string, exceptId?: number) {
    if (!code) return;
    const [dup] = await tx
      .select({ id: assets.id })
      .from(assets)
      .where(and(sql`lower(${assets.code}) = lower(${code})`, exceptId ? sql`${assets.id} <> ${exceptId}` : undefined));
    if (dup) throw new ConflictException(`Mã tài sản "${code}" đã tồn tại`);
  }

  /** Ngày kế tiếp theo chu kỳ (nếu chưa nhập) */
  private fillDueDates(d: Record<string, unknown>) {
    if (!d.nextCalibrationDate && d.lastCalibrationDate && Number(d.calibrationIntervalMonths) > 0) {
      d.nextCalibrationDate = addMonthsISO(String(d.lastCalibrationDate), Number(d.calibrationIntervalMonths));
    }
    if (!d.nextMaintenanceDate && Number(d.maintenanceIntervalMonths) > 0) {
      const base = (d.lastMaintenanceDate ?? d.inUseDate ?? d.acquisitionDate) as string | null;
      if (base) d.nextMaintenanceDate = addMonthsISO(base, Number(d.maintenanceIntervalMonths));
    }
  }

  /**
   * Thêm tài sản. `copies` > 1 → tạo nhiều tài sản giống nhau (mỗi cái một mã, vd 20 máy tính cùng lô).
   * Lô nhiều tài sản dùng chung nguyên giá từng chiếc.
   */
  /* ------------------------------------------------------------ Đồng bộ đợt kiểm kê đang chạy
   * Có kiểm soát: chỉ đợt DANG_KIEM_KE. Thêm mới thuộc phạm vi → tự vào đợt (chưa kiểm,
   * đánh dấu bổ sung). Sửa hồ sơ → dòng kiểm kê cập nhật theo, ảnh chụp chốt sổ giữ trong
   * snapshot để đối chiếu. Xoá → cảnh báo xác nhận, dòng đánh dấu hồ sơ đã xoá trong đợt.
   * Đợt chờ duyệt/hoàn tất/huỷ không đồng bộ nữa. */
  private async inventoryScopeMatches(tx: Tx, scope: InventoryScope, a: Record<string, unknown>): Promise<boolean> {
    if (a.deletedAt || !(ACTIVE_STATUSES as readonly string[]).includes(String(a.status))) return false;
    if (scope.bookIds?.length && !scope.bookIds.includes(Number(a.bookId))) return false;
    const depts = scope.departmentIds ?? [];
    if (depts.length) {
      if (a.departmentId == null ? scope.includeStore === false : !depts.includes(Number(a.departmentId))) return false;
    } else if (scope.includeStore === false && a.departmentId == null) return false;
    if (scope.locationIds?.length) {
      if (!a.locationId) return false;
      const [r] = await tx.execute<{ ok: boolean }>(sql`
        select exists(select 1 from ${assetLocations} l join ${assetLocations} p on l.path like p.path || '%'
          where l.id = ${Number(a.locationId)} and p.id in (${sql.join(scope.locationIds.map((x) => sql`${x}`), sql`, `)})) as ok`).then((x) => x.rows);
      if (!r?.ok) return false;
    }
    if (scope.categoryIds?.length || scope.groups?.length) {
      if (!a.categoryId) return false;
      const [cat] = await tx.select({ path: assetCategories.path, groupCode: assetCategories.group }).from(assetCategories).where(eq(assetCategories.id, Number(a.categoryId)));
      if (!cat) return false;
      if (scope.groups?.length && !scope.groups.includes(cat.groupCode)) return false;
      if (scope.categoryIds?.length) {
        const parents = await tx.select({ path: assetCategories.path }).from(assetCategories).where(inArray(assetCategories.id, scope.categoryIds));
        if (!parents.some((p) => cat.path.startsWith(p.path))) return false;
      }
    }
    return true;
  }

  private async runningInventories(tx: Tx) {
    return tx.select().from(assetInventories).where(eq(assetInventories.status, 'DANG_KIEM_KE'));
  }

  private inventoryBookFields(a: Record<string, unknown>) {
    return {
      bookDepartmentId: (a.departmentId as number) ?? null,
      bookLocationId: (a.locationId as number) ?? null,
      bookCustodianName: String(a.custodianName ?? ''),
      bookStatus: String(a.status ?? ''),
      bookCondition: String(a.condition ?? ''),
      bookCost: Number(a.originalCost ?? 0),
      bookValue: Math.max(0, Number(a.originalCost ?? 0) - Number(a.accumulatedDepreciation ?? 0)),
    };
  }

  /** Tài sản vừa tạo thuộc phạm vi đợt đang chạy → tự vào đợt, chưa kiểm, đánh dấu bổ sung trong đợt */
  private async syncInventoryCreated(tx: Tx, ids: number[], user: AccessContext) {
    if (!ids.length) return;
    const invs = await this.runningInventories(tx);
    if (!invs.length) return;
    const rows = await tx.select().from(assets).where(inArray(assets.id, ids));
    for (const inv of invs) {
      for (const a of rows) {
        if (!(await this.inventoryScopeMatches(tx, inv.scope ?? {}, a as unknown as Record<string, unknown>))) continue;
        const [exists] = await tx.select({ id: assetInventoryItems.id }).from(assetInventoryItems)
          .where(and(eq(assetInventoryItems.inventoryId, inv.id), eq(assetInventoryItems.assetId, a.id)));
        if (exists) continue;
        await tx.insert(assetInventoryItems).values({
          inventoryId: inv.id, assetId: a.id, expected: true, ...this.inventoryBookFields(a as unknown as Record<string, unknown>),
          syncState: 'BO_SUNG', syncAt: new Date(), syncByName: user.fullName,
          syncNote: 'Bổ sung trong đợt: tài sản thêm mới sau khi chốt sổ',
          snapshot: { code: a.code, name: a.name, addedDuringInventory: true },
        });
      }
    }
  }

  /** Sửa hồ sơ: dòng kiểm kê cập nhật theo; giá trị lúc chốt sổ giữ trong snapshot + lịch sử sửa */
  private async syncInventoryUpdated(tx: Tx, id: number, cur: Record<string, unknown>, next: Record<string, unknown>, changes: Record<string, { from: unknown; to: unknown }>, user: AccessContext) {
    const invs = await this.runningInventories(tx);
    if (!invs.length) return;
    for (const inv of invs) {
      const [item] = await tx.select().from(assetInventoryItems)
        .where(and(eq(assetInventoryItems.inventoryId, inv.id), eq(assetInventoryItems.assetId, id)));
      const matches = await this.inventoryScopeMatches(tx, inv.scope ?? {}, next);
      if (!item) {
        if (!matches) continue;
        await tx.insert(assetInventoryItems).values({
          inventoryId: inv.id, assetId: id, expected: true, ...this.inventoryBookFields(next),
          syncState: 'BO_SUNG', syncAt: new Date(), syncByName: user.fullName,
          syncNote: 'Bổ sung trong đợt: sửa hồ sơ đưa tài sản vào phạm vi kiểm kê',
          snapshot: { code: cur.code, name: cur.name, addedDuringInventory: true },
        });
        continue;
      }
      const snap = (item.snapshot ?? {}) as Record<string, unknown>;
      const history = Array.isArray(snap.changes) ? [...(snap.changes as unknown[])] : [];
      history.push({ at: new Date().toISOString(), by: user.fullName, fields: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, { from: v.from ?? null, to: v.to ?? null }])) });
      const snapshot = {
        ...snap,
        // Ảnh chụp chốt sổ chỉ ghi lần đầu, không ghi đè ở các lần sửa sau
        ...(snap.book ? {} : {
          book: {
            code: cur.code, name: cur.name, departmentId: item.bookDepartmentId, locationId: item.bookLocationId,
            custodianName: item.bookCustodianName, status: item.bookStatus, condition: item.bookCondition,
            cost: Number(item.bookCost), value: Number(item.bookValue),
          },
        }),
        changes: history.slice(-20),
      };
      const book = this.inventoryBookFields(next);
      const merged = { ...item, ...book };
      const result = !merged.expected ? (merged.assetId ? 'THUA' : 'KHONG_RO')
        : merged.checkState === 'CHUA_KIEM' ? ''
        : merged.checkState === 'KHONG_THAY' ? 'THIEU'
        : (merged.actualDepartmentId ?? null) !== (merged.bookDepartmentId ?? null) ? 'SAI_VI_TRI'
        : merged.actualLocationId && merged.bookLocationId && merged.actualLocationId !== merged.bookLocationId ? 'SAI_VI_TRI'
        : merged.actualCondition && merged.bookCondition && merged.actualCondition !== merged.bookCondition ? 'SAI_TINH_TRANG'
        : 'KHOP';
      await tx.update(assetInventoryItems).set({
        ...book, result, snapshot, syncAt: new Date(), syncByName: user.fullName,
        syncNote: matches
          ? 'Hồ sơ đã sửa trong đợt — thông tin cập nhật theo hồ sơ hiện tại, giá trị chốt sổ giữ để đối chiếu'
          : 'Hồ sơ đã sửa trong đợt và hiện nằm ngoài phạm vi đợt — dòng vẫn giữ để đối chiếu',
      }).where(eq(assetInventoryItems.id, item.id));
    }
  }

  async create(body: Record<string, unknown>, user: AccessContext) {
    const ids = await this.db.db.transaction(tx => this.createRecords(tx, body, user));
    this.pingChanged(ids.length > 1 ? 'asset.created-batch' : 'asset.created', { count: ids.length });
    if (ids.length === 1) return this.detail(ids[0], user);
    return { ids, count: ids.length };
  }

  /** Sổ của tài sản: kiểm tra tồn tại, đang dùng, loại tài sản thuộc sổ (hoặc dùng chung), quyền quản lý sổ */
  private async resolveBook(tx: Executor, data: Record<string, unknown>, cat: { bookId: number | null; name: string } | null, user: AccessContext) {
    const bookId = Number(data.bookId) || (await this.books.defaultBookId(tx, (data.categoryId as number) ?? null));
    const book = await this.books.get(bookId, tx);
    if (!book.active) throw new BadRequestException(`Sổ "${book.name}" đã ngừng sử dụng`);
    if (cat?.bookId && cat.bookId !== book.id) throw new BadRequestException(`Loại "${cat.name}" thuộc sổ khác — chọn loại của "${book.name}" hoặc loại dùng chung`);
    await this.books.assertRole(user, book.id, 'QUAN_LY', tx);
    data.bookId = book.id;
    return book;
  }

  async createRecords(tx: Tx, body: Record<string, unknown>, user: AccessContext, keepMissingDates = false, opts: { eventTitle?: string } = {}) {
    const copies = Math.min(500, Math.max(1, Math.trunc(Number(body.copies) || 1)));
    const data = this.cleanBody(body, true);
    if (data.status === 'CHO_NGHIEM_THU') throw new BadRequestException('Trạng thái chờ nghiệm thu chỉ được tạo từ quy trình nhận PO');
    if (!data.name) throw new BadRequestException('Chưa nhập tên tài sản');
    if (!this.canSeeAll(user)) {
      const deptIds = this.scopeDeptIds(user);
      if (!data.departmentId || !deptIds.includes(Number(data.departmentId))) {
        throw new ForbiddenException('Bạn chỉ được thêm tài sản cho khoa/phòng trong phạm vi của mình');
      }
    }
    const cat = await this.categoryDefaults(tx, (data.categoryId as number) ?? null);
    const book = await this.resolveBook(tx, data, cat, user);
    // Kế thừa mặc định từ loại tài sản cho các trường chưa nhập
    if (cat) {
      if (!('kind' in body)) data.kind = cat.kind;
      if (!('depreciationMethod' in body)) data.depreciationMethod = cat.depreciationMethod;
      if (!('usefulLifeMonths' in body)) data.usefulLifeMonths = cat.usefulLifeMonths;
      if (!('annualRate' in body)) data.annualRate = cat.annualRate;
      if (!('requiresCalibration' in body)) data.requiresCalibration = cat.requiresCalibration;
      if (!('calibrationIntervalMonths' in body)) data.calibrationIntervalMonths = cat.calibrationIntervalMonths;
      if (!('maintenanceIntervalMonths' in body)) data.maintenanceIntervalMonths = cat.maintenanceIntervalMonths;
    }
    if (!data.status) data.status = data.departmentId ? 'DANG_SU_DUNG' : 'TRONG_KHO';
    if (!keepMissingDates && data.status === 'DANG_SU_DUNG' && !data.inUseDate) data.inUseDate = data.acquisitionDate ?? todayISO();
    if (!keepMissingDates && !data.acquisitionDate) data.acquisitionDate = todayISO();
    if (Number(data.openingAccumulated) > Number(data.originalCost ?? 0)) throw new BadRequestException('Hao mòn luỹ kế đầu kỳ không được lớn hơn nguyên giá');
    if (Number(data.openingAccumulated) > 0 && !data.openingDate) data.openingDate = todayISO();
    this.fillDueDates(data);
    if (data.custodianId && !data.custodianName) {
      const [u] = await tx.select({ fullName: users.fullName }).from(users).where(eq(users.id, Number(data.custodianId)));
      data.custodianName = u?.fullName ?? '';
    }
    let codes: string[];
    if (data.code && copies === 1) {
      await this.assertUniqueCode(tx, data.code as string);
      codes = [data.code as string];
    } else {
      codes = await this.nextCode(tx, book.codePrefix || book.code, cat?.codePrefix ?? '', copies);
    }
    const created: number[] = [];
    for (const [copyIdx, code] of codes.entries()) {
      const row = {
        ...data,
        code,
        // Định danh riêng (mã vạch/serial/hostname) giữ ở chiếc đầu tiên của lô, tránh mất dữ liệu khi tách dòng nhiều chiếc
        barcode: copyIdx > 0 ? '' : ((data.barcode as string) ?? ''),
        serialNumber: copyIdx > 0 ? '' : ((data.serialNumber as string) ?? ''),
        hostname: copyIdx > 0 ? '' : ((data.hostname as string) ?? ''),
        // Nhập Excel dòng nhiều chiếc: tổng dòng chia đều, chiếc đầu nhận phần dư làm tròn (firstOriginalCost)
        originalCost: copyIdx === 0 && body.firstOriginalCost != null ? Number(body.firstOriginalCost) : data.originalCost,
        openingAccumulated: copyIdx === 0 && body.firstOpeningAccumulated != null ? Number(body.firstOpeningAccumulated) : data.openingAccumulated,
        accumulatedDepreciation: Number(copyIdx === 0 && body.firstOpeningAccumulated != null ? body.firstOpeningAccumulated : (data.openingAccumulated ?? 0)),
        createdBy: user.id,
        updatedBy: user.id,
      } as Record<string, unknown>;
      row.searchText = this.buildSearch(row as Partial<AssetRow>);
      const [r] = await tx.insert(assets).values(row as never).returning({ id: assets.id });
      created.push(r.id);
      await this.addEvent(tx, r.id, 'CREATED', opts.eventTitle ?? (copies > 1 ? `Thêm mới (lô ${copies} tài sản)` : 'Thêm mới tài sản'), {
        code, originalCost: row.originalCost ?? 0, status: row.status, departmentId: row.departmentId ?? null,
      }, user);
    }
    await this.syncInventoryCreated(tx, created, user);
    return created;
  }

  async update(id: number, body: Record<string, unknown>, user: AccessContext) {
    const changed = await this.db.db.transaction(tx => this.updateRecord(tx, id, body, user));
    if (changed) this.pingChanged('asset.updated', { id });
    return this.detail(id, user);
  }

  async updateRecord(tx: Tx, id: number, body: Record<string, unknown>, user: AccessContext) {
    await tx.select({ id: assets.id }).from(assets).where(eq(assets.id, id)).for('update');
    const cur = await this.getRaw(id, user, tx);
    await this.books.assertRole(user, cur.bookId, 'QUAN_LY', tx);
    const locked = await this.hasHistory(id, tx);
    const data = this.cleanBody(body, !locked);
    if ('status' in data && data.status !== cur.status) {
      const [inspection] = await tx.select({ outcome: assetPurchaseOrderInspections.outcome }).from(assetPurchaseOrderInspections).where(eq(assetPurchaseOrderInspections.assetId, id)).orderBy(desc(assetPurchaseOrderInspections.attemptNo)).limit(1);
      if (inspection && inspection.outcome !== 'ACCEPTED') throw new ConflictException('Trạng thái tài sản đang chờ hoặc không đạt nghiệm thu kỹ thuật chỉ được đổi qua quy trình nghiệm thu');
    }
    const blocked = Object.keys(CONTROLLED).filter((k) => k in body && !(k in data) && (body as Record<string, unknown>)[k] !== (cur as Record<string, unknown>)[k]);
    if (locked && blocked.length) {
      const changed = blocked.filter((k) => String(body[k] ?? '') !== String((cur as Record<string, unknown>)[k] ?? ''));
      if (changed.length) {
        throw new BadRequestException(
          `Tài sản đã phát sinh nghiệp vụ — không sửa trực tiếp: ${changed.map((k) => LABEL[k] ?? k).join(', ')}. Hãy lập chứng từ (điều chuyển, đánh giá lại…).`,
        );
      }
    }
    if (data.parentId === id) throw new BadRequestException('Tài sản không thể là thành phần của chính nó');
    if (('bookId' in data && data.bookId !== cur.bookId) || ('categoryId' in data && data.categoryId !== cur.categoryId)) {
      const nextCat = await this.categoryDefaults(tx, ('categoryId' in data ? data.categoryId : cur.categoryId) as number | null);
      const probe: Record<string, unknown> = { bookId: 'bookId' in data ? data.bookId : cur.bookId, categoryId: nextCat?.id ?? null };
      await this.resolveBook(tx, probe, nextCat, user);
      if ('bookId' in data) data.bookId = probe.bookId;
    }
    if (!this.canSeeAll(user) && 'departmentId' in data && data.departmentId !== cur.departmentId) {
      if (!data.departmentId || !this.scopeDeptIds(user).includes(Number(data.departmentId))) throw new ForbiddenException('Không thể chuyển tài sản ra ngoài phạm vi khoa của bạn');
    }
    if ('openingAccumulated' in data || 'originalCost' in data) {
      const cost = Number(data.originalCost ?? cur.originalCost);
      const open = Number(data.openingAccumulated ?? cur.openingAccumulated);
      if (open > cost) throw new BadRequestException('Hao mòn luỹ kế đầu kỳ không được lớn hơn nguyên giá');
      data.accumulatedDepreciation = open; // chưa có kỳ khấu hao nào (vì chưa bị khoá)
    }
    // ---- Khoá lạc hậu: chặn ghi đè âm thầm khi hai người cùng sửa một tài sản.
    // Máy khách cũ không gửi rowVersion thì bỏ qua (giữ tương thích), máy khách mới gửi thì được bảo vệ.
    assertRowVersion(
      body.rowVersion as number | null | undefined,
      Number((cur as Record<string, unknown>).rowVersion ?? 1),
      `tài sản ${cur.code}`,
    );

    const merged = { ...cur, ...data } as Record<string, unknown>;
    if (('lastCalibrationDate' in data || 'calibrationIntervalMonths' in data) && !('nextCalibrationDate' in body)) merged.nextCalibrationDate = null;
    if (('lastMaintenanceDate' in data || 'maintenanceIntervalMonths' in data) && !('nextMaintenanceDate' in body)) merged.nextMaintenanceDate = null;
    this.fillDueDates(merged);
    for (const k of ['nextCalibrationDate', 'nextMaintenanceDate']) if (merged[k] !== (cur as Record<string, unknown>)[k]) data[k] = merged[k];
    if ('custodianId' in data && data.custodianId && !('custodianName' in body)) {
      const [u] = await tx.select({ fullName: users.fullName }).from(users).where(eq(users.id, Number(data.custodianId)));
      data.custodianName = u?.fullName ?? '';
    }
    if (data.code) await this.assertUniqueCode(tx, data.code as string, id);
    // Ghi lại các trường thay đổi
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [k, v] of Object.entries(data)) {
      const before = (cur as Record<string, unknown>)[k];
      if (JSON.stringify(before ?? null) !== JSON.stringify(v ?? null)) changes[k] = { from: before ?? null, to: v ?? null };
    }
    if (!Object.keys(changes).length) return false;
    const next = { ...cur, ...data } as Partial<AssetRow>;
    await tx
      .update(assets)
      .set({
        ...data,
        searchText: this.buildSearch(next),
        updatedBy: user.id,
        updatedAt: new Date(),
        // Tăng phiên bản để lần lưu sau của máy khách cũ bị phát hiện là đã lạc hậu.
        rowVersion: sql`${assets.rowVersion} + 1`,
      } as never)
      .where(eq(assets.id, id));
    const names = Object.keys(changes).map((k) => LABEL[k] ?? k);
    await this.addEvent(tx, id, 'UPDATED', `Cập nhật hồ sơ: ${names.slice(0, 5).join(', ')}${names.length > 5 ? '…' : ''}`, { changes }, user);
    // Nhật ký kiểm toán: giữ bằng chứng ai đổi gì (không thay thế dòng thời gian nghiệp vụ ở trên).
    await this.audit.write({ entity: 'ASSET', entityId: id, action: 'UPDATE', before: cur, after: next }, user, tx);
    await this.syncInventoryUpdated(tx, id, cur as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, changes, user);
    return true;
  }

  async remove(id: number, user: AccessContext, confirmInventory = false) {
    const cur = await this.getRaw(id, user);
    if (await this.hasHistory(id)) {
      // Nêu rõ đang vướng chứng từ/kỳ khấu hao nào để người dùng biết đường xử lý.
      const blockers = await this.db.db.execute<{ kind: string; code: string; when: string | null }>(sql`
        select 'tx'::text as kind, t.code as code, t.tx_date::text as when
          from ${assetTransactionItems} i join ${assetTransactions} t on t.id = i.transaction_id
         where i.asset_id = ${id} and t.status = 'DA_DUYET' and t.type <> 'GHI_TANG'
        union all
        select 'dep'::text as kind, r.period as code, null as when
          from ${assetDepreciationLines} l join ${assetDepreciationRuns} r on r.id = l.run_id
         where l.asset_id = ${id} and r.status = 'DA_CHOT'
        order by 1, 3`).then((r) => r.rows);
      const txs = blockers.filter((b) => b.kind === 'tx').map((b) => b.code);
      const deps = blockers.filter((b) => b.kind === 'dep').map((b) => b.code);
      const parts = [
        txs.length ? `chứng từ đã duyệt ${txs.join(', ')}` : '',
        deps.length ? `kỳ khấu hao đã chốt ${deps.join(', ')}` : '',
      ].filter(Boolean).join(' và ');
      throw new ConflictException(
        `Không xoá được tài sản ${cur.code} vì đã phát sinh ${parts}. ` +
        'Cách xử lý: mở chứng từ ở mục Nghiệp vụ → bấm “Huỷ chứng từ đã duyệt” (nhập lý do) và huỷ kỳ khấu hao tương ứng, sau đó xoá lại tài sản. ' +
        'Nếu tài sản đã đưa vào sử dụng thật, hãy lập chứng từ Thanh lý hoặc Báo mất thay vì xoá.',
      );
    }
    const [pending] = await this.db.db
      .select({ code: assetTransactions.code })
      .from(assetTransactionItems)
      .innerJoin(assetTransactions, eq(assetTransactions.id, assetTransactionItems.transactionId))
      .where(and(eq(assetTransactionItems.assetId, id), inArray(assetTransactions.status, ['NHAP', 'CHO_DUYET', 'TU_CHOI'])))
      .limit(1);
    if (pending) throw new ConflictException(`Tài sản đang nằm trong chứng từ ${pending.code} — hãy bỏ khỏi chứng từ trước`);
    const runningItems = await this.db.db
      .select({ itemId: assetInventoryItems.id, code: assetInventories.code, name: assetInventories.name })
      .from(assetInventoryItems)
      .innerJoin(assetInventories, eq(assetInventories.id, assetInventoryItems.inventoryId))
      .where(and(eq(assetInventoryItems.assetId, id), eq(assetInventories.status, 'DANG_KIEM_KE')));
    if (runningItems.length && !confirmInventory) {
      throw new ConflictException(
        `Tài sản ${cur.code} đang nằm trong đợt kiểm kê đang chạy ${runningItems.map((r) => r.code).join(', ')}. ` +
        'Xoá hồ sơ sẽ đánh dấu "hồ sơ đã xoá trong đợt" trên dòng kiểm kê và ghi chú trên bản in, không mất dòng kiểm kê. Xác nhận vẫn xoá?',
      );
    }
    await this.db.db.transaction(async (tx) => {
      // Đổi mã khi xoá mềm để giải phóng mã cho tài sản khác
      await tx.update(assets).set({ deletedAt: new Date(), code: `${cur.code}~DEL${id}`, updatedBy: user.id }).where(eq(assets.id, id));
      await tx.update(assets).set({ parentId: null }).where(eq(assets.parentId, id));
      for (const r of runningItems) {
        const [item] = await tx.select().from(assetInventoryItems).where(eq(assetInventoryItems.id, r.itemId));
        if (!item) continue;
        const snap = (item.snapshot ?? {}) as Record<string, unknown>;
        await tx.update(assetInventoryItems).set({
          syncState: 'DA_XOA', syncAt: new Date(), syncByName: user.fullName,
          syncNote: 'Hồ sơ tài sản đã bị xoá trong đợt kiểm kê',
          scannedCode: item.scannedCode || cur.code,
          snapshot: { ...snap, ...(snap.book ? {} : { book: { code: cur.code, name: cur.name, departmentId: item.bookDepartmentId, locationId: item.bookLocationId, custodianName: item.bookCustodianName, status: item.bookStatus, condition: item.bookCondition, cost: Number(item.bookCost), value: Number(item.bookValue) } }), deletedDuringInventory: true },
        }).where(eq(assetInventoryItems.id, r.itemId));
      }
      await this.addEvent(tx, id, 'DELETED', 'Xoá tài sản', { code: cur.code }, user);
    });
    this.pingChanged('asset.deleted', { id });
    return { id };
  }

  /* ------------------------------------------------------------ Tổng quan */
  async dashboard(user: AccessContext, query: AssetListQuery = {}) {
    const base = this.buildWhere({ ...query, status: query.status || undefined }, user);
    const where = and(...base);
    const active = and(...base, inArray(assets.status, ACTIVE_STATUSES as never[]));
    const today = todayISO();
    const in30 = addMonthsISO(today, 1);
    const q = <T>(s: SQL) => this.db.db.execute(s).then((r) => r.rows as T[]);

    const [totals] = await this.db.db
      .select({
        count: sql<number>`count(*)::int`,
        activeCount: sql<number>`count(*) filter (where ${assets.status} in ('TRONG_KHO','DANG_SU_DUNG','DANG_SUA_CHUA','HONG','CHO_THANH_LY','NIEM_CAT'))::int`,
        cost: sql<number>`coalesce(sum(${assets.originalCost}) filter (where ${assets.status} not in ('DA_THANH_LY','MAT')),0)::float8`,
        accumulated: sql<number>`coalesce(sum(${assets.accumulatedDepreciation}) filter (where ${assets.status} not in ('DA_THANH_LY','MAT')),0)::float8`,
        bookValue: sql<number>`coalesce(sum(greatest(0, ${assets.originalCost} - ${assets.accumulatedDepreciation})) filter (where ${assets.status} not in ('DA_THANH_LY','MAT')),0)::float8`,
        fullyDepreciated: sql<number>`count(*) filter (where ${assets.status} not in ('DA_THANH_LY','MAT') and ${assets.depreciationMethod} <> 'NONE' and ${assets.originalCost} > 0 and ${assets.accumulatedDepreciation} >= ${assets.originalCost} - (case when ${assets.depreciationMethod} = 'STRAIGHT_LINE_YEARLY' then 0 else ${assets.residualValue} end))::int`,
        broken: sql<number>`count(*) filter (where ${assets.status} = 'HONG')::int`,
        repairing: sql<number>`count(*) filter (where ${assets.status} = 'DANG_SUA_CHUA')::int`,
        calOverdue: sql<number>`count(*) filter (where ${assets.status} in ('TRONG_KHO','DANG_SU_DUNG','DANG_SUA_CHUA','HONG') and ${assets.nextCalibrationDate} < ${today}::date)::int`,
        calDue30: sql<number>`count(*) filter (where ${assets.status} in ('TRONG_KHO','DANG_SU_DUNG','DANG_SUA_CHUA','HONG') and ${assets.nextCalibrationDate} between ${today}::date and ${in30}::date)::int`,
        mtOverdue: sql<number>`count(*) filter (where ${assets.status} in ('TRONG_KHO','DANG_SU_DUNG','DANG_SUA_CHUA','HONG') and ${assets.nextMaintenanceDate} < ${today}::date)::int`,
        mtDue30: sql<number>`count(*) filter (where ${assets.status} in ('TRONG_KHO','DANG_SU_DUNG','DANG_SUA_CHUA','HONG') and ${assets.nextMaintenanceDate} between ${today}::date and ${in30}::date)::int`,
        warrantyDue30: sql<number>`count(*) filter (where ${assets.status} in ('TRONG_KHO','DANG_SU_DUNG','DANG_SUA_CHUA','HONG') and ${assets.warrantyUntil} between ${today}::date and ${in30}::date)::int`,
        noInventory12m: sql<number>`count(*) filter (where ${assets.status} in ('TRONG_KHO','DANG_SU_DUNG','DANG_SUA_CHUA','HONG') and (${assets.lastInventoryAt} is null or ${assets.lastInventoryAt} < now() - interval '12 months'))::int`,
      })
      .from(assets)
      .where(where);

    const groupBy = (keyExpr: SQL, labelExpr: SQL, joins: SQL, cond: SQL | undefined, limit = 50) =>
      q<{ key: string; label: string; count: number; cost: number; bookValue: number }>(sql`
        select ${keyExpr} as key, ${labelExpr} as label, count(*)::int as count,
               coalesce(sum(assets.original_cost),0)::float8 as cost,
               coalesce(sum(greatest(0, assets.original_cost - assets.accumulated_depreciation)),0)::float8 as "bookValue"
        from ${assets} ${joins}
        where ${cond ?? sql`true`}
        group by 1, 2 order by cost desc, count desc limit ${limit}`);

    const [byStatus, byGroup, byDepartment, byCategory, byFunding, byYear, byAge, upcoming, pendingTx, recent, maintenanceRows, inventoryRows] = await Promise.all([
      groupBy(sql`assets.status`, sql`assets.status`, sql``, where),
      groupBy(sql`coalesce(c.group_code,'KHAC')`, sql`coalesce(c.group_code,'KHAC')`, sql`left join ${assetCategories} c on c.id = assets.category_id`, active),
      groupBy(sql`coalesce(assets.department_id, 0)`, sql`coalesce(d.name, 'Kho / chưa giao')`, sql`left join ${departments} d on d.id = assets.department_id`, active, 30),
      groupBy(sql`coalesce(r.id, 0)`, sql`coalesce(r.name, 'Chưa phân loại')`, sql`left join ${assetCategories} c on c.id = assets.category_id left join ${assetCategories} r on r.id = nullif(split_part(c.path, '/', 2), '')::int`, active, 30),
      groupBy(sql`coalesce(assets.funding_source_id, 0)`, sql`coalesce(f.name, 'Chưa xác định')`, sql`left join ${assetFundingSources} f on f.id = assets.funding_source_id`, active),
      q<{ year: number; count: number; cost: number }>(sql`
        select extract(year from assets.acquisition_date)::int as year, count(*)::int as count, coalesce(sum(assets.original_cost),0)::float8 as cost
        from ${assets} where ${where ?? sql`true`} and assets.acquisition_date >= (${today}::date - interval '10 years')
        group by 1 order by 1`),
      q<{ bucket: string; count: number; cost: number }>(sql`
        select case when age < 3 then '< 3 năm' when age < 5 then '3–5 năm' when age < 10 then '5–10 năm' else '≥ 10 năm' end as bucket,
               count(*)::int as count, coalesce(sum(original_cost),0)::float8 as cost
        from (select assets.original_cost, extract(year from age(${today}::date, coalesce(assets.in_use_date, assets.acquisition_date)))::int as age
              from ${assets} where ${active ?? sql`true`} and coalesce(assets.in_use_date, assets.acquisition_date) is not null) s
        group by 1 order by min(age)`),
      q<Record<string, unknown>>(sql`
        select * from (
          select assets.id, assets.code, assets.name, 'KIEM_DINH' as kind, assets.next_calibration_date as due, d.name as "departmentName"
          from ${assets} left join ${departments} d on d.id = assets.department_id
          where ${active ?? sql`true`} and assets.next_calibration_date <= (${today}::date + 60)
          union all
          select assets.id, assets.code, assets.name, 'BAO_DUONG', assets.next_maintenance_date, d.name
          from ${assets} left join ${departments} d on d.id = assets.department_id
          where ${active ?? sql`true`} and assets.next_maintenance_date <= (${today}::date + 60)
          union all
          select assets.id, assets.code, assets.name, 'BAO_HANH', assets.warranty_until, d.name
          from ${assets} left join ${departments} d on d.id = assets.department_id
          where ${active ?? sql`true`} and assets.warranty_until between ${today}::date and (${today}::date + 60)
        ) u order by due asc limit 30`),
      this.db.db
        .select({ type: assetTransactions.type, count: sql<number>`count(*)::int` })
        .from(assetTransactions)
        .where(eq(assetTransactions.status, 'CHO_DUYET'))
        .groupBy(assetTransactions.type),
      q<Record<string, unknown>>(sql`
        select e.id, e.asset_id as "assetId", a.code, a.name, e.event_type as "eventType", e.title, e.user_name as "userName", e.created_at as "createdAt"
        from ${assetEvents} e join ${assets} on assets.id = e.asset_id join ${assets} a on a.id = e.asset_id
        where ${where ?? sql`true`} order by e.created_at desc, e.id desc limit 15`),
      q<{ m: string; cost: number }>(sql`
        select to_char(t.tx_date, 'YYYY-MM') as m, coalesce(sum(i.amount), 0)::float8 as cost
        from ${assetTransactionItems} i join ${assetTransactions} t on t.id = i.transaction_id join ${assets} on ${assets}.id = i.asset_id
        where t.status = 'DA_DUYET' and t.type in ('HOAN_THANH_SUA', 'BAO_DUONG', 'KIEM_DINH') and t.tx_date >= (${today}::date - interval '11 months') and ${where ?? sql`true`}
        group by 1 order by 1`),
      this.db.db
        .select({ id: assetInventories.id, code: assetInventories.code, name: assetInventories.name, status: assetInventories.status })
        .from(assetInventories)
        .where(inArray(assetInventories.status, ['DANG_KIEM_KE', 'CHO_DUYET']))
        .orderBy(desc(assetInventories.id))
        .limit(5),
    ]);

    const inventoryIds = inventoryRows.map((r) => r.id);
    const invStats = inventoryIds.length
      ? await this.db.db
          .select({
            inventoryId: assetInventoryItems.inventoryId,
            expected: sql<number>`count(*) filter (where ${assetInventoryItems.expected})::int`,
            checked: sql<number>`count(*) filter (where ${assetInventoryItems.expected} and ${assetInventoryItems.checkState} <> 'CHUA_KIEM')::int`,
            THIEU: sql<number>`count(*) filter (where ${assetInventoryItems.result} = 'THIEU')::int`,
            THUA: sql<number>`count(*) filter (where ${assetInventoryItems.result} in ('THUA','KHONG_RO'))::int`,
          })
          .from(assetInventoryItems)
          .where(inArray(assetInventoryItems.inventoryId, inventoryIds))
          .groupBy(assetInventoryItems.inventoryId)
      : [];
    const invById = new Map(invStats.map((r) => [r.inventoryId, r]));
    return {
      totals,
      maintenanceCosts: maintenanceRows.map((r) => ({ month: r.m, cost: r.cost })),
      activeInventories: inventoryRows.map((r) => ({ ...r, stats: invById.get(r.id) ?? { expected: 0, checked: 0, THIEU: 0, THUA: 0 } })),
      byStatus: byStatus.map((r) => ({ ...r, label: ASSET_STATUS[r.key]?.label ?? r.key, color: ASSET_STATUS[r.key]?.color })),
      byGroup,
      byDepartment,
      byCategory,
      byFunding,
      byYear,
      byAge,
      upcoming,
      pendingTx: pendingTx.map((p) => ({ ...p, label: TX_TYPES[p.type]?.label ?? p.type })),
      pendingTotal: pendingTx.reduce((s, p) => s + p.count, 0),
      recent,
      generatedAt: new Date().toISOString(),
    };
  }

  /** Gợi ý người dùng/khoa cho ô chọn */
  async options(user: AccessContext) {
    const deptWhere = this.canSeeAll(user) ? isNull(departments.deletedAt) : and(isNull(departments.deletedAt), inArray(departments.id, this.scopeDeptIds(user).length ? this.scopeDeptIds(user) : [-1]));
    const [depts, people] = await Promise.all([
      this.db.db.select({ id: departments.id, code: departments.code, name: departments.name }).from(departments).where(deptWhere).orderBy(asc(departments.sortOrder), asc(departments.name)),
      this.db.db
        .select({
          id: users.id,
          fullName: users.fullName,
          username: users.username,
          title: users.title,
          managementPosition: users.managementPosition,
          departmentId: users.departmentId,
          departmentName: departments.name,
        })
        .from(users)
        .leftJoin(departments, eq(departments.id, users.departmentId))
        .where(and(isNull(users.deletedAt), eq(users.active, true)))
        .orderBy(asc(users.fullName)),
    ]);
    return { departments: depts, users: people };
  }
}

/** Kỳ liền sau ('2025' → '2026', '2025-12' → '2026-01') */
export function nextPeriodAfter(p: string): string {
  if (/^\d{4}$/.test(p)) return String(Number(p) + 1);
  const [y, m] = p.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export { bookValueOf };
export type { Tx };
