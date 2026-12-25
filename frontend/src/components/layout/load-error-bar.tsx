'use client';

import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useCallback, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';

const statusOf = (error: unknown) => (error as { statusCode?: number } | null)?.statusCode ?? 0;

/**
 * Lưới an toàn chung cho mọi trang: phần đang hiển thị mà chưa tải được lần nào (mất mạng, máy chủ lỗi)
 * thì báo rõ kèm nút thử lại. Không có nó, trang trông giống hệt "chưa có dữ liệu".
 * Lỗi 4xx (thiếu quyền, không tìm thấy) do từng trang tự xử lý.
 */
export function LoadErrorBar() {
  const cache = useQueryClient().getQueryCache();
  const failed = useCallback(
    () => cache.findAll({ type: 'active' }).filter((q) => q.state.status === 'error' && q.state.data === undefined
      && (statusOf(q.state.error) === 0 || statusOf(q.state.error) >= 500)),
    [cache],
  );
  const count = useSyncExternalStore(
    useCallback((notify: () => void) => cache.subscribe(notify), [cache]),
    () => failed().length,
    () => 0,
  );
  if (!count) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-3 z-[90] mx-auto flex max-w-xl items-center gap-3 rounded-lg border border-[var(--danger)] bg-[var(--card)] px-4 py-2.5 text-[13px] text-[var(--foreground)] shadow-lg print:hidden">
      <AlertTriangle className="size-5 shrink-0 text-[var(--danger)]" aria-hidden />
      <p className="min-w-0 flex-1">Một số nội dung trên trang chưa tải được, không phải là trống. Dữ liệu đã lưu không bị ảnh hưởng.</p>
      <Button variant="outline" size="sm" onClick={() => failed().forEach((q) => void q.fetch().catch(() => undefined))}><RefreshCw /> Tải lại</Button>
    </div>
  );
}
