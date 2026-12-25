import type { ReactNode, ThHTMLAttributes, TdHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * `stickyHeader`: bảng tự cuộn trong khung cao vừa màn hình để hàng tiêu đề luôn thấy khi kéo xuống.
 * Chỉ áp dụng từ máy tính bảng trở lên; điện thoại cuộn cả trang cho dễ vuốt.
 */
export function TableWrap({ children, className, stickyHeader }: { children: ReactNode; className?: string; stickyHeader?: boolean }) {
  return (
    <div className={cn('thin-scroll w-full overflow-x-auto', stickyHeader && 'md:max-h-[max(24rem,calc(100dvh-13rem))] md:overflow-y-auto print:max-h-none print:overflow-visible', className)}>
      <table className="w-full border-collapse text-[13px]">{children}</table>
    </div>
  );
}

export function Th({ className, children, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        'sticky top-0 z-10 whitespace-nowrap border-b bg-[var(--muted)] px-4 py-2 text-left text-xs font-semibold text-[var(--text-muted)]',
        className,
      )}
      {...props}
    >
      {children}
    </th>
  );
}

export function Td({ className, children, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn('border-b border-[var(--border-light)] px-4 py-2 align-middle text-[var(--muted-foreground)]', className)} {...props}>
      {children}
    </td>
  );
}

/** Phần tử tương tác bên trong hàng: click vào đây KHÔNG kích hoạt onClick của cả hàng (design brief §6.1). */
const ROW_INTERACTIVE_SELECTOR = 'a,button,input,select,textarea,label,summary,[role="button"],[role="checkbox"],[role="menuitem"],[contenteditable="true"],[data-row-click-ignore]';

export function Tr({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <tr
      className={cn(
        'transition-colors duration-[80ms] hover:bg-[var(--muted)]',
        onClick ? 'cursor-pointer focus-visible:bg-[var(--muted)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)]' : '',
        className,
      )}
      onClick={
        onClick
          ? (event) => {
              const target = event.target as HTMLElement | null;
              const interactive = target?.closest(ROW_INTERACTIVE_SELECTOR);
              if (interactive && interactive !== event.currentTarget && event.currentTarget.contains(interactive)) return;
              // Đang bôi đen để sao chép → không mở hàng.
              if (window.getSelection()?.toString()) return;
              onClick();
            }
          : undefined
      }
      onKeyDown={
        onClick
          ? (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      tabIndex={onClick ? 0 : undefined}
    >
      {children}
    </tr>
  );
}
