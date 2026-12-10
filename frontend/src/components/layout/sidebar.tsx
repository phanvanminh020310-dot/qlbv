'use client';

import { useDeferredValue, useEffect, useMemo, useState, type ReactNode, type Ref } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Blocks, ChevronRight, ChevronsDownUp, Hospital, Search, Sparkles, X } from 'lucide-react';
import { NAV_GROUPS, navHrefs, type NavGroup, type NavItem } from './nav';
import { apiFetch } from '@/lib/api';
import { getPublicBranding, PUBLIC_BRANDING_QUERY } from '@/lib/branding';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { NavLinkSpinner } from './nav-link-spinner';

/**
 * Tải trước (prefetch) JavaScript của trang đích khi trình duyệt rảnh.
 *
 * Trước đây mọi liên kết menu đặt `prefetch={false}` nên khi đang ở trang A mà bấm sang trang B,
 * trình duyệt phải tải toàn bộ JS của B (~500 KB) ngay lúc bấm → màn hình trắng 1–2 giây.
 * Tải trước trong lúc rảnh làm thao tác chuyển trang gần như tức thì, mà không tranh băng thông
 * của trang đang xem (dùng requestIdleCallback, chờ trang hiện tại tải xong mới chạy).
 *
 * Vẫn giữ đường thoát: trình duyệt bật tiết kiệm dữ liệu hoặc mạng chậm (2G/3G) thì KHÔNG tải trước.
 */
function useIdlePrefetch(hrefs: string[]): void {
  const router = useRouter();
  const key = hrefs.join('|');
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    };
    // Tiết kiệm dữ liệu hoặc mạng chậm → không tải trước (tránh tốn 4G của người dùng).
    if (nav.connection?.saveData) return;
    if (/^(slow-)?2g$|^3g$/.test(nav.connection?.effectiveType ?? '')) return;

    const list = key.split('|').filter(Boolean);
    // Giới hạn 20 trang đầu để không mở quá nhiều kết nối cùng lúc.
    const targets = list.slice(0, 20);
    let cancelled = false;
    const idle: IdleRequestCallback = (deadline) => {
      for (const href of targets) {
        if (cancelled || deadline.timeRemaining() <= 2) break;
        router.prefetch(href);
      }
    };

    // Safari cũ (và một số trình duyệt nhúng) chưa có requestIdleCallback → dùng setTimeout.
    const hasIdle = typeof (window as Window & { requestIdleCallback?: unknown }).requestIdleCallback === 'function';
    let handle: number;
    if (hasIdle) {
      handle = window.requestIdleCallback(idle, { timeout: 2500 });
    } else {
      handle = window.setTimeout(
        () => idle({ timeRemaining: () => 8, didTimeout: true } as IdleDeadline),
        1200,
      );
    }

    return () => {
      cancelled = true;
      if (hasIdle) window.cancelIdleCallback(handle);
      else clearTimeout(handle);
    };
  }, [key, router]);
}

interface UtilityMenuItem {
  id: number;
  code: string;
  name: string;
  route: string | null;
  badge?: string | null;
  openInNewTab?: boolean;
  kind?: string;
  placement?: string;
}

const staticHrefs = new Set(NAV_GROUPS.flatMap(g => navHrefs(g.items)));
const OPEN_KEY = 'qlbs.sidebar.open';
/** Khoá nhớ trạng thái mở của nhóm phân hệ (tách với mục cha con) */
const groupKey = (label: string) => `group:${label}`;
const EXTRA_GROUP = 'Tiện ích mở rộng';

/** So khớp không dấu để tìm nhanh chức năng */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

function isActive(pathname: string, href?: string): boolean {
  if (!href) return false;
  return pathname === href || (href !== '/dashboard' && pathname.startsWith(href) && href.split('/').length > 2);
}

const linkClass = (active: boolean) =>
  cn(
    'flex items-center gap-2.5 rounded-sm border-l-2 px-2.5 py-1.5 text-sm transition-colors',
    active
      ? 'border-[var(--primary)] bg-[var(--card)] font-semibold text-[var(--accent-foreground)]'
      : 'border-transparent text-[var(--foreground)] hover:bg-[var(--card)]/70',
  );

