'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Pencil, Plus, Search, Upload } from 'lucide-react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AssetSubnav } from '@/components/assets/asset-ui';
import type { RegisterRow } from '@/components/assets/register-editor';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { apiFetch, downloadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useRealtimeInvalidate } from '@/lib/realtime';
import { cn } from '@/lib/utils';

const Editor = dynamic(() => import('@/components/assets/register-editor').then((m) => m.RegisterEditor));
const ImportDialog = dynamic(() => import('@/components/assets/asset-import').then((m) => m.AssetImportDialog));
const overview = [
  'Nhận diện › Mã Nhóm',
  'Nhận diện › Loại máy',
  'Sử dụng › Khoa',
  'Sử dụng › Vị trí cụ thể',
  'Kỹ thuật › RAM',
  'Kỹ thuật › Drive',
  'Kỹ thuật › Serial',
  'Nguồn gốc › Đơn Giá',
];
const groupOf = (p: string) => p.split(' › ')[0];

export default function RegisterPage() {
  useRealtimeInvalidate({ asset: [['asset-register']] });
  const can = useAuth((s) => s.can);
  const [text, setText] = useState('');
  const [q, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [group, setGroup] = useState('');
  const [edit, setEdit] = useState<RegisterRow | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(text.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);
  const fields = useQuery({
    queryKey: ['asset-register', 'columns'],
    queryFn: () => apiFetch<string[]>('/assets/register/columns'),
    staleTime: 300000,
  });
  const list = useQuery({
    queryKey: ['asset-register', 'rows', q, page, size],
    queryFn: () =>
      apiFetch<{ total: number; items: RegisterRow[] }>(
        `/assets/register?q=${encodeURIComponent(q)}&page=${page}&pageSize=${size}`,
      ),
    placeholderData: keepPreviousData,
  });
  const groups = useMemo(() => [...new Set(fields.data?.map(groupOf))], [fields.data]);
  const cols = group ? (fields.data?.filter((p) => groupOf(p) === group) ?? []) : overview;
  const headers = cols.reduce<{ name: string; span: number }[]>((acc, path) => {
    const name = groupOf(path),
      last = acc.at(-1);
    if (last?.name === name) last.span++;
    else acc.push({ name, span: 1 });
    return acc;
  }, []);
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="space-y-4">
      <PageHeader
        title="Sổ thiết bị CNTT"
        breadcrumb={<Link href="/tai-san">Quản lý tài sản</Link>}
        description="Danh sách máy, cấu hình và số liệu kiểm kê theo sổ DSMay."
        actions={
          <>
            {can('asset.export') && (
              <Button
                variant="outline"
                onClick={() =>
                  downloadFile('/assets/register/export?q=' + encodeURIComponent(q), 'so-DSMay.xlsx').catch((e) =>
                    toast.error(e.message),
                  )
                }
              >
                <Download className="size-4" /> Xuất DSMay
              </Button>
            )}
            {can('asset.import') && (
              <Button variant="outline" onClick={() => setImporting(true)}>
                <Upload className="size-4" /> Nhập Excel
              </Button>
            )}
            {can('asset.create') && (
              <Button disabled={!fields.data} onClick={() => setEdit('new')}>
                <Plus className="size-4" /> Thêm thiết bị
              </Button>
            )}
          </>
        }
      />
      <AssetSubnav />
      <section className="overflow-hidden rounded-xl border bg-[var(--card)] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="size-5 text-teal-700" />
            <h2 className="font-semibold">Danh sách máy</h2>
            {list.data && (
              <span className="rounded-md bg-[var(--muted)] px-2 py-0.5 text-xs tabular-nums">
                {total.toLocaleString('vi-VN')}
              </span>
            )}
          </div>
          <div className="flex flex-1 flex-wrap justify-end gap-2">
            <div className="relative min-w-48 sm:w-64">
              <Search className="absolute left-3 top-2.5 size-4 text-[var(--muted-foreground)]" />
              <Input
                aria-label="Tìm thiết bị"
                placeholder="Tìm mã máy, khoa, RAM, serial…"
                className="pl-9"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <Select
              aria-label="Nhóm cột hiển thị"
              className="max-w-64"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            >
              <option value="">Các cột chính</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </Select>
          </div>
        </div>
        {list.isError || fields.isError ? (
          <div role="alert" className="space-y-2 p-8 text-center text-sm">
            <p>{(list.error || fields.error)?.message}</p>
            <Button
              variant="outline"
              onClick={() => {
                list.refetch();
                fields.refetch();
              }}
            >
              Thử lại
            </Button>
          </div>
        ) : list.isLoading ? (
          <p className="p-8 text-center text-sm">Đang tải sổ thiết bị…</p>
        ) : !total ? (
          <div className="space-y-3 px-4 py-14 text-center">
            <FileSpreadsheet className="mx-auto size-8 text-teal-700" />
            <p className="font-medium">{q ? 'Không tìm thấy thiết bị phù hợp' : 'Sổ thiết bị chưa có dữ liệu'}</p>
            {q ? (
              <Button variant="outline" onClick={() => setText('')}>
                Xoá tìm kiếm
              </Button>
            ) : (
              can('asset.import') && (
                <Button variant="outline" onClick={() => setImporting(true)}>
                  Nhập sheet DSMay
                </Button>
              )
            )}
          </div>
        ) : (
          <div className="thin-scroll max-h-[65vh] overflow-auto" aria-busy={list.isFetching}>
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead className="sticky top-0 z-20 text-left">
                <tr>
                  <th
                    scope="col"
                    rowSpan={2}
                    className="sticky left-0 z-10 min-w-48 border-b border-r bg-teal-900 px-4 py-2 text-white"
                  >
                    Thiết bị
                  </th>
                  {headers.map((h) => (
                    <th
                      scope="colgroup"
                      key={h.name}
                      colSpan={h.span}
                      className="border-r border-teal-700 bg-teal-900 px-3 py-2 text-xs font-medium text-white"
                    >
                      {h.name}
                    </th>
                  ))}
                  {can('asset.update') && (
                    <th rowSpan={2} className="bg-[var(--muted)] px-2">
                      <span className="sr-only">Thao tác</span>
                    </th>
                  )}
                </tr>
                <tr>
                  {cols.map((p) => (
                    <th
                      scope="col"
                      key={p}
                      className="min-w-24 border-b border-r bg-[var(--muted)] px-3 py-2 text-xs font-medium"
                    >
                      {p.split(' › ').slice(1).join(' / ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.data?.items.map((r, i) => (
                  <tr key={r.id} className={cn('group', i % 2 && 'bg-[var(--muted)]/30')}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 max-w-60 border-b border-r bg-[var(--card)] px-4 py-2 text-left"
                    >
                      <Link
                        href={`/tai-san/${r.id}`}
                        prefetch={false}
                        className="block truncate font-medium text-teal-700 hover:underline"
                      >
                        {r.name}
                      </Link>
                      <span className="block truncate font-mono text-[10px] font-normal text-[var(--muted-foreground)]">
                        {r.code}
                      </span>
                    </th>
                    {cols.map((p) => (
                      <td key={p} className="min-w-24 max-w-72 border-b px-3 py-2 tabular-nums">
                        {r.cells[p] ?? <span className="text-[var(--muted-foreground)]">—</span>}
                      </td>
                    ))}
                    {can('asset.update') && (
                      <td className="border-b px-2">
                        <Button size="sm" variant="ghost" aria-label={'Sửa ' + r.name} onClick={() => setEdit(r)}>
                          <Pencil className="size-4" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-xs">
          <label className="flex items-center gap-2">
            Dòng mỗi trang
            <Select
              className="h-8 w-20"
              value={size}
              onChange={(e) => {
                setSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {[25, 50, 100].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </label>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1 || text.trim() !== q} onClick={() => setPage(page - 1)}>
              Trước
            </Button>
            <span>
              Trang {page}/{pages}
            </span>
            <Button size="sm" variant="outline" disabled={page >= pages || text.trim() !== q} onClick={() => setPage(page + 1)}>
              Sau
            </Button>
          </div>
        </div>
      </section>
      {importing && <ImportDialog open register onClose={() => setImporting(false)} />}
      {edit && fields.data && (
        <Editor
          row={edit === 'new' ? undefined : edit}
          columns={fields.data}
          onClose={() => setEdit(null)}
          onImport={
            can('asset.import')
              ? () => {
                  setEdit(null);
                  setImporting(true);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
