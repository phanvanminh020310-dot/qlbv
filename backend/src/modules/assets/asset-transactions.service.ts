/**
 * Chứng từ nghiệp vụ tài sản: Nháp → Chờ duyệt → Đã duyệt (áp dụng vào tài sản) | Từ chối | Huỷ.
 * Duyệt = một giao dịch CSDL: khoá dòng tài sản (FOR UPDATE), kiểm tra lại trạng thái hợp lệ,
 * áp dụng thay đổi, lưu ảnh trước/sau cho từng dòng và ghi dòng thời gian tài sản.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gte, ilike, inArray, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AccessContext } from '../../common/types/access-context';
import { buildPage } from '../../common/dto/query.dto';
import { DbService, type Executor } from '../../db/db.service';
import {
  assetBookMembers,
  assetBooks,
  assetDepreciationLines,
  assetDepreciationRuns,
  assetLocations,
  assets,
  assetSuppliers,
  assetTransactionItems,
  assetTransactions,
  departments,
  notifications,
  permissions,
  rolePermissions,
  userRoles,
  users,
} from '../../db/schema';
import { ASSET_CONDITION, ASSET_STATUS, TX_STATUS, TX_TYPES } from './asset-constants';
import { syncRunningInventories } from './asset-inventory-sync';
import { assertAssetCanReceiveLifecycleTransaction } from './asset-lifecycle-policy';
import { addMonthsISO, AssetsService, todayISO, type AssetRow } from './assets.service';
import { RealtimeService } from '../realtime/realtime.service';

interface ItemInput {
  assetId: number;
  amount?: number;
  condition?: string;
  note?: string;
}

/** Trường quyết định tài sản đang ở đâu, do ai giữ, giá trị bao nhiêu — không được âm thầm ghi đè khi hoàn tác. */
const KEY_STATE_FIELDS = new Set(['status', 'departmentId', 'locationId', 'custodianId', 'custodianName', 'originalCost']);

const HEADER_FIELDS = [
  'txDate', 'toDepartmentId', 'toLocationId', 'toCustodianId', 'toCustodianName', 'delivererName', 'receiverName',
  'reason', 'decisionNo', 'supplierId', 'note',
] as const;

export interface TxListQuery {
  q?: string;
  type?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  assetId?: number;
  mine?: boolean | string;
  bookId?: number;
  page?: number;
  pageSize?: number;
}

@Injectable()
export class AssetTransactionsService {
  private readonly logger = new Logger(AssetTransactionsService.name);
  constructor(
    private readonly db: DbService,
    private readonly assetsService: AssetsService,
    private readonly realtime: RealtimeService,
  ) {}

  /** GĐ3: đẩy sự kiện realtime (chuông thông báo + làm mới dashboard/danh sách) */
  private pingChanged(type: string, data: Record<string, unknown>, notifyUserIds?: number[]) {
    if (notifyUserIds?.length) {
      this.realtime.publish({ topic: 'notification', type: 'new', userIds: notifyUserIds });
    }
    this.realtime.publish({ topic: 'asset', type, permission: 'asset.view', data });
  }

  meta() {
    return { types: TX_TYPES, statuses: TX_STATUS, conditions: ASSET_CONDITION, assetStatuses: ASSET_STATUS };
  }

  private canApprove(user: AccessContext) {
    return user.isSuperAdmin || user.permissions.includes('asset.transaction.approve');
  }

  /** Quyền duyệt chung + (nếu sổ có danh sách người duyệt riêng) phải thuộc danh sách đó */
  private async canApproveBook(user: AccessContext, bookId: number | null) {
    if (!this.canApprove(user)) return false;
    try {
      await this.assetsService.books.assertRole(user, bookId, 'DUYET');
      return true;
    } catch {
      return false;
    }
  }

  /** Số chứng từ đang chờ chính người dùng này duyệt (đúng sổ, không tính chứng từ do họ lập). */
  async countMyApprovals(user: AccessContext): Promise<number> {
    if (!this.canApprove(user)) return 0;
    const rows = await this.db.db
      .select({ bookId: assetTransactions.bookId, total: sql<number>`count(*)::int` })
      .from(assetTransactions)
      .where(and(eq(assetTransactions.status, 'CHO_DUYET'), this.scope(user), user.isSuperAdmin ? undefined : sql`${assetTransactions.createdBy} is distinct from ${user.id}`))
      .groupBy(assetTransactions.bookId);
    const allowed = await Promise.all(rows.map((row) => this.canApproveBook(user, row.bookId)));
    return rows.reduce((sum, row, index) => sum + (allowed[index] ? row.total : 0), 0);
  }

  /* ------------------------------------------------------------ Danh sách / chi tiết */
  private scope(user: AccessContext): SQL | undefined {
    if (this.assetsService.canSeeAll(user)) return undefined;
    const ids = this.assetsService.scopeDeptIds(user);
    const conds: SQL[] = [eq(assetTransactions.createdBy, user.id)];
    if (ids.length) conds.push(inArray(assetTransactions.fromDepartmentId, ids), inArray(assetTransactions.toDepartmentId, ids));
    return or(...conds) as SQL;
  }

