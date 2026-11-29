'use client';

/**
 * Hàm in dùng chung cho mọi nút In (PrintButton): lấy PDF từ máy chủ, in ngay bằng khung ẩn,
 * mở xem trước, tải về. Không gắn với phân hệ nào.
 */
import { apiFetch } from '@/lib/api';
import { askPrintParams, missingParams, type PrintParamField } from './print-params-dialog';

/** Mẫu in chọn được tại nút In (GET /print/choices) */
export interface PrintChoiceTemplate {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  module: string;
  moduleLabel: string;
  docType: string;
  departmentId: number | null;
  departmentName?: string | null;
  paperSize: string;
  orientation: string;
  version: number;
  isDefault: boolean;
  updatedAt?: string;
  hasSql: boolean;
  params: PrintParamField[];
}

export interface PrintChoicesResponse {
  items: PrintChoiceTemplate[];
  recommended: Record<string, number | null>;
  points: Array<{ docType: string; module: string | null; label: string; screen: string; builtin: boolean }>;
}

/** Giữ tương thích: mẫu tự lấy dữ liệu bằng SQL (GET /print/available) */
export interface AvailableTemplate {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  module: string;
  moduleLabel: string;
  docType: string;
  paperSize: string;
  orientation: string;
  params: PrintParamField[];
}

/** Thêm tham số truy vấn vào đường dẫn */
export function withQuery(path: string, query: Record<string, string | number | null | undefined>): string {
  const parts = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  if (!parts.length) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${parts.join('&')}`;
}

/** Bỏ tiền tố /api nếu màn hình truyền đường dẫn đầy đủ */
const apiPath = (path: string) => (path.startsWith('/api/') ? path.slice(4) : path);

async function toPdfBlob(res: Response): Promise<Blob> {
  const blob = await res.blob();
  if (blob.type && !blob.type.includes('pdf') && !blob.type.includes('octet-stream')) throw new Error((await blob.text()).slice(0, 300) || 'Máy chủ không trả về tệp PDF');
  return blob.type.includes('pdf') ? blob : new Blob([blob], { type: 'application/pdf' });
}

/** GET một đường dẫn PDF của API (kèm số bản) */
export async function fetchPdf(path: string, copies = 1): Promise<Blob> {
  const res = await apiFetch<Response>(withQuery(apiPath(path), { copies: copies > 1 ? copies : null }), { raw: true });
  return toPdfBlob(res);
}

/** Kết xuất mẫu có nguồn SQL với tham số (hỏi tham số còn thiếu hoặc khi người dùng muốn) */
export async function renderSqlTemplate(
  t: { id: number; name: string; params: PrintParamField[] },
  preset: Record<string, unknown>,
  opts: { copies?: number; askAlways?: boolean } = {},
): Promise<Blob | null> {
  let values = preset;
  if (t.params.length && (opts.askAlways || missingParams(t.params, preset).length)) {
    const asked = await askPrintParams(t.name, t.params, preset);
    if (!asked) return null;
    values = asked;
  }
  const res = await apiFetch<Response>(`/print/templates/${t.id}/render`, { method: 'POST', body: { params: values, copies: opts.copies ?? 1 }, raw: true });
  return toPdfBlob(res);
}

const isTouchDevice = () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod|Android/i.test(navigator.userAgent);

/**
 * In ngay: nạp PDF vào khung ẩn rồi gọi hộp thoại in của trình duyệt (không mở tab mới).
 * Trả về false khi trình duyệt không hỗ trợ (điện thoại/máy tính bảng) — nơi gọi chuyển sang xem trước.
 */
export function printPdfBlob(blob: Blob): boolean {
  if (typeof document === 'undefined' || isTouchDevice()) return false;
  const url = URL.createObjectURL(blob);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.title = 'print-frame';
  // Không dùng display:none/visibility:hidden — trình xem PDF sẽ không nạp và in ra trang trắng
  frame.style.cssText = 'position:fixed;left:-12000px;top:0;width:900px;height:1200px;border:0;opacity:0;pointer-events:none';
  frame.src = url;
  frame.onload = () => {
    setTimeout(() => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch {
        window.open(url, '_blank');
      }
    }, 300);
  };
  document.body.appendChild(frame);
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 15 * 60_000);
  return true;
}

/** Tải PDF về máy */
export function downloadPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Hỏi tham số (nếu có) rồi mở PDF ở tab mới — dùng cho nơi cần in nhanh một mẫu SQL */
export async function printAvailableTemplate(t: AvailableTemplate, preset: Record<string, unknown> = {}): Promise<void> {
  const blob = await renderSqlTemplate(t, preset, { askAlways: t.params.length > 0 });
  if (!blob) return;
  if (!printPdfBlob(blob)) {
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  }
}
