'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ConfirmDialog } from './dialog';

/**
 * Thay thế window.confirm bằng hộp thoại của hệ thống (design brief §6.1):
 * - nêu rõ đối tượng + phạm vi bị tác động, không chặn luồng JS của trình duyệt;
 * - giữ focus trong hộp thoại, Esc = Huỷ, trả focus về nút đã bấm;
 * - hiển thị được cả khi trang đang ở chế độ toàn màn hình (portal vào fullscreenElement).
 *
 * Dùng: `if (!(await confirmAction({ title: 'Xoá mẫu', message: `Xoá mẫu “${name}”?` }))) return;`
 */
export type ConfirmOptions = {
  title: string;
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'primary';
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

let pushRequest: ((request: Pending) => void) | null = null;
const queue: Pending[] = [];

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const request: Pending = { tone: 'danger', confirmText: 'Xoá', ...options, resolve };
    if (pushRequest) pushRequest(request);
    else if (typeof window !== 'undefined') queue.push(request);
    else resolve(false);
  });
}

export function ConfirmHost() {
  const [items, setItems] = useState<Pending[]>([]);
  const [target, setTarget] = useState<Element | null>(null);

  useEffect(() => {
    pushRequest = (request) => setItems((current) => [...current, request]);
    if (queue.length) setItems((current) => [...current, ...queue.splice(0)]);
    return () => {
      pushRequest = null;
    };
  }, []);

  const current = items[0];

  useEffect(() => {
    if (!current) return;
    const sync = () => setTarget(document.fullscreenElement ?? document.body);
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, [current]);

  if (!current || !target) return null;

  const settle = (ok: boolean) => {
    current.resolve(ok);
    setItems((list) => list.slice(1));
  };

  return createPortal(
    <div className="relative z-[120]" data-confirm-host>
      <ConfirmDialog
        open
        title={current.title}
        message={current.message}
        confirmText={current.confirmText}
        cancelText={current.cancelText}
        tone={current.tone}
        onConfirm={() => settle(true)}
        onClose={() => settle(false)}
      />
    </div>,
    target,
  );
}
