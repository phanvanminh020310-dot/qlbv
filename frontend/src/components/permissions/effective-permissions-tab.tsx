'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Card, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { normalizeVN } from '@/lib/utils';

interface UserOption { id: number; username: string; fullName: string; title?: string }
interface EffPerm { code: string; name: string; module: string; effective: boolean; sources: string[] }
interface Override { id: number; code: string; effect: 'GRANT' | 'DENY'; reason: string; expiresAt: string | null; expired: boolean }
interface Effective {
  user: UserOption & { departmentName?: string };
  roles: { code: string; name: string; dataScope: string }[];
  dataScope: string; isSuperAdmin: boolean;
  overrides: Override[]; permissions: EffPerm[]; effectiveCount: number; totalCount: number;
}

const SCOPE: Record<string, string> = { ALL: 'Toàn viện', DEPT: 'Theo khoa', OWN: 'Cá nhân' };

/** Quyền hiệu lực cuối cùng của một tài khoản + ngoại lệ cấp/thu có lý do, thời hạn. */
export function EffectivePermissionsTab() {
  const can = useAuth((s) => s.can);
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState('');
  const [keyword, setKeyword] = useState('');
  const [onlyEffective, setOnlyEffective] = useState(true);
  const [permCode, setPermCode] = useState('');
  const [effect, setEffect] = useState<'GRANT' | 'DENY'>('GRANT');
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');

  const users = useQuery({ queryKey: ['roles-user-options'], queryFn: () => apiFetch<UserOption[]>('/roles/users/options') });
  const eff = useQuery({
    queryKey: ['roles-effective', userId], enabled: !!userId,
    queryFn: () => apiFetch<Effective>(`/roles/users/${userId}/effective`),
  });
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['roles-effective', userId] });
    await queryClient.invalidateQueries({ queryKey: ['roles-matrix'] });
  };
  const save = useMutation({
    mutationFn: () => apiFetch(`/roles/users/${userId}/override`, {
      method: 'PUT',
      body: { permissionCode: permCode, effect, reason, expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null },
    }),
    onSuccess: async () => { toast.success('Đã lưu ngoại lệ quyền'); setReason(''); setExpiresAt(''); await invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: (code: string) => apiFetch(`/roles/users/${userId}/override/${encodeURIComponent(code)}`, { method: 'DELETE' }),
    onSuccess: async () => { toast.success('Đã gỡ ngoại lệ quyền'); await invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });

  const shown = useMemo(() => {
    const kw = normalizeVN(keyword.trim());
    return (eff.data?.permissions ?? []).filter((p) =>
      (!onlyEffective || p.effective)
      && (!kw || normalizeVN(`${p.name} ${p.code} ${p.module} ${p.sources.join(' ')}`).includes(kw)));
  }, [eff.data, keyword, onlyEffective]);

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <div className="space-y-1.5">
            <Label>Tài khoản</Label>
            <SearchSelect value={userId} onChange={setUserId} placeholder="Chọn tài khoản…" searchPlaceholder="Gõ tìm tên/tài khoản…"
              options={(users.data ?? []).map((u) => ({ value: String(u.id), label: `${u.fullName} (${u.username})${u.title ? ` · ${u.title}` : ''}` }))} />
          </div>
          <div className="space-y-1.5">
            <Label>Tìm quyền / nguồn quyền</Label>
            <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Tên quyền, mã, vai trò, ngoại lệ…" />
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" checked={onlyEffective} onChange={(e) => setOnlyEffective(e.target.checked)} />
            Chỉ quyền đang có
          </label>
        </div>
        {eff.data ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <b>{eff.data.user.fullName}</b>
            <span className="text-[var(--muted-foreground)]">{eff.data.user.departmentName || 'Chưa gán khoa'} · phạm vi {SCOPE[eff.data.dataScope]}</span>
            {eff.data.roles.map((r) => <Badge key={r.code} tone="muted">{r.name} · {SCOPE[r.dataScope]}</Badge>)}
            <Badge tone="success">{eff.data.effectiveCount}/{eff.data.totalCount} quyền hiệu lực</Badge>
            {eff.data.dataScope === 'ALL' ? <Badge tone="danger">Phạm vi toàn viện</Badge> : null}
          </div>
        ) : <p className="text-sm text-[var(--muted-foreground)]">Chọn tài khoản để xem quyền cuối cùng và nguồn của từng quyền. Vai trò là nền chuẩn; ngoại lệ chỉ dùng cho trường hợp riêng có lý do.</p>}
      </Card>

      {eff.data && !eff.data.isSuperAdmin && can('role.update') ? (
        <Card className="space-y-3 p-4">
          <div className="flex items-center gap-2 font-semibold"><ShieldAlert className="size-4" /> Ngoại lệ theo tài khoản</div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div className="space-y-1.5 xl:col-span-2"><Label>Quyền</Label>
              <SearchSelect value={permCode} onChange={setPermCode} placeholder="Chọn quyền…" searchPlaceholder="Gõ tìm quyền…"
                options={eff.data.permissions.map((p) => ({ value: p.code, label: `${p.name} (${p.code})` }))} />
            </div>
            <div className="space-y-1.5"><Label>Loại</Label>
              <Select value={effect} onChange={(e) => setEffect(e.target.value as 'GRANT' | 'DENY')}>
                <option value="GRANT">Cấp thêm</option><option value="DENY">Thu hồi (thắng vai trò)</option>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>Hết hạn (để trống = không hạn)</Label>
              <Input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </div>
            <div className="space-y-1.5"><Label>Lý do bắt buộc</Label>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: ủy quyền khi trưởng bộ phận đi công tác" />
            </div>
          </div>
          <Button disabled={!permCode || reason.trim().length < 5 || save.isPending} loading={save.isPending} onClick={() => save.mutate()}>
            Lưu ngoại lệ
          </Button>
          {eff.data.overrides.length ? (
            <div className="space-y-1.5">
              {eff.data.overrides.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                  <Badge tone={o.effect === 'GRANT' ? 'success' : 'danger'}>{o.effect === 'GRANT' ? 'Cấp thêm' : 'Thu hồi'}</Badge>
                  <span className="font-mono text-xs">{o.code}</span>
                  <span className="text-[var(--muted-foreground)]">{o.reason}{o.expiresAt ? ` · hết hạn ${new Date(o.expiresAt).toLocaleString('vi-VN')}` : ' · không hạn'}{o.expired ? ' · ĐÃ HẾT HẠN' : ''}</span>
                  <Button variant="ghost" size="sm" className="ml-auto text-[var(--danger)]" onClick={() => remove.mutate(o.code)}><Trash2 /> Gỡ</Button>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-[var(--muted-foreground)]">Tài khoản này chưa có ngoại lệ — quyền hoàn toàn theo vai trò.</p>}
        </Card>
      ) : null}

      {eff.data ? (
        <Card className="max-h-[60vh] overflow-y-auto p-2">
          {shown.length === 0 ? <EmptyState title="Không có quyền phù hợp" /> : shown.map((p) => (
            <div key={p.code} className="flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-[var(--muted)]">
              <span className={p.effective ? 'font-medium' : 'text-[var(--muted-foreground)] line-through'}>{p.name}</span>
              <span className="font-mono text-[11px] text-[var(--muted-foreground)]">{p.code}</span>
              <span className="ml-auto flex flex-wrap gap-1">
                {p.sources.length ? p.sources.map((s) => (
                  <Badge key={s} tone={s.includes('THU HỒI') ? 'danger' : s.includes('NGOẠI LỆ') ? 'warning' : 'muted'}>{s}</Badge>
                )) : <Badge tone="muted">Không có</Badge>}
              </span>
            </div>
          ))}
        </Card>
      ) : null}
    </div>
  );
}
