'use client';

import { useQuery } from '@tanstack/react-query';
import { BarChart3, BookOpenCheck, Download, FileSpreadsheet, Link2, ListTree, Package, Plus, Upload } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AssetSubnav } from '@/components/assets/asset-ui';
import type { RegisterRow } from '@/components/assets/register-editor';
import { RegisterSheet, SHEET_KEY } from '@/components/assets/register-sheet';
import { fmtNumber, type SheetData, toNumber } from '@/components/assets/register-types';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import { apiFetch, downloadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useRealtimeInvalidate } from '@/lib/realtime';

const Editor = dynamic(() => import('@/components/assets/register-editor').then((m) => m.RegisterEditor));
const ImportDialog = dynamic(() => import('@/components/assets/asset-import').then((m) => m.AssetImportDialog));
const Summary = dynamic(() => import('@/components/assets/register-summary').then((m) => m.RegisterSummary), {
  loading: () => <p className="p-8 text-center text-sm">Đang tải…</p>,
});
const Mapping = dynamic(() => import('@/components/assets/register-mapping').then((m) => m.RegisterMappingPanel), {
  loading: () => <p className="p-8 text-center text-sm">Đang tải…</p>,
});
const Criteria = dynamic(() => import('@/components/assets/register-criteria').then((m) => m.RegisterCriteria), {
  loading: () => <p className="p-8 text-center text-sm">Đang tải…</p>,
});

interface Model {
  id: number;
  code: string;
  name: string;
  groupName: string;
  unit: string;
  unitPrice: number;
  categoryName: string | null;
}

