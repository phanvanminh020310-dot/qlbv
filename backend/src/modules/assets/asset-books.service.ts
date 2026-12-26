/**
 * SỔ QUẢN LÝ TÀI SẢN — một phân hệ, nhiều sổ (CNTT, Dược – TBYT, tài sản chung, sau này Hậu cần, Doanh trại…).
 *
 * Mỗi sổ: tiền tố mã, trường riêng (cột thật hoặc attributes), trường chuẩn ẩn, loại chứng từ dùng,
 * khoa/phòng quản lý và thành viên riêng:
 *   QUAN_LY → lập hồ sơ, chứng từ, nhập Excel trong sổ · DUYET → duyệt chứng từ của sổ · XEM → xem toàn sổ.
 * Sổ chưa khai báo thành viên: chỉ quyền xem toàn viện hoặc khoa quản lý sổ mới quản lý/duyệt được —
 * không còn mặc định ai có quyền tài sản cũng thao tác được mọi sổ.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { scopedDepartmentIds, type AccessContext } from '../../common/types/access-context';
import { DbService, type Executor } from '../../db/db.service';
import { assetBookMembers, assetBooks, assetCategories, assetEvents, assets, departments, users, type AssetBookField } from '../../db/schema';
import { normalizeKey } from '../users/user-import.parser';
import { BOOK_COLUMN_FIELDS, BOOK_HIDEABLE_FIELDS, BOOK_ROLE, TX_TYPES } from './asset-constants';
import { AssetInventorySyncService } from './asset-inventory-sync.service';

export type AssetBook = typeof assetBooks.$inferSelect;
const FIELD_TYPES = ['text', 'number', 'date', 'select', 'bool', 'textarea'];

/** Làm sạch cấu hình trường riêng của sổ */
export function cleanBookFields(raw: unknown): AssetBookField[] {
  const arr = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: AssetBookField[] = [];
  for (const f of arr as Record<string, unknown>[]) {
    const key = String(f?.key ?? '').trim().replace(/[^A-Za-z0-9_]/g, '');
    const label = String(f?.label ?? '').trim();
    if (!key || !label || seen.has(key) || key.startsWith('_')) continue;
    seen.add(key);
    const type = (FIELD_TYPES.includes(String(f.type)) ? String(f.type) : 'text') as AssetBookField['type'];
    const field: AssetBookField = { key, label, type };
    const options = (Array.isArray(f.options) ? f.options : String(f.options ?? '').split(/[\n;]/)).map((o) => String(o).trim()).filter(Boolean);
    if (type === 'select') field.options = [...new Set(options)];
    if (f.required) field.required = true;
    if (f.section) field.section = String(f.section).trim();
    if (f.showInList) field.showInList = true;
    const aliases = (Array.isArray(f.importAliases) ? f.importAliases : String(f.importAliases ?? '').split(',')).map((a) => normalizeKey(String(a))).filter(Boolean);
    if (aliases.length) field.importAliases = [...new Set(aliases)];
    out.push(field);
  }
  return out;
}

/** Giá trị trường riêng → (cột thật | attributes) đã kiểm tra kiểu */
export function applyBookFieldValue(field: AssetBookField, raw: unknown): unknown {
  if (raw === null || raw === undefined || String(raw).trim() === '') return field.key === 'qualityGrade' ? null : '';
  const s = String(raw).trim();
  if (field.key === 'qualityGrade') {
    const n = Number(s.replace(/^cấp\s*/i, ''));
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new BadRequestException(`${field.label}: phải là số nguyên 1–5`);
    return n;
  }
  switch (field.type) {
    case 'number': {
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n)) throw new BadRequestException(`${field.label}: "${s}" không phải số`);
      return n;
    }
    case 'bool':
      return ['1', 'true', 'x', 'có', 'co', 'yes'].includes(s.toLowerCase());
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new BadRequestException(`${field.label}: ngày không hợp lệ (${s})`);
      return s;
    case 'select': {
      const hit = field.options?.find((o) => normalizeKey(o) === normalizeKey(s));
      return hit ?? s; // giữ giá trị lạ (dữ liệu cũ) thay vì chặn
    }
    default:
      return s;
  }
}

@Injectable()
export class AssetBooksService {
  private readonly invSync: AssetInventorySyncService;
  constructor(private readonly db: DbService, invSync?: AssetInventorySyncService) {
    this.invSync = invSync ?? new AssetInventorySyncService(db);
  }

  meta() {
    return { roles: BOOK_ROLE, hideable: BOOK_HIDEABLE_FIELDS, columnFields: BOOK_COLUMN_FIELDS, fieldTypes: FIELD_TYPES, txTypes: Object.fromEntries(Object.entries(TX_TYPES).map(([k, v]) => [k, v.label])) };
  }

