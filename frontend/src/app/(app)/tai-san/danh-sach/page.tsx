'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronLeft, ChevronRight, Columns3, Download, FileInput, Filter, Plus, Printer, RotateCcw, Search, Send, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import dynamic from 'next/dynamic';
import { AssetStatus, AssetSubnav, BookTabs, DueBadge } from '@/components/assets/asset-ui';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { apiFetch, downloadFile } from '@/lib/api';
import { ASSET_CONDITION, ASSET_STATUS, type AssetRow, bookFieldValue, money, moneyShort, pct, readSavedBook, treeLabel, useAssetBooks, useAssetCatalog, useAssetMeta, useAssetOptions } from '@/lib/assets';
import { useAuth } from '@/lib/auth';
import { cn, formatDate } from '@/lib/utils';
import { SearchableSelect } from '@/components/ui/search-select';
import { TableScrollFrame } from '@/components/ui/table-scroll-frame';

const AssetFormDialog = dynamic(() => import('@/components/assets/asset-form').then(m => m.AssetFormDialog));
const AssetImportDialog = dynamic(() => import('@/components/assets/asset-import').then(m => m.AssetImportDialog));

interface ListRes {
  items: AssetRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages?: number;
  summary: { total: number; cost: number; accumulated: number; bookValue: number };
}

const FILTER_KEYS = ['q', 'bookId', 'status', 'categoryId', 'modelId', 'departmentId', 'locationId', 'fundingSourceId', 'group', 'kind', 'condition', 'due', 'dueDays', 'costMin', 'costMax', 'acquiredFrom', 'acquiredTo', 'custodianId', 'sortBy', 'sortDir', 'colFilters'] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

