'use client';

import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

/**
 * Khung chờ khi trang đang TẢI DỮ LIỆU (React Query `isLoading`).
 *
 * Vì sao cần (không dùng `<Skeleton>` trơn): lần đầu mở một trang nặng (Bảng chấm công, Lịch học…)
 * phải chờ máy chủ 1–3 giây. Khối Skeleton cũ màu #f5f7fb trên nền #f9fafb gần như vô hình
 * → người dùng thấy "trang trắng, bị đứng". `loading.tsx` của Next KHÔNG giúp được ở đây vì nó chỉ
 * chạy lúc tải mã route, còn giai đoạn này là tải dữ liệu bên trong trang.
 *
 * Khung chờ gồm: vòng xoay + dòng chữ nói rõ đang tải gì, thanh tiến trình chạy, khung xương có vệt
 * sáng mô phỏng bố cục thật (không nhảy hình khi dữ liệu về), và lời giải thích nếu tải lâu.
 * Hiện NGAY lập tức (không có độ trễ mờ dần — trễ làm khung chờ vô hình trên máy chậm).
 *
 * Quy ước: MỌI trang mới khi chờ dữ liệu lần đầu dùng `<PageLoading label="…" />`, không trả về
 * `<Skeleton>` trơn hay `null` (xem AGENTS.md §7).
 */
export function PageLoading({
  label = 'Đang tải dữ liệu…',
  variant = 'table',
  className = '',
}: {
  /** Câu hiển thị, nói rõ đang tải gì — vd "Đang tải bảng chấm công…" */
  label?: string;
  /** Hình khung xương: bảng (danh sách/bảng lưới) hoặc hồ sơ chi tiết */
  variant?: 'table' | 'detail';
  className?: string;
}) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const slow = setTimeout(() => setStage(1), 1500);
    const verySlow = setTimeout(() => setStage(2), 10000);
    return () => {
      clearTimeout(slow);
      clearTimeout(verySlow);
    };
  }, []);

  return (
    <div className={`qlbs-page-loading space-y-4 ${className}`} role="status" aria-busy="true" aria-live="polite" data-testid="page-loading">
      <div className="overflow-hidden rounded-xl border bg-[var(--card)] shadow-sm">
        <div className="flex items-center gap-3 px-4 py-3">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[var(--accent-foreground)]" aria-hidden />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--foreground)]">{label}</p>
            <p className="text-xs text-[var(--muted-foreground)]">
              {stage === 0
                ? 'Vui lòng chờ trong giây lát'
                : stage === 1
                  ? 'Lần đầu mở trang cần tải dữ liệu từ máy chủ — các lần sau sẽ nhanh hơn.'
                  : 'Mạng hoặc máy chủ đang chậm hơn bình thường — hệ thống vẫn đang tải, chưa bị treo.'}
            </p>
          </div>
        </div>
        <div className="h-1 w-full overflow-hidden bg-[var(--muted)]">
          <div className="h-full w-1/3 animate-[loading-slide_1.1s_ease-in-out_infinite] rounded bg-[var(--primary)]" />
        </div>
      </div>

      {variant === 'table' ? (
        <div aria-hidden>
          <div className="flex flex-wrap items-center gap-2">
            <div className="qlbs-skel h-9 w-48" />
            <div className="qlbs-skel h-9 w-56" />
            <div className="qlbs-skel h-9 w-20" />
            <div className="qlbs-skel h-9 w-20" />
            <div className="qlbs-skel ml-auto h-9 w-24" />
          </div>
          <div className="mt-3 overflow-hidden rounded-xl border bg-[var(--card)]">
            <div className="flex gap-2 border-b px-3 py-3">
              <div className="qlbs-skel h-4 w-10" />
              <div className="qlbs-skel h-4 w-40" />
              <div className="qlbs-skel h-4 flex-1" />
            </div>
            {Array.from({ length: 9 }).map((_, row) => (
              <div key={row} className="flex items-center gap-3 border-b px-3 py-3 last:border-b-0">
                <div className="qlbs-skel h-3.5 w-6 shrink-0" />
                <div className="qlbs-skel h-3.5 w-40 shrink-0" />
                <div className="qlbs-skel h-3.5 flex-1" style={{ maxWidth: `${45 + ((row * 17) % 45)}%` }} />
                <div className="qlbs-skel h-3.5 w-14 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div aria-hidden className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-3 rounded-xl border bg-[var(--card)] p-4 lg:col-span-2">
            <div className="qlbs-skel h-5 w-2/3" />
            {Array.from({ length: 7 }).map((_, row) => (
              <div key={row} className="flex gap-3">
                <div className="qlbs-skel h-3.5 w-28 shrink-0" />
                <div className="qlbs-skel h-3.5 flex-1" style={{ maxWidth: `${50 + ((row * 13) % 40)}%` }} />
              </div>
            ))}
          </div>
          <div className="space-y-3 rounded-xl border bg-[var(--card)] p-4">
            <div className="qlbs-skel h-5 w-1/2" />
            <div className="qlbs-skel h-24 w-full" />
            <div className="qlbs-skel h-3.5 w-3/4" />
          </div>
        </div>
      )}
    </div>
  );
}