function Models() {
  const q = useQuery({ queryKey: ['asset-register', 'models'], queryFn: () => apiFetch<Model[]>('/assets/register/models'), staleTime: 300000 });
  if (q.isLoading) return <p className="p-8 text-center text-sm">Đang tải danh mục máy…</p>;
  if (!q.data?.length)
    return (
      <p className="rounded-xl border bg-[var(--card)] p-10 text-center text-sm text-[var(--muted-foreground)]">
        Chưa có danh mục máy. Nhập sổ Excel có sheet DMMay để tạo danh mục (Mã loại → tên máy, nhóm, đơn giá).
      </p>
    );
  return (
    <div className="thin-scroll max-h-[70vh] overflow-auto rounded-xl border bg-[var(--card)] shadow-sm">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-teal-50 text-left text-xs dark:bg-teal-950">
          <tr>
            {['Mã loại', 'Tên máy', 'Nhóm', 'ĐVT', 'Đơn giá', 'Loại tài sản'].map((h) => (
              <th key={h} className="px-3 py-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {q.data.map((m) => (
            <tr key={m.id} className="border-t hover:bg-teal-50/50 dark:hover:bg-teal-950/40">
              <td className="px-3 py-1.5 font-mono text-xs">{m.code}</td>
              <td className="px-3 py-1.5">{m.name}</td>
              <td className="px-3 py-1.5">{m.groupName}</td>
              <td className="px-3 py-1.5">{m.unit}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{m.unitPrice ? fmtNumber(m.unitPrice, true) : '–'}</td>
              <td className="px-3 py-1.5 text-xs text-[var(--muted-foreground)]">{m.categoryName ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function RegisterPage() {
  useRealtimeInvalidate({ asset: [['asset-register']] });
  const can = useAuth((s) => s.can);
  const [tab, setTab] = useState('sheet');
  const [edit, setEdit] = useState<RegisterRow | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const sheet = useQuery({
    queryKey: SHEET_KEY,
    queryFn: () => apiFetch<SheetData>('/assets/register/sheet'),
    staleTime: 30000,
  });
  const data = sheet.data;
  const stats = useMemo(() => {
    if (!data) return null;
    const amount = data.columns.find((c) => c.role === 'AMOUNT')?.path;
    const unlinked = data.rows.filter((r) => !r.departmentId).length;
    return {
      total: data.rows.length,
      amount: amount ? data.rows.reduce((s, r) => s + (toNumber(r.cells[amount]) ?? 0), 0) : 0,
      unlinked,
      mismatch: data.rows.filter((r) => r.mismatch).length,
      depts: new Set(data.rows.map((r) => r.departmentId).filter(Boolean)).size,
    };
  }, [data]);
  const paths = data?.columns.map((c) => c.path);

  const sheetContent = sheet.isError ? (
    <div role="alert" className="space-y-2 rounded-xl border p-8 text-center text-sm">
      <p>{sheet.error.message}</p>
      <Button variant="outline" onClick={() => sheet.refetch()}>
        Thử lại
      </Button>
    </div>
  ) : !data ? (
    <div className="space-y-2 rounded-xl border bg-[var(--card)] p-4">
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className="h-7 animate-pulse rounded bg-[var(--muted)]" style={{ opacity: 1 - i * 0.08 }} />
      ))}
    </div>
  ) : !data.rows.length ? (
    <div className="space-y-3 rounded-xl border bg-[var(--card)] px-4 py-14 text-center">
      <FileSpreadsheet className="mx-auto size-8 text-teal-700" />
      <p className="font-medium">Sổ thiết bị chưa có dữ liệu</p>
      {can('asset.import') && (
        <Button variant="outline" onClick={() => setImporting(true)}>
          Nhập sổ Excel (sheet DSMay)
        </Button>
      )}
    </div>
  ) : (
    <RegisterSheet data={data} canEdit={can('asset.update')} onEditRow={(r) => setEdit(r)} />
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Sổ thiết bị CNTT"
        breadcrumb={<Link href="/tai-san">Quản lý tài sản</Link>}
        description="Phụ lục 1.18 — danh sách máy, cấu hình và kiểm kê theo đúng bố cục sổ DSMay, liên kết với khoa và hồ sơ tài sản."
        actions={
          <>
            {can('asset.export') && (
              <Button
                variant="outline"
                onClick={() => downloadFile('/assets/register/export', 'so-DSMay.xlsx').catch((e) => toast.error(e.message))}
              >
                <Download className="size-4" /> Xuất Excel
              </Button>
            )}
            {can('asset.import') && (
              <Button variant="outline" onClick={() => setImporting(true)}>
                <Upload className="size-4" /> Nhập Excel
              </Button>
            )}
            {can('asset.create') && (
              <Button disabled={!paths} onClick={() => setEdit('new')}>
                <Plus className="size-4" /> Thêm thiết bị
              </Button>
            )}
          </>
        }
      />
      <AssetSubnav />
      {stats && stats.total > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ['Tổng số máy', stats.total.toLocaleString('vi-VN'), `${stats.depts} khoa/phòng`],
            ['Giá trị thực tế', fmtNumber(stats.amount, true) + ' đ', 'Theo cột Thành tiền'],
            ['Chưa gắn khoa', stats.unlinked.toLocaleString('vi-VN'), stats.unlinked ? 'Xem tab Đối chiếu danh mục' : 'Đã liên kết đủ'],
            ['Sai phân cấp chất lượng', stats.mismatch.toLocaleString('vi-VN'), 'SL thực tế ≠ tổng cấp 1–5'],
          ].map(([label, value, hint], i) => (
            <button
              type="button"
              key={label}
              onClick={() => i === 2 && stats.unlinked && setTab('mapping')}
              className="rounded-xl border bg-[var(--card)] p-3 text-left shadow-sm transition-colors hover:border-teal-300"
            >
              <div className="text-xs text-[var(--muted-foreground)]">{label}</div>
              <div className={`text-xl font-bold tabular-nums ${i >= 2 && value !== '0' ? 'text-amber-700' : ''}`}>{value}</div>
              <div className="text-[11px] text-[var(--muted-foreground)]">{hint}</div>
            </button>
          ))}
        </div>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: 'sheet', label: 'Sổ DSMay', icon: <FileSpreadsheet className="size-4" />, content: sheetContent },
          {
            key: 'summary',
            label: 'Tổng hợp KK_THTB',
            icon: <BarChart3 className="size-4" />,
            content: <Summary rows={data?.rows ?? []} canExport={can('asset.export')} />,
          },
          {
            key: 'mapping',
            label: 'Đối chiếu danh mục',
            icon: <Link2 className="size-4" />,
            badge: stats?.unlinked ? (
              <span className="rounded-full bg-amber-100 px-1.5 text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-200">{stats.unlinked}</span>
            ) : null,
            content: <Mapping canImport={can('asset.import')} />,
          },
          { key: 'models', label: 'Danh mục máy (DMMay)', icon: <Package className="size-4" />, content: <Models /> },
          {
            key: 'criteria',
            label: 'Tiêu chí',
            icon: <ListTree className="size-4" />,
            content: data ? <Criteria columns={data.columns} editable={can('asset.update')} /> : null,
          },
        ]}
      />
      <p className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
        <BookOpenCheck className="size-3.5" /> Tệp xuất giữ bố cục sổ gốc (tiêu đề 3 tầng, hàng ký hiệu cột, công thức SL thực tế/Thành tiền) kèm các
        sheet KK_THTB, DMMay, dskhoa, DS thanh lý; có thể sửa trong Excel rồi nhập lại.
      </p>
      {importing && <ImportDialog open register onClose={() => setImporting(false)} />}
      {edit && paths && (
        <Editor
          row={edit === 'new' ? undefined : edit}
          columns={paths}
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
