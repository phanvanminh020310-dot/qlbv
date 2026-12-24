'use client';

/**
 * Tiêu đề cột + popup sắp xếp/lọc kiểu Excel dùng chung cho mọi bảng QLBS.
 * Phong cách khớp `ExcelTh` hiện tại ở trang Danh sách tài sản
 * (nút lọc trên tiêu đề, popup `fixed` nền `var(--card)`, nút lọc tô
 * `var(--primary)` khi đang lọc) nhưng đầy đủ tính năng Excel:
 * sắp xếp theo kiểu cột, xoá lọc, lọc theo màu, bộ lọc số/chữ/ngày,
 * tìm giá trị, danh sách tích chọn, OK/Huỷ.
 *
 * Trạng thái một cột là `ColumnFilterState` (`@/lib/excel-filter`);
 * trang giữ `Record<key, ColumnFilterState>` và gửi query `colFilters`
 * bằng `serializeColFilters`. Chuẩn đầy đủ: `docs/table-filter-standard.md`.
 */
import {
  ArrowDown, ArrowDown10, ArrowDownZA, ArrowUp, ArrowUp01, ArrowUpAZ, ArrowUpDown,
  Check, Eraser, Filter, Palette, Search,
} from 'lucide-react';
import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type FormEvent, type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import {
  cleanColumnFilter, describeColumnFilter, excelConditionOps, excelFilterOpLabel,
  excelSortLabel, isColumnFilterActive, nextSortDir,
  type ColumnFilterState, type ExcelColumnType, type ExcelFilterOp, type ExcelSortDir,
} from '@/lib/excel-filter';
import { cn, normalizeVN } from '@/lib/utils';

/** Một giá trị trong danh sách tích chọn; `value: ''` là ô trống (hiện "(Trống)"). */
export interface ExcelFilterOption {
  value: string;
  label?: string;
  /** Số dòng mang giá trị này (tuỳ chọn, hiện mờ bên phải). */
  count?: number;
}

/** Một màu để lọc; `value` vừa là mã màu CSS vừa là giá trị lưu trong `values`. */
export interface ExcelFilterColor {
  value: string;
  label?: string;
}

export interface ExcelColumnFilterProps {
  /** Tên cột hiện trên tiêu đề, vd "Nguyên giá". */
  label: string;
  /** Kiểu cột — quyết định nhãn sắp xếp và toán tử lọc. Mặc định `text`. */
  type?: ExcelColumnType;
  /** Trạng thái sắp xếp/lọc hiện tại của cột (`undefined` = chưa lọc/sắp xếp). */
  value?: ColumnFilterState;
  /**
   * Nhận trạng thái mới của cột này (`undefined` = bỏ cả lọc lẫn sắp xếp).
   * Trang nên ghi qua `setColumnFilterState` để tự xoá sắp xếp của cột khác.
   */
  onChange: (next: ColumnFilterState | undefined) => void;
  /**
   * Danh sách giá trị phân biệt để tích chọn (kèm ô tìm). Không truyền thì
   * popup chỉ có bộ lọc điều kiện. Muốn lọc ô trống, đưa thêm `{ value: '' }`.
   */
  options?: (string | ExcelFilterOption)[];
  /** Danh sách màu để hiện mục "Lọc theo màu". Không truyền thì ẩn mục này. */
  colors?: (string | ExcelFilterColor)[];
  /** Căn tiêu đề (cột số/tiền thường `right`). */
  align?: 'left' | 'right';
  /** Cho bấm tiêu đề để sắp xếp + hiện hai dòng sắp xếp trong popup. Mặc định bật. */
  sortable?: boolean;
  /** Hiện nút lọc + popup. Mặc định bật. */
  filterable?: boolean;
  disabled?: boolean;
  className?: string;
}

type DraftMode = 'none' | 'condition' | 'values' | 'color';

interface Draft {
  mode: DraftMode;
  op: ExcelFilterOp | '';
  value: string;
  value2: string;
  values: string[];
  colors: string[];
}

const EMPTY_DRAFT: Draft = { mode: 'none', op: '', value: '', value2: '', values: [], colors: [] };
/** Trần số dòng tích chọn vẽ một lúc; dài hơn thì người dùng gõ tìm để thu hẹp. */
const MAX_RENDERED_OPTIONS = 300;

