import type { ReactNode } from 'react';

/** Tiêu đề trang dùng chung: tiêu đề, mô tả và khu vực nút thao tác bên phải. */
export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        {breadcrumb ? (
          <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.4px] text-[var(--text-muted)]">{breadcrumb}</div>
        ) : null}
        <h1 className="truncate text-[18px] font-semibold leading-[1.3]">{title}</h1>
        {description ? (
          <p className="text-[13px] text-[var(--muted-foreground)]">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </div>
  );
}

/** Ô số liệu lớn trên bảng điều khiển. */
export function StatCard({
  label,
  value,
  hint,
  tone = 'default',
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  icon?: ReactNode;
}) {
  const tones: Record<string, string> = {
    default: 'bg-[var(--muted)] text-[var(--foreground)]',
    primary: 'bg-[var(--primary-lt)] text-[var(--accent-foreground)]',
    success: 'bg-[rgb(47_179_68/0.06)] text-[#1a7f37] dark:bg-[rgb(47_179_68/0.16)] dark:text-[#6fd384]',
    warning: 'bg-[rgb(245_159_0/0.06)] text-[#9a4a06] dark:bg-[rgb(245_159_0/0.16)] dark:text-[#f8ba47]',
    danger: 'bg-[rgb(214_57_57/0.06)] text-[#c02f2f] dark:bg-[rgb(214_57_57/0.16)] dark:text-[#ef8f8f]',
  };
  return (
    <div className="rounded-[var(--radius-card)] border bg-[var(--card)] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="text-[11.5px] font-medium uppercase tracking-[0.3px] text-[var(--text-muted)]">
            {label}
          </div>
          <div className="text-[22px] font-semibold leading-[1.2] tracking-[-0.5px] tabular-nums">{value}</div>
          {hint ? <div className="text-[11px] font-semibold text-[var(--text-muted)]">{hint}</div> : null}
        </div>
        {icon ? (
          <div className={`flex size-10 shrink-0 items-center justify-center rounded-md [&_svg]:size-5 ${tones[tone]}`}>{icon}</div>
        ) : null}
      </div>
    </div>
  );
}
