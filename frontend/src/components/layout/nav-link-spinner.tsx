'use client';

import { useLinkStatus } from 'next/link';

/**
 * Dấu hiệu "trang đang tải" ngay trên chính mục menu vừa bấm.
 *
 * CÁCH HOẠT ĐỘNG: `useLinkStatus` (Next.js 15) cho biết liên kết này có đang chờ điều hướng
 * xong hay không. Khi bấm, mục menu hiện một vòng xoay nhỏ + nền nhấn nhẹ, nên người dùng biết
 * hệ thống ĐÃ NHẬN thao tác — kể cả khi trang đích còn đang tải JavaScript.
 *
 * Đây là lớp phản hồi SỚM NHẤT có thể có: nó hiện trước cả khung chờ (loading.tsx), nên không
 * còn khoảng "trắng" nào giữa lúc bấm và lúc có phản hồi.
 *
 * Phải là component con của <Link> (đọc trạng thái qua context của Link).
 */
export function NavLinkSpinner({ className = '' }: { className?: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span
      role="status"
      aria-label="Đang mở trang"
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
    >
      <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent opacity-70" />
    </span>
  );
}
