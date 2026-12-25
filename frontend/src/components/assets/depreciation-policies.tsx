'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, CopyPlus, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Pill } from '@/components/assets/asset-ui';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { QueryError } from '@/components/ui/query-error';
import { apiFetch } from '@/lib/api';
import { money, useAssetBooks } from '@/lib/assets';
import { cn } from '@/lib/utils';

interface Rule { id?: number; name: string; lifeYears: number; annualRate: number; keywords: string[]; categoryIds: number[]; noThreshold: boolean; useAssetLife: boolean; isDefault: boolean }
interface CategoryMatch { id: number; code: string; name: string; bookId: number | null; count: number; ruleId: number | null; source: 'CATEGORY' | 'KEYWORD' | 'DEFAULT' }
interface Policy {
  id: number; code: string; name: string; legalBasis: string; effectiveYear: number; bookIds: number[]; thresholdCost: number; firstYearRule: 'FULL' | 'MONTHLY';
  useAssetRate: boolean; spreadRemaining: boolean; active: boolean; note: string; usedLines: number; rules: Rule[]; categories: CategoryMatch[];
}
type Draft = Omit<Policy, 'id' | 'usedLines'> & { id?: number };

const SOURCE = { CATEGORY: { label: 'Đã gán', color: '#2fb344' }, KEYWORD: { label: 'Theo tên', color: '#066fd1' }, DEFAULT: { label: 'Nhóm mặc định', color: '#f59f00' } } as const;
const check = 'size-4 accent-[var(--primary)]';

