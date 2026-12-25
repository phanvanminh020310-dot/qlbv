'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { RouteProgress } from './route-progress';
import { LoadErrorBar } from './load-error-bar';

/** Bố cục chính: menu dọc cố định trên máy tính, dạng ngăn kéo trên điện thoại. */
const RAIL_KEY = 'qlbs.sidebar.rail';

export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  // Rail thu gọn kiểu Gentelella (chỉ desktop): 252px ↔ 64px, nhớ trạng thái như mẫu.
  const [rail, setRail] = useState(false);
  const pendingSearchFocus = useRef(false);
  useEffect(() => {
    try {
      setRail(localStorage.getItem(RAIL_KEY) === '1');
    } catch {
      /* bỏ qua */
    }
  }, []);
  const toggleRail = () =>
    setRail((prev) => {
      try {
        localStorage.setItem(RAIL_KEY, prev ? '0' : '1');
      } catch {
        /* bỏ qua */
      }
      return !prev;
    });
  const expandRail = () => {
    setRail(false);
    try {
      localStorage.setItem(RAIL_KEY, '0');
    } catch {
      /* bỏ qua */
    }
  };
  useEffect(() => {
    if (!rail && pendingSearchFocus.current) {
      pendingSearchFocus.current = false;
      desktopSearch.current?.focus();
    }
  }, [rail]);

  const desktopSearch = useRef<HTMLInputElement>(null);
  const mobileSearch = useRef<HTMLInputElement>(null);
  const mobileDrawer = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  const railRef = useRef(false);
  railRef.current = rail;
  const expandRailRef = useRef(expandRail);
  expandRailRef.current = expandRail;
  const focusWhenOpen = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const activeModal = document.querySelector<HTMLElement>('[aria-modal="true"]');
      if (e.defaultPrevented || (activeModal && activeModal !== mobileDrawer.current)) return;
      if (e.key === 'Escape') setMobileOpen(false);
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (railRef.current) {
        // Đang thu gọn: mở sidebar ra rồi mới đưa con trỏ vào ô tìm chức năng.
        pendingSearchFocus.current = true;
        expandRailRef.current();
      } else if (desktopSearch.current?.getClientRects().length) desktopSearch.current.focus();
      else if (mobileSearch.current) mobileSearch.current.focus();
      else { focusWhenOpen.current = true; setMobileOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!mobileOpen) {
      menuTrigger.current?.focus();
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (mobileSearch.current ?? mobileDrawer.current)?.focus();
    focusWhenOpen.current = false;

    const trapTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !mobileDrawer.current) return;
      const focusable = Array.from(mobileDrawer.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        mobileDrawer.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !mobileDrawer.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !mobileDrawer.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trapTab);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', trapTab);
    };
  }, [mobileOpen]);

  return (
    <div className="app-shell flex min-h-svh bg-[var(--background)]">
      {/* Thanh tiến trình đầu trang khi chuyển trang — phản hồi tức thì cho thao tác của người dùng */}
      <RouteProgress />
      <a href="#app-main" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:rounded-lg focus:bg-[var(--card)] focus:p-3">Đến nội dung chính</a>
      <div className="hidden lg:block">
        <div className="sticky top-0 h-dvh">
          <Sidebar searchRef={desktopSearch} collapsed={rail} onExpand={expandRail} />
        </div>
      </div>

      {mobileOpen ? (
        <div className="app-viewport-fixed fixed inset-x-0 top-0 z-40 overflow-hidden lg:hidden">
          <button type="button" className="absolute inset-0 cursor-default bg-[rgb(15_23_42/0.4)] backdrop-blur-[2px]" aria-label="Đóng menu" onClick={() => setMobileOpen(false)} />
          <div ref={mobileDrawer} role="dialog" aria-modal="true" aria-label="Menu điều hướng" tabIndex={-1} className="absolute bottom-0 left-0 top-0">
            <Sidebar searchRef={mobileSearch} onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="app-shell-content flex min-w-0 flex-1 flex-col">
        <Topbar
          railCollapsed={rail}
          onToggleRail={toggleRail}
          onOpenMenu={(trigger) => { menuTrigger.current = trigger; setMobileOpen(true); }}
        />
        <main id="app-main" tabIndex={-1} className="app-shell-main min-w-0 flex-1 p-3 lg:px-6 lg:pb-10 lg:pt-5">{children}</main>
        <LoadErrorBar />
        <footer className="app-shell-footer shrink-0 border-t border-[var(--border-light)] px-6 py-2 text-center text-xs lg:py-4 text-[var(--text-muted)]">
          Bệnh viện quân y 4
        </footer>
      </div>
    </div>
  );
}
