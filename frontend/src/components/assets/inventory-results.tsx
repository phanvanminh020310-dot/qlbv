'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Eraser, Pencil, Search, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AssetStatus, DueBadge, Field, Pill } from '@/components/assets/asset-ui';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { ASSET_CONDITION, money, useAssetCatalog, useAssetOptions } from '@/lib/assets';
import { CHECK_BUTTON, INVENTORY_RESOLUTION, INVENTORY_RESULT, type InventoryItemRow } from '@/lib/inventory';
import { cn, formatDate } from '@/lib/utils';
import type { InventoryDetail } from '@/app/(app)/tai-san/kiem-ke/[id]/page';
import { SearchableSelect } from '@/components/ui/search-select';
import { ExcelFilterTh } from '@/components/shared/excel-column-filter';
import {
  countActiveColumnFilters, extractColumnSort, serializeColFilters, setColumnFilterState,
  type ColumnFilters, type ExcelColumnType,
} from '@/lib/excel-filter';
import { filterValuesLoader } from '@/lib/filter-values';

const stateMap: Record<string, { label: string; color: string }> = {
  CO: { label: 'Có', color: '#2fb344' },
  KHONG_THAY: { label: 'Không thấy', color: '#d63939' },
  CHUA_KIEM: { label: 'Chưa kiểm', color: '#626d7d' },
};

