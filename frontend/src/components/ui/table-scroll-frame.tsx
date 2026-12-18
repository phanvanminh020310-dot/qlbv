"use client";

/**
 * Khung cuộn dùng chung cho bảng dữ liệu rộng (chấm công, tổng hợp quân số, danh sách tài sản…):
 * - Thanh cuộn ngang/dọc dày, rõ, có mũi tên hai đầu (bấm từng bước, giữ bấm cuộn liên tục),
 *   kéo được con trượt, bấm vào rãnh để nhảy trang. Thanh cuộn gốc của trình duyệt được ẩn
 *   trong khung này (xem .table-scroll-frame trong globals.css) nhưng lăn chuột/chạm/kéo vẫn
 *   cuộn vùng bảng như bình thường.
 * - Phím mũi tên di chuyển ô đang chọn trong bảng và tự cuộn theo, kể cả qua vùng cột cố định.
 *   Khi đang gõ trong ô nhập liệu, phím mũi tên vẫn sửa văn bản; Esc (hoặc Enter ở ô số)
 *   thoát chế độ sửa về ô rồi mới điều hướng. Tab/Shift+Tab giữ nguyên.
 */
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

type Metrics = { top: number; left: number; scrollHeight: number; scrollWidth: number; clientHeight: number; clientWidth: number };
const EMPTY: Metrics = { top: 0, left: 0, scrollHeight: 0, scrollWidth: 0, clientHeight: 0, clientWidth: 0 };
const STEP = 56;

