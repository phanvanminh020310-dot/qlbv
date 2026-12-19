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
import {
  MENU_SEARCH_SCOPE,
  resolveContextSearch,
  searchMenuFunctions,
  type ContextSearchItem,
} from '@/lib/context-search';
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
  const scope = resolveContextSearch(pathname);
  const canAsset = can('asset.view');
  const logout = useAuth((s) => s.logout);
  const [dark, setDark] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [suggestions, setSuggestions] = useState<ContextSearchItem[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [searching, setSearching] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLFormElement>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    const saved = window.localStorage.getItem('qlbs_theme');
    const isDark = saved === 'dark';
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);
  }, []);

  useEffect(() => {
    const onClickAway = (e: MouseEvent): void => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setShowNotifications(false);
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setShowSuggestions(false);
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
   * Tìm kiếm theo ngữ cảnh phân hệ: đang ở phân hệ nào tìm trong phân hệ đó
   * (đăng ký ở lib/context-search.ts), ngoài phân hệ đã đăng ký thì tìm chức
   * năng trong menu. Gợi ý gọi API danh sách sẵn có của phân hệ nên backend
   * tự ép quyền + phạm vi dữ liệu (vd BHYT-BS chỉ thấy ca được gán cho mình).
   */
  const scopeAllowed =
    !scope?.anyPermissions || scope.anyPermissions.some((p) => can(p));
  const searchHint = scope ? scope.placeholder : MENU_SEARCH_SCOPE.placeholder;

  // Đổi phân hệ → xoá từ khoá/gợi ý của phân hệ cũ
  useEffect(() => {
    setKeyword('');
    setSuggestions([]);
    setShowSuggestions(false);
    setHighlight(-1);
  }, [pathname]);

  // Gợi ý khi gõ, chờ 300ms; bỏ kết quả của lượt gõ cũ nếu về muộn
  useEffect(() => {
    const kw = keyword.trim();
    if (kw.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    const timer = setTimeout(() => {
      const run = async (): Promise<ContextSearchItem[]> => {
        if (!scope) {
          return searchMenuFunctions(
            kw,
            can,
            !!user?.isSuperAdmin || (user?.roles ?? []).includes('ADMIN'),
          );
        }
        if (!scopeAllowed) return [];
        return scope.search(kw);
      };
      run()
        .then((rows) => {
          if (searchSeq.current !== seq) return;
          setSuggestions(rows);
          setHighlight(rows.length ? 0 : -1);
          setShowSuggestions(true);
        })
        .catch(() => {
          if (searchSeq.current !== seq) return;
          setSuggestions([]);
          setShowSuggestions(true);
        })
        .finally(() => {
          if (searchSeq.current === seq) setSearching(false);
        });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword, pathname]);

  const goSuggestion = (item: ContextSearchItem): void => {
    setKeyword('');
    setSuggestions([]);
    setShowSuggestions(false);
    router.push(item.href);
  };

  const onSearch = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const kw = keyword.trim();
    if (!kw) return;
    if (showSuggestions && highlight >= 0 && suggestions[highlight]) {
      goSuggestion(suggestions[highlight]);
      return;
    }
    // Trong phân hệ tài sản: chuỗi khớp đúng mã/mã vạch/serial (quét máy quét)
    // mở thẳng hồ sơ; giới hạn 2 giây để thanh tìm kiếm không "đơ" im lặng.
    if (scope?.key === 'assets' && canAsset && !/\s/.test(kw) && kw.length >= 3) {
      try {
        const hit = await Promise.race([
          apiFetch<{ id: number }>(`/assets/lookup/${encodeURIComponent(kw)}`),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000)),
        ]);
        if (hit?.id) {
          setKeyword('');
          setShowSuggestions(false);
          router.push(`/tai-san/${hit.id}`);
          return;
        }
      } catch {
        /* không phải mã tài sản hoặc quá chậm → tìm theo từ khoá */
      }
    }
    setShowSuggestions(false);
    if (!scope) {
      const first = searchMenuFunctions(
        kw,
        can,
        !!user?.isSuperAdmin || (user?.roles ?? []).includes('ADMIN'),
      )[0];
      if (first) goSuggestion(first);
      return;
    }
    if (scope.key === 'assets' && pathname === '/tai-san/danh-sach') {
      window.dispatchEvent(new CustomEvent('qlbs:asset-search', { detail: kw }));
      return;
    }
    router.push(scope.listHref(kw));
  };

  const onSearchKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      setShowSuggestions(false);
      return;
    }
    if (!showSuggestions || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(suggestions.length - 1, h + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(0, h - 1));
    }
  };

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

      <form
        ref={searchRef}
        onSubmit={(e) => void onSearch(e)}
        className="relative hidden w-72 shrink-0 md:block xl:w-80"
      >
        <Search className="pointer-events-none absolute left-[9px] top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onFocus={() => keyword.trim().length >= 2 && setShowSuggestions(true)}
          onKeyDown={onSearchKeyDown}
          placeholder={searchHint}
          title={searchHint}
          role="combobox"
          aria-expanded={showSuggestions}
          aria-label={searchHint}
          className="h-8 w-full rounded-md border bg-[var(--background)] pl-8 pr-2.5 text-[13px] transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--text-disabled)] focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_var(--ring)] focus:outline-none"
        />
        {showSuggestions && keyword.trim().length >= 2 ? (
          <div className="absolute left-0 top-10 z-50 w-[420px] max-w-[calc(100vw-24px)] overflow-hidden rounded-md border bg-[var(--card)] shadow-[0_8px_24px_rgb(15_23_42/0.12)]">
            <div className="border-b border-[var(--border-light)] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
              {scope ? scope.label : MENU_SEARCH_SCOPE.label}
            </div>
            {searching ? (
              <div className="px-3.5 py-4 text-[12.5px] text-[var(--muted-foreground)]">Đang tìm…</div>
            ) : suggestions.length === 0 ? (
              <div className="px-3.5 py-4 text-[12.5px] text-[var(--muted-foreground)]">
                {scope && !scopeAllowed
                  ? 'Bạn chưa có quyền tìm trong phân hệ này.'
                  : 'Không có kết quả phù hợp. Nhấn Enter để mở danh sách của phân hệ.'}
              </div>
            ) : (
              <ul role="listbox" className="max-h-80 overflow-y-auto py-1">
                {suggestions.map((item, i) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={i === highlight}
                      onMouseEnter={() => setHighlight(i)}
                      onClick={() => goSuggestion(item)}
                      className={cn(
                        'flex w-full items-start justify-between gap-2 px-3.5 py-2 text-left',
                        i === highlight && 'bg-[var(--muted)]',
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] font-medium">{item.title}</span>
                        {item.subtitle ? (
                          <span className="block truncate text-[11.5px] text-[var(--text-muted)]">
                            {item.subtitle}
                          </span>
                        ) : null}
                      </span>
                      {item.badge ? (
                        <span className="shrink-0 rounded-full bg-[var(--primary-lt)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent-foreground)]">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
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
