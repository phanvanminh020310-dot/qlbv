'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { apiFetch, downloadFile } from '@/lib/api';
import { fmtNumber, type SheetRow } from './register-types';

type Totals = Record<'open' | 'inc' | 'dec' | 'book' | 'actual' | 'amount' | 'surplus' | 'short' | 'q1' | 'q2' | 'q3' | 'q4' | 'q5', number>;
interface Summary {
  periods: { open: string; actual: string };
  sections: { group: string; totals: Totals; items: { code: string; name: string; unit: string; price: number; totals: Totals }[] }[];
  total: Totals;
  rows: number;
}
const KEYS: (keyof Totals)[] = ['open', 'inc', 'dec', 'book', 'actual', 'amount', 'surplus', 'short', 'q1', 'q2', 'q3', 'q4', 'q5'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI'];

/** Tab "Tổng hợp KK_THTB": cộng theo Mã nhóm (DMMay) như sheet KK_THTB, lọc theo khoa. */
export function RegisterSummary({ rows, canExport }: { rows: SheetRow[]; canExport: boolean }) {
  const [dept, setDept] = useState('');
  const [hideEmpty, setHideEmpty] = useState(true);
  const depts = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of rows) if (r.departmentId && r.departmentName) m.set(r.departmentId, r.departmentName);
    return [...m].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  }, [rows]);
  const q = useQuery({
    queryKey: ['asset-register', 'summary', dept],
    queryFn: () => apiFetch<Summary>('/assets/register/summary' + (dept ? '?departmentId=' + dept : '')),
    placeholderData: keepPreviousData,
  });
  const s = q.data;
  const cell = (n: number, money = false) => (n ? fmtNumber(n, money) : <span className="text-[var(--muted-foreground)]">–</span>);
  return (
    <div className="rounded-xl border bg-[var(--card)] shadow-sm">
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <h3 className="mr-auto font-semibold">Tổng hợp kiểm kê trang thiết bị CNTT</h3>
        <Select aria-label="Lọc khoa" className="w-auto min-w-56" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">Toàn bệnh viện</option>
          {depts.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" className="accent-teal-600" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} /> Ẩn mã không có máy
        </label>
        {canExport && (
          <Button
            variant="outline"
            onClick={() =>
              downloadFile('/assets/register/export' + (dept ? '?departmentId=' + dept : ''), 'so-DSMay.xlsx').catch((e) => toast.error(e.message))
            }
          >
            <Download className="size-4" /> Xuất Excel (DSMay + KK_THTB)
          </Button>
        )}
      </div>
      {q.isError ? (
        <p role="alert" className="p-8 text-center text-sm">
          {q.error.message}
        </p>
      ) : !s ? (
        <p className="p-8 text-center text-sm">Đang tổng hợp…</p>
      ) : (
        <div className="thin-scroll max-h-[70vh] overflow-auto" aria-busy={q.isFetching}>
          <table className="w-full min-w-[1100px] border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 bg-teal-50 text-center text-[11px] font-semibold text-teal-950 dark:bg-teal-950 dark:text-teal-50">
              <tr>
                {['TT', 'Mã số', 'Danh mục', 'ĐVT', 'Đơn giá'].map((h) => (
                  <th key={h} rowSpan={3} className="border-b border-r px-2 py-1">
                    {h}
                  </th>
                ))}
                <th rowSpan={3} className="border-b border-r px-2">
                  {s.periods.open || 'SL KK đầu kỳ'}
                </th>
                <th colSpan={2} className="border-b border-r px-2">
                  Số lượng tăng giảm
                </th>
                <th colSpan={3} className="border-b border-r px-2">
                  {s.periods.actual || 'Số lượng KK'}
                </th>
                <th colSpan={2} className="border-b border-r px-2">
                  Chênh lệch
                </th>
                <th colSpan={5} className="border-b px-2">
                  Phân cấp chất lượng
                </th>
              </tr>
              <tr>
                <th rowSpan={2} className="border-b border-r px-2">Tăng</th>
                <th rowSpan={2} className="border-b border-r px-2">Giảm</th>
                <th rowSpan={2} className="border-b border-r px-2">SL sổ sách</th>
                <th colSpan={2} className="border-b border-r px-2">Thực tế kiểm kê</th>
                <th rowSpan={2} className="border-b border-r px-2">Thừa</th>
                <th rowSpan={2} className="border-b border-r px-2">Thiếu</th>
                {[1, 2, 3, 4, 5].map((i) => (
                  <th key={i} rowSpan={2} className="border-b border-r px-2">
                    {i}
                  </th>
                ))}
              </tr>
              <tr>
                <th className="border-b border-r px-2">SL thực tế</th>
                <th className="border-b border-r px-2">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {s.sections.map((sec, si) => {
                const items = hideEmpty ? sec.items.filter((i) => i.totals.open || i.totals.actual || i.totals.inc || i.totals.dec) : sec.items;
                if (!items.length && hideEmpty) return null;
                return (
                  <Fragment key={sec.group}>
                    <tr className="bg-slate-100 font-semibold dark:bg-slate-800">
                      <td className="border-b border-r px-2 py-1.5 text-center">{ROMAN[si] ?? si + 1}</td>
                      <td className="border-b border-r" />
                      <td className="border-b border-r px-2">{sec.group}</td>
                      <td className="border-b border-r" />
                      <td className="border-b border-r" />
                      {KEYS.map((k) => (
                        <td key={k} className="border-b border-r px-2 text-right tabular-nums">
                          {cell(sec.totals[k], k === 'amount')}
                        </td>
                      ))}
                    </tr>
                    {items.map((it, i) => (
                      <tr key={it.code} className="hover:bg-teal-50/60 dark:hover:bg-teal-950/50">
                        <td className="border-b border-r px-2 py-1 text-center tabular-nums">{i + 1}</td>
                        <td className="border-b border-r px-2 font-mono text-xs">{it.code}</td>
                        <td className="max-w-80 truncate border-b border-r px-2" title={it.name}>
                          {it.name}
                        </td>
                        <td className="border-b border-r px-2 text-center">{it.unit}</td>
                        <td className="border-b border-r px-2 text-right tabular-nums">{cell(it.price, true)}</td>
                        {KEYS.map((k) => (
                          <td key={k} className="border-b border-r px-2 text-right tabular-nums">
                            {cell(it.totals[k], k === 'amount')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 bg-teal-50 font-semibold dark:bg-teal-950">
              <tr>
                <td colSpan={5} className="border-t-2 border-teal-700 px-2 py-2 text-right">
                  Tổng cộng ({s.rows.toLocaleString('vi-VN')} dòng sổ)
                </td>
                {KEYS.map((k) => (
                  <td key={k} className="border-t-2 border-teal-700 px-2 text-right tabular-nums">
                    {cell(s.total[k], k === 'amount')}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
