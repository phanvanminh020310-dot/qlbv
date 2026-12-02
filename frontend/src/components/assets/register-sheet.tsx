'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Columns3,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pencil,
  Search,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  type ColumnMeta,
  columnWidth,
  dateKey,
  excelLetter,
  fmtNumber,
  fold,
  isNumeric,
  type SheetData,
  type SheetRow,
  STATUS_LABEL,
  toNumber,
} from './register-types';

const ROW_H = 34;
const STT_W = 64;
export const SHEET_KEY = ['asset-register', 'sheet'] as const;
const GROUPS: { role: string; label: string }[] = [
  { role: '', label: 'Không nhóm' },
  { role: 'DEPT', label: 'Nhóm theo Khoa' },
  { role: 'TYPE', label: 'Nhóm theo Loại máy' },
  { role: 'GROUP_CODE', label: 'Nhóm theo Mã nhóm' },
  { role: 'STATUS', label: 'Nhóm theo Tình trạng' },
];

function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setValue(JSON.parse(raw));
    } catch {
      /* bỏ qua cấu hình hỏng */
    }
  }, [key]);
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* chế độ riêng tư */
      }
    },
    [key],
  );
  return [value, set] as const;
}

/** Bộ lọc cột: "abc" chứa · "=abc" bằng · ">0", "<=5" so sánh số · "-" ô trống · "*" ô có dữ liệu */
function matchFilter(value: string, filter: string, numeric: boolean) {
  const f = filter.trim();
  if (!f) return true;
  if (f === '-') return !value;
  if (f === '*') return !!value;
  const cmp = f.match(/^(>=|<=|>|<|=)\s*(.+)$/);
  if (cmp) {
    const [, op, rhs] = cmp;
    const a = toNumber(value), b = toNumber(rhs);
    if (op === '=' && (!numeric || b === null)) return fold(value) === fold(rhs);
    if (a === null || b === null) return false;
    return op === '>' ? a > b : op === '<' ? a < b : op === '>=' ? a >= b : op === '<=' ? a <= b : a === b;
  }
  return fold(value).includes(fold(f));
}

type Item =
  | { kind: 'group'; key: string; label: string; count: number; amount: number; collapsed: boolean; hint?: string }
  | { kind: 'row'; row: SheetRow; stt: number };

