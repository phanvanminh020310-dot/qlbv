'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, Pencil, Unlock } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader, StatCard } from '@/components/shared/page-header';
import { PrintButton, screenPrintOption } from '@/components/printing/print-button';
import { Badge, Card, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { PageLoading } from '@/components/ui/page-loading';
import { TableScrollFrame } from '@/components/ui/table-scroll-frame';
import { apiFetch, downloadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { DayStrength } from '@/lib/quan-so';
import { cn, todayISO } from '@/lib/utils';

/** Bảng tổng hợp quân số toàn viện — ma trận như sổ giấy, cột Cộng tự tính. */
export default function TongHopQuanSoPage() {
  const can = useAuth((s) => s.can);
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('date');
      if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) return q;
    }
    return todayISO();
  });
  const [unlockDept, setUnlockDept] = useState<string>('');
  const [unlockReason, setUnlockReason] = useState('');

  const { data: day, isLoading } = useQuery({
    queryKey: ['daily-strength-day', date],
    queryFn: () => apiFetch<DayStrength>(`/daily-strength/days/${date}`),
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['daily-strength-day', date] });
  const unlockMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/daily-strength/days/${date}/unlock`, {
        method: 'POST',
        body: { departmentId: unlockDept ? Number(unlockDept) : null, reason: unlockReason.trim() },
      }),
    onSuccess: () => {
      toast.success('Đã mở khóa tạm đến cuối ngày hôm nay');
      setUnlockReason('');
      invalidate();
    },
    onError: (err) => toast.error((err as Error).message),
  });
  const confirmMutation = useMutation({
    mutationFn: () => apiFetch(`/daily-strength/days/${date}/confirm`, { method: 'POST', body: {} }),
    onSuccess: () => {
      toast.success('KHTH đã xác nhận tổng hợp ngày');
      invalidate();
    },
    onError: (err) => toast.error((err as Error).message),
  });

  if (isLoading) return <PageLoading label="Đang tải bảng tổng hợp quân số…" />;
  if (!day) return <EmptyState title="Không tải được dữ liệu" />;

  const cellNames = (deptId: number, code: string) => {
    const dept = day.departments.find((d) => d.departmentId === deptId);
    const list = (dept?.absences ?? []).filter((a) => a.category === code);
    if (!list.length) return '';
    return list.map((a) => (a.detailReason ? `${a.personName} (${a.detailReason})` : a.personName)).join(', ');
  };

  return (
    <div className="space-y-4">
      <style>{`@media print { @page { size: A3 landscape; margin: 8mm; } body * { visibility: hidden; } #quan-so-print, #quan-so-print * { visibility: visible; } #quan-so-print { position: absolute; inset: 0; } }`}</style>
      <PageHeader
        title="Bảng tổng hợp quân số toàn viện"
        description={
          day.locked
            ? 'Ngày đã qua — tự khóa. Điều phối mở khóa tạm hoặc KHTH sửa trực tiếp có lý do.'
            : 'Đang mở nhập trong ngày; qua ngày hôm sau tự khóa.'
        }
        actions={
          <>
            <DatePicker value={date} max={day.today} onChange={setDate} className="w-[276px] max-w-full" aria-label="Ngày tổng hợp" />
            {can('daily-strength.export') && (
              <>
                <Button
                  variant="outline"
                  onClick={() =>
                    downloadFile(`/daily-strength/days/${date}/export.xlsx`, `Tong-hop-quan-so-${date}.xlsx`).catch((e) =>
                      toast.error((e as Error).message),
                    )
                  }
                >
                  <Download className="h-4 w-4" /> Xuất Excel
                </Button>
                <PrintButton
                  docType="BAO_CAO_KHOA"
                  moduleCode="REPORT"
                  label="In A3 ngang"
                  title="Tổng hợp quân số hằng ngày"
                  size="default"
                  variant="outline"
                  params={{ ngay: date }}
                  systemOptions={[screenPrintOption('In bảng quân số đang xem (A3 ngang)')]}
                />
              </>
            )}
            {can('daily-strength.day.confirm') && (
              <Button disabled={confirmMutation.isPending} onClick={() => confirmMutation.mutate()}>
                <CheckCircle2 className="h-4 w-4" /> KHTH xác nhận ngày
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Tổng quân số" value={day.totals.total} hint={`${day.totals.entered}/${day.totals.departmentCount} khoa đã nhập`} />
        <StatCard label="Quân số có mặt (tự tính)" value={day.totals.present} hint="Chỉ hiện trên màn hình" />
        <StatCard label="Đã ký" value={`${day.totals.signed}/${day.totals.departmentCount}`} hint="khoa/phòng" />
        <StatCard
          label="KHTH xác nhận"
          value={day.confirmedAt ? 'Đã xác nhận' : 'Chưa'}
          hint={day.confirmedName || '—'}
        />
      </div>

      {can('daily-strength.day.unlock') && day.locked && (
        <Card>
          <div className="flex flex-wrap items-end gap-2 p-4">
            <div>
              <Label htmlFor="unlock-dept">Mở khóa tạm cho</Label>
              <Select id="unlock-dept" value={unlockDept} onChange={(e) => setUnlockDept(e.target.value)} className="w-56">
                <option value="">Toàn viện</option>
                {day.departments.map((d) => (
                  <option key={d.departmentId} value={d.departmentId}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-64 flex-1">
              <Label htmlFor="unlock-reason">Lý do mở khóa (bắt buộc)</Label>
              <Input id="unlock-reason" value={unlockReason} onChange={(e) => setUnlockReason(e.target.value)} />
            </div>
            <Button disabled={!unlockReason.trim() || unlockMutation.isPending} onClick={() => unlockMutation.mutate()}>
              <Unlock className="h-4 w-4" /> Mở khóa đến cuối ngày
            </Button>
          </div>
        </Card>
      )}

      <Card>
        <TableScrollFrame id="quan-so-print" viewportClassName="max-h-[calc(100dvh-15rem)]">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-[var(--bg-surface-secondary)]">
                <th className="sticky left-0 z-10 min-w-36 border bg-[var(--bg-surface-secondary)] px-3 py-2 text-left font-semibold">
                  Nội dung
                </th>
                {day.departments.map((d) => (
                  <th key={d.departmentId} className="min-w-28 border px-2 py-2 text-center font-semibold" title={d.name}>
                    {d.label}
                    <div className="mt-0.5">
                      <Badge tone={d.status === 'DA_KY' ? 'success' : d.status === 'DA_NHAP' ? 'warning' : 'danger'}>
                        {d.status === 'DA_KY' ? 'Đã ký' : d.status === 'DA_NHAP' ? 'Đã nhập' : 'Chưa nhập'}
                      </Badge>
                    </div>
                    {can('daily-strength.summary.edit') ? (
                      <Link
                        href={`/bao-cao/quan-so/nhap?date=${date}&departmentId=${d.departmentId}`}
                        className="mt-1 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-foreground)] hover:bg-[var(--muted)] print:hidden"
                        title={`Sửa trực tiếp quân số ${d.name} ngày ${date} (KHTH/KHTB, ghi lý do khi ngày đã khóa)`}
                      >
                        <Pencil className="h-3 w-3" /> Sửa
                      </Link>
                    ) : null}
                  </th>
                ))}
                <th className="min-w-16 border px-2 py-2 text-center font-semibold">Cộng</th>
              </tr>
            </thead>
            <tbody>
              <tr className="font-semibold">
                <td className="sticky left-0 border bg-[var(--card)] px-3 py-1.5">Tổng quân số</td>
                {day.departments.map((d) => (
                  <td key={d.departmentId} className="border px-2 py-1.5 text-center tabular-nums">{d.total || ''}</td>
                ))}
                <td className="border px-2 py-1.5 text-center tabular-nums">{day.totals.total}</td>
              </tr>
              {day.employeeTypes.map((t) => (
                <tr key={t.id}>
                  <td className="sticky left-0 border bg-[var(--card)] px-3 py-1.5 pl-5">{t.name}</td>
                  {day.departments.map((d) => (
                    <td key={d.departmentId} className="border px-2 py-1.5 text-center tabular-nums">
                      {d.types.find((x) => x.employeeTypeId === t.id)?.quantity ?? ''}
                    </td>
                  ))}
                  <td className="border px-2 py-1.5 text-center font-medium tabular-nums">
                    {day.totals.byType.find((x) => x.employeeTypeId === t.id)?.quantity ?? 0}
                  </td>
                </tr>
              ))}
              <tr className="bg-[var(--primary-lt)] font-medium">
                <td className="sticky left-0 border bg-[var(--primary-lt)] px-3 py-1.5">Quân số có mặt (tự tính)</td>
                {day.departments.map((d) => (
                  <td key={d.departmentId} className="border px-2 py-1.5 text-center tabular-nums">{d.status === 'CHUA_NHAP' ? '' : d.present}</td>
                ))}
                <td className="border px-2 py-1.5 text-center tabular-nums">{day.totals.present}</td>
              </tr>
              {day.categories.map((c) => (
                <tr key={c.code}>
                  <td className="sticky left-0 border bg-[var(--card)] px-3 py-1.5">{c.label}</td>
                  {day.departments.map((d) => (
                    <td key={d.departmentId} className="border px-2 py-1.5 align-top text-[11.5px]">
                      {cellNames(d.departmentId, c.code)}
                    </td>
                  ))}
                  <td className="border px-2 py-1.5 text-center font-medium tabular-nums">
                    {day.totals.byCategory.find((x) => x.code === c.code)?.count ?? 0}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="sticky left-0 border bg-[var(--card)] px-3 py-1.5 font-medium">Ký tên</td>
                {day.departments.map((d) => (
                  <td
                    key={d.departmentId}
                    className={cn(
                      'border px-2 py-1.5 text-center text-[11.5px]',
                      d.status === 'CHUA_NHAP' && 'bg-red-50 dark:bg-red-500/10',
                      d.status === 'DA_NHAP' && 'bg-amber-50 dark:bg-amber-500/10',
                    )}
                  >
                    {d.signedAt ? `✓ ${d.signedName}` : d.changedAfterSign ? 'Đã sửa sau ký' : '—'}
                  </td>
                ))}
                <td className="border px-2 py-1.5 text-center font-medium">
                  {day.totals.signed}/{day.totals.departmentCount}
                </td>
              </tr>
            </tbody>
          </table>
        </TableScrollFrame>
      </Card>
      <p className="text-xs text-muted-foreground">
        Dòng quân số có mặt chỉ hiện trên màn hình, không in/xuất vào mẫu giống sổ. Bản in A3 ngang và Excel giữ bố cục sổ giấy.
      </p>
    </div>
  );
}
