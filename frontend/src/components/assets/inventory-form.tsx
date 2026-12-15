'use client';

import { ChevronDown, ChevronUp, ClipboardList, EyeOff, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Field } from '@/components/assets/asset-ui';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SearchSelect, type SearchOption } from '@/components/ui/search-select';
import { apiFetch } from '@/lib/api';
import { GROUP_COLORS, money, treeLabel, useAssetBooks, useAssetCatalog, useAssetMeta, useAssetOptions } from '@/lib/assets';
import { useInventorySignaturePositions, type InventoryRow, type InventorySignaturePosition } from '@/lib/inventory';

type CommitteeDraft = {
  userId: number | null;
  name: string;
  positionKey: string;
  position: string;
  role: string;
  rank: string;
  signTitle: string;
  legacy: boolean;
};

type EmployeeOption = {
  id: number;
  fullName: string;
  username: string;
  title: string;
  managementPosition: string;
  departmentId: number | null;
  departmentName: string | null;
};

const DEFAULT_SIGNATURE_POSITIONS: InventorySignaturePosition[] = [
  { key: 'secretary', title: 'THƯ KÝ TỔ KIỂM KÊ', role: 'Thư ký', chair: false },
  { key: 'team', title: 'TỔ KIỂM KÊ', role: 'Uỷ viên', chair: false },
  { key: 'finance', title: 'BAN TÀI CHÍNH', role: 'Uỷ viên', chair: false },
  { key: 'it', title: 'PHỤ TRÁCH CNTT', role: 'Uỷ viên', chair: false },
  { key: 'chair', title: 'CHỦ TỊCH HĐKK', role: 'Chủ tịch hội đồng', chair: true },
];

/** Xem trước chữ ký: vị trí mới lấy tiêu đề cố định từ mẫu; dữ liệu cũ vẫn xem theo chức danh đã lưu. */
function previewSignatures(list: CommitteeDraft[], positions: InventorySignaturePosition[]) {
  const groups = new Map<string, { title: string; names: string[]; chair: boolean }>();
  for (const m of list) {
    const name = m.name.trim();
    if (!name) continue;
    const slot = positions.find((position) => position.key === m.positionKey);
    const title = (slot?.title || m.signTitle || m.role || m.position || 'Thành viên').trim().replace(/\s+/g, ' ');
    const key = slot?.key ?? title.toLowerCase();
    const group = groups.get(key) ?? { title, names: [], chair: false };
    group.chair ||= slot?.chair ?? /chủ tịch|trưởng ban/i.test(`${title} ${m.role}`);
    group.names.push([m.rank.trim(), name].filter(Boolean).join(' '));
    groups.set(key, group);
  }
  const all = [...groups.values()];
  return [...all.filter((group) => !group.chair), ...all.filter((group) => group.chair)];
}
import { cn, formatDate } from '@/lib/utils';

export interface Scope {
  departmentIds: number[];
  locationIds: number[];
  categoryIds: number[];
  groups: string[];
  includeStore: boolean;
  bookIds: number[];
}