function ScrollBar({ orientation, metrics, onScrollTo }: { orientation: 'vertical' | 'horizontal'; metrics: Metrics; onScrollTo: (value: number) => void }) {
  const vertical = orientation === 'vertical';
  const scrollSize = vertical ? metrics.scrollHeight : metrics.scrollWidth;
  const clientSize = vertical ? metrics.clientHeight : metrics.clientWidth;
  const position = vertical ? metrics.top : metrics.left;
  const max = Math.max(0, scrollSize - clientSize);
  const enabled = max > 1;
  const thumbRatio = scrollSize > 0 ? Math.min(1, clientSize / scrollSize) : 1;
  const thumbPercent = Math.max(8, thumbRatio * 100);
  const thumbOffset = max > 0 ? (position / max) * (100 - thumbPercent) : 0;
  const trackRef = useRef<HTMLDivElement>(null);
  const holdRef = useRef<{ timer?: ReturnType<typeof setTimeout>; interval?: ReturnType<typeof setInterval> }>({});

  const stopHold = () => { clearTimeout(holdRef.current.timer); clearInterval(holdRef.current.interval); holdRef.current = {}; };
  useEffect(() => stopHold, []);
  const startHold = (delta: number) => {
    if (!enabled) return;
    onScrollTo(position + delta);
    stopHold();
    holdRef.current.timer = setTimeout(() => {
      holdRef.current.interval = setInterval(() => {
        const el = trackRef.current; if (!el) return;
        onScrollTo(Number(el.dataset.position ?? position) + delta);
      }, 50);
    }, 350);
  };

  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current; if (!track || !enabled) return;
    const rect = track.getBoundingClientRect();
    const ratio = vertical ? (event.clientY - rect.top) / rect.height : (event.clientX - rect.left) / rect.width;
    onScrollTo(Math.min(1, Math.max(0, ratio)) * max);
  };
  const dragThumb = (event: PointerEvent<HTMLDivElement>) => {
    if (!enabled) return;
    event.preventDefault(); event.stopPropagation();
    const track = trackRef.current; if (!track) return;
    const rect = track.getBoundingClientRect();
    const trackSize = vertical ? rect.height : rect.width;
    const startPointer = vertical ? event.clientY : event.clientX;
    const startPosition = position;
    const move = (moveEvent: globalThis.PointerEvent) => {
      const delta = ((vertical ? moveEvent.clientY : moveEvent.clientX) - startPointer) / Math.max(1, trackSize * (1 - thumbPercent / 100));
      onScrollTo(startPosition + delta * max);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const arrowClass = `flex shrink-0 items-center justify-center bg-[var(--card)] text-[var(--muted-foreground)] transition-colors ${enabled ? 'hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)] active:bg-[var(--primary)] active:text-white' : 'cursor-default opacity-35'}`;
  const label = vertical ? 'cuộn dọc' : 'cuộn ngang';
  const PrevIcon = vertical ? ChevronUp : ChevronLeft;
  const NextIcon = vertical ? ChevronDown : ChevronRight;
  return (
    <div className={`flex select-none print:hidden ${vertical ? 'w-5 flex-col border-l' : 'h-5 flex-row border-t'} border-[var(--border)] bg-[var(--muted)]/60`} role="scrollbar" aria-label={`Thanh ${label}`} aria-orientation={orientation} aria-valuemin={0} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(position)}>
      <button type="button" tabIndex={-1} disabled={!enabled} aria-label={`Cuộn ${vertical ? 'lên' : 'sang trái'}`} title={`Cuộn ${vertical ? 'lên' : 'sang trái'}`} className={`${arrowClass} ${vertical ? 'h-5 w-full border-b' : 'h-full w-5 border-r'} border-[var(--border)]`}
        onPointerDown={() => startHold(-STEP)} onPointerUp={stopHold} onPointerLeave={stopHold}>
        <PrevIcon className="size-4" strokeWidth={2.5} />
      </button>
      <div ref={trackRef} data-position={position} className="relative min-h-0 min-w-0 flex-1 cursor-pointer" onPointerDown={fromPointer}>
        <div onPointerDown={dragThumb} title="Kéo để cuộn"
          className={`absolute rounded-full border transition-colors ${enabled ? 'cursor-grab border-[var(--primary)]/50 bg-[var(--primary)]/80 hover:bg-[var(--primary)] active:cursor-grabbing active:bg-[var(--primary)]' : 'border-[var(--border)] bg-[var(--muted-foreground)]/30'}`}
          style={vertical
            ? { top: `${thumbOffset}%`, height: `${thumbPercent}%`, left: 2, right: 2 }
            : { left: `${thumbOffset}%`, width: `${thumbPercent}%`, top: 2, bottom: 2 }} />
      </div>
      <button type="button" tabIndex={-1} disabled={!enabled} aria-label={`Cuộn ${vertical ? 'xuống' : 'sang phải'}`} title={`Cuộn ${vertical ? 'xuống' : 'sang phải'}`} className={`${arrowClass} ${vertical ? 'h-5 w-full border-t' : 'h-full w-5 border-l'} border-[var(--border)]`}
        onPointerDown={() => startHold(STEP)} onPointerUp={stopHold} onPointerLeave={stopHold}>
        <NextIcon className="size-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}

export function TableScrollFrame({ className = '', viewportClassName = '', id, keyboardNav = false, children }: { className?: string; viewportClassName?: string; id?: string; keyboardNav?: boolean; children: ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<Metrics>(EMPTY);

  const measure = useCallback(() => {
    const el = scrollRef.current; if (!el) return;
    setMetrics((prev) => {
      const next = { top: el.scrollTop, left: el.scrollLeft, scrollHeight: el.scrollHeight, scrollWidth: el.scrollWidth, clientHeight: el.clientHeight, clientWidth: el.clientWidth };
      return Object.keys(next).every((key) => prev[key as keyof Metrics] === next[key as keyof Metrics]) ? prev : next;
    });
  }, []);

  useEffect(() => {
    const el = scrollRef.current; if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const table = el.querySelector('table');
    if (table) observer.observe(table);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [measure, children]);

  const scrollTo = (axis: 'top' | 'left') => (value: number) => {
    const el = scrollRef.current; if (!el) return;
    if (axis === 'top') el.scrollTop = value; else el.scrollLeft = value;
    measure();
  };

  /** Đưa ô vào tầm nhìn, trừ vùng tiêu đề dính trên và cột hành chính cố định bên trái. */
  const revealCell = (cell: HTMLElement) => {
    const el = scrollRef.current; if (!el) return;
    const view = el.getBoundingClientRect();
    const rect = cell.getBoundingClientRect();
    const headerHeight = el.querySelector('thead')?.getBoundingClientRect().height ?? 0;
    const row = cell.closest('tr');
    let pinnedWidth = 0;
    row?.querySelectorAll<HTMLElement>('td').forEach((td) => { if (getComputedStyle(td).position === 'sticky' && td !== cell) pinnedWidth += td.getBoundingClientRect().width; });
    if (rect.top < view.top + headerHeight) el.scrollTop -= view.top + headerHeight - rect.top;
    else if (rect.bottom > view.bottom) el.scrollTop += rect.bottom - view.bottom;
    const stickySelf = getComputedStyle(cell).position === 'sticky';
    if (!stickySelf) {
      if (rect.left < view.left + pinnedWidth) el.scrollLeft -= view.left + pinnedWidth - rect.left;
      else if (rect.right > view.right) el.scrollLeft += rect.right - view.right;
    }
    measure();
  };

  const focusCell = (cell: HTMLElement) => {
    const target = cell.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)');
    if (target) target.focus({ preventScroll: true });
    else { cell.tabIndex = -1; cell.focus({ preventScroll: true }); }
    revealCell(cell);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!keyboardNav) return;
    const target = event.target as HTMLElement;
    const cell = target.closest<HTMLElement>('tbody td');
    if (!cell) return;
    const editing = target.matches('input, textarea, select, [contenteditable="true"]');
    if (editing) {
      // Đang gõ: mũi tên sửa văn bản như thường. Esc thoát về ô; Enter ở ô số cũng vậy
      // (ô văn bản nhiều dòng giữ Enter để xuống dòng). Rời ô sẽ chốt dữ liệu như cũ (onBlur dòng).
      if (event.key === 'Escape' || (event.key === 'Enter' && target.tagName === 'INPUT')) {
        event.preventDefault();
        cell.tabIndex = -1; cell.focus({ preventScroll: true }); revealCell(cell);
      }
      return;
    }
    const delta = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    if (!delta) return;
    const row = cell.closest('tr'); const body = cell.closest('tbody');
    if (!row || !body) return;
    const rows = [...body.querySelectorAll(':scope > tr')];
    const rowIndex = rows.indexOf(row);
    const colIndex = [...row.children].indexOf(cell);
    const nextRow = rows[rowIndex + delta[0]];
    const nextCell = nextRow?.children[colIndex + delta[1]] as HTMLElement | undefined;
    if (!nextCell) return;
    event.preventDefault();
    focusCell(nextCell);
  };

  return (
    <div className={`flex min-h-0 print:block ${className}`}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div ref={scrollRef} id={id} onScroll={measure} onKeyDown={onKeyDown}
          className={`table-scroll-frame relative z-0 min-h-0 min-w-0 flex-1 overflow-auto bg-[var(--card)]/40 [-webkit-overflow-scrolling:touch] print:max-h-none print:overflow-visible ${viewportClassName}`}>
          {children}
        </div>
        {/* Ghim thanh ngang dính đáy vùng nhìn: zoom lớn/phần đầu trang cao vẫn luôn thấy thanh cuộn ngang. */}
        <div className="sticky bottom-0 z-40 bg-[var(--card)] shadow-[0_-2px_8px_rgb(0_0_0/0.12)]">
          <ScrollBar orientation="horizontal" metrics={metrics} onScrollTo={scrollTo('left')} />
        </div>
      </div>
      <ScrollBar orientation="vertical" metrics={metrics} onScrollTo={scrollTo('top')} />
    </div>
  );
}
