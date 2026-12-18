'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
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
    'group flex min-h-8 items-center gap-2.5 rounded px-3 py-1.5 text-[13px] transition-colors duration-[120ms] [&_svg]:size-[18px] [&_svg]:shrink-0',
    active
      ? 'bg-[var(--sidebar-active)] font-medium text-white [&_svg]:opacity-85'
      : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-hover)] [&_svg]:opacity-50 hover:[&_svg]:opacity-85',
  );

/** Menu dọc: tự ẩn mục không đủ quyền, tự thu gọn trên màn hình nhỏ. */
export function Sidebar({
  onNavigate,
  searchRef,
  collapsed = false,
  onExpand,
}: {
  onNavigate?: () => void;
  searchRef?: RefObject<HTMLInputElement | null>;
  /** Rail thu gọn 64px kiểu Gentelella (chỉ dùng trên desktop) */
  collapsed?: boolean;
  onExpand?: () => void;
}) {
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

  // ---- Rail thu gọn (Gentelella): tooltip khi rê chuột, flyout submenu khi bấm ----
  interface RailFlyout {
    key: string;
    top: number;
    title: string;
    items?: NavItem[];
    parent?: string;
    utilities?: boolean;
  }
  const [flyout, setFlyout] = useState<RailFlyout | null>(null);
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null);
  const tipTimer = useRef<number | null>(null);
  useEffect(() => {
    setFlyout(null);
    setTip(null);
    if (collapsed) setQuery('');
  }, [collapsed, pathname]);
  useEffect(() => {
    if (!flyout) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-rail-flyout],[data-rail-trigger]')) setFlyout(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFlyout(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [flyout]);
  const clearTip = () => {
    if (tipTimer.current) window.clearTimeout(tipTimer.current);
    tipTimer.current = null;
    setTip(null);
  };
  const tipHandlers = (label: string) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      setTip({ label, top: r.top + r.height / 2, left: 76 });
    },
    onMouseLeave: clearTip,
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      setTip({ label, top: r.top + r.height / 2, left: 76 });
    },
    onBlur: clearTip,
  });
  /**
   * Chú thích tên đầy đủ khi rê chuột/focus vào mục menu bị cắt ngắn (sidebar giữ nguyên độ rộng).
   * Chỉ hiện khi chữ thật sự tràn, sau độ trễ ngắn để không nhấp nháy khi lướt chuột qua menu.
   */
  const labelTipHandlers = (label: string) => {
    const show = (el: HTMLElement, delay: number) => {
      const span = el.querySelector<HTMLElement>('[data-nav-label]');
      if (!span || span.scrollWidth <= span.clientWidth + 1) return;
      const r = el.getBoundingClientRect();
      if (tipTimer.current) window.clearTimeout(tipTimer.current);
      tipTimer.current = window.setTimeout(
        () => setTip({ label, top: r.top + r.height / 2, left: r.right + 8 }),
        delay,
      );
    };
    return {
      onMouseEnter: (e: React.MouseEvent<HTMLElement>) => show(e.currentTarget, 350),
      onMouseLeave: clearTip,
      onFocus: (e: React.FocusEvent<HTMLElement>) => show(e.currentTarget, 0),
      onBlur: clearTip,
    };
  };
  const openFlyout = (e: React.MouseEvent<HTMLElement>, data: Omit<RailFlyout, 'top'>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTip(null);
    setFlyout((prev) =>
      prev?.key === data.key
        ? null
        : { ...data, top: Math.max(8, Math.min(r.top - 6, window.innerHeight - 340)) },
    );
  };
  const railClass = (active: boolean) =>
    cn(
      'group relative flex h-[34px] w-full items-center justify-center rounded transition-colors duration-[120ms] [&_svg]:size-[18px] [&_svg]:shrink-0',
      active
        ? 'bg-[var(--sidebar-active)] text-white [&_svg]:opacity-85'
        : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-hover)] [&_svg]:opacity-50 hover:[&_svg]:opacity-85',
    );
  const railItem = (item: NavItem, parent: string): ReactNode => {
    const Icon = item.icon;
    if (item.children) {
      const childActive = navHrefs(item.children).some((h) => isActive(pathname, h));
      const key = `item:${parent}/${item.label}`;
      return (
        <button
          key={key}
          type="button"
          data-rail-trigger
          aria-label={item.label}
          aria-haspopup="menu"
          aria-expanded={flyout?.key === key}
          onClick={(e) => openFlyout(e, { key, title: item.label, items: item.children, parent: `${parent}/${item.label}` })}
          {...tipHandlers(item.label)}
          className={railClass(childActive || flyout?.key === key)}
        >
          <Icon />
        </button>
      );
    }
    return (
      <Link
        prefetch={false}
        key={item.href}
        href={item.href ?? '#'}
        onClick={onNavigate}
        aria-label={item.label}
        {...tipHandlers(item.label)}
        className={railClass(isActive(pathname, item.href))}
      >
        <Icon />
        <NavLinkSpinner className="absolute text-[var(--primary)]" />
      </Link>
    );
  };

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
              {...labelTipHandlers(item.label)}
              className={cn(
                'group flex min-h-8 w-full items-center gap-2.5 rounded px-3 py-1.5 text-[13px] transition-colors duration-[120ms] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-hover)] [&_svg]:size-[18px] [&_svg]:shrink-0',
                childActive && !expanded ? 'bg-[var(--sidebar-active)] font-medium text-white' : 'text-[var(--sidebar-text)]',
                expanded && 'font-medium',
              )}
            >
              <Icon className="shrink-0 opacity-50 group-hover:opacity-85" />
              <span data-nav-label className="truncate">{item.label}</span>
              <span className="ml-auto flex items-center gap-1">
                {!expanded ? <span className="rounded-[3px] bg-[rgb(255_255_255/0.06)] px-1.5 text-[10px] font-semibold leading-[1.6] tabular-nums text-[var(--sidebar-text)]">{count}</span> : null}
                <ChevronRight className={cn('size-4 shrink-0 opacity-55 transition-transform duration-200', expanded && 'rotate-90 opacity-100')} />
              </span>
            </button>
            {expanded ? <div className="ml-[19px] mt-0.5 space-y-px border-l border-[var(--sidebar-border)] pl-2">{renderItems(item.children, `${parent}/${item.label}`)}</div> : null}
          </div>
        );
      }
      return (
        <Link prefetch={false} key={item.href} href={item.href ?? '#'} onClick={onNavigate} {...labelTipHandlers(item.label)} className={linkClass(isActive(pathname, item.href))}>
          <Icon className="shrink-0" />
          <span data-nav-label className="truncate">{item.label}</span>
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
      {...labelTipHandlers(label)}
      className={cn(
        'group flex min-h-8 w-full items-center gap-2.5 rounded px-3 py-1.5 text-left text-[13px] font-medium transition-colors duration-[120ms] hover:bg-[var(--sidebar-hover)] [&_svg]:size-[18px] [&_svg]:shrink-0',
        active ? 'text-white' : 'text-[var(--sidebar-text-hover)]',
      )}
    >
      <Icon className="shrink-0 opacity-85" />
      <span data-nav-label className="min-w-0 flex-1 truncate">{label}</span>
      {!expanded ? (
        <span className="rounded-[3px] bg-[rgb(255_255_255/0.06)] px-1.5 text-[10px] font-semibold leading-[1.6] text-[var(--sidebar-text)]">
          {count}
        </span>
      ) : null}
      <ChevronRight
        className={cn('size-4 shrink-0 text-[var(--sidebar-text)] opacity-55 transition-transform duration-200', expanded && 'rotate-90 opacity-100')}
      />
    </button>
  );

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col overflow-hidden bg-[var(--sidebar-bg)] text-[var(--sidebar-text)] transition-[width] duration-[220ms] ease-[cubic-bezier(0.2,0,0,1)]',
        collapsed ? 'w-16' : 'w-[252px]',
      )}
    >
      <div
        className={cn(
          'flex h-14 shrink-0 items-center gap-2.5 border-b border-[var(--sidebar-border)] px-4',
          collapsed && 'justify-center px-0',
        )}
        {...(collapsed ? tipHandlers(branding?.name ?? 'QLBS') : {})}
      >
        <div className="relative flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[var(--primary)] text-white">
          <Hospital className="size-4" />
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
        {!collapsed ? (
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold tracking-[-0.2px] text-white">{branding?.name ?? 'QLBS'}</div>
          <div className="truncate text-[11px] text-[var(--sidebar-text)]">
            {branding?.subtitle ?? 'Quản lý bệnh viện'}
          </div>
        </div>
        ) : null}
        {onNavigate && !collapsed ? (
          <button type="button" onClick={onNavigate} className="rounded p-1 text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-white lg:hidden" aria-label="Đóng menu">
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      {collapsed ? (
        <div className="border-b border-[var(--sidebar-border)] px-2 py-2">
          <button
            type="button"
            aria-label="Tìm chức năng"
            {...tipHandlers('Tìm chức năng')}
            onClick={() => {
              onExpand?.();
              window.setTimeout(() => searchRef?.current?.focus(), 240);
            }}
            className={railClass(false)}
          >
            <Search />
          </button>
        </div>
      ) : (
      <div className="flex items-center gap-1 border-b border-[var(--sidebar-border)] px-2 py-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--sidebar-text)]" />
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
            className="h-8 w-full rounded-md border border-[rgb(255_255_255/0.08)] bg-[rgb(255_255_255/0.04)] pl-8 pr-2 text-[13px] text-white outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--sidebar-text)] focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_rgb(26_187_156/0.14)]"
          />
        </div>
        <button
          type="button"
          onClick={collapseAll}
          disabled={!anyOpen}
          title="Thu gọn tất cả nhóm"
          aria-label="Thu gọn tất cả nhóm"
          className="rounded p-1.5 text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-hover)] disabled:opacity-40"
        >
          <ChevronsDownUp className="size-4" />
        </button>
      </div>
      )}

      <nav
        className="thin-scroll flex-1 space-y-0.5 overflow-y-auto px-2 py-2"
        onScroll={clearTip}
      >
        {collapsed ? (
          <>
            {visibleGroups.map((group) => {
              const items = matchItems(group.items);
              if (items.length === 0) return null;
              if (group.collapsible === false) {
                return (
                  <div key={group.label} className="space-y-px pb-1">
                    {items.map((item) => railItem(item, group.label))}
                  </div>
                );
              }
              const GroupIcon = group.icon;
              const key = `group:${group.label}`;
              return (
                <button
                  key={group.label}
                  type="button"
                  data-rail-trigger
                  aria-label={group.label}
                  aria-haspopup="menu"
                  aria-expanded={flyout?.key === key}
                  onClick={(e) => openFlyout(e, { key, title: group.label, items, parent: group.label })}
                  {...tipHandlers(group.label)}
                  className={railClass(group.label === activeGroup || flyout?.key === key)}
                >
                  <GroupIcon />
                </button>
              );
            })}
            {extraUtilities.length > 0 ? (
              <button
                type="button"
                data-rail-trigger
                aria-label={EXTRA_GROUP}
                aria-haspopup="menu"
                aria-expanded={flyout?.key === 'group:extra'}
                onClick={(e) => openFlyout(e, { key: 'group:extra', title: EXTRA_GROUP, utilities: true })}
                {...tipHandlers(EXTRA_GROUP)}
                className={railClass(extraUtilities.some((u) => pathname === u.route) || flyout?.key === 'group:extra')}
              >
                <Blocks />
              </button>
            ) : null}
          </>
        ) : (
          <>

        {visibleGroups.map((group) => {
          const items = matchItems(group.items);
          if (items.length === 0) return null;
          const expanded = groupOpen(group);
          const count = navHrefs(items).length;
          return (
            <div key={group.label} className="space-y-px">
              {group.collapsible === false ? (
                <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-[0.5px] text-[rgb(123_143_163/0.5)]">
                  {group.label}
                </div>
              ) : (
                groupHeader(group.label, group.icon, expanded, count, group.label === activeGroup)
              )}
              {!expanded ? null : (
                <div className={cn('space-y-px', group.collapsible !== false && 'ml-[19px] border-l border-[var(--sidebar-border)] pl-2')}>
                  {renderItems(items, group.label)}
                </div>
              )}
            </div>
          );
        })}
        {extraUtilities.length > 0 && (!q || extraUtilities.some((u) => fold(u.name).includes(q))) ? (
          <div className="space-y-px">
            {groupHeader(
              EXTRA_GROUP,
              Blocks,
              groupOpen({ label: EXTRA_GROUP }),
              extraUtilities.length,
              extraUtilities.some((u) => pathname === u.route),
            )}
            {groupOpen({ label: EXTRA_GROUP }) || extraUtilities.some((u) => pathname === u.route) ? (
              <div className="ml-[19px] space-y-px border-l border-[var(--sidebar-border)] pl-2">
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
                        {...labelTipHandlers(item.name)}
                        className={cn(
                          'group flex min-h-8 items-center gap-2.5 rounded px-3 py-1.5 text-[13px] transition-colors duration-[120ms] [&_svg]:size-[18px] [&_svg]:shrink-0',
                          active
                            ? 'bg-[var(--sidebar-active)] font-medium text-white [&_svg]:opacity-85'
                            : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text-hover)] [&_svg]:opacity-50 hover:[&_svg]:opacity-85',
                        )}
                      >
                        {item.kind === 'BUILTIN' ? (
                          <Blocks className="size-4 shrink-0" />
                        ) : (
                          <Sparkles className="size-4 shrink-0" />
                        )}
                        <span data-nav-label className="truncate">{item.name}</span>
                        {item.badge ? (
                          <span className="ml-auto rounded-[3px] bg-[var(--primary-lt)] px-1.5 text-[10px] font-semibold leading-[1.6] text-[var(--primary)]">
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
          </>
        )}
      </nav>

      {user ? (
        <div className="border-t border-[var(--sidebar-border)] p-2">
          <div
            className={cn(
              'flex items-center gap-2.5 rounded px-2 py-2 transition-colors hover:bg-[var(--sidebar-hover)]',
              collapsed && 'justify-center px-0',
            )}
            {...(collapsed ? tipHandlers(user.fullName) : {})}
          >
            <div className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--primary),var(--primary-hover))] text-xs font-semibold text-white">
              {user.fullName.trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase()}
              <span className="absolute -bottom-px -right-px size-2 rounded-full border-2 border-[var(--sidebar-bg)] bg-[var(--success)]" />
            </div>
            {!collapsed ? (
              <div className="min-w-0">
                <div className="truncate text-[12.5px] font-medium leading-[1.2] text-white">{user.fullName}</div>
                <div className="truncate text-[11px] leading-[1.2] text-[var(--sidebar-text)]">{user.departmentName || user.title || user.username}</div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {collapsed && flyout ? (
        <div
          data-rail-flyout
          role="menu"
          aria-label={flyout.title}
          style={{ top: flyout.top }}
          className="rail-flyout thin-scroll fixed left-[72px] z-[100] max-h-[calc(100dvh-16px)] w-[232px] overflow-y-auto rounded-md border border-[var(--sidebar-border)] bg-[#202b3f] p-2 shadow-[0_8px_24px_rgb(15_23_42/0.28)]"
          onClickCapture={(e) => {
            if ((e.target as HTMLElement).closest('a[href]')) setFlyout(null);
          }}
        >
          <div className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.5px] text-[rgb(123_143_163/0.7)]">
            {flyout.title}
          </div>
          <div className="space-y-px">
            {flyout.utilities
              ? extraUtilities.map((item) => {
                  const active = pathname === item.route;
                  return (
                    <Link
                      prefetch={false}
                      key={item.code}
                      href={item.route ?? '#'}
                      target={item.openInNewTab ? '_blank' : undefined}
                      rel={item.openInNewTab ? 'noreferrer' : undefined}
                      onClick={onNavigate}
                      className={linkClass(active)}
                    >
                      {item.kind === 'BUILTIN' ? <Blocks className="shrink-0" /> : <Sparkles className="shrink-0" />}
                      <span data-nav-label className="truncate">{item.name}</span>
                      {item.badge ? (
                        <span className="ml-auto rounded-[3px] bg-[var(--primary-lt)] px-1.5 text-[10px] font-semibold leading-[1.6] text-[var(--primary)]">
                          {item.badge}
                        </span>
                      ) : null}
                    </Link>
                  );
                })
              : renderItems(flyout.items ?? [], flyout.parent ?? flyout.title)}
          </div>
        </div>
      ) : null}

      {tip && !flyout ? (
        <div
          role="tooltip"
          style={{ top: tip.top, left: tip.left }}
          className="rail-tip pointer-events-none fixed z-[110] max-w-[min(320px,calc(100vw-16px))] -translate-y-1/2 whitespace-normal break-words rounded bg-[var(--foreground)] px-[9px] py-[5px] text-[11.5px] font-medium leading-snug text-[var(--background)] shadow-[0_2px_8px_rgb(15_23_42/0.18)]"
        >
          {tip.label}
        </div>
      ) : null}
    </aside>
  );
}