/** Bộ lọc + bảng chi tiết dòng kiểm kê */
export function InventoryResults({ id, detail: d }: { id: number; detail: InventoryDetail }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ q: '', result: '', checkState: '', departmentId: '', expected: '', removed: '' });
  const [colFilters, setColFilters] = useState<ColumnFilters>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  useEffect(() => {
    try {
      const ps = Number(localStorage.getItem('qlbs.inventory.items.pageSize'));
      if ([20, 50, 100, 200, 500].includes(ps)) setPageSize(ps);
    } catch { /* bỏ qua */ }
  }, []);
  const [editing, setEditing] = useState<InventoryItemRow | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [allFiltered, setAllFiltered] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const opts = useAssetOptions();
  const colQs = serializeColFilters(colFilters, { includeSort: false });
  const colSort = extractColumnSort(colFilters);
  const qs = new URLSearchParams({
    page: String(page), pageSize: String(pageSize),
    ...(f.q ? { q: f.q } : {}), ...(f.result ? { result: f.result } : {}), ...(f.checkState ? { checkState: f.checkState } : {}),
    ...(f.departmentId ? { departmentId: f.departmentId } : {}), ...(f.expected ? { expected: f.expected } : {}), ...(f.removed ? { removed: f.removed } : {}),
    ...(colQs ? { colFilters: colQs } : {}),
    ...(colSort ? { sortBy: colSort.sortBy, sortDir: colSort.sortDir } : {}),
  });
  const q = useQuery({
    queryKey: ['asset-inventory-items', id, qs.toString()],
    queryFn: () => apiFetch<{ items: InventoryItemRow[]; total: number; page: number; pageSize: number }>(`/asset-inventories/${id}/items?${qs}`),
    placeholderData: keepPreviousData,
    refetchInterval: d.status === 'DANG_KIEM_KE' ? 15_000 : false,
  });
  const items = q.data?.items ?? [];
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const activeCols = countActiveColumnFilters(colFilters);

  const patch = useMutation({
    mutationFn: ({ itemId, body }: { itemId: number; body: Record<string, unknown> }) => apiFetch(`/asset-inventories/${id}/items/${itemId}`, { method: 'PUT', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['asset-inventory-items', id] });
      void qc.invalidateQueries({ queryKey: ['asset-inventory', id] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const del = useMutation({
    mutationFn: (itemId: number) => apiFetch(`/asset-inventories/${id}/items/${itemId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['asset-inventory-items', id] });
      void qc.invalidateQueries({ queryKey: ['asset-inventory', id] });
      toast.success('Đã xoá dòng thừa quét nhầm');
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const bulk = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiFetch<{ updated: number; skippedAlreadyChecked: number; skippedResolved: number }>(`/asset-inventories/${id}/items/bulk`, { method: 'POST', body }),
    onSuccess: (r) => {
      setSelected(new Set());
      setAllFiltered(false);
      setBulkOpen(false);
      toast.success(`Đã kiểm kê hàng loạt ${r?.updated ?? 0} dòng${r?.skippedAlreadyChecked ? `, bỏ qua ${r.skippedAlreadyChecked} dòng đã kiểm` : ''}${r?.skippedResolved ? `, bỏ qua ${r.skippedResolved} dòng đã lập chứng từ` : ''}`);
      void qc.invalidateQueries({ queryKey: ['asset-inventory-items', id] });
      void qc.invalidateQueries({ queryKey: ['asset-inventory', id] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const diffOnly = (it: InventoryItemRow) => ['SAI_VI_TRI', 'SAI_TINH_TRANG', 'THUA', 'KHONG_RO', 'KHOP'].includes(it.result);
  const canEditLine = (it: InventoryItemRow) => !f.removed && (
    (d.status === 'DANG_KIEM_KE' && (d.can.scan || d.can.edit)) || (d.status === 'CHO_DUYET' && d.can.resolve));
  const lintCls = 'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-[var(--muted)]';

  const allSelected = items.length > 0 && items.filter((i) => i.expected).every((i) => selected.has(i.id));
  const pendingIds = items.filter((i) => i.expected && i.checkState === 'CHUA_KIEM').map((i) => i.id);
  const canBulk = !f.removed && ((d.status === 'DANG_KIEM_KE' && (d.can.scan || d.can.edit)) || (d.status === 'CHO_DUYET' && d.can.resolve));
  const selectionBody = allFiltered
    ? { selectAllFiltered: true, filter: { q: f.q, result: f.result, checkState: f.checkState, departmentId: f.departmentId, expected: f.expected, ...(colQs ? { colFilters: colQs } : {}) } }
    : { itemIds: [...selected] };
  const onCol = (key: string) => (next: ColumnFilters[string] | undefined) => {
    setColFilters((s) => setColumnFilterState(s, key, next));
    setPage(1);
    setAllFiltered(false);
  };
  const changeTop = (patch: Partial<typeof f>) => { setF((x) => ({ ...x, ...patch })); setPage(1); setAllFiltered(false); };
  const selectCls = 'h-8 rounded-lg border bg-transparent px-2 text-xs focus-visible:outline-none';

  return (
    <div className="space-y-3">
      {/* Bộ lọc */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input
            placeholder="Mã, tên, serial…"
            value={f.q}
            onChange={(e) => changeTop({ q: e.target.value })}
            className="h-8 w-48 rounded-lg border bg-transparent pl-8 pr-7 text-sm focus-visible:border-[var(--primary)] focus-visible:outline-none"
          />
          {f.q && (
            <button className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" onClick={() => changeTop({ q: '' })} aria-label="Xoá">
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <select className={selectCls} value={f.result} onChange={(e) => changeTop({ result: e.target.value })}>
          <option value="">Kết quả: tất cả</option>
          <option value="PENDING">Chưa có kết quả</option>
          {Object.entries(INVENTORY_RESULT).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
        <select className={selectCls} value={f.checkState} onChange={(e) => changeTop({ checkState: e.target.value })}>
          <option value="">Trạng thái kiểm: tất cả</option>
          {Object.entries(stateMap).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
        <SearchableSelect className={selectCls} value={f.departmentId} onChange={(e) => changeTop({ departmentId: e.target.value })}>
          <option value="">Khoa (sổ sách): tất cả</option>
          <option value="-1">Kho / chưa cấp phát</option>
          {(opts.data?.departments ?? []).map((dp) => (
            <option key={dp.id} value={dp.id}>{dp.name}</option>
          ))}
        </SearchableSelect>
        <select className={selectCls} value={f.removed ? 'removed' : f.expected} onChange={(e) => changeTop(e.target.value === 'removed' ? { expected: '', removed: 'true' } : { expected: e.target.value, removed: '' })}>
          <option value="">Sổ + quét thêm</option>
          <option value="true">Chỉ theo sổ sách</option>
          <option value="false">Chỉ quét phát hiện thêm</option>
          <option value="removed">Hồ sơ đã xoá / ra khỏi phạm vi</option>
        </select>
        {(f.q || f.result || f.checkState || f.departmentId || f.expected || f.removed || activeCols > 0) && (
          <Button variant="ghost" size="sm" onClick={() => { setF({ q: '', result: '', checkState: '', departmentId: '', expected: '', removed: '' }); setColFilters({}); setPage(1); setAllFiltered(false); }}>
            <Eraser className="size-3.5" /> Xoá lọc{activeCols ? ` (${activeCols} cột)` : ''}
          </Button>
        )}
        {canBulk && (selected.size > 0 || allFiltered) && (
          <span className="ml-auto flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--primary)]/40 bg-[var(--primary)]/5 px-2 py-1 text-xs">
            <b>{allFiltered ? `${total.toLocaleString('vi-VN')} dòng theo bộ lọc` : `${selected.size} dòng đã chọn`}</b>
            <Button size="sm" onClick={() => setBulkOpen(true)}>Kiểm kê hàng loạt</Button>
            {!allFiltered && total > selected.size && (
              <Button size="sm" variant="outline" onClick={() => setAllFiltered(true)}>Chọn tất cả {total.toLocaleString('vi-VN')} theo lọc</Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(pendingIds))}>Chọn chưa kiểm trang này</Button>
            <Button size="sm" variant="ghost" onClick={() => { setSelected(new Set()); setAllFiltered(false); }}>Bỏ chọn</Button>
          </span>
        )}
        <span className="ml-auto text-xs text-[var(--muted-foreground)]">{total.toLocaleString('vi-VN')} dòng</span>
      </div>

      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <Card className="overflow-hidden">
          <div className="thin-scroll overflow-x-auto">
            <table className="w-full min-w-[1150px] text-sm">
              <thead>
                <tr className="border-b bg-[var(--muted)]/50 text-left text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
                  <th className="w-8 px-2 py-2">
                    <input type="checkbox" className="accent-[var(--primary)]" checked={allSelected} onChange={(e) => { setAllFiltered(false); setSelected(e.target.checked ? new Set(items.filter((i) => i.expected).map((i) => i.id)) : new Set()); }} aria-label="Chọn tất cả" />
                  </th>
                  {([
                    ['asset', 'Tài sản', 'text', 'left'],
                    ['book', 'Theo sổ sách', 'select', 'left'],
                    ['bookValue', 'Giá trị còn lại', 'money', 'right'],
                    ['actual', 'Thực tế', 'select', 'left'],
                    ['result', 'Kết quả', 'select', 'left'],
                    ['checkedBy', 'Người kiểm', 'select', 'left'],
                    ['resolution', 'Xử lý', 'select', 'left'],
                  ] as [string, string, ExcelColumnType, 'left' | 'right'][]).map(([key, label, type, align]) => (
                    <ExcelFilterTh
                      key={key}
                      label={label}
                      type={type}
                      align={align}
                      thClassName="px-3 py-2"
                      value={colFilters[key]}
                      onChange={onCol(key)}
                      loadOptions={filterValuesLoader(`/asset-inventories/${id}/items`, qs, key)}
                    />
                  ))}
                  <th className="w-16 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-sm text-[var(--muted-foreground)]">
                      Không có dòng nào khớp bộ lọc
                    </td>
                  </tr>
                )}
                {items.map((it) => {
                  const isState = stateMap[it.checkState] ?? stateMap.CHUA_KIEM;
                  const res = INVENTORY_RESULT[it.result];
                  const low = it.result === 'THIEU' || it.result === 'KHONG_RO';
                  const edit = canEditLine(it) && !it.resolutionTxId;
                  return (
                    <tr key={it.id} className={cn('border-b last:border-0 align-top', selected.has(it.id) || allFiltered ? 'bg-[var(--primary)]/5' : low ? 'bg-red-50/60 dark:bg-red-950/20' : it.result === 'SAI_VI_TRI' || it.result === 'SAI_TINH_TRANG' ? 'bg-amber-50/50 dark:bg-amber-950/10' : it.result === 'THUA' ? 'bg-purple-50/50 dark:bg-purple-950/10' : 'hover:bg-[var(--muted)]/30')}>
                      <td className="px-2 py-2">
                        {it.expected && (
                          <input
                            type="checkbox"
                            className="accent-[var(--primary)]"
                            checked={selected.has(it.id)}
                            onChange={(e) => { setAllFiltered(false); setSelected((s) => { const t = new Set(s); e.target.checked ? t.add(it.id) : t.delete(it.id); return t; }); }}
                            aria-label="Chọn"
                          />
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-mono text-xs">{it.code}</div>
                        <div className="max-w-[260px] truncate font-medium">{it.name}</div>
                        <div className="text-[11px] text-[var(--muted-foreground)]">{[it.model, it.serialNumber].filter(Boolean).join(' · ') || '—'}</div>
                        {!it.expected && <span className="mt-0.5 inline-block rounded bg-purple-100 px-1 text-[10px] font-bold text-purple-700 dark:bg-purple-950">QUÉT THÊM</span>}
                        {it.syncState === 'BO_SUNG' && <span className="mt-0.5 ml-1 inline-block rounded bg-sky-100 px-1 text-[10px] font-bold text-sky-700 dark:bg-sky-950" title={it.syncNote}>BỔ SUNG TRONG ĐỢT</span>}
                        {it.syncState === 'DA_XOA' && <span className="mt-0.5 ml-1 inline-block rounded bg-red-100 px-1 text-[10px] font-bold text-red-700 dark:bg-red-950" title={it.syncNote}>HỒ SƠ ĐÃ XOÁ TRONG ĐỢT</span>}
                        {it.syncState === 'NGOAI_PHAM_VI' && <span className="mt-0.5 ml-1 inline-block rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800 dark:bg-amber-950" title={it.syncNote}>RA KHỎI PHẠM VI</span>}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {it.expected ? (
                          <>
                            <div className="font-medium">{it.bookDepartmentName ?? 'Kho'}</div>
                            <div className="text-[var(--muted-foreground)]">{it.bookLocationName ?? ''}{it.bookCustodianName ? ` · ${it.bookCustodianName}` : ''}</div>
                            <div>{ASSET_CONDITION[it.bookCondition] ?? ''}</div>
                          </>
                        ) : (
                          <span className="text-[var(--muted-foreground)]">Ngoài sổ đợt này</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {it.expected && (
                          <>
                            <div className="tabular-nums">{money(it.bookValue)}</div>
                            <div className="text-[10px] text-[var(--muted-foreground)]">NG {money(it.bookCost)}</div>
                          </>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {it.checkState === 'CO' ? (
                          <>
                            <div className="font-medium">{it.actualDepartmentName ?? 'Kho'}</div>
                            <div className="text-[var(--muted-foreground)]">{it.actualLocationName ?? ''}</div>
                            {it.actualCondition && <div>{ASSET_CONDITION[it.actualCondition] ?? ''}</div>}
                          </>
                        ) : (
                          <span className="text-[var(--muted-foreground)]">—</span>
                        )}
                        <div className="mt-0.5 text-[10px] text-[var(--muted-foreground)]">{it.checkedAt ? formatDate(it.checkedAt) : ''}{it.scanCount > 1 ? ` · quét ${it.scanCount} lần` : ''}</div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-col gap-0.5">
                          <Pill color={isState.color}>{isState.label}</Pill>
                          {res && <Pill color={res.color}>{res.label}</Pill>}
                          {it.note && <span className="text-[10px] italic text-[var(--muted-foreground)]">{it.note}</span>}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs">{it.checkedByName || '—'}</td>
                      <td className="px-3 py-2 text-xs">
                        {it.resolutionTxId ? (
                          <Link href={`/tai-san/nghiep-vu/${it.resolutionTxId}`} className="font-medium text-[var(--accent-foreground)] hover:underline dark:text-[var(--primary)]">
                            {INVENTORY_RESOLUTION[it.resolution]?.label ?? 'Đã lập chứng từ'} →
                          </Link>
                        ) : it.resolution === 'GHI_NHAN' ? (
                          <span className="text-[var(--muted-foreground)]">Đã ghi nhận</span>
                        ) : (
                          <span className="text-[var(--muted-foreground)]">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex justify-end gap-0.5">
                          {edit && (
                            <button onClick={() => setEditing(it)} className={lintCls} title="Sửa dòng">
                              <Pencil className="size-3.5" />
                            </button>
                          )}
                          {it.assetId && (
                            <Link href={`/tai-san/${it.assetId}`} className={lintCls} title="Hồ sơ tài sản">→
                            </Link>
                          )}
                          {!it.expected && (d.status === 'DANG_KIEM_KE' || d.status === 'CHO_DUYET') && (
                            <button onClick={() => del.mutate(it.id)} className={cn(lintCls, 'text-red-600 hover:bg-red-50')} title="Xoá dòng quét nhầm">
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-2 text-xs">
            <label className="flex items-center gap-1.5 text-[var(--muted-foreground)]">
              Số dòng/trang
              <select
                className="h-7 rounded-lg border bg-transparent px-1.5 text-xs"
                value={pageSize}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPageSize(v);
                  setPage(1);
                  try { localStorage.setItem('qlbs.inventory.items.pageSize', String(v)); } catch { /* bỏ qua */ }
                }}
              >
                {[20, 50, 100, 200, 500].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <span className="text-[var(--muted-foreground)]">
              {total ? `${((Math.min(page, pages) - 1) * pageSize + 1).toLocaleString('vi-VN')}–${Math.min(total, Math.min(page, pages) * pageSize).toLocaleString('vi-VN')} / ${total.toLocaleString('vi-VN')} dòng` : '0 dòng'}
            </span>
            <span className="ml-auto flex items-center gap-1.5">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Trang trước">
                <ChevronLeft className="size-4" />
              </Button>
              <span>Trang {Math.min(page, pages)}/{pages}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))} aria-label="Trang sau">
                <ChevronRight className="size-4" />
              </Button>
            </span>
          </div>
        </Card>
      )}

      {bulkOpen && (
        <BulkCheckDialog
          id={id}
          selection={selectionBody}
          label={allFiltered ? `${total.toLocaleString('vi-VN')} dòng theo bộ lọc hiện tại` : `${selected.size} dòng đã tích chọn`}
          saving={bulk.isPending}
          onClose={() => setBulkOpen(false)}
          onConfirm={(body) => bulk.mutate({ ...selectionBody, ...body })}
        />
      )}
      <ItemEditDialog id={id} item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void qc.invalidateQueries({ queryKey: ['asset-inventory-items', id] }); void qc.invalidateQueries({ queryKey: ['asset-inventory', id] }); }} />
    </div>
  );
}

/** Hộp thoại sửa một dòng kiểm kê (vị trí/tình trạng thực tế, có / không thấy / chưa kiểm) */
function ItemEditDialog({ id, item, onClose, onSaved }: { id: number; item: InventoryItemRow | null; onClose: () => void; onSaved: () => void }) {
  const opts = useAssetOptions();
  const [form, setForm] = useState({ checkState: '', actualDepartmentId: '', actualCondition: '', note: '' });
  const [saving, setSaving] = useState(false);
  useMemo(() => {
    if (item) setForm({ checkState: item.checkState, actualDepartmentId: String(item.actualDepartmentId ?? ''), actualCondition: item.actualCondition ?? '', note: item.note ?? '' });
  }, [item]);

  if (!item) return null;
  const save = async () => {
    setSaving(true);
    try {
      await apiFetch(`/asset-inventories/${id}/items/${item.id}`, {
        method: 'PUT',
        body: {
          checkState: form.checkState,
          ...(form.checkState === 'CO' ? { actualDepartmentId: form.actualDepartmentId ? Number(form.actualDepartmentId) : null, actualCondition: form.actualCondition || undefined } : {}),
          note: form.note,
        },
      });
      toast.success('Đã cập nhật dòng kiểm kê');
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={`${item.code} — ${item.name}`} description={item.expected ? `Sổ sách: ${item.bookDepartmentName ?? 'Kho'}${item.bookLocationName ? ` · ${item.bookLocationName}` : ''} · tình trạng ${ASSET_CONDITION[item.bookCondition] ?? ''}` : 'Tài sản quét phát hiện thêm (ngoài phạm vi đợt)'}>
      <div className="space-y-3 px-4 py-3">
        <Field label="Kết quả kiểm">
          <div className="flex gap-2">
            {(['CO', 'KHONG_THAY', 'CHUA_KIEM'] as const).filter((k) => item.expected || k === 'CO').map((k) => (
              <button
                key={k}
                onClick={() => setForm((f) => ({ ...f, checkState: k }))}
                className={cn(
                  'flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors',
                  form.checkState === k ? 'border-transparent text-white shadow-sm' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                )}
                style={form.checkState === k ? { backgroundColor: CHECK_BUTTON[k].color } : {}}
                type="button"
              >
                {CHECK_BUTTON[k].label}
              </button>
            ))}
          </div>
        </Field>
        {form.checkState === 'CO' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Khoa/phòng thực tế">
              <SearchableSelect className="h-9 w-full rounded-lg border bg-transparent px-2 text-sm" value={form.actualDepartmentId} onChange={(e) => setForm((f) => ({ ...f, actualDepartmentId: e.target.value }))}>
                <option value="">Kho / chưa cấp phát</option>
                {(opts.data?.departments ?? []).map((dp) => (
                  <option key={dp.id} value={dp.id}>{dp.name}</option>
                ))}
              </SearchableSelect>
              {item.actualDepartmentId !== item.bookDepartmentId && form.actualDepartmentId && Number(form.actualDepartmentId) !== item.bookDepartmentId && (
                <p className="mt-1 text-[11px] text-amber-600">Khác sổ sách ({item.bookDepartmentName ?? 'Kho'})</p>
              )}
            </Field>
            <Field label="Tình trạng thực tế">
              <select className="h-9 w-full rounded-lg border bg-transparent px-2 text-sm" value={form.actualCondition} onChange={(e) => setForm((f) => ({ ...f, actualCondition: e.target.value }))}>
                <option value="">Giữ sổ sách ({ASSET_CONDITION[item.bookCondition] ?? '…'})</option>
                {Object.entries(ASSET_CONDITION).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <Field label="Ghi chú">
          <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="VD: Không lên nguồn, thiếu phụ kiện…" />
        </Field>
        <div className="flex justify-end gap-2 border-t pt-3">
          <Button variant="outline" onClick={onClose}>Huỷ</Button>
          <Button disabled={saving} onClick={() => void save()}>Lưu</Button>
        </div>
      </div>
    </Dialog>
  );
}

interface BulkPreview { total: number; eligible: number; alreadyChecked: number; skippedAlreadyChecked: number; skippedResolved: number; departments: number; books: number; conditions: number }

/** Hộp kiểm kê thủ công hàng loạt: một kết quả/tình trạng/vị trí áp cho mọi dòng đã chọn */
function BulkCheckDialog({ id, selection, label, saving, onClose, onConfirm }: {
  id: number;
  selection: Record<string, unknown>;
  label: string;
  saving: boolean;
  onClose: () => void;
  onConfirm: (body: Record<string, unknown>) => void;
}) {
  const opts = useAssetOptions();
  const locations = useAssetCatalog('locations');
  const [form, setForm] = useState({ checkState: 'CO', actualDepartmentId: 'BOOK', actualLocationId: 'BOOK', actualCondition: '', checkedByName: '', note: '', overwriteChecked: false });
  const preview = useQuery({
    queryKey: ['asset-inventory-bulk-preview', id, JSON.stringify(selection), form.overwriteChecked],
    queryFn: () => apiFetch<BulkPreview>(`/asset-inventories/${id}/items/bulk-preview`, { method: 'POST', body: { ...selection, overwriteChecked: form.overwriteChecked } }),
  });
  const p = preview.data;
  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const selCls = 'h-9 w-full rounded-lg border bg-transparent px-2 text-sm';

  return (
    <Dialog open onClose={onClose} title="Kiểm kê thủ công hàng loạt" description={`Áp cho ${label}. Kiểm kê từng dòng và quét mã vẫn giữ nguyên.`}>
      <div className="space-y-3 px-4 py-3">
        <Field label="Kết quả kiểm">
          <div className="flex gap-2">
            {(['CO', 'KHONG_THAY', 'CHUA_KIEM'] as const).map((k) => (
              <button key={k} type="button" onClick={() => set('checkState', k)}
                className={cn('flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors', form.checkState === k ? 'border-transparent text-white shadow-sm' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]')}
                style={form.checkState === k ? { backgroundColor: CHECK_BUTTON[k].color } : {}}>
                {CHECK_BUTTON[k].label}
              </button>
            ))}
          </div>
        </Field>
        {form.checkState === 'CO' && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Khoa/phòng thực tế">
                <SearchableSelect className={selCls} value={form.actualDepartmentId} onChange={(e) => set('actualDepartmentId', e.target.value)}>
                  <option value="BOOK">Giữ khoa sổ sách từng dòng</option>
                  <option value="">Kho / chưa cấp phát</option>
                  {(opts.data?.departments ?? []).map((dp) => <option key={dp.id} value={dp.id}>{dp.name}</option>)}
                </SearchableSelect>
              </Field>
              <Field label="Vị trí thực tế">
                <SearchableSelect className={selCls} value={form.actualLocationId} onChange={(e) => set('actualLocationId', e.target.value)}>
                  <option value="BOOK">Giữ vị trí sổ sách từng dòng</option>
                  <option value="">Không ghi vị trí</option>
                  {(locations.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </SearchableSelect>
              </Field>
            </div>
            <Field label="Tình trạng thực tế">
              <select className={selCls} value={form.actualCondition} onChange={(e) => set('actualCondition', e.target.value)}>
                <option value="">Giữ tình trạng sổ sách từng dòng</option>
                {Object.entries(ASSET_CONDITION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Người kiểm (để trống = tài khoản đang đăng nhập)">
            <Input value={form.checkedByName} onChange={(e) => set('checkedByName', e.target.value)} placeholder="Họ tên người kiểm" />
          </Field>
          <Field label="Ghi chú chung (để trống = giữ ghi chú cũ)">
            <Input value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="VD: Kiểm tại phòng, đủ phụ kiện…" />
          </Field>
        </div>
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs dark:border-amber-800 dark:bg-amber-950/30">
          <input type="checkbox" className="mt-0.5 accent-[var(--primary)]" checked={form.overwriteChecked} onChange={(e) => set('overwriteChecked', e.target.checked)} />
          <span><b>Ghi đè cả dòng đã kiểm trước đó.</b> Không tích thì chỉ ghi dòng chưa kiểm; dòng đã lập chứng từ xử lý luôn được bỏ qua.</span>
        </label>
        <div className="rounded-lg bg-[var(--muted)]/60 px-3 py-2 text-xs leading-relaxed">
          {preview.isLoading ? 'Đang đếm số dòng…' : preview.isError ? <span className="text-red-600">{(preview.error as Error).message}</span> : p && (
            <>
              Sẽ ghi <b>{p.eligible.toLocaleString('vi-VN')}</b> / {p.total.toLocaleString('vi-VN')} dòng
              {p.skippedAlreadyChecked > 0 && <> · bỏ qua <b>{p.skippedAlreadyChecked}</b> dòng đã kiểm</>}
              {p.skippedResolved > 0 && <> · bỏ qua <b>{p.skippedResolved}</b> dòng đã lập chứng từ</>}
              {(p.departments > 1 || p.books > 1) && <div className="mt-1 font-medium text-amber-700 dark:text-amber-400">⚠ Lựa chọn gồm {p.departments} khoa sổ sách{p.books > 1 ? ` và ${p.books} sổ quản lý` : ''} — kiểm tra lại trước khi xác nhận.</div>}
              {form.checkState === 'CO' && form.actualDepartmentId !== 'BOOK' && p.departments > 1 && <div className="mt-1 font-medium text-amber-700 dark:text-amber-400">⚠ Mọi dòng sẽ ghi khoa thực tế chung, các khoa khác sổ sách sẽ thành “Sai vị trí”.</div>}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t pt-3">
          <Button variant="outline" onClick={onClose}>Huỷ</Button>
          <Button disabled={saving || preview.isLoading || !p || p.eligible === 0}
            onClick={() => onConfirm({
              checkState: form.checkState,
              ...(form.checkState === 'CO' ? { actualDepartmentId: form.actualDepartmentId, actualLocationId: form.actualLocationId, actualCondition: form.actualCondition } : {}),
              ...(form.checkedByName.trim() ? { checkedByName: form.checkedByName.trim() } : {}),
              ...(form.note.trim() ? { note: form.note.trim() } : {}),
              overwriteChecked: form.overwriteChecked,
            })}>
            {saving ? 'Đang ghi…' : `Xác nhận kiểm kê ${p ? p.eligible.toLocaleString('vi-VN') : ''} dòng`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
