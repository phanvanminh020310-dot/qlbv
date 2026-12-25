'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Copy, Download, Pencil, Plus, Power, Search, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ExcelFilterTh } from '@/components/shared/excel-column-filter';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { TableScrollFrame } from '@/components/ui/table-scroll-frame';
import { apiFetch, downloadFile } from '@/lib/api';
import { filterValuesLoader } from '@/lib/filter-values';
import { useAuth } from '@/lib/auth';
import { extractColumnSort, serializeColFilters, setColumnFilterState, type ColumnFilterState, type ColumnFilters } from '@/lib/excel-filter';
import { formatNumber } from '@/lib/utils';

interface Icd10Row { id: number; code: string; codeNormalized: string; name: string; chapterCode: string; chapterName: string; blockCode: string; parentCode: string | null; level: number; isLeaf: boolean; active: boolean; source: string; version: string; }
interface Page { items: Icd10Row[]; total: number; page: number; pageSize: number; totalPages: number; }

export default function MaIcd10Page() {
  return (
    <Suspense fallback={null}>
      <MaIcd10Content />
    </Suspense>
  );
}

function MaIcd10Content() {
  const searchParams = useSearchParams();
  const initialQ = searchParams.get('q') ?? '';
  const can = useAuth((s) => s.can);
  const qc = useQueryClient();
  const canManage = can('bhyt.icd10.manage');
  const [form, setForm] = useState<{ id?: number; code: string; name: string; active: boolean } | null>(null);
  const [confirmDel, setConfirmDel] = useState<Icd10Row | null>(null);
  const [importRows, setImportRows] = useState<{ code: string; name: string }[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['icd10'] }); qc.invalidateQueries({ queryKey: ['icd10-chapters'] }); };
  const saveMut = useMutation({
    mutationFn: (f: NonNullable<typeof form>) => f.id
      ? apiFetch(`/icd10-codes/${f.id}`, { method: 'PUT', body: f })
      : apiFetch('/icd10-codes', { method: 'POST', body: f }),
    onSuccess: () => { toast.success('Đã lưu mã ICD10'); setForm(null); invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const statusMut = useMutation({
    mutationFn: (r: Icd10Row) => apiFetch(`/icd10-codes/${r.id}/status`, { method: 'PATCH', body: { active: !r.active } }),
    onSuccess: (_d, r) => { toast.success(r.active ? `Đã ngừng dùng ${r.code}` : `Đã kích hoạt lại ${r.code}`); invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const delMut = useMutation({
    mutationFn: (r: Icd10Row) => apiFetch(`/icd10-codes/${r.id}/permanent`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Đã xóa hẳn mã ICD10'); setConfirmDel(null); invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const onImportFile = async (file: File) => {
    const text = await file.text();
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^"?([^",;]+)"?[,;]\s*"?(.+?)"?$/); return m ? { code: m[1].trim(), name: m[2].trim() } : null;
    }).filter(Boolean) as { code: string; name: string }[];
    const body = rows.filter((r) => !/^(mã|ma|code)$/i.test(r.code));
    setImportRows(body);
    setPreview(await apiFetch('/icd10-codes/import/preview', { method: 'POST', body: { rows: body } }));
  };
  const importMut = useMutation({
    mutationFn: () => apiFetch<any>('/icd10-codes/import/apply', { method: 'POST', body: { rows: importRows } }),
    onSuccess: (d) => { toast.success(`Nhập xong: thêm ${d.created}, cập nhật ${d.updated}, bỏ qua ${d.skipped}`); setPreview(null); setImportRows([]); invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const [q, setQ] = useState(initialQ); const [debounced, setDebounced] = useState(initialQ);
  useEffect(() => { setQ(initialQ); setDebounced(initialQ); }, [initialQ]);
  const [chapter, setChapter] = useState(''); const [active, setActive] = useState('true');
  const [page, setPage] = useState(1); const [sortBy, setSortBy] = useState('code');
  // Lọc/sắp xếp theo cột kiểu Excel (key khớp danh sách trắng phía máy chủ); đổi lọc → về trang 1
  const [colFilters, setColFilters] = useState<ColumnFilters>({});
  const onColFilter = (key: string) => (next: ColumnFilterState | undefined) => {
    setColFilters((cur) => setColumnFilterState(cur, key, next)); setPage(1);
  };
  const [detail, setDetail] = useState<Icd10Row | null>(null);
  useEffect(() => { const t = setTimeout(() => { setDebounced(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const chapters = useQuery({ queryKey: ['icd10-chapters'], queryFn: () => apiFetch<any[]>('/icd10-codes/chapters') });
  const params = new URLSearchParams({ page: String(page), pageSize: '50', sortBy });
  if (debounced) params.set('q', debounced);
  if (chapter) params.set('chapter', chapter);
  if (active) params.set('active', active);
  const colSer = serializeColFilters(colFilters, { includeSort: false });
  if (colSer) params.set('colFilters', colSer);
  // Sắp xếp từ tiêu đề cột thắng ô chọn "Sắp xếp theo mã/tên" khi đang bật
  const colSort = extractColumnSort(colFilters);
  if (colSort) { params.set('sortBy', colSort.sortBy); params.set('sortDir', colSort.sortDir); }
  const list = useQuery({ queryKey: ['icd10', params.toString()], queryFn: () => apiFetch<Page>(`/icd10-codes?${params}`) });
  const detailQ = useQuery({ queryKey: ['icd10-detail', detail?.id], enabled: !!detail,
    queryFn: () => apiFetch<any>(`/icd10-codes/${detail!.id}`) });
  const totalAll = (chapters.data ?? []).reduce((s, c) => s + Number(c.total), 0);
  return <>
    <PageHeader title="Mã ICD10" description="Danh mục BHYT — mã bệnh ICD10 phục vụ tra cứu và liên kết dữ liệu khám chữa bệnh."
      actions={<div className="flex gap-2">
        {canManage && <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border px-3 py-1.5 text-[13px] hover:bg-[var(--muted)]"><Upload className="h-4 w-4" /> Nhập CSV
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImportFile(f).catch((err) => toast.error((err as Error).message)); e.target.value = ''; }} /></label>}
        {can('bhyt.icd10.export') && <Button variant="outline" onClick={() => downloadFile(`/icd10-codes/export?${params}`, 'danh-muc-icd10.xlsx')}><Download className="h-4 w-4" /> Xuất Excel</Button>}
        {canManage && <Button onClick={() => setForm({ code: '', name: '', active: true })}><Plus className="h-4 w-4" /> Thêm mã</Button>}
      </div>} />
    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      <Card><div className="p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Tổng số mã</div><div className="mt-1 text-2xl font-semibold">{formatNumber(totalAll)}</div></div></Card>
      <Card><div className="p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Chương bệnh</div><div className="mt-1 text-2xl font-semibold">{chapters.data?.length ?? '—'}</div></div></Card>
      <Card><div className="p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Kết quả đang lọc</div><div className="mt-1 text-2xl font-semibold">{list.data ? formatNumber(list.data.total) : '—'}</div></div></Card>
    </div>
    <Card>
      <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-3">
        <div className="relative min-w-56 flex-1"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-[var(--muted-foreground)]" />
          <Input className="pl-8" placeholder="Tìm theo mã (A00, J18…) hoặc tên bệnh không dấu…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="w-72"><SearchSelect value={chapter} placeholder="Tất cả chương"
          searchPlaceholder="Gõ tìm chương bệnh…"
          onChange={(v) => { setChapter(v); setPage(1); }}
          options={(chapters.data ?? []).map((c) => ({ value: c.chapterCode,
            label: `Chương ${c.chapterCode} — ${c.chapterName}`, hint: `${formatNumber(c.total)} mã` }))} /></div>
        <Select className="w-40" value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }}>
          <option value="true">Đang dùng</option><option value="false">Ngừng dùng</option><option value="">Tất cả</option>
        </Select>
        <Select className="w-44" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="code">Sắp xếp theo mã</option><option value="name">Sắp xếp theo tên</option>
        </Select>
      </div>
      {list.isLoading ? <div className="space-y-2 p-4">{[1,2,3,4,5].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
      : !list.data?.items.length ? <EmptyState title="Không có mã phù hợp" description="Thử đổi từ khóa hoặc bộ lọc chương." />
      : <TableScrollFrame><table className="w-full min-w-[760px] text-sm">
          <thead><tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
            <ExcelFilterTh label="Mã ICD10" type="text" thClassName="px-4 py-2.5 w-32"
              value={colFilters.code} onChange={onColFilter('code')} loadOptions={filterValuesLoader('/icd10-codes', params, 'code')} />
            <ExcelFilterTh label="Tên bệnh" type="text" thClassName="px-4 py-2.5"
              value={colFilters.name} onChange={onColFilter('name')} loadOptions={filterValuesLoader('/icd10-codes', params, 'name')} />
            <ExcelFilterTh label="Chương" type="select" thClassName="px-4 py-2.5 w-28"
              options={(chapters.data ?? []).map((c) => ({ value: c.chapterCode,
                label: `Chương ${c.chapterCode} — ${c.chapterName}`, count: Number(c.total) }))}
              value={colFilters.chapterCode} onChange={onColFilter('chapterCode')} loadOptions={filterValuesLoader('/icd10-codes', params, 'chapterCode')} />
            <ExcelFilterTh label="Nhóm" type="text" thClassName="px-4 py-2.5 w-28"
              value={colFilters.blockCode} onChange={onColFilter('blockCode')} loadOptions={filterValuesLoader('/icd10-codes', params, 'blockCode')} />
            <ExcelFilterTh label="Cấp" type="select" thClassName="px-4 py-2.5 w-36"
              options={[{ value: 'true', label: 'Mã chi tiết' }, { value: 'false', label: 'Mã nhóm' }]}
              value={colFilters.isLeaf} onChange={onColFilter('isLeaf')} loadOptions={filterValuesLoader('/icd10-codes', params, 'isLeaf')} />
            <ExcelFilterTh label="Trạng thái" type="select" thClassName="px-4 py-2.5 w-36"
              options={[{ value: 'true', label: 'Đang dùng' }, { value: 'false', label: 'Ngừng dùng' }]}
              value={colFilters.active} onChange={onColFilter('active')} loadOptions={filterValuesLoader('/icd10-codes', params, 'active')} />
            <th className="px-4 py-2.5 w-40 text-right">Thao tác</th></tr></thead>
          <tbody>{list.data.items.map((r) => <tr key={r.id} onClick={() => setDetail(r)}
            className="cursor-pointer border-b border-[var(--border)] hover:bg-[var(--muted)]/50">
            <td className="px-4 py-2 font-mono text-[13px] font-semibold text-[var(--accent-foreground)]">{r.code}</td>
            <td className="px-4 py-2" style={{ paddingLeft: `${16 + (r.level - 1) * 14}px` }}>{r.name}</td>
            <td className="px-4 py-2">{r.chapterCode}</td><td className="px-4 py-2 font-mono text-xs">{r.blockCode}</td>
            <td className="px-4 py-2">{r.isLeaf ? <Badge tone="info">Mã chi tiết</Badge> : <Badge tone="muted">Mã nhóm</Badge>}</td>
            <td className="px-4 py-2">{r.active ? <Badge tone="success">Đang dùng</Badge> : <Badge tone="muted">Ngừng</Badge>}</td>
            <td className="px-4 py-2" onClick={(e) => e.stopPropagation()}><div className="flex justify-end gap-1">
              <Button variant="ghost" size="sm" title="Sao chép mã" onClick={() => { navigator.clipboard.writeText(r.codeNormalized); toast.success(`Đã sao chép ${r.codeNormalized}`); }}><Copy className="h-3.5 w-3.5" /></Button>
              {canManage && <><Button variant="ghost" size="sm" title="Sửa" onClick={() => setForm({ id: r.id, code: r.code, name: r.name, active: r.active })}><Pencil className="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="sm" title={r.active ? 'Ngừng dùng' : 'Kích hoạt lại'} onClick={() => statusMut.mutate(r)}><Power className="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="sm" title="Xóa hẳn" onClick={() => setConfirmDel(r)}><Trash2 className="h-3.5 w-3.5 text-red-600" /></Button></>}
            </div></td></tr>)}</tbody>
        </table></TableScrollFrame>}
      {list.data && list.data.totalPages > 1 && <div className="flex items-center justify-between p-3 text-sm">
        <span className="text-[var(--muted-foreground)]">Trang {list.data.page}/{list.data.totalPages} · {formatNumber(list.data.total)} mã</span>
        <div className="flex gap-2">
          <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /> Trước</Button>
          <Button variant="outline" disabled={page >= list.data.totalPages} onClick={() => setPage(page + 1)}>Sau <ChevronRight className="h-4 w-4" /></Button>
        </div></div>}
    </Card>
    <Dialog open={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.code} — ${detail.name}` : ''}>
      {detail && <dl className="grid grid-cols-2 gap-3 text-sm">
        {[['Mã chuẩn hóa', detail.codeNormalized], ['Chương', `${detail.chapterCode} — ${detail.chapterName}`],
          ['Nhóm', detail.blockCode], ['Mã cha', detail.parentCode ?? '—'], ['Cấp', String(detail.level)],
          ['Loại', detail.isLeaf ? 'Mã chi tiết' : 'Mã nhóm'], ['Nguồn', detail.source || '—'], ['Phiên bản', detail.version || '—']]
          .map(([k, v]) => <div key={k}><dt className="text-[var(--muted-foreground)]">{k}</dt><dd className="font-medium">{v}</dd></div>)}
      </dl>}
      {detail && !detail.isLeaf && <p className="mt-3 rounded bg-amber-50 p-2 text-[13px] text-amber-800 dark:bg-amber-950 dark:text-amber-200">Mã nhóm — khi chẩn đoán chi tiết nên chọn mã con cụ thể hơn.</p>}
      {detailQ.data?.parent && <p className="mt-3 text-sm">Mã cha: <button className="font-mono font-semibold text-[var(--accent-foreground)]" onClick={() => setDetail(detailQ.data.parent)}>{detailQ.data.parent.code}</button> — {detailQ.data.parent.name}</p>}
      {detailQ.data?.children?.length > 0 && <div className="mt-3"><div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Mã con ({detailQ.data.children.length})</div>
        <div className="max-h-48 space-y-1 overflow-auto">{detailQ.data.children.map((c: Icd10Row) =>
          <button key={c.id} onClick={() => setDetail(c)} className="flex w-full gap-2 rounded px-2 py-1 text-left text-sm hover:bg-[var(--muted)]"><span className="font-mono font-semibold">{c.code}</span><span>{c.name}</span></button>)}</div></div>}
      {detailQ.data?.history?.length > 0 && <div className="mt-3"><div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Lịch sử thay đổi</div>
        {detailQ.data.history.map((h: any) => <div key={h.id} className="text-[13px] text-[var(--muted-foreground)]">{new Date(h.createdAt).toLocaleString('vi-VN')} · {h.description} · {h.fullName || h.username}</div>)}</div>}
    </Dialog>
    <Dialog open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Sửa mã ICD10' : 'Thêm mã ICD10'}
      footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setForm(null)}>Hủy</Button>
        <Button disabled={!form?.code.trim() || !form?.name.trim() || saveMut.isPending} onClick={() => form && saveMut.mutate(form)}>Lưu</Button></div>}>
      {form && <div className="space-y-3">
        <label className="block text-sm">Mã ICD10<Input className="mt-1 font-mono" placeholder="VD: J18.9" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></label>
        <label className="block text-sm">Tên bệnh<Input className="mt-1" placeholder="Tên bệnh tiếng Việt" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Đang dùng</label>
        <p className="text-[13px] text-[var(--muted-foreground)]">Chương, nhóm, mã cha và tên không dấu được hệ thống tự suy từ mã.</p>
      </div>}
    </Dialog>
    <Dialog open={!!confirmDel} onClose={() => setConfirmDel(null)} title="Xóa hẳn mã ICD10?"
      footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setConfirmDel(null)}>Hủy</Button>
        <Button variant="danger" disabled={delMut.isPending} onClick={() => confirmDel && delMut.mutate(confirmDel)}>Xóa hẳn</Button></div>}>
      <p className="text-sm">Xóa hẳn <b className="font-mono">{confirmDel?.code}</b> — {confirmDel?.name}? Mã có mã con hoặc đã được dữ liệu khác tham chiếu sẽ bị chặn, khi đó hãy dùng Ngừng dùng để giữ liên kết cũ.</p>
    </Dialog>
    <Dialog open={!!preview} onClose={() => setPreview(null)} title="Xem trước nhập danh mục ICD10" size="lg"
      footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setPreview(null)}>Hủy</Button>
        <Button disabled={importMut.isPending} onClick={() => importMut.mutate()}>Áp dụng nhập</Button></div>}>
      {preview && <div className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-2"><Badge tone="success">Thêm mới {preview.create}</Badge><Badge tone="info">Cập nhật {preview.update}</Badge>
          <Badge tone="muted">Trùng trong file {preview.dupInFile}</Badge><Badge tone="danger">Lỗi {preview.invalid}</Badge><span>Tổng {preview.total} dòng</span></div>
        <div className="max-h-72 overflow-auto"><table className="w-full text-[13px]"><tbody>
          {preview.items.map((it: any) => <tr key={it.row} className="border-b border-[var(--border)]">
            <td className="py-1 pr-2">{it.row}</td><td className="py-1 pr-2 font-mono">{it.codeNormalized ?? it.code}</td>
            <td className="py-1 pr-2">{it.name}</td><td className="py-1">{it.status}</td></tr>)}
        </tbody></table></div>
      </div>}
    </Dialog>
  </>;
}
