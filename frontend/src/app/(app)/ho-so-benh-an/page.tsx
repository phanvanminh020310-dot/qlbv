'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCheck,
  Clock,
  ClipboardList,
  FileDown,
  Filter,
  FilterX,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { FilterBar, FilterField, FilterToggle, SearchBox, ViewChips } from '@/components/shared/filter-bar';
import { Pagination } from '@/components/shared/pagination';
import { ExcelFilterTh } from '@/components/shared/excel-column-filter';
import { PageHeader, StatCard } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Badge, Card, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/page-loading';
import { QueryError } from '@/components/ui/query-error';
import { TableWrap, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch, openFileUrl } from '@/lib/api';
import { filterValuesLoader } from '@/lib/filter-values';
import {
  extractColumnSort,
  serializeColFilters,
  setColumnFilterState,
  type ColumnFilterState,
  type ColumnFilters,
} from '@/lib/excel-filter';
import { useRealtimeInvalidate } from '@/lib/realtime';
import { useAuth } from '@/lib/auth';
import { cn, formatDate, formatNumber, toList } from '@/lib/utils';
import type { Paginated } from '@/types/api';

interface HsbaRow {
  id: number;
  code: string;
  status: string;
  statusLabel?: string;
  pendingStepKey: string | null;
  pendingStepName?: string | null;
  patientName: string;
  patientBirthYear: string | null;
  patientGender: string | null;
  maKcb: string | null;
  maTheBhyt: string | null;
  ngayVaoVien: string | null;
  ngayRaVien: string | null;
  requesterName: string;
  departmentName: string | null;
  amount: string | null;
  priority: string | null;
  returnCount: number;
  updatedAt: string;
  canSign?: boolean;
  /** Số giờ phiếu đang dậm chân tại bước hiện tại (BE tính sẵn) */
  waitingHours?: number;
  /** Vượt SLA hiển thị theo mức ưu tiên (BE tính sẵn) */
  overdue?: boolean;
}

interface WorkflowStepOption {
  key: string;
  name: string;
  title?: string;
}

interface WorkflowOption {
  id: number;
  code: string;
  name: string;
  isDefault: boolean;
  departmentId: number | null;
  steps: WorkflowStepOption[];
}

/**
 * Các tab trạng thái suy ra từ bước của quy trình ký thật:
 * bước `TAICHINH` → trạng thái `CHO_TAICHINH`. Nhờ vậy thêm/bớt bước trong
 * trang Quy trình ký là danh sách tự cập nhật, không phải sửa mã nguồn.
 */
function buildStatusTabs(steps: WorkflowStepOption[]): { value: string; label: string }[] {
  const seen = new Set<string>();
  const stepTabs = steps
    .filter((step) => {
      if (seen.has(step.key)) return false;
      seen.add(step.key);
      return true;
    })
    .map((step) => ({ value: `CHO_${step.key}`, label: `Chờ ${step.name}` }));
  return [
    { value: '', label: 'Tất cả' },
    ...stepTabs,
    { value: 'HOAN_TAT', label: 'Hoàn tất' },
    { value: 'TRA_LAI', label: 'Bị trả lại' },
    { value: 'DA_HUY', label: 'Đã hủy' },
  ];
}

/** Class `<th>` khớp `Th` hiện tại cho các cột lọc/sắp xếp kiểu Excel */
const EXCEL_TH_CLASS =
  'sticky top-0 z-10 border-b bg-[var(--muted)] px-4 py-2 text-xs font-semibold text-[var(--text-muted)]';

/** Thời gian phiếu đang dừng ở bước hiện tại */
function waitingText(hours = 0): string {
  return hours < 48 ? `${hours} giờ` : `${Math.floor(hours / 24)} ngày`;
}

function PriorityTag({ priority, className }: { priority: string | null; className?: string }) {
  if (!priority || priority === 'NORMAL') return null;
  return (
    <Badge className={className} tone={priority === 'URGENT' ? 'danger' : priority === 'HIGH' ? 'warning' : 'muted'}>
      {priority === 'URGENT' ? 'Khẩn' : priority === 'HIGH' ? 'Ưu tiên' : 'Thấp'}
    </Badge>
  );
}

