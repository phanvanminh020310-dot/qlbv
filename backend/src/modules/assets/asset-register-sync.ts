import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '../../db/db.service';
import {
  assetCategories,
  assetFundingSources,
  assetLocations,
  assetRegisterAliases,
  assetRegisterRows,
  departments,
} from '../../db/schema';
import { normalizeVN } from '../hsba/hsba.service';
import { field } from './ds-may';

/** Chiều web → DSMay. Chỉ sửa các ô hồ sơ vừa thay đổi, giữ số liệu của từng kỳ kiểm kê. */
export async function syncRegisterProfile(tx: Tx, id: number, changes: Record<string, unknown>) {
  const textFields: Record<string, string> = {
    name: 'Tên máy BV',
    model: 'Model',
    serialNumber: 'Serial',
    specifications: 'Thông số nhà sản xuất',
    inUseDate: 'Ngày Lắp máy',
    note: 'Ghi chú',
  };
  const relations = [
    ['departmentId', 'Khoa', departments, departments.code],
    ['locationId', 'Vị trí cụ thể', assetLocations, assetLocations.name],
    ['fundingSourceId', 'Nguồn kinh phí', assetFundingSources, assetFundingSources.name],
    ['categoryId', 'Loại máy', assetCategories, assetCategories.name],
  ] as const;
  if (!Object.keys(textFields).some((k) => k in changes) && !relations.some(([k]) => k in changes)) return;
  const [record] = await tx.select().from(assetRegisterRows).where(eq(assetRegisterRows.assetId, id)).for('update');
  if (!record) return;
  const cells = { ...record.cells };
  for (const [key, label] of Object.entries(textFields)) {
    if (key in changes) cells[field(label)] = String(changes[key] ?? '');
  }
  for (const [key, label, table, column] of relations) {
    if (!(key in changes)) continue;
    const ref = changes[key]
      ? (
          await tx
            .select({ value: column })
            .from(table)
            .where(eq(table.id, Number(changes[key])))
        )[0]
      : null;
    let value = ref?.value ?? '';
    // Khoa: ghi lại đúng mã sổ đang dùng (vd "A1") nếu đã có đối chiếu, thay vì mã hệ thống.
    if (key === 'departmentId' && changes[key]) {
      const [alias] = await tx
        .select({ alias: assetRegisterAliases.alias })
        .from(assetRegisterAliases)
        .where(and(eq(assetRegisterAliases.kind, 'DEPT'), eq(assetRegisterAliases.targetId, Number(changes[key]))))
        .orderBy(asc(assetRegisterAliases.id))
        .limit(1);
      value = alias?.alias ?? value;
    }
    cells[field(label)] = value;
  }
  await tx
    .update(assetRegisterRows)
    .set({ cells, searchText: normalizeVN(Object.values(cells).join(' ')) })
    .where(eq(assetRegisterRows.assetId, id));
}
