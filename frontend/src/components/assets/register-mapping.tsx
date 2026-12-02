'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Link2, RefreshCw, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import { type MapEntry, type MappingSummary, VIA_LABEL } from './register-types';

type Kind = 'DEPT' | 'CATEGORY' | 'FUNDING';
type Option = { id: number; label: string };
export interface MappingData {
  total: number;
  linked: number;
  departments: MapEntry[];
  categories: MapEntry[];
  funding: MapEntry[];
  options: Record<Kind, Option[]>;
}
const TITLES: Record<Kind, { title: string; hint: string }> = {
  DEPT: {
    title: 'Khoa trong sổ → khoa đã khai báo',
    hint: 'Chỉ liên kết vào khoa/phòng đã có, không tạo khoa mới. Người dùng thuộc khoa sẽ thấy và sửa được máy của khoa mình.',
  },
  CATEGORY: {
    title: 'Nhóm máy → loại tài sản',
    hint: 'Nhóm chưa khớp sẽ được tạo thành mục con dưới "Máy vi tính, thiết bị CNTT" khi ghi.',
  },
  FUNDING: { title: 'Nguồn kinh phí → nguồn vốn', hint: 'Trên cấp → Ngân sách, BV tự cân đối → Quỹ phát triển sự nghiệp, Tài trợ → Viện trợ.' },
};

export const MAPPING_KEY = ['asset-register', 'mapping'] as const;
export function useMappingOptions(enabled = true) {
  return useQuery({
    queryKey: MAPPING_KEY,
    queryFn: () => apiFetch<MappingData>('/assets/register/mapping'),
    staleTime: 60000,
    enabled,
  });
}

