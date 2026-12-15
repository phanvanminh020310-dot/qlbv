'use client';

import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

export interface TabItem {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  content: ReactNode;
}

export function Tabs({
  items,
  value,
  onChange,
  className,
}: {
  items: TabItem[];
  value: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  const active = items.find((i) => i.key === value) ?? items[0];
  return (
    <div className={cn('space-y-4', className)}>
      <div className="thin-scroll flex gap-1 overflow-x-auto border-b border-[var(--border-light)]" role="tablist">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`tab-${item.key}`}
            aria-selected={item.key === active?.key}
            aria-controls={`tabpanel-${item.key}`}
            tabIndex={item.key === active?.key ? 0 : -1}
            onClick={() => onChange(item.key)}
            onKeyDown={(event) => {
              const currentIndex = items.findIndex((candidate) => candidate.key === active?.key);
              const nextIndex = event.key === 'ArrowRight'
                ? (currentIndex + 1) % items.length
                : event.key === 'ArrowLeft'
                  ? (currentIndex - 1 + items.length) % items.length
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? items.length - 1
                      : -1;
              if (nextIndex >= 0) {
                event.preventDefault();
                const next = items[nextIndex];
                onChange(next.key);
                requestAnimationFrame(() => document.getElementById(`tab-${next.key}`)?.focus());
              }
            }}
            className={cn(
              'relative -mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3.5 pb-[11px] pt-[9px] text-[13px] font-medium transition-colors',
              item.key === active?.key
                ? 'border-[var(--primary)] text-[var(--accent-foreground)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--foreground)]',
            )}
          >
            {item.icon}
            {item.label}
            {item.badge}
          </button>
        ))}
      </div>
      <div id={`tabpanel-${active?.key}`} role="tabpanel" aria-labelledby={`tab-${active?.key}`} tabIndex={0}>{active?.content}</div>
    </div>
  );
}