/** Quy định hao mòn theo thời kỳ: thông tư mới = tạo bản mới, đặt năm áp dụng; các kỳ đã chốt không đổi */
export function DepreciationPolicies({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['depr-policies'], queryFn: () => apiFetch<Policy[]>('/asset-depreciation/policies') });
  const books = useAssetBooks();
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [del, setDel] = useState<Policy | null>(null);

  const done = (message: string) => {
    toast.success(message);
    for (const key of ['depr-policies', 'depr-preview', 'asset']) void qc.invalidateQueries({ queryKey: [key] });
  };
  const save = useMutation({
    mutationFn: ({ categories: _c, id, ...body }: Draft) => apiFetch(id ? `/asset-depreciation/policies/${id}` : '/asset-depreciation/policies', { method: id ? 'PUT' : 'POST', body }),
    onSuccess: () => { setDraft(null); done('Đã lưu quy định hao mòn'); },
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/asset-depreciation/policies/${id}`, { method: 'DELETE' }),
    onSuccess: () => { setDel(null); done('Đã xoá quy định'); },
    onError: (e) => toast.error((e as Error).message),
  });

  const copyOf = (p: Policy): Draft => {
    const { id: _id, usedLines: _u, ...rest } = p;
    return { ...rest, code: '', name: '', legalBasis: '', effectiveYear: new Date().getFullYear() + 1 };
  };
  const setD = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setRule = (i: number, patch: Partial<Rule>) => setDraft((d) => (d ? { ...d, rules: d.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) } : d));
  const assign = (categoryId: number, ruleIndex: number) =>
    setDraft((d) => (d ? { ...d, rules: d.rules.map((r, j) => ({ ...r, categoryIds: j === ruleIndex ? [...r.categoryIds.filter((c) => c !== categoryId), categoryId] : r.categoryIds.filter((c) => c !== categoryId) })) } : d));

  if (q.isLoading) return <Skeleton className="h-32" />;
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <div className="text-sm font-semibold">Quy định hao mòn đang áp dụng</div>
          <div className="text-xs text-[var(--muted-foreground)]">Mỗi năm tính theo quy định có hiệu lực của năm đó. Có thông tư mới thì tạo bản mới, các kỳ đã chốt không thay đổi.</div>
        </div>
      </div>
      <ul>
        {(q.data ?? []).map((p) => {
          const isOpen = open === p.id;
          return (
            <li key={p.id} className="border-b last:border-0">
              <div className="flex flex-wrap items-center gap-2 px-4 py-3">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.id)}>
                  <ChevronDown className={cn('size-4 shrink-0 transition-transform', !isOpen && '-rotate-90')} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{p.name}</span>
                    <span className="block text-xs text-[var(--muted-foreground)]">
                      {p.effectiveYear <= 1900 ? 'Áp dụng cho các năm cũ' : `Áp dụng từ năm ${p.effectiveYear}`}
                      {p.useAssetRate ? ' · theo thời gian ghi trên từng hồ sơ' : ` · ${p.rules.length} nhóm tài sản`}
                      {p.thresholdCost > 0 ? ` · nguyên giá từ ${money(p.thresholdCost)} đ` : ''}
                      {p.bookIds.length ? ` · riêng sổ ${p.bookIds.map((id) => books.data?.find((b) => b.id === id)?.shortName || books.data?.find((b) => b.id === id)?.name || id).join(', ')}` : ''}
                    </span>
                  </span>
                </button>
                {!p.active ? <Pill color="#626d7d">Ngừng dùng</Pill> : null}
                {p.usedLines ? <span className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]" title="Đã dùng để chốt sổ nên không sửa được"><Lock className="size-3.5" /> Đã dùng chốt sổ</span> : null}
                {canEdit ? (
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => setDraft(copyOf(p))}><CopyPlus className="size-4" /> Tạo bản mới</Button>
                    {!p.usedLines ? (
                      <>
                        <Button size="sm" variant="ghost" title="Sửa quy định" aria-label={`Sửa ${p.name}`} onClick={() => setDraft({ ...p })}><Pencil className="size-4" /></Button>
                        <Button size="sm" variant="ghost" className="text-red-600" title="Xoá quy định" aria-label={`Xoá ${p.name}`} onClick={() => setDel(p)}><Trash2 className="size-4" /></Button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {isOpen ? (
                <div className="space-y-3 bg-[var(--muted)]/40 px-4 py-3 text-sm">
                  {p.legalBasis ? <p className="text-xs"><b>Căn cứ:</b> {p.legalBasis}</p> : null}
                  {p.note ? <p className="text-xs text-[var(--muted-foreground)]">{p.note}</p> : null}
                  {!p.useAssetRate ? (
                    <div className="grid gap-3 lg:grid-cols-2">
                      <div className="overflow-x-auto rounded-md border bg-[var(--card)]">
                        <table className="w-full text-xs">
                          <thead className="bg-[var(--muted)] text-left"><tr><th className="p-2">Nhóm tài sản</th><th className="p-2 text-right">Số năm</th><th className="p-2 text-right">%/năm</th></tr></thead>
                          <tbody>{p.rules.map((r) => (
                            <tr key={r.id} className="border-t"><td className="p-2">{r.name}{r.isDefault ? <span className="text-[var(--muted-foreground)]"> (mặc định)</span> : null}</td><td className="p-2 text-right tabular-nums">{r.useAssetLife ? 'theo hồ sơ' : r.lifeYears}</td><td className="p-2 text-right tabular-nums">{r.useAssetLife ? '' : r.annualRate}</td></tr>
                          ))}</tbody>
                        </table>
                      </div>
                      <div className="thin-scroll max-h-96 overflow-auto rounded-md border bg-[var(--card)]">
                        <table className="w-full text-xs">
                          <thead className="sticky top-0 bg-[var(--muted)] text-left"><tr><th className="p-2">Loại tài sản của bệnh viện</th><th className="p-2">Đang tính theo nhóm</th></tr></thead>
                          <tbody>{p.categories.filter((c) => c.count > 0).map((c) => (
                            <tr key={c.id} className="border-t"><td className="p-2">{c.name} <span className="text-[var(--muted-foreground)]">({c.count})</span></td><td className="p-2">{p.rules.find((r) => r.id === c.ruleId)?.name ?? '—'} <Pill color={SOURCE[c.source].color}>{SOURCE[c.source].label}</Pill></td></tr>
                          ))}</tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <Dialog
        open={!!draft} onClose={() => setDraft(null)} size="xl" title={draft?.id ? `Sửa ${draft.name}` : 'Quy định hao mòn mới'}
        footer={<><Button variant="outline" onClick={() => setDraft(null)}>Huỷ</Button><Button loading={save.isPending} onClick={() => draft && save.mutate(draft)}>Lưu quy định</Button></>}
      >
        {draft ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs font-medium">Mã<Input value={draft.code} placeholder="VD: TT-2028" onChange={(e) => setD({ code: e.target.value })} /></label>
              <label className="space-y-1 text-xs font-medium sm:col-span-2">Tên quy định<Input value={draft.name} placeholder="VD: Thông tư …/2028/TT-BTC" onChange={(e) => setD({ name: e.target.value })} /></label>
              <label className="space-y-1 text-xs font-medium">Áp dụng từ năm<Input type="number" value={draft.effectiveYear} onChange={(e) => setD({ effectiveYear: Number(e.target.value) })} /></label>
              <label className="space-y-1 text-xs font-medium">Nguyên giá tối thiểu (đ)<Input type="number" min={0} value={draft.thresholdCost} onChange={(e) => setD({ thresholdCost: Number(e.target.value) })} /></label>
              <label className="space-y-1 text-xs font-medium">Năm đầu đưa vào dùng
                <Select value={draft.firstYearRule} onChange={(e) => setD({ firstYearRule: e.target.value as Draft['firstYearRule'] })}><option value="FULL">Tính cả năm</option><option value="MONTHLY">Tính theo số tháng dùng</option></Select>
              </label>
              <label className="space-y-1 text-xs font-medium sm:col-span-3">Căn cứ pháp lý<Textarea rows={2} value={draft.legalBasis} onChange={(e) => setD({ legalBasis: e.target.value })} /></label>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" className={check} checked={draft.spreadRemaining} onChange={(e) => setD({ spreadRemaining: e.target.checked })} /> Tài sản đang dùng: chia đều phần còn lại cho số năm còn lại</label>
              <label className="flex items-center gap-2"><input type="checkbox" className={check} checked={draft.useAssetRate} onChange={(e) => setD({ useAssetRate: e.target.checked })} /> Dùng thời gian ghi trên từng hồ sơ</label>
              <label className="flex items-center gap-2"><input type="checkbox" className={check} checked={draft.active} onChange={(e) => setD({ active: e.target.checked })} /> Đang dùng</label>
            </div>
            <fieldset className="text-sm">
              <legend className="mb-1 text-xs font-medium">Chỉ áp dụng cho sổ (bỏ trống = mọi sổ)</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(books.data ?? []).map((b) => (
                  <label key={b.id} className="flex items-center gap-2"><input type="checkbox" className={check} checked={draft.bookIds.includes(b.id)} onChange={(e) => setD({ bookIds: e.target.checked ? [...draft.bookIds, b.id] : draft.bookIds.filter((x) => x !== b.id) })} /> {b.name}</label>
                ))}
              </div>
            </fieldset>
            {!draft.useAssetRate ? (
              <>
                <div className="thin-scroll overflow-x-auto rounded-md border">
                  <table className="w-full min-w-[820px] text-sm">
                    <thead className="bg-[var(--muted)] text-left text-xs"><tr><th className="p-2">Nhóm tài sản</th><th className="w-20 p-2">Số năm</th><th className="w-24 p-2">%/năm</th><th className="p-2">Nhận theo tên loại (cách nhau dấu phẩy)</th><th className="p-2 text-center">Theo hồ sơ</th><th className="p-2 text-center">Miễn ngưỡng</th><th className="p-2 text-center">Mặc định</th><th className="p-2" /></tr></thead>
                    <tbody>{draft.rules.map((r, i) => (
                      <tr key={i} className="border-t align-top">
                        <td className="p-1.5"><Input aria-label="Tên nhóm" value={r.name} onChange={(e) => setRule(i, { name: e.target.value })} /></td>
                        <td className="p-1.5"><Input aria-label="Số năm" type="number" min={0} disabled={r.useAssetLife} value={r.lifeYears} onChange={(e) => { const n = Number(e.target.value); setRule(i, { lifeYears: n, annualRate: n > 0 ? Number((100 / n).toFixed(2)) : 0 }); }} /></td>
                        <td className="p-1.5"><Input aria-label="Tỉ lệ %/năm" type="number" min={0} step="0.01" disabled={r.useAssetLife} value={r.annualRate} onChange={(e) => setRule(i, { annualRate: Number(e.target.value) })} /></td>
                        <td className="p-1.5"><Input aria-label="Từ khoá" defaultValue={r.keywords.join(', ')} onBlur={(e) => setRule(i, { keywords: e.target.value.split(',').map((k) => k.trim()).filter(Boolean) })} /></td>
                        <td className="p-3 text-center"><input type="checkbox" className={check} aria-label="Theo hồ sơ" checked={r.useAssetLife} onChange={(e) => setRule(i, { useAssetLife: e.target.checked })} /></td>
                        <td className="p-3 text-center"><input type="checkbox" className={check} aria-label="Miễn ngưỡng" checked={r.noThreshold} onChange={(e) => setRule(i, { noThreshold: e.target.checked })} /></td>
                        <td className="p-3 text-center"><input type="radio" name="depr-default" className={check} aria-label="Mặc định" checked={r.isDefault} onChange={() => setD({ rules: draft.rules.map((x, j) => ({ ...x, isDefault: j === i })) })} /></td>
                        <td className="p-1.5"><Button size="sm" variant="ghost" className="text-red-600" aria-label="Xoá nhóm" title="Xoá nhóm" onClick={() => setD({ rules: draft.rules.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <Button size="sm" variant="outline" onClick={() => setD({ rules: [...draft.rules, { name: '', lifeYears: 5, annualRate: 20, keywords: [], categoryIds: [], noThreshold: false, useAssetLife: false, isDefault: !draft.rules.length }] })}><Plus className="size-4" /> Thêm nhóm</Button>
                {draft.categories.some((c) => c.count > 0) ? (
                  <div>
                    <div className="mb-1 text-xs font-medium">Gán loại tài sản vào nhóm (không gán thì phần mềm nhận theo tên)</div>
                    <div className="thin-scroll grid max-h-72 gap-2 overflow-auto rounded-md border p-2 sm:grid-cols-2">
                      {draft.categories.filter((c) => c.count > 0).map((c) => (
                        <label key={c.id} className="flex items-center gap-2 text-xs"><span className="w-40 shrink-0 truncate" title={c.name}>{c.name} ({c.count})</span>
                          <Select className="min-w-0 flex-1" value={draft.rules.findIndex((r) => r.categoryIds.includes(c.id))} onChange={(e) => assign(c.id, Number(e.target.value))}>
                            <option value={-1}>Tự nhận theo tên</option>
                            {draft.rules.map((r, i) => <option key={i} value={i}>{r.name || `Nhóm ${i + 1}`}</option>)}
                          </Select>
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}
            <label className="block space-y-1 text-xs font-medium">Ghi chú<Textarea rows={2} value={draft.note} onChange={(e) => setD({ note: e.target.value })} /></label>
          </div>
        ) : null}
      </Dialog>
      <ConfirmDialog open={!!del} title={`Xoá ${del?.name}?`} message="Các năm thuộc quy định này sẽ tính theo quy định liền trước. Số đã chốt không bị ảnh hưởng." confirmText="Xoá quy định" loading={remove.isPending} onConfirm={() => del && remove.mutate(del.id)} onClose={() => setDel(null)} />
    </Card>
  );
}
