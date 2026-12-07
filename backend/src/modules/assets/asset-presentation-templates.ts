/** Mẫu tham khảo bổ sung; không thay thế hoặc sửa mẫu người dùng đã lưu. */
import type { PrintDocument, PrintElement } from '../../db/schema';
import { defaultAssetVoucherDocument } from './asset-voucher-template';
import { defaultInventoryDocument } from './asset-inventory-template';

export const VOUCHER_PRESENTATION_CODE = 'BIEN_BAN_TAI_SAN_TRINH_KY';
export const INVENTORY_PRESENTATION_CODE = 'BIEN_BAN_KIEM_KE_TRINH_KY';

export function assetVoucherPresentationDocument(): PrintDocument {
  const document = defaultAssetVoucherDocument();
  document.pageNumbering = { show: true, position: 'bottom-right', format: 'Trang {page}/{pages}' };
  const elements = document.pages?.[0]?.elements;
  if (!elements) throw new Error('Mẫu tài sản không có trang in');
  const closing = elements.find((e) => e.id === 'closing');
  if (closing) {
    closing.text = 'Ý kiến, kiến nghị: ………………………………………………………………………………………';
    closing.h = 8;
  }
  const approved = elements.find((e) => e.id === 'approved');
  if (approved) approved.y = 122;
  for (const e of elements) if (e.id.startsWith('sig-')) e.y += 14;
  const field = (id: string, y: number, text: string): PrintElement => ({
    id, type: 'text', x: 20, y, w: 175, h: 7, text,
    style: { fontFamily: 'Times New Roman', color: '#000000', fontSize: 11, wrap: true },
  });
  elements.push(field('attachments', 107, 'Hồ sơ, tài liệu kèm theo: ………………………………………………………………………………'));
  elements.push(field('comments', 114, 'Nội dung cần làm rõ: ……………………………………………………………………………………'));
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