  /* ------------------------------------------------------------ Đọc */
  async list(user: AccessContext, activeOnly = false) {
    const [books, members, counts] = await Promise.all([
      this.db.db.select().from(assetBooks).where(activeOnly ? eq(assetBooks.active, true) : undefined).orderBy(asc(assetBooks.sortOrder), asc(assetBooks.id)),
      this.db.db
        .select({ bookId: assetBookMembers.bookId, userId: assetBookMembers.userId, role: assetBookMembers.role, fullName: users.fullName, username: users.username })
        .from(assetBookMembers)
        .innerJoin(users, eq(users.id, assetBookMembers.userId))
        .orderBy(asc(users.fullName)),
      this.db.db
        .select({ bookId: assets.bookId, total: sql<number>`count(*)::int`, cost: sql<number>`coalesce(sum(${assets.originalCost}),0)::float8` })
        .from(assets)
        .where(sql`${assets.deletedAt} is null`)
        .groupBy(assets.bookId),
    ]);
    const canSeeAll = user.isSuperAdmin || user.permissions.includes('asset.view-all');
    const myDeptIds = new Set(scopedDepartmentIds(user));
    const visibleBooks = canSeeAll ? books : books.filter((b) =>
      members.some((m) => m.bookId === b.id && m.userId === user.id)
      || (b.managingDepartmentId !== null && myDeptIds.has(b.managingDepartmentId)));
    const deptIds = visibleBooks.map((b) => b.managingDepartmentId).filter((x): x is number => !!x);
    const depts = deptIds.length ? await this.db.db.select({ id: departments.id, name: departments.name }).from(departments).where(inArray(departments.id, deptIds)) : [];
    return visibleBooks.map((b) => {
      const m = members.filter((x) => x.bookId === b.id);
      const c = counts.find((x) => x.bookId === b.id);
      return {
        ...b,
        managingDepartmentName: depts.find((d) => d.id === b.managingDepartmentId)?.name ?? null,
        members: m,
        assetCount: c?.total ?? 0,
        assetCost: c?.cost ?? 0,
        myRoles: m.filter((x) => x.userId === user.id).map((x) => x.role),
        can: { manage: this.allows(user, 'QUAN_LY', m, b), approve: this.allows(user, 'DUYET', m, b) },
      };
    });
  }

  async get(id: number, executor: Executor = this.db.db): Promise<AssetBook> {
    const [b] = await executor.select().from(assetBooks).where(eq(assetBooks.id, id));
    if (!b) throw new NotFoundException('Không tìm thấy sổ quản lý');
    return b;
  }

  /** Tìm sổ theo id, mã hoặc tên (nhập Excel) */
  async resolve(ref: unknown, executor: Executor = this.db.db): Promise<AssetBook | null> {
    const s = String(ref ?? '').trim();
    if (!s) return null;
    const all = await executor.select().from(assetBooks);
    if (/^\d+$/.test(s)) return all.find((b) => b.id === Number(s)) ?? null;
    const k = normalizeKey(s);
    return all.find((b) => [b.code, b.name, b.shortName].some((x) => x && normalizeKey(x) === k)) ?? null;
  }

  /** Sổ mặc định khi không chỉ định: sổ của loại tài sản → sổ CHUNG → sổ đầu tiên */
  async defaultBookId(executor: Executor, categoryId?: number | null): Promise<number> {
    if (categoryId) {
      const [c] = await executor.select({ bookId: assetCategories.bookId }).from(assetCategories).where(eq(assetCategories.id, categoryId));
      if (c?.bookId) return c.bookId;
    }
    const rows = await executor.select({ id: assetBooks.id, code: assetBooks.code }).from(assetBooks).orderBy(asc(assetBooks.sortOrder), asc(assetBooks.id));
    const id = rows.find((r) => r.code.toUpperCase() === 'CHUNG')?.id ?? rows[0]?.id;
    if (!id) throw new BadRequestException('Chưa khai báo sổ quản lý tài sản nào');
    return id;
  }

