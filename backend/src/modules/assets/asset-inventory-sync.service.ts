/**
 * ĐỒNG BỘ CÓ KIỂM SOÁT: DANH SÁCH TÀI SẢN ↔ ĐỢT KIỂM KÊ ĐANG CHẠY (dùng chung mọi đường ghi)
 *
 * Định nghĩa DÒNG HIỆU LỰC của một đợt kiểm kê:
 *  - Dòng hiệu lực = sync_state không thuộc { DA_XOA, NGOAI_PHAM_VI }.
 *  - Mẫu số tiến độ / theo sổ / tiến độ khoa / tổng in chính / Excel / khoá số liệu /
 *    xử lý chênh lệch / duyệt hoàn tất / kiểm kê hàng loạt CHỈ tính dòng hiệu lực.
 *  - Dòng DA_XOA (hồ sơ đã xoá mềm trong đợt) và NGOAI_PHAM_VI (hồ sơ còn nhưng đã ra
 *    khỏi phạm vi đợt: đổi khoa/sổ/loại/vị trí, thanh lý, báo mất…) là dòng "bia mộ"
 *    (tombstone): giữ nguyên trong danh sách + phụ lục bản in + nhãn cảnh báo để đối
 *    chiếu, nhưng không nằm trong bất kỳ mẫu số/tổng chính nào và không biến thành Thiếu.
 *  - Tổng hiệu lực (expected hiệu lực + Thừa còn tồn tại) phải khớp danh sách tài sản
 *    thuộc phạm vi đợt: đối soát (reconcile) bổ sung tài sản thuộc phạm vi chưa có dòng,
 *    nâng dòng Thừa thuộc phạm vi thành dòng theo sổ, đánh dấu dòng đã xoá/ngoài phạm vi.
 *
 * Mọi đường ghi tài sản (thêm/sửa/xoá hồ sơ, chứng từ duyệt/huỷ duyệt, bàn giao nhanh,
 * nhận PO + nghiệm thu, chuẩn hoá mã) gọi syncAssets() trong CÙNG giao dịch.
 * Đối soát toàn đợt chạy tự động khi khởi động (sau deploy/migration) và tự chữa lành
 * khi mở danh sách/chi tiết/khoá số liệu của đợt đang chạy; chạy lại lần hai = 0 thay đổi.
 * Đợt chờ duyệt/hoàn tất/huỷ KHÔNG đồng bộ nữa (số liệu đã khoá).
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
// KHÔNG dùng `import type` cho DbService: Nest cần class lúc chạy để tiêm phụ thuộc.
import { DbService, type Executor, type Tx } from '../../db/db.service';
import {
  assetCategories,
  assetInventories,
  assetInventoryItems,
  assetLocations,
  assets,
  auditLogs,
  type InventoryScope,
} from '../../db/schema';
import { ACTIVE_STATUSES } from './asset-constants';

type Item = typeof assetInventoryItems.$inferSelect;
type Inventory = typeof assetInventories.$inferSelect;
type AssetRow = typeof assets.$inferSelect;

/** Trạng thái đồng bộ khiến dòng KHÔNG còn hiệu lực (giữ làm tombstone đối chiếu) */
export const INVENTORY_TOMBSTONE_STATES = ['DA_XOA', 'NGOAI_PHAM_VI'] as const;
export const isTombstoneState = (s: string | null | undefined) =>
  (INVENTORY_TOMBSTONE_STATES as readonly string[]).includes(String(s ?? ''));

/** Điều kiện SQL: dòng kiểm kê hiệu lực (dùng cho mọi mẫu số/tổng chính) */
export const effectiveItemSql = () =>
  sql`${assetInventoryItems.syncState} not in ('DA_XOA', 'NGOAI_PHAM_VI')`;

