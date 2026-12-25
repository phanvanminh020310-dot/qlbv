'use client';

import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Báo "không tải được dữ liệu" kèm nút thử lại.
 *
 * Bắt buộc dùng khi `useQuery` lỗi: nếu chỉ hiện trạng thái trống thì mất mạng hay máy chủ lỗi trông
 * giống hệt "chưa có dữ liệu", người dùng dễ nhập trùng hoặc tưởng đã mất dữ liệu.
 */
export function QueryError({ error, onRetry, retrying, what = 'dữ liệu', className = '' }: {
  error?: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  /** Đang tải gì — vd "danh sách tài sản" */
  what?: string;
  className?: string;
}) {
  const message = error instanceof Error ? error.message : '';
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100 ${className}`}>
      <AlertTriangle className="size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold">Chưa tải được {what}</p>
        <p className="mt-0.5 text-[12.5px]">{message || 'Kiểm tra kết nối mạng rồi thử lại.'} Dữ liệu đã lưu không bị ảnh hưởng.</p>
      </div>
      {onRetry ? <Button variant="outline" size="sm" onClick={onRetry} loading={retrying}><RefreshCw /> Thử lại</Button> : null}
    </div>
  );
}
