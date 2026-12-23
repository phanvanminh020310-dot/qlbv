'use client';

import { Check, ChevronDown, Search, X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

export interface SearchOption {
  value: string;
  label: string;
  /** Dòng phụ (khoa, tài khoản, chức vụ…) — cũng được tìm kiếm */
  hint?: string;
  disabled?: boolean;
}

/** Bỏ dấu tiếng Việt + chữ thường để tìm "nguyen van a" ra "Nguyễn Văn A" */
export const foldVi = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Lọc theo mọi từ khoá (không dấu), so khớp cả nhãn lẫn dòng phụ */
export function filterOptions<T extends SearchOption>(options: T[], query: string): T[] {
  const words = foldVi(query).split(/\s+/).filter(Boolean);
  if (!words.length) return options;
  return options.filter((o) => {
    const hay = foldVi(`${o.label} ${o.hint ?? ''} ${o.value}`);
    return words.every((w) => hay.includes(w));
  });
}

const MAX_RENDER = 300;

type BaseProps = {
  options: SearchOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
  /** Không cho chọn rỗng (ẩn nút xoá) */
  required?: boolean;
  /**
   * Tìm phía máy chủ: mỗi lần gõ sẽ gọi hàm này (bên gọi tự debounce rồi nạp lại `options`).
   * Khi có hàm này, component KHÔNG lọc lại phía trình duyệt — danh sách máy chủ trả về hiện nguyên.
   */
  onQueryChange?: (query: string) => void;
  /** Đang chờ máy chủ trả kết quả tìm kiếm */
  loading?: boolean;
};
type SingleProps = BaseProps & { multiple?: false; value: string; onChange: (value: string) => void };
type MultiProps = BaseProps & { multiple: true; value: string[]; onChange: (value: string[]) => void };

/**
 * Ô chọn có tìm kiếm — thay cho <select> khi danh sách dài (nhân viên, khoa, danh mục…).
 * Gõ không dấu vẫn tìm được; ↑ ↓ Enter để chọn, Esc để đóng. Danh sách nổi trên cả hộp thoại.
 */
export function SearchSelect(props: SingleProps | MultiProps) {
  const { options, placeholder = '— Chọn —', searchPlaceholder = 'Gõ để tìm…', disabled, className, id, required, onQueryChange, loading } = props;
  const multiple = props.multiple === true;
  const selected = React.useMemo(() => new Set(multiple ? (props.value as string[]) : props.value ? [props.value as string] : []), [multiple, props.value]);
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState('');
  const [active, setActive] = React.useState(0);
  const [rect, setRect] = React.useState<{ left: number; top: number; width: number; up: boolean; maxH: number } | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const panel = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);

  const filtered = React.useMemo(
    () => (onQueryChange ? options : filterOptions(options, q)),
    [options, q, onQueryChange],
  );
  const shown = filtered.slice(0, MAX_RENDER);
  const byValue = React.useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);

  const place = React.useCallback(() => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const up = below < 260 && r.top > below;
    setRect({ left: r.left, top: up ? r.top : r.bottom, width: Math.max(r.width, 260), up, maxH: Math.max(160, Math.min(380, (up ? r.top : below) - 12)) });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    place();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || trigger.current?.contains(t)) return;
      setOpen(false);
    };
    const onMove = (e: Event) => {
      if (panel.current && e.target instanceof Node && panel.current.contains(e.target)) return;
      place();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, place]);

  React.useEffect(() => setActive(0), [q, open]);
  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (o: SearchOption) => {
    if (o.disabled) return;
    if (multiple) {
      const next = new Set(selected);
      if (next.has(o.value)) next.delete(o.value);
      else next.add(o.value);
      (props.onChange as (v: string[]) => void)(options.filter((x) => next.has(x.value)).map((x) => x.value).concat([...next].filter((v) => !byValue.has(v))));
    } else {
      (props.onChange as (v: string) => void)(o.value);
      setOpen(false);
      setQ('');
      trigger.current?.focus();
    }
  };
  const clear = () => (multiple ? (props.onChange as (v: string[]) => void)([]) : (props.onChange as (v: string) => void)(''));

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, shown.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (shown[active]) pick(shown[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
  };

  const labels = [...selected].map((v) => byValue.get(v)?.label ?? v);
  const summary = multiple
    ? labels.length === 0
      ? ''
      : labels.length <= 2
        ? labels.join(', ')
        : `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`
    : labels[0] ?? '';

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={props['aria-label']}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey))) {
            e.preventDefault();
            if (e.key.length === 1) setQ(e.key);
            setOpen(true);
          }
        }}
        className={cn(
          'flex h-9 w-full items-center gap-1 rounded border bg-[var(--card)] px-3 text-left text-[13px] transition-[border-color,box-shadow] duration-150 hover:not-focus:border-[var(--text-muted)] focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_var(--ring)] focus:outline-none disabled:cursor-not-allowed disabled:bg-[var(--muted)] disabled:text-[var(--text-muted)]',
          className,
        )}
      >
        <span className={cn('min-w-0 flex-1 truncate', !summary && 'text-[var(--text-disabled)]')} title={labels.join(', ')}>
          {summary || placeholder}
        </span>
        {multiple && selected.size > 0 ? <span className="rounded-[10px] bg-[var(--primary-lt)] px-1.5 text-[10px] font-semibold leading-[1.6] text-[var(--accent-foreground)]">{selected.size}</span> : null}
        {!required && selected.size > 0 && !disabled ? (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Bỏ chọn"
            className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[var(--card)] hover:text-red-600"
            onClick={(e) => {
              e.stopPropagation();
              clear();
            }}
          >
            <X className="size-3.5" />
          </span>
        ) : null}
        <ChevronDown className="size-4 shrink-0 text-[var(--muted-foreground)]" />
      </button>
      {open && rect
        ? createPortal(
            <div
              ref={panel}
              role="listbox"
              aria-multiselectable={multiple || undefined}
              className="fixed z-[300] flex flex-col overflow-hidden rounded-md border bg-[var(--card)] p-1 shadow-[0_8px_24px_rgb(15_23_42/0.12)]"
              style={{ left: Math.min(rect.left, window.innerWidth - rect.width - 8), width: rect.width, maxHeight: rect.maxH, ...(rect.up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.top + 4 }) }}
              onKeyDown={onKey}
            >
              <div className="flex items-center gap-2 border-b border-[var(--border-light)] px-2.5 py-1.5">
                <Search className="size-4 shrink-0 text-[var(--muted-foreground)]" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    onQueryChange?.(e.target.value);
                  }}
                  placeholder={searchPlaceholder}
                  className="h-8 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--text-disabled)]"
                  aria-label="Tìm kiếm"
                />
                <span className="shrink-0 text-[11px] text-[var(--muted-foreground)]">
                  {loading ? 'Đang tìm…' : filtered.length}
                </span>
              </div>
              {multiple ? (
                <div className="flex gap-3 border-b px-3 py-1 text-[11px]">
                  <button type="button" className="font-medium text-[var(--accent-foreground)] hover:underline" onClick={() => (props.onChange as (v: string[]) => void)([...new Set([...selected, ...filtered.filter((o) => !o.disabled).map((o) => o.value)])])}>
                    Chọn tất cả{q ? ' (đang lọc)' : ''}
                  </button>
                  <button type="button" className="text-[var(--muted-foreground)] hover:underline" onClick={clear}>Bỏ chọn hết</button>
                </div>
              ) : null}
              <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1">
                {shown.length === 0 ? <div className="px-3 py-3 text-center text-sm text-[var(--muted-foreground)]">{loading ? 'Đang tìm trên máy chủ…' : 'Không tìm thấy'}</div> : null}
                {shown.map((o, i) => {
                  const on = selected.has(o.value);
                  return (
                    <div
                      key={o.value}
                      data-idx={i}
                      role="option"
                      aria-selected={on}
                      aria-disabled={o.disabled || undefined}
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(o)}
                      className={cn(
                        'flex cursor-pointer items-start gap-2 rounded px-2.5 py-[7px] text-[13px]',
                        i === active && 'bg-[var(--primary-lt)]',
                        on && 'font-medium text-[var(--accent-foreground)]',
                        o.disabled && 'cursor-not-allowed opacity-50',
                      )}
                    >
                      {multiple ? (
                        <span className={cn('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border', on && 'border-[var(--primary)] bg-[var(--primary)] text-white')}>{on ? <Check className="size-3" /> : null}</span>
                      ) : (
                        <Check className={cn('mt-0.5 size-4 shrink-0', on ? 'text-[var(--accent-foreground)]' : 'invisible')} />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{o.label}</span>
                        {o.hint ? <span className="block truncate text-[11px] font-normal text-[var(--muted-foreground)]">{o.hint}</span> : null}
                      </span>
                    </div>
                  );
                })}
                {filtered.length > MAX_RENDER ? <div className="px-3 py-1.5 text-center text-[11px] text-[var(--muted-foreground)]">Còn {filtered.length - MAX_RENDER} mục — gõ thêm để lọc</div> : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

type OptionEl = React.ReactElement<{ value?: string | number; disabled?: boolean; children?: React.ReactNode; label?: string }>;

const textOf = (node: React.ReactNode): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children);
  return '';
};

