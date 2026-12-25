'use client';

import { Search, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * Bộ phận dùng chung cho vùng lọc phía trên danh sách. Điện thoại: ô tìm chiếm trọn dòng, các ô còn lại
 * xếp hai cột đều nhau; máy tính: nằm trên một dòng, nút phụ dồn về bên phải.
 */
export function FilterBar({ children, end, className }: { children: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2 border-b border-[var(--border-light)] px-3 py-3 sm:px-4 lg:flex-row lg:items-center lg:justify-between', className)}>
      <div className="grid min-w-0 grid-cols-2 items-center gap-2 sm:flex sm:flex-1 sm:flex-wrap">{children}</div>
      {end ? <div className="flex shrink-0 flex-wrap items-center gap-1.5">{end}</div> : null}
    </div>
  );
}

/** Ô tìm có biểu tượng và nút xoá nhanh. */
export function SearchBox({ value, onChange, onSubmit, onClear, onBlur, placeholder, label, className }: {
  value: string;
  onChange: (value: string) => void;
  /** Bấm Enter */
  onSubmit?: () => void;
  /** Bấm nút xoá — mặc định chỉ xoá chữ trong ô */
  onClear?: () => void;
  onBlur?: () => void;
  placeholder: string;
  label?: string;
  className?: string;
}) {
  return (
    <form role="search" className={cn('relative col-span-2 w-full min-w-0 sm:w-72', className)} onSubmit={(event) => { event.preventDefault(); onSubmit?.(); }}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden />
      <Input value={value} aria-label={label ?? placeholder} placeholder={placeholder} onBlur={onBlur}
        onChange={(event) => onChange(event.target.value)} className="pl-8 pr-8" />
      {value ? (
        <button type="button" aria-label="Xoá từ khoá" title="Xoá từ khoá"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => (onClear ? onClear() : onChange(''))}
          className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]">
          <X className="size-3.5" />
        </button>
      ) : null}
    </form>
  );
}

/** Nút bật/tắt một điều kiện lọc hay dùng ("Chờ tôi xử lý"). */
export function FilterToggle({ checked, onChange, children, className }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode; className?: string }) {
  return (
    <label className={cn(
      'inline-flex h-9 cursor-pointer select-none items-center gap-2 whitespace-nowrap rounded border px-3 text-[13px] transition-colors focus-within:shadow-[0_0_0_3px_var(--ring)]',
      checked ? 'border-[var(--primary)] bg-[var(--accent)] font-medium text-[var(--accent-foreground)]' : 'bg-[var(--card)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]',
      className,
    )}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-3.5 accent-[var(--primary)]" />
      {children}
    </label>
  );
}

/** Hàng chọn nhanh trạng thái/góc nhìn. Màn hình hẹp thì cuộn ngang trong hàng, không xuống nhiều dòng. */
export function ViewChips({ items, value, onChange, label, className }: {
  items: { key: string; label: ReactNode; count?: number }[];
  value: string;
  onChange: (key: string) => void;
  /** Tên nhóm cho trình đọc màn hình */
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('thin-scroll flex gap-1 overflow-x-auto', className)}>
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button key={item.key} type="button" aria-pressed={active} onClick={() => onChange(item.key)}
            className={cn(
              'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[12.5px] font-medium transition-colors',
              active ? 'bg-[var(--accent)] text-[var(--accent-foreground)]' : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]',
            )}>
            {item.label}
            {item.count ? (
              <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', active ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'bg-[var(--muted)] text-[var(--muted-foreground)]')}>{item.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Nhãn + ô nhập trong bảng lọc nâng cao. */
export function FilterField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block min-w-0 space-y-1', className)}>
      <span className="block text-xs font-medium text-[var(--muted-foreground)]">{label}</span>
      {children}
    </label>
  );
}
