'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/ui/query-error';
import { Card, EmptyState } from '@/components/ui/card';
import { Label } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { PageLoading } from '@/components/ui/page-loading';
import { Td, Th, Tr } from '@/components/ui/table';
import { TableScrollFrame } from '@/components/ui/table-scroll-frame';
import { apiFetch } from '@/lib/api';
import { formatDate, todayISO } from '@/lib/utils';

interface HistoryRow {
  reportDate: string;
  confirmedName: string;
  total: number;
  entered: number;
  signed: number;
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Lịch sử quân số theo ngày + xu hướng 30 ngày. */
export default function LichSuQuanSoPage() {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(todayISO());
  const history = useQuery({
    queryKey: ['daily-strength-history', from, to],
    queryFn: () => apiFetch<HistoryRow[]>(`/daily-strength/history?from=${from}&to=${to}`),
  });
  const { data, isLoading } = history;
  const max = useMemo(() => Math.max(1, ...(data ?? []).map((r) => r.total)), [data]);

  if (isLoading) return <PageLoading label="Đang tải lịch sử quân số…" />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Lịch sử quân số theo ngày"
        description="Tra cứu tổng quân số, số khoa đã nhập/đã ký và xác nhận của KHTH."
        actions={
          <>
            <div>
              <Label htmlFor="from">Từ ngày</Label>
              <DatePicker id="from" value={from} max={to} onChange={setFrom} className="w-[276px] max-w-full" aria-label="Từ ngày" />
            </div>
            <div>
              <Label htmlFor="to">Đến ngày</Label>
              <DatePicker id="to" value={to} min={from} max={todayISO()} onChange={setTo} className="w-[276px] max-w-full" aria-label="Đến ngày" />
            </div>
          </>
        }
      />
      {history.isError ? <QueryError error={history.error} onRetry={() => void history.refetch()} retrying={history.isFetching} what="lịch sử quân số" /> : null}
      {!data?.length ? (
        <EmptyState title="Chưa có dữ liệu quân số trong khoảng này" description="Hệ thống bắt đầu nhập mới từ ngày chạy chính thức, không nhập bù sổ cũ." />
      ) : (
        <Card>
          <div className="flex h-28 items-end gap-1 overflow-x-auto p-4" aria-label="Xu hướng tổng quân số">
            {[...data].reverse().map((r) => (
              <div key={r.reportDate} className="flex min-w-6 flex-1 flex-col items-center gap-1" title={`${formatDate(r.reportDate)}: ${r.total}`}>
                <div
                  className="w-full rounded-t bg-[var(--primary)]"
                  style={{ height: `${Math.max(4, (r.total / max) * 80)}px` }}
                />
                <span className="text-[10px] text-muted-foreground">{r.reportDate.slice(8)}/{r.reportDate.slice(5, 7)}</span>
              </div>
            ))}
          </div>
          <TableScrollFrame viewportClassName="max-h-[calc(100dvh-16rem)]">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr>
                  <Th>Ngày</Th>
                  <Th>Tổng quân số</Th>
                  <Th>Khoa đã nhập</Th>
                  <Th>Khoa đã ký</Th>
                  <Th>KHTH xác nhận</Th>
                  <Th></Th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <Tr key={r.reportDate}>
                    <Td>{formatDate(r.reportDate)}</Td>
                    <Td className="font-semibold tabular-nums">{r.total}</Td>
                    <Td className="tabular-nums">{r.entered}</Td>
                    <Td className="tabular-nums">{r.signed}</Td>
                    <Td>{r.confirmedName || '—'}</Td>
                    <Td>
                      <Link className="text-[var(--accent-foreground)] underline" href={`/bao-cao/quan-so/tong-hop?date=${r.reportDate}`}>
                        Xem bảng
                      </Link>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </table>
          </TableScrollFrame>
        </Card>
      )}
    </div>
  );
}
