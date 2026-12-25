import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-card)] border bg-[var(--card)] text-[var(--card-foreground)] shadow-sm',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--border-light)] px-4 py-3', className)}>
      <div className="min-w-0">
        <div className="text-[13px] font-semibold">{title}</div>
        {description ? <div className="mt-px text-[11.5px] text-[var(--text-muted)]">{description}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('p-4', className)}>{children}</div>;
}

export function Badge({
  children,
  tone = 'default',
  className,
}: {
  children: ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted' | 'brand';
  className?: string;
}) {
  const tones: Record<string, string> = {
    default: 'border bg-[var(--muted)] text-[var(--muted-foreground)]',
    muted: 'border bg-[var(--muted)] text-[var(--text-muted)]',
    success: 'border border-[rgb(47_179_68/0.2)] bg-[rgb(47_179_68/0.06)] text-[#1a7f37] dark:bg-[rgb(47_179_68/0.16)] dark:text-[#6fd384]',
    warning: 'border border-[rgb(245_159_0/0.2)] bg-[rgb(245_159_0/0.06)] text-[#9a4a06] dark:bg-[rgb(245_159_0/0.16)] dark:text-[#f8ba47]',
    danger: 'border border-[rgb(214_57_57/0.2)] bg-[rgb(214_57_57/0.06)] text-[#c02f2f] dark:bg-[rgb(214_57_57/0.16)] dark:text-[#ef8f8f]',
    info: 'border border-[rgb(6_111_209/0.2)] bg-[rgb(6_111_209/0.06)] text-[#0562b8] dark:bg-[rgb(6_111_209/0.18)] dark:text-[#77b6e9]',
    brand: 'border border-[rgb(26_187_156/0.2)] bg-[var(--primary-lt)] text-[var(--accent-foreground)]',
  };
  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-[11px] px-2 text-[11.5px] font-medium',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('qlbs-skel', className)} />;
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-10 text-center">
      <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-[var(--muted)] text-[var(--text-muted)] [&_svg]:size-5" aria-hidden>{icon ?? <Inbox />}</div>
      <div className="text-sm font-medium">{title}</div>
      {description ? <div className="max-w-80 text-[12.5px] leading-normal text-[var(--muted-foreground)]">{description}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