type ColType = 'text' | 'select' | 'number' | 'date' | 'bool' | 'money';
interface ColDef { key: string; label: string; type: ColType; sortKey?: string; filterKey?: string; align?: 'right'; group: string }
const COLUMNS: ColDef[] = [
  { key: 'specifications', label: 'Thông số kỹ thuật', type: 'text', group: 'Nhận diện' },
  { key: 'bookName', label: 'Sổ quản lý', type: 'select', group: 'Nhận diện' },
  { key: 'hostname', label: 'Tên máy BV (hostname)', type: 'text', group: 'Nhận diện' },
  { key: 'barcode', label: 'Mã vạch / QR', type: 'text', group: 'Nhận diện' },
  { key: 'category', label: 'Loại tài sản', type: 'select', sortKey: 'categoryName', filterKey: 'categoryName', group: 'Phân loại' },
  { key: 'categoryCode', label: 'Mã loại', type: 'text', group: 'Phân loại' },
  { key: 'group', label: 'Nhóm tài sản', type: 'select', group: 'Phân loại' },
  { key: 'kind', label: 'Phân loại TSCĐ/CCDC', type: 'select', group: 'Phân loại' },
  { key: 'modelCode', label: 'Mã mẫu máy', type: 'text', group: 'Nhận diện' },
  { key: 'model', label: 'Model', type: 'text', group: 'Nhận diện' },
  { key: 'serial', label: 'Serial', type: 'text', sortKey: 'serialNumber', filterKey: 'serialNumber', group: 'Nhận diện' },
  { key: 'department', label: 'Khoa/phòng', type: 'select', sortKey: 'departmentName', filterKey: 'departmentName', group: 'Sử dụng' },
  { key: 'location', label: 'Vị trí', type: 'select', sortKey: 'locationName', filterKey: 'locationName', group: 'Sử dụng' },
  { key: 'custodian', label: 'Người giữ', type: 'select', sortKey: 'custodianName', filterKey: 'custodianName', group: 'Sử dụng' },
  { key: 'qualityGrade', label: 'Phân cấp chất lượng', type: 'select', group: 'Sử dụng' },
  { key: 'condition', label: 'Tình trạng', type: 'select', group: 'Sử dụng' },
  { key: 'status', label: 'Trạng thái', type: 'select', group: 'Sử dụng' },
  { key: 'unit', label: 'Đơn vị tính', type: 'select', group: 'Nhận diện' },
  { key: 'quantity', label: 'Số lượng', type: 'number', align: 'right', group: 'Nhận diện' },
  { key: 'supplierName', label: 'Nhà cung cấp', type: 'select', group: 'Nguồn gốc' },
  { key: 'manufacturerName', label: 'Hãng sản xuất', type: 'select', group: 'Nguồn gốc' },
  { key: 'countryOfOrigin', label: 'Nước sản xuất', type: 'text', group: 'Nguồn gốc' },
  { key: 'yearOfManufacture', label: 'Năm sản xuất', type: 'number', align: 'right', group: 'Nguồn gốc' },
  { key: 'acquisitionMethod', label: 'Nguồn cấp', type: 'text', group: 'Nguồn gốc' },
  { key: 'managingAgency', label: 'Cơ quan quản lý', type: 'text', group: 'Nguồn gốc' },
  { key: 'acquisition', label: 'Ngày ghi tăng', type: 'date', sortKey: 'acquisitionDate', filterKey: 'acquisitionDate', group: 'Tài chính' },
  { key: 'inUseDate', label: 'Ngày đưa vào sử dụng', type: 'date', group: 'Tài chính' },
  { key: 'funding', label: 'Nguồn vốn', type: 'select', sortKey: 'fundingSourceName', filterKey: 'fundingSourceName', group: 'Tài chính' },
  { key: 'invoiceNo', label: 'Số hoá đơn', type: 'text', group: 'Tài chính' },
  { key: 'contractNo', label: 'Số hợp đồng', type: 'text', group: 'Tài chính' },
  { key: 'warrantyUntil', label: 'Bảo hành đến', type: 'date', group: 'Tài chính' },
  { key: 'cost', label: 'Nguyên giá', type: 'money', sortKey: 'originalCost', filterKey: 'originalCost', align: 'right', group: 'Tài chính' },
  { key: 'accumulatedDepreciation', label: 'Hao mòn luỹ kế', type: 'money', align: 'right', group: 'Tài chính' },
  { key: 'book', label: 'Giá trị còn lại', type: 'money', sortKey: 'bookValue', filterKey: 'bookValue', align: 'right', group: 'Tài chính' },
  { key: 'wear', label: '% hao mòn', type: 'number', align: 'right', group: 'Tài chính' },
  { key: 'depreciationMethod', label: 'Phương pháp hao mòn', type: 'select', group: 'Tài chính' },
  { key: 'usefulLifeMonths', label: 'Thời gian sử dụng (tháng)', type: 'number', align: 'right', group: 'Tài chính' },
  { key: 'annualRate', label: 'Tỷ lệ hao mòn (%/năm)', type: 'number', align: 'right', group: 'Tài chính' },
  { key: 'depreciationStartDate', label: 'Ngày bắt đầu tính hao mòn', type: 'date', group: 'Tài chính' },
  { key: 'residualValue', label: 'Giá trị thu hồi', type: 'money', align: 'right', group: 'Tài chính' },
  { key: 'openingAccumulated', label: 'Hao mòn luỹ kế đầu kỳ', type: 'money', align: 'right', group: 'Tài chính' },
  { key: 'openingDate', label: 'Ngày số dư đầu kỳ', type: 'date', group: 'Tài chính' },
  { key: 'lastDepreciationPeriod', label: 'Kỳ hao mòn gần nhất', type: 'text', group: 'Tài chính' },
  { key: 'riskClass', label: 'Phân loại rủi ro', type: 'select', group: 'Y tế / kiểm định' },
  { key: 'registrationNo', label: 'Số lưu hành / đăng ký', type: 'text', group: 'Y tế / kiểm định' },
  { key: 'requiresCalibration', label: 'Yêu cầu kiểm định', type: 'bool', group: 'Y tế / kiểm định' },
  { key: 'calibrationIntervalMonths', label: 'Chu kỳ kiểm định (tháng)', type: 'number', align: 'right', group: 'Y tế / kiểm định' },
  { key: 'lastCalibrationDate', label: 'Kiểm định gần nhất', type: 'date', group: 'Y tế / kiểm định' },
  { key: 'calibration', label: 'Hạn kiểm định', type: 'date', sortKey: 'nextCalibrationDate', filterKey: 'nextCalibrationDate', group: 'Y tế / kiểm định' },
  { key: 'maintenanceIntervalMonths', label: 'Chu kỳ bảo dưỡng (tháng)', type: 'number', align: 'right', group: 'Y tế / kiểm định' },
  { key: 'lastMaintenanceDate', label: 'Bảo dưỡng gần nhất', type: 'date', group: 'Y tế / kiểm định' },
  { key: 'maintenance', label: 'Hạn bảo dưỡng', type: 'date', sortKey: 'nextMaintenanceDate', filterKey: 'nextMaintenanceDate', group: 'Y tế / kiểm định' },
  { key: 'tags', label: 'Nhãn', type: 'text', group: 'Khác' },
  { key: 'note', label: 'Ghi chú', type: 'text', group: 'Khác' },
  { key: 'imageUrl', label: 'Ảnh tài sản', type: 'text', group: 'Khác' },
  { key: 'parentId', label: 'Mã tài sản cha', type: 'number', align: 'right', group: 'Khác' },
  { key: 'legalEntityId', label: 'Pháp nhân (mã)', type: 'number', align: 'right', group: 'Doanh nghiệp' },
  { key: 'siteId', label: 'Cơ sở (mã)', type: 'number', align: 'right', group: 'Doanh nghiệp' },
  { key: 'costCenterId', label: 'Trung tâm chi phí (mã)', type: 'number', align: 'right', group: 'Doanh nghiệp' },
  { key: 'currency', label: 'Tiền tệ', type: 'select', group: 'Doanh nghiệp' },
  { key: 'warehouseId', label: 'Kho (mã)', type: 'number', align: 'right', group: 'Doanh nghiệp' },
  { key: 'warehouseBinId', label: 'Ô kho (mã)', type: 'number', align: 'right', group: 'Doanh nghiệp' },
  { key: 'lastInventoryAt', label: 'Kiểm kê gần nhất', type: 'date', group: 'Khác' },
  { key: 'createdAt', label: 'Ngày tạo hồ sơ', type: 'date', group: 'Khác' },
  { key: 'updatedAt', label: 'Cập nhật gần nhất', type: 'date', group: 'Khác' },
];
const DEFAULT_COLS = ['specifications', 'hostname', 'category', 'department', 'custodian', 'qualityGrade', 'cost', 'book', 'wear', 'calibration', 'status'];
const COL_STORE = 'qlbs.asset.cols';
const COL_SPEC_MARK = 'qlbs.asset.cols.spec-default-v1';
type ColFilter = { op: 'contains' | 'in' | 'range' | 'empty' | 'notEmpty'; value?: string; values?: string[]; min?: string; max?: string };
const METHOD_LABELS: Record<string, string> = { NONE: 'Không tính', STRAIGHT_LINE_MONTHLY: 'Đường thẳng theo tháng', STRAIGHT_LINE_YEARLY: 'Hao mòn theo năm', DECLINING_BALANCE: 'Số dư giảm dần' };

