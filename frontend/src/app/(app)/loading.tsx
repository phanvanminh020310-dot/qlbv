'use client';

import { PageLoading } from '@/components/ui/page-loading';

/**
 * Khung chờ khi Next đang tải MÃ của một trang (lần đầu bấm vào trang chưa từng mở).
 * Giai đoạn TẢI DỮ LIỆU bên trong trang do từng trang tự hiện bằng cùng component `<PageLoading>`,
 * nên người dùng thấy một hiệu ứng chờ liền mạch, không có khoảng trắng giữa hai giai đoạn.
 * (Bản cũ dùng màu var(--muted) gần trùng nền → nhìn như trang trắng.)
 */
export default function AppLoading() {
  return <PageLoading label="Đang mở trang…" />;
}