  /* ------------------------------------------------------------ Quyền theo sổ */
  private allows(user: AccessContext, role: 'QUAN_LY' | 'DUYET', members: { userId: number; role: string }[], book?: { managingDepartmentId: number | null }) {
    if (user.isSuperAdmin) return true;
    if (members.some((m) => m.role === role && m.userId === user.id)) return true;
    // Sổ đã khai báo thành viên vai trò này: chỉ thành viên đó thao tác được,
    // kể cả người có quyền xem toàn viện (xem được không đồng nghĩa quản lý được).
    const ofRole = members.filter((m) => m.role === role);
    if (ofRole.length) return false;
    if (user.permissions.includes('asset.view-all')) return true;
    // Sổ chưa khai báo thành viên vai trò này: khoa quản lý sổ được thao tác,
    // người ngoài khoa không còn mặc định quản lý/duyệt được mọi sổ.
    if (book?.managingDepartmentId) {
      const myDeptIds = new Set(scopedDepartmentIds(user));
      return myDeptIds.has(book.managingDepartmentId);
    }
    return false;
  }

  async members(bookId: number, executor: Executor = this.db.db) {
    return executor.select({ userId: assetBookMembers.userId, role: assetBookMembers.role }).from(assetBookMembers).where(eq(assetBookMembers.bookId, bookId));
  }

  /** Chặn khi sổ có danh sách người quản lý/duyệt riêng mà người dùng không thuộc danh sách */
  async assertRole(user: AccessContext, bookId: number | null | undefined, role: 'QUAN_LY' | 'DUYET', executor: Executor = this.db.db) {
    if (!bookId || user.isSuperAdmin) return;
    const m = await this.members(bookId, executor);
    const book = await this.get(bookId, executor);
    if (this.allows(user, role, m, book)) return;
    throw new ForbiddenException(
      role === 'DUYET' ? `Chỉ người duyệt của "${book.name}" mới duyệt được chứng từ của sổ này` : `Bạn không thuộc danh sách quản lý "${book.name}" — không thêm/sửa được tài sản, chứng từ của sổ này`,
    );
  }

  /* ------------------------------------------------------------ Thêm / sửa */
  private clean(body: Record<string, unknown>, partial: boolean) {
    const out: Record<string, unknown> = {};
    for (const k of ['code', 'name', 'shortName', 'codePrefix', 'description', 'note']) if (k in body) out[k] = String(body[k] ?? '').trim();
    if ('code' in out) out.code = String(out.code).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if ('codePrefix' in out) out.codePrefix = String(out.codePrefix).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if ('managingDepartmentId' in body) out.managingDepartmentId = Number(body.managingDepartmentId) > 0 ? Math.trunc(Number(body.managingDepartmentId)) : null;
    if ('sortOrder' in body) out.sortOrder = Math.trunc(Number(body.sortOrder) || 0);
    if ('active' in body) out.active = body.active === true || body.active === 'true';
    if ('fields' in body) out.fields = cleanBookFields(body.fields);
    if ('hiddenFields' in body) out.hiddenFields = (Array.isArray(body.hiddenFields) ? body.hiddenFields : []).map(String).filter((k) => k in BOOK_HIDEABLE_FIELDS);
    if ('txTypes' in body) out.txTypes = (Array.isArray(body.txTypes) ? body.txTypes : []).map(String).filter((k) => k in TX_TYPES);
    if ('options' in body) out.options = body.options && typeof body.options === 'object' && !Array.isArray(body.options) ? body.options : {};
    if (!partial && (!out.code || !out.name)) throw new BadRequestException('Sổ quản lý cần có mã và tên');
    if (partial && 'code' in out && !out.code) throw new BadRequestException('Mã sổ không được để trống');
    if (partial && 'name' in out && !out.name) throw new BadRequestException('Tên sổ không được để trống');
    return out;
  }

  async create(body: Record<string, unknown>) {
    const data = this.clean(body, false);
    const [dup] = await this.db.db.select({ id: assetBooks.id }).from(assetBooks).where(sql`lower(${assetBooks.code}) = lower(${String(data.code)})`);
    if (dup) throw new ConflictException(`Mã sổ "${String(data.code)}" đã tồn tại`);
    const [row] = await this.db.db.insert(assetBooks).values(data as typeof assetBooks.$inferInsert).returning();
    if (Array.isArray(body.members)) await this.setMembers(row.id, body.members);
    return row;
  }

  async update(id: number, body: Record<string, unknown>) {
    const cur = await this.get(id);
    const data = this.clean(body, true);
    if (data.code && String(data.code).toLowerCase() !== cur.code.toLowerCase()) {
      const [dup] = await this.db.db.select({ id: assetBooks.id }).from(assetBooks).where(sql`lower(${assetBooks.code}) = lower(${String(data.code)})`);
      if (dup) throw new ConflictException(`Mã sổ "${String(data.code)}" đã tồn tại`);
    }
    if (Object.keys(data).length) await this.db.db.update(assetBooks).set({ ...data, updatedAt: new Date() }).where(eq(assetBooks.id, id));
    if (Array.isArray(body.members)) await this.setMembers(id, body.members);
    return this.get(id);
  }

