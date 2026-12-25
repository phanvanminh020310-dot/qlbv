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
    <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      <div className="min-w-0 max-w-3xl space-y-0.5">
        {breadcrumb ? (
          <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.4px] text-[var(--text-muted)]">{breadcrumb}</div>
        ) : null}
        <h1 className="text-[18px] font-semibold leading-[1.3] tracking-[-0.2px] [overflow-wrap:anywhere]">{title}</h1>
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
    <div className="h-full rounded-[var(--radius-card)] border bg-[var(--card)] p-3 shadow-sm sm:p-4">
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        <div className="min-w-0 space-y-1">
          <div className="text-xs font-medium leading-snug text-[var(--muted-foreground)]">
            {label}
          </div>
          <div className="text-[22px] font-semibold leading-[1.2] tracking-[-0.5px] tabular-nums">{value}</div>
          {hint ? <div className="text-[11.5px] leading-snug text-[var(--text-muted)]">{hint}</div> : null}
        </div>
        {icon ? (
          <div className={`flex size-8 shrink-0 items-center justify-center rounded-md sm:size-10 [&_svg]:size-4 sm:[&_svg]:size-5 ${tones[tone]}`}>{icon}</div>
        ) : null}
      </div>
    </div>
  );
}