  async list(query: TxListQuery, user: AccessContext) {
    const fromD = alias(departments, 'fd');
    const toD = alias(departments, 'td');
    const creator = alias(users, 'cu');
    const approver = alias(users, 'au');
    const w: SQL[] = [];
    const s = this.scope(user);
    if (s) w.push(s);
    if (query.type) w.push(inArray(assetTransactions.type, String(query.type).split(',') as never[]));
    if (query.status) w.push(inArray(assetTransactions.status, String(query.status).split(',')));
    if (query.dateFrom) w.push(gte(assetTransactions.txDate, query.dateFrom));
    if (query.dateTo) w.push(lte(assetTransactions.txDate, query.dateTo));
    if (query.mine === true || query.mine === 'true') w.push(eq(assetTransactions.createdBy, user.id));
    if (query.bookId) w.push(eq(assetTransactions.bookId, Number(query.bookId)));
    if (query.assetId) w.push(sql`${assetTransactions.id} in (select transaction_id from ${assetTransactionItems} where asset_id = ${Number(query.assetId)})`);
    if (query.q?.trim()) {
      const like = `%${query.q.trim()}%`;
      w.push(
        or(
          ilike(assetTransactions.code, like),
          ilike(assetTransactions.reason, like),
          ilike(assetTransactions.decisionNo, like),
          sql`${assetTransactions.id} in (select i.transaction_id from ${assetTransactionItems} i join ${assets} a on a.id = i.asset_id where a.code ilike ${like} or a.name ilike ${like})`,
        ) as SQL,
      );
    }
    const where = w.length ? and(...w) : undefined;
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(query.pageSize) || 20));
    const [{ total } = { total: 0 }] = await this.db.db.select({ total: sql<number>`count(*)::int` }).from(assetTransactions).where(where);
    const rows = await this.db.db
      .select({
        id: assetTransactions.id,
        code: assetTransactions.code,
        type: assetTransactions.type,
        txDate: assetTransactions.txDate,
        status: assetTransactions.status,
        reason: assetTransactions.reason,
        decisionNo: assetTransactions.decisionNo,
        amount: assetTransactions.amount,
        bookId: assetTransactions.bookId,
        bookName: assetBooks.shortName,
        fromDepartmentName: fromD.name,
        toDepartmentName: toD.name,
        createdByName: creator.fullName,
        createdBy: assetTransactions.createdBy,
        approvedByName: approver.fullName,
        approvedAt: assetTransactions.approvedAt,
        createdAt: assetTransactions.createdAt,
        itemCount: sql<number>`(select count(*)::int from ${assetTransactionItems} i where i.transaction_id = ${assetTransactions.id})`,
        preview: sql<string>`(select string_agg(a.code, ', ' order by a.code) from (select a.code from ${assetTransactionItems} i join ${assets} a on a.id = i.asset_id where i.transaction_id = ${assetTransactions.id} limit 3) a)`,
      })
      .from(assetTransactions)
      .leftJoin(fromD, eq(fromD.id, assetTransactions.fromDepartmentId))
      .leftJoin(toD, eq(toD.id, assetTransactions.toDepartmentId))
      .leftJoin(creator, eq(creator.id, assetTransactions.createdBy))
      .leftJoin(approver, eq(approver.id, assetTransactions.approvedBy))
      .leftJoin(assetBooks, eq(assetBooks.id, assetTransactions.bookId))
      .where(where)
      .orderBy(desc(assetTransactions.txDate), desc(assetTransactions.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [counts] = await this.db.db
      .select({
        pending: sql<number>`count(*) filter (where ${assetTransactions.status} = 'CHO_DUYET')::int`,
        draft: sql<number>`count(*) filter (where ${assetTransactions.status} = 'NHAP')::int`,
      })
      .from(assetTransactions)
      .where(s);
    return { ...buildPage(rows.map((r) => ({ ...r, typeLabel: TX_TYPES[r.type]?.label ?? r.type })), total, page, pageSize), counts };
  }

  async detail(id: number, user: AccessContext) {
    const fromD = alias(departments, 'fd');
    const toD = alias(departments, 'td');
    const creator = alias(users, 'cu');
    const approver = alias(users, 'au');
    const custodian = alias(users, 'tc');
    const [t] = await this.db.db
      .select({
        tx: assetTransactions,
        fromDepartmentName: fromD.name,
        toDepartmentName: toD.name,
        toLocationName: assetLocations.name,
        toCustodianFullName: custodian.fullName,
        supplierName: assetSuppliers.name,
        createdByName: creator.fullName,
        approvedByName: approver.fullName,
      })
      .from(assetTransactions)
      .leftJoin(fromD, eq(fromD.id, assetTransactions.fromDepartmentId))
      .leftJoin(toD, eq(toD.id, assetTransactions.toDepartmentId))
      .leftJoin(assetLocations, eq(assetLocations.id, assetTransactions.toLocationId))
      .leftJoin(custodian, eq(custodian.id, assetTransactions.toCustodianId))
      .leftJoin(assetSuppliers, eq(assetSuppliers.id, assetTransactions.supplierId))
      .leftJoin(creator, eq(creator.id, assetTransactions.createdBy))
      .leftJoin(approver, eq(approver.id, assetTransactions.approvedBy))
      .where(eq(assetTransactions.id, id));
    if (!t) throw new NotFoundException('Không tìm thấy chứng từ');
    const s = this.scope(user);
    if (s) {
      const [ok] = await this.db.db.select({ id: assetTransactions.id }).from(assetTransactions).where(and(eq(assetTransactions.id, id), s));
      if (!ok) throw new ForbiddenException('Chứng từ không thuộc phạm vi của bạn');
    }
    const d = alias(departments, 'ad');
    const items = await this.db.db
      .select({
        id: assetTransactionItems.id,
        assetId: assetTransactionItems.assetId,
        amount: assetTransactionItems.amount,
        condition: assetTransactionItems.condition,
        note: assetTransactionItems.note,
        before: assetTransactionItems.before,
        after: assetTransactionItems.after,
        code: assets.code,
        name: assets.name,
        model: assets.model,
        serialNumber: assets.serialNumber,
        unit: assets.unit,
        status: assets.status,
        originalCost: assets.originalCost,
        bookValue: sql<number>`greatest(0, ${assets.originalCost} - ${assets.accumulatedDepreciation})::float8`,
        departmentName: d.name,
        custodianName: assets.custodianName,
      })
      .from(assetTransactionItems)
      .innerJoin(assets, eq(assets.id, assetTransactionItems.assetId))
      .leftJoin(d, eq(d.id, assets.departmentId))
      .where(eq(assetTransactionItems.transactionId, id))
      .orderBy(asc(assets.code));
    const meta = TX_TYPES[t.tx.type];
    const isOwner = t.tx.createdBy === user.id;
    const canApprove = await this.canApproveBook(user, t.tx.bookId);
    const book = t.tx.bookId ? await this.assetsService.books.get(t.tx.bookId).catch(() => null) : null;
    return {
      ...t.tx,
      fromDepartmentName: t.fromDepartmentName,
      toDepartmentName: t.toDepartmentName,
      toLocationName: t.toLocationName,
      toCustodianFullName: t.toCustodianFullName,
      supplierName: t.supplierName,
      createdByName: t.createdByName,
      approvedByName: t.approvedByName,
      typeLabel: meta?.label ?? t.tx.type,
      typeMeta: meta,
      bookName: book?.name ?? null,
      bookCode: book?.code ?? null,
      items,
      can: {
        edit: ['NHAP', 'TU_CHOI'].includes(t.tx.status) && (isOwner || canApprove),
        submit: ['NHAP', 'TU_CHOI'].includes(t.tx.status) && (isOwner || canApprove),
        // Khớp quy tắc máy chủ: người lập không tự duyệt chứng từ của mình.
        approve: ['CHO_DUYET', 'NHAP'].includes(t.tx.status) && canApprove && (!isOwner || user.isSuperAdmin),
        reject: t.tx.status === 'CHO_DUYET' && canApprove,
        cancel: ['NHAP', 'CHO_DUYET', 'TU_CHOI'].includes(t.tx.status) && (isOwner || canApprove),
        cancelApproved: t.tx.status === 'DA_DUYET' && t.tx.type !== 'GHI_TANG' && canApprove,
      },
    };
  }

  /* ------------------------------------------------------------ Lập / sửa */
  private cleanHeader(body: Record<string, unknown>) {
    const h: Record<string, unknown> = {};
    for (const k of HEADER_FIELDS) {
      if (!(k in body)) continue;
      const v = body[k];
      if (k.endsWith('Id')) h[k] = v === null || v === '' || !(Number(v) > 0) ? null : Math.trunc(Number(v));
      else h[k] = String(v ?? '').trim();
    }
    if ('txDate' in h && h.txDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(h.txDate))) throw new BadRequestException('Ngày chứng từ không hợp lệ');
    return h;
  }

  private cleanItems(raw: unknown): ItemInput[] {
    const arr = Array.isArray(raw) ? raw : [];
    const seen = new Set<number>();
    const out: ItemInput[] = [];
    for (const r of arr as Record<string, unknown>[]) {
      const assetId = Math.trunc(Number(r?.assetId));
      if (!(assetId > 0) || seen.has(assetId)) continue;
      seen.add(assetId);
      const amount = Number(r.amount ?? 0);
      if (!Number.isFinite(amount) || amount < 0) throw new BadRequestException('Số tiền trên dòng chứng từ không hợp lệ');
      const condition = String(r.condition ?? '').trim();
      if (condition && !(condition in ASSET_CONDITION)) throw new BadRequestException('Tình trạng không hợp lệ');
      out.push({ assetId, amount: Math.round(amount * 100) / 100, condition, note: String(r.note ?? '').trim() });
    }
    if (!out.length) throw new BadRequestException('Chứng từ chưa có tài sản nào');
    if (out.length > 2000) throw new BadRequestException('Tối đa 2000 tài sản / chứng từ');
    return out;
  }

  /** Kiểm tra tài sản: tồn tại, trong phạm vi, trạng thái hợp lệ, không nằm trong chứng từ chờ duyệt khác */
  private async validateItems(executor: Executor, type: string, items: ItemInput[], user: AccessContext, exceptTxId?: number, lock = false) {
    const meta = TX_TYPES[type];
    const ids = items.map((i) => i.assetId);
    const q = executor.select().from(assets).where(and(inArray(assets.id, ids), sql`${assets.deletedAt} is null`));
    const rows: AssetRow[] = lock ? await q.for('update') : await q;
    const map = new Map(rows.map((r) => [r.id, r]));
    const errors: string[] = [];
    for (const i of items) {
      const a = map.get(i.assetId);
      if (!a) {
        errors.push(`Tài sản #${i.assetId} không tồn tại`);
        continue;
      }
      try {
        await this.assetsService.ensureInScope(user, a, executor);
      } catch (e) {
        errors.push((e as Error).message);
        continue;
      }
      if (!meta.allowed.includes(a.status)) {
        errors.push(`${a.code}: đang "${ASSET_STATUS[a.status]?.label ?? a.status}" — không lập được chứng từ ${meta.label}`);
      }
      if (type === 'DANH_GIA_LAI' && !(Number(i.amount) > 0)) errors.push(`${a.code}: chưa nhập nguyên giá mới`);
      if (type === 'DANH_GIA_LAI' && Number(i.amount) < Number(a.accumulatedDepreciation)) {
        errors.push(`${a.code}: nguyên giá mới nhỏ hơn hao mòn luỹ kế (${a.accumulatedDepreciation.toLocaleString('vi-VN')})`);
      }
    }
    const busy = await executor
      .select({ code: assetTransactions.code, assetCode: assets.code })
      .from(assetTransactionItems)
      .innerJoin(assetTransactions, eq(assetTransactions.id, assetTransactionItems.transactionId))
      .innerJoin(assets, eq(assets.id, assetTransactionItems.assetId))
      .where(and(inArray(assetTransactionItems.assetId, ids), eq(assetTransactions.status, 'CHO_DUYET'), exceptTxId ? ne(assetTransactions.id, exceptTxId) : undefined));
    for (const b of busy) errors.push(`${b.assetCode}: đang nằm trong chứng từ ${b.code} chờ duyệt`);
    // Một chứng từ chỉ thuộc một sổ; loại chứng từ phải được dùng trong sổ đó
    const bookIds = [...new Set(rows.map((r) => r.bookId ?? 0))];
    if (bookIds.length > 1) errors.push('Các tài sản thuộc nhiều sổ quản lý khác nhau — hãy lập chứng từ riêng cho từng sổ');
    else if (bookIds[0]) {
      const [book] = await executor.select().from(assetBooks).where(eq(assetBooks.id, bookIds[0]));
      if (book && book.txTypes.length && !book.txTypes.includes(type)) errors.push(`Sổ "${book.name}" không dùng chứng từ ${meta.label}`);
    }
    if (errors.length) throw new BadRequestException(errors.slice(0, 12).join(' · ') + (errors.length > 12 ? ` · … (${errors.length} lỗi)` : ''));
    return map;
  }

  private bookOf(map: Map<number, AssetRow>) {
    return [...map.values()][0]?.bookId ?? null;
  }

  private validateHeader(type: string, h: Record<string, unknown>) {
    const meta = TX_TYPES[type];
    if (meta.needsTarget && !h.toDepartmentId && !h.toLocationId && !h.toCustodianId && !h.toCustodianName) {
      throw new BadRequestException(`Chứng từ ${meta.label} cần chọn khoa/phòng, vị trí hoặc người nhận`);
    }
  }

  private async nextTxCode(tx: Executor, type: string, date: string) {
    const head = `${TX_TYPES[type].short}-${date.slice(0, 4)}${date.slice(5, 7)}-`;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('asset_tx_code'), hashtext(${head}))`);
    const [r] = await tx
      .execute<{ n: number }>(sql`select coalesce(max(nullif(regexp_replace(substr(code, ${head.length + 1}), '\\D', '', 'g'), '')::int), 0) as n from ${assetTransactions} where code like ${head + '%'}`)
      .then((x) => x.rows);
    return `${head}${String(Number(r?.n ?? 0) + 1).padStart(3, '0')}`;
  }

  async create(body: Record<string, unknown>, user: AccessContext) {
    const requestKey = typeof body.requestKey === 'string' && body.requestKey.trim() ? body.requestKey.trim().slice(0, 128) : null;
    if (requestKey) {
      const [existing] = await this.db.db.select({ id: assetTransactions.id }).from(assetTransactions).where(eq(assetTransactions.requestKey, requestKey));
      if (existing) return this.detail(existing.id, user);
    }
    const type = String(body.type ?? '');
    if (!TX_TYPES[type]) throw new BadRequestException('Loại chứng từ không hợp lệ');
    const h = this.cleanHeader(body);
    h.txDate = h.txDate || todayISO();
    this.validateHeader(type, h);
    const items = this.cleanItems(body.items);
    const map = await this.validateItems(this.db.db, type, items, user);
    const bookId = this.bookOf(map);
    await this.assetsService.books.assertRole(user, bookId, 'QUAN_LY');
    const deptSet = new Set([...map.values()].map((a) => a.departmentId ?? 0));
    const id = await this.db.db.transaction(async (tx) => {
      const code = await this.nextTxCode(tx, type, String(h.txDate));
      const [row] = await tx
        .insert(assetTransactions)
        .values({
          ...(h as object),
          code,
          type: type as never,
          txDate: String(h.txDate),
          status: 'NHAP',
          bookId,
          fromDepartmentId: deptSet.size === 1 ? [...deptSet][0] || null : null,
          amount: items.reduce((s, i) => s + Number(i.amount ?? 0), 0),
          createdBy: user.id,
          requestKey,
        })
        .returning({ id: assetTransactions.id });
      await tx.insert(assetTransactionItems).values(items.map((i) => ({ transactionId: row.id, assetId: i.assetId, amount: i.amount ?? 0, condition: i.condition ?? '', note: i.note ?? '' })));
      return row.id;
    });
    if (body.approveNow && user.isSuperAdmin) return this.approve(id, user);
    // Người lập không được tự duyệt: chuyển sang gửi duyệt thay vì báo lỗi sau khi chứng từ đã tạo xong.
    if (body.submit || body.approveNow) return this.submit(id, user);
    return this.detail(id, user);
  }

  private async loadForAction(id: number, user: AccessContext, allowed: string[], needOwnerOrApprover = true) {
    const [t] = await this.db.db.select().from(assetTransactions).where(eq(assetTransactions.id, id));
    if (!t) throw new NotFoundException('Không tìm thấy chứng từ');
    if (!allowed.includes(t.status)) throw new ConflictException(`Chứng từ đang ở trạng thái "${TX_STATUS[t.status]?.label ?? t.status}" — không thực hiện được thao tác này`);
    if (needOwnerOrApprover && t.createdBy !== user.id && !(await this.canApproveBook(user, t.bookId))) throw new ForbiddenException('Chỉ người lập hoặc người duyệt mới thao tác được chứng từ này');
    return t;
  }

  async update(id: number, body: Record<string, unknown>, user: AccessContext) {
    const t = await this.loadForAction(id, user, ['NHAP', 'TU_CHOI']);
    const h = this.cleanHeader(body);
    const merged = { ...t, ...h } as Record<string, unknown>;
    this.validateHeader(t.type, merged);
    const items = 'items' in body ? this.cleanItems(body.items) : null;
    let fromDepartmentId = t.fromDepartmentId;
    let bookId = t.bookId;
    if (items) {
      const map = await this.validateItems(this.db.db, t.type, items, user, id);
      const deptSet = new Set([...map.values()].map((a) => a.departmentId ?? 0));
      fromDepartmentId = deptSet.size === 1 ? [...deptSet][0] || null : null;
      bookId = this.bookOf(map);
      try {
        await this.assetsService.books.assertRole(user, bookId, 'QUAN_LY');
      } catch (e) {
        // Người duyệt sửa chứng từ chờ duyệt của sổ mình duyệt: đủ vai trò DUYET,
        // không đòi thêm vai trò quản lý sổ (nút Sửa hiện theo can.edit của máy chủ).
        if (!(await this.canApproveBook(user, bookId))) throw e;
      }
    }
    await this.db.db.transaction(async (tx) => {
      // Khoá và xem lại trạng thái: chứng từ có thể vừa được gửi duyệt/duyệt ở máy khác.
      const [current] = await tx.select({ status: assetTransactions.status }).from(assetTransactions).where(eq(assetTransactions.id, id)).for('update');
      if (!current || !['NHAP', 'TU_CHOI'].includes(current.status)) throw new ConflictException('Chứng từ vừa thay đổi trạng thái — tải lại trang');
      await tx
        .update(assetTransactions)
        .set({
          ...(h as object),
          fromDepartmentId,
          bookId,
          ...(items ? { amount: items.reduce((s, i) => s + Number(i.amount ?? 0), 0) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(assetTransactions.id, id));
      if (items) {
        await tx.delete(assetTransactionItems).where(eq(assetTransactionItems.transactionId, id));
        await tx.insert(assetTransactionItems).values(items.map((i) => ({ transactionId: id, assetId: i.assetId, amount: i.amount ?? 0, condition: i.condition ?? '', note: i.note ?? '' })));
      }
    });
    return this.detail(id, user);
  }

  async submit(id: number, user: AccessContext) {
    const t = await this.loadForAction(id, user, ['NHAP', 'TU_CHOI']);
    const items = await this.db.db.select().from(assetTransactionItems).where(eq(assetTransactionItems.transactionId, id));
    await this.validateItems(this.db.db, t.type, items.map((i) => ({ assetId: i.assetId, amount: i.amount })), user, id);
    const submitted = await this.db.db.update(assetTransactions).set({ status: 'CHO_DUYET', submittedAt: new Date(), rejectReason: '', updatedAt: new Date() }).where(and(eq(assetTransactions.id, id), inArray(assetTransactions.status, ['NHAP','TU_CHOI']))).returning({id: assetTransactions.id}); if (!submitted.length) throw new ConflictException('Chứng từ đã thay đổi trạng thái');
    await this.notifyApprovers(t.id, t.code, TX_TYPES[t.type].label, user, t.bookId);
    this.pingChanged('transaction.submitted', { id, code: t.code });
    return this.detail(id, user);
  }

  async reject(id: number, reason: string, user: AccessContext) {
    if (!this.canApprove(user)) throw new ForbiddenException('Bạn không có quyền duyệt chứng từ tài sản');
    const t = await this.loadForAction(id, user, ['CHO_DUYET'], false);
    await this.assetsService.books.assertRole(user, t.bookId, 'DUYET');
    const why = String(reason ?? '').trim();
    if (!why) throw new BadRequestException('Hãy nhập lý do từ chối');
    const rejected = await this.db.db.update(assetTransactions).set({ status: 'TU_CHOI', rejectReason: why, approvedBy: user.id, approvedAt: new Date(), updatedAt: new Date() }).where(and(eq(assetTransactions.id, id), eq(assetTransactions.status,'CHO_DUYET'))).returning({id: assetTransactions.id}); if (!rejected.length) throw new ConflictException('Chứng từ đã thay đổi trạng thái');
    if (t.createdBy && t.createdBy !== user.id) {
      await this.db.db.insert(notifications).values({
        userId: t.createdBy, title: `Chứng từ ${t.code} bị từ chối`, body: `${user.fullName}: ${why}`, level: 'WARNING',
        link: `/tai-san/nghiep-vu/${id}`, module: 'ASSET', entityId: String(id),
      });
      this.realtime.publish({ topic: 'notification', type: 'new', userIds: [t.createdBy] });
    }
    this.pingChanged('transaction.rejected', { id, code: t.code });
    return this.detail(id, user);
  }

  async cancel(id: number, user: AccessContext) {
    const t = await this.loadForAction(id, user, ['NHAP', 'CHO_DUYET', 'TU_CHOI']);
    const cancelled = await this.db.db.update(assetTransactions).set({ status: 'DA_HUY', updatedAt: new Date() }).where(and(eq(assetTransactions.id, id), inArray(assetTransactions.status, ['NHAP','CHO_DUYET','TU_CHOI']))).returning({id: assetTransactions.id}); if (!cancelled.length) throw new ConflictException('Chứng từ đã thay đổi trạng thái');
    this.pingChanged('transaction.cancelled', { id, code: t.code });
    return this.detail(id, user);
  }

  /**
   * Huỷ chứng từ ĐÃ DUYỆT (hoàn tác nghiệp vụ đã áp dụng vào tài sản).
   *
   * Chỉ dùng khi lỡ duyệt sai — sau khi huỷ, tài sản mới được phép xoá hoặc lập chứng từ khác.
   * Nguyên tắc an toàn:
   * - Chỉ chứng từ ĐÃ DUYỆT (chưa huỷ) và không phải Ghi tăng (Ghi tăng chỉ bổ sung hồ sơ, không khoá xoá).
   * - Phải là người duyệt sổ (hoặc Super Admin) — không cho người lập tự huỷ chứng từ đã duyệt.
   * - Mỗi tài sản phải là chứng từ áp dụng GẦN NHẤT còn hiệu lực: nếu phía sau còn chứng từ đã duyệt khác thì
   *   phải huỷ chứng từ đó trước (tránh khôi phục đè lên thay đổi mới hơn).
   * - Khôi phục bằng ảnh chụp `before` đã lưu lúc duyệt, không đoán lại giá trị.
   * - Chặn nếu tài sản đã phát sinh nghỉ/khấu hao sau mốc chứng từ (không tự ý đảo số khấu hao).
   */
  async cancelApproved(id: number, user: AccessContext, reason: string) {
    if (!this.canApprove(user)) throw new ForbiddenException('Bạn không có quyền huỷ chứng từ đã duyệt');
    const why = String(reason ?? '').trim();
    if (!why) throw new BadRequestException('Hãy nhập lý do huỷ chứng từ đã duyệt');
    const [cur] = await this.db.db.select().from(assetTransactions).where(eq(assetTransactions.id, id));
    if (!cur) throw new NotFoundException('Không tìm thấy chứng từ');
    if (cur.status !== 'DA_DUYET') throw new ConflictException(`Chứng từ đang "${TX_STATUS[cur.status]?.label ?? cur.status}" — chỉ huỷ được chứng từ đã duyệt`);
    if (cur.type === 'GHI_TANG') throw new ConflictException('Chứng từ Ghi tăng đã duyệt không huỷ được; hãy sửa trực tiếp hồ sơ tài sản');
    await this.assetsService.books.assertRole(user, cur.bookId, 'DUYET', this.db.db);

    await this.db.db.transaction(async (tx) => {
      const [t] = await tx.select().from(assetTransactions).where(eq(assetTransactions.id, id)).for('update');
      if (!t || t.status !== 'DA_DUYET') throw new ConflictException('Chứng từ vừa được thay đổi bởi người khác — tải lại trang');
      const items = await tx.select().from(assetTransactionItems).where(eq(assetTransactionItems.transactionId, id));
      for (const item of items) {
        const [a] = await tx.select().from(assets).where(eq(assets.id, item.assetId)).for('update');
        if (!a) continue;
        // Phải là chứng từ đã duyệt GẦN NHẤT của tài sản (so theo ngày chứng từ, rồi id).
        const [later] = await tx
          .select({ code: assetTransactions.code, txDate: assetTransactions.txDate })
          .from(assetTransactionItems)
          .innerJoin(assetTransactions, eq(assetTransactions.id, assetTransactionItems.transactionId))
          .where(and(
            eq(assetTransactionItems.assetId, item.assetId),
            eq(assetTransactions.status, 'DA_DUYET'),
            ne(assetTransactions.id, id),
            or(
              sql`${assetTransactions.txDate} > ${t.txDate}`,
              and(eq(assetTransactions.txDate, t.txDate), sql`${assetTransactions.id} > ${id}`),
            ),
          ))
          .limit(1);
        if (later) throw new ConflictException(`Tài sản "${a.code}" còn chứng từ đã duyệt sau đó (${later.code}) — hãy huỷ chứng từ ${later.code} trước`);
        // Không tự đảo số khấu hao đã chốt sau mốc chứng từ.
        const [dep] = await tx.execute<{ period: string }>(sql`
          select r.period from ${assetDepreciationRuns} r
          where r.status = 'DA_CHOT'
            -- Kỳ là '2026-12' hoặc '2026': so cùng độ dài để kỳ CHỨA ngày chứng từ cũng bị chặn.
            and r.period >= left(${t.txDate}::text, length(r.period))
            and r.created_at >= coalesce(${t.approvedAt?.toISOString() ?? null}::timestamptz, r.created_at)
            and exists(select 1 from ${assetDepreciationLines} l where l.run_id = r.id and l.asset_id = ${item.assetId})
          order by r.period limit 1`).then((r) => r.rows);
        if (dep) throw new ConflictException(`Tài sản "${a.code}" đã chốt khấu hao kỳ ${dep.period} sau ngày chứng từ (${t.txDate}) — hãy huỷ kỳ khấu hao đó trước`);
        // Khôi phục đúng ảnh chụp trước khi duyệt.
        const patch = (item.before ?? {}) as Record<string, unknown>;
        const applied = (item.after ?? {}) as Record<string, unknown>;
        const restore: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(patch)) {
          const same = JSON.stringify((a as Record<string, unknown>)[k] ?? null) === JSON.stringify(applied[k] ?? null);
          if (k === 'attributes') {
            // Chỉ hoàn tác cờ nội bộ do chứng từ ghi (_…); trường riêng người dùng nhập sau đó được giữ.
            const attrs: Record<string, unknown> = { ...((a.attributes ?? {}) as Record<string, unknown>) };
            for (const key of Object.keys(attrs)) if (key.startsWith('_')) delete attrs[key];
            for (const [key, value] of Object.entries((v ?? {}) as Record<string, unknown>)) if (key.startsWith('_')) attrs[key] = value;
            restore[k] = attrs;
          } else if (same || !(k in applied)) {
            restore[k] = v ?? null;
          } else if (KEY_STATE_FIELDS.has(k)) {
            throw new ConflictException(`Tài sản "${a.code}" đã được thay đổi sau khi duyệt chứng từ này — không tự hoàn tác để tránh ghi đè. Hãy lập chứng từ điều chỉnh mới.`);
          }
        }
        if (!Object.keys(restore).length) continue;
        const next = { ...a, ...restore } as AssetRow;
        await tx.update(assets).set({ ...restore, searchText: this.assetsService.buildSearch(next), updatedBy: user.id, updatedAt: new Date(), rowVersion: sql`${assets.rowVersion} + 1` } as never).where(eq(assets.id, a.id));
        await this.assetsService.addEvent(tx, a.id, 'TRANSACTION_CANCEL', `Huỷ chứng từ đã duyệt ${t.code} — hoàn tác ${TX_TYPES[t.type]?.label ?? t.type}`, { reason: why, restored: restore }, user, t.id);
      }
      await syncRunningInventories(tx, { assetIds: items.map((i) => i.assetId), by: user.fullName });
      await tx.update(assetTransactions).set({
        status: 'DA_HUY', updatedAt: new Date(),
        note: `${t.note}${t.note ? ' · ' : ''}Huỷ chứng từ đã duyệt bởi ${user.fullName}: ${why}`.slice(0, 2000),
      }).where(eq(assetTransactions.id, id));
    });
    if (cur.createdBy && cur.createdBy !== user.id) {
      await this.db.db.insert(notifications).values({
        userId: cur.createdBy, title: `Chứng từ ${cur.code} đã bị huỷ`, body: `${user.fullName}: ${why}`, level: 'WARNING',
        link: `/tai-san/nghiep-vu/${id}`, module: 'ASSET', entityId: String(id),
      });
      this.realtime.publish({ topic: 'notification', type: 'new', userIds: [cur.createdBy] });
    }
    this.pingChanged('transaction.cancelled', { id, code: cur.code });
    return this.detail(id, user);
  }

  /* ------------------------------------------------------------ Duyệt & áp dụng */
  async approve(id: number, user: AccessContext) {
    if (!this.canApprove(user)) throw new ForbiddenException('Bạn không có quyền duyệt chứng từ tài sản');
    const result = await this.db.db.transaction(async (tx) => {
      const [t] = await tx.select().from(assetTransactions).where(eq(assetTransactions.id, id)).for('update');
      if (!t) throw new NotFoundException('Không tìm thấy chứng từ');
      if (t.createdBy === user.id && !user.isSuperAdmin) throw new ForbiddenException('Người lập chứng từ không được tự duyệt');
      if (!['CHO_DUYET', 'NHAP'].includes(t.status)) throw new ConflictException(`Chứng từ đang "${TX_STATUS[t.status]?.label}" — không duyệt được`);
      await this.assetsService.books.assertRole(user, t.bookId, 'DUYET', tx);
      const items = await tx.select().from(assetTransactionItems).where(eq(assetTransactionItems.transactionId, id));
      const map = await this.validateItems(tx, t.type, items.map((i) => ({ assetId: i.assetId, amount: i.amount })), user, id, true);
      let custodianName = t.toCustodianName;
      if (t.toCustodianId && !custodianName) {
        const [u] = await tx.select({ fullName: users.fullName }).from(users).where(eq(users.id, t.toCustodianId));
        custodianName = u?.fullName ?? '';
      }
      const [toDept] = t.toDepartmentId ? await tx.select({ name: departments.name }).from(departments).where(eq(departments.id, t.toDepartmentId)) : [];
      for (const item of items) {
        const a = map.get(item.assetId)!;
        assertAssetCanReceiveLifecycleTransaction(a, t.code);
        const patch = this.effect(t, item, a, custodianName);
        const before: Record<string, unknown> = {};
        for (const k of Object.keys(patch)) before[k] = (a as Record<string, unknown>)[k] ?? null;
        const next = { ...a, ...patch } as AssetRow;
        await tx
          .update(assets)
          // Tăng phiên bản để người đang mở form sửa tài sản này không ghi đè kết quả duyệt.
          .set({ ...(patch as object), searchText: this.assetsService.buildSearch(next), updatedBy: user.id, updatedAt: new Date(), rowVersion: sql`${assets.rowVersion} + 1` })
          .where(eq(assets.id, a.id));
        await tx.update(assetTransactionItems).set({ before, after: patch }).where(eq(assetTransactionItems.id, item.id));
        const title = `${TX_TYPES[t.type].label} — ${t.code}${toDept?.name && ['CAP_PHAT', 'DIEU_CHUYEN', 'GHI_TANG'].includes(t.type) ? ` → ${toDept.name}` : ''}`;
        await this.assetsService.addEvent(tx, a.id, t.type, title, { before, after: patch, amount: item.amount, note: item.note, reason: t.reason }, user, t.id);
      }
      await syncRunningInventories(tx, { assetIds: items.map((i) => i.assetId), by: user.fullName });
      await tx.update(assetTransactions).set({ status: 'DA_DUYET', approvedBy: user.id, approvedAt: new Date(), submittedAt: t.submittedAt ?? new Date(), updatedAt: new Date() }).where(eq(assetTransactions.id, id));
      return t;
    });
    if (result.createdBy && result.createdBy !== user.id) {
      await this.db.db.insert(notifications).values({
        userId: result.createdBy, title: `Chứng từ ${result.code} đã được duyệt`, body: `${TX_TYPES[result.type].label} — ${user.fullName} đã duyệt.`, level: 'SUCCESS',
        link: `/tai-san/nghiep-vu/${id}`, module: 'ASSET', entityId: String(id),
      });
      this.realtime.publish({ topic: 'notification', type: 'new', userIds: [result.createdBy] });
    }
    this.pingChanged('transaction.approved', { id, code: result.code, txType: result.type }, undefined);
    return this.detail(id, user);
  }

  /** Thay đổi áp dụng lên một tài sản khi duyệt */
  private effect(t: typeof assetTransactions.$inferSelect, item: typeof assetTransactionItems.$inferSelect, a: AssetRow, custodianName: string): Partial<AssetRow> {
    const date = t.txDate;
    const cond = (item.condition || '') as string;
    const target = (): Partial<AssetRow> => {
      const p: Partial<AssetRow> = {};
      if (t.toDepartmentId) p.departmentId = t.toDepartmentId;
      if (t.toLocationId) p.locationId = t.toLocationId;
      if (t.toCustodianId || custodianName) {
        p.custodianId = t.toCustodianId ?? null;
        p.custodianName = custodianName;
      } else if (t.toDepartmentId && t.toDepartmentId !== a.departmentId) {
        // Đổi khoa mà không chỉ định người giữ → bỏ người giữ cũ
        p.custodianId = null;
        p.custodianName = '';
      }
      return p;
    };
    switch (t.type) {
      case 'GHI_TANG': {
        const p: Partial<AssetRow> = { acquisitionDate: a.acquisitionDate ?? date, ...target() };
        if (t.supplierId) p.supplierId = t.supplierId;
        if (t.toDepartmentId) {
          p.status = 'DANG_SU_DUNG';
          p.inUseDate = a.inUseDate ?? date;
        }
        return p;
      }
      case 'CAP_PHAT':
        return { status: 'DANG_SU_DUNG', inUseDate: a.inUseDate ?? date, depreciationStartDate: a.depreciationStartDate ?? a.inUseDate ?? date, ...target(), ...(cond ? { condition: cond } : {}) };
      case 'DIEU_CHUYEN':
        return { ...target(), ...(cond ? { condition: cond } : {}) };
      case 'THU_HOI':
        return { status: 'TRONG_KHO', departmentId: null, custodianId: null, custodianName: '', locationId: t.toLocationId ?? null, ...(cond ? { condition: cond } : {}) };
      case 'BAO_HONG':
        return { status: 'HONG', condition: cond || 'HONG' };
      case 'SUA_CHUA':
        return { status: 'DANG_SUA_CHUA', attributes: { ...(a.attributes ?? {}), _statusBeforeRepair: a.status === 'DANG_SUA_CHUA' ? 'DANG_SU_DUNG' : a.status } };
      case 'HOAN_THANH_SUA': {
        const prev = String((a.attributes ?? {})._statusBeforeRepair ?? '');
        const back = a.departmentId ? 'DANG_SU_DUNG' : prev === 'TRONG_KHO' || !a.departmentId ? 'TRONG_KHO' : 'DANG_SU_DUNG';
        const attrs = { ...(a.attributes ?? {}) };
        delete attrs._statusBeforeRepair;
        return {
          status: cond === 'HONG' ? 'HONG' : back,
          condition: cond || 'TOT',
          attributes: attrs,
          lastMaintenanceDate: date,
          ...(a.maintenanceIntervalMonths > 0 ? { nextMaintenanceDate: addMonthsISO(date, a.maintenanceIntervalMonths) } : {}),
        };
      }
      case 'BAO_DUONG':
        return {
          lastMaintenanceDate: date,
          nextMaintenanceDate: a.maintenanceIntervalMonths > 0 ? addMonthsISO(date, a.maintenanceIntervalMonths) : a.nextMaintenanceDate,
          ...(cond ? { condition: cond } : {}),
        };
      case 'KIEM_DINH':
        return {
          lastCalibrationDate: date,
          nextCalibrationDate: a.calibrationIntervalMonths > 0 ? addMonthsISO(date, a.calibrationIntervalMonths) : addMonthsISO(date, 12),
          ...(cond ? { condition: cond } : {}),
        };
      case 'DANH_GIA_LAI':
        return { originalCost: Number(item.amount) };
      case 'DE_NGHI_THANH_LY':
        return { status: 'CHO_THANH_LY', ...(cond ? { condition: cond } : {}) };
      case 'THANH_LY':
        return { status: 'DA_THANH_LY', custodianId: null, custodianName: '' };
      case 'BAO_MAT':
        return { status: 'MAT' };
      case 'NANG_CAP':
        return {
          ...(Number(item.amount) > 0 ? { originalCost: Number(a.originalCost) + Number(item.amount) } : {}),
          ...(item.note ? { specifications: [a.specifications, `[${date}] Nâng cấp: ${item.note}`].filter(Boolean).join('\n') } : {}),
          ...(cond ? { condition: cond } : {}),
        };
      case 'NIEM_CAT':
        return {
          status: 'NIEM_CAT',
          attributes: { ...(a.attributes ?? {}), _statusBeforeStorage: a.status },
          ...(t.toLocationId ? { locationId: t.toLocationId } : {}),
          ...(cond ? { condition: cond } : {}),
        };
      case 'MO_NIEM_CAT': {
        const attrs = { ...(a.attributes ?? {}) };
        delete attrs._statusBeforeStorage;
        const tgt = target();
        return { status: t.toDepartmentId || a.departmentId ? 'DANG_SU_DUNG' : 'TRONG_KHO', attributes: attrs, ...tgt, ...(cond ? { condition: cond } : {}) };
      }
      default:
        return {};
    }
  }

  private async notifyApprovers(txId: number, code: string, typeLabel: string, actor: AccessContext, bookId: number | null = null) {
    try {
      // Sổ có người duyệt riêng → chỉ báo cho họ
      const own = bookId
        ? await this.db.db.select({ userId: assetBookMembers.userId }).from(assetBookMembers).where(and(eq(assetBookMembers.bookId, bookId), eq(assetBookMembers.role, 'DUYET')))
        : [];
      const rows = own.length ? own : await this.db.db
        .selectDistinct({ userId: userRoles.userId })
        .from(permissions)
        .innerJoin(rolePermissions, eq(rolePermissions.permissionId, permissions.id))
        .innerJoin(userRoles, eq(userRoles.roleId, rolePermissions.roleId))
        .innerJoin(users, eq(users.id, userRoles.userId))
        .where(and(eq(permissions.code, 'asset.transaction.approve'), eq(users.active, true), sql`${users.deletedAt} is null`));
      const targets = rows.map((r) => r.userId).filter((u) => u !== actor.id);
      if (!targets.length) return;
      await this.db.db.insert(notifications).values(
        targets.map((userId) => ({
          userId, title: `Chứng từ tài sản chờ duyệt: ${code}`, body: `${typeLabel} — lập bởi ${actor.fullName}.`, level: 'INFO',
          link: `/tai-san/nghiep-vu/${txId}`, module: 'ASSET', entityId: String(txId),
        })),
      );
      this.realtime.publish({ topic: 'notification', type: 'new', userIds: targets });
    } catch (e) {
      this.logger.warn(`Không gửi được thông báo duyệt: ${(e as Error).message}`);
    }
  }
}
