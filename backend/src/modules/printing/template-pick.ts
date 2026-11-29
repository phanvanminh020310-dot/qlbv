/**
 * Chọn mẫu in cho các màn hình tự gửi dữ liệu (biên bản tài sản, kiểm kê, báo cáo…):
 *   - có `templateId` (người dùng chọn ở nút In) → đúng mẫu đó, phải đang ban hành và cùng loại chứng từ;
 *   - không có → mẫu của khoa người in, rồi mẫu mặc định, rồi mẫu đầu tiên; chưa có mẫu nào → bố cục dựng sẵn.
 */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import type { DbService } from '../../db/db.service';
import { printTemplates } from '../../db/schema';
import type { PrintDocument } from '../../db/schema/printing';

export interface PickedTemplate {
  id: number | null;
  code: string;
  name: string;
  document: PrintDocument;
}

/** `?templateId=` / `?template=` → số dương hoặc null */
export function parseTemplateId(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('Mã mẫu in không hợp lệ');
  return n;
}

export async function pickTemplate(
  db: DbService,
  docType: string,
  opts: { templateId?: number | null; departmentId?: number | null; fallback?: () => PrintDocument } = {},
): Promise<PickedTemplate | null> {
  if (opts.templateId) {
    const [t] = await db.db
      .select({ id: printTemplates.id, code: printTemplates.code, name: printTemplates.name, document: printTemplates.document, docType: printTemplates.docType, active: printTemplates.active })
      .from(printTemplates)
      .where(eq(printTemplates.id, opts.templateId));
    if (!t || !t.active) throw new NotFoundException('Mẫu in đã chọn không tồn tại hoặc đã ngừng ban hành');
    if (t.docType !== docType) throw new BadRequestException(`Mẫu “${t.name}” thuộc loại chứng từ ${t.docType || '(trống)'}, không dùng được cho ${docType}`);
    return { id: t.id, code: t.code, name: t.name, document: t.document as PrintDocument };
  }
  const list = await db.db
    .select({ id: printTemplates.id, code: printTemplates.code, name: printTemplates.name, document: printTemplates.document, isDefault: printTemplates.isDefault, departmentId: printTemplates.departmentId })
    .from(printTemplates)
    .where(and(eq(printTemplates.docType, docType), eq(printTemplates.active, true)))
    .orderBy(asc(printTemplates.name));
  const t =
    (opts.departmentId ? list.find((x) => x.departmentId === opts.departmentId) : undefined) ??
    list.find((x) => x.isDefault && x.departmentId === null) ??
    list.find((x) => x.isDefault) ??
    list.find((x) => x.departmentId === null) ??
    list[0];
  if (t) return { id: t.id, code: t.code, name: t.name, document: t.document as PrintDocument };
  if (opts.fallback) return { id: null, code: 'BUILTIN', name: 'Mẫu dựng sẵn', document: opts.fallback() };
  return null;
}
