import { apiFetch } from '@/lib/api';
import type { ExcelFilterLoadOptions } from '@/components/shared/excel-column-filter';

/**
 * Tạo loader giá trị phân biệt cho popup lọc Excel từ endpoint danh sách.
 * Gửi kèm toàn bộ query lọc hiện tại của bảng (máy chủ tự bỏ lọc của chính
 * cột đang lấy giá trị, giữ phạm vi quyền + bộ lọc cột khác).
 */
export function filterValuesLoader(
  listEndpoint: string,
  listParams: URLSearchParams | string,
  column: string,
): ExcelFilterLoadOptions {
  return async ({ q, offset, limit }) => {
    const p = new URLSearchParams(typeof listParams === 'string' ? listParams : listParams.toString());
    p.delete('page');
    p.delete('pageSize');
    p.delete('sortBy');
    p.delete('sortDir');
    p.set('column', column);
    if (q) p.set('valueQ', q); else p.delete('valueQ');
    p.set('offset', String(offset));
    p.set('limit', String(limit));
    const res = await apiFetch<{ items: { value: string; label?: string; count: number }[]; total: number }>(
      `${listEndpoint}/filter-values?${p}`,
    );
    return { options: res.items ?? [], total: res.total ?? 0 };
  };
}
