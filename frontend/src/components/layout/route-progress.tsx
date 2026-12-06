'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/**
 * Thanh tiến trình mảnh ở đầu trang khi chuyển trang — dấu hiệu quen thuộc của ứng dụng web lớn
 * (GitHub, YouTube, Vercel đều dùng).
 *
 * CÁCH HOẠT ĐỘNG (không cần thư viện ngoài):
 *   1. Bắt sự kiện bấm vào liên kết nội bộ → hiện thanh, chạy tới ~85% rồi dừng (giả lập tiến trình).
 *   2. Khi `usePathname()` đổi (trang mới đã dựng) → chạy nốt 100% rồi mờ dần và ẩn.
 *
 * Vì sao không dùng thư viện như nprogress: chỉ ~40 dòng, không thêm phụ thuộc, không thêm KB
 * JavaScript phải tải — đúng yêu cầu "codebase chuẩn không rác".
 */
export function RouteProgress() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const trickle = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (trickle.current) clearInterval(trickle.current);
    trickle.current = null;
  };

  // Bắt đầu: người dùng bấm một liên kết nội bộ
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      // Bỏ qua: chuột phải, mở tab mới, giữ phím, hoặc liên kết ngoài
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest('a');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || !href.startsWith('/') || href.startsWith('//')) return;
      if (anchor.getAttribute('target') === '_blank' || anchor.hasAttribute('download')) return;
      // Bấm lại đúng trang đang đứng → không có điều hướng, không hiện thanh
      if (href === pathname) return;

      clearTimers();
      setVisible(true);
      setProgress(12);
      // Chạy giả lập tiến trình: nhanh lúc đầu, chậm dần, dừng ở 85% (không bao giờ tới 100%
      // trước khi trang thật sự xong — nếu không thanh sẽ "nói dối" người dùng).
      let current = 12;
      trickle.current = setInterval(() => {
        current += Math.max(0.4, (85 - current) * 0.12);
        if (current >= 85) current = 85;
        setProgress(current);
      }, 180);
    };

    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      clearTimers();
    };
    // pathname trong closure chỉ dùng để so sánh "bấm lại trang hiện tại" — cập nhật lại listener
    // khi đổi trang là đủ rẻ.
  }, [pathname]);

  // Kết thúc: đường dẫn đã đổi → chạy nốt rồi ẩn
  useEffect(() => {
    if (!visible) return;
    clearTimers();
    setProgress(100);
    const t1 = setTimeout(() => setVisible(false), 260);
    const t2 = setTimeout(() => setProgress(0), 520);
    timers.current.push(t1, t2);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // Chỉ chạy khi pathname đổi thật sự
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  if (!visible && progress === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5"
      role="progressbar"
      aria-label="Đang tải trang"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
    >
      <div
        className="h-full bg-[var(--primary)] shadow-[0_0_8px_var(--primary)]"
        style={{
          width: `${progress}%`,
          opacity: visible ? 1 : 0,
          transition: 'width 180ms ease-out, opacity 200ms ease-out',
        }}
      />
    </div>
  );
}
