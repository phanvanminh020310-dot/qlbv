'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Hộp thoại đơn giản (không phụ thuộc thư viện ngoài) — dùng cho form thêm/sửa.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeDisabled = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  /** Chặn Escape/nút đóng khi mutation chưa thể huỷ an toàn. */
  closeDisabled?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  const titleId = useId();
  const descriptionId = useId();
  onCloseRef.current = onClose;
  closeDisabledRef.current = closeDisabled;

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    const focusFirst = () => {
      const preferred = dialog.querySelector<HTMLElement>('[autofocus],[data-autofocus]')
        ?? dialog.querySelector<HTMLElement>('input:not([disabled])')
        ?? dialog.querySelector<HTMLElement>('select:not([disabled])')
        ?? dialog.querySelector<HTMLElement>('textarea:not([disabled])')
        ?? dialog.querySelector<HTMLElement>('button:not([disabled])')
        ?? dialog.querySelector<HTMLElement>('a[href]');
      (preferred ?? dialog).focus();
    };
    const frame = window.requestAnimationFrame(focusFirst);
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      const openDialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
      if (openDialogs[openDialogs.length - 1] !== dialog) return;
      if (event.key === 'Escape') {
        if (!closeDisabledRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter((item) => item.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [open]);

  if (!open) return null;

  const sizes: Record<string, string> = {
    sm: 'max-w-md',
    md: 'max-w-2xl',
    lg: 'max-w-4xl',
    xl: 'max-w-6xl',
    full: 'max-w-[95vw]',
  };

  return (
    <div className='app-viewport-fixed app-safe-overlay fixed inset-x-0 top-0 z-[100] flex items-center justify-center overflow-hidden bg-[rgb(15_23_42/0.45)] p-3 sm:p-6'>
      <div
        ref={dialogRef}
        className={cn(
          'flex max-h-full w-full flex-col overflow-hidden rounded-lg border bg-[var(--card)] shadow-[0_24px_48px_rgb(15_23_42/0.18)] outline-none',
          sizes[size],
        )}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border-light)] px-4 py-3 sm:px-[18px] sm:py-3.5">
          <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
            <h2 id={titleId} className="text-[15px] font-semibold tracking-[-0.1px]">{title}</h2>
            {description ? (
              <div id={descriptionId} className="text-xs text-[var(--muted-foreground)]">{description}</div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            className="flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Đóng"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-[18px]">{children}</div>
        {footer ? <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[var(--border-light)] bg-[var(--muted)] px-4 py-3 sm:px-[18px] max-sm:[&>button]:h-10 max-sm:[&>button]:flex-1">{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmText = 'Xác nhận',
  cancelText = 'Huỷ',
  loading,
  tone = 'danger',
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
  loading?: boolean;
  /** danger = thao tác phá huỷ (xoá/ghi đè); primary = xác nhận thường. */
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button className="h-8 rounded border bg-[var(--card)] px-3 text-[12.5px] font-medium text-[var(--muted-foreground)] shadow-sm hover:bg-[var(--muted)] hover:text-[var(--foreground)]" onClick={onClose} type="button" data-confirm-cancel>
            {cancelText}
          </button>
          <button
            className={cn(
              'h-8 rounded border px-3 text-[12.5px] font-medium text-white disabled:opacity-50',
              tone === 'danger' ? 'border-[#a82b2b] bg-[var(--danger)] hover:bg-[#a82b2b]' : 'border-[var(--primary-hover)] bg-[var(--primary)] hover:bg-[var(--primary-hover)]',
            )}
            data-confirm-ok
            onClick={onConfirm}
            disabled={loading}
            type="button"
          >
            {loading ? 'Đang xử lý…' : confirmText}
          </button>
        </>
      }
    >
      <div className="whitespace-pre-line text-sm leading-relaxed">{message}</div>
    </Dialog>
  );
}
