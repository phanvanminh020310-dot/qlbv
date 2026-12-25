/**
 * Đồng bộ danh mục tài sản → đợt kiểm kê ĐANG CHẠY.
 *
 * Nguyên tắc: không tin rằng mọi chỗ sửa tài sản đều nhớ báo cho kiểm kê. Hàm này luôn SO hai bên rồi sửa
 * phần lệch, nên dù tài sản đổi bằng đường nào (sửa hồ sơ, chứng từ, nhập Excel, nghiệm thu, bản cũ chưa có
 * đồng bộ, lệnh SQL) thì lần chạy kế tiếp đợt kiểm kê cũng về đúng. Gọi ở hai nơi:
 *  - ngay trong giao dịch vừa đổi tài sản (truyền assetIds) → thấy liền;
 *  - khi mở đợt kiểm kê và trước khi khoá sổ (không truyền assetIds) → vá mọi phần còn sót.
 *
 * Không xoá dòng nào: tài sản bị xoá/ra khỏi phạm vi được đánh dấu và loại khỏi số liệu, bằng chứng đếm vẫn còn.
 * Đợt đã khoá sổ (chờ duyệt, hoàn tất, huỷ) giữ nguyên số liệu.
 */
import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../db/db.service';
import { assetCategories, assetInventories, assetInventoryItems, assetLocations, assets, type InventoryScope } from '../../db/schema';
import { ACTIVE_STATUSES } from './asset-constants';

type Item = typeof assetInventoryItems.$inferSelect;

export const SYNC_ADDED = 'BO_SUNG';
export const SYNC_DELETED = 'DA_XOA';
export const SYNC_OUT_OF_SCOPE = 'NGOAI_PHAM_VI';
/** Dòng không còn tính vào số liệu, danh sách, khoá sổ */
export const EXCLUDED_SYNC = [SYNC_DELETED, SYNC_OUT_OF_SCOPE] as const;
/** Điều kiện "dòng còn hiệu lực"; alias = tên bảng trong câu SQL viết tay */
export const activeItem = (alias = 'asset_inventory_items'): SQL => sql.raw(`${alias}.sync_state not in ('${SYNC_DELETED}','${SYNC_OUT_OF_SCOPE}')`);

/** Đối chiếu sổ sách ↔ thực tế cho một dòng kiểm kê */
export function inventoryResultOf(it: Pick<Item, 'expected' | 'assetId' | 'checkState' | 'actualDepartmentId' | 'bookDepartmentId' | 'actualLocationId' | 'bookLocationId' | 'actualCondition' | 'bookCondition'>): string {
  if (!it.expected) return it.assetId ? 'THUA' : 'KHONG_RO';
  if (it.checkState === 'CHUA_KIEM') return '';
  if (it.checkState === 'KHONG_THAY') return 'THIEU';
  if ((it.actualDepartmentId ?? null) !== (it.bookDepartmentId ?? null)) return 'SAI_VI_TRI';
  if (it.actualLocationId && it.bookLocationId && it.actualLocationId !== it.bookLocationId) return 'SAI_VI_TRI';
  if (it.actualCondition && it.bookCondition && it.actualCondition !== it.bookCondition) return 'SAI_TINH_TRANG';
  return 'KHOP';
}

const intArr = (ids: number[]) => sql`array[${sql.join(ids.map((i) => sql`${i}`), sql`, `)}]::int[]`;

/** Phạm vi đợt → điều kiện trên bảng assets (dùng chung cho chốt sổ và đồng bộ, để hai bên không lệch) */
export function inventoryScopeWhere(scope: InventoryScope): SQL[] {
  const w: SQL[] = [isNull(assets.deletedAt), inArray(assets.status, ACTIVE_STATUSES as never[])];
  if (scope.bookIds?.length) w.push(inArray(assets.bookId, scope.bookIds));
  const depts = scope.departmentIds ?? [];
  if (depts.length) w.push((scope.includeStore ? or(inArray(assets.departmentId, depts), isNull(assets.departmentId)) : inArray(assets.departmentId, depts)) as SQL);
  else if (scope.includeStore === false) w.push(sql`${assets.departmentId} is not null`);
  if (scope.locationIds?.length) {
    w.push(sql`${assets.locationId} in (select l.id from ${assetLocations} l join ${assetLocations} p on l.path like p.path || '%' where p.id = any(${intArr(scope.locationIds)}))`);
  }
  if (scope.categoryIds?.length) {
    w.push(sql`${assets.categoryId} in (select c.id from ${assetCategories} c join ${assetCategories} p on c.path like p.path || '%' where p.id = any(${intArr(scope.categoryIds)}))`);
  }
  if (scope.groups?.length) w.push(sql`${assets.categoryId} in (select id from ${assetCategories} where group_code in (${sql.join(scope.groups.map((g) => sql`${g}`), sql`, `)}))`);
  return w;
}

