'use client';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { TableScrollFrame } from '@/components/ui/table-scroll-frame';
import { apiFetch, downloadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatNumber } from '@/lib/utils';

interface Icd10Row { id: number; code: string; codeNormalized: string; name: string; chapterCode: string; chapterName: string; blockCode: string; parentCode: string | null; level: number; isLeaf: boolean; active: boolean; source: string; version: string; }
interface Page { items: Icd10Row[]; total: number; page: number; pageSize: number; totalPages: number; }

export default function MaIcd10Page() {
  const can = useAuth((s) => s.can);
  const [q, setQ] = useState(''); const [debounced, setDebounced] = useState('');
  const [chapter, setChapter] = useState(''); const [active, setActive] = useState('true');
  const [page, setPage] = useState(1); const [sortBy, setSortBy] = useState('code');
  const [detail, setDetail] = useState<Icd10Row | null>(null);
  useEffect(() => { const t = setTimeout(() => { setDebounced(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const chapters = useQuery({ queryKey: ['icd10-chapters'], queryFn: () => apiFetch<any[]>('/icd10-codes/chapters') });
  const params = new URLSearchParams({ page: String(page), pageSize: '50', sortBy });
  if (debounced) params.set('q', debounced);
  if (chapter) params.set('chapter', chapter);
  if (active) params.set('active', active);
  const list = useQuery({ queryKey: ['icd10', params.toString()], queryFn: () => apiFetch<Page>(`/icd10-codes?${params}`) });
  const totalAll = (chapters.data ?? []).reduce((s, c) => s + Number(c.total), 0);
  return <>
    <PageHeader title="Mã ICD10" description="Danh mục BHYT — mã bệnh ICD10 phục vụ tra cứu và liên kết dữ liệu khám chữa bệnh."
      actions={can('bhyt.icd10.export') ? <Button variant="outline" onClick={() => downloadFile('/icd10-codes/export', 'danh-muc-icd10.xlsx')}><Download className="h-4 w-4" /> Xuất Excel</Button> : undefined} />
    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      <Card><div className="p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Tổng số mã</div><div className="mt-1 text-2xl font-semibold">{formatNumber(totalAll)}</div></div></Card>
      <Card><div className="p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Chương bệnh</div><div className="mt-1 text-2xl font-semibold">{chapters.data?.length ?? '—'}</div></div></Card>
      <Card><div className="p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Kết quả đang lọc</div><div className="mt-1 text-2xl font-semibold">{list.data ? formatNumber(list.data.total) : '—'}</div></div></Card>
    </div>
    <Card>
      <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-3">
        <div className="relative min-w-56 flex-1"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-[var(--muted-foreground)]" />
          <Input className="pl-8" placeholder="Tìm theo mã (A00, J18…) hoặc tên bệnh không dấu…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select className="w-64" value={chapter} onChange={(e) => { setChapter(e.target.value); setPage(1); }}>
          <option value="">Tất cả chương</option>
          {(chapters.data ?? []).map((c) => <option key={c.chapterCode} value={c.chapterCode}>Chương {c.chapterCode} — {c.chapterName} ({formatNumber(c.total)})</option>)}
        </Select>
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
            <th className="px-4 py-2.5 w-32">Mã ICD10</th><th className="px-4 py-2.5">Tên bệnh</th>
            <th className="px-4 py-2.5 w-28">Chương</th><th className="px-4 py-2.5 w-28">Nhóm</th>
            <th className="px-4 py-2.5 w-28">Cấp</th><th className="px-4 py-2.5 w-28">Trạng thái</th></tr></thead>
          <tbody>{list.data.items.map((r) => <tr key={r.id} onClick={() => setDetail(r)}
            className="cursor-pointer border-b border-[var(--border)] hover:bg-[var(--muted)]/50">
            <td className="px-4 py-2 font-mono text-[13px] font-semibold text-[var(--accent-foreground)]">{r.code}</td>
            <td className="px-4 py-2" style={{ paddingLeft: `${16 + (r.level - 1) * 14}px` }}>{r.name}</td>
            <td className="px-4 py-2">{r.chapterCode}</td><td className="px-4 py-2 font-mono text-xs">{r.blockCode}</td>
            <td className="px-4 py-2">{r.isLeaf ? <Badge tone="info">Mã chi tiết</Badge> : <Badge tone="muted">Mã nhóm</Badge>}</td>
            <td className="px-4 py-2">{r.active ? <Badge tone="success">Đang dùng</Badge> : <Badge tone="muted">Ngừng</Badge>}</td></tr>)}</tbody>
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
    </Dialog>
  </>;
}
