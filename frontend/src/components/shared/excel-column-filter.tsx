'use client';

/**
 * Tiêu đề cột + popup sắp xếp/lọc kiểu Excel dùng chung cho mọi bảng QLBS.
 * Phong cách khớp `ExcelTh` hiện tại ở trang Danh sách tài sản
 * (nút lọc trên tiêu đề, popup `fixed` nền `var(--card)`, nút lọc tô
 * `var(--primary)` khi đang lọc) nhưng đầy đủ tính năng Excel:
 * sắp xếp theo kiểu cột, xoá lọc, lọc theo màu, bộ lọc số/chữ/ngày dạng
 * menu con, ô tìm + danh sách giá trị thật của cột để tích chọn, OK/Huỷ.
 *
 * Danh sách giá trị lấy từ `options` (trang truyền sẵn) hoặc `loadOptions`
 * (tải từ máy chủ theo từ khoá + phân trang). Không có cả hai thì mục tìm
 * giá trị vẫn hiện kèm thông báo chưa tải được, không biến mất.
 *
 * Trạng thái một cột là `ColumnFilterState` (`@/lib/excel-filter`);
 * trang giữ `Record<key, ColumnFilterState>` và gửi query `colFilters`
 * bằng `serializeColFilters`. Chuẩn đầy đủ: `docs/table-filter-standard.md`.
 */