/** Menu dọc: tự ẩn mục không đủ quyền, tự thu gọn trên màn hình nhỏ. */
export function Sidebar({ onNavigate, searchRef }: { onNavigate?: () => void; searchRef?: Ref<HTMLInputElement> }) {
  const pathname = usePathname();
  const can = useAuth((s) => s.can);
  const user = useAuth((s) => s.user);
  const { data: branding } = useQuery({
    queryKey: PUBLIC_BRANDING_QUERY,
    queryFn: getPublicBranding,
    staleTime: 300_000,
  });

  // Tiện ích mở rộng do quản trị viên khai báo — menu hiện theo quyền của từng người
  const { data: utilities } = useQuery({
    queryKey: ['utilities-menu', user?.id],
    enabled: !!user,
    queryFn: () => apiFetch<UtilityMenuItem[]>('/utilities/menu?placement=sidebar'),
    staleTime: 120_000,
  });


  // Mục cha đang mở — nhớ giữa các lần tải trang; tự mở khi đang ở trang con
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      setOpen(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') as Record<string, boolean>);
    } catch {
      /* bỏ qua */
    }
  }, []);
  const toggle = (label: string, value: boolean) => setMany({ [label]: value });
  const setMany = (patch: Record<string, boolean>) =>
    setOpen((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        /* bỏ qua */
      }
      return next;
    });

  /** Lọc theo quyền; mục cha chỉ hiện khi còn ít nhất 1 mục con */
  const visibleGroups = useMemo(() => {
    const isAdmin = !!user?.isSuperAdmin || (user?.roles ?? []).includes('ADMIN');
    const visible = (items: NavItem[]): NavItem[] =>
      items.flatMap((item) => {
        if (item.adminOnly && !isAdmin) return [];
        if (
          (item.permission || item.anyPermissions?.length) &&
          !(item.permission && can(item.permission)) &&
          !item.anyPermissions?.some((p) => can(p))
        )
          return [];
        if (item.children) {
          const children = visible(item.children);
          return children.length ? [{ ...item, children }] : [];
        }
        return [item];
      });
    return NAV_GROUPS.map(group => ({ ...group, items: visible(group.items) }));
  }, [user, can]);

  // Tải trước JS của các trang người dùng CÓ QUYỀN vào, trong lúc trình duyệt rảnh.
  // Nhờ vậy bấm menu là chuyển ngay thay vì chờ tải ~500 KB JS (trước đây prefetch={false}).
  const prefetchTargets = useMemo(
    () => visibleGroups.flatMap((group) => navHrefs(group.items)).filter((href) => href.startsWith('/')),
    [visibleGroups],
  );
  useIdlePrefetch(prefetchTargets);
  const extraUtilities = (utilities ?? []).filter(
    (u) => u.route && !staticHrefs.has(u.route),
  );

  // Tìm nhanh: lọc mục theo tên (không dấu), tự mở mọi nhóm có kết quả
  const [query, setQuery] = useState('');
  const q = fold(useDeferredValue(query).trim());
  const matchItems = (items: NavItem[]): NavItem[] =>
    !q
      ? items
      : items.flatMap((item) => {
          if (fold(item.label).includes(q)) return [item];
          if (item.children) {
            const children = matchItems(item.children);
            return children.length ? [{ ...item, children }] : [];
          }
          return [];
        });

  /** Nhóm phân hệ chứa trang đang mở → tự mở nhóm đó khi chuyển trang */
  const activeGroup = useMemo(
    () => NAV_GROUPS.find((g) => navHrefs(g.items).some((h) => isActive(pathname, h)))?.label ?? null,
    [pathname],
  );
  useEffect(() => {
    if (!activeGroup) return;
    setOpen((prev) => {
      if (prev[groupKey(activeGroup)]) return prev;
      const next = { ...prev, [groupKey(activeGroup)]: true };
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        /* bỏ qua */
      }
      return next;
    });
  }, [activeGroup]);
  const groupOpen = (group: Pick<NavGroup, 'label' | 'collapsible'>) =>
    group.collapsible === false || !!q || (open[groupKey(group.label)] ?? group.label === activeGroup);
  const collapseAll = () =>
    setMany(
      Object.fromEntries(
        [...NAV_GROUPS.map((g) => g.label), EXTRA_GROUP]
          .filter((l) => l !== activeGroup)
          .map((l) => [groupKey(l), false]),
      ),
    );
  const anyOpen = [...NAV_GROUPS, { label: EXTRA_GROUP, collapsible: true }].some(
    (g) => g.collapsible !== false && g.label !== activeGroup && open[groupKey(g.label)],
  );

  /**
   * Menu nhiều cấp (mục cha có `children` lồng nhau bao nhiêu cấp cũng được). Bấm mục cha để mở/thu
   * menu con; trong cùng một cấp chỉ mở một mục cha (accordion) cho gọn. Mục cha chứa trang đang mở
   * tự mở và được tô đậm khi đang thu gọn. Trạng thái nhớ trong localStorage theo đường dẫn cha.
   */
  const subKey = (parent: string, label: string) => `sub:${parent}/${label}`;
  const renderItems = (items: NavItem[], parent: string): ReactNode =>
    items.map((item) => {
      const Icon = item.icon;
      if (item.children) {
        const key = subKey(parent, item.label);
        const childActive = navHrefs(item.children).some((h) => isActive(pathname, h));
        const expanded = !!q || (open[key] ?? open[item.label] ?? childActive);
        const count = navHrefs(item.children).length;
        const siblings = items.filter((x) => x.children && x.label !== item.label).map((x) => subKey(parent, x.label));
        return (
          <div key={key}>
            <button
              type="button"
              onClick={() => setMany(expanded ? { [key]: false } : { [key]: true, ...Object.fromEntries(siblings.map((k) => [k, false])) })}
              aria-expanded={expanded}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors hover:bg-[var(--muted)]',
                childActive && !expanded ? 'bg-[var(--accent)]/60 font-semibold text-[var(--primary)]' : 'text-[var(--foreground)]',
                expanded && 'font-medium',
              )}
            >
              <Icon className="size-4 shrink-0" />
              <span className="truncate">{item.label}</span>
              <span className="ml-auto flex items-center gap-1">
                {!expanded ? <span className="rounded-full bg-[var(--muted)] px-1.5 text-[10px] tabular-nums text-[var(--muted-foreground)]">{count}</span> : null}
                <ChevronRight className={cn('size-4 shrink-0 transition-transform', expanded && 'rotate-90')} />
              </span>
            </button>
            {expanded ? <div className="ml-4 mt-1 space-y-1 border-l pl-2">{renderItems(item.children, `${parent}/${item.label}`)}</div> : null}
          </div>
        );
      }
      return (
        <Link prefetch={false} key={item.href} href={item.href ?? '#'} onClick={onNavigate} className={linkClass(isActive(pathname, item.href))}>
          <Icon className="size-4 shrink-0" />
          <span className="truncate">{item.label}</span>
          {/* Vòng xoay hiện ngay trên mục vừa bấm, trước cả khi trang đích tải xong */}
          <NavLinkSpinner className="ml-auto text-[var(--primary)]" />
        </Link>
      );
    });

  const groupHeader = (label: string, Icon: NavGroup['icon'], expanded: boolean, count: number, active: boolean) => (
    <button
      type="button"
      onClick={() => toggle(groupKey(label), !expanded)}
      aria-expanded={expanded}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-semibold transition-colors hover:bg-[var(--muted)]',
        active ? 'text-[var(--primary)]' : 'text-[var(--foreground)]',
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!expanded ? (
        <span className="rounded-full bg-[var(--muted)] px-1.5 text-[10px] font-medium text-[var(--muted-foreground)]">
          {count}
        </span>
      ) : null}
      <ChevronRight
        className={cn('size-4 shrink-0 text-[var(--muted-foreground)] transition-transform', expanded && 'rotate-90')}
      />
    </button>
  );

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r bg-[var(--sidebar)]">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <div className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--primary)] text-white">
          <Hospital className="size-5" />
          {branding?.logo ? (
            <img
              src={branding.logo}
              alt=""
              className="absolute inset-0 size-full bg-white object-contain"
              onError={(event) => {
                event.currentTarget.style.display = 'none';
              }}
            />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{branding?.name ?? 'QLBS'}</div>
          <div className="truncate text-[11px] text-[var(--muted-foreground)]">
            {branding?.subtitle ?? 'Quản lý bệnh viện'}
          </div>
        </div>
        {onNavigate ? (
          <button type="button" onClick={onNavigate} className="rounded-lg p-1 lg:hidden" aria-label="Đóng menu">
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      <div className="flex items-center gap-1 border-b px-3 py-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input
            ref={searchRef}
            aria-keyshortcuts="Control+k Meta+k"
            title="Tìm chức năng (Ctrl+K hoặc ⌘K)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('');
            }}
            placeholder="Tìm chức năng…"
            aria-label="Tìm chức năng trong menu"
            className="h-8 w-full rounded-lg border bg-[var(--background)] pl-7 pr-2 text-xs outline-none focus:ring-2 focus:ring-[var(--ring)]"
          />
        </div>
        <button
          type="button"
          onClick={collapseAll}
          disabled={!anyOpen}
          title="Thu gọn tất cả nhóm"
          aria-label="Thu gọn tất cả nhóm"
          className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-40"
        >
          <ChevronsDownUp className="size-4" />
        </button>
      </div>

      <nav className="thin-scroll flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {visibleGroups.map((group) => {
          const items = matchItems(group.items);
          if (items.length === 0) return null;
          const expanded = groupOpen(group);
          const count = navHrefs(items).length;
          return (
            <div key={group.label} className="space-y-1">
              {group.collapsible === false ? (
                <div className="px-2 pb-0.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  {group.label}
                </div>
              ) : (
                groupHeader(group.label, group.icon, expanded, count, group.label === activeGroup)
              )}
              {!expanded ? null : (
                <div className={cn('space-y-1', group.collapsible !== false && 'ml-3 border-l pl-2')}>
                  {renderItems(items, group.label)}
                </div>
              )}
            </div>
          );
        })}
        {extraUtilities.length > 0 && (!q || extraUtilities.some((u) => fold(u.name).includes(q))) ? (
          <div className="space-y-1">
            {groupHeader(
              EXTRA_GROUP,
              Blocks,
              groupOpen({ label: EXTRA_GROUP }),
              extraUtilities.length,
              extraUtilities.some((u) => pathname === u.route),
            )}
            {groupOpen({ label: EXTRA_GROUP }) || extraUtilities.some((u) => pathname === u.route) ? (
              <div className="ml-3 space-y-1 border-l pl-2">
                {extraUtilities
                  .filter((u) => !q || fold(u.name).includes(q))
                  .map((item) => {
                    const active = pathname === item.route;
                    return (
                      <Link
                        prefetch={false}
                        key={item.code}
                        href={item.route ?? '#'}
                        target={item.openInNewTab ? '_blank' : undefined}
                        rel={item.openInNewTab ? 'noreferrer' : undefined}
                        onClick={onNavigate}
                        className={cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
                          active
                            ? 'bg-[var(--accent)] font-semibold text-[var(--accent-foreground)]'
                            : 'text-[var(--foreground)] hover:bg-[var(--muted)]',
                        )}
                      >
                        {item.kind === 'BUILTIN' ? (
                          <Blocks className="size-4 shrink-0" />
                        ) : (
                          <Sparkles className="size-4 shrink-0" />
                        )}
                        <span className="truncate">{item.name}</span>
                        {item.badge ? (
                          <span className="ml-auto rounded-full bg-[var(--accent)] px-1.5 text-[10px] text-[var(--accent-foreground)]">
                            {item.badge}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
              </div>
            ) : null}
          </div>
        ) : null}
      </nav>

      {user ? (
        <div className="border-t px-4 py-3 text-[11px] text-[var(--muted-foreground)]">
          <div className="truncate font-medium text-[var(--foreground)]">{user.fullName}</div>
          <div className="truncate">{user.departmentName || user.title || user.username}</div>
        </div>
      ) : null}
    </aside>
  );
}
