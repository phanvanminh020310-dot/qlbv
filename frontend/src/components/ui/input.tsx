import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-9 w-full rounded border bg-[var(--card)] px-3 py-1 text-[13px] text-[var(--foreground)] transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--text-disabled)] hover:not-focus:border-[var(--text-muted)] focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_var(--ring)] focus:outline-none disabled:cursor-not-allowed disabled:bg-[var(--muted)] disabled:text-[var(--text-muted)]',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-[90px] w-full rounded border bg-[var(--card)] px-3 py-2 text-[13px] leading-normal text-[var(--foreground)] transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--text-disabled)] hover:not-focus:border-[var(--text-muted)] focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_var(--ring)] focus:outline-none disabled:bg-[var(--muted)] disabled:text-[var(--text-muted)]',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'flex h-9 w-full appearance-none rounded border bg-[var(--card)] bg-[url(\'data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%239ba5b1%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>\')] bg-[position:right_10px_center] bg-no-repeat py-1 pl-3 pr-8 text-[13px] text-[var(--foreground)] transition-[border-color,box-shadow] duration-150 hover:not-focus:border-[var(--text-muted)] focus:border-[var(--primary)] focus:shadow-[0_0_0_3px_var(--ring)] focus:outline-none disabled:bg-[var(--muted)] disabled:text-[var(--text-muted)]',
      className,
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = 'Select';

export function Label({ className, children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn('text-xs font-medium leading-none text-[var(--foreground)]', className)} {...props}>
      {children}
    </label>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  className,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 disabled:opacity-50',
        checked ? 'bg-[var(--primary)]' : 'bg-[#d1d5db] dark:bg-[var(--border)]',
        className,
      )}
    >
      <span
        className={cn(
          'inline-block h-4 w-4 transform rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.16)] transition-transform duration-150',
          checked ? 'translate-x-[18px]' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}