export interface InventorySyncOptions {
  assetIds?: number[];
  inventoryId?: number;
  /** Người gây ra thay đổi; bỏ trống = hệ thống tự đối chiếu */
  by?: string;
  /** Thay đổi vừa ghi của một hồ sơ (để lưu lịch sử sửa, kể cả khi chỉ đổi tên/serial) */
  touched?: { assetId: number; before: Record<string, unknown>; changes: Record<string, { from: unknown; to: unknown }> };
}

/** Trả về số dòng kiểm kê đã thêm/cập nhật */
export async function syncRunningInventories(tx: Executor, opts: InventorySyncOptions = {}): Promise<number> {
  if (opts.assetIds && !opts.assetIds.length) return 0;
  // Khoá chia sẻ: đợt không thể bị khoá sổ giữa lúc đang đồng bộ.
  const invs = await tx.select().from(assetInventories)
    .where(and(eq(assetInventories.status, 'DANG_KIEM_KE'), opts.inventoryId ? eq(assetInventories.id, opts.inventoryId) : undefined))
    .orderBy(assetInventories.id).for('share');
  const by = opts.by || 'Hệ thống tự đối chiếu';
  const onlyAssets = opts.assetIds ? inArray(assets.id, opts.assetIds) : undefined;
  let changed = 0;
  for (const inv of invs) {
    const inScope = sql<boolean>`coalesce((${and(...inventoryScopeWhere(inv.scope ?? {}))}), false)`;
    const bookValue = sql`greatest(0, ${assets.originalCost} - ${assets.accumulatedDepreciation})`;
    const i = assetInventoryItems;
    const rows = await tx
      .select({ item: i, asset: assets, matches: inScope })
      .from(i).innerJoin(assets, eq(assets.id, i.assetId))
      .where(and(eq(i.inventoryId, inv.id), onlyAssets, or(
        opts.touched ? eq(assets.id, opts.touched.assetId) : undefined,
        sql`(${assets.deletedAt} is not null and ${i.syncState} <> ${SYNC_DELETED})`,
        and(isNull(assets.deletedAt), or(
          eq(i.syncState, SYNC_DELETED),
          sql`${i.bookDepartmentId} is distinct from ${assets.departmentId}`,
          sql`${i.bookLocationId} is distinct from ${assets.locationId}`,
          sql`${i.bookCustodianName} <> coalesce(${assets.custodianName}, '')`,
          sql`${i.bookStatus} <> ${assets.status}`,
          sql`${i.bookCondition} <> coalesce(${assets.condition}, '')`,
          sql`${i.bookCost} <> ${assets.originalCost}`,
          sql`${i.bookValue} <> ${bookValue}`,
          sql`(${inScope} and (not ${i.expected} or ${i.syncState} = ${SYNC_OUT_OF_SCOPE}))`,
          sql`(not ${inScope} and ${i.expected} and ${i.checkState} = 'CHUA_KIEM' and ${i.syncState} <> ${SYNC_OUT_OF_SCOPE})`,
        )),
      )))
      .orderBy(i.id).for('update', { of: i });
    for (const { item, asset: a, matches } of rows) {
      const snap = (item.snapshot ?? {}) as Record<string, unknown>;
      const touched = opts.touched?.assetId === a.id ? opts.touched : undefined;
      // Số liệu lúc chốt sổ: ghi một lần ở thay đổi đầu tiên, các lần sau không ghi đè.
      const snapshot: Record<string, unknown> = snap.book ? { ...snap } : {
        ...snap,
        book: {
          code: touched?.before.code ?? a.code.replace(/~DEL\d+$/, ''), name: touched?.before.name ?? a.name,
          departmentId: item.bookDepartmentId, locationId: item.bookLocationId, custodianName: item.bookCustodianName,
          status: item.bookStatus, condition: item.bookCondition, cost: Number(item.bookCost), value: Number(item.bookValue),
        },
      };
      if (a.deletedAt) {
        await tx.update(i).set({
          syncState: SYNC_DELETED, syncAt: new Date(), syncByName: by, syncNote: 'Hồ sơ tài sản đã bị xoá trong đợt kiểm kê',
          scannedCode: item.scannedCode || a.code.replace(/~DEL\d+$/, ''),
          snapshot: { ...snapshot, deletedDuringInventory: true, stateBefore: item.syncState },
        }).where(eq(i.id, item.id));
        changed++;
        continue;
      }
      const book = bookFieldsOf(a);
      const diff: Record<string, { from: unknown; to: unknown }> = {};
      for (const [k, v] of Object.entries(book)) {
        const old = (item as Record<string, unknown>)[k];
        if ((typeof v === 'number' && old != null ? Number(old) !== v : (old ?? null) !== v)) diff[k] = { from: old ?? null, to: v };
      }
      const fields = touched ? Object.fromEntries(Object.entries(touched.changes).map(([k, v]) => [k, { from: v.from ?? null, to: v.to ?? null }])) : diff;
      if (Object.keys(fields).length) {
        const history = Array.isArray(snap.changes) ? (snap.changes as unknown[]) : [];
        snapshot.changes = [...history, { at: new Date().toISOString(), by, fields }].slice(-20);
      }
      const merged: Item = { ...item, ...book } as Item;
      // Đã đếm khớp rồi mới điều chuyển/báo hỏng hợp lệ: thực tế đi theo sổ, không biến thành "sai vị trí" giả.
      if (item.checkState === 'CO' && item.expected) {
        if ((item.actualDepartmentId ?? null) === (item.bookDepartmentId ?? null)) merged.actualDepartmentId = book.bookDepartmentId;
        if ((item.actualLocationId ?? null) === (item.bookLocationId ?? null)) merged.actualLocationId = book.bookLocationId;
        if (item.actualCondition === item.bookCondition) merged.actualCondition = book.bookCondition;
      }
      if (matches) merged.expected = true;
      const excluded = !matches && item.expected && item.checkState === 'CHUA_KIEM';
      const restored = (EXCLUDED_SYNC as readonly string[]).includes(item.syncState);
      const syncState = excluded ? SYNC_OUT_OF_SCOPE
        : restored || (matches && !item.expected) ? (snap.addedDuringInventory || !item.expected ? SYNC_ADDED : '')
        : item.syncState;
      await tx.update(i).set({
        ...book, expected: merged.expected, actualDepartmentId: merged.actualDepartmentId, actualLocationId: merged.actualLocationId, actualCondition: merged.actualCondition,
        result: inventoryResultOf(merged), snapshot, syncState, syncAt: new Date(), syncByName: by,
        syncNote: excluded ? 'Hồ sơ đã sửa trong đợt và ra khỏi phạm vi kiểm kê — không tính vào số liệu'
          : matches ? 'Hồ sơ đã sửa trong đợt — thông tin cập nhật theo hồ sơ hiện tại, giá trị chốt sổ giữ để đối chiếu'
          : 'Hồ sơ đã sửa trong đợt và hiện nằm ngoài phạm vi đợt — dòng vẫn giữ để đối chiếu',
      }).where(eq(i.id, item.id));
      changed++;
    }
    // Tài sản thuộc phạm vi mà chưa có trong đợt.
    const missing = await tx.select().from(assets).where(and(
      ...inventoryScopeWhere(inv.scope ?? {}), onlyAssets,
      sql`not exists (select 1 from asset_inventory_items x where x.inventory_id = ${inv.id} and x.asset_id = "assets"."id")`,
    ));
    for (let k = 0; k < missing.length; k += 500) {
      const added = await tx.insert(i).values(missing.slice(k, k + 500).map((a) => ({
        inventoryId: inv.id, assetId: a.id, expected: true, ...bookFieldsOf(a),
        syncState: SYNC_ADDED, syncAt: new Date(), syncByName: by,
        syncNote: opts.touched ? 'Bổ sung trong đợt: sửa hồ sơ đưa tài sản vào phạm vi kiểm kê' : 'Bổ sung trong đợt: tài sản thêm mới sau khi chốt sổ',
        snapshot: { code: a.code, name: a.name, addedDuringInventory: true },
      }))).onConflictDoNothing().returning({ id: i.id });
      changed += added.length;
    }
  }
  return changed;
}

function bookFieldsOf(a: typeof assets.$inferSelect) {
  return {
    bookDepartmentId: a.departmentId ?? null,
    bookLocationId: a.locationId ?? null,
    bookCustodianName: a.custodianName ?? '',
    bookStatus: String(a.status),
    bookCondition: String(a.condition ?? ''),
    bookCost: Number(a.originalCost ?? 0),
    bookValue: Math.max(0, Number(a.originalCost ?? 0) - Number(a.accumulatedDepreciation ?? 0)),
  };
}
