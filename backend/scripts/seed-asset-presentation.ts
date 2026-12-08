import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../src/db/schema';
import { VOUCHER_TEMPLATE_CODE } from '../src/modules/assets/asset-voucher-template';
import { INVENTORY_TEMPLATE_CODE } from '../src/modules/assets/asset-inventory-template';
import { assetVoucherPresentationDocument, assetInventoryPresentationDocument, VOUCHER_PRESENTATION_CODE, INVENTORY_PRESENTATION_CODE, isBrokenVoucherPresentationV1 } from '../src/modules/assets/asset-presentation-templates';

/** Chỉ thêm mẫu tham khảo mới, không ghi đè hay thay mặc định của mẫu đã có. */
export async function seedAssetPresentationTemplates(db: NodePgDatabase<typeof schema>): Promise<void> {
  const presets = [
    { code: VOUCHER_PRESENTATION_CODE, name: 'Mẫu tham khảo trình ký chứng từ tài sản', docType: VOUCHER_TEMPLATE_CODE, orientation: 'portrait', document: assetVoucherPresentationDocument() },
    { code: INVENTORY_PRESENTATION_CODE, name: 'Mẫu tham khảo trình ký kiểm kê tài sản', docType: INVENTORY_TEMPLATE_CODE, orientation: 'landscape', document: assetInventoryPresentationDocument() },
  ] as const;
  for (const p of presets) {
    const [existing] = await db.select({ id: schema.printTemplates.id, document: schema.printTemplates.document, createdAt: schema.printTemplates.createdAt, updatedAt: schema.printTemplates.updatedAt }).from(schema.printTemplates).where(eq(schema.printTemplates.code, p.code)).limit(1);
    if (existing) {
      // Sửa mẫu tham khảo bản 1 bị mất câu kết — chỉ khi người dùng chưa từng sửa (updated_at = created_at).
      const untouched = existing.createdAt?.getTime() === existing.updatedAt?.getTime();
      if (p.code === VOUCHER_PRESENTATION_CODE && untouched && isBrokenVoucherPresentationV1(existing.document)) {
        await db.update(schema.printTemplates).set({ document: p.document }).where(eq(schema.printTemplates.id, existing.id));
      }
      continue;
    }
    await db.insert(schema.printTemplates).values({ code: p.code, name: p.name, description: 'Mẫu tham khảo có thể sửa trong Trình thiết kế bản in; đối chiếu quy định chuyên ngành trước khi sử dụng chính thức.', module: 'ASSET', docType: p.docType, paperSize: 'A4', orientation: p.orientation, document: p.document, isDefault: false, active: true }).onConflictDoNothing();
  }
}