export interface InventoryReconcileCounts {
  inventoryId: number;
  code: string;
  /** Dòng expected mà hồ sơ đã xoá mềm → DA_XOA */
  markedDeleted: number;
  /** Dòng expected mà hồ sơ đã ra khỏi phạm vi → NGOAI_PHAM_VI */
  markedOutOfScope: number;
  /** Tài sản thuộc phạm vi chưa có dòng → bổ sung BO_SUNG chưa kiểm */
  added: number;
  /** Dòng Thừa thuộc phạm vi → nâng thành dòng theo sổ */
  promoted: number;
  /** Dòng hiệu lực được làm tươi book* theo hồ sơ hiện tại (snapshot chốt sổ giữ nguyên) */
  refreshed: number;
  /** Tổng số dòng thực sự thay đổi (lần chạy thứ hai phải = 0) */
  changed: number;
  /** Mẫu số hiệu lực sau đối soát (expected hiệu lực) */
  effectiveExpected: number;
  /** Tổng hiệu lực = expected hiệu lực + Thừa còn tồn tại (khớp tài sản thuộc phạm vi) */
  effectiveTotal: number;
  /** Số tài sản thuộc phạm vi đợt theo hồ sơ hiện tại */
  scopeAssets: number;
}

export interface InventorySyncOptions {
  /** Tên người/hệ thống gây thay đổi (ghi vào sync_by_name) */
  byName: string;
  /** Nguồn thay đổi để ghi chú: vd 'chứng từ DC-001', 'bàn giao nhanh', 'nghiệm thu PO' */
  source?: string;
  /** Chi tiết trường đã sửa hồ sơ (đường sửa hồ sơ): ghi lịch sử vào snapshot như trước */
  changes?: Record<string, { from: unknown; to: unknown }>;
  /** Hồ sơ trước khi sửa (để chụp snapshot chốt sổ lần đầu + mã/tên gốc) */
  before?: Record<string, unknown> | null;
}

const intArr = (ids: number[]) => sql`array[${sql.join(ids.map((i) => sql`${i}`), sql`, `)}]::int[]`;

/** Đối chiếu sổ sách ↔ thực tế cho một dòng kiểm kê (dòng tombstone không có kết quả) */
export function inventoryResultOf(
  it: Pick<Item, 'expected' | 'assetId' | 'checkState' | 'actualDepartmentId' | 'bookDepartmentId' | 'actualLocationId' | 'bookLocationId' | 'actualCondition' | 'bookCondition'> &
    Partial<Pick<Item, 'syncState'>>,
): string {
  if (isTombstoneState(it.syncState)) return '';
  if (!it.expected) return it.assetId ? 'THUA' : 'KHONG_RO';
  if (it.checkState === 'CHUA_KIEM') return '';
  if (it.checkState === 'KHONG_THAY') return 'THIEU';
  if ((it.actualDepartmentId ?? null) !== (it.bookDepartmentId ?? null)) return 'SAI_VI_TRI';
  if (it.actualLocationId && it.bookLocationId && it.actualLocationId !== it.bookLocationId) return 'SAI_VI_TRI';
  if (it.actualCondition && it.bookCondition && it.actualCondition !== it.bookCondition) return 'SAI_TINH_TRANG';
  return 'KHOP';
}

@Injectable()
export class AssetInventorySyncService implements OnModuleInit {
  private readonly logger = new Logger(AssetInventorySyncService.name);
  constructor(private readonly db: DbService) {}

  /**
   * Đối soát mọi đợt đang chạy ngay khi khởi động (deploy xong là số liệu khớp hồ sơ,
   * không cần bước tay). Lỗi đối soát không được làm sập API: ghi log rõ để xử lý,
   * đồng thời mở trang kiểm kê/khoá số liệu sẽ đối soát lại (tự chữa lành).
   */
  async onModuleInit() {
    try {
      const all = await this.reconcileRunning('Hệ thống (đối soát khi khởi động)');
      for (const c of all) {
        this.logger.log(
          `Đối soát kiểm kê ${c.code}: hiệu lực ${c.effectiveTotal}/${c.scopeAssets} tài sản thuộc phạm vi ` +
            `(theo sổ hiệu lực ${c.effectiveExpected}); thay đổi ${c.changed} ` +
            `[đã xoá ${c.markedDeleted}, ngoài phạm vi ${c.markedOutOfScope}, bổ sung ${c.added}, nâng thừa ${c.promoted}, làm tươi ${c.refreshed}]`,
        );
      }
      if (!all.length) this.logger.log('Đối soát kiểm kê khi khởi động: không có đợt nào đang chạy');
    } catch (e) {
      this.logger.warn(`Không đối soát được kiểm kê khi khởi động: ${(e as Error).message}`);
    }
  }