/** Bảng đối chiếu một loại danh mục; đổi lựa chọn là lưu ngay. */
export function MappingTable({
  kind,
  entries,
  options,
  editable,
  onChanged,
  compact,
}: {
  kind: Kind;
  entries: MapEntry[];
  options: Option[];
  editable: boolean;
  onChanged?: () => void;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState('');
  const qc = useQueryClient();
  const set = async (value: string, targetId: number | null) => {
    setBusy(value);
    try {
      await apiFetch('/assets/register/mapping', { method: 'PUT', body: { kind, alias: value, targetId } });
      toast.success(targetId ? `Đã đối chiếu "${value}"` : `Đã bỏ đối chiếu "${value}"`);
      await qc.invalidateQueries({ queryKey: MAPPING_KEY });
      onChanged?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const missing = entries.filter((e) => !e.target).length;
  if (!entries.length) return null;
  return (
    <section className="rounded-xl border bg-[var(--card)]">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Link2 className="size-4 text-teal-700" />
        <h3 className="font-semibold">{TITLES[kind].title}</h3>
        {missing ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">{missing} chưa khớp</span>
        ) : (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">Đã khớp hết</span>
        )}
        {!compact && <p className="basis-full text-xs text-[var(--muted-foreground)]">{TITLES[kind].hint}</p>}
      </header>
      <div className={cn('thin-scroll overflow-auto', compact ? 'max-h-60' : 'max-h-[28rem]')}>
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-[var(--muted)] text-left text-xs">
            <tr>
              <th className="px-3 py-2">Giá trị trong sổ</th>
              <th className="px-3 py-2 text-right">Số máy</th>
              <th className="px-3 py-2">Liên kết với</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.value} className={cn('border-t', !e.target && 'bg-amber-50/50 dark:bg-amber-950/30')}>
                <td className="px-3 py-1.5 font-medium">{e.value}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{e.count}</td>
                <td className="px-3 py-1.5">
                  <div className="flex items-center gap-2">
                    {editable ? (
                      <Select
                        aria-label={'Đối chiếu ' + e.value}
                        className="h-8 min-w-56 flex-1 text-xs"
                        disabled={busy === e.value}
                        value={e.target?.via === 'alias' ? e.target.id : ''}
                        onChange={(x) => set(e.value, x.target.value ? Number(x.target.value) : null)}
                      >
                        <option value="">
                          {e.target ? `Tự động: ${e.target.label}` : e.create ? `Tạo mới ${e.create} khi ghi` : '— Chưa đối chiếu —'}
                        </option>
                        {options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <span className="flex-1 text-xs">{e.target?.label ?? (e.create ? `Tạo mới ${e.create}` : 'Chưa đối chiếu')}</span>
                    )}
                    {e.target ? (
                      <span title={VIA_LABEL[e.target.via]} className="flex shrink-0 items-center gap-1 text-[11px] text-emerald-700">
                        <CheckCircle2 className="size-3.5" />
                        {VIA_LABEL[e.target.via]}
                      </span>
                    ) : (
                      <TriangleAlert className="size-4 shrink-0 text-amber-600" aria-label="Chưa khớp" />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface RelinkResult {
  summary: {
    total: number;
    update: number;
    error: number;
    changes?: Record<string, number>;
  };
  rows?: { line: number; code: string; errors: string[]; warnings?: string[] }[];
}

/** Tab "Đối chiếu danh mục": bảng ánh xạ trên dữ liệu đã nhập + liên kết lại dữ liệu cũ. */
export function RegisterMappingPanel({ canImport }: { canImport: boolean }) {
  const qc = useQueryClient();
  const mapping = useMappingOptions();
  const [preview, setPreview] = useState<RelinkResult | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const r = await apiFetch<RelinkResult>(`/assets/register/relink?dryRun=${dryRun}`, { method: 'POST' });
      if (dryRun) setPreview(r);
      else {
        setPreview(null);
        toast.success(`Đã liên kết lại ${r.summary.update} máy`);
        for (const key of ['asset-register', 'asset', 'assets', 'asset-dashboard']) qc.invalidateQueries({ queryKey: [key] });
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (mapping.isLoading) return <p className="p-8 text-center text-sm">Đang tải bảng đối chiếu…</p>;
  if (mapping.isError || !mapping.data)
    return (
      <div role="alert" className="p-8 text-center text-sm">
        {mapping.error?.message} <Button variant="outline" onClick={() => mapping.refetch()}>Thử lại</Button>
      </div>
    );
  const m = mapping.data;
  const changes = preview?.summary.changes ?? {};
  const changeLabels: Record<string, string> = {
    departments: 'gắn khoa',
    categories: 'gắn loại tài sản',
    locations: 'gắn vị trí',
    originalCost: 'điền nguyên giá',
    status: 'cập nhật trạng thái',
  };
  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-gradient-to-r from-teal-50 to-transparent p-4 dark:from-teal-950">
        <div className="min-w-60 flex-1">
          <h3 className="font-semibold">Liên kết dữ liệu đã nhập</h3>
          <p className="text-sm text-[var(--muted-foreground)]">
            {m.linked}/{m.total} máy đã gắn khoa. Sau khi chọn đối chiếu, bấm liên kết lại để điền khoa, loại, vị trí, nguồn kinh phí,
            nguyên giá còn trống. Không ghi đè dữ liệu đã sửa tay, không đụng tài sản đã có chứng từ hoặc đã chốt khấu hao.
          </p>
        </div>
        {canImport && (
          <Button variant="outline" loading={busy} onClick={() => run(true)}>
            <RefreshCw className="size-4" /> Xem trước liên kết lại
          </Button>
        )}
      </section>
      {preview && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 text-sm dark:border-teal-900 dark:bg-teal-950/40">
          <p className="font-medium">
            Sẽ cập nhật {preview.summary.update}/{preview.summary.total} máy
            {preview.summary.error ? `, ${preview.summary.error} dòng lỗi` : ''}:
          </p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {Object.entries(changes).map(([k, n]) => (
              <li key={k}>
                <b className="tabular-nums">{n}</b> {changeLabels[k] ?? k}
              </li>
            ))}
          </ul>
          {preview.rows?.some((r) => r.errors.length) && (
            <ul className="mt-2 list-disc pl-5 text-red-700">
              {preview.rows.filter((r) => r.errors.length).slice(0, 10).map((r) => (
                <li key={r.code}>
                  {r.code}: {r.errors.join('; ')}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex gap-2">
            <Button className="bg-teal-600 hover:bg-teal-700" disabled={!!preview.summary.error} loading={busy} onClick={() => run(false)}>
              Áp dụng liên kết
            </Button>
            <Button variant="ghost" onClick={() => setPreview(null)}>
              Huỷ
            </Button>
          </div>
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <MappingTable kind="DEPT" entries={m.departments} options={m.options.DEPT} editable={canImport} onChanged={() => setPreview(null)} />
        <div className="space-y-4">
          <MappingTable kind="CATEGORY" entries={m.categories} options={m.options.CATEGORY} editable={canImport} onChanged={() => setPreview(null)} />
          <MappingTable kind="FUNDING" entries={m.funding} options={m.options.FUNDING} editable={canImport} onChanged={() => setPreview(null)} />
        </div>
      </div>
      {!m.total && <p className="p-6 text-center text-sm text-[var(--muted-foreground)]">Chưa có dữ liệu sổ DSMay để đối chiếu.</p>}
    </div>
  );
}

/** Xem trước khi nhập DSMay: mức khớp danh mục, chọn khoa cho giá trị chưa khớp rồi kiểm tra lại. */
export function ImportMappingPreview({
  mapping,
  changes,
  editable,
  onChanged,
}: {
  mapping: MappingSummary;
  changes?: Record<string, number>;
  editable: boolean;
  onChanged: () => void;
}) {
  const opts = useMappingOptions(editable);
  const options = opts.data?.options ?? { DEPT: [], CATEGORY: [], FUNDING: [] };
  const sum = (list: MapEntry[], ok: boolean) => list.filter((e) => !!e.target === ok).reduce((s, e) => s + e.count, 0);
  const deptMissing = mapping.departments.filter((e) => !e.target);
  const chips: [string, string, boolean][] = [
    ['Khoa khớp', `${sum(mapping.departments, true)}/${sum(mapping.departments, true) + sum(mapping.departments, false)} máy`, !deptMissing.length],
    ['Loại tài sản', `${mapping.categories.filter((e) => e.create).length} nhóm sẽ tạo mới`, true],
    ['Vị trí sẽ tạo', `${mapping.locationsToCreate}`, true],
    ['DMMay', mapping.models ? `${mapping.models} mã` : 'không có sheet', true],
  ];
  return (
    <div className="space-y-2 rounded-xl border p-3">
      <div className="flex flex-wrap gap-2 text-xs">
        {chips.map(([l, v, ok]) => (
          <span key={l} className={cn('rounded-lg px-2 py-1', ok ? 'bg-[var(--muted)]' : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200')}>
            {l}: <b className="tabular-nums">{v}</b>
          </span>
        ))}
        {changes &&
          Object.entries(changes).map(([k, n]) =>
            n ? (
              <span key={k} className="rounded-lg bg-teal-50 px-2 py-1 text-teal-800 dark:bg-teal-950 dark:text-teal-200">
                {({ departments: 'Gắn khoa', originalCost: 'Điền nguyên giá', status: 'Đổi trạng thái', categories: 'Gắn loại', locations: 'Gắn vị trí' } as Record<string, string>)[k] ?? k}:{' '}
                <b className="tabular-nums">{n}</b>
              </span>
            ) : null,
          )}
      </div>
      {deptMissing.length > 0 && (
        <MappingTable kind="DEPT" compact entries={deptMissing} options={options.DEPT} editable={editable} onChanged={onChanged} />
      )}
      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-[var(--muted-foreground)]">Xem toàn bộ đối chiếu khoa, loại tài sản, nguồn kinh phí</summary>
        <div className="mt-2 space-y-2">
          <MappingTable kind="DEPT" compact entries={mapping.departments} options={options.DEPT} editable={editable} onChanged={onChanged} />
          <MappingTable kind="CATEGORY" compact entries={mapping.categories} options={options.CATEGORY} editable={editable} onChanged={onChanged} />
          <MappingTable kind="FUNDING" compact entries={mapping.funding} options={options.FUNDING} editable={editable} onChanged={onChanged} />
        </div>
      </details>
    </div>
  );
}
