/** Mẫu tham khảo bổ sung; không thay thế hoặc sửa mẫu người dùng đã lưu. */
import type { PrintDocument, PrintElement } from '../../db/schema';
import { defaultAssetVoucherDocument } from './asset-voucher-template';
import { defaultInventoryDocument } from './asset-inventory-template';

export const VOUCHER_PRESENTATION_CODE = 'BIEN_BAN_TAI_SAN_TRINH_KY';
export const INVENTORY_PRESENTATION_CODE = 'BIEN_BAN_KIEM_KE_TRINH_KY';

/** Bản 1 (commit 9b25db8) đã thay mất câu kết "Biên bản được lập thành 02 bản…". Nhận diện để seed nâng cấp
 *  mẫu tham khảo CHƯA được người dùng sửa. */
export function isBrokenVoucherPresentationV1(document: unknown): boolean {
  const es = (document as PrintDocument | null)?.pages?.[0]?.elements ?? [];
  const text = (id: string) => String((es.find((e) => e.id === id) as { text?: string } | undefined)?.text ?? '');
  return text('closing').startsWith('Ý kiến, kiến nghị') && text('comments').startsWith('Nội dung cần làm rõ');
}

export function assetVoucherPresentationDocument(): PrintDocument {
  const document = defaultAssetVoucherDocument();
  document.pageNumbering = { show: true, position: 'bottom-right', format: 'Trang {page}/{pages}' };
  const elements = document.pages?.[0]?.elements;
  if (!elements) throw new Error('Mẫu tài sản không có trang in');
  // Giữ nguyên câu kết pháp lý của mẫu gốc ("Biên bản được lập thành 02 bản…"), chỉ chèn thêm dòng trình ký bên dưới.
  const closing = elements.find((e) => e.id === 'closing');
  const top = closing ? closing.y + closing.h + 1 : 110;
  const field = (id: string, y: number, text: string): PrintElement => ({
    id, type: 'text', x: 20, y, w: 175, h: 7, text,
    style: { fontFamily: 'Times New Roman', color: '#000000', fontSize: 11, wrap: true },
  });
  elements.push(field('attachments', top, 'Hồ sơ, tài liệu kèm theo: ………………………………………………………………………………'));
  elements.push(field('comments', top + 7, 'Ý kiến, kiến nghị: ……………………………………………………………………………………………'));
  const shift = top + 15 - 110; // 110 = vị trí dòng phê duyệt của mẫu gốc
  const approved = elements.find((e) => e.id === 'approved');
  if (approved) approved.y += shift;
  for (const e of elements) if (e.id.startsWith('sig-')) e.y += shift;
  return document;
}

export function assetInventoryPresentationDocument(): PrintDocument {
  const document = defaultInventoryDocument();
  document.pageNumbering = { show: true, position: 'bottom-right', format: 'Trang {page}/{pages}' };
  const elements = document.pages?.[0]?.elements;
  if (!elements) throw new Error('Mẫu tài sản không có trang in');
  // Giữ nguyên chiều cao phần hội đồng và kết luận để không thu nhỏ nội dung cũ.
  // Bảng nhiều dòng sẽ tự đẩy khối kết luận và chữ ký sang trang tiếp theo.
  for (const e of elements) {
    if (e.id.startsWith('sig-')) e.y = e.id.endsWith('-t') ? 155 : e.id.endsWith('-s') ? 160 : 180;
  }
  elements.push({ id: 'attachments', type: 'text', x: 15, y: 148, w: 267, h: 5,
    text: 'Hồ sơ, bảng đối chiếu kèm theo: ………………………………………………………………………………………………………………………………',
    style: { fontFamily: 'Times New Roman', color: '#000000', fontSize: 11, wrap: true },
  } as PrintElement);
  return document;
}