function RequestsContent() {
  const params = useSearchParams();
  const can = useAuth((s) => s.can);
  const queryClient = useQueryClient();
  // Realtime: tài khoản khác tạo/ký/trả phiếu → backend phát sự kiện 'hsba' →
  // React Query tự nạp lại danh sách + thống kê, phiếu mới đổ vào ngay không cần F5
  useRealtimeInvalidate({ hsba: [['hsba-requests'], ['hsba-stats']] });
  /** Ký nhanh: chỉ hiện khi ngườI dùng có ít nhất một quyền ký */
  const canSomeSign = useMemo(() => {
    try {
      return (
        can('hsba.request.sign-requester') ||
        can('hsba.request.sign-khtb') ||
        can('hsba.request.sign-insurance') ||
        can('hsba.request.sign-finance')
      );
    } catch {
      return false;
    }
  }, [can]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkNote, setBulkNote] = useState('');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [keyword, setKeyword] = useState(params.get('q') ?? '');
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [myTurn, setMyTurn] = useState(params.get('myTurn') === 'true');
  const [mine, setMine] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [departmentId, setDepartmentId] = useState('');
  const [priority, setPriority] = useState('');
  const [amountFrom, setAmountFrom] = useState('');
  const [amountTo, setAmountTo] = useState('');
  const [doiTuong, setDoiTuong] = useState('');
  const [returnedOnly, setReturnedOnly] = useState(false);
  const [sortBy, setSortBy] = useState('createdAt');
  /** Lọc/sắp xếp kiểu Excel theo cột (gửi `colFilters` + `sortBy/sortDir`) */
  const [colFilters, setColFilters] = useState<ColumnFilters>({});
  const onColFilter = (key: string, next: ColumnFilterState | undefined): void => {
    setColFilters((cur) => setColumnFilterState(cur, key, next));
    setPage(1);
  };
  /** Chọn sắp xếp ở bộ lọc nâng cao → bỏ sắp xếp cột để select có hiệu lực */
  const clearColSort = (): void =>
    setColFilters((cur) =>
      Object.fromEntries(
        Object.entries(cur)
          .filter(([, v]) => v.op)
          .map(([k, v]) => [k, { ...v, sort: undefined }]),
      ) as ColumnFilters,
    );

  // Đồng bộ từ khoá tìm kiếm toàn cục (?q=) mỗi khi URL đổi — kể cả khi đang ở sẵn trang này
  const qParam = params.get('q') ?? '';
  useEffect(() => {
    setKeyword(qParam);
    setSearch(qParam);
    setPage(1);
  }, [qParam]);

  // Gõ vào ô là tự lọc sau 350ms (Enter vẫn lọc ngay); xoá hết chữ → danh sách
  // tự hiện lại đầy đủ, không cần bấm nút Xoá lọc
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setSearch(keyword.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [keyword]);

  const { data: departmentOptions } = useQuery({
    queryKey: ['departments-options'],
    queryFn: () => apiFetch<{ id: number; name: string; level: number }[]>('/departments/options'),
  });

  const { data: workflows } = useQuery({
    queryKey: ['hsba-workflows'],
    queryFn: () => apiFetch<unknown>('/hsba/workflows?pageSize=200').then((d) => toList<WorkflowOption>(d)),
  });

  const statusTabs = buildStatusTabs(
    (workflows ?? []).find((w) => w.isDefault)?.steps ?? workflows?.[0]?.steps ?? [],
  );

  const advancedCount = [
    departmentId,
    priority,
    amountFrom,
    amountTo,
    doiTuong,
    returnedOnly ? 'x' : '',
  ].filter(Boolean).length;

  const clearAdvanced = (): void => {
    setDepartmentId('');
    setPriority('');
    setAmountFrom('');
    setAmountTo('');
    setDoiTuong('');
    setReturnedOnly(false);
    setPage(1);
  };

  const query = useMemo(() => {
    const p = new URLSearchParams();
    p.set('page', String(page));
    p.set('pageSize', '20');
    if (search) p.set('q', search);
    if (status) p.set('status', status);
    if (myTurn) p.set('myTurn', 'true');
    if (mine) p.set('mine', 'true');
    if (dateFrom) p.set('dateFrom', dateFrom);
    if (dateTo) p.set('dateTo', dateTo);
    if (departmentId) p.set('departmentId', departmentId);
    const colSer = serializeColFilters(colFilters, { includeSort: false });
    if (colSer) p.set('colFilters', colSer);
    // Sắp xếp theo cột (nếu có) ghi đè select "Sắp xếp theo" ở bộ lọc nâng cao
    const colSort = extractColumnSort(colFilters);
    if (colSort) {
      p.set('sortBy', colSort.sortBy);
      p.set('sortDir', colSort.sortDir);
    } else if (sortBy !== 'createdAt') p.set('sortBy', sortBy);
    const filters: string[] = [];
    if (priority) filters.push(`priority:eq:${priority}`);
    if (doiTuong) filters.push(`doiTuong:eq:${doiTuong}`);
    if (amountFrom) filters.push(`amount:gte:${amountFrom}`);
    if (amountTo) filters.push(`amount:lte:${amountTo}`);
    if (returnedOnly) filters.push('returnCount:gt:0');
    if (filters.length) p.set('filters', filters.join(','));
    return p.toString();
  }, [page, search, status, myTurn, mine, dateFrom, dateTo, departmentId, priority, amountFrom, amountTo, doiTuong, returnedOnly, sortBy, colFilters]);

  const { data, isLoading, isError, error, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ['hsba-requests', query],
    queryFn: () => apiFetch<Paginated<HsbaRow>>(`/hsba/requests?${query}`),
    placeholderData: keepPreviousData,
  });

  const { data: stats } = useQuery({
    queryKey: ['hsba-stats'],
    queryFn: () =>
      apiFetch<{
        totals: { total: number; pending: number; completed: number; returned: number; avgDays: string };
        statuses: { status: string; total: number }[];
      }>('/hsba/requests/stats'),
  });

  const statsMap = useMemo(
    () => Object.fromEntries((stats?.statuses ?? []).map((row) => [row.status, row.total])),
    [stats],
  );

  /** Có ít nhất một điều kiện lọc đang chạy → hiện nút đặt lại tổng */
  const hasAnyFilter = !!(
    search ||
    status ||
    myTurn ||
    mine ||
    dateFrom ||
    dateTo ||
    departmentId ||
    priority ||
    amountFrom ||
    amountTo ||
    doiTuong ||
    returnedOnly ||
    sortBy !== 'createdAt' ||
    Object.keys(colFilters).length > 0
  );

  const resetAllFilters = (): void => {
    setSearch('');
    setKeyword('');
    setStatus('');
    setMyTurn(false);
    setMine(false);
    setDateFrom('');
    setDateTo('');
    setSortBy('createdAt');
    setColFilters({});
    clearAdvanced();
  };

  /** Các phiếu TREN TRANG hiện được ngườI xem đang có quyền ký → là bóng của cột chọn ký nhanh */
  const signableOnPage = useMemo(
    () => (data?.items ?? []).filter((r) => r.canSign).map((r) => r.id),
    [data],
  );
  const selectedOnPage = signableOnPage.filter((id) => selected.has(id));
  const allPageChecked = signableOnPage.length > 0 && selectedOnPage.length === signableOnPage.length;

  const toggleOne = (id: number): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const togglePage = (): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageChecked) signableOnPage.forEach((id) => next.delete(id));
      else signableOnPage.forEach((id) => next.add(id));
      return next;
    });
  };

  const bulkSign = useMutation({
    mutationFn: () =>
      apiFetch<{
        total: number;
        success: number;
        failed: number;
        results: { id: number; ok: boolean; message?: string; status?: string }[];
      }>('/hsba/requests/bulk-sign', {
        method: 'POST',
        body: { ids: [...selected], note: bulkNote.trim() || undefined },
      }),
    onSuccess: (resp) => {
      setSelected(new Set());
      setBulkNote('');
      // Nếu ký lỗi một số phiếu → giữ lại tick để ngườI dùng rà từng cái
      const failed = (resp?.results ?? []).filter((r) => !r.ok);
      if (resp?.success) toast.success(`Đã ký ${resp.success} phiếu`);
      if (failed.length) setSelected(new Set(failed.map((r) => r.id)));
      void queryClient.invalidateQueries({ queryKey: ['hsba-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['hsba-stats'] });
    },
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Phiếu đề nghị sửa hồ sơ bệnh án"
        description={
          (workflows ?? []).find((w) => w.isDefault) ?? workflows?.[0]
            ? `Quy trình ký: ${(((workflows ?? []).find((w) => w.isDefault) ?? workflows?.[0])?.steps ?? [])
                .map((st) => st.name)
                .join(' → ')}`
            : 'Quy trình ký điện tử nhiều bước'
        }
        actions={
          can('hsba.request.create') ? (
            <Link
              href="/ho-so-benh-an/tao-moi"
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded border border-[var(--primary-hover)] bg-[var(--primary)] px-4 text-[13px] font-medium text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)] sm:w-auto"
            >
              <Plus className="size-4" /> Tạo phiếu mới
            </Link>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng số phiếu" value={formatNumber(stats?.totals?.total ?? data?.total ?? 0)} icon={<ClipboardList className="size-4" />} tone="primary" />
        {/* Các bước xử lý lấy động theo quy trình thật — thêm/bớt bước trong trang
            Quy trình ký là thẻ thống kê tự cập nhật */}
        {(workflows ?? []).find((w) => w.isDefault)?.steps?.slice(1, 3).map((step) => (
          <StatCard
            key={step.key}
            label={`Chờ ${step.name}`}
            value={formatNumber(statsMap[`CHO_${step.key}`] ?? 0)}
            tone="warning"
            icon={<Clock />}
          />
        ))}
        <StatCard label="Đã hoàn tất" value={formatNumber(statsMap.HOAN_TAT ?? 0)} icon={<ShieldCheck className="size-4" />} tone="success" />
      </div>

      <Card>
        <ViewChips
          label="Lọc theo trạng thái"
          className="border-b border-[var(--border-light)] px-2 py-2 sm:px-3"
          value={status}
          onChange={(key) => { setStatus(key); setPage(1); }}
          items={statusTabs.map((tab) => ({ key: tab.value, label: tab.label, count: tab.value ? statsMap[tab.value] : undefined }))}
        />

        <FilterBar
          end={
            <>
              <Button variant="outline" aria-expanded={showAdvanced} className={cn(showAdvanced && 'bg-[var(--muted)] text-[var(--foreground)]')} onClick={() => setShowAdvanced((v) => !v)}>
                <Filter /> Bộ lọc nâng cao
                {advancedCount > 0 ? (
                  <span className="rounded-full bg-[var(--primary)] px-1.5 text-[11px] font-semibold leading-4 text-[var(--primary-foreground)]">
                    {advancedCount}
                  </span>
                ) : null}
              </Button>
              <Button variant="outline" size="icon" onClick={() => refetch()} title="Tải lại" aria-label="Tải lại danh sách">
                <RefreshCw className={cn(isFetching && 'animate-spin')} />
              </Button>
              {hasAnyFilter ? (
                <Button variant="ghost" onClick={resetAllFilters} title="Đặt lại toàn bộ điều kiện lọc">
                  <FilterX /> Xoá lọc
                </Button>
              ) : null}
            </>
          }
        >
          <SearchBox
            value={keyword}
            onChange={setKeyword}
            onSubmit={() => { setPage(1); setSearch(keyword.trim()); }}
            onClear={() => { setKeyword(''); setSearch(''); setPage(1); }}
            placeholder="Tên người bệnh, mã KCB, thẻ BHYT, số phiếu…"
            className="sm:w-80"
          />
          <FilterToggle checked={myTurn} onChange={(v) => { setMyTurn(v); setPage(1); }}>Chờ tôi xử lý</FilterToggle>
          <FilterToggle checked={mine} onChange={(v) => { setMine(v); setPage(1); }}>Phiếu của tôi</FilterToggle>
          <div className="col-span-2 flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
            <Input type="date" aria-label="Từ ngày" title="Từ ngày" value={dateFrom} max={dateTo || undefined} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="min-w-0 flex-1 sm:w-36 sm:flex-none" />
            <span aria-hidden>→</span>
            <Input type="date" aria-label="Đến ngày" title="Đến ngày" value={dateTo} min={dateFrom || undefined} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="min-w-0 flex-1 sm:w-36 sm:flex-none" />
          </div>
        </FilterBar>

        {/* Thanh ký nhanh — chỉ nổi khi đã chọn phiếu mà ngườI dùng có quyền ký */}
        {canSomeSign && selected.size > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b bg-[var(--primary)]/5 px-4 py-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent-foreground)]">
              <CheckCheck className="size-4" /> Đã chọn {selected.size} phiếu
            </span>
            <Input
              value={bulkNote}
              onChange={(e) => setBulkNote(e.target.value)}
              placeholder="Ghi chú ký chung (không bắt buộc)…"
              aria-label="Ghi chú ký chung"
              className="w-full sm:w-72"
              maxLength={500}
            />
            <Button
              disabled={bulkSign.isPending}
              onClick={() => bulkSign.mutate()}
            >
              {bulkSign.isPending ? 'Đang ký…' : `Ký nhanh ${selected.size} phiếu`}
            </Button>
            <Button variant="ghost" onClick={() => setSelected(new Set())} disabled={bulkSign.isPending}>
              Bỏ chọn
            </Button>
            {bulkSign.isError ? (
              <span className="text-xs text-[var(--danger)]">Có lỗi khi ký — thử lại</span>
            ) : null}
            {bulkSign.isSuccess && bulkSign.data && bulkSign.data.failed > 0 ? (
              <span className="text-xs text-amber-700">
                {bulkSign.data.success}/{bulkSign.data.total} phiếu đã ký — {bulkSign.data.failed} phiếu giữ lại để xử lý
              </span>
            ) : null}
          </div>
        ) : null}

        {showAdvanced ? (
          <div className="grid gap-3 border-b border-[var(--border-light)] bg-[var(--muted)] px-3 py-3 sm:grid-cols-2 sm:px-4 lg:grid-cols-4">
            <FilterField label="Khoa đề nghị">
              <Select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }}>
                <option value="">— Mọi khoa —</option>
                {(departmentOptions ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {'— '.repeat(Math.max(0, d.level - 1))}
                    {d.name}
                  </option>
                ))}
              </Select>
            </FilterField>
            <FilterField label="Mức ưu tiên">
              <Select value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }}>
                <option value="">— Tất cả —</option>
                <option value="URGENT">Khẩn cấp</option>
                <option value="HIGH">Ưu tiên</option>
                <option value="NORMAL">Bình thường</option>
                <option value="LOW">Thấp</option>
              </Select>
            </FilterField>
            <FilterField label="Đối tượng">
              <Select value={doiTuong} onChange={(e) => { setDoiTuong(e.target.value); setPage(1); }}>
                <option value="">— Tất cả —</option>
                <option value="BHYT">BHYT</option>
                <option value="Thu phí">Thu phí</option>
                <option value="Miễn">Miễn</option>
              </Select>
            </FilterField>
            <FilterField label="Sắp xếp theo">
              <Select value={sortBy} onChange={(e) => { setSortBy(e.target.value); clearColSort(); setPage(1); }}>
                <option value="createdAt">Ngày tạo (mới nhất)</option>
                <option value="updatedAt">Cập nhật gần nhất</option>
                <option value="patientName">Tên người bệnh</option>
                <option value="code">Số phiếu</option>
                <option value="status">Trạng thái</option>
                <option value="ngayVaoVien">Ngày vào viện</option>
                <option value="amount">Số tiền</option>
                <option value="returnCount">Số lần bị trả lại</option>
              </Select>
            </FilterField>
            <FilterField label="Số tiền từ (đồng)">
              <Input value={amountFrom} onChange={(e) => { setAmountFrom(e.target.value.replace(/[^\d]/g, '')); setPage(1); }} placeholder="0" />
            </FilterField>
            <FilterField label="Số tiền đến (đồng)">
              <Input value={amountTo} onChange={(e) => { setAmountTo(e.target.value.replace(/[^\d]/g, '')); setPage(1); }} placeholder="Không giới hạn" />
            </FilterField>
            <label className="flex items-center gap-2 self-end text-sm">
              <input type="checkbox" checked={returnedOnly} onChange={(e) => { setReturnedOnly(e.target.checked); setPage(1); }} />
              Chỉ phiếu đã bị trả lại
            </label>
            <div className="flex items-end">
              <Button
                variant="ghost"
                size="sm"
                onClick={clearAdvanced}
                disabled={advancedCount === 0}
              >
                <X /> Xoá bộ lọc nâng cao
              </Button>
            </div>
          </div>
        ) : null}

        {isLoading ? (
          <PageLoading label="Đang tải danh sách phiếu…" className="p-3" />
        ) : isError && !data ? (
          <QueryError error={error} onRetry={() => void refetch()} retrying={isFetching} what="danh sách phiếu" className="m-4" />
        ) : (data?.items.length ?? 0) === 0 ? (
          hasAnyFilter ? (
            <EmptyState
              title="Không có phiếu phù hợp"
              description="Thử từ khoá khác hoặc bỏ bớt điều kiện lọc."
              action={<Button variant="outline" onClick={resetAllFilters}><FilterX /> Xoá lọc</Button>}
            />
          ) : (
            <EmptyState
              title="Chưa có phiếu nào"
              description="Tạo phiếu đề nghị sửa hồ sơ bệnh án đầu tiên để bắt đầu quy trình ký."
            />
          )
        ) : (
          <>
          <ul className={cn('divide-y divide-[var(--border-light)] md:hidden', isPlaceholderData && 'opacity-60')}>
            {data?.items.map((row) => (
              <li key={row.id} className={cn('flex items-start gap-3 px-3 py-3', selected.has(row.id) && 'bg-[var(--accent)]')}>
                {canSomeSign && row.canSign ? (
                  <input type="checkbox" aria-label={'Chọn phiếu ' + row.code} checked={selected.has(row.id)} onChange={() => toggleOne(row.id)} className="mt-1 size-5 shrink-0" />
                ) : null}
                <Link href={`/ho-so-benh-an/${row.id}`} className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 font-medium text-[var(--foreground)]">{row.patientName}</span>
                    <span className={cn('shrink-0 text-xs tabular-nums text-[var(--text-muted)]', row.overdue && 'font-semibold text-red-700')}>
                      {row.overdue ? 'Quá hạn · ' : ''}{waitingText(row.waitingHours)}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--muted-foreground)]">
                    <span className="font-mono font-semibold text-[var(--accent-foreground)]">{row.code}</span>
                    {row.departmentName ? ` · ${row.departmentName}` : ''} · {row.requesterName}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <StatusBadge status={row.status} label={row.statusLabel} />
                    <PriorityTag priority={row.priority} />
                    {row.returnCount > 0 ? <span className="text-[11px] text-amber-700">Trả lại {row.returnCount} lần</span> : null}
                  </div>
                </Link>
                {can('hsba.request.print') ? (
                  <Button variant="ghost" size="icon" className="shrink-0" aria-label={`In phiếu ${row.code}`} title="In phiếu PDF" onClick={() => void openFileUrl(`/api/hsba/requests/${row.id}/pdf`)}><FileDown /></Button>
                ) : null}
              </li>
            ))}
          </ul>
          <TableWrap stickyHeader className={cn('hidden md:block', isPlaceholderData && 'opacity-60')}>
            <thead>
              <tr>
                {canSomeSign ? (
                  <Th className="w-9">
                    <input type="checkbox" aria-label="Chọn tất cả phiếu ký được trên trang" checked={allPageChecked} onChange={togglePage} disabled={signableOnPage.length === 0} className="align-middle" />
                  </Th>
                ) : null}
                <ExcelFilterTh label="Số phiếu" type="text" thClassName={EXCEL_TH_CLASS}
                  value={colFilters.code} onChange={(next) => onColFilter('code', next)} loadOptions={filterValuesLoader('/hsba/requests', query, 'code')} />
                <ExcelFilterTh label="Người bệnh" type="text" thClassName={EXCEL_TH_CLASS}
                  value={colFilters.patientName} onChange={(next) => onColFilter('patientName', next)} loadOptions={filterValuesLoader('/hsba/requests', query, 'patientName')} />
                {/* Backend không sắp xếp theo khoa → chỉ lọc, không sắp xếp */}
                <ExcelFilterTh label="Khoa / người đề nghị" type="select" sortable={false} thClassName={EXCEL_TH_CLASS}
                  options={[{ value: '', label: '(Trống)' }, ...[...new Set((departmentOptions ?? []).map((d) => d.name))]]}
                  value={colFilters.departmentName} onChange={(next) => onColFilter('departmentName', next)} loadOptions={filterValuesLoader('/hsba/requests', query, 'departmentName')} />
                <ExcelFilterTh label="Trạng thái" type="select" thClassName={EXCEL_TH_CLASS}
                  options={statusTabs.filter((t) => t.value).map((t) => ({ value: t.value, label: t.label, count: statsMap[t.value] }))}
                  value={colFilters.status} onChange={(next) => onColFilter('status', next)} loadOptions={filterValuesLoader('/hsba/requests', query, 'status')} />
                <Th>Đang chờ</Th>
                {/* Số tiền chưa có key colFilters (lọc ở bộ lọc nâng cao) → chỉ sắp xếp */}
                <ExcelFilterTh label="Số tiền" type="money" align="right" filterable={false} thClassName={EXCEL_TH_CLASS}
                  value={colFilters.amount} onChange={(next) => onColFilter('amount', next)} />
                <ExcelFilterTh label="Tuổi phiếu" type="date" align="right" thClassName={EXCEL_TH_CLASS}
                  value={colFilters.updatedAt} onChange={(next) => onColFilter('updatedAt', next)} loadOptions={filterValuesLoader('/hsba/requests', query, 'updatedAt')} />
                <Th className="sticky right-0 z-20 text-right shadow-[-8px_0_12px_-12px_rgba(0,0,0,.35)]">Thao tác</Th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((row) => (
                <Tr key={row.id} className={cn(selected.has(row.id) && 'bg-[var(--primary)]/5')}>
                  {canSomeSign ? (
                    <Td>
                      <input type="checkbox" aria-label={'Chọn phiếu ' + row.code} checked={selected.has(row.id)} onChange={() => toggleOne(row.id)} disabled={!row.canSign} title={row.canSign ? 'Chọn để ký nhanh' : 'Phiếu này không chờ bạn ký'} className="align-middle disabled:opacity-30" />
                    </Td>
                  ) : null}
                  <Td>
                    <Link href={`/ho-so-benh-an/${row.id}`} className="font-mono text-xs font-semibold text-[var(--accent-foreground)] hover:underline">
                      {row.code}
                    </Link>
                    <PriorityTag priority={row.priority} className="ml-1.5" />
                    <div className="text-[11px] text-[var(--text-muted)]">{formatDate(row.updatedAt)}</div>
                  </Td>
                  <Td>
                    <div className="font-medium text-[var(--foreground)]">{row.patientName}</div>
                    <div className="text-[11px] text-[var(--muted-foreground)]">
                      {[row.patientBirthYear, row.patientGender].filter(Boolean).join(' · ') || '—'}
                    </div>
                    {row.maKcb || row.maTheBhyt ? (
                      <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
                        {[row.maKcb && `KCB ${row.maKcb}`, row.maTheBhyt && `BHYT ${row.maTheBhyt}`].filter(Boolean).join(' · ')}
                      </div>
                    ) : null}
                  </Td>
                  <Td>
                    <div className="text-sm">{row.departmentName || '—'}</div>
                    <div className="text-[11px] text-[var(--muted-foreground)]">{row.requesterName}</div>
                  </Td>
                  <Td>
                    <StatusBadge status={row.status} label={row.statusLabel} />
                    {row.returnCount > 0 ? (
                      <div className="mt-0.5 text-[11px] text-amber-700">Đã trả lại {row.returnCount} lần</div>
                    ) : null}
                  </Td>
                  <Td className="text-xs">{row.pendingStepName || row.pendingStepKey || '—'}</Td>
                  <Td className="text-right text-sm tabular-nums">
                    {row.amount ? Number(row.amount).toLocaleString('vi-VN') : '—'}
                  </Td>
                  <Td className="whitespace-nowrap text-right">
                    <div className={cn('text-xs tabular-nums', row.overdue && 'font-semibold text-[var(--danger)]')}>
                      {waitingText(row.waitingHours)}
                    </div>
                    {row.overdue ? (
                      <Badge tone="danger">Quá hạn</Badge>
                    ) : null}
                  </Td>
                  <Td className="sticky right-0 bg-[var(--card)] text-right shadow-[-8px_0_12px_-12px_rgba(0,0,0,.35)]">
                    <div className="flex items-center justify-end gap-1">
                      <Link
                        href={`/ho-so-benh-an/${row.id}`}
                        className="rounded px-2 py-1.5 text-[12.5px] font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)]"
                        title="Xem chi tiết và ký"
                      >
                        Chi tiết
                      </Link>
                      {can('hsba.request.print') ? (
                        <a
                          href={`/api/hsba/requests/${row.id}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => {
                            e.preventDefault();
                            void openFileUrl(`/api/hsba/requests/${row.id}/pdf`);
                          }}
                          aria-label={`In phiếu ${row.code}`}
                          className="rounded p-2 hover:bg-[var(--muted)]"
                          title="In phiếu PDF"
                        >
                          <FileDown className="size-4" />
                        </a>
                      ) : null}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableWrap>
          </>
        )}

        {data ? (
          <Pagination page={page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} unit="phiếu" onPage={setPage} busy={isPlaceholderData} />
        ) : null}
      </Card>
    </div>
  );
}

export default function HsbaListPage() {
  return (
    <Suspense fallback={<PageLoading label="Đang tải danh sách phiếu…" />}>
      <RequestsContent />
    </Suspense>
  );
}
