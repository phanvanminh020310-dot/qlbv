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
    <div className="app-viewport-fixed app-safe-overlay fixed inset-x-0 top-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/45 p-4 sm:items-center">
      <div
        ref={dialogRef}
        className={cn(
          'my-4 w-full rounded-[var(--radius-card)] border bg-[var(--card)] shadow-xl',
          sizes[size],
        )}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <div className="flex items-start justify-between gap-4 border-b px-4 py-3">
          <div className="space-y-0.5">
            <h2 id={titleId} className="text-base font-semibold">{title}</h2>
            {description ? (
              <div id={descriptionId} className="text-xs text-[var(--muted-foreground)]">{description}</div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            className="rounded-lg p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Đóng"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="max-h-[calc(var(--qlbs-viewport-height,100dvh)-12rem)] overflow-y-auto px-4 py-4">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t px-4 py-3">{footer}</div> : null}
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
          <button className="min-h-9 rounded-lg border px-3 py-1.5 text-sm hover:bg-[var(--muted)]" onClick={onClose} type="button" data-confirm-cancel>
            {cancelText}
          </button>
          <button
            className={cn(
              'min-h-9 rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50',
              tone === 'danger' ? 'bg-[var(--danger)] text-[var(--primary-foreground)] hover:opacity-90' : 'bg-[var(--primary)] text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]',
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
