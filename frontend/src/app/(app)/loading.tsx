'use client';

/**
 * Khung chờ hiện NGAY khi bấm vào một trang trong khu vực sau đăng nhập.
 *
 * Trước đây chưa có tệp này nên lần đầu mở một trang, trình duyệt phải tải xong toàn bộ
 * JavaScript của trang (~500 KB) rồi mới dựng được giao diện — trong lúc chờ màn hình trắng trơn
 * 1–2 giây. Có khung xương này, người dùng thấy phản hồi tức thì và biết hệ thống đang làm việc.
 *
 * Cố tình vẽ đúng bố cục thật (tiêu đề + các khối bảng) để khi nội dung hiện ra không bị "nhảy" hình.
 */
export default function AppLoading() {
  return (
    <div className="animate-pulse space-y-3" aria-busy="true" aria-live="polite">
      <span className="sr-only">Đang tải trang…</span>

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
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-[var(--card)] p-2">
        <div className="h-9 w-44 rounded-lg bg-[var(--muted)]/80" />
        <div className="h-9 w-52 rounded-lg bg-[var(--muted)]/60" />
        <div className="ml-auto h-9 w-24 rounded-lg bg-[var(--muted)]/50" />
      </div>

      {/* Khung bảng dữ liệu */}
      <div className="overflow-hidden rounded-xl border bg-[var(--card)]">
        <div className="border-b bg-[var(--muted)]/40 px-3 py-2">
          <div className="h-3.5 w-2/3 rounded bg-[var(--muted)]" />
        </div>
        {Array.from({ length: 8 }).map((_, row) => (
          <div key={row} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-b-0">
            <div className="h-3.5 w-5 shrink-0 rounded bg-[var(--muted)]/60" />
            <div className="h-3.5 flex-1 rounded bg-[var(--muted)]/70" style={{ maxWidth: `${40 + ((row * 13) % 45)}%` }} />
            <div className="h-3.5 w-16 shrink-0 rounded bg-[var(--muted)]/50" />
            <div className="h-3.5 w-12 shrink-0 rounded bg-[var(--muted)]/40" />
          </div>
        ))}
      </div>

      <p className="text-center text-xs text-[var(--muted-foreground)]">Đang tải trang…</p>
    </div>
  );
}