export function RegisterSheet({ data, canEdit, onEditRow }: { data: SheetData; canEdit: boolean; onEditRow: (r: SheetRow) => void }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ path: string; dir: 1 | -1 } | null>(null);
  const [groupBy, setGroupBy] = useStored('dsmay.groupBy', 'DEPT');
  const [hiddenLocal, setHiddenLocal] = useStored<string[]>('dsmay.hidden', []);
  const [freeze, setFreeze] = useStored('dsmay.freeze', 5);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [full, setFull] = useState(false);
  const [active, setActive] = useState<{ r: number; c: number } | null>(null);
  const [editing, setEditing] = useState<{ id: number; path: string; initial: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 640 });

  const cols = useMemo(() => data.columns.filter((c) => !c.hidden && !hiddenLocal.includes(c.path)), [data.columns, hiddenLocal]);
  const byRole = useMemo(() => {
    const m: Record<string, string> = {};
    for (const c of data.columns) if (c.role && !m[c.role]) m[c.role] = c.path;
    return m;
  }, [data.columns]);
  const colByPath = useMemo(() => new Map(data.columns.map((c) => [c.path, c])), [data.columns]);
  const widths = useMemo(() => cols.map(columnWidth), [cols]);
  const frozen = Math.min(freeze, cols.length);
  const lefts = useMemo(() => {
    const out: number[] = [];
    let x = STT_W;
    for (let i = 0; i < frozen; i++) {
      out.push(x);
      x += widths[i];
    }
    return out;
  }, [frozen, widths]);

  // Chỉ mục tìm kiếm tính một lần cho mỗi lần tải dữ liệu.
  const indexed = useMemo(
    () => data.rows.map((row) => ({ row, text: fold([row.code, row.departmentName ?? '', ...Object.values(row.cells)].join(' ')) })),
    [data.rows],
  );
  const options = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const c of data.columns) {
      if (c.type !== 'select' && !['DEPT', 'TYPE', 'GROUP_CODE', 'AGENCY'].includes(c.role)) continue;
      const set = new Set(c.options);
      for (const r of data.rows) if (r.cells[c.path]) set.add(r.cells[c.path]);
      out.set(c.path, [...set].sort((a, b) => a.localeCompare(b, 'vi')));
    }
    return out;
  }, [data.columns, data.rows]);

  const visible = useMemo(() => {
    const words = fold(query.trim()).split(/\s+/).filter(Boolean);
    const fs = Object.entries(filters).filter(([, v]) => v.trim());
    let list = indexed
      .filter(
        ({ row, text }) =>
          words.every((w) => text.includes(w)) &&
          fs.every(([path, f]) =>
            path === '__status'
              ? matchFilter(STATUS_LABEL[row.status] ?? row.status, f, false)
              : matchFilter(row.cells[path] ?? '', f, !!colByPath.get(path) && isNumeric(colByPath.get(path)!)),
          ),
      )
      .map((x) => x.row);
    if (sort) {
      const c = colByPath.get(sort.path);
      const key = (r: SheetRow) => {
        if (sort.path === '__status') return STATUS_LABEL[r.status] ?? r.status;
        const v = r.cells[sort.path] ?? '';
        if (c && isNumeric(c)) return toNumber(v) ?? -Infinity;
        if (c?.type === 'date') return dateKey(v);
        return v;
      };
      list = [...list].sort((a, b) => {
        const x = key(a), y = key(b);
        const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'vi', { numeric: true });
        return d * sort.dir;
      });
    }
    return list;
  }, [indexed, query, filters, sort, colByPath]);

  const amountPath = byRole.AMOUNT;
  const items = useMemo<Item[]>(() => {
    const path = groupBy ? byRole[groupBy] : '';
    if (!path) return visible.map((row, i) => ({ kind: 'row', row, stt: i + 1 }));
    const groups = new Map<string, SheetRow[]>();
    for (const r of visible) {
      const k = r.cells[path]?.trim() || '(Trống)';
      const g = groups.get(k);
      if (g) g.push(r);
      else groups.set(k, [r]);
    }
    const out: Item[] = [];
    let stt = 0;
    for (const [key, rows] of [...groups].sort((a, b) => a[0].localeCompare(b[0], 'vi', { numeric: true }))) {
      const isCollapsed = collapsed.has(key);
      const linked = groupBy === 'DEPT' ? rows.find((r) => r.departmentName)?.departmentName : undefined;
      out.push({
        kind: 'group',
        key,
        label: key,
        count: rows.length,
        amount: amountPath ? rows.reduce((s, r) => s + (toNumber(r.cells[amountPath]) ?? 0), 0) : 0,
        collapsed: isCollapsed,
        hint: groupBy === 'DEPT' ? (linked ? '→ ' + linked : key === '(Trống)' ? '' : 'chưa đối chiếu khoa') : undefined,
      });
      for (const row of rows) {
        stt++;
        if (!isCollapsed) out.push({ kind: 'row', row, stt });
      }
    }
    return out;
  }, [visible, groupBy, byRole, collapsed, amountPath]);

  const totals = useMemo(() => {
    const t = new Map<string, number>();
    for (const c of cols) {
      if (!isNumeric(c)) continue;
      let s = 0;
      for (const r of visible) s += toNumber(r.cells[c.path]) ?? 0;
      t.set(c.path, s);
    }
    return t;
  }, [cols, visible]);

  // Cuộn ảo: chỉ dựng các dòng đang nhìn thấy.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setView({ top: el.scrollTop, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [full]);
  const start = Math.max(0, Math.floor(view.top / ROW_H) - 12);
  const end = Math.min(items.length, Math.ceil((view.top + view.height) / ROW_H) + 12);

  // Tiêu đề 3 tầng như sổ Excel.
  const header = useMemo(() => {
    const levels = cols.map((c) => (c.levels.length > 3 ? [...c.levels.slice(0, 2), c.levels.slice(2).join(' / ')] : c.levels));
    const rows: { key: string; label: string; colSpan: number; rowSpan: number; col?: number }[][] = [[], [], []];
    for (let d = 0; d < 3; d++) {
      let i = 0;
      while (i < cols.length) {
        const L = levels[i];
        if (L.length - 1 === d) {
          rows[d].push({ key: cols[i].path, label: L[d], colSpan: 1, rowSpan: 3 - d, col: i });
          i++;
        } else if (L.length - 1 > d) {
          const prefix = L.slice(0, d + 1).join('\u0000');
          let j = i;
          while (j + 1 < cols.length && levels[j + 1].length - 1 > d && levels[j + 1].slice(0, d + 1).join('\u0000') === prefix) j++;
          rows[d].push({ key: prefix + d, label: L[d], colSpan: j - i + 1, rowSpan: 1 });
          i = j + 1;
        } else i++;
      }
    }
    return rows;
  }, [cols]);

  const rowItems = useMemo(() => items.map((it, i) => (it.kind === 'row' ? i : -1)).filter((i) => i >= 0), [items]);

  const commit = useCallback(
    async (row: SheetRow, path: string, value: string) => {
      setEditing(null);
      const v = value.trim();
      if ((row.cells[path] ?? '') === v) return;
      const previous = row.cells;
      const cells = { ...row.cells, [path]: v };
      const patch = (next: Record<string, string>) =>
        qc.setQueryData<SheetData>(SHEET_KEY, (old) =>
          old ? { ...old, rows: old.rows.map((r) => (r.id === row.id ? { ...r, cells: next } : r)) } : old,
        );
      patch(Object.fromEntries(Object.entries(cells).filter(([, x]) => x !== '')));
      try {
        const r = await apiFetch<{ cells?: Record<string, string>; warnings?: string[] }>(`/assets/register/${row.id}`, {
          method: 'PUT',
          body: { cells, previous },
        });
        if (r.cells) patch(r.cells);
        if (r.warnings?.length) toast.warning(r.warnings[0]);
        qc.invalidateQueries({ queryKey: ['asset-register', 'summary'] });
        qc.invalidateQueries({ queryKey: ['asset-register', 'mapping'] });
        qc.invalidateQueries({ queryKey: ['asset'] });
      } catch (e) {
        patch(previous);
        toast.error((e as Error).message);
        qc.invalidateQueries({ queryKey: SHEET_KEY });
      }
    },
    [qc],
  );

  const moveTo = useCallback(
    (r: number, c: number) => {
      const rr = Math.max(0, Math.min(rowItems.length - 1, r));
      const cc = Math.max(0, Math.min(cols.length - 1, c));
      setActive({ r: rr, c: cc });
      const el = scroller.current;
      const idx = rowItems[rr];
      if (!el || idx === undefined) return;
      const y = idx * ROW_H;
      const headerH = 4 * 30;
      if (y < el.scrollTop) el.scrollTop = y;
      else if (y + ROW_H > el.scrollTop + el.clientHeight - headerH - ROW_H) el.scrollTop = y + ROW_H * 2 + headerH - el.clientHeight;
    },
    [rowItems, cols.length],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing || !active || (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
    const item = items[rowItems[active.r]];
    const row = item?.kind === 'row' ? item.row : null;
    const col = cols[active.c];
    const keys: Record<string, [number, number]> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, e.shiftKey ? -1 : 1] };
    if (keys[e.key]) {
      e.preventDefault();
      moveTo(active.r + keys[e.key][0], active.c + keys[e.key][1]);
    } else if ((e.key === 'Enter' || e.key === 'F2') && row && col && canEdit) {
      e.preventDefault();
      setEditing({ id: row.id, path: col.path, initial: row.cells[col.path] ?? '' });
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && row && col && canEdit) {
      e.preventDefault();
      commit(row, col.path, '');
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'c' && row && col) {
      navigator.clipboard?.writeText(row.cells[col.path] ?? '');
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && row && col && canEdit) {
      setEditing({ id: row.id, path: col.path, initial: e.key });
      e.preventDefault();
    }
  };

  const filterCount = Object.values(filters).filter((v) => v.trim()).length;
  const totalWidth = STT_W + widths.reduce((s, w) => s + w, 0) + 120;
  const groupCols = useMemo(() => [...new Set(data.columns.map((c) => (c.levels.length > 1 ? c.levels[0] : 'Thông tin máy')))], [data.columns]);

  return (
    <div className={cn('flex flex-col bg-[var(--card)]', full ? 'fixed inset-0 z-50' : 'rounded-xl border shadow-sm')}>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <div className="relative min-w-52 flex-1 sm:max-w-80">
          <Search className="absolute left-3 top-2.5 size-4 text-[var(--muted-foreground)]" />
          <Input
            aria-label="Tìm trong sổ"
            placeholder="Tìm mã máy, khoa, serial, RAM…"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select aria-label="Nhóm dòng" className="w-auto" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
          {GROUPS.map((g) => (
            <option key={g.role} value={g.role}>
              {g.label}
            </option>
          ))}
        </Select>
        <Select aria-label="Cố định cột" className="w-auto" value={freeze} onChange={(e) => setFreeze(Number(e.target.value))}>
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {n ? `Cố định ${n} cột đầu` : 'Không cố định cột'}
            </option>
          ))}
        </Select>
        <details className="relative">
          <summary className="flex h-9.5 cursor-pointer list-none items-center gap-2 rounded-lg border px-3 text-sm hover:bg-[var(--muted)]">
            <Columns3 className="size-4" /> Cột {hiddenLocal.length ? `(ẩn ${hiddenLocal.length})` : ''}
          </summary>
          <div className="thin-scroll absolute right-0 z-40 mt-1 max-h-96 w-80 overflow-auto rounded-xl border bg-[var(--card)] p-3 text-sm shadow-xl">
            <div className="mb-2 flex justify-between">
              <button type="button" className="text-teal-700 hover:underline" onClick={() => setHiddenLocal([])}>
                Hiện tất cả
              </button>
              <button
                type="button"
                className="text-[var(--muted-foreground)] hover:underline"
                onClick={() => setHiddenLocal(data.columns.filter((c) => c.levels.length > 1).map((c) => c.path))}
              >
                Chỉ cột hồ sơ máy
              </button>
            </div>
            {groupCols.map((g) => (
              <fieldset key={g} className="mb-2">
                <legend className="text-xs font-semibold text-[var(--muted-foreground)]">{g}</legend>
                {data.columns
                  .filter((c) => !c.hidden && (c.levels.length > 1 ? c.levels[0] : 'Thông tin máy') === g)
                  .map((c) => (
                    <label key={c.path} className="flex items-center gap-2 py-0.5">
                      <input
                        type="checkbox"
                        className="accent-teal-600"
                        checked={!hiddenLocal.includes(c.path)}
                        onChange={(e) =>
                          setHiddenLocal(e.target.checked ? hiddenLocal.filter((p) => p !== c.path) : [...hiddenLocal, c.path])
                        }
                      />
                      <span className="truncate">{c.levels.slice(c.levels.length > 1 ? 1 : 0).join(' › ')}</span>
                    </label>
                  ))}
              </fieldset>
            ))}
          </div>
        </details>
        {filterCount > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setFilters({})}>
            <X className="size-4" /> Bỏ {filterCount} bộ lọc
          </Button>
        )}
        <span className="ml-auto text-xs tabular-nums text-[var(--muted-foreground)]">
          {visible.length.toLocaleString('vi-VN')}/{data.rows.length.toLocaleString('vi-VN')} máy
        </span>
        <Button variant="outline" size="icon" aria-label={full ? 'Thu nhỏ' : 'Toàn màn hình'} onClick={() => setFull(!full)}>
          {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </Button>
      </div>
      <div
        ref={scroller}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
        className={cn('thin-scroll relative overflow-auto outline-none', full ? 'flex-1' : 'h-[68vh] min-h-96')}
        role="grid"
        aria-rowcount={visible.length}
        aria-colcount={cols.length + 1}
      >
        <table className="border-separate border-spacing-0 text-[13px]" style={{ tableLayout: 'fixed', width: totalWidth }}>
          <colgroup>
            <col style={{ width: STT_W }} />
            {widths.map((w, i) => (
              <col key={cols[i].path} style={{ width: w }} />
            ))}
            <col style={{ width: 120 }} />
          </colgroup>
          <thead className="sticky top-0 z-30">
            {header.map((cells, d) => (
              <tr key={d}>
                {d === 0 && (
                  <th rowSpan={3} className="sticky left-0 z-20 border-b border-r bg-teal-900 px-2 text-xs font-semibold text-white">
                    STT
                  </th>
                )}
                {cells.map((h) => {
                  const sticky = h.col !== undefined && h.col < frozen;
                  const c = h.col !== undefined ? cols[h.col] : undefined;
                  const sorted = c && sort?.path === c.path ? sort.dir : 0;
                  return (
                    <th
                      key={h.key}
                      colSpan={h.colSpan}
                      rowSpan={h.rowSpan}
                      scope={c ? 'col' : 'colgroup'}
                      title={c ? `${excelLetter(h.col! + 1)} · ${c.path}${c.note ? '\n' + c.note : ''}` : undefined}
                      style={sticky ? { left: lefts[h.col!] } : undefined}
                      className={cn(
                        'border-b border-r border-teal-800/40 px-1.5 py-1 text-center text-[11px] font-semibold leading-tight',
                        c ? 'bg-teal-50 text-teal-950 dark:bg-teal-950 dark:text-teal-50' : 'bg-teal-800 text-white',
                        sticky && 'sticky z-20',
                      )}
                    >
                      {c ? (
                        <button
                          type="button"
                          className="inline-flex w-full items-center justify-center gap-1 hover:underline"
                          onClick={() => setSort(sorted === 1 ? { path: c.path, dir: -1 } : sorted === -1 ? null : { path: c.path, dir: 1 })}
                        >
                          <span className="line-clamp-3">{h.label}</span>
                          {sorted === 1 ? <ArrowUp className="size-3 shrink-0" /> : sorted === -1 ? <ArrowDown className="size-3 shrink-0" /> : null}
                        </button>
                      ) : (
                        h.label
                      )}
                    </th>
                  );
                })}
                {d === 0 && (
                  <th rowSpan={3} className="border-b bg-teal-50 px-2 text-[11px] font-semibold text-teal-950 dark:bg-teal-950 dark:text-teal-50">
                    <button
                      type="button"
                      className="hover:underline"
                      onClick={() =>
                        setSort(sort?.path === '__status' ? (sort.dir === 1 ? { path: '__status', dir: -1 } : null) : { path: '__status', dir: 1 })
                      }
                    >
                      Trạng thái QLBV
                    </button>
                  </th>
                )}
              </tr>
            ))}
            <tr>
              <th className="sticky left-0 z-20 border-b border-r bg-[var(--muted)] px-1 text-[10px] font-normal text-[var(--muted-foreground)]">
                Lọc
              </th>
              {cols.map((c, i) => (
                <th
                  key={c.path}
                  style={i < frozen ? { left: lefts[i] } : undefined}
                  className={cn('border-b border-r bg-[var(--muted)] p-0.5', i < frozen && 'sticky z-20')}
                >
                  <input
                    aria-label={'Lọc ' + c.levels.join(' ')}
                    list={options.has(c.path) ? 'flt-' + i : undefined}
                    value={filters[c.path] ?? ''}
                    onChange={(e) => setFilters({ ...filters, [c.path]: e.target.value })}
                    placeholder={isNumeric(c) ? '>0' : '…'}
                    title='Chứa chữ · "=x" bằng · ">0", "<=5" so sánh số · "-" ô trống · "*" có dữ liệu'
                    className={cn(
                      'h-6 w-full rounded border-0 bg-[var(--card)] px-1 text-[11px] font-normal outline-none focus:ring-1 focus:ring-teal-500',
                      filters[c.path]?.trim() && 'ring-1 ring-teal-500',
                    )}
                  />
                  {options.has(c.path) && (
                    <datalist id={'flt-' + i}>
                      {options.get(c.path)!.slice(0, 200).map((o) => (
                        <option key={o} value={'=' + o} />
                      ))}
                    </datalist>
                  )}
                </th>
              ))}
              <th className="border-b bg-[var(--muted)] p-0.5">
                <input
                  aria-label="Lọc trạng thái"
                  value={filters.__status ?? ''}
                  onChange={(e) => setFilters({ ...filters, __status: e.target.value })}
                  placeholder="…"
                  className="h-6 w-full rounded bg-[var(--card)] px-1 text-[11px] font-normal outline-none"
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {start > 0 && (
              <tr aria-hidden style={{ height: start * ROW_H }}>
                <td colSpan={cols.length + 2} />
              </tr>
            )}
            {items.slice(start, end).map((it, k) => {
              const idx = start + k;
              if (it.kind === 'group')
                return (
                  <tr key={'g' + it.key} style={{ height: ROW_H }}>
                    <td colSpan={cols.length + 2} className="border-b bg-slate-100 p-0 dark:bg-slate-800">
                      <button
                        type="button"
                        className="sticky left-0 flex h-[33px] items-center gap-2 px-3 text-left text-[13px] font-semibold"
                        onClick={() => {
                          const next = new Set(collapsed);
                          if (next.has(it.key)) next.delete(it.key);
                          else next.add(it.key);
                          setCollapsed(next);
                        }}
                      >
                        {it.collapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                        {it.label}
                        <span className="rounded bg-[var(--card)] px-1.5 text-xs font-normal tabular-nums">{it.count} máy</span>
                        {it.amount > 0 && (
                          <span className="text-xs font-normal tabular-nums text-[var(--muted-foreground)]">{fmtNumber(it.amount, true)} đ</span>
                        )}
                        {it.hint && (
                          <span className={cn('text-xs font-normal', it.hint.startsWith('→') ? 'text-teal-700' : 'text-amber-700')}>{it.hint}</span>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              const r = rowItems.indexOf(idx);
              return (
                <SheetRowView
                  key={it.row.id}
                  row={it.row}
                  stt={it.stt}
                  cols={cols}
                  frozen={frozen}
                  lefts={lefts}
                  activeCol={active?.r === r ? active.c : -1}
                  editingPath={editing?.id === it.row.id ? editing.path : null}
                  editingInitial={editing?.id === it.row.id ? editing.initial : ''}
                  canEdit={canEdit}
                  options={options}
                  onSelect={(c) => setActive({ r, c })}
                  onStartEdit={(c) => canEdit && setEditing({ id: it.row.id, path: cols[c].path, initial: it.row.cells[cols[c].path] ?? '' })}
                  onCommit={(path, value, move) => {
                    commit(it.row, path, value);
                    scroller.current?.focus();
                    if (move) moveTo(r + 1, active?.c ?? 0);
                  }}
                  onCancel={() => {
                    setEditing(null);
                    scroller.current?.focus();
                  }}
                  onOpen={() => onEditRow(it.row)}
                />
              );
            })}
            {end < items.length && (
              <tr aria-hidden style={{ height: (items.length - end) * ROW_H }}>
                <td colSpan={cols.length + 2} />
              </tr>
            )}
          </tbody>
          <tfoot className="sticky bottom-0 z-30">
            <tr>
              <td className="sticky left-0 z-20 border-t-2 border-r border-teal-700 bg-teal-50 px-2 text-xs font-semibold dark:bg-teal-950">
                Cộng
              </td>
              {cols.map((c, i) => (
                <td
                  key={c.path}
                  style={i < frozen ? { left: lefts[i] } : undefined}
                  className={cn(
                    'h-8 truncate border-t-2 border-r border-teal-700 bg-teal-50 px-2 text-right text-xs font-semibold tabular-nums dark:bg-teal-950',
                    i < frozen && 'sticky z-20',
                  )}
                >
                  {totals.has(c.path) ? fmtNumber(totals.get(c.path)!, c.type === 'money') : ''}
                </td>
              ))}
              <td className="border-t-2 border-teal-700 bg-teal-50 dark:bg-teal-950" />
            </tr>
          </tfoot>
        </table>
        {!items.length && <p className="p-10 text-center text-sm text-[var(--muted-foreground)]">Không có máy phù hợp bộ lọc.</p>}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t px-3 py-2 text-[11px] text-[var(--muted-foreground)]">
        <span>Nhấp đúp hoặc Enter để sửa ô · phím mũi tên để di chuyển · Delete xoá ô · Ctrl+C chép</span>
        <span>SL thực tế = KK đầu kỳ + Tăng − Giảm; Thành tiền = SL thực tế × Đơn giá (tự tính khi sửa)</span>
        <span className="text-red-700">Ô đỏ: SL thực tế ≠ tổng phân cấp chất lượng</span>
      </div>
    </div>
  );
}

const SheetRowView = memo(function SheetRowView({
  row,
  stt,
  cols,
  frozen,
  lefts,
  activeCol,
  editingPath,
  editingInitial,
  canEdit,
  options,
  onSelect,
  onStartEdit,
  onCommit,
  onCancel,
  onOpen,
}: {
  row: SheetRow;
  stt: number;
  cols: ColumnMeta[];
  frozen: number;
  lefts: number[];
  activeCol: number;
  editingPath: string | null;
  editingInitial: string;
  canEdit: boolean;
  options: Map<string, string[]>;
  onSelect: (c: number) => void;
  onStartEdit: (c: number) => void;
  onCommit: (path: string, value: string, move: boolean) => void;
  onCancel: () => void;
  onOpen: () => void;
}) {
  const done = useRef(false);
  useEffect(() => {
    done.current = false;
  }, [editingPath]);
  return (
    <tr className="group" style={{ height: ROW_H }}>
      <td className="sticky left-0 z-10 border-b border-r bg-[var(--card)] px-1 text-center text-xs tabular-nums text-[var(--muted-foreground)] group-hover:bg-teal-50 dark:group-hover:bg-teal-950">
        <span className="group-hover:hidden">{stt}</span>
        <span className="hidden items-center justify-center gap-0.5 group-hover:flex">
          {canEdit && (
            <button type="button" aria-label={'Sửa toàn bộ ' + row.name} className="rounded p-1 hover:bg-teal-100 dark:hover:bg-teal-900" onClick={onOpen}>
              <Pencil className="size-3.5" />
            </button>
          )}
          <Link href={`/tai-san/${row.id}`} prefetch={false} aria-label={'Hồ sơ ' + row.name} className="rounded p-1 hover:bg-teal-100 dark:hover:bg-teal-900">
            <ExternalLink className="size-3.5" />
          </Link>
        </span>
      </td>
      {cols.map((c, i) => {
        const value = row.cells[c.path] ?? '';
        const sticky = i < frozen;
        const num = isNumeric(c);
        const bad = row.mismatch && c.role === 'ACTUAL';
        const unlinked = c.role === 'DEPT' && value && !row.departmentId;
        if (editingPath === c.path) {
          const list = options.get(c.path);
          return (
            <td
              key={c.path}
              style={sticky ? { left: lefts[i] } : undefined}
              className={cn('relative border-b border-r bg-[var(--card)] p-0', sticky && 'sticky z-10')}
            >
              <input
                autoFocus
                defaultValue={editingInitial}
                list={list ? 'ed-' + row.id + '-' + i : undefined}
                inputMode={num ? 'decimal' : undefined}
                placeholder={c.type === 'date' ? 'dd/mm/yyyy' : undefined}
                className="absolute inset-0 z-20 h-full w-full min-w-40 border-2 border-teal-600 bg-[var(--card)] px-1.5 text-[13px] outline-none"
                onFocus={(e) => {
                  const len = e.currentTarget.value.length;
                  e.currentTarget.setSelectionRange(len, len);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    done.current = true;
                    onCommit(c.path, e.currentTarget.value, true);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    done.current = true;
                    onCancel();
                  }
                }}
                onBlur={(e) => {
                  if (!done.current) onCommit(c.path, e.currentTarget.value, false);
                }}
              />
              {list && (
                <datalist id={'ed-' + row.id + '-' + i}>
                  {list.slice(0, 300).map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
              )}
            </td>
          );
        }
        return (
          <td
            key={c.path}
            role="gridcell"
            aria-selected={activeCol === i}
            style={sticky ? { left: lefts[i] } : undefined}
            title={value.length > 18 ? value : unlinked ? 'Chưa đối chiếu với khoa trong hệ thống' : bad ? 'SL thực tế khác tổng phân cấp chất lượng' : undefined}
            onClick={() => onSelect(i)}
            onDoubleClick={() => onStartEdit(i)}
            className={cn(
              'truncate border-b border-r px-1.5 group-hover:bg-teal-50/70 dark:group-hover:bg-teal-950/60',
              sticky ? 'sticky z-10 bg-[var(--card)]' : '',
              num && 'text-right tabular-nums',
              c.role === 'NAME' && 'font-medium text-teal-800 dark:text-teal-300',
              bad && 'bg-red-50 text-red-700 dark:bg-red-950',
              activeCol === i && 'outline outline-2 -outline-offset-2 outline-teal-600',
            )}
          >
            {unlinked && <span className="mr-1 inline-block size-1.5 rounded-full bg-amber-500 align-middle" />}
            {num && toNumber(value) !== null ? fmtNumber(toNumber(value)!, c.type === 'money') : value}
          </td>
        );
      })}
      <td className="truncate border-b px-1.5 text-xs group-hover:bg-teal-50/70 dark:group-hover:bg-teal-950/60">
        <span
          className={cn(
            'rounded px-1.5 py-0.5',
            row.status === 'DANG_SU_DUNG' && 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
            row.status === 'TRONG_KHO' && 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
            ['HONG', 'CHO_THANH_LY', 'MAT'].includes(row.status) && 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
          )}
        >
          {STATUS_LABEL[row.status] ?? row.status}
        </span>
      </td>
    </tr>
  );
});