import {
  ArrowDown, ArrowDown10, ArrowDownZA, ArrowUp, ArrowUp01, ArrowUpAZ, ArrowUpDown,
  Check, ChevronRight, Eraser, Filter, Loader2, Palette, Search, SlidersHorizontal,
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

/** Một giá trị trong danh sách tích chọn; `value: ''` là ô trống (hiện "(Trống)" nếu không có `label`). */
export interface ExcelFilterOption {
  value: string;
  label?: string;
  /** Số dòng mang giá trị này (tuỳ chọn, hiện mờ bên phải). */
  count?: number;
}

/** Tham số tải một trang giá trị phân biệt của cột từ máy chủ. */
export interface ExcelFilterLoadOptionsArgs {
  /** Từ khoá tìm (đã cắt khoảng trắng; rỗng = mọi giá trị). */
  q: string;
  /** Vị trí bắt đầu trong danh sách khớp `q`. */
  offset: number;
  /** Số giá trị tối đa một trang (component luôn truyền 100). */
  limit: number;
}

/**
 * Tải giá trị phân biệt thật của cột: trả một trang `options` (kèm `count`
 * nếu có, `value: ''` cho ô trống) và `total` = tổng số giá trị khớp `q`.
 * Thứ tự phải ổn định giữa các trang để phân trang không trùng/thiếu.
 */
export type ExcelFilterLoadOptions = (
  args: ExcelFilterLoadOptionsArgs,
) => Promise<{ options: ExcelFilterOption[]; total: number }>;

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
   * Danh sách giá trị phân biệt có sẵn để tích chọn (kèm ô tìm). Muốn lọc
   * ô trống, đưa thêm `{ value: '' }`. Nếu truyền cả `loadOptions` thì
   * `loadOptions` được ưu tiên (giá trị thật từ máy chủ).
   */
  options?: (string | ExcelFilterOption)[];
  /**
   * Tải giá trị phân biệt từ máy chủ khi mở popup, gõ tìm (debounce ~300ms)
   * và bấm "Tải thêm" (mỗi trang 100). Dùng cho cột nhiều giá trị không
   * truyền hết qua `options` được.
   */
  loadOptions?: ExcelFilterLoadOptions;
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

/**
 * Bản nháp trong popup. Ba trạng thái của danh sách tích chọn:
 * - `none`: chưa chạm / chọn tất cả = không lọc (mọi ô đều tích).
 * - `exclude`: bỏ tích vài giá trị từ trạng thái tất cả → `op: 'notIn'`,
 *   `values` là các giá trị bị loại trừ. Đúng cả khi chưa tải hết danh sách.
 * - `include`: chọn một tập con cụ thể (sau khi tìm / bỏ chọn tất cả rồi
 *   tích lại) → `op: 'in'`, `values` là các giá trị được chọn.
 * `condition`/`color` là hai cách lọc còn lại; cách chạm vào sau cùng thắng.
 */
type DraftMode = 'none' | 'condition' | 'include' | 'exclude' | 'color';

interface Draft {
  mode: DraftMode;
  op: ExcelFilterOp | '';
  value: string;
  value2: string;
  /** `include`: giá trị được chọn · `exclude`: giá trị bị loại trừ. */
  values: string[];
  colors: string[];
}

const EMPTY_DRAFT: Draft = { mode: 'none', op: '', value: '', value2: '', values: [], colors: [] };
/** Số giá trị tải mỗi trang qua `loadOptions`. */
const PAGE_SIZE = 100;
/** Chờ ngừng gõ tìm rồi mới gọi `loadOptions`. */
const SEARCH_DEBOUNCE_MS = 300;
/** Trần số dòng tích chọn vẽ một lúc; dài hơn thì gõ tìm để thu hẹp. */
const MAX_RENDERED_OPTIONS = 1000;
/** Trần số dòng "đã chọn ngoài danh sách đang tải" ghim trên đầu danh sách. */
const MAX_PINNED_OPTIONS = 100;

function draftFrom(state?: ColumnFilterState): Draft {
  const c = cleanColumnFilter(state);
  if (!c?.op) return EMPTY_DRAFT;
  if (c.op === 'in') return { ...EMPTY_DRAFT, mode: 'include', values: c.values ?? [] };
  if (c.op === 'notIn') return { ...EMPTY_DRAFT, mode: 'exclude', values: c.values ?? [] };
  if (c.op === 'color') return { ...EMPTY_DRAFT, mode: 'color', colors: c.values ?? [] };
  return { ...EMPTY_DRAFT, mode: 'condition', op: c.op, value: c.value ?? '', value2: c.value2 ?? '' };
}

function optionLabel(o: ExcelFilterOption): string {
  return o.label ?? (o.value === '' ? '(Trống)' : o.value);
}

function dedupeOptions(list: ExcelFilterOption[]): ExcelFilterOption[] {
  const seen = new Set<string>();
  const out: ExcelFilterOption[] = [];
  for (const o of list) {
    const value = String(o?.value ?? '');
    if (seen.has(value)) continue;
    seen.add(value);
    out.push({ value, label: o?.label, count: typeof o?.count === 'number' ? o.count : undefined });
  }
  return out;
}

interface RemoteState {
  options: ExcelFilterOption[];
  /** Tổng số giá trị khớp từ khoá hiện tại; `null` = chưa tải xong lần đầu. */
  total: number | null;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  /** Lỗi ở lần "Tải thêm" (vẫn còn danh sách cũ) hay lỗi tải từ đầu. */
  errorMore: boolean;
}

const EMPTY_REMOTE: RemoteState = {
  options: [], total: null, loading: false, loadingMore: false, error: false, errorMore: false,
};

function SortIcon({ dir, type }: { dir: ExcelSortDir; type: ExcelColumnType }) {
  const cls = 'size-4 shrink-0 text-[var(--muted-foreground)]';
  if (type === 'number' || type === 'money') return dir === 'asc' ? <ArrowUp01 className={cls} /> : <ArrowDown10 className={cls} />;
  if (type === 'date') return dir === 'asc' ? <ArrowUp className={cls} /> : <ArrowDown className={cls} />;
  return dir === 'asc' ? <ArrowUpAZ className={cls} /> : <ArrowDownZA className={cls} />;
}

function MenuRow({ icon, active, disabled, expanded, summary, onClick, children }: {
  icon: ReactNode; active?: boolean; disabled?: boolean;
  /** Có giá trị = hàng menu con kiểu Excel, hiện dấu ▸ (xoay khi mở). */
  expanded?: boolean;
  /** Tóm tắt điều kiện đang chọn, hiện mờ bên phải. */
  summary?: string;
  onClick: () => void; children: ReactNode;
}) {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick}
      aria-expanded={expanded}
      className={cn(
        'flex min-h-9 w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] font-normal text-[var(--foreground)]',
        'hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]',
        'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent',
        active && 'font-semibold text-[var(--accent-foreground)]',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {summary ? <span className="max-w-[45%] shrink-0 truncate text-xs font-normal text-[var(--muted-foreground)]">{summary}</span> : null}
      {active && expanded === undefined ? <Check className="size-4 shrink-0" /> : null}
      {expanded !== undefined ? (
        <ChevronRight className={cn('size-4 shrink-0 text-[var(--muted-foreground)] transition-transform', expanded && 'rotate-90')} />
      ) : null}
    </button>
  );
}

/**
 * Nút lọc + nhãn cột (đặt trong `<th>` sẵn có), hoặc dùng `ExcelFilterTh`
 * để component tự render `<th aria-sort>`.
 */
export function ExcelColumnFilter({
  label, type = 'text', value, onChange, options, loadOptions, colors,
  align = 'left', sortable = true, filterable = true, disabled, className,
}: ExcelColumnFilterProps) {
  const state = cleanColumnFilter(value);
  const filtering = isColumnFilterActive(state);
  const sort = state?.sort;
  const description = describeColumnFilter(state, type);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [expanded, setExpanded] = useState<'condition' | 'color' | null>(null);
  const [optQ, setOptQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [remote, setRemote] = useState<RemoteState>(EMPTY_REMOTE);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [selectAllBusy, setSelectAllBusy] = useState(false);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

  // `loadOptions` thường là arrow function mới mỗi lần render của trang:
  // giữ trong ref để không tải lại chỉ vì hàm đổi danh tính.
  const loadOptionsRef = useRef(loadOptions);
  useEffect(() => { loadOptionsRef.current = loadOptions; });
  const openRef = useRef(false);
  /** Số thứ tự yêu cầu tải; kết quả của yêu cầu cũ (đổi từ khoá/đóng popup) bị bỏ qua. */
  const seqRef = useRef(0);
  const remoteRef = useRef(remote);
  const updateRemote = useCallback((patch: Partial<RemoteState> | ((r: RemoteState) => RemoteState)) => {
    const next = typeof patch === 'function' ? patch(remoteRef.current) : { ...remoteRef.current, ...patch };
    remoteRef.current = next;
    setRemote(next);
  }, []);

  const hasRemote = Boolean(loadOptions);
  const normOptions = useMemo<ExcelFilterOption[] | undefined>(
    () => (hasRemote ? undefined : options?.map((o) => (typeof o === 'string' ? { value: o } : o))),
    [options, hasRemote],
  );
  const normColors = useMemo<ExcelFilterColor[] | undefined>(
    () => colors?.map((c) => (typeof c === 'string' ? { value: c } : c)),
    [colors],
  );
  const hasValueSource = hasRemote || (normOptions?.length ?? 0) > 0;

  const close = useCallback((returnFocus = true) => {
    openRef.current = false;
    seqRef.current += 1; // huỷ mọi yêu cầu tải đang bay
    setSelectAllBusy(false);
    setOpen(false);
    if (returnFocus) btnRef.current?.focus();
  }, []);

  const openPanel = () => {
    const d = draftFrom(state);
    setDraft(d);
    setExpanded(d.mode === 'condition' ? 'condition' : d.mode === 'color' ? 'color' : null);
    setOptQ('');
    setDebouncedQ('');
    updateRemote(EMPTY_REMOTE);
    openRef.current = true;
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      setPanelStyle(window.innerWidth < 640
        ? { left: 8, right: 8, bottom: 8, width: 'auto' }
        : { top: r.bottom + 4, left: Math.max(8, Math.min(window.innerWidth - 328, r.left)), width: 320 });
    }
    setOpen(true);
  };

  // Sau khi vẽ (và mỗi khi popup cao lên do mở menu con / tải thêm giá trị),
  // kẹp popup trong màn hình; không đủ chỗ bên dưới thì lật lên trên.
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
  }, [open, expanded, remote.options.length]);

  useEffect(() => {
    if (open && window.matchMedia('(pointer: fine)').matches) searchRef.current?.focus();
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

  // Gỡ component thì bỏ qua kết quả tải đang bay.
  useEffect(() => () => { openRef.current = false; seqRef.current += 1; }, []);

  // --- Tải giá trị từ máy chủ ----------------------------------------------
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(optQ.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [optQ]);

  /** Tải một trang; trả `null` khi lỗi hoặc kết quả đã cũ (đổi q/đóng popup). */
  const fetchPage = useCallback(async (q: string, offset: number) => {
    const load = loadOptionsRef.current;
    if (!load) return null;
    const seq = ++seqRef.current;
    try {
      const res = await load({ q, offset, limit: PAGE_SIZE });
      if (seq !== seqRef.current || !openRef.current) return null;
      return {
        options: dedupeOptions(Array.isArray(res?.options) ? res.options : []),
        total: typeof res?.total === 'number' && res.total >= 0 ? res.total : 0,
      };
    } catch {
      return seq === seqRef.current && openRef.current ? 'error' as const : null;
    }
  }, []);

  // Mở popup / đổi từ khoá (đã debounce) / bấm thử lại → tải trang đầu.
  useEffect(() => {
    if (!open || !loadOptionsRef.current) return;
    let cancelled = false;
    updateRemote((r) => ({ ...r, loading: true, error: false, errorMore: false }));
    void fetchPage(debouncedQ, 0).then((res) => {
      if (cancelled || res === null) return;
      if (res === 'error') updateRemote({ loading: false, error: true, errorMore: false });
      else updateRemote({ options: res.options, total: res.total, loading: false, error: false, errorMore: false });
    });
    return () => { cancelled = true; };
  }, [open, debouncedQ, reloadNonce, fetchPage, updateRemote]);

  const loadMore = useCallback(async () => {
    const cur = remoteRef.current;
    if (cur.loading || cur.loadingMore || cur.total === null || cur.options.length >= cur.total) return;
    updateRemote({ loadingMore: true, error: false, errorMore: false });
    const res = await fetchPage(debouncedQ, cur.options.length);
    if (res === null) return; // đã đóng popup / đổi từ khoá
    if (res === 'error') {
      updateRemote({ loadingMore: false, error: true, errorMore: true });
      return;
    }
    updateRemote((r) => ({
      ...r,
      options: dedupeOptions([...r.options, ...res.options]),
      total: res.total,
      loadingMore: false,
    }));
  }, [debouncedQ, fetchPage, updateRemote]);

  /**
   * Mọi giá trị khớp từ khoá đang tìm (tải nốt các trang còn lại nếu cần) —
   * để "Chọn tất cả kết quả tìm" theo đúng Excel, không liệt kê thiếu.
   * Trả `null` khi tải lỗi/bị huỷ; bản nháp giữ nguyên.
   */
  const ensureAllMatchingValues = useCallback(async (shown: ExcelFilterOption[]): Promise<string[] | null> => {
    if (!loadOptionsRef.current) return shown.map((o) => o.value);
    let cur = remoteRef.current;
    if (cur.total === null) return null;
    if (cur.options.length >= cur.total) return cur.options.map((o) => o.value);
    setSelectAllBusy(true);
    updateRemote({ loadingMore: true, error: false, errorMore: false });
    try {
      while (cur.total !== null && cur.options.length < cur.total) {
        const res = await fetchPage(debouncedQ, cur.options.length);
        if (res === null) return null;
        if (res === 'error' || res.options.length === 0) {
          updateRemote({ loadingMore: false, error: true, errorMore: true });
          return null;
        }
        updateRemote((r) => ({
          ...r,
          options: dedupeOptions([...r.options, ...res.options]),
          total: res.total,
        }));
        cur = remoteRef.current;
      }
      updateRemote({ loadingMore: false });
      return cur.options.map((o) => o.value);
    } finally {
      setSelectAllBusy(false);
    }
  }, [debouncedQ, fetchPage, updateRemote]);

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
  const effectiveQ = hasRemote ? debouncedQ : optQ.trim();
  const searching = effectiveQ.length > 0;
  const pendingSearch = hasRemote && optQ.trim() !== debouncedQ;
  const shownOptions = useMemo(() => {
    if (hasRemote) return remote.options;
    if (!normOptions) return [];
    const q = normalizeVN(optQ.trim());
    if (!q) return normOptions;
    return normOptions.filter((o) => normalizeVN(o.label ?? o.value).includes(q) || normalizeVN(o.value).includes(q));
  }, [hasRemote, remote.options, normOptions, optQ]);
  const renderedOptions = shownOptions.slice(0, MAX_RENDERED_OPTIONS);
  const totalMatching = hasRemote ? remote.total : shownOptions.length;
  const shownSet = useMemo(() => new Set(shownOptions.map((o) => o.value)), [shownOptions]);

  /**
   * Toàn bộ giá trị của cột đã biết chắc (để nhận ra "tích hết = không lọc"
   * và "bỏ hết = không hợp lệ"): danh sách tĩnh, hoặc đã tải hết khi không tìm.
   */
  const universe = useMemo<string[] | null>(() => {
    if (!hasRemote) return normOptions ? normOptions.map((o) => o.value) : null;
    if (!searching && remote.total !== null && remote.options.length >= remote.total) {
      return remote.options.map((o) => o.value);
    }
    return null;
  }, [hasRemote, normOptions, searching, remote.total, remote.options]);

  const isChecked = useCallback((v: string) => {
    if (draft.mode === 'include') return draft.values.includes(v);
    if (draft.mode === 'exclude') return !draft.values.includes(v);
    return true; // none/condition/color: danh sách coi như tích tất cả
  }, [draft.mode, draft.values]);

  const shownCheckedCount = shownOptions.filter((o) => isChecked(o.value)).length;
  const allShownChecked = shownOptions.length > 0 && shownCheckedCount === shownOptions.length;
  const fullyLoadedMatching = totalMatching !== null && shownOptions.length >= totalMatching;
  // Mọi giá trị khớp (kể cả chưa tải) đều đang tích?
  const allMatchingChecked = allShownChecked && (
    draft.mode !== 'include' && draft.mode !== 'exclude'
      ? true
      : fullyLoadedMatching
        || (draft.mode === 'include' && totalMatching !== null && draft.values.length >= totalMatching)
  );
  const someMatchingChecked = shownCheckedCount > 0 && !allMatchingChecked;
  const listBusy = selectAllBusy || (hasRemote && remote.loading);
  const selectAllDisabled = !hasValueSource || listBusy || pendingSearch
    || (hasRemote && remote.loadingMore) || shownOptions.length === 0;

  // Giá trị đã chọn/loại trừ từ trước nhưng chưa nằm trong trang đang tải:
  // ghim trên đầu danh sách (khi không tìm) để vẫn thấy và bỏ tích được.
  const pinnedValues = !searching && (draft.mode === 'include' || draft.mode === 'exclude')
    ? draft.values.filter((v) => !shownSet.has(v))
    : [];
  const outsideShownCount = draft.mode === 'include' || draft.mode === 'exclude'
    ? draft.values.filter((v) => !shownSet.has(v)).length
    : 0;

  const toggleOption = (v: string) => {
    if (listBusy) return;
    setDraft((d) => {
      if (d.mode === 'include') {
        return { ...d, values: d.values.includes(v) ? d.values.filter((x) => x !== v) : [...d.values, v] };
      }
      if (d.mode === 'exclude') {
        const values = d.values.includes(v) ? d.values.filter((x) => x !== v) : [...d.values, v];
        return values.length ? { ...d, values } : EMPTY_DRAFT;
      }
      // Đang "tất cả" (hoặc đang lọc điều kiện/màu) mà bỏ tích một giá trị
      // → loại trừ giá trị đó, không cần biết toàn bộ danh sách.
      return { ...EMPTY_DRAFT, mode: 'exclude', values: [v] };
    });
  };

  /** Chọn tất cả: không tìm = không lọc; đang tìm = chỉ các giá trị khớp (Excel). */
  const selectMatching = async () => {
    if (selectAllDisabled) return;
    if (!searching) {
      setDraft(EMPTY_DRAFT);
      return;
    }
    const matching = await ensureAllMatchingValues(shownOptions);
    if (matching) setDraft({ ...EMPTY_DRAFT, mode: 'include', values: matching });
  };

  /** Bỏ chọn các giá trị đang hiện/khớp; không tìm = bỏ chọn tất cả. */
  const deselectMatching = async () => {
    if (selectAllDisabled) return;
    if (!searching) {
      setDraft({ ...EMPTY_DRAFT, mode: 'include', values: [] });
      return;
    }
    const matching = await ensureAllMatchingValues(shownOptions);
    if (!matching) return;
    const matchingSet = new Set(matching);
    setDraft((d) => {
      if (d.mode === 'include') return { ...d, values: d.values.filter((v) => !matchingSet.has(v)) };
      if (d.mode === 'exclude') return { ...d, values: [...new Set([...d.values, ...matching])] };
      return { ...EMPTY_DRAFT, mode: 'exclude', values: matching };
    });
  };

  const toggleColor = (v: string) => setDraft((d) => {
    const current = d.mode === 'color' ? d.colors : [];
    return { ...EMPTY_DRAFT, mode: 'color', colors: current.includes(v) ? current.filter((x) => x !== v) : [...current, v] };
  });

  const setCondition = (patch: Partial<Draft>) => setDraft((d) => ({
    ...EMPTY_DRAFT,
    op: d.mode === 'condition' ? d.op : '',
    value: d.mode === 'condition' ? d.value : '',
    value2: d.mode === 'condition' ? d.value2 : '',
    ...patch,
    mode: 'condition',
  }));

  // --- OK / Huỷ -------------------------------------------------------------
  const excludeCoversUniverse = draft.mode === 'exclude' && universe !== null && universe.length > 0
    && universe.every((v) => draft.values.includes(v));
  const draftInvalid = selectAllBusy
    || (draft.mode === 'include' && draft.values.length === 0)
    || excludeCoversUniverse
    || (draft.mode === 'color' && draft.colors.length === 0);

  const applyDraft = (e?: FormEvent) => {
    e?.preventDefault();
    if (draftInvalid) return;
    const base: ColumnFilterState = { sort };
    let next: ColumnFilterState = base;
    if (draft.mode === 'include') {
      // Tích hết mọi giá trị đã biết chắc = không lọc.
      const coversAll = universe !== null && universe.length > 0
        && universe.every((v) => draft.values.includes(v));
      if (!coversAll) next = { ...base, op: 'in', values: draft.values };
    } else if (draft.mode === 'exclude') {
      if (draft.values.length) next = { ...base, op: 'notIn', values: draft.values };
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
  const conditionSummary = draft.mode === 'condition' && draft.op
    ? `${excelFilterOpLabel(draft.op, type)}${draft.value ? ` “${draft.value}”` : ''}${draft.op === 'between' && draft.value2 ? ` – “${draft.value2}”` : ''}`
    : undefined;
  const colorSummary = draft.mode === 'color' && draft.colors.length
    ? `${draft.colors.length} màu`
    : undefined;

  const shownCountText = totalMatching !== null
    ? `Hiện ${shownOptions.length.toLocaleString('vi-VN')}/${totalMatching.toLocaleString('vi-VN')} giá trị${searching ? ' khớp' : ''}`
    : `Hiện ${shownOptions.length.toLocaleString('vi-VN')} giá trị`;
  const statusText = !hasValueSource
    ? ''
    : draft.mode === 'include'
      ? `Đã chọn ${draft.values.length.toLocaleString('vi-VN')} giá trị${outsideShownCount ? ` (gồm ${outsideShownCount.toLocaleString('vi-VN')} ngoài danh sách đang hiện)` : ''} · ${shownCountText}`
      : draft.mode === 'exclude'
        ? `Loại trừ ${draft.values.length.toLocaleString('vi-VN')} giá trị, còn lại đều được chọn · ${shownCountText}`
        : shownCountText;

  const checkboxCls = 'size-4 shrink-0 accent-[var(--primary)] disabled:cursor-not-allowed';
  const rowCls = 'flex min-h-9 cursor-pointer items-center gap-2 px-2 py-1 text-[13px] text-[var(--foreground)] hover:bg-[var(--muted)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50';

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
          className="thin-scroll fixed z-50 max-h-[calc(100dvh-16px)] overflow-y-auto whitespace-normal rounded-lg border border-[var(--border)] bg-[var(--card)] p-2 text-left font-normal normal-case tracking-normal shadow-2xl"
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
              <div>
                <MenuRow
                  icon={<Palette className="size-4 shrink-0 text-[var(--muted-foreground)]" />}
                  active={draft.mode === 'color' && draft.colors.length > 0}
                  expanded={expanded === 'color'} summary={colorSummary}
                  onClick={() => setExpanded((x) => (x === 'color' ? null : 'color'))}
                >
                  Lọc theo màu
                </MenuRow>
                {expanded === 'color' ? (
                  <div className="mb-1 ml-7 mr-1 rounded-lg border border-[var(--border-light)] px-2 py-2">
                    <div className="flex flex-wrap gap-1.5">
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
              </div>
            ) : null}

            <div>
              <MenuRow
                icon={<SlidersHorizontal className="size-4 shrink-0 text-[var(--muted-foreground)]" />}
                active={draft.mode === 'condition' && Boolean(draft.op)}
                expanded={expanded === 'condition'} summary={conditionSummary}
                onClick={() => setExpanded((x) => (x === 'condition' ? null : 'condition'))}
              >
                {conditionTitle}
              </MenuRow>
              {expanded === 'condition' ? (
                <div className="mb-1 ml-7 mr-1 rounded-lg border border-[var(--border-light)] px-2 py-2">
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
              ) : null}
            </div>

            {/* Ô tìm + danh sách giá trị thật của cột — luôn hiện như Excel. */}
            <div className="mt-2 border-t border-[var(--border-light)] px-2 pt-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  ref={searchRef} className="pl-8" placeholder="Tìm giá trị…" aria-label={`Tìm giá trị trong cột ${label}`}
                  value={optQ} disabled={!hasValueSource || selectAllBusy}
                  onChange={(e) => setOptQ(e.target.value)}
                />
                {hasRemote && (remote.loading || pendingSearch) ? (
                  <Loader2 className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-[var(--text-muted)]" aria-hidden />
                ) : null}
              </div>

              {hasValueSource ? (
                <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 text-[var(--muted-foreground)]" aria-live="polite">{statusText}</span>
                  <span className="inline-flex shrink-0 gap-1">
                    <button type="button" disabled={selectAllDisabled} onClick={() => void selectMatching()}
                      className="rounded px-1.5 py-1 font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-40">
                      Chọn tất cả
                    </button>
                    <button type="button" disabled={selectAllDisabled} onClick={() => void deselectMatching()}
                      className="rounded px-1.5 py-1 font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-40">
                      Bỏ chọn
                    </button>
                  </span>
                </div>
              ) : null}

              <div className={cn('thin-scroll mt-1 max-h-52 overflow-y-auto rounded border border-[var(--border-light)] py-0.5',
                hasRemote && remote.loading && shownOptions.length > 0 && 'opacity-60')}>
                {!hasValueSource ? (
                  <p className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
                    Chưa tải được danh sách giá trị của cột này — dùng {conditionTitle.toLowerCase()} ở trên.
                  </p>
                ) : (
                  <>
                    <label className={cn(rowCls, 'font-medium')}>
                      <input
                        type="checkbox" className={checkboxCls}
                        aria-label={searching ? 'Chọn tất cả kết quả tìm' : 'Chọn tất cả'}
                        checked={allMatchingChecked} disabled={selectAllDisabled}
                        ref={(el) => { if (el) el.indeterminate = someMatchingChecked; }}
                        onChange={() => void (allMatchingChecked ? deselectMatching() : selectMatching())}
                      />
                      <span className="truncate">(Chọn tất cả{searching ? ' kết quả tìm' : ''})</span>
                      {selectAllBusy ? (
                        <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs text-[var(--muted-foreground)]">
                          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Đang tải nốt giá trị khớp…
                        </span>
                      ) : null}
                    </label>

                    {pinnedValues.slice(0, MAX_PINNED_OPTIONS).map((v) => (
                      <label key={`pinned-${v}`} className={rowCls}>
                        <input
                          type="checkbox" className={checkboxCls} disabled={listBusy}
                          checked={draft.mode === 'include'} onChange={() => toggleOption(v)}
                        />
                        <span className={cn('min-w-0 flex-1 truncate', v === '' && 'italic text-[var(--muted-foreground)]')}>
                          {v === '' ? '(Trống)' : v}
                        </span>
                        <span className="shrink-0 text-xs text-[var(--text-muted)]">ngoài danh sách đang tải</span>
                      </label>
                    ))}
                    {pinnedValues.length > MAX_PINNED_OPTIONS ? (
                      <p className="px-2 py-1.5 text-xs text-[var(--muted-foreground)]">
                        …và {(pinnedValues.length - MAX_PINNED_OPTIONS).toLocaleString('vi-VN')} giá trị nữa ngoài danh sách đang tải — gõ tìm để xem từng giá trị.
                      </p>
                    ) : null}

                    {renderedOptions.map((o) => (
                      <label key={o.value} className={rowCls}>
                        <input
                          type="checkbox" className={checkboxCls} disabled={listBusy}
                          checked={isChecked(o.value)} onChange={() => toggleOption(o.value)}
                        />
                        <span className={cn('min-w-0 flex-1 truncate', o.value === '' && 'italic text-[var(--muted-foreground)]')}>
                          {optionLabel(o)}
                        </span>
                        {o.count !== undefined ? (
                          <span className="shrink-0 text-xs text-[var(--text-muted)]">{o.count.toLocaleString('vi-VN')}</span>
                        ) : null}
                      </label>
                    ))}

                    {hasRemote && remote.loading && shownOptions.length === 0 ? (
                      <p className="flex items-center gap-2 px-2 py-2 text-xs text-[var(--muted-foreground)]" aria-live="polite">
                        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Đang tải danh sách giá trị…
                      </p>
                    ) : null}

                    {hasRemote && remote.error && !remote.errorMore && shownOptions.length === 0 ? (
                      <div className="flex items-center justify-between gap-2 px-2 py-2" role="alert">
                        <span className="text-xs text-[var(--danger)]">Không tải được danh sách giá trị.</span>
                        <button type="button" onClick={() => setReloadNonce((n) => n + 1)}
                          className="shrink-0 rounded px-1.5 py-1 text-xs font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]">
                          Thử lại
                        </button>
                      </div>
                    ) : null}

                    {!shownOptions.length && !(hasRemote && (remote.loading || remote.error)) ? (
                      <p className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
                        {searching
                          ? `Không có giá trị khớp “${effectiveQ}”.`
                          : 'Cột chưa có giá trị nào.'}
                      </p>
                    ) : null}

                    {shownOptions.length > renderedOptions.length ? (
                      <p className="px-2 py-1.5 text-xs text-[var(--muted-foreground)]">
                        Đang vẽ {renderedOptions.length.toLocaleString('vi-VN')}/{shownOptions.length.toLocaleString('vi-VN')} giá trị đã tải — gõ tìm để thu hẹp.
                      </p>
                    ) : null}

                    {hasRemote && remote.error && remote.errorMore ? (
                      <div className="flex items-center justify-between gap-2 px-2 py-1.5" role="alert">
                        <span className="text-xs text-[var(--danger)]">Không tải thêm được giá trị.</span>
                        <button type="button" onClick={() => void loadMore()}
                          className="shrink-0 rounded px-1.5 py-1 text-xs font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]">
                          Thử lại
                        </button>
                      </div>
                    ) : null}
                  </>
                )}
              </div>

              {hasRemote && remote.total !== null && remote.options.length < remote.total ? (
                <button
                  type="button" disabled={remote.loadingMore || remote.loading || selectAllBusy}
                  onClick={() => void loadMore()}
                  className="mt-1.5 flex min-h-9 w-full items-center justify-center gap-2 rounded border border-[var(--border-light)] px-2 py-1.5 text-[13px] font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {remote.loadingMore ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                  {remote.loadingMore
                    ? 'Đang tải thêm…'
                    : `Tải thêm giá trị (còn ${(remote.total - remote.options.length).toLocaleString('vi-VN')})`}
                </button>
              ) : null}

              {draft.mode === 'include' && draft.values.length === 0 ? (
                <p className="mt-1 text-xs text-[var(--danger)]">Chọn ít nhất một giá trị, hoặc bấm Huỷ.</p>
              ) : null}
              {excludeCoversUniverse ? (
                <p className="mt-1 text-xs text-[var(--danger)]">Đã bỏ chọn mọi giá trị — chọn lại ít nhất một giá trị, hoặc bấm Huỷ.</p>
              ) : null}
            </div>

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