  /* ------------------------------------------------------------ Phạm vi */
  /** Tài sản có thuộc phạm vi đợt không (chưa xoá, trạng thái đang theo dõi, sổ/khoa/vị trí/loại/nhóm) */
  async scopeMatches(tx: Executor, scope: InventoryScope, a: Record<string, unknown>): Promise<boolean> {
    if (a.deletedAt || !(ACTIVE_STATUSES as readonly string[]).includes(String(a.status))) return false;
    if (scope.bookIds?.length && !scope.bookIds.includes(Number(a.bookId))) return false;
    const depts = scope.departmentIds ?? [];
    if (depts.length) {
      if (a.departmentId == null ? scope.includeStore === false : !depts.includes(Number(a.departmentId))) return false;
    } else if (scope.includeStore === false && a.departmentId == null) return false;
    if (scope.locationIds?.length) {
      if (!a.locationId) return false;
      const [r] = await tx
        .execute<{ ok: boolean }>(sql`
          select exists(select 1 from ${assetLocations} l join ${assetLocations} p on l.path like p.path || '%'
            where l.id = ${Number(a.locationId)} and p.id in (${sql.join(scope.locationIds.map((x) => sql`${x}`), sql`, `)})) as ok`)
        .then((x) => x.rows);
      if (!r?.ok) return false;
    }
    if (scope.categoryIds?.length || scope.groups?.length) {
      if (!a.categoryId) return false;
      const [cat] = await tx
        .select({ path: assetCategories.path, groupCode: assetCategories.group })
        .from(assetCategories)
        .where(eq(assetCategories.id, Number(a.categoryId)));
      if (!cat) return false;
      if (scope.groups?.length && !scope.groups.includes(cat.groupCode)) return false;
      if (scope.categoryIds?.length) {
        const parents = await tx.select({ path: assetCategories.path }).from(assetCategories).where(inArray(assetCategories.id, scope.categoryIds));
        if (!parents.some((p) => cat.path.startsWith(p.path))) return false;
      }
    }
    return true;
  }

  /** Điều kiện SQL chọn tài sản thuộc phạm vi (cùng quy tắc scopeMatches, dùng cho đối soát hàng loạt) */
  scopeWhere(scope: InventoryScope): SQL[] {
    const w: SQL[] = [isNull(assets.deletedAt), inArray(assets.status, ACTIVE_STATUSES as never[])];
    if (scope.bookIds?.length) w.push(inArray(assets.bookId, scope.bookIds));
    const depts = scope.departmentIds ?? [];
    if (depts.length) w.push((scope.includeStore ? or(inArray(assets.departmentId, depts), isNull(assets.departmentId)) : inArray(assets.departmentId, depts)) as SQL);
    else if (scope.includeStore === false) w.push(sql`${assets.departmentId} is not null`);
    const locs = scope.locationIds ?? [];
    if (locs.length) {
      w.push(sql`${assets.locationId} in (select l.id from ${assetLocations} l join ${assetLocations} p on l.path like p.path || '%' where p.id = any(${intArr(locs)}))`);
    }
    const cats = scope.categoryIds ?? [];
    if (cats.length) {
      w.push(sql`${assets.categoryId} in (select c.id from ${assetCategories} c join ${assetCategories} p on c.path like p.path || '%' where p.id = any(${intArr(cats)}))`);
    }
    if (scope.groups?.length) w.push(sql`${assets.categoryId} in (select id from ${assetCategories} where group_code in (${sql.join(scope.groups.map((g) => sql`${g}`), sql`, `)}))`);
    return w;
  }

