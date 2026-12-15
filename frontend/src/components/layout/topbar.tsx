'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, LogOut, Menu, Moon, PanelLeft, Search, Sun, User as UserIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useRealtimeEvent } from '@/lib/realtime';
import { cn, formatDateTime } from '@/lib/utils';
import type { Notification } from '@/types/api';

/** Thanh trên cùng: tìm kiếm nhanh, thông báo, đổi giao diện sáng/tối, menu người dùng. */
export function Topbar({
  onOpenMenu,
  railCollapsed,
  onToggleRail,
}: {
  onOpenMenu: (trigger: HTMLButtonElement) => void;
  railCollapsed?: boolean;
  onToggleRail?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const user = useAuth((s) => s.user);
  const can = useAuth((s) => s.can);
  const inAssets = pathname.startsWith('/tai-san');
  const canAsset = can('asset.view');
  const canHsba = can('hsba.request.view');
  const logout = useAuth((s) => s.logout);
  const [dark, setDark] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [keyword, setKeyword] = useState('');
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem('qlbs_theme');
    const isDark = saved === 'dark';
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);
  }, []);

  useEffect(() => {
    const onClickAway = (e: MouseEvent): void => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setShowNotifications(false);
    };
    document.addEventListener('mousedown', onClickAway);
    return () => document.removeEventListener('mousedown', onClickAway);
  }, []);

  const queryClient = useQueryClient();
  const { data: notifications } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ items: Notification[]; total: number; unread: number }>('/notifications?limit=12'),
    refetchInterval: 300_000, // dự phòng — bình thường SSE đã cập nhật tức thì
  });

  // GĐ3: thông báo mới qua kênh realtime — chuông cập nhật ngay, không chờ polling
  useRealtimeEvent((event) => {
    if (event.topic === 'notification') {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    }
  });

  const markRead = useMutation({
    mutationFn: (id: number) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const toggleTheme = (): void => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    window.localStorage.setItem('qlbs_theme', next ? 'dark' : 'light');
  };

  /**
   * Tìm kiếm nhanh theo ngữ cảnh:
   * - Có quyền tài sản và chuỗi khớp đúng mã tài sản / mã vạch / serial (vd quét bằng máy quét) → mở thẳng hồ sơ.
   * - Đang ở phân hệ tài sản (hoặc không có quyền HSBA) → tìm trong danh sách tài sản.
   * - Còn lại → tìm phiếu sửa HSBA như trước.
   */
  const onSearch = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const kw = keyword.trim();
    if (!kw) return;
    // Tra cứu nhanh mã tài sản: giới hạn 2 giây — nếu mạng/máy chủ chậm thì bỏ qua
    // và rơi về tìm kiếm thường, không để thanh tìm kiếm "đơ" im lặng.
    if (canAsset && !/\s/.test(kw) && kw.length >= 3) {
      try {
        const hit = await Promise.race([
          apiFetch<{ id: number }>(`/assets/lookup/${encodeURIComponent(kw)}`),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000)),
        ]);
        if (hit?.id) {
          setKeyword('');
          router.push(`/tai-san/${hit.id}`);
          return;
        }
      } catch {
        /* không phải mã tài sản hoặc quá chậm → tìm theo từ khoá */
      }
    }
    if (canAsset && (inAssets || !canHsba)) {
      if (pathname === '/tai-san/danh-sach') window.dispatchEvent(new CustomEvent('qlbs:asset-search', { detail: kw }));
      else router.push(`/tai-san/danh-sach?q=${encodeURIComponent(kw)}&status=`);
      return;
    }
    router.push(`/ho-so-benh-an?q=${encodeURIComponent(kw)}`);
  };
  const searchHint =
    canAsset && (inAssets || !canHsba)
      ? 'Tìm tài sản theo mã, tên, serial… hoặc quét mã vạch/QR'
      : canAsset
        ? 'Tìm phiếu sửa HSBA (tên BN, mã KCB, thẻ BHYT) — quét mã tài sản để mở hồ sơ'
        : 'Tìm phiếu sửa HSBA theo tên bệnh nhân, mã KCB, mã thẻ BHYT…';

  const unread = notifications?.unread ?? 0;

  return (
    <header className="app-shell-topbar sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b bg-[rgb(255_255_255/0.85)] px-3 backdrop-blur-[12px] dark:bg-[rgb(20_29_43/0.85)] lg:px-6">
      <button type="button" onClick={(event) => onOpenMenu(event.currentTarget)} className="flex size-[34px] items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--background)] hover:text-[var(--foreground)] lg:hidden" aria-label="Mở menu">
        <Menu className="size-[18px]" />
      </button>
      {/* Nút thu/mở sidebar desktop kiểu Gentelella: 34×34, icon xoay 180° khi thu gọn */}
      <button
        type="button"
        onClick={onToggleRail}
        aria-expanded={!railCollapsed}
        aria-label={railCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
        title={railCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
        className="hidden size-[34px] shrink-0 items-center justify-center rounded text-[var(--muted-foreground)] transition-colors duration-[120ms] hover:bg-[var(--background)] hover:text-[var(--foreground)] lg:flex"
      >
        <PanelLeft className={cn('size-[18px] transition-transform duration-200', railCollapsed && 'rotate-180')} />
      </button>

      <form onSubmit={(e) => void onSearch(e)} className="relative hidden w-60 shrink-0 md:block">
        <Search className="pointer-events-none absolute left-[9px] top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder={searchHint}
          title={searchHint}
          className="h-8 w-full rounded-md border bg-[var(--background)] pl-8 pr-2.5 text-[13px] transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--text-disabled)] focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_var(--ring)] focus:outline-none"
        />
      </form>

      <div className="flex flex-1 items-center justify-end gap-0.5">
        <button
          type="button"
          onClick={toggleTheme}
          className="flex size-8 items-center justify-center rounded text-[var(--muted-foreground)] transition-colors duration-[120ms] hover:bg-[var(--background)] hover:text-[var(--foreground)]"
          aria-label="Đổi giao diện sáng/tối"
        >
          {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
        </button>

        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setShowNotifications((v) => !v)}
            className="relative flex size-8 items-center justify-center rounded text-[var(--muted-foreground)] transition-colors duration-[120ms] hover:bg-[var(--background)] hover:text-[var(--foreground)]"
            aria-label="Thông báo"
          >
            <Bell className="size-[18px]" />
            {unread > 0 ? (
              <span className="absolute right-0.5 top-0.5 flex min-w-4 items-center justify-center rounded-full border-[1.5px] border-white bg-[var(--danger)] px-1 text-[10px] font-semibold leading-[1.6] text-white dark:border-[var(--card)]">
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </button>

          {showNotifications ? (
            <div className="absolute right-0 top-10 z-50 w-[340px] max-w-[calc(100vw-24px)] overflow-hidden rounded-md border bg-[var(--card)] shadow-[0_8px_24px_rgb(15_23_42/0.12)]">
              <div className="flex items-center justify-between border-b border-[var(--border-light)] px-3.5 py-3">
                <div className="text-[13px] font-semibold">Thông báo</div>
                {unread > 0 ? (
                  <button
                    type="button"
                    className="text-xs font-medium text-[var(--accent-foreground)] hover:underline"
                    onClick={async () => {
                      await apiFetch('/notifications/read-all', { method: 'PATCH' });
                      queryClient.invalidateQueries({ queryKey: ['notifications'] });
                    }}
                  >
                    Đánh dấu đã đọc
                  </button>
                ) : null}
              </div>
              <div className="max-h-80 overflow-y-auto">
                {(notifications?.items ?? []).length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-[var(--muted-foreground)]">
                    Chưa có thông báo nào
                  </div>
                ) : (
                  notifications?.items.map((n) => (
                    <Link
                      key={n.id}
                      href={n.link || '#'}
                      onClick={() => {
                        setShowNotifications(false);
                        if (!n.readAt) markRead.mutate(n.id);
                      }}
                      className={cn(
                        'block border-b border-[var(--border-light)] px-3.5 py-2.5 last:border-b-0 hover:bg-[var(--muted)]',
                        !n.readAt && 'bg-[var(--primary-lt)]',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-1.5">
                          <span
                            className={cn(
                              'mt-1.5 size-1.5 shrink-0 rounded-full',
                              n.level === 'SUCCESS'
                                ? 'bg-emerald-500'
                                : n.level === 'WARNING'
                                  ? 'bg-amber-500'
                                  : n.level === 'ERROR'
                                    ? 'bg-red-500'
                                    : 'bg-sky-500',
                            )}
                          />
                          <div className="truncate text-[12.5px] font-medium">{n.title}</div>
                        </div>
                        <div className="whitespace-nowrap text-[10px] text-[var(--muted-foreground)]">
                          {formatDateTime(n.createdAt)}
                        </div>
                      </div>
                      {n.body ? (
                        <div className="mt-0.5 line-clamp-2 text-xs text-[var(--text-muted)]">{n.body}</div>
                      ) : null}
                    </Link>
                  ))
                )}
              </div>
              <div className="border-t border-[var(--border-light)] px-3.5 py-2.5 text-center">
                <Link
                  href="/thong-bao"
                  onClick={() => setShowNotifications(false)}
                  className="text-xs font-medium text-[var(--accent-foreground)] hover:underline"
                >
                  Xem trung tâm thông báo
                </Link>
              </div>
            </div>
          ) : null}
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowUserMenu((v) => !v)}
            aria-label={`Mở menu tài khoản${user?.fullName ? ` của ${user.fullName}` : ''}`}
            aria-haspopup="menu"
            aria-expanded={showUserMenu}
            className="ml-1.5 flex items-center gap-2 rounded px-1 py-1 transition-colors duration-[120ms] hover:bg-[var(--background)]"
          >
            <div className="flex size-7 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--primary),var(--primary-hover))] text-white transition-transform duration-[120ms] hover:scale-105">
              <UserIcon className="size-3.5" />
            </div>
            <div className="hidden text-left sm:block">
              <div className="text-[12.5px] font-medium leading-[1.2]">{user?.fullName}</div>
              <div className="text-[11px] leading-[1.2] text-[var(--text-muted)]">
                {user?.roles?.join(', ')}
              </div>
            </div>
          </button>

          {showUserMenu ? (
            <div className="absolute right-0 top-11 z-50 min-w-56 overflow-hidden rounded-md border bg-[var(--card)] p-1 shadow-[0_8px_24px_rgb(15_23_42/0.12)]">
              <div className="border-b border-[var(--border-light)] px-2.5 py-2">
                <div className="text-[13px] font-medium">{user?.fullName}</div>
                <div className="text-[11px] text-[var(--muted-foreground)]">
                  {user?.username} · {user?.departmentName || 'Chưa gán khoa'}
                </div>
              </div>
              <Link href="/ca-nhan" className="block rounded px-2.5 py-[7px] text-[13px] hover:bg-[var(--muted)]">
                Thông tin cá nhân
              </Link>
              <Link href="/ca-nhan/doi-mat-khau" className="block rounded px-2.5 py-[7px] text-[13px] hover:bg-[var(--muted)]">
                Đổi mật khẩu
              </Link>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded px-2.5 py-[7px] text-[13px] text-[var(--danger)] hover:bg-[var(--muted)]"
                onClick={async () => {
                  await logout();
                  toast.success('Đã đăng xuất');
                  router.replace('/login');
                }}
              >
                <LogOut className="size-4" /> Đăng xuất
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