  async setMembers(bookId: number, raw: unknown[]) {
    const list = (raw as Record<string, unknown>[])
      .map((m) => ({ userId: Math.trunc(Number(m?.userId)), role: String(m?.role ?? '') }))
      .filter((m) => m.userId > 0 && m.role in BOOK_ROLE);
    const uniq = [...new Map(list.map((m) => [`${m.userId}:${m.role}`, m])).values()];
    if (uniq.length) {
      const found = await this.db.db.select({ id: users.id }).from(users).where(inArray(users.id, uniq.map((m) => m.userId)));
      const ok = new Set(found.map((u) => u.id));
      const bad = uniq.filter((m) => !ok.has(m.userId));
      if (bad.length) throw new BadRequestException(`Người dùng #${bad[0].userId} không tồn tại`);
    }
    await this.db.db.transaction(async (tx) => {
      await tx.delete(assetBookMembers).where(eq(assetBookMembers.bookId, bookId));
      if (uniq.length) await tx.insert(assetBookMembers).values(uniq.map((m) => ({ bookId, ...m })));
    });
    return { count: uniq.length };
  }

  async remove(id: number) {
    const cur = await this.get(id);
    const [{ n } = { n: 0 }] = await this.db.db.select({ n: sql<number>`count(*)::int` }).from(assets).where(eq(assets.bookId, id));
    if (n > 0) throw new ConflictException(`Sổ "${cur.name}" đang có ${n} tài sản — chỉ có thể ngừng sử dụng, không xoá được`);
    await this.db.db.update(assetCategories).set({ bookId: null }).where(eq(assetCategories.bookId, id));
    await this.db.db.delete(assetBooks).where(eq(assetBooks.id, id));
    return { id };
  }

  /**
   * Chuẩn hoá mã tài sản kiểu cũ (DS-<hash>-n do sổ DSMay sinh) sang mã hệ thống của sổ (vd CNTT-MT-000123).
   * Mã cũ được giữ trong "Mã vạch riêng" nếu ô này đang trống → tem đã in vẫn quét ra đúng tài sản.
   * Bỏ qua tài sản đã phát sinh chứng từ được duyệt.
   */
  async recodeLegacy(bookId: number, dryRun: boolean, user: AccessContext, nextCode: (tx: Executor, bookPrefix: string, catPrefix: string, count: number) => Promise<string[]>) {
    const book = await this.get(bookId);
    const rows = await this.db.db
      .select({ id: assets.id, code: assets.code, barcode: assets.barcode, catPrefix: assetCategories.codePrefix })
      .from(assets)
      .leftJoin(assetCategories, eq(assetCategories.id, assets.categoryId))
      .where(and(eq(assets.bookId, bookId), sql`${assets.deletedAt} is null`, sql`${assets.code} ~ '^DS-[0-9A-Fa-f]{6,}-[0-9]+$'`))
      .orderBy(asc(assets.id));
    const busy = new Set(
      (
        await this.db.db.execute<{ id: number }>(sql`select distinct i.asset_id as id from asset_transaction_items i join asset_transactions t on t.id = i.transaction_id
          where t.status = 'DA_DUYET' and t.type <> 'GHI_TANG'`)
      ).rows.map((r) => Number(r.id)),
    );
    const todo = rows.filter((r) => !busy.has(r.id));
    if (dryRun) return { dryRun: true, total: rows.length, recode: todo.length, skipped: rows.length - todo.length, sample: todo.slice(0, 5).map((r) => r.code) };
    let done = 0;
    await this.db.db.transaction(async (tx) => {
      for (const r of todo) {
        const [code] = await nextCode(tx, book.codePrefix, r.catPrefix ?? '', 1);
        await tx.update(assets).set({ code, barcode: r.barcode || r.code, updatedBy: user.id, updatedAt: new Date() }).where(eq(assets.id, r.id));
        await tx.insert(assetEvents).values({ assetId: r.id, eventType: 'UPDATED', title: `Chuẩn hoá mã: ${r.code} → ${code}`, detail: { changes: { code: { from: r.code, to: code } } }, userId: user.id, userName: user.fullName });
        done++;
      }
      // Chuẩn hoá mã: dòng kiểm kê đang chạy cập nhật theo mã mới (snapshot giữ mã chốt sổ)
      await this.invSync.syncAssets(tx, todo.map((r) => r.id), { byName: user.fullName, source: 'chuẩn hoá mã tài sản' });
    });
    return { dryRun: false, total: rows.length, recoded: done, skipped: rows.length - done };
  }
}
