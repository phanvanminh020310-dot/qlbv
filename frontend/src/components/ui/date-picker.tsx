'use client';

import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAY_FULL = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const MONTHS = Array.from({ length: 12 }, (_, i) => `Tháng ${i + 1}`);

const pad = (n: number) => String(n).padStart(2, '0');
export const toISODate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseISODate = (iso: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
};
const addDays = (iso: string, n: number) => {
  const d = parseISODate(iso) ?? new Date();
  d.setDate(d.getDate() + n);
  return toISODate(d);
};
export const formatViDate = (iso: string) => {
  const d = parseISODate(iso);
  return d ? `${WEEKDAY_FULL[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : iso;
};

/**
 * Bộ chọn ngày dùng chung (lịch popup kiểu Gentelella) thay cho <input type="date"> gốc.
 * Ô gốc sửa từng đoạn ngày/tháng/năm và trả giá trị rỗng giữa chừng khiến trang mất dữ liệu,
 * bố cục "nhảy lung tung"; component này chỉ phát ngày ISO hợp lệ khi người dùng chọn xong.
 * Có chọn nhanh Hôm qua/Hôm nay/Ngày mai, chuyển tháng/năm, và gõ tay dd/mm/yyyy.
 */
export function DatePicker({
  value,
  onChange,
  min,
  max,
  disabled,
  className,
  id,
  'aria-label': ariaLabel = 'Chọn ngày',
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  const today = toISODate(new Date());
  const selected = parseISODate(value) ?? new Date();
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState(() => ({ year: selected.getFullYear(), month: selected.getMonth() }));
  const [typed, setTyped] = React.useState('');
  const [typedError, setTypedError] = React.useState(false);
  const [rect, setRect] = React.useState<{ left: number; top: number; up: boolean } | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const panel = React.useRef<HTMLDivElement>(null);

  const inRange = React.useCallback(
    (iso: string) => (!min || iso >= min) && (!max || iso <= max),
    [min, max],
  );
  const pick = (iso: string) => {
    if (!inRange(iso)) return;
    onChange(iso);
    setOpen(false);
    trigger.current?.focus();
  };

  const place = React.useCallback(() => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    setRect({ left: r.left, top: below < 400 && r.top > below ? r.top : r.bottom, up: below < 400 && r.top > below });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const d = parseISODate(value) ?? new Date();
    setView({ year: d.getFullYear(), month: d.getMonth() });
    setTyped(`${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`);
    setTypedError(false);
    place();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || trigger.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place, value]);

  const moveMonth = (n: number) =>
    setView((v) => {
      const d = new Date(v.year, v.month + n, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  const first = new Date(view.year, view.month, 1);
  const startOffset = (first.getDay() + 6) % 7; // tuần bắt đầu thứ hai
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(view.year, view.month, 1 - startOffset + i);
    return { iso: toISODate(d), day: d.getDate(), inMonth: d.getMonth() === view.month, weekend: d.getDay() === 0 || d.getDay() === 6 };
  });
  const years = Array.from({ length: 11 }, (_, i) => view.year - 5 + i);

  const submitTyped = () => {
    const m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(typed.trim());
    const iso = m ? `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}` : '';
    if (!iso || !parseISODate(iso) || !inRange(iso)) {
      setTypedError(true);
      return;
    }
    pick(iso);
  };

  const quick = [
    { label: 'Hôm qua', iso: addDays(today, -1) },
    { label: 'Hôm nay', iso: today },
    { label: 'Ngày mai', iso: addDays(today, 1) },
  ];

  return (
    <>
      <div className={cn('flex items-stretch', className)}>
        <button
          type="button"
          disabled={disabled || !inRange(addDays(value, -1))}
          aria-label="Ngày trước"
          title="Ngày trước"
          onClick={() => pick(addDays(value, -1))}
          className="flex w-8 shrink-0 items-center justify-center rounded-l border border-r-0 bg-[var(--card)] text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--accent-foreground)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="size-4" />
        </button>
        <button
          ref={trigger}
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex h-9 min-w-0 flex-1 items-center gap-2 border bg-[var(--card)] px-2.5 text-left text-[13px] font-medium transition-[border-color,box-shadow] duration-150 hover:not-focus:border-[var(--text-muted)] focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_var(--ring)] focus:outline-none disabled:cursor-not-allowed disabled:bg-[var(--muted)]"
        >
          <CalendarDays className="size-4 shrink-0 text-[var(--accent-foreground)]" />
          <span className="min-w-0 flex-1 truncate tabular-nums">{formatViDate(value)}</span>
          <ChevronDown className="size-4 shrink-0 text-[var(--muted-foreground)]" />
        </button>
        <button
          type="button"
          disabled={disabled || !inRange(addDays(value, 1))}
          aria-label="Ngày sau"
          title="Ngày sau"
          onClick={() => pick(addDays(value, 1))}
          className="flex w-8 shrink-0 items-center justify-center rounded-r border border-l-0 bg-[var(--card)] text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--accent-foreground)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      {open && rect
        ? createPortal(
            <div
              ref={panel}
              role="dialog"
              aria-label={ariaLabel}
              className="fixed z-[300] w-[308px] max-w-[calc(100vw-16px)] rounded-md border bg-[var(--card)] p-3 shadow-[0_8px_24px_rgb(15_23_42/0.14)]"
              style={{
                left: Math.max(8, Math.min(rect.left, window.innerWidth - 316)),
                ...(rect.up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.top + 4 }),
              }}
            >
              <div className="mb-2 flex gap-1.5">
                {quick.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    disabled={!inRange(q.iso)}
                    onClick={() => pick(q.iso)}
                    className={cn(
                      'h-8 flex-1 rounded border text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                      q.iso === value
                        ? 'border-[var(--primary)] bg-[var(--primary-lt)] text-[var(--accent-foreground)]'
                        : 'hover:border-[var(--primary)] hover:text-[var(--accent-foreground)]',
                    )}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              <div className="mb-1.5 flex items-center gap-1.5">
                <button type="button" aria-label="Tháng trước" onClick={() => moveMonth(-1)} className="flex size-8 shrink-0 items-center justify-center rounded hover:bg-[var(--muted)]">
                  <ChevronLeft className="size-4" />
                </button>
                <select
                  aria-label="Tháng"
                  value={view.month}
                  onChange={(e) => setView((v) => ({ ...v, month: Number(e.target.value) }))}
                  className="h-8 min-w-0 flex-1 rounded border bg-[var(--card)] px-1.5 text-[13px] font-semibold outline-none focus:border-[var(--primary)]"
                >
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i}>{m}</option>
                  ))}
                </select>
                <select
                  aria-label="Năm"
                  value={view.year}
                  onChange={(e) => setView((v) => ({ ...v, year: Number(e.target.value) }))}
                  className="h-8 w-[84px] shrink-0 rounded border bg-[var(--card)] px-1.5 text-[13px] font-semibold outline-none focus:border-[var(--primary)]"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <button type="button" aria-label="Tháng sau" onClick={() => moveMonth(1)} className="flex size-8 shrink-0 items-center justify-center rounded hover:bg-[var(--muted)]">
                  <ChevronRight className="size-4" />
                </button>
              </div>
              <div className="grid grid-cols-7 text-center text-[10.5px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="py-1">{w}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-0.5">
                {cells.map((c) => {
                  const isSel = c.iso === value;
                  const isToday = c.iso === today;
                  const ok = inRange(c.iso);
                  return (
                    <button
                      key={c.iso}
                      type="button"
                      disabled={!ok}
                      aria-label={formatViDate(c.iso)}
                      aria-pressed={isSel}
                      onClick={() => pick(c.iso)}
                      className={cn(
                        'flex h-9 items-center justify-center rounded text-[13px] tabular-nums transition-colors',
                        !c.inMonth && 'text-[var(--text-disabled)]',
                        c.weekend && c.inMonth && !isSel && 'text-[#d63939] dark:text-[#ff8787]',
                        ok && !isSel && 'hover:bg-[var(--primary-lt)] hover:text-[var(--accent-foreground)]',
                        isToday && !isSel && 'font-bold text-[var(--accent-foreground)] ring-1 ring-inset ring-[var(--primary)]',
                        isSel && 'bg-[var(--primary)] font-bold text-white shadow-sm',
                        !ok && 'cursor-not-allowed opacity-35',
                      )}
                    >
                      {c.day}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2.5 flex items-center gap-1.5 border-t border-[var(--border-light)] pt-2.5">
                <input
                  value={typed}
                  onChange={(e) => { setTyped(e.target.value); setTypedError(false); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitTyped(); } }}
                  placeholder="dd/mm/yyyy"
                  inputMode="numeric"
                  aria-label="Gõ ngày dd/mm/yyyy"
                  className={cn(
                    'h-8 min-w-0 flex-1 rounded border bg-[var(--card)] px-2 text-[13px] tabular-nums outline-none focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_var(--ring)]',
                    typedError && 'border-red-500',
                  )}
                />
                <button
                  type="button"
                  onClick={submitTyped}
                  className="h-8 shrink-0 rounded bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-white transition-colors hover:bg-[var(--primary-hover)]"
                >
                  Chọn ngày
                </button>
              </div>
              {typedError ? (
                <p className="mt-1.5 text-[11.5px] text-red-600 dark:text-red-400">
                  Ngày không hợp lệ{max ? ` hoặc sau ${formatViDate(max)}` : ''} — nhập dạng dd/mm/yyyy.
                </p>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
