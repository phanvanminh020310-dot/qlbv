'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { RouteProgress } from './route-progress';

/** Bố cục chính: menu dọc cố định trên máy tính, dạng ngăn kéo trên điện thoại. */
export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const desktopSearch = useRef<HTMLInputElement>(null);
  const mobileSearch = useRef<HTMLInputElement>(null);
  const focusWhenOpen = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      if (e.key === 'Escape') setMobileOpen(false);
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (desktopSearch.current?.getClientRects().length) desktopSearch.current.focus();
      else if (mobileSearch.current) mobileSearch.current.focus();
      else { focusWhenOpen.current = true; setMobileOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (mobileOpen && focusWhenOpen.current) mobileSearch.current?.focus();
    focusWhenOpen.current = false;
  }, [mobileOpen]);

  return (
    <div className="app-shell flex min-h-svh bg-[var(--background)]">
      {/* Thanh tiến trình đầu trang khi chuyển trang — phản hồi tức thì cho thao tác của người dùng */}
      <RouteProgress />
      <a href="#app-main" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:rounded-lg focus:bg-[var(--card)] focus:p-3">Đến nội dung chính</a>
      <div className="hidden lg:block">
        <div className="sticky top-0 h-dvh">
          <Sidebar searchRef={desktopSearch} />
        </div>
      </div>

      {mobileOpen ? (
        <div className="app-viewport-fixed fixed inset-x-0 top-0 z-40 overflow-hidden lg:hidden">
          <div className="absolute inset-0 bg-black/45" onClick={() => setMobileOpen(false)} />
          <div className="absolute bottom-0 left-0 top-0">
            <Sidebar searchRef={mobileSearch} onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="app-shell-content flex min-w-0 flex-1 flex-col">
        <Topbar onOpenMenu={() => setMobileOpen(true)} />
        <main id="app-main" tabIndex={-1} className="app-shell-main min-w-0 flex-1 p-3 lg:p-5">{children}</main>
        <footer className="app-shell-footer shrink-0 border-t px-4 py-3 text-center text-[11px] text-[var(--muted-foreground)]">
          QLBS — Phần mềm Quản lý Bệnh viện · Sửa hồ sơ bệnh án · Báo cáo khoa · Thiết kế bản in
        </footer>
      </div>
    </div>
  );
}
