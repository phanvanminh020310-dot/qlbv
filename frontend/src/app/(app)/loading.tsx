'use client';

import { useEffect, useState } from 'react';

/**
 * Khung chờ hiện NGAY khi bấm vào một trang trong khu vực sau đăng nhập.
 *
 * VÌ SAO CẦN: lần đầu mở một trang, trình duyệt phải tải JavaScript của trang (~500 KB trước khi
 * bật nén) rồi mới dựng được giao diện. Không có khung chờ thì người dùng nhìn màn hình trắng
 * 1–2 giây và tưởng phần mềm bị treo.
 *
 * BA LỚP PHẢN HỒI (theo thứ tự xuất hiện):
 *   1. Vòng xoay ngay trên mục menu vừa bấm (nav-link-spinner) — tức thì.
 *   2. Thanh tiến trình mảnh ở đầu trang (route-progress) — tức thì.
 *   3. Khung xương dưới đây — ngay khi vùng nội dung bắt đầu được thay.
 *
 * Khung xương cố tình vẽ đúng bố cục thật (tiêu đề + thanh công cụ + bảng) để khi nội dung hiện
 * ra không bị "nhảy" hình — đây là điểm khiến trải nghiệm bị đánh giá là thiếu chuyên nghiệp.
 */
export default function AppLoading() {
  // Sau 1,2 giây vẫn chưa xong thì thêm một dòng giải thích: người dùng biết là đang tải nặng
  // chứ không phải treo. Không hiện ngay từ đầu để tránh gây cảm giác chậm.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 1200);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      <span className="sr-only">Đang tải trang…</span>

      {/* Thanh tiến trình không xác định — chạy liên tục, cho biết hệ thống vẫn đang làm việc */}
      <div className="h-0.5 w-full overflow-hidden rounded bg-[var(--muted)]">
        <div className="h-full w-1/3 animate-[loading-slide_1.1s_ease-in-out_infinite] rounded bg-[var(--primary)]" />
      </div>

      <div className="animate-pulse">
        {/* Tiêu đề trang */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="h-5 w-56 rounded bg-[var(--muted)]" />
            <div className="h-3 w-36 rounded bg-[var(--muted)]/70" />
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-28 rounded-lg bg-[var(--muted)]/80" />
            <div className="h-9 w-24 rounded-lg bg-[var(--muted)]/60" />
          </div>
        </div>

        {/* Thanh công cụ (chọn tháng, chọn khoa…) */}
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border bg-[var(--card)] p-2">
          <div className="h-9 w-44 rounded-lg bg-[var(--muted)]/80" />
          <div className="h-9 w-52 rounded-lg bg-[var(--muted)]/60" />
          <div className="ml-auto h-9 w-24 rounded-lg bg-[var(--muted)]/50" />
        </div>

        {/* Khung bảng dữ liệu */}
        <div className="mt-3 overflow-hidden rounded-xl border bg-[var(--card)]">
          <div className="border-b bg-[var(--muted)]/40 px-3 py-2">
            <div className="h-3.5 w-2/3 rounded bg-[var(--muted)]" />
          </div>
          {Array.from({ length: 8 }).map((_, row) => (
            <div key={row} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-b-0">
              <div className="h-3.5 w-5 shrink-0 rounded bg-[var(--muted)]/60" />
              <div
                className="h-3.5 flex-1 rounded bg-[var(--muted)]/70"
                style={{ maxWidth: `${40 + ((row * 13) % 45)}%` }}
              />
              <div className="h-3.5 w-16 shrink-0 rounded bg-[var(--muted)]/50" />
              <div className="h-3.5 w-12 shrink-0 rounded bg-[var(--muted)]/40" />
            </div>
          ))}
        </div>
      </div>

      <p className="text-center text-xs text-[var(--muted-foreground)]">
        {slow ? 'Trang nhiều dữ liệu nên cần thêm chút thời gian — hệ thống vẫn đang tải…' : 'Đang tải trang…'}
      </p>
    </div>
  );
}