const STATUS_CHIPS = [
  { key: 'ACTIVE', label: 'Đang theo dõi' },
  { key: '', label: 'Tất cả' },
  ...Object.entries(ASSET_STATUS).map(([key, s]) => ({ key, label: s.label })),
];

function ExcelTh({ def, f, colFilters, options, onSort, onFilter }: {
  def: ColDef; f: Filters; colFilters: Record<string, ColFilter>; options?: string[];
  onSort: (c: string, dir?: 'asc' | 'desc' | '') => void;
  onFilter: (key: string, v: ColFilter | null) => void;
}) {
  const sortKey = def.sortKey ?? def.key;
  const filterKey = def.filterKey ?? def.key;
  const active = f.sortBy === sortKey;
  const cur = colFilters[filterKey];
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [draft, setDraft] = useState<ColFilter>({ op: 'contains', value: '' });
  const [optQ, setOptQ] = useState('');
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) setDraft(cur ?? (def.type === 'select' || def.type === 'bool' ? { op: 'in', values: [] } : def.type === 'number' || def.type === 'money' || def.type === 'date' ? { op: 'range', min: '', max: '' } : { op: 'contains', value: '' })); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!panelRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const toggle = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: Math.min(window.innerHeight - 430, r.bottom + 4), left: Math.max(8, Math.min(window.innerWidth - 296, r.left)) });
    setOpen((v) => !v);
  };
  const shownOptions = (options ?? []).filter((o) => o.toLowerCase().includes(optQ.toLowerCase()));
  return (
    <th aria-sort={active ? (f.sortDir === 'asc' ? 'ascending' : 'descending') : undefined} className={cn('whitespace-nowrap p-2 font-medium', def.align === 'right' && 'text-right')}>
      <span className={cn('inline-flex items-center gap-0.5', def.align === 'right' && 'flex-row-reverse')}>
        <button type="button" onClick={() => onSort(sortKey)} title={`Sắp xếp theo ${def.label}`}
          className={cn('inline-flex items-center gap-0.5 hover:text-[var(--accent-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]', active && 'font-bold text-[var(--accent-foreground)]')}>
          {def.label}
          {active ? (f.sortDir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : <ArrowUpDown className="size-3 opacity-35" />}
        </button>
        <button ref={btnRef} type="button" onClick={toggle} aria-label={`Lọc cột ${def.label}${cur ? ' (đang lọc)' : ''}`} title={`Lọc ${def.label}`}
          className={cn('relative rounded p-0.5 hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]', cur && 'bg-[var(--primary)] text-[var(--primary-foreground)]')}>
          <Filter className="size-3" />
        </button>
      </span>
      {open ? (
        <div ref={panelRef} role="dialog" aria-label={`Sắp xếp và lọc ${def.label}`}
          className="fixed z-50 w-[min(288px,calc(100vw-16px))] whitespace-normal rounded-xl border bg-[var(--card)] p-3 text-left shadow-2xl"
          style={{ top: Math.max(8, pos.top), left: pos.left }}>
          <div className="mb-2 text-sm font-semibold text-[var(--foreground)]">{def.label}</div>
          <div className="mb-3 grid grid-cols-2 gap-1">
            <Button size="sm" variant={active && f.sortDir === 'asc' ? 'default' : 'outline'} onClick={() => onSort(sortKey, 'asc')}><ArrowUp className="size-3.5" /> Tăng dần</Button>
            <Button size="sm" variant={active && f.sortDir === 'desc' ? 'default' : 'outline'} onClick={() => onSort(sortKey, 'desc')}><ArrowDown className="size-3.5" /> Giảm dần</Button>
          </div>
          {def.type === 'select' || def.type === 'bool' ? (
            <div className="space-y-2">
              <Input placeholder="Tìm giá trị…" value={optQ} onChange={(e) => setOptQ(e.target.value)} />
              <div className="thin-scroll max-h-44 space-y-0.5 overflow-y-auto">
                {shownOptions.length ? shownOptions.map((o) => (
                  <label key={o} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm font-normal text-[var(--foreground)] hover:bg-[var(--muted)]">
                    <input type="checkbox" className="accent-[var(--primary)]" checked={(draft.values ?? []).includes(o)}
                      onChange={() => setDraft((d) => ({ op: 'in', values: (d.values ?? []).includes(o) ? (d.values ?? []).filter((x) => x !== o) : [...(d.values ?? []), o] }))} />
                    <span className="truncate">{o || '(Trống)'}</span>
                  </label>
                )) : <p className="px-2 py-1 text-xs text-[var(--muted-foreground)]">Chưa có danh sách giá trị — dùng ô tìm bên dưới.</p>}
              </div>
              <Input placeholder="Hoặc chứa chữ…" value={draft.op === 'contains' ? draft.value ?? '' : ''} onChange={(e) => setDraft({ op: 'contains', value: e.target.value })} />
            </div>
          ) : def.type === 'number' || def.type === 'money' || def.type === 'date' ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-normal text-[var(--muted-foreground)]">Từ<Input type={def.type === 'date' ? 'date' : 'number'} value={draft.min ?? ''} onChange={(e) => setDraft((d) => ({ ...d, op: 'range', min: e.target.value }))} /></label>
              <label className="text-xs font-normal text-[var(--muted-foreground)]">Đến<Input type={def.type === 'date' ? 'date' : 'number'} value={draft.max ?? ''} onChange={(e) => setDraft((d) => ({ ...d, op: 'range', max: e.target.value }))} /></label>
            </div>
          ) : (
            <Input placeholder={`Chứa chữ trong ${def.label}…`} value={draft.value ?? ''} onChange={(e) => setDraft({ op: 'contains', value: e.target.value })} autoFocus />
          )}
          <div className="mt-2 flex gap-1 text-xs">
            <button type="button" className={cn('rounded border px-2 py-1', draft.op === 'empty' && 'border-[var(--primary)] bg-[var(--accent)]')} onClick={() => setDraft({ op: 'empty' })}>Chỉ ô trống</button>
            <button type="button" className={cn('rounded border px-2 py-1', draft.op === 'notEmpty' && 'border-[var(--primary)] bg-[var(--accent)]')} onClick={() => setDraft({ op: 'notEmpty' })}>Chỉ ô có dữ liệu</button>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Button size="sm" onClick={() => { onFilter(filterKey, draft); setOpen(false); }}><Check className="size-3.5" /> Áp dụng lọc</Button>
            <Button size="sm" variant="outline" onClick={() => { onFilter(filterKey, null); setOpen(false); }}>Xoá lọc cột</Button>
            {active ? <Button size="sm" variant="ghost" onClick={() => onSort(sortKey, '')}>Bỏ sắp xếp</Button> : null}
          </div>
        </div>
      ) : null}
    </th>
  );
}

