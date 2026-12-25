'use client';

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn, formatNumber } from '@/lib/utils';

/**
 * Thanh phân trang dùng chung cho mọi danh sách: "1–20 trong 340 phiếu" bên trái, nút chuyển trang bên phải.
 * Chỉ có một trang thì vẫn hiện tổng số để người dùng biết đã xem hết, còn các nút chuyển trang được ẩn.
 */
export function Pagination({ page, totalPages, total, pageSize, unit = 'bản ghi', onPage, busy, className }: {
  page: number;
  totalPages: number;
  total: number;
  /** Số dòng mỗi trang — có thì hiện khoảng "1–20" */
  pageSize?: number;
  /** Đơn vị đếm: phiếu, công việc, ca… */
  unit?: string;
  onPage: (page: number) => void;
  busy?: boolean;
  className?: string;
}) {
  if (total <= 0) return null;
  const pages = Math.max(1, totalPages);
  const from = pageSize ? (page - 1) * pageSize + 1 : 0;
  const to = pageSize ? Math.min(total, page * pageSize) : 0;
  return (
    <nav aria-label="Phân trang" className={cn('flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-light)] px-4 py-2.5 text-xs text-[var(--text-muted)] print:hidden', className)}>
      <div className="tabular-nums" aria-live="polite">
        {pageSize && from <= to ? <><b className="font-semibold text-[var(--foreground)]">{formatNumber(from)}–{formatNumber(to)}</b> trong </> : null}
        <b className="font-semibold text-[var(--foreground)]">{formatNumber(total)}</b> {unit}
      </div>
      {pages > 1 || page > 1 ? (
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="hidden sm:inline-flex" aria-label="Trang đầu" title="Trang đầu" disabled={page <= 1 || busy} onClick={() => onPage(1)}><ChevronsLeft /></Button>
          <Button variant="outline" size="icon" aria-label="Trang trước" title="Trang trước" disabled={page <= 1 || busy} onClick={() => onPage(page - 1)}><ChevronLeft /></Button>
          <span className="min-w-20 px-1 text-center tabular-nums">Trang <b className="font-semibold text-[var(--foreground)]">{page}</b>/{pages}</span>
          <Button variant="outline" size="icon" aria-label="Trang sau" title="Trang sau" disabled={page >= pages || busy} onClick={() => onPage(page + 1)}><ChevronRight /></Button>
          <Button variant="outline" size="icon" className="hidden sm:inline-flex" aria-label="Trang cuối" title="Trang cuối" disabled={page >= pages || busy} onClick={() => onPage(pages)}><ChevronsRight /></Button>
        </div>
      ) : null}
    </nav>
  );
}