/** Đọc các <option>/<optgroup> con (kể cả lồng trong mảng, Fragment) thành danh sách lựa chọn */
export function optionsFromChildren(children: React.ReactNode): { options: SearchOption[]; emptyLabel: string | null } {
  const options: SearchOption[] = [];
  let emptyLabel: string | null = null;
  const walk = (node: React.ReactNode, group?: string) => {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement(child)) return;
      const el = child as OptionEl;
      if (el.type === React.Fragment) return walk(el.props.children, group);
      if (el.type === 'optgroup') return walk(el.props.children, el.props.label);
      if (el.type !== 'option') return;
      const label = textOf(el.props.children).trim();
      const value = el.props.value === undefined ? label : String(el.props.value);
      if (value === '') {
        emptyLabel = label || '—';
        return;
      }
      options.push({ value, label: label || value, ...(group ? { hint: group } : {}), ...(el.props.disabled ? { disabled: true } : {}) });
    });
  };
  walk(children);
  return { options, emptyLabel };
}

export type SelectLikeEvent = { target: { value: string }; currentTarget: { value: string } };

/**
 * Thay trực tiếp cho <Select>/<select> có danh sách dài: giữ nguyên các <option> con và
 * onChange={(e) => … e.target.value}. Có <option value=""> → cho phép bỏ chọn, nhãn của nó làm chữ gợi ý.
 */
export function SearchableSelect({
  value,
  onChange,
  children,
  disabled,
  className,
  id,
  required,
  placeholder,
  searchPlaceholder,
  'aria-label': ariaLabel,
}: {
  value: string | number | null | undefined;
  onChange?: (e: SelectLikeEvent) => void;
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
  id?: string;
  required?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  'aria-label'?: string;
}) {
  const { options, emptyLabel } = React.useMemo(() => optionsFromChildren(children), [children]);
  const v = value == null ? '' : String(value);
  return (
    <SearchSelect
      id={id}
      aria-label={ariaLabel}
      className={className}
      disabled={disabled}
      required={required || emptyLabel === null}
      placeholder={placeholder ?? (emptyLabel && emptyLabel !== '—' ? emptyLabel : '— Chọn —')}
      searchPlaceholder={searchPlaceholder}
      options={v && !options.some((o) => o.value === v) ? [{ value: v, label: v }, ...options] : options}
      value={v}
      onChange={(next) => onChange?.({ target: { value: next }, currentTarget: { value: next } })}
    />
  );
}