function ListContent() {
  const params = useSearchParams();
  const router = useRouter();
  const can = useAuth((s) => s.can);
  const meta = useAssetMeta();
  const books = useAssetBooks(true).data ?? [];
  const locs = useAssetCatalog('locations');
  const funds = useAssetCatalog('funding');
  const opts = useAssetOptions();

  const initial = useMemo(() => {
    const f: Filters = {};
    for (const k of FILTER_KEYS) {
      const v = params.get(k);
      if (v !== null) f[k] = v;
    }
    if (!('status' in f) && !f.due) f.status = 'ACTIVE';
    if (!('bookId' in f) && readSavedBook()) f.bookId = String(readSavedBook());
    return f;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [f, setF] = useState<Filters>(initial);
  const bookId = Number(f.bookId) || 0;
  const book = books.find((b) => b.id === bookId);
  const cats = useAssetCatalog('categories', false, bookId || null);
  const dynamicFields = useMemo(() => {
    const src = book ? [book] : books;
    const map = new Map<string, { key: string; label: string; type: string; options?: string[] }>();
    for (const b of src) for (const x of b.fields ?? []) if (!['hostname', 'acquisitionMethod', 'managingAgency', 'qualityGrade'].includes(x.key) && !map.has(x.key)) map.set(x.key, x);
    return [...map.values()];
  }, [book, books]);
  const allColumns: ColDef[] = useMemo(() => [
    ...COLUMNS,
    ...dynamicFields.map((x): ColDef => ({ key: `attr:${x.key}`, label: x.label, type: x.type === 'number' ? 'number' : x.type === 'date' ? 'date' : x.type === 'bool' ? 'bool' : x.type === 'select' ? 'select' : 'text', group: 'Thuộc tính riêng của sổ' })),
  ], [dynamicFields]);
  const [q, setQ] = useState(initial.q ?? '');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [advanced, setAdvanced] = useState(Boolean(initial.costMin || initial.costMax || initial.acquiredFrom || initial.acquiredTo || initial.kind || initial.condition || initial.fundingSourceId || initial.locationId));
  const [selected, setSelected] = useState<Map<number, AssetRow>>(new Map());
  const [cols, setCols] = useState<string[]>(DEFAULT_COLS);
  const [colMenu, setColMenu] = useState(false);
  const [colQ, setColQ] = useState('');
  const [formOpen, setFormOpen] = useState(params.get('new') === '1');
  const [importOpen, setImportOpen] = useState(false);
  const [txMenu, setTxMenu] = useState(false);
  const colRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COL_STORE) ?? 'null');
      if (Array.isArray(saved)) {
        let next = saved.filter((x) => x !== 'bookFields' && x !== 'serial');
        if (!localStorage.getItem(COL_SPEC_MARK)) {
          if (!next.includes('specifications')) next = ['specifications', ...next];
          if (!next.includes('status')) next = [...next, 'status'];
          localStorage.setItem(COL_SPEC_MARK, '1');
          localStorage.setItem(COL_STORE, JSON.stringify(next));
        }
        setCols(next);
      }
    } catch {
      /* bỏ qua */
    }
  }, []);
  // Ô tìm kiếm chung ở thanh trên gửi từ khoá sang khi đang đứng ở trang này
  useEffect(() => {
    const onSearch = (e: Event) => setQ(String((e as CustomEvent<string>).detail ?? ''));
    window.addEventListener('qlbs:asset-search', onSearch);
    return () => window.removeEventListener('qlbs:asset-search', onSearch);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setF((s) => (s.q === q ? s : { ...s, q })), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [f]);
  // Đồng bộ bộ lọc lên URL (chia sẻ link, quay lại giữ trạng thái)
  useEffect(() => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) sp.set(k, v);
    if (!f.status) sp.set('status', '');
    router.replace(`/tai-san/danh-sach?${sp.toString()}`, { scroll: false });
  }, [f, router]);

  const qs = useMemo(() => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) sp.set(k, v);
    return sp.toString();
  }, [f]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['assets', qs, page, pageSize],
    queryFn: () => apiFetch<ListRes>(`/assets?${qs}&page=${page}&pageSize=${pageSize}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

  const set = (k: keyof Filters, v: string) => setF((s) => ({ ...s, [k]: v }));
  const onSort = (c: string, dir?: 'asc' | 'desc' | '') => setF((s) => dir === '' ? { ...s, sortBy: '', sortDir: '' } : dir ? { ...s, sortBy: c, sortDir: dir } : { ...s, sortBy: c, sortDir: s.sortBy === c && s.sortDir === 'asc' ? 'desc' : 'asc' });
  const colFilters: Record<string, ColFilter> = useMemo(() => { try { return JSON.parse(f.colFilters ?? '{}'); } catch { return {}; } }, [f.colFilters]);
  const onColFilter = (key: string, v: ColFilter | null) => setF((s) => {
    let cur: Record<string, ColFilter> = {}; try { cur = JSON.parse(s.colFilters ?? '{}'); } catch { cur = {}; }
    if (v && (v.op === 'empty' || v.op === 'notEmpty' || (v.values?.length) || v.value || v.min || v.max)) cur[key] = v; else delete cur[key];
    return { ...s, colFilters: Object.keys(cur).length ? JSON.stringify(cur) : '' };
  });
  const reset = () => {
    setQ('');
    setF((s) => ({ status: 'ACTIVE', ...(s.bookId ? { bookId: s.bookId } : {}) }));
  };
  const show = (c: string) => cols.includes(c);
  const toggleCol = (c: string) => {
    const next = cols.includes(c) ? cols.filter((x) => x !== c) : [...cols, c];
    setCols(next);
    localStorage.setItem(COL_STORE, JSON.stringify(next));
  };

  const items = data?.items ?? [];
  const allOnPage = items.length > 0 && items.every((r) => selected.has(r.id));
  const togglePage = () =>
    setSelected((m) => {
      const n = new Map(m);
      if (allOnPage) items.forEach((r) => n.delete(r.id));
      else items.forEach((r) => n.set(r.id, r));
      return n;
    });
  const toggle = (r: AssetRow) =>
    setSelected((m) => {
      const n = new Map(m);
      if (n.has(r.id)) n.delete(r.id);
      else n.set(r.id, r);
      return n;
    });

  const selIds = [...selected.keys()].join(',');
  const selRows = [...selected.values()];
  const txTypes = Object.entries(meta.data?.txTypes ?? {}).filter(([k]) => k !== 'GHI_TANG');
  const activeFilterCount = FILTER_KEYS.filter((k) => !['q', 'sortBy', 'sortDir', 'status', 'bookId', 'colFilters'].includes(k) && f[k]).length + Object.keys(colFilters).length;

  const exportExcel = async () => {
    try {
      await downloadFile(`/assets/export?${selected.size ? `ids=${selIds}` : qs}`, `danh-sach-tai-san-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const colOptions = (def: ColDef): string[] | undefined => {
    const uniq = (arr: (string | null | undefined)[]) => [...new Set(arr.filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'vi'));
    switch (def.key) {
      case 'bookName': return uniq(books.map((b) => b.shortName || b.name));
      case 'category': return uniq((cats.data ?? []).map((c) => c.name));
      case 'department': return uniq((opts.data?.departments ?? []).map((d) => d.name));
      case 'location': return uniq((locs.data ?? []).map((c) => c.name));
      case 'custodian': return uniq((opts.data?.users ?? []).map((u) => u.fullName));
      case 'funding': return uniq((funds.data ?? []).map((c) => c.name));
      case 'qualityGrade': return ['1', '2', '3', '4', '5'];
      case 'condition': return Object.keys(ASSET_CONDITION);
      case 'status': return Object.keys(ASSET_STATUS);
      case 'kind': return Object.keys(meta.data?.kinds ?? {});
      case 'group': return Object.keys(meta.data?.groups ?? {});
      case 'depreciationMethod': return Object.keys(METHOD_LABELS);
      case 'riskClass': return ['A', 'B', 'C', 'D'];
      case 'requiresCalibration': return ['true', 'false'];
      case 'currency': return ['VND', 'USD', 'EUR'];
      case 'unit': return uniq(items.map((r) => r.unit));
      case 'supplierName': return uniq(items.map((r) => r.supplierName));
      case 'manufacturerName': return uniq(items.map((r) => r.manufacturerName));
      default: return def.key.startsWith('attr:') ? dynamicFields.find((x) => `attr:${x.key}` === def.key)?.options : undefined;
    }
  };
  const cellValue = (r: AssetRow, def: ColDef) => {
    const wear = pct(Number(r.accumulatedDepreciation), Number(r.originalCost));
    if (def.key.startsWith('attr:')) { const v = bookFieldValue(r as unknown as Record<string, unknown>, def.key.slice(5)); return v === true ? 'Có' : v === false ? 'Không' : String(v ?? '') || '—'; }
    switch (def.key) {
      case 'category': return r.categoryName ?? '—';
      case 'department': return r.departmentName ?? 'Kho';
      case 'location': return r.locationName ?? '—';
      case 'custodian': return r.custodianName || '—';
      case 'serial': return r.serialNumber || '—';
      case 'acquisition': return r.acquisitionDate ? formatDate(r.acquisitionDate) : '—';
      case 'funding': return r.fundingSourceName ?? '—';
      case 'cost': return money(r.originalCost);
      case 'book': return money(r.bookValue);
      case 'accumulatedDepreciation': case 'residualValue': case 'openingAccumulated': return money((r as unknown as Record<string, unknown>)[def.key]);
      case 'wear': return (
        <span className="flex items-center justify-end gap-1.5">
          <span className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--border)]"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, wear)}%`, background: wear >= 100 ? '#626d7d' : wear > 75 ? '#f59f00' : '#1abb9c' }} /></span>
          <span className="text-[11px] tabular-nums">{wear}%</span>
        </span>);
      case 'calibration': return <DueBadge date={r.nextCalibrationDate} />;
      case 'maintenance': return <DueBadge date={r.nextMaintenanceDate} />;
      case 'condition': return ASSET_CONDITION[r.condition] ?? r.condition;
      case 'status': return <AssetStatus status={r.status} />;
      case 'qualityGrade': return r.qualityGrade ? `Cấp ${r.qualityGrade}` : '—';
      case 'kind': return meta.data?.kinds?.[r.kind] ?? r.kind;
      case 'group': return meta.data?.groups?.[r.group ?? ''] ?? r.group ?? '—';
      case 'depreciationMethod': return METHOD_LABELS[r.depreciationMethod] ?? r.depreciationMethod;
      case 'requiresCalibration': return r.requiresCalibration ? 'Có' : 'Không';
      case 'tags': return r.tags?.join(', ') || '—';
      case 'imageUrl': return r.imageUrl ? <a className="text-[var(--accent-foreground)] underline" href={r.imageUrl} target="_blank" rel="noreferrer">Xem ảnh</a> : '—';
      default: {
        const v = (r as unknown as Record<string, unknown>)[def.key];
        if (v === null || v === undefined || v === '') return '—';
        if (def.type === 'date') return formatDate(String(v));
        if (def.type === 'money' || def.type === 'number') return Number(v).toLocaleString('vi-VN');
        return String(v);
      }
    }
  };
  const visibleCols = allColumns.filter((c) => show(c.key));
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  const s = data?.summary;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Danh sách tài sản"
        description="Hồ sơ toàn bộ tài sản, thiết bị: lọc sâu theo cây loại, vị trí, khoa, nguồn vốn, hạn kiểm định — chọn nhiều để lập chứng từ hoặc in tem."
        breadcrumb={<Link href="/tai-san">Quản lý tài sản</Link>}
        actions={
          <div className="flex flex-wrap gap-2">
            {can('asset.import') ? (
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <FileInput className="size-4" /> Nhập Excel
              </Button>
            ) : null}
            {can('asset.export') ? (
              <Button variant="outline" onClick={exportExcel}>
                <Download className="size-4" /> Xuất Excel{selected.size ? ` (${selected.size})` : ''}
              </Button>
            ) : null}
            {can('asset.create') ? (
              <Button className="bg-[var(--primary)] hover:bg-[var(--primary-hover)]" onClick={() => setFormOpen(true)}>
                <Plus className="size-4" /> Thêm tài sản
              </Button>
            ) : null}
          </div>
        }
      />
      <AssetSubnav />

      {/* ---------------------------------------------------------- Bộ lọc */}
      <Card className="space-y-3 p-3">
        <BookTabs value={bookId} onChange={(id) => setF((s) => ({ ...s, bookId: id ? String(id) : '', categoryId: '' }))} />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] flex-1">
            <Search className="absolute left-2.5 top-2.5 size-4 text-[var(--muted-foreground)]" />
            <Input className="pl-8" placeholder="Tìm mã, tên máy BV, tên, serial, model, người giữ, số lưu hành…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <SearchableSelect className="w-52" value={f.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value)}>
            <option value="">Tất cả loại tài sản</option>
            {(cats.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {treeLabel(c)}
              </option>
            ))}
          </SearchableSelect>
          <SearchableSelect className="w-48" value={f.departmentId ?? ''} onChange={(e) => set('departmentId', e.target.value)}>
            <option value="">Tất cả khoa/phòng</option>
            <option value="-1">— Trong kho (chưa giao) —</option>
            {(opts.data?.departments ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SearchableSelect>
          <Select className="w-44" value={f.due ?? ''} onChange={(e) => set('due', e.target.value)}>
            <option value="">Mọi thời hạn</option>
            <option value="calibration">Sắp/đã đến hạn kiểm định</option>
            <option value="maintenance">Sắp/đã đến hạn bảo dưỡng</option>
            <option value="warranty">Sắp hết bảo hành</option>
            <option value="overdue">Đã quá hạn</option>
          </Select>
          <Button variant={advanced || activeFilterCount ? 'subtle' : 'outline'} onClick={() => setAdvanced((v) => !v)}>
            <Filter className="size-4" /> Lọc nâng cao{activeFilterCount ? ` (${activeFilterCount})` : ''}
          </Button>
          <Button variant="ghost" onClick={reset} title="Xoá bộ lọc">
            <RotateCcw className="size-4" />
          </Button>
        </div>
        {advanced ? (
          <div className="grid gap-2 rounded-lg bg-[var(--muted)]/50 p-2 sm:grid-cols-2 lg:grid-cols-4">
            <SearchableSelect value={f.locationId ?? ''} onChange={(e) => set('locationId', e.target.value)}>
              <option value="">Mọi vị trí</option>
              {(locs.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {treeLabel(c)}
                </option>
              ))}
            </SearchableSelect>
            <Select value={f.fundingSourceId ?? ''} onChange={(e) => set('fundingSourceId', e.target.value)}>
              <option value="">Mọi nguồn vốn</option>
              {(funds.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select value={f.group ?? ''} onChange={(e) => set('group', e.target.value)}>
              <option value="">Mọi nhóm</option>
              {Object.entries(meta.data?.groups ?? {}).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
            <Select value={f.kind ?? ''} onChange={(e) => set('kind', e.target.value)}>
              <option value="">Mọi phân loại</option>
              {Object.entries(meta.data?.kinds ?? {}).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
            <Select value={f.condition ?? ''} onChange={(e) => set('condition', e.target.value)}>
              <option value="">Mọi tình trạng</option>
              {Object.entries(ASSET_CONDITION).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
            <SearchableSelect value={f.custodianId ?? ''} onChange={(e) => set('custodianId', e.target.value)}>
              <option value="">Mọi người giữ</option>
              {(opts.data?.users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </SearchableSelect>
            <div className="flex items-center gap-1">
              <Input type="number" placeholder="Nguyên giá từ" value={f.costMin ?? ''} onChange={(e) => set('costMin', e.target.value)} />
              <span className="text-xs">–</span>
              <Input type="number" placeholder="đến" value={f.costMax ?? ''} onChange={(e) => set('costMax', e.target.value)} />
            </div>
            <div className="flex items-center gap-1">
              <Input type="date" title="Ghi tăng từ ngày" value={f.acquiredFrom ?? ''} onChange={(e) => set('acquiredFrom', e.target.value)} />
              <span className="text-xs">–</span>
              <Input type="date" title="đến ngày" value={f.acquiredTo ?? ''} onChange={(e) => set('acquiredTo', e.target.value)} />
            </div>
            {f.due ? (
              <Select value={f.dueDays ?? '30'} onChange={(e) => set('dueDays', e.target.value)}>
                {[7, 15, 30, 60, 90, 180].map((d) => (
                  <option key={d} value={d}>
                    Trong {d} ngày tới
                  </option>
                ))}
              </Select>
            ) : null}
          </div>
        ) : null}
        <div className="thin-scroll flex gap-1 overflow-x-auto">
          {STATUS_CHIPS.map((c) => (
            <button
              key={c.key || 'all'}
              type="button"
              onClick={() => set('status', c.key)}
              className={cn(
                'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs transition-colors',
                (f.status ?? '') === c.key ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]' : 'bg-[var(--card)] hover:border-[var(--border)]',
              )}
            >
              {ASSET_STATUS[c.key] ? <span className="size-2 rounded-full" style={{ background: ASSET_STATUS[c.key].color }} /> : null}
              {c.label}
            </button>
          ))}
        </div>
      </Card>

      {/* ---------------------------------------------------------- Tổng hợp */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[
          { l: 'Số tài sản', v: (s?.total ?? 0).toLocaleString('vi-VN'), sub: 'theo bộ lọc hiện tại', c: 'text-[var(--accent-foreground)]' },
          { l: 'Tổng nguyên giá', v: moneyShort(s?.cost), sub: `${money(s?.cost)} đ`, c: 'text-[var(--foreground)]' },
          { l: 'Hao mòn luỹ kế', v: moneyShort(s?.accumulated), sub: `${pct(s?.accumulated ?? 0, s?.cost ?? 0)}% nguyên giá`, c: 'text-amber-700' },
          { l: 'Giá trị còn lại', v: moneyShort(s?.bookValue), sub: `${money(s?.bookValue)} đ`, c: 'text-emerald-700' },
        ].map((k) => (
          <Card key={k.l} className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted-foreground)]">{k.l}</div>
            <div className={cn('text-xl font-bold tabular-nums', k.c)}>{k.v}</div>
            <div className="truncate text-[11px] text-[var(--muted-foreground)]">{k.sub}</div>
          </Card>
        ))}
      </div>

      {/* ---------------------------------------------------------- Thanh thao tác hàng loạt */}
      {selected.size ? (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--accent)] px-3 py-2 shadow-sm">
          <span className="text-sm font-semibold text-[var(--accent-foreground)]">Đã chọn {selected.size} tài sản</span>
          <span className="text-xs text-[var(--accent-foreground)]">· nguyên giá {moneyShort(selRows.reduce((a, r) => a + Number(r.originalCost), 0))}</span>
          <div className="ml-auto flex flex-wrap gap-2">
            {can('asset.transaction.create') ? (
              <div className="relative">
                <Button size="sm" className="bg-[var(--primary)] hover:bg-[var(--primary-hover)]" onClick={() => setTxMenu((v) => !v)}>
                  <Send className="size-4" /> Lập chứng từ
                </Button>
                {txMenu ? (
                  <div className="absolute right-0 top-full z-30 mt-1 w-64 rounded-xl border bg-[var(--card)] p-1 shadow-xl" onMouseLeave={() => setTxMenu(false)}>
                    {txTypes.map(([k, t]) => {
                      const ok = selRows.filter((r) => t.allowed.includes(r.status)).length;
                      return (
                        <button
                          key={k}
                          type="button"
                          disabled={!ok}
                          onClick={() => router.push(`/tai-san/nghiep-vu/tao-moi?type=${k}&ids=${selRows.filter((r) => t.allowed.includes(r.status)).map((r) => r.id).join(',')}`)}
                          className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-sm hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <span>{t.label}</span>
                          <span className="text-[10px] text-[var(--muted-foreground)]">
                            {ok}/{selected.size} hợp lệ
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
            {can('asset.label.print') ? (
              <Button size="sm" variant="outline" onClick={() => router.push(`/tai-san/in-tem?ids=${selIds}`)}>
                <Printer className="size-4" /> In tem
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Map())}>
              <X className="size-4" /> Bỏ chọn
            </Button>
          </div>
        </div>
      ) : null}

      {/* ---------------------------------------------------------- Bảng */}
      <Card className="overflow-clip">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <div className="text-xs text-[var(--muted-foreground)]">
            {isFetching ? 'Đang tải…' : `${data?.total ?? 0} tài sản`} · trang {page}/{totalPages}
          </div>
          <div className="relative" ref={colRef}>
            <Button size="sm" variant="ghost" onClick={() => setColMenu((v) => !v)}>
              <Columns3 className="size-4" /> Cột hiển thị
            </Button>
            {colMenu ? (
              <div className="absolute right-0 top-full z-30 mt-1 w-[min(320px,calc(100vw-24px))] rounded-xl border bg-[var(--card)] p-2 shadow-xl" onMouseLeave={() => setColMenu(false)}>
                <Input placeholder="Tìm cột / thuộc tính…" value={colQ} onChange={(e) => setColQ(e.target.value)} className="mb-2" />
                <div className="thin-scroll max-h-[55dvh] overflow-y-auto">
                  {[...new Set(allColumns.map((c) => c.group))].map((g) => {
                    const list = allColumns.filter((c) => c.group === g && c.label.toLowerCase().includes(colQ.toLowerCase()));
                    if (!list.length) return null;
                    return (
                      <div key={g} className="mb-1">
                        <div className="px-2 pb-0.5 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-[var(--muted-foreground)]">{g}</div>
                        {list.map((c) => (
                          <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-[var(--muted)]">
                            <input type="checkbox" className="accent-[var(--primary)]" checked={show(c.key)} onChange={() => toggleCol(c.key)} />
                            {c.label}
                          </label>
                        ))}
                      </div>
                    );
                  })}
                </div>
                <div className="mt-1 flex gap-1 border-t pt-1">
                  <button type="button" className="flex-1 rounded px-2 py-1 text-xs text-[var(--accent-foreground)] hover:bg-[var(--accent)]" onClick={() => { const next = allColumns.map((c) => c.key); setCols(next); localStorage.setItem(COL_STORE, JSON.stringify(next)); }}>Hiện tất cả</button>
                  <button type="button" className="flex-1 rounded px-2 py-1 text-xs text-[var(--accent-foreground)] hover:bg-[var(--accent)]" onClick={() => { setCols(DEFAULT_COLS); localStorage.setItem(COL_STORE, JSON.stringify(DEFAULT_COLS)); }}>Khôi phục mặc định</button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
        <TableScrollFrame viewportClassName="max-h-[calc(100dvh-15rem)]">
          <table className="w-full text-sm">
            <thead className="bg-[var(--muted)] text-left text-xs text-[var(--muted-foreground)]">
              <tr>
                <th className="w-8 p-2"><input type="checkbox" className="accent-[var(--primary)]" checked={allOnPage} onChange={togglePage} aria-label="Chọn cả trang" /></th>
                <ExcelTh def={{ key: 'code', label: 'Mã', type: 'text', group: '' }} f={f} colFilters={colFilters} onSort={onSort} onFilter={onColFilter} />
                <ExcelTh def={{ key: 'name', label: 'Tên tài sản', type: 'text', group: '' }} f={f} colFilters={colFilters} onSort={onSort} onFilter={onColFilter} />
                {visibleCols.map((c) => <ExcelTh key={c.key} def={c} f={f} colFilters={colFilters} options={colOptions(c)} onSort={onSort} onFilter={onColFilter} />)}
              </tr>
            </thead>
            <tbody>
              {isLoading
                ? Array.from({ length: 8 }).map((_, i) => (
                    <tr key={i} className="border-t">
                      <td colSpan={visibleCols.length + 3} className="p-2">
                        <Skeleton className="h-6" />
                      </td>
                    </tr>
                  ))
                : items.map((r) => (
                      <tr key={r.id} className={cn('border-t transition-colors hover:bg-[var(--accent)]/40', selected.has(r.id) && 'bg-[var(--accent)]/70')}>
                        <td className="p-2"><input type="checkbox" className="accent-[var(--primary)]" checked={selected.has(r.id)} onChange={() => toggle(r)} aria-label={`Chọn ${r.code}`} /></td>
                        <td className="whitespace-nowrap p-2"><Link href={`/tai-san/${r.id}`} className="font-mono text-xs font-semibold text-[var(--accent-foreground)] hover:underline">{r.code}</Link></td>
                        <td className="min-w-[200px] p-2">
                          <Link href={`/tai-san/${r.id}`} className="font-medium hover:text-[var(--accent-foreground)]">{r.name}</Link>
                          {r.tags?.length ? <div className="mt-0.5 flex flex-wrap gap-1">{r.tags.slice(0, 3).map((t) => <span key={t} className="rounded bg-[var(--muted)] px-1.5 text-[10px] text-[var(--muted-foreground)]">{t}</span>)}</div> : null}
                        </td>
                        {visibleCols.map((c) => (
                          <td key={c.key} className={cn('p-2 text-xs', c.key === 'specifications' && 'min-w-[220px] max-w-[360px] whitespace-pre-wrap', c.align === 'right' && 'whitespace-nowrap text-right tabular-nums', (c.type === 'date') && 'whitespace-nowrap')}>
                            {cellValue(r, c)}
                          </td>
                        ))}
                      </tr>
                    ))}
              {!isLoading && !items.length ? (
                <tr>
                  <td colSpan={visibleCols.length + 3} className="p-10 text-center text-sm text-[var(--muted-foreground)]">
                    Không có tài sản phù hợp bộ lọc.{' '}
                    <button type="button" className="text-[var(--accent-foreground)] underline" onClick={reset}>
                      Xoá bộ lọc
                    </button>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </TableScrollFrame>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            Hiển thị
            <Select className="h-8 w-20" value={String(pageSize)} onChange={(e) => (setPageSize(Number(e.target.value)), setPage(1))}>
              {[20, 50, 100, 200, 500].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
            / trang
          </div>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft className="size-4" />
            </Button>
            <span className="px-2 tabular-nums">
              {page} / {totalPages}
            </span>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </Card>

      {formOpen && <AssetFormDialog
        onImport={can('asset.import') ? () => { setFormOpen(false); setImportOpen(true); } : undefined}
        open={formOpen}
        defaultBookId={bookId || undefined}
        onClose={() => setFormOpen(false)}
        onSaved={(res) => {
          const r = res as { id?: number };
          if (r?.id) router.push(`/tai-san/${r.id}`);
        }}
      />}
      {importOpen && <AssetImportDialog open bookId={bookId || undefined} onClose={() => setImportOpen(false)} />}
    </div>
  );
}

export default function AssetListPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <ListContent />
    </Suspense>
  );
}
