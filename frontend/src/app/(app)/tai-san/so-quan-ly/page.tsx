'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BookCopy, Download, FileSpreadsheet, Pencil, Plus, RefreshCcw, Trash2, Users } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { AssetSubnav, Pill } from '@/components/assets/asset-ui';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Input, Select, Switch, Textarea } from '@/components/ui/input';
import { apiFetch, downloadFile } from '@/lib/api';
import { type AssetBook, type AssetBookField, moneyShort, saveBook, useAssetBookMeta, useAssetBooks, useAssetOptions } from '@/lib/assets';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { SearchableSelect } from '@/components/ui/search-select';

type Draft = Partial<AssetBook> & { members?: { userId: number; role: string }[] };
const FIELD_TYPE_LABEL: Record<string, string> = { text: 'Chữ', number: 'Số', date: 'Ngày', select: 'Danh sách chọn', bool: 'Có/không', textarea: 'Đoạn văn' };
const ROLE_COLOR: Record<string, string> = { QUAN_LY: '#1abb9c', DUYET: '#ae3ec9', XEM: '#626d7d' };

export default function AssetBooksPage() {
  const can = useAuth((s) => s.can);
  const manage = can('asset.catalog.manage');
  const qc = useQueryClient();
  const list = useAssetBooks();
  const meta = useAssetBookMeta();
  const opts = useAssetOptions();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [tab, setTab] = useState<'info' | 'fields' | 'rules' | 'members'>('info');
  const [del, setDel] = useState<AssetBook | null>(null);
  const [recode, setRecode] = useState<{ book: AssetBook; preview: { total: number; recode: number; skipped: number; sample: string[] } } | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['asset-books'] });
    qc.invalidateQueries({ queryKey: ['assets'] });
  };
  const save = useMutation({
    mutationFn: (b: Draft) => {
      const body = {
        code: b.code, name: b.name, shortName: b.shortName, codePrefix: b.codePrefix, description: b.description, note: b.note,
        managingDepartmentId: b.managingDepartmentId ?? null, sortOrder: b.sortOrder ?? 0, active: b.active !== false,
        fields: b.fields ?? [], hiddenFields: b.hiddenFields ?? [], txTypes: b.txTypes ?? [], members: (b.members ?? []).map((m) => ({ userId: m.userId, role: m.role })),
      };
      return b.id ? apiFetch(`/asset-books/${b.id}`, { method: 'PUT', body }) : apiFetch('/asset-books', { method: 'POST', body });
    },
    onSuccess: () => {
      toast.success('Đã lưu sổ quản lý');
      refresh();
      setEdit(null);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/asset-books/${id}`, { method: 'DELETE' }),
    onSuccess: () => (toast.success('Đã xoá sổ'), refresh(), setDel(null)),
    onError: (e) => toast.error((e as Error).message),
  });
  const runRecode = useMutation({
    mutationFn: ({ id, dryRun }: { id: number; dryRun: boolean }) =>
      apiFetch<{ total: number; recode?: number; recoded?: number; skipped: number; sample?: string[] }>(`/asset-books/${id}/recode-legacy?dryRun=${dryRun}`, { method: 'POST' }),
  });

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setEdit((s) => (s ? { ...s, [k]: v } : s));
  const fields = edit?.fields ?? [];
  const setFieldAt = (i: number, patch: Partial<AssetBookField>) => set('fields', fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const moveField = (i: number, d: -1 | 1) => {
    const next = [...fields];
    const [x] = next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, i + d)), 0, x);
    set('fields', next);
  };
  const toggleIn = (k: 'hiddenFields' | 'txTypes', v: string) => {
    const cur = (edit?.[k] as string[]) ?? [];
    set(k, cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  const members = edit?.members ?? [];

  const openRecode = async (b: AssetBook) => {
    try {
      const p = await runRecode.mutateAsync({ id: b.id, dryRun: true });
      if (!p.recode) return toast.info(`Sổ "${b.name}" không còn tài sản mã kiểu cũ (DS-…) cần chuẩn hoá`);
      setRecode({ book: b, preview: { total: p.total, recode: p.recode ?? 0, skipped: p.skipped, sample: p.sample ?? [] } });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Sổ quản lý tài sản"
        description="Mỗi sổ là một đơn vị quản lý (CNTT, Dược, tài sản chung) với mã, trường thông tin và người duyệt riêng. Kiểm kê, hao mòn, tem QR và báo cáo dùng chung, lọc được theo sổ."
        breadcrumb={<Link href="/tai-san">Quản lý tài sản</Link>}
        actions={
          manage ? (
            <Button className="bg-[var(--primary)] hover:bg-[var(--primary-hover)]" onClick={() => (setTab('info'), setEdit({ active: true, fields: [], hiddenFields: [], txTypes: [], members: [], sortOrder: (list.data?.length ?? 0) + 1 }))}>
              <Plus className="size-4" /> Thêm sổ
            </Button>
          ) : null
        }
      />
      <AssetSubnav />

      {list.isLoading ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(list.data ?? []).map((b) => (
            <Card key={b.id} className={cn('flex flex-col gap-3 p-4', !b.active && 'opacity-60')}>
              <div className="flex items-start gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white">
                  <BookCopy className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{b.name}</span>
                    <span className="rounded bg-[var(--muted)] px-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">{b.code}</span>
                    {!b.active ? <Pill color="#626d7d">Ngừng dùng</Pill> : null}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                    Mã tài sản: <span className="font-mono">{b.codePrefix || b.code}-…-000001</span>
                    {b.managingDepartmentName ? ` · Chủ quản: ${b.managingDepartmentName}` : ' · Chưa chọn khoa chủ quản'}
                  </div>
                </div>
              </div>
              {b.description ? <p className="line-clamp-3 text-sm text-[var(--muted-foreground)]">{b.description}</p> : null}
              <div className="grid grid-cols-3 gap-2 text-center">
                <Link href={`/tai-san/danh-sach?bookId=${b.id}&status=`} onClick={() => saveBook(b.id)} className="rounded-lg bg-[var(--muted)] p-2 hover:bg-[var(--accent)]">
                  <div className="text-lg font-bold tabular-nums text-[var(--accent-foreground)]">{(b.assetCount ?? 0).toLocaleString('vi-VN')}</div>
                  <div className="text-[11px] text-[var(--muted-foreground)]">tài sản</div>
                </Link>
                <div className="rounded-lg bg-[var(--muted)] p-2">
                  <div className="text-lg font-bold tabular-nums">{moneyShort(b.assetCost)}</div>
                  <div className="text-[11px] text-[var(--muted-foreground)]">nguyên giá</div>
                </div>
                <div className="rounded-lg bg-[var(--muted)] p-2">
                  <div className="text-lg font-bold tabular-nums">{b.fields.length}</div>
                  <div className="text-[11px] text-[var(--muted-foreground)]">trường riêng</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {(b.members ?? []).length ? (
                  (b.members ?? []).map((m) => (
                    <Pill key={`${m.userId}-${m.role}`} color={ROLE_COLOR[m.role] ?? '#626d7d'}>
                      {m.fullName} · {meta.data?.roles[m.role] ?? m.role}
                    </Pill>
                  ))
                ) : (
                  <span className="text-xs text-amber-800 dark:text-amber-200">Chưa phân công người quản lý: ai có quyền tài sản toàn viện cũng sửa được sổ này</span>
                )}
              </div>
              <div className="mt-auto flex flex-wrap gap-2 border-t pt-3">
                <Button size="sm" variant="outline" onClick={() => downloadFile(`/assets/import/template?book=${encodeURIComponent(b.code)}`, `mau-ghi-tang-dau-ky-${b.code.toLowerCase()}.xlsx`).catch((e) => toast.error(e.message))}>
                  <FileSpreadsheet className="size-4" /> Mẫu Excel
                </Button>
                <Button size="sm" variant="outline" onClick={() => downloadFile(`/assets/export?bookId=${b.id}&status=`, `tai-san-${b.code.toLowerCase()}.xlsx`).catch((e) => toast.error(e.message))}>
                  <Download className="size-4" /> Xuất
                </Button>
                {manage ? (
                  <>
                    <Button size="sm" variant="ghost" title="Chuẩn hoá mã kiểu cũ (DS-…) sang mã của sổ" loading={runRecode.isPending && recode === null} onClick={() => openRecode(b)}>
                      <RefreshCcw className="size-4" />
                    </Button>
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={() => (setTab('info'), setEdit({ ...b, members: (b.members ?? []).map((m) => ({ userId: m.userId, role: m.role })) }))}>
                      <Pencil className="size-4" /> Cấu hình
                    </Button>
                    <Button size="sm" variant="ghost" className="text-red-600" disabled={(b.assetCount ?? 0) > 0} title={(b.assetCount ?? 0) > 0 ? 'Sổ đang có tài sản — chỉ có thể ngừng dùng' : 'Xoá sổ'} onClick={() => setDel(b)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        size="xl"
        title={edit?.id ? `Cấu hình ${edit.name}` : 'Thêm sổ quản lý'}
        footer={
          <>
            <Button variant="outline" onClick={() => setEdit(null)}>
              Huỷ
            </Button>
            <Button className="bg-[var(--primary)] hover:bg-[var(--primary-hover)]" loading={save.isPending} onClick={() => edit && save.mutate(edit)}>
              Lưu
            </Button>
          </>
        }
      >
        <div className="mb-4 flex gap-1 rounded-lg bg-[var(--muted)] p-1">
          {(
            [
              ['info', 'Thông tin sổ'],
              ['fields', `Trường riêng (${fields.length})`],
              ['rules', 'Trường ẩn & chứng từ'],
              ['members', `Phân công (${members.length})`],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={cn('flex-1 rounded-md px-2 py-1.5 text-xs font-medium', tab === k ? 'bg-[var(--card)] text-[var(--accent-foreground)] shadow-sm' : 'text-[var(--muted-foreground)]')}>
              {l}
            </button>
          ))}
        </div>

        {tab === 'info' ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Mã sổ *</span>
              <Input value={edit?.code ?? ''} onChange={(e) => set('code', e.target.value.toUpperCase())} className="font-mono" placeholder="CNTT" />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Tên sổ *</span>
              <Input value={edit?.name ?? ''} onChange={(e) => set('name', e.target.value)} placeholder="Sổ thiết bị công nghệ thông tin" />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Tên ngắn</span>
              <Input value={edit?.shortName ?? ''} onChange={(e) => set('shortName', e.target.value)} placeholder="CNTT" />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Tiền tố mã tài sản</span>
              <Input value={edit?.codePrefix ?? ''} onChange={(e) => set('codePrefix', e.target.value.toUpperCase())} className="font-mono" placeholder="CNTT" />
              <span className="block text-[10.5px] text-[var(--muted-foreground)]">Đổi tiền tố chỉ áp dụng cho tài sản thêm sau — mã đã cấp (đã in tem) không đổi.</span>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Khoa/phòng chủ quản</span>
              <SearchableSelect value={edit?.managingDepartmentId ?? ''} onChange={(e) => set('managingDepartmentId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">—</option>
                {(opts.data?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SearchableSelect>
            </label>
            <label className="space-y-1 sm:col-span-3">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Mô tả / phạm vi quản lý</span>
              <Textarea rows={3} value={edit?.description ?? ''} onChange={(e) => set('description', e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Thứ tự</span>
              <Input type="number" value={edit?.sortOrder ?? 0} onChange={(e) => set('sortOrder', Number(e.target.value))} />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Ghi chú</span>
              <Input value={edit?.note ?? ''} onChange={(e) => set('note', e.target.value)} />
            </label>
            <label className="flex items-center gap-2 pt-5">
              <Switch checked={edit?.active !== false} onCheckedChange={(x) => set('active', x)} />
              <span className="text-sm">Đang sử dụng</span>
            </label>
          </div>
        ) : null}

        {tab === 'fields' ? (
          <div className="space-y-2">
            <p className="text-xs text-[var(--muted-foreground)]">
              Trường hiển thị trên hồ sơ, mẫu Excel và bản in của sổ. Khoá <span className="font-mono">hostname, acquisitionMethod, managingAgency, qualityGrade</span> lưu vào cột riêng (lọc, báo cáo nhanh); khoá khác lưu trong thuộc tính mở rộng. Đổi nhãn không ảnh hưởng dữ liệu; đổi khoá sẽ “mất” giá trị cũ của khoá đó.
            </p>
            <div className="thin-scroll max-h-[55vh] overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-[var(--muted)] text-left text-xs">
                  <tr>
                    <th className="p-2" />
                    <th className="p-2">Khoá</th>
                    <th className="p-2">Nhãn</th>
                    <th className="p-2">Kiểu</th>
                    <th className="p-2">Lựa chọn (mỗi dòng 1 giá trị)</th>
                    <th className="p-2">Nhóm</th>
                    <th className="p-2">Tên cột Excel khác</th>
                    <th className="p-2 text-center">Bắt buộc</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody>
                  {fields.map((f, i) => (
                    <tr key={i} className="border-t align-top">
                      <td className="whitespace-nowrap p-1">
                        <button type="button" className="p-1 disabled:opacity-30" disabled={!i} onClick={() => moveField(i, -1)} aria-label="Lên">
                          <ArrowUp className="size-3.5" />
                        </button>
                        <button type="button" className="p-1 disabled:opacity-30" disabled={i === fields.length - 1} onClick={() => moveField(i, 1)} aria-label="Xuống">
                          <ArrowDown className="size-3.5" />
                        </button>
                      </td>
                      <td className="p-1">
                        <Input className="h-8 w-32 font-mono text-xs" value={f.key} onChange={(e) => setFieldAt(i, { key: e.target.value.replace(/[^A-Za-z0-9_]/g, '') })} />
                      </td>
                      <td className="p-1">
                        <Input className="h-8 w-44" value={f.label} onChange={(e) => setFieldAt(i, { label: e.target.value })} />
                      </td>
                      <td className="p-1">
                        <Select className="h-8 w-32" value={f.type} onChange={(e) => setFieldAt(i, { type: e.target.value as AssetBookField['type'] })}>
                          {Object.entries(FIELD_TYPE_LABEL).map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="p-1">
                        {f.type === 'select' ? (
                          <Textarea rows={2} className="w-48 text-xs" value={(f.options ?? []).join('\n')} onChange={(e) => setFieldAt(i, { options: e.target.value.split('\n') })} />
                        ) : (
                          <span className="text-xs text-[var(--muted-foreground)]">—</span>
                        )}
                      </td>
                      <td className="p-1">
                        <Input className="h-8 w-28" value={f.section ?? ''} onChange={(e) => setFieldAt(i, { section: e.target.value })} placeholder="Cấu hình" />
                      </td>
                      <td className="p-1">
                        <Input className="h-8 w-40 text-xs" value={(f.importAliases ?? []).join(', ')} onChange={(e) => setFieldAt(i, { importAliases: e.target.value.split(',').map((x) => x.trim()) })} placeholder="RAM, Bộ nhớ" />
                      </td>
                      <td className="p-1 text-center">
                        <input type="checkbox" className="mt-2 accent-[var(--primary)]" checked={!!f.required} onChange={(e) => setFieldAt(i, { required: e.target.checked })} />
                      </td>
                      <td className="p-1">
                        <Button aria-label="Xoá" title="Xoá" size="sm" variant="ghost" className="text-red-600" onClick={() => set('fields', fields.filter((_, j) => j !== i))}>
                          <Trash2 className="size-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button size="sm" variant="outline" onClick={() => set('fields', [...fields, { key: `field${fields.length + 1}`, label: '', type: 'text' }])}>
              <Plus className="size-4" /> Thêm trường
            </Button>
          </div>
        ) : null}

        {tab === 'rules' ? (
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <div className="mb-2 text-sm font-semibold">Ẩn trường chung không dùng trong sổ</div>
              <div className="space-y-1.5">
                {Object.entries(meta.data?.hideable ?? {}).map(([k, l]) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="accent-[var(--primary)]" checked={(edit?.hiddenFields ?? []).includes(k)} onChange={() => toggleIn('hiddenFields', k)} />
                    {l}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 text-sm font-semibold">Loại chứng từ dùng trong sổ</div>
              <p className="mb-2 text-xs text-[var(--muted-foreground)]">Không chọn loại nào = dùng được mọi loại chứng từ.</p>
              <div className="grid grid-cols-2 gap-1.5">
                {Object.entries(meta.data?.txTypes ?? {}).map(([k, l]) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="accent-[var(--primary)]" checked={(edit?.txTypes ?? []).includes(k)} onChange={() => toggleIn('txTypes', k)} />
                    {l}
                  </label>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'members' ? (
          <div className="space-y-3">
            <p className="text-xs text-[var(--muted-foreground)]">
              <b>Quản lý</b>: thêm/sửa hồ sơ, lập chứng từ, nhập Excel trong sổ · <b>Duyệt</b>: duyệt chứng từ của sổ · <b>Xem</b>: xem toàn bộ tài sản của sổ dù không thuộc khoa mình. Vai trò nào chưa phân công ai thì theo quyền chung của phân hệ.
            </p>
            <div className="space-y-2">
              {members.map((m, i) => (
                <div key={i} className="flex items-center gap-2">
                  <SearchableSelect className="flex-1" value={m.userId || ''} onChange={(e) => set('members', members.map((x, j) => (j === i ? { ...x, userId: Number(e.target.value) } : x)))}>
                    <option value="">— Chọn người dùng —</option>
                    {(opts.data?.users ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({u.username})
                      </option>
                    ))}
                  </SearchableSelect>
                  <Select className="w-36" value={m.role} onChange={(e) => set('members', members.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}>
                    {Object.entries(meta.data?.roles ?? {}).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </Select>
                  <Button aria-label="Xoá" title="Xoá" size="sm" variant="ghost" className="text-red-600" onClick={() => set('members', members.filter((_, j) => j !== i))}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
            <Button size="sm" variant="outline" onClick={() => set('members', [...members, { userId: 0, role: 'QUAN_LY' }])}>
              <Users className="size-4" /> Thêm người
            </Button>
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={!!recode}
        title={`Chuẩn hoá mã tài sản — ${recode?.book.name ?? ''}`}
        message={
          recode
            ? `${recode.preview.recode} tài sản đang mang mã kiểu cũ (vd ${recode.preview.sample.join(', ')}) sẽ được cấp mã chuẩn của sổ (${recode.book.codePrefix || recode.book.code}-…-000001). Mã cũ được giữ trong "Mã vạch riêng" nên tem đã dán vẫn quét được. ${recode.preview.skipped ? `${recode.preview.skipped} tài sản đã phát sinh chứng từ sẽ giữ nguyên mã.` : ''}`
            : ''
        }
        confirmText="Chuẩn hoá"
        loading={runRecode.isPending}
        onConfirm={async () => {
          if (!recode) return;
          try {
            const r = await runRecode.mutateAsync({ id: recode.book.id, dryRun: false });
            toast.success(`Đã chuẩn hoá ${r.recoded ?? 0} mã tài sản`);
            refresh();
          } catch (e) {
            toast.error((e as Error).message);
          }
          setRecode(null);
        }}
        onClose={() => setRecode(null)}
      />
      <ConfirmDialog open={!!del} title={`Xoá sổ "${del?.name}"?`} message="Chỉ xoá được sổ chưa có tài sản. Loại tài sản gắn với sổ sẽ chuyển thành dùng chung." confirmText="Xoá" loading={remove.isPending} onConfirm={() => del && remove.mutate(del.id)} onClose={() => setDel(null)} />
    </div>
  );
}
