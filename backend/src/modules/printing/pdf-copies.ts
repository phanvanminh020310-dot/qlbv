/**
 * In nhiều bản: ghép N bản (theo bộ — đủ trang bản 1 rồi tới bản 2…) vào một PDF để
 * trình duyệt in một lần. Dùng chung cho mọi nút In (?copies=N).
 */
import { PDFDocument } from 'pdf-lib';

export const MAX_PRINT_COPIES = 50;

/** Số bản hợp lệ 1..50 (giá trị lạ → 1) */
export function parseCopies(value: unknown): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n <= 1) return 1;
  return Math.min(n, MAX_PRINT_COPIES);
}

export async function applyCopies(buffer: Buffer | Uint8Array, copies: unknown): Promise<Buffer> {
  const n = parseCopies(copies);
  const input = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (n <= 1) return input;
  const src = await PDFDocument.load(input);
  const out = await PDFDocument.create();
  const indices = src.getPageIndices();
  for (let c = 0; c < n; c++) {
    const pages = await out.copyPages(src, indices);
    for (const p of pages) out.addPage(p);
  }
  return Buffer.from(await out.save());
}