  private bookFields(a: Record<string, unknown>) {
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

  private async runningInventories(tx: Executor): Promise<Inventory[]> {
    return tx.select().from(assetInventories).where(eq(assetInventories.status, 'DANG_KIEM_KE'));
  }

  /**
   * Đồng bộ một tài sản vào một đợt đang chạy. Trả về loại thay đổi (null = không đổi,
   * bảo đảm đối soát chạy lại lần hai không ghi gì thêm).
   */
  private async syncOne(
    tx: Executor,
    inv: Inventory,
    asset: AssetRow | null,
    item: Item | undefined,
    opts: InventorySyncOptions,
  ): Promise<'markedDeleted' | 'markedOutOfScope' | 'added' | 'promoted' | 'refreshed' | null> {
    const now = new Date();
    const src = opts.source ? ` (${opts.source})` : '';
    const snapOf = (it: Item, extra: Record<string, unknown> = {}): Record<string, unknown> => {
      const snap = (it.snapshot ?? {}) as Record<string, unknown>;
      const before = opts.before ?? null;
      return {
        ...snap,
        // Ảnh chụp chốt sổ chỉ ghi lần đầu, không ghi đè ở các lần đồng bộ sau
        ...(snap.book
          ? {}
          : {
              book: {
                code: String(before?.code ?? asset?.code ?? it.scannedCode ?? '').replace(/~DEL\d+$/, ''),
                name: String(before?.name ?? asset?.name ?? ''),
                departmentId: it.bookDepartmentId,
                locationId: it.bookLocationId,
                custodianName: it.bookCustodianName,
                status: it.bookStatus,
                condition: it.bookCondition,
                cost: Number(it.bookCost),
                value: Number(it.bookValue),
              },
            }),
        ...extra,
      };
    };
    const withHistory = (it: Item, extra: Record<string, unknown> = {}) => {
      const snap = snapOf(it, extra);
      if (!opts.changes || !Object.keys(opts.changes).length) return snap;
      const history = Array.isArray(snap.changes) ? [...(snap.changes as unknown[])] : [];
      history.push({
        at: now.toISOString(),
        by: opts.byName,
        fields: Object.fromEntries(Object.entries(opts.changes).map(([k, v]) => [k, { from: v.from ?? null, to: v.to ?? null }])),
      });
      return { ...snap, changes: history.slice(-20) };
    };

    // ---- Hồ sơ đã xoá mềm (hoặc đã mất hẳn): dòng thành tombstone DA_XOA, giữ mã gốc
    if (!asset || asset.deletedAt) {
      if (!item) return null;
      if (item.syncState === 'DA_XOA' && item.result === '') return null;
      const originalCode =
        item.scannedCode ||
        String(((item.snapshot ?? {}) as Record<string, unknown>).book ? (((item.snapshot as Record<string, unknown>).book as Record<string, unknown>).code ?? '') : '') ||
        String(asset?.code ?? opts.before?.code ?? '').replace(/~DEL\d+$/, '');
      await tx
        .update(assetInventoryItems)
        .set({
          syncState: 'DA_XOA',
          syncAt: now,
          syncByName: opts.byName,
          syncNote: `Hồ sơ tài sản đã bị xoá trong đợt kiểm kê${src} — dòng giữ để đối chiếu, không tính vào tiến độ/tổng`,
          scannedCode: originalCode,
          result: '',
          snapshot: snapOf(item, { deletedDuringInventory: true }),
        })
        .where(eq(assetInventoryItems.id, item.id));
      return 'markedDeleted';
    }

    const a = asset as unknown as Record<string, unknown>;
    const matches = await this.scopeMatches(tx, inv.scope ?? {}, a);
    const book = this.bookFields(a);

    // ---- Chưa có dòng: thuộc phạm vi thì bổ sung chưa kiểm; ngoài phạm vi thì không vào đợt
    if (!item) {
      if (!matches) return null;
      await tx.insert(assetInventoryItems).values({
        inventoryId: inv.id,
        assetId: asset.id,
        expected: true,
        ...book,
        syncState: 'BO_SUNG',
        syncAt: now,
        syncByName: opts.byName,
        syncNote: `Bổ sung trong đợt: tài sản thuộc phạm vi nhưng chưa có dòng kiểm kê${src}`,
        snapshot: { code: asset.code, name: asset.name, addedDuringInventory: true },
      });
      return 'added';
    }

    const bookChanged =
      item.bookDepartmentId !== book.bookDepartmentId ||
      item.bookLocationId !== book.bookLocationId ||
      item.bookCustodianName !== book.bookCustodianName ||
      item.bookStatus !== book.bookStatus ||
      item.bookCondition !== book.bookCondition ||
      Number(item.bookCost) !== book.bookCost ||
      Number(item.bookValue) !== book.bookValue;

    // ---- Hồ sơ còn nhưng đã ra khỏi phạm vi
    if (!matches) {
      if (!item.expected) {
        // Dòng Thừa ngoài phạm vi là bình thường: chỉ làm tươi book* + kết quả Thừa
        const result = inventoryResultOf({ ...item, ...book, syncState: '' });
        if (!bookChanged && item.result === result && !isTombstoneState(item.syncState)) {
          if (opts.changes && Object.keys(opts.changes).length) {
            await tx
              .update(assetInventoryItems)
              .set({ snapshot: withHistory(item), syncAt: now, syncByName: opts.byName, syncNote: `Hồ sơ đã sửa trong đợt${src} — thông tin cập nhật theo hồ sơ hiện tại, giá trị chốt sổ giữ để đối chiếu` })
              .where(eq(assetInventoryItems.id, item.id));
            return 'refreshed';
          }
          return null;
        }
        await tx
          .update(assetInventoryItems)
          .set({ ...book, result, syncState: '', snapshot: withHistory(item), syncAt: now, syncByName: opts.byName, syncNote: `Hồ sơ đã sửa trong đợt${src} — dòng Thừa cập nhật theo hồ sơ hiện tại` })
          .where(eq(assetInventoryItems.id, item.id));
        return 'refreshed';
      }
      if (item.syncState === 'NGOAI_PHAM_VI' && item.result === '' && !bookChanged) return null;
      await tx
        .update(assetInventoryItems)
        .set({
          ...book,
          syncState: 'NGOAI_PHAM_VI',
          syncAt: now,
          syncByName: opts.byName,
          syncNote: `Hồ sơ đã ra khỏi phạm vi đợt kiểm kê trong đợt${src} — dòng giữ để đối chiếu, không tính vào tiến độ/tổng`,
          result: '',
          snapshot: withHistory(item, { outOfScopeDuringInventory: true }),
        })
        .where(eq(assetInventoryItems.id, item.id));
      return 'markedOutOfScope';
    }

    // ---- Thuộc phạm vi
    if (!item.expected) {
      // Nâng dòng Thừa thuộc phạm vi thành dòng theo sổ (giữ trạng thái đã kiểm thực tế)
      const merged = { ...item, ...book, expected: true, syncState: 'BO_SUNG' };
      await tx
        .update(assetInventoryItems)
        .set({
          ...book,
          expected: true,
          syncState: 'BO_SUNG',
          syncAt: now,
          syncByName: opts.byName,
          syncNote: `Bổ sung trong đợt: tài sản thuộc phạm vi, trước đây quét thấy ngoài sổ nay đưa vào sổ đợt${src}`,
          result: inventoryResultOf(merged),
          snapshot: withHistory(item, { promotedFromExtra: true }),
        })
        .where(eq(assetInventoryItems.id, item.id));
      return 'promoted';
    }

    const wasTombstone = isTombstoneState(item.syncState);
    // Dòng đã kiểm và đã lập chứng từ xử lý chênh lệch (vd báo hỏng tại khoa rồi thu hồi
    // về kho): sổ sách/kết quả tại thời điểm kiểm là bằng chứng lịch sử, không làm tươi
    // theo hồ sơ hiện tại nữa — nếu không, thu hồi xong đối soát sẽ biến "Khác tình trạng"
    // thành "Sai vị trí/Khớp". Hồ sơ xoá/ra khỏi phạm vi vẫn thành tombstone ở trên.
    if (item.resolutionTxId) {
      const hasChanges = !!(opts.changes && Object.keys(opts.changes).length);
      if (!wasTombstone && !hasChanges) return null;
      await tx
        .update(assetInventoryItems)
        .set({
          syncState: wasTombstone ? 'BO_SUNG' : item.syncState,
          snapshot: withHistory(item, wasTombstone ? { returnedToScope: true } : {}),
          syncAt: now,
          syncByName: opts.byName,
          syncNote: wasTombstone
            ? `Bổ sung trong đợt: hồ sơ trở lại phạm vi kiểm kê${src} — giữ nguyên kết quả đã lập chứng từ xử lý`
            : `Hồ sơ đã sửa trong đợt${src} — giữ nguyên sổ sách/kết quả kiểm kê đã lập chứng từ xử lý, lịch sử sửa ghi trong ảnh chụp`,
        })
        .where(eq(assetInventoryItems.id, item.id));
      return wasTombstone ? 'promoted' : 'refreshed';
    }
    const nextSyncState = wasTombstone ? 'BO_SUNG' : item.syncState;
    const merged = { ...item, ...book, syncState: nextSyncState };
    const result = inventoryResultOf(merged);
    const changed = bookChanged || wasTombstone || item.result !== result;
    if (!changed && !(opts.changes && Object.keys(opts.changes).length)) return null;
    await tx
      .update(assetInventoryItems)
      .set({
        ...book,
        result,
        syncState: nextSyncState,
        snapshot: withHistory(item, wasTombstone ? { returnedToScope: true } : {}),
        syncAt: now,
        syncByName: opts.byName,
        syncNote: wasTombstone
          ? `Bổ sung trong đợt: hồ sơ trở lại phạm vi kiểm kê${src}`
          : `Hồ sơ đã sửa trong đợt${src} — thông tin cập nhật theo hồ sơ hiện tại, giá trị chốt sổ giữ để đối chiếu`,
      })
      .where(eq(assetInventoryItems.id, item.id));
    return wasTombstone ? 'promoted' : 'refreshed';
  }

  /**
   * Đồng bộ các tài sản vừa ghi (mọi đường ghi gọi trong cùng giao dịch).
   * Chỉ đợt DANG_KIEM_KE; đợt đã khoá không đụng vào.
   */
  async syncAssets(tx: Executor, assetIds: number[], opts: InventorySyncOptions): Promise<void> {
    const ids = [...new Set(assetIds.filter((n) => n > 0))];
    if (!ids.length) return;
    const invs = await this.runningInventories(tx);
    if (!invs.length) return;
    const rows = await tx.select().from(assets).where(inArray(assets.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const inv of invs) {
      // Cùng khoá với quét/đối soát/khoá số liệu: không chèn trùng dòng khi hai đường ghi chạy song song
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('asset_inv'), ${inv.id})`);
      const items = await tx
        .select()
        .from(assetInventoryItems)
        .where(and(eq(assetInventoryItems.inventoryId, inv.id), inArray(assetInventoryItems.assetId, ids)));
      const itemByAsset = new Map(items.map((i) => [i.assetId, i]));
      for (const id of ids) {
        await this.syncOne(tx, inv, byId.get(id) ?? null, itemByAsset.get(id), opts);
      }
    }
  }

  /**
   * Đối soát một đợt đang chạy với hồ sơ hiện tại (idempotent).
   * Có thể gọi trong giao dịch sẵn có (khoá số liệu) qua `tx`.
   */
  async reconcileInventory(inventoryId: number, byName: string, tx?: Tx): Promise<InventoryReconcileCounts | null> {
    const run = async (exec: Executor): Promise<InventoryReconcileCounts | null> => {
      await exec.execute(sql`select pg_advisory_xact_lock(hashtext('asset_inv'), ${inventoryId})`);
      const [inv] = await exec.select().from(assetInventories).where(eq(assetInventories.id, inventoryId));
      if (!inv || inv.status !== 'DANG_KIEM_KE') return null;
      const counts: InventoryReconcileCounts = {
        inventoryId: inv.id, code: inv.code, markedDeleted: 0, markedOutOfScope: 0, added: 0,
        promoted: 0, refreshed: 0, changed: 0, effectiveExpected: 0, effectiveTotal: 0, scopeAssets: 0,
      };
      const opts: InventorySyncOptions = { byName, source: 'đối soát tự động' };
      const scopeRows = await exec.select().from(assets).where(and(...this.scopeWhere(inv.scope ?? {})));
      counts.scopeAssets = scopeRows.length;
      const scopeById = new Map(scopeRows.map((r) => [r.id, r]));
      const items = await exec.select().from(assetInventoryItems).where(eq(assetInventoryItems.inventoryId, inv.id));
      const itemByAsset = new Map<number, Item>();
      for (const it of items) if (it.assetId) itemByAsset.set(it.assetId, it);

      // 1) Mọi dòng đã có gắn hồ sơ: xoá mềm → DA_XOA; ra khỏi phạm vi → NGOAI_PHAM_VI;
      //    Thừa thuộc phạm vi → nâng; còn lại làm tươi book* giữ snapshot chốt sổ.
      const linkedIds = [...itemByAsset.keys()];
      const linkedAssets = linkedIds.length
        ? await exec.select().from(assets).where(inArray(assets.id, linkedIds))
        : [];
      const assetById = new Map(linkedAssets.map((r) => [r.id, r]));
      for (const it of items) {
        if (!it.assetId) {
          // Dòng theo sổ mà hồ sơ đã mất hẳn (asset_id bị đặt null): tombstone DA_XOA
          if (it.expected && it.syncState !== 'DA_XOA') {
            const kind = await this.syncOne(exec, inv, null, it, opts);
            if (kind) counts[kind]++;
          }
          continue;
        }
        const kind = await this.syncOne(exec, inv, assetById.get(it.assetId) ?? null, it, opts);
        if (kind) counts[kind]++;
      }
      // 2) Tài sản thuộc phạm vi chưa có dòng → bổ sung chưa kiểm
      for (const a of scopeRows) {
        if (itemByAsset.has(a.id)) continue;
        const kind = await this.syncOne(exec, inv, scopeById.get(a.id)!, undefined, opts);
        if (kind) counts[kind]++;
      }
      counts.changed = counts.markedDeleted + counts.markedOutOfScope + counts.added + counts.promoted + counts.refreshed;

      const [eff] = await exec
        .select({
          expected: sql<number>`count(*) filter (where ${assetInventoryItems.expected} and ${effectiveItemSql()})::int`,
          extra: sql<number>`count(*) filter (where not ${assetInventoryItems.expected} and ${assetInventoryItems.result} = 'THUA' and ${effectiveItemSql()})::int`,
        })
        .from(assetInventoryItems)
        .where(eq(assetInventoryItems.inventoryId, inv.id));
      counts.effectiveExpected = Number(eff?.expected ?? 0);
      counts.effectiveTotal = counts.effectiveExpected + Number(eff?.extra ?? 0);

      if (counts.changed > 0) {
        // Audit counts: một dòng nhật ký kiểm toán cho cả đợt (không spam từng tài sản)
        await exec
          .insert(auditLogs)
          .values({
            username: '',
            fullName: byName,
            action: 'UPDATE',
            module: 'ASSET',
            entity: 'INVENTORY',
            entityId: String(inv.id),
            description:
              `Đối soát kiểm kê ${inv.code}: hiệu lực ${counts.effectiveTotal}/${counts.scopeAssets}, ` +
              `đã xoá ${counts.markedDeleted}, ngoài phạm vi ${counts.markedOutOfScope}, bổ sung ${counts.added}, ` +
              `nâng thừa ${counts.promoted}, làm tươi ${counts.refreshed}`,
            afterData: { ...counts } as Record<string, unknown>,
          })
          .catch((e) => this.logger.warn(`Không ghi được audit đối soát ${inv.code}: ${(e as Error).message}`));
      }
      return counts;
    };
    return tx ? run(tx) : this.db.db.transaction((t) => run(t));
  }

  /** Đối soát mọi đợt đang chạy; trả counts từng đợt (đợt đã khoá bị bỏ qua) */
  async reconcileRunning(byName: string): Promise<InventoryReconcileCounts[]> {
    const invs = await this.runningInventories(this.db.db);
    const out: InventoryReconcileCounts[] = [];
    for (const inv of invs) {
      const c = await this.reconcileInventory(inv.id, byName);
      if (c) out.push(c);
    }
    return out;
  }
}