/** Hộp thoại lập / sửa đợt kiểm kê (tên, phạm vi, hội đồng, phân công quét, kiểm kê mù) */
export function InventoryFormDialog({
  open,
  onClose,
  onSaved,
  editing,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (id: number) => void;
  editing: InventoryRow | null;
}) {
  const meta = useAssetMeta();
  const opts = useAssetOptions();
  const signaturePositions = useInventorySignaturePositions();
  const cats = useAssetCatalog('categories', true);
  const locs = useAssetCatalog('locations', true);
  const books = useAssetBooks(true).data ?? [];
  const [form, setForm] = useState({
    name: '', plannedDate: '', decisionNo: '', note: '', blind: false, memberIds: [] as number[],
    scope: { departmentIds: [], locationIds: [], categoryIds: [], groups: [], includeStore: true, bookIds: [] } as Scope,
    committee: [] as CommitteeDraft[],
  });
  const groups = meta.data?.groups ?? {};
  const users = useMemo(() => (opts.data?.users ?? []) as EmployeeOption[], [opts.data]);
  const depts = useMemo(() => (opts.data?.departments ?? []) as { id: number; name: string }[], [opts.data]);
  const positions = signaturePositions.data?.length ? signaturePositions.data : DEFAULT_SIGNATURE_POSITIONS;

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        name: editing.name,
        plannedDate: editing.plannedDate ?? '',
        decisionNo: editing.decisionNo ?? '',
        note: editing.note ?? '',
        blind: editing.blind,
        memberIds: editing.memberIds ?? [],
        scope: {
          departmentIds: editing.scope?.departmentIds ?? [],
          locationIds: editing.scope?.locationIds ?? [],
          categoryIds: editing.scope?.categoryIds ?? [],
          groups: editing.scope?.groups ?? [],
          includeStore: editing.scope?.includeStore !== false,
          bookIds: (editing.scope as { bookIds?: number[] } | undefined)?.bookIds ?? [],
        },
        committee: (editing.committee ?? []).map((m) => ({
          userId: m.userId ?? null,
          name: m.name,
          positionKey: m.positionKey ?? '',
          position: m.position ?? '',
          role: m.role ?? '',
          rank: m.rank ?? '',
          signTitle: m.signTitle ?? '',
          legacy: !m.userId,
        })),
      });
    } else {
      setForm({ name: '', plannedDate: '', decisionNo: '', note: '', blind: false, memberIds: [], scope: { departmentIds: [], locationIds: [], categoryIds: [], groups: [], includeStore: true, bookIds: [] }, committee: [{ userId: null, name: '', positionKey: 'chair', position: '', role: 'Chủ tịch hội đồng', rank: '', signTitle: '', legacy: false }] });
    }
  }, [open, editing]);

  const toggle = <K extends 'departmentIds' | 'locationIds' | 'categoryIds' | 'groups' | 'bookIds'>(key: K, id: Scope[K][number]) =>
    setForm((f) => ({
      ...f,
      scope: {
        ...f.scope,
        [key]: (f.scope[key] as unknown[]).includes(id as unknown) ? (f.scope[key] as unknown[]).filter((x) => x !== id) : [...f.scope[key], id],
      } as Scope,
    }));

  const scopeBody = form.scope;
  const denom = useMemo(() => JSON.stringify({ d: scopeBody.departmentIds, l: scopeBody.locationIds, c: scopeBody.categoryIds, g: scopeBody.groups, s: scopeBody.includeStore, b: scopeBody.bookIds }), [scopeBody]);
  const [preview, setPreview] = useState<{ count: number; cost: number; bookValue: number; departments: number; store: number } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  useEffect(() => setPreview(null), [denom, open]);
  const doPreview = async () => {
    setPreviewing(true);
    try {
      setPreview(await apiFetch('/asset-inventories/scope-preview', { method: 'POST', body: { scope: scopeBody } }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPreviewing(false);
    }
  };
  const metaGroups = Object.entries(groups as Record<string, string>);

  const [saving, setSaving] = useState(false);
  const members = form.memberIds;
  const userOptions = useMemo<SearchOption[]>(
    () =>
      users.map((u) => ({
        value: String(u.id),
        label: u.fullName,
        hint: [u.username, u.departmentName, [u.title, u.managementPosition].filter(Boolean).join(' · ')].filter(Boolean).join(' · '),
      })),
    [users],
  );
  const deptOptions = useMemo<SearchOption[]>(() => depts.map((d) => ({ value: String(d.id), label: d.name })), [depts]);
  const locOptions = useMemo<SearchOption[]>(() => (locs.data ?? []).map((l) => ({ value: String(l.id), label: treeLabel(l as never) })), [locs.data]);
  const catOptions = useMemo<SearchOption[]>(() => (cats.data ?? []).map((c) => ({ value: String(c.id), label: treeLabel(c as never) })), [cats.data]);

  const save = async (start = false) => {
    if (!form.name.trim()) return toast.error('Chưa nhập tên đợt kiểm kê');
    setSaving(true);
    try {
      const body = {
        name: form.name.trim(), plannedDate: form.plannedDate || null, decisionNo: form.decisionNo.trim(), note: form.note.trim(),
        blind: form.blind,
        memberIds: members,
        committee: form.committee
          .filter((c) => !!c.userId || (c.legacy && c.name.trim()))
          .map((c) => ({
            name: c.name.trim(),
            position: c.position,
            role: c.role,
            rank: c.rank,
            ...(c.userId ? { userId: c.userId, positionKey: c.positionKey } : {}),
            // Chụp tên vị trí ký đang có trong mẫu (vị trí có thể được thêm / đổi tên trong Trình thiết kế)
            ...((c.userId && positions.find((p) => p.key === c.positionKey)?.title) || c.signTitle
              ? { signTitle: (c.userId && positions.find((p) => p.key === c.positionKey)?.title) || c.signTitle }
              : {}),
          })),
        scope: scopeBody, ...(editing?.status === 'NHAP' || !editing ? {} : {}), ...(start ? { start: true } : {}),
      };
      const r = editing
        ? await apiFetch<{ id: number }>(`/asset-inventories/${editing.id}`, { method: 'PUT', body })
        : await apiFetch<{ id: number }>('/asset-inventories', { method: 'POST', body });
      toast.success(start ? 'Đã lập và bắt đầu đợt kiểm kê' : 'Đã lưu đợt kiểm kê');
      onSaved(r.id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const scopeEditable = !editing || editing.status === 'NHAP';
  const inputCls =
    'h-9 w-full min-w-0 rounded-lg border border-[var(--border)] bg-transparent px-3 text-sm shadow-sm transition-colors focus-visible:border-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]/20 focus-visible:outline-none';

  return (
    <Dialog open={open} onClose={onClose} title={editing ? `Sửa đợt kiểm kê ${editing.code}` : 'Lập đợt kiểm kê mới'} size="xl">

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tên đợt kiểm kê *" className="sm:col-span-2">
              <input className={inputCls} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="VD: Kiểm kê cuối năm 2026 — Toàn viện" />
            </Field>
            <Field label="Ngày dự kiến">
              <Input type="date" value={form.plannedDate} onChange={(e) => setForm((f) => ({ ...f, plannedDate: e.target.value }))} />
            </Field>
            <Field label="Quyết định kiểm kê">
              <Input value={form.decisionNo} onChange={(e) => setForm((f) => ({ ...f, decisionNo: e.target.value }))} placeholder="Số QĐ thành lập hội đồng" />
            </Field>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold">Thành phần hội đồng / Ban kiểm kê</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setForm((f) => ({
                  ...f,
                  committee: [...f.committee, { userId: null, name: '', positionKey: 'team', position: '', role: 'Uỷ viên', rank: '', signTitle: '', legacy: false }],
                }))}
              >
                <Plus className="size-3.5" /> Thêm người
              </Button>
            </div>
            <p className="mb-2 text-[11px] text-[var(--muted-foreground)]">
              Chọn cán bộ có sẵn; tên và chức vụ lấy từ hồ sơ. Vị trí ký cố định theo mẫu in (Chủ tịch luôn ở cuối, bên phải), không nhập chức danh cho từng đợt. Cấp bậc vẫn có thể nhập nếu cần (ví dụ T1).
            </p>
            <div className="hidden gap-2 px-0.5 text-[11px] font-medium text-[var(--muted-foreground)] md:flex">
              <span className="w-8" />
              <span className="w-16">Cấp bậc</span>
              <span className="flex-[2.2]">Cán bộ ký</span>
              <span className="flex-[1.6]">Vị trí ký trong mẫu</span>
              <span className="w-5" />
            </div>
            <div className="space-y-2">
              {form.committee.map((c, i) => {
                const set = (patch: Partial<CommitteeDraft>) => setForm((f) => ({ ...f, committee: f.committee.map((x, xi) => (xi === i ? { ...x, ...patch } : x)) }));
                const move = (d: -1 | 1) =>
                  setForm((f) => {
                    const j = i + d;
                    if (j < 0 || j >= f.committee.length) return f;
                    const next = [...f.committee];
                    [next[i], next[j]] = [next[j]!, next[i]!];
                    return { ...f, committee: next };
                  });
                const selectedUser = c.userId ? users.find((user) => user.id === c.userId) : undefined;
                const employeeValue = c.userId ? String(c.userId) : c.legacy && c.name ? `legacy:${i}` : '';
                const selectedPosition = positions.find((position) => position.key === c.positionKey);
                const selectEmployee = (value: string) => {
                  if (value.startsWith('legacy:')) return;
                  const user = users.find((item) => item.id === Number(value));
                  if (!user) {
                    set({ userId: null, name: '', position: '', legacy: false, signTitle: '' });
                    return;
                  }
                  const slot = selectedPosition ?? positions.find((position) => position.key === 'team') ?? positions[0];
                  set({
                    userId: user.id,
                    name: user.fullName,
                    position: [user.title, user.managementPosition].filter(Boolean).join(' · ').slice(0, 120),
                    positionKey: slot?.key ?? '',
                    role: slot?.role ?? 'Uỷ viên',
                    legacy: false,
                    signTitle: '',
                  });
                };
                return (
                  <div key={i} className="flex flex-wrap items-center gap-2 md:flex-nowrap">
                    <div className="flex w-8 shrink-0 flex-col items-center text-[var(--muted-foreground)]">
                      <button type="button" className="leading-none hover:text-[var(--foreground)] disabled:opacity-30" disabled={i === 0} onClick={() => move(-1)} aria-label="Lên"><ChevronUp className="size-3.5" /></button>
                      <button type="button" className="leading-none hover:text-[var(--foreground)] disabled:opacity-30" disabled={i === form.committee.length - 1} onClick={() => move(1)} aria-label="Xuống"><ChevronDown className="size-3.5" /></button>
                    </div>
                    <Input className="w-16 shrink-0" placeholder="T1" title="Cấp bậc (tuỳ chọn) — in trước họ tên" value={c.rank} onChange={(e) => set({ rank: e.target.value })} />
                    <div className="min-w-48 flex-[2.2]">
                      <SearchSelect
                        aria-label="Chọn cán bộ ký"
                        placeholder="— Chọn cán bộ (gõ tên để tìm) —"
                        searchPlaceholder="Gõ tên, tài khoản hoặc khoa…"
                        value={employeeValue}
                        onChange={selectEmployee}
                        options={[
                          ...(c.legacy && c.name ? [{ value: `legacy:${i}`, label: `Giữ dữ liệu cũ: ${c.name}` }] : []),
                          ...(c.userId && !users.some((user) => user.id === c.userId) ? [{ value: String(c.userId), label: `${c.name} (hồ sơ hiện không hoạt động)` }] : []),
                          ...userOptions,
                        ]}
                      />
                      {selectedUser ? (
                        <div className="mt-0.5 truncate text-[10px] text-[var(--muted-foreground)]" title={[selectedUser.title, selectedUser.managementPosition].filter(Boolean).join(' · ')}>
                          {[selectedUser.title, selectedUser.managementPosition].filter(Boolean).join(' · ') || selectedUser.departmentName || 'Chưa khai báo chức vụ'}
                        </div>
                      ) : c.legacy && c.name ? (
                        <div className="mt-0.5 truncate text-[10px] text-amber-700 dark:text-amber-300">Bản ghi cũ — giữ nguyên tên/chức danh cho đến khi chọn lại cán bộ</div>
                      ) : null}
                    </div>
                    <div className="min-w-40 flex-[1.6]">
                      <SearchSelect
                        aria-label="Chọn vị trí ký trong mẫu"
                        placeholder={c.legacy && !c.userId ? 'Vị trí cũ — giữ nguyên' : '— Chọn vị trí ký —'}
                        searchPlaceholder="Tìm vị trí ký…"
                        disabled={c.legacy && !c.userId}
                        value={c.positionKey}
                        onChange={(key) => {
                          const slot = positions.find((position) => position.key === key);
                          set({ positionKey: slot?.key ?? '', role: slot?.role ?? c.role, signTitle: slot?.title ?? c.signTitle });
                        }}
                        options={[
                          ...(c.positionKey && !selectedPosition ? [{ value: c.positionKey, label: `Vị trí đã lưu (${c.positionKey}) — không còn trong mẫu` }] : []),
                          ...positions.map((position) => ({ value: position.key, label: position.title, hint: position.chair ? 'In ở cuối, bên phải' : undefined })),
                        ]}
                      />
                    </div>
                    <button type="button" className="w-5 shrink-0 text-[var(--muted-foreground)] hover:text-red-600" onClick={() => setForm((f) => ({ ...f, committee: f.committee.filter((_, xi) => xi !== i) }))} aria-label="Xoá">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                );
              })}
            </div>
            {signaturePositions.isLoading ? <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">Đang tải các vị trí ký trong mẫu…</p> : null}
            {form.committee.some((c) => c.legacy && c.name) ? (
              <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">Thành viên từ đợt cũ được giữ nguyên khi chưa chọn lại cán bộ; chữ ký cũ tiếp tục in đúng dữ liệu đã lưu.</p>
            ) : null}
            {form.committee.some((c) => c.name.trim()) && (
              <div className="mt-2 rounded-md border border-dashed border-[var(--border)] p-2">
                <div className="mb-1 text-[11px] text-[var(--muted-foreground)]">Xem trước khối chữ ký trên bảng tổng hợp:</div>
                <div className="flex gap-2 overflow-x-auto text-center text-[11px] font-semibold">
                  {previewSignatures(form.committee, positions).map((s) => (
                    <div key={s.title} className="min-w-28 flex-1">
                      <div className="uppercase">{s.title}</div>
                      <div className="mt-5 whitespace-pre-line">{s.names.join('\n')}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <Field label="Phân công quét (ngườ có quyền quét trong đợt này) — chọn nhiều">
            <SearchSelect
              multiple
              aria-label="Phân công quét"
              placeholder="Chọn người quét — để trống nếu chỉ quản lý kiểm kê quét"
              searchPlaceholder="Gõ tên, tài khoản hoặc khoa…"
              value={form.memberIds.map(String)}
              onChange={(v) => setForm((f) => ({ ...f, memberIds: v.map(Number).filter((x) => Number.isFinite(x)) }))}
              options={[
                ...form.memberIds.filter((id) => !users.some((u) => u.id === id)).map((id) => ({ value: String(id), label: `Tài khoản #${id} (không hoạt động)` })),
                ...userOptions,
              ]}
            />
            <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
              Đã chọn: {members.length ? members.length + ' ngườ' : 'chưa — chỉ ngườ có quyền điều hành kiểm kê quét được'}
            </p>
          </Field>
          <Field label="Ghi chú">
            <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="Ghi chú nội bộ" />
          </Field>
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm">
            <input type="checkbox" className="mt-0.5 accent-[var(--primary)]" checked={form.blind} onChange={(e) => setForm((f) => ({ ...f, blind: e.target.checked }))} />
            <span>
              <span className="flex items-center gap-1.5 font-semibold"><EyeOff className="size-4 text-purple-600" /> Kiểm kê mù (blind count)</span>
              <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">Ngườ i quét không thấy danh sách theo sổ sách — lực lượng độc lập chỉ quét nhữ gì thực có, tránh ảnh hưởng. Quản lý kiểm kê vẫn thấy đầy đủ.</span>
            </span>
          </label>
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-sm font-semibold"><ClipboardList className="size-4 text-[var(--accent-foreground)]" /> Phạm vi kiểm kê</span>
              {!scopeEditable && <span className="text-[10px] text-amber-600">Đã chốt</span>}
            </div>
            {books.length > 1 ? (
              <Field label="Sổ quản lý (trống = mọi sổ)" className="mb-2">
                <div className="flex flex-wrap gap-1">
                  {books.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      disabled={!scopeEditable}
                      onClick={() => toggle('bookIds', b.id)}
                      className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 transition-colors', form.scope.bookIds.includes(b.id) ? 'bg-indigo-600 text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]')}
                    >
                      {b.shortName || b.name}
                    </button>
                  ))}
                </div>
              </Field>
            ) : null}
            <Field label="Khoa/phòng (trống = toàn viện)" className="mb-2">
              <SearchSelect
                multiple
                aria-label="Khoa/phòng"
                disabled={!scopeEditable}
                placeholder="Tất cả — bấm để chọn"
                value={form.scope.departmentIds.map(String)}
                onChange={(v) => setForm((f) => ({ ...f, scope: { ...f.scope, departmentIds: v.map(Number) } }))}
                options={deptOptions}
              />
            </Field>
            <label className="mb-2 flex items-center gap-2 text-xs">
              <input type="checkbox" className="accent-[var(--primary)]" disabled={!scopeEditable} checked={form.scope.includeStore} onChange={(e) => setForm((f) => ({ ...f, scope: { ...f.scope, includeStore: e.target.checked } }))} />
              Gồm cả tài sản trong kho (chưa cấp phát)
            </label>
            <Field label="Vị trí (gồm cây con)">
              <SearchSelect
                multiple
                aria-label="Vị trí"
                disabled={!scopeEditable}
                placeholder="Tất cả — bấm để chọn"
                value={form.scope.locationIds.map(String)}
                onChange={(v) => setForm((f) => ({ ...f, scope: { ...f.scope, locationIds: v.map(Number) } }))}
                options={locOptions}
              />
            </Field>
            <Field label="Loại tài sản (gồm cây con)" className="my-2">
              <SearchSelect
                multiple
                aria-label="Loại tài sản"
                disabled={!scopeEditable}
                placeholder="Tất cả — bấm để chọn"
                value={form.scope.categoryIds.map(String)}
                onChange={(v) => setForm((f) => ({ ...f, scope: { ...f.scope, categoryIds: v.map(Number) } }))}
                options={catOptions}
              />
            </Field>
            <Field label="Nhóm tài sản">
              <div className="flex flex-wrap gap-1">
                {metaGroups.map(([k, label], i) => (
                  <button
                    key={k}
                    type="button"
                    disabled={!scopeEditable}
                    onClick={() => toggle('groups', k)}
                    className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 transition-colors', form.scope.groups.includes(k) ? 'text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]')}
                    style={form.scope.groups.includes(k) ? { backgroundColor: GROUP_COLORS[i % GROUP_COLORS.length] } : {}}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Field>
            <Button variant="outline" size="sm" className="mt-2 w-full" disabled={previewing} onClick={doPreview}>
              <RefreshCw className={cn('size-3.5', previewing && 'animate-spin')} /> Đếm tài sản trong phạm vi
            </Button>
            {preview && (
              <div className="mt-2 rounded-lg border border-[var(--primary)]/30 bg-[var(--primary)]/10 p-2.5 text-xs leading-relaxed text-[var(--foreground)] dark:bg-[var(--primary)]/20">
                <b>{preview.count}</b> tài sản · nguyên giá <b>{money(preview.cost)}</b> đ<br />
                thuộc {preview.departments} khoa/phòng {preview.store ? `(gồm ${preview.store} tài sản trong kho)` : ''}
                {preview.count === 0 && <span className="mt-1 block font-semibold text-red-600">Không có tài sản nào — hãy nới phạm vi</span>}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="mt-5 flex justify-between gap-2 border-t pt-4">
        <div>{editing?.plannedDate && <span className="text-xs text-[var(--muted-foreground)]">Dự kiến: {formatDate(editing.plannedDate)}</span>}</div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose}>Đóng</Button>
          <Button disabled={saving} onClick={() => void save(false)}>Lưu</Button>
          {(!editing || editing.status === 'NHAP') && (
            <Button className="bg-[var(--primary)] hover:bg-[var(--primary-hover)]" disabled={saving} onClick={() => void save(true)}>
              Lưu & bắt đầu kiểm kê
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