function draftFrom(state?: ColumnFilterState): Draft {
  const c = cleanColumnFilter(state);
  if (!c?.op) return EMPTY_DRAFT;
  if (c.op === 'in') return { ...EMPTY_DRAFT, mode: 'values', values: c.values ?? [] };
  if (c.op === 'color') return { ...EMPTY_DRAFT, mode: 'color', colors: c.values ?? [] };
  return { ...EMPTY_DRAFT, mode: 'condition', op: c.op, value: c.value ?? '', value2: c.value2 ?? '' };
}

function SortIcon({ dir, type }: { dir: ExcelSortDir; type: ExcelColumnType }) {
  const cls = 'size-4 shrink-0 text-[var(--muted-foreground)]';
  if (type === 'number' || type === 'money') return dir === 'asc' ? <ArrowUp01 className={cls} /> : <ArrowDown10 className={cls} />;
  if (type === 'date') return dir === 'asc' ? <ArrowUp className={cls} /> : <ArrowDown className={cls} />;
  return dir === 'asc' ? <ArrowUpAZ className={cls} /> : <ArrowDownZA className={cls} />;
}

function MenuRow({ icon, active, disabled, onClick, children }: {
  icon: ReactNode; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode;
}) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      className={cn(
        'flex min-h-9 w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] font-normal text-[var(--foreground)]',
        'hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]',
        'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent',
        active && 'font-semibold text-[var(--accent-foreground)]',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {active ? <Check className="size-4 shrink-0" /> : null}
    </button>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{children}</div>;
}

/**
 * Nút lọc + nhãn cột (đặt trong `<th>` sẵn có), hoặc dùng `ExcelFilterTh`
 * để component tự render `<th aria-sort>`.
 */
export function ExcelColumnFilter({
  label, type = 'text', value, onChange, options, colors,
  align = 'left', sortable = true, filterable = true, disabled, className,
}: ExcelColumnFilterProps) {
  const state = cleanColumnFilter(value);
  const filtering = isColumnFilterActive(state);
  const sort = state?.sort;
  const description = describeColumnFilter(state, type);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [optQ, setOptQ] = useState('');
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

  const normOptions = useMemo<ExcelFilterOption[] | undefined>(
    () => options?.map((o) => (typeof o === 'string' ? { value: o } : o)),
    [options],
  );
  const normColors = useMemo<ExcelFilterColor[] | undefined>(
    () => colors?.map((c) => (typeof c === 'string' ? { value: c } : c)),
    [colors],
  );
  const allOptionValues = useMemo(() => (normOptions ?? []).map((o) => o.value), [normOptions]);

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) btnRef.current?.focus();
  }, []);

  const openPanel = () => {
    setDraft(draftFrom(state));
    setOptQ('');
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      setPanelStyle(window.innerWidth < 640
        ? { left: 8, right: 8, bottom: 8, width: 'auto' }
        : { top: r.bottom + 4, left: Math.max(8, Math.min(window.innerWidth - 328, r.left)), width: 320 });
    }
    setOpen(true);
  };

  // Sau khi vẽ, kẹp popup trong màn hình; không đủ chỗ bên dưới thì lật lên trên.
  useLayoutEffect(() => {
    if (!open || window.innerWidth < 640) return;
    const btn = btnRef.current?.getBoundingClientRect();
    const panel = panelRef.current?.getBoundingClientRect();
    if (!btn || !panel) return;
    const vh = window.innerHeight;
    let top = btn.bottom + 4;
    if (top + panel.height > vh - 8 && btn.top - panel.height - 4 >= 8) top = btn.top - panel.height - 4;
    top = Math.max(8, Math.min(top, Math.max(8, vh - panel.height - 8)));
    setPanelStyle((s) => (s.top === top ? s : { ...s, top }));
    if (window.matchMedia('(pointer: fine)').matches) searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!panelRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) close(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const scroll = (e: Event) => {
      if (e.target instanceof Node && panelRef.current?.contains(e.target)) return;
      close(false);
    };
    const resize = () => close(false);
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', resize);
    };
  }, [open, close]);

  /** Áp dụng ngay (sắp xếp / xoá lọc) như Excel, giữ nguyên phần còn lại của cột. */
  const applyImmediate = (next: ColumnFilterState) => {
    onChange(cleanColumnFilter(next));
    close();
  };

  const cycleSort = () => {
    if (disabled || !sortable) return;
    onChange(cleanColumnFilter({ ...state, sort: nextSortDir(sort) }));
  };

  // --- Danh sách tích chọn -------------------------------------------------
  const shownOptions = useMemo(() => {
    if (!normOptions) return [];
    const q = normalizeVN(optQ.trim());
    if (!q) return normOptions;
    return normOptions.filter((o) => normalizeVN(o.label ?? o.value).includes(q) || normalizeVN(o.value).includes(q));
  }, [normOptions, optQ]);
  const renderedOptions = shownOptions.slice(0, MAX_RENDERED_OPTIONS);

  // Chưa lọc theo danh sách thì coi như tích tất cả (giống Excel).
  const effectiveValues = draft.mode === 'values' ? draft.values : allOptionValues;
  const shownSelectedCount = shownOptions.filter((o) => effectiveValues.includes(o.value)).length;
  const allShownSelected = shownOptions.length > 0 && shownSelectedCount === shownOptions.length;
  const someShownSelected = shownSelectedCount > 0 && !allShownSelected;

  const setValues = (values: string[]) => setDraft((d) => ({ ...d, mode: 'values', values }));
  const toggleOption = (v: string) => {
    setValues(effectiveValues.includes(v) ? effectiveValues.filter((x) => x !== v) : [...effectiveValues, v]);
  };
  const selectShown = () => setValues([...new Set([...effectiveValues, ...shownOptions.map((o) => o.value)])]);
  const deselectShown = () => {
    const shown = new Set(shownOptions.map((o) => o.value));
    setValues(effectiveValues.filter((v) => !shown.has(v)));
  };

  const toggleColor = (v: string) => setDraft((d) => {
    const current = d.mode === 'color' ? d.colors : [];
    return { ...d, mode: 'color', colors: current.includes(v) ? current.filter((x) => x !== v) : [...current, v] };
  });

  const setCondition = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch, mode: 'condition' }));

  // --- OK / Huỷ -------------------------------------------------------------
  const draftInvalid =
    (draft.mode === 'values' && draft.values.length === 0) ||
    (draft.mode === 'color' && draft.colors.length === 0);

  const applyDraft = (e?: FormEvent) => {
    e?.preventDefault();
    if (draftInvalid) return;
    const base: ColumnFilterState = { sort };
    let next: ColumnFilterState = base;
    if (draft.mode === 'values') {
      // Tích hết mọi giá trị = không lọc.
      if (draft.values.length < allOptionValues.length) next = { ...base, op: 'in', values: draft.values };
    } else if (draft.mode === 'color') {
      if (draft.colors.length < (normColors?.length ?? 0)) next = { ...base, op: 'color', values: draft.colors };
    } else if (draft.mode === 'condition' && draft.op) {
      next = { ...base, op: draft.op, value: draft.value, value2: draft.value2 };
    }
    onChange(cleanColumnFilter(next));
    close();
  };

  const conditionTitle = type === 'date' ? 'Bộ lọc ngày' : type === 'number' || type === 'money' ? 'Bộ lọc số' : 'Bộ lọc chữ';
  const valueInputType = type === 'date' ? 'date' : 'text';
  const valuePlaceholder = type === 'money' || type === 'number' ? 'Nhập số, vd 1.000.000' : `Nhập giá trị ${label}…`;

  return (
    <span className={cn('inline-flex max-w-full items-center gap-0.5', align === 'right' && 'flex-row-reverse', className)}>
      <button
        type="button" disabled={disabled || !sortable} onClick={cycleSort}
        title={sortable ? `Sắp xếp theo ${label}${description ? ` — đang ${description}` : ''}` : label}
        className={cn(
          'inline-flex min-w-0 items-center gap-0.5 rounded px-0.5 py-1 text-left',
          sortable && 'hover:text-[var(--accent-foreground)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-default',
          sort && 'font-bold text-[var(--accent-foreground)]',
        )}
      >
        <span className="truncate">{label}</span>
        {sortable ? (
          sort
            ? (sort === 'asc' ? <ArrowUp className="size-3 shrink-0" /> : <ArrowDown className="size-3 shrink-0" />)
            : <ArrowUpDown className="size-3 shrink-0 opacity-35" />
        ) : null}
      </button>
      {filterable ? (
        <button
          ref={btnRef} type="button" disabled={disabled} onClick={() => (open ? close() : openPanel())}
          aria-haspopup="dialog" aria-expanded={open}
          aria-label={`Lọc cột ${label}${filtering ? ` (đang lọc: ${description})` : ''}`}
          title={filtering ? `Đang lọc ${label}: ${description}` : `Lọc ${label}`}
          className={cn(
            'relative shrink-0 rounded p-1.5 sm:p-1',
            'hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]',
            'disabled:cursor-not-allowed disabled:opacity-40',
            filtering && 'bg-[var(--primary)] text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]',
          )}
        >
          <Filter className="size-3.5 sm:size-3" />
        </button>
      ) : null}

      {open ? (
        <div
          ref={panelRef} role="dialog" aria-label={`Sắp xếp và lọc ${label}`}
          className="thin-scroll fixed z-50 max-h-[calc(100dvh-16px)] overflow-y-auto whitespace-normal rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 text-left font-normal shadow-2xl"
          style={panelStyle}
        >
          <form onSubmit={applyDraft}>
            <div className="px-2 pb-1 pt-1 text-sm font-semibold text-[var(--foreground)]">{label}</div>

            {sortable ? (
              <div>
                <MenuRow icon={<SortIcon dir="asc" type={type} />} active={sort === 'asc'}
                  onClick={() => applyImmediate({ ...state, sort: 'asc' })}>
                  {excelSortLabel('asc', type)}
                </MenuRow>
                <MenuRow icon={<SortIcon dir="desc" type={type} />} active={sort === 'desc'}
                  onClick={() => applyImmediate({ ...state, sort: 'desc' })}>
                  {excelSortLabel('desc', type)}
                </MenuRow>
              </div>
            ) : null}
            <MenuRow icon={<Eraser className="size-4 shrink-0 text-[var(--muted-foreground)]" />}
              disabled={!filtering} onClick={() => applyImmediate({ sort })}>
              Xoá lọc từ “{label}”
            </MenuRow>

            {normColors?.length ? (
              <div className="mt-2 border-t border-[var(--border-light)] px-2 pt-2.5">
                <SectionTitle><span className="inline-flex items-center gap-1"><Palette className="size-3.5" /> Lọc theo màu</span></SectionTitle>
                <div className="flex flex-wrap gap-1.5 pb-1">
                  {normColors.map((c) => {
                    const selected = draft.mode === 'color' && draft.colors.includes(c.value);
                    return (
                      <button
                        key={c.value} type="button" aria-pressed={selected} onClick={() => toggleColor(c.value)}
                        title={c.label ?? c.value} aria-label={`Lọc màu ${c.label ?? c.value}`}
                        className={cn(
                          'inline-flex min-h-9 items-center gap-1.5 rounded border border-[var(--border)] py-1 pl-1.5 pr-2 text-xs text-[var(--foreground)]',
                          'hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]',
                          selected && 'border-[var(--primary)] bg-[var(--accent)] font-semibold',
                        )}
                      >
                        <span className="relative grid size-5 shrink-0 place-items-center rounded border border-[var(--border)]" style={{ backgroundColor: c.value }}>
                          {selected ? <Check className="size-3.5 text-white drop-shadow-[0_1px_1px_rgb(0_0_0/0.7)]" /> : null}
                        </span>
                        {c.label ?? c.value}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="mt-2 border-t border-[var(--border-light)] px-2 pt-2.5">
              <SectionTitle>{conditionTitle}</SectionTitle>
              <Select
                aria-label={`${conditionTitle} cột ${label}`}
                value={draft.mode === 'condition' ? draft.op : ''}
                onChange={(e) => setCondition({ op: e.target.value as ExcelFilterOp | '' })}
              >
                <option value="">— Chọn điều kiện —</option>
                {excelConditionOps(type).map((op) => (
                  <option key={op} value={op}>{excelFilterOpLabel(op, type)}</option>
                ))}
              </Select>
              {draft.mode === 'condition' && draft.op && draft.op !== 'empty' && draft.op !== 'notEmpty' ? (
                draft.op === 'between' ? (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="text-xs text-[var(--muted-foreground)]" htmlFor={`${uid}-from`}>
                      Từ
                      <Input id={`${uid}-from`} type={valueInputType} inputMode={type === 'date' ? undefined : 'decimal'}
                        value={draft.value} placeholder={type === 'date' ? undefined : 'Từ…'}
                        onChange={(e) => setCondition({ value: e.target.value })} />
                    </label>
                    <label className="text-xs text-[var(--muted-foreground)]" htmlFor={`${uid}-to`}>
                      Đến
                      <Input id={`${uid}-to`} type={valueInputType} inputMode={type === 'date' ? undefined : 'decimal'}
                        value={draft.value2} placeholder={type === 'date' ? undefined : 'Đến…'}
                        onChange={(e) => setCondition({ value2: e.target.value })} />
                    </label>
                  </div>
                ) : (
                  <Input
                    className="mt-2" type={valueInputType} inputMode={type === 'date' ? undefined : 'decimal'}
                    aria-label={`Giá trị lọc ${label}`} placeholder={valuePlaceholder}
                    value={draft.value} onChange={(e) => setCondition({ value: e.target.value })}
                  />
                )
              ) : null}
            </div>

            {normOptions ? (
              <div className="mt-2 border-t border-[var(--border-light)] px-2 pt-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <Input
                    ref={searchRef} className="pl-8" placeholder="Tìm giá trị…" aria-label={`Tìm giá trị trong cột ${label}`}
                    value={optQ} onChange={(e) => setOptQ(e.target.value)}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--muted-foreground)]">
                    Đã chọn {effectiveValues.length}/{allOptionValues.length} giá trị
                  </span>
                  <span className="inline-flex shrink-0 gap-1">
                    <button type="button" onClick={selectShown}
                      className="rounded px-1.5 py-1 font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]">
                      Chọn tất cả
                    </button>
                    <button type="button" onClick={deselectShown}
                      className="rounded px-1.5 py-1 font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]">
                      Bỏ chọn
                    </button>
                  </span>
                </div>
                <div className="thin-scroll max-h-52 overflow-y-auto rounded border border-[var(--border-light)] py-0.5">
                  <label className="flex min-h-9 cursor-pointer items-center gap-2 px-2 py-1 text-[13px] font-medium text-[var(--foreground)] hover:bg-[var(--muted)]">
                    <input
                      type="checkbox" className="size-4 shrink-0 accent-[var(--primary)]"
                      checked={allShownSelected}
                      ref={(el) => { if (el) el.indeterminate = someShownSelected; }}
                      onChange={() => (allShownSelected ? deselectShown() : selectShown())}
                    />
                    <span className="truncate">(Chọn tất cả{optQ.trim() ? ' kết quả tìm' : ''})</span>
                  </label>
                  {renderedOptions.map((o) => (
                    <label key={o.value} className="flex min-h-9 cursor-pointer items-center gap-2 px-2 py-1 text-[13px] text-[var(--foreground)] hover:bg-[var(--muted)]">
                      <input
                        type="checkbox" className="size-4 shrink-0 accent-[var(--primary)]"
                        checked={effectiveValues.includes(o.value)} onChange={() => toggleOption(o.value)}
                      />
                      <span className={cn('min-w-0 flex-1 truncate', o.value === '' && 'italic text-[var(--muted-foreground)]')}>
                        {o.label ?? (o.value === '' ? '(Trống)' : o.value)}
                      </span>
                      {o.count !== undefined ? (
                        <span className="shrink-0 text-xs text-[var(--text-muted)]">{o.count.toLocaleString('vi-VN')}</span>
                      ) : null}
                    </label>
                  ))}
                  {!shownOptions.length ? (
                    <p className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
                      {normOptions.length ? 'Không có giá trị khớp từ khoá tìm.' : 'Chưa có danh sách giá trị — dùng bộ lọc điều kiện ở trên.'}
                    </p>
                  ) : null}
                  {shownOptions.length > renderedOptions.length ? (
                    <p className="px-2 py-1.5 text-xs text-[var(--muted-foreground)]">
                      Đang hiện {renderedOptions.length.toLocaleString('vi-VN')}/{shownOptions.length.toLocaleString('vi-VN')} giá trị — gõ tìm để thu hẹp.
                    </p>
                  ) : null}
                </div>
                {draft.mode === 'values' && draft.values.length === 0 ? (
                  <p className="mt-1 text-xs text-[var(--danger)]">Chọn ít nhất một giá trị, hoặc bấm Huỷ.</p>
                ) : null}
              </div>
            ) : null}

            <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--border-light)] px-2 pb-1 pt-2.5">
              <Button type="button" size="sm" variant="outline" className="min-h-9 px-4" onClick={() => close()}>Huỷ</Button>
              <Button type="submit" size="sm" className="min-h-9 px-4" disabled={draftInvalid}>OK</Button>
            </div>
          </form>
        </div>
      ) : null}
    </span>
  );
}

export interface ExcelFilterThProps extends ExcelColumnFilterProps {
  thClassName?: string;
  colSpan?: number;
  rowSpan?: number;
}

/** `<th>` hoàn chỉnh kèm `aria-sort`, dùng thay `<th>` thường trong `<thead>`. */
export function ExcelFilterTh({ thClassName, colSpan, rowSpan, align = 'left', ...props }: ExcelFilterThProps) {
  const sort = cleanColumnFilter(props.value)?.sort;
  return (
    <th
      colSpan={colSpan} rowSpan={rowSpan}
      aria-sort={sort ? (sort === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn('whitespace-nowrap p-2 font-medium', align === 'right' && 'text-right', thClassName)}
    >
      <ExcelColumnFilter {...props} align={align} />
    </th>
  );
}
