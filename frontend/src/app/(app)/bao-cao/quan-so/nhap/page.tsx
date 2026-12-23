'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, Copy, Lock, PenLine, Save, Trash2, UserCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Card, CardBody, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchSelect } from '@/components/ui/search-select';
import { PageLoading } from '@/components/ui/page-loading';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { DayStrength } from '@/lib/quan-so';
import { STATUS_LABEL } from '@/lib/quan-so';
import { cn, todayISO } from '@/lib/utils';

interface Staff { id: number; fullName: string; title: string; employeeTypeId: number | null }
interface AbsenceDraft { category: string; userId: number; detailReason: string }

/** Dải tiêu đề phân đoạn màu nổi bật (token Gentelella) để tách rõ tiêu đề khỏi nội dung nhập. */
function SectionStrip({
  icon,
  title,
  actions,
  tone = 'teal',
}: {
  icon: React.ReactNode;
  title: string;
  actions?: React.ReactNode;
  tone?: 'teal' | 'navy';
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-t-[var(--radius-card)] px-4 py-3 text-white',
        tone === 'teal'
          ? 'bg-gradient-to-r from-[#0f766e] via-[#12876f] to-[#1abb9c]'
          : 'bg-gradient-to-r from-[#1a2332] to-[#2b3a52]',
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/20">{icon}</span>
        <div className="min-w-0 text-[14.5px] font-semibold leading-tight tracking-[-0.1px]">{title}</div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-1.5 [&_button]:border-white/50 [&_button]:bg-white/15 [&_button]:text-white [&_button:hover]:bg-white/25">{actions}</div> : null}
    </div>
  );
}

/** Màu phân biệt từng nhóm lý do vắng: viền trái + nền nhạt + badge đặc. */
const CATEGORY_TONES = [
  { bar: 'border-l-[#1abb9c]', chip: 'bg-[#12876f]', head: 'bg-[rgb(26_187_156/0.08)] dark:bg-[rgb(26_187_156/0.14)]' },
  { bar: 'border-l-[#066fd1]', chip: 'bg-[#066fd1]', head: 'bg-[rgb(6_111_209/0.07)] dark:bg-[rgb(6_111_209/0.16)]' },
  { bar: 'border-l-[#f59f00]', chip: 'bg-[#b45309]', head: 'bg-[rgb(245_159_0/0.09)] dark:bg-[rgb(245_159_0/0.16)]' },
  { bar: 'border-l-[#7048e8]', chip: 'bg-[#7048e8]', head: 'bg-[rgb(112_72_232/0.07)] dark:bg-[rgb(112_72_232/0.18)]' },
  { bar: 'border-l-[#d63939]', chip: 'bg-[#d63939]', head: 'bg-[rgb(214_57_57/0.06)] dark:bg-[rgb(214_57_57/0.16)]' },
  { bar: 'border-l-[#2fb344]', chip: 'bg-[#2b8a3e]', head: 'bg-[rgb(47_179_68/0.07)] dark:bg-[rgb(47_179_68/0.16)]' },
  { bar: 'border-l-[#e8590c]', chip: 'bg-[#d9480f]', head: 'bg-[rgb(232_89_12/0.07)] dark:bg-[rgb(232_89_12/0.16)]' },
  { bar: 'border-l-[#1098ad]', chip: 'bg-[#0b7285]', head: 'bg-[rgb(16_152_173/0.07)] dark:bg-[rgb(16_152_173/0.16)]' },
];

/** Màn nhập quân số của khoa — ưu tiên điện thoại, số theo loại nhân viên + vắng chọn theo người. */
export default function NhapQuanSoPage() {
  const can = useAuth((s) => s.can);
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('date');
      if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) return q;
    }
    return todayISO();
  });
  const [departmentId, setDepartmentId] = useState<number | null>(() => {
    if (typeof window !== 'undefined') {
      const q = Number(new URLSearchParams(window.location.search).get('departmentId'));
      if (Number.isInteger(q) && q > 0) return q;
    }
    return null;
  });
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const [absences, setAbsences] = useState<AbsenceDraft[]>([]);
  const [signNote, setSignNote] = useState('');
  const [reason, setReason] = useState('');
  const [dirty, setDirty] = useState(false);

  const dayQuery = useQuery({
    queryKey: ['daily-strength-day', date],
    queryFn: () => apiFetch<DayStrength>(`/daily-strength/days/${date}`),
  });
  const day = dayQuery.data;
  const dept = useMemo(
    () => day?.departments.find((d) => d.departmentId === departmentId) ?? day?.departments[0],
    [day, departmentId],
  );

  const staffQuery = useQuery({
    queryKey: ['daily-strength-staff', dept?.departmentId],
    queryFn: () => apiFetch<Staff[]>(`/daily-strength/departments/${dept!.departmentId}/staff`),
    enabled: Boolean(dept),
  });
  const prefillQuery = useQuery({
    queryKey: ['daily-strength-prefill', date, dept?.departmentId],
    queryFn: () =>
      apiFetch<{ previousDate: string | null; previousTypes: { employeeTypeId: number | null; quantity: number }[]; headcount: { employeeTypeId: number | null; count: number }[] }>(
        `/daily-strength/days/${date}/departments/${dept!.departmentId}/prefill`,
      ),
    enabled: Boolean(dept),
  });

  // Nạp số đã nhập của khoa khi đổi ngày/khoa
  useEffect(() => {
    if (!day || !dept) return;
    const next: Record<number, string> = {};
    for (const t of day.employeeTypes) {
      next[t.id] = String(dept.types.find((x) => x.employeeTypeId === t.id)?.quantity ?? 0);
    }
    setQuantities(next);
    setAbsences(dept.absences.map((a) => ({ category: a.category, userId: a.userId, detailReason: a.detailReason })));
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day?.date, dept?.departmentId, dept?.updatedAt]);

  const total = useMemo(
    () => Object.values(quantities).reduce((s, v) => s + (Number.parseInt(v, 10) || 0), 0),
    [quantities],
  );
  const present = useMemo(() => {
    if (!day) return total;
    const weight = new Map(day.categories.map((c) => [c.code, c.weight]));
    return total - absences.reduce((s, a) => s + (weight.get(a.category) ?? 1), 0);
  }, [day, total, absences]);

  const lockedForMe = Boolean(day?.locked && !dept?.unlocked && !can('daily-strength.summary.edit'));
  // KHTB/KHTH có quyền sửa tổng hợp (summary.edit) sửa trực tiếp được tại đây,
  // không bắt buộc có thêm quyền nhập của khoa (entry.edit).
  const readOnly = lockedForMe || !(can('daily-strength.entry.edit') || can('daily-strength.summary.edit'));

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['daily-strength-day', date] });
    void queryClient.invalidateQueries({ queryKey: ['daily-strength-history'] });
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/daily-strength/days/${date}/departments/${dept!.departmentId}`, {
        method: 'PUT',
        body: {
          types: (day?.employeeTypes ?? []).map((t) => ({
            employeeTypeId: t.id,
            quantity: Number.parseInt(quantities[t.id] ?? '0', 10) || 0,
          })),
          absences,
          reason: reason.trim() || undefined,
        },
      }),
    onSuccess: () => {
      toast.success('Đã lưu quân số');
      setDirty(false);
      invalidate();
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const signMutation = useMutation({
    mutationFn: async () => {
      if (dirty) await saveMutation.mutateAsync();
      return apiFetch(`/daily-strength/days/${date}/departments/${dept!.departmentId}/sign`, {
        method: 'POST',
        body: { note: signNote.trim() },
      });
    },
    onSuccess: () => {
      toast.success('Đã ký xác nhận quân số');
      invalidate();
    },
    onError: (err) => toast.error((err as Error).message),
  });

  if (dayQuery.isLoading) return <PageLoading label="Đang tải quân số…" />;
  if (!day) return <EmptyState title="Không tải được dữ liệu" description="Thử tải lại trang." />;
  if (!dept) {
    return (
      <EmptyState
        title="Tài khoản chưa được gán khoa/phòng"
        description="Đề nghị quản trị gán phạm vi khoa cho tài khoản để nhập quân số."
      />
    );
  }

  const staff = staffQuery.data ?? [];
  const chosenIds = new Set(absences.map((a) => a.userId));
  const headcount = new Map((prefillQuery.data?.headcount ?? []).map((h) => [h.employeeTypeId, h.count]));

  const typeName = new Map(day.employeeTypes.map((t) => [t.id, t.name]));
  const stats = [
    { label: 'Tổng quân số', value: total, hint: dept.name, icon: <Users className="h-4 w-4" />, chip: 'bg-[var(--primary-lt)] text-[var(--accent-foreground)]' },
    { label: 'Quân số có mặt', value: present, hint: 'Tự tính, chỉ hiện màn hình', icon: <UserCheck className="h-4 w-4" />, chip: 'bg-[rgb(47_179_68/0.10)] text-[#2b8a3e] dark:bg-[rgb(47_179_68/0.18)] dark:text-[#69db7c]' },
    { label: 'Vắng', value: absences.length, hint: 'người', icon: <UserMinus className="h-4 w-4" />, chip: 'bg-[rgb(245_159_0/0.12)] text-[#b45309] dark:bg-[rgb(245_159_0/0.18)] dark:text-[#ffd43b]' },
    {
      label: 'Trạng thái',
      value: STATUS_LABEL[dept.status],
      hint: dept.signedAt ? `${dept.signedName} ký` : day.locked ? 'Ngày đã khóa' : 'Đang mở nhập',
      icon: <PenLine className="h-4 w-4" />,
      chip: 'bg-[rgb(6_111_209/0.10)] text-[#066fd1] dark:bg-[rgb(6_111_209/0.18)] dark:text-[#74c0fc]',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-[var(--radius-card)] border bg-[var(--card)] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 pb-3 pt-3.5 sm:px-5">
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.6px] text-[var(--accent-foreground)]">
              Báo cáo khoa · Tổng hợp quân số hằng ngày
            </div>
            <h1 className="mt-0.5 text-[17px] font-semibold leading-snug tracking-[-0.2px]">Nhập quân số hôm nay</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DatePicker value={date} max={day.today} onChange={setDate} className="w-[276px] max-w-full" aria-label="Ngày nhập" />
            {day.departments.length > 1 ? (
              <div className="flex items-center gap-1.5">
                <Building2 className="h-4 w-4 shrink-0 text-[var(--accent-foreground)]" />
                <SearchSelect
                  value={String(dept.departmentId)}
                  required
                  aria-label="Khoa/phòng"
                  placeholder="Chọn khoa/phòng…"
                  searchPlaceholder="Gõ mã hoặc tên khoa để tìm…"
                  className="h-9 w-72 max-w-[calc(100vw-120px)]"
                  options={day.departments.map((d) => ({ value: String(d.departmentId), label: d.name }))}
                  onChange={(v) => { if (v) setDepartmentId(Number(v)); }}
                />
              </div>
            ) : (
              <span className="inline-flex h-9 items-center gap-1.5 rounded border border-[var(--border-light)] bg-[var(--muted)]/60 px-3 text-[13px] font-medium">
                <Building2 className="h-4 w-4 text-[var(--accent-foreground)]" />
                {dept.name}
              </span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 border-t border-[var(--border-light)] lg:grid-cols-4">
          {stats.map((st, i) => (
            <div
              key={st.label}
              className={cn(
                'flex items-center gap-3 px-4 py-3 sm:px-5',
                i % 2 === 1 && 'border-l border-[var(--border-light)]',
                i >= 2 && 'border-t border-[var(--border-light)] lg:border-t-0',
                i > 0 && 'lg:border-l lg:border-[var(--border-light)]',
              )}
            >
              <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', st.chip)}>{st.icon}</span>
              <span className="min-w-0">
                <span className="block text-[10.5px] font-semibold uppercase tracking-[0.5px] text-[var(--text-muted)]">{st.label}</span>
                <span className="block truncate text-[19px] font-semibold leading-tight tracking-[-0.3px] tabular-nums">{st.value}</span>
                <span className="block truncate text-[11.5px] text-[var(--muted-foreground)]">{st.hint}</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {day.locked && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Ngày này đã qua nên tự khóa.
            {dept.unlocked
              ? ' Điều phối/KHTH đã mở khóa tạm cho khoa đến cuối ngày hôm nay.'
              : can('daily-strength.summary.edit')
                ? ' KHTH sửa trực tiếp được nhưng bắt buộc ghi lý do ở cuối trang.'
                : ' Muốn sửa, đề nghị điều phối/KHTH mở khóa tạm.'}
          </span>
        </div>
      )}
      {dept.changedAfterSign && (
        <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Số đã bị sửa sau khi ký — chữ ký trước không còn hiệu lực, cần ký lại.</span>
        </div>
      )}

      <Card className="overflow-hidden">
        <SectionStrip
          icon={<Users className="h-5 w-5" />}
          title="1. Nhập Quân số"
          actions={
            prefillQuery.data?.previousDate ? (
              <Button
                variant="outline"
                size="sm"
                disabled={readOnly}
                onClick={() => {
                  const next = { ...quantities };
                  for (const p of prefillQuery.data!.previousTypes) {
                    if (p.employeeTypeId) next[p.employeeTypeId] = String(p.quantity);
                  }
                  setQuantities(next);
                  setDirty(true);
                }}
              >
                <Copy className="h-4 w-4" /> Sao chép số ngày trước
              </Button>
            ) : undefined
          }
        />
        <CardBody className="py-4 pl-5 pr-4 sm:pl-7">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {day.employeeTypes.map((t) => {
              const actual = headcount.get(t.id);
              const declared = Number.parseInt(quantities[t.id] ?? '0', 10) || 0;
              const mismatch = actual !== undefined && actual !== declared;
              return (
                <div
                  key={t.id}
                  className="rounded-lg border border-[var(--border-light)] bg-[var(--muted)]/60 p-2.5 dark:bg-white/[0.03]"
                >
                  <Label htmlFor={`qty-${t.id}`} className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-[var(--accent-foreground)]">
                    {t.name}
                  </Label>
                  <Input
                    id={`qty-${t.id}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    disabled={readOnly}
                    value={quantities[t.id] ?? '0'}
                    onChange={(e) => {
                      setQuantities((q) => ({ ...q, [t.id]: e.target.value }));
                      setDirty(true);
                    }}
                    className={cn('h-11 text-center text-xl font-bold tabular-nums', mismatch && 'border-amber-400')}
                  />
                  {actual !== undefined && (
                    <p className={cn('mt-1 text-xs', mismatch ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')}>
                      Biên chế hệ thống: {actual}
                      {mismatch ? ' — lệch số khai (chỉ cảnh báo)' : ''}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-stretch gap-3">
            <div className="flex items-center gap-3 rounded-lg bg-[#12876f] px-4 py-2.5 text-white">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-white/85">Tổng quân số</span>
              <span className="text-2xl font-bold leading-none tabular-nums">{total}</span>
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-[rgb(26_187_156/0.35)] bg-[var(--primary-lt)] px-4 py-2.5">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-[var(--accent-foreground)]">Có mặt (tự tính)</span>
              <span className="text-2xl font-bold leading-none tabular-nums text-[var(--accent-foreground)]">{present}</span>
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-[var(--border-light)] bg-[var(--muted)] px-4 py-2.5">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Vắng</span>
              <span className="text-2xl font-bold leading-none tabular-nums">{absences.length}</span>
            </div>
          </div>
        </CardBody>
      </Card>

      <Card className="overflow-hidden">
        <SectionStrip
          icon={<UserMinus className="h-5 w-5" />}
          title="2 · Vắng mặt"
        />
        <CardBody className="grid gap-3 py-4 pl-5 pr-4 sm:pl-7 lg:grid-cols-2 xl:grid-cols-3">
          {day.categories.map((cat, catIndex) => {
            const rows = absences.filter((a) => a.category === cat.code);
            const tone = CATEGORY_TONES[catIndex % CATEGORY_TONES.length];
            return (
              <section
                key={cat.code}
                className={cn('overflow-hidden rounded-lg border border-[var(--border-light)] border-l-4 bg-[var(--card)]', tone.bar)}
              >
                <div className={cn('flex items-center justify-between gap-2 px-3 py-2', tone.head)}>
                  <span className="text-[13.5px] font-bold">{cat.label}</span>
                  <span
                    className={cn(
                      'inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-bold tabular-nums text-white',
                      rows.length > 0 ? tone.chip : 'bg-[#9ba5b1] dark:bg-white/20',
                    )}
                    aria-label={`${rows.length} người`}
                  >
                    {rows.length}
                  </span>
                </div>
                <div className="space-y-2 p-3">
                  {rows.map((row) => {
                    const person = staff.find((s) => s.id === row.userId);
                    return (
                      <div
                        key={row.userId}
                        className="flex flex-wrap items-center gap-2 rounded-md bg-[var(--muted)]/70 px-2.5 py-2 dark:bg-white/[0.04]"
                      >
                        <span className="min-w-36 flex-1 text-[13px] font-semibold leading-snug">
                          {person?.fullName ?? `#${row.userId}`}
                          {person?.title ? (
                            <span className="block text-[11.5px] font-normal text-muted-foreground">{person.title}</span>
                          ) : null}
                        </span>
                        <Input
                          value={row.detailReason}
                          disabled={readOnly}
                          placeholder={cat.detailRequired ? 'Nơi công tác / trường học / lý do (bắt buộc)' : 'Lý do chi tiết (nếu có)'}
                          onChange={(e) => {
                            setAbsences((list) =>
                              list.map((a) => (a.userId === row.userId ? { ...a, detailReason: e.target.value } : a)),
                            );
                            setDirty(true);
                          }}
                          className="h-9 min-w-44 flex-[2]"
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-9 w-9 shrink-0 p-0 text-red-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                          disabled={readOnly}
                          aria-label="Xóa người vắng"
                          onClick={() => {
                            setAbsences((list) => list.filter((a) => a.userId !== row.userId));
                            setDirty(true);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    );
                  })}
                  {!readOnly && (
                    <div className="flex items-center gap-2">
                      <UserPlus className="h-4 w-4 shrink-0 text-[var(--accent-foreground)]" />
                      <SearchSelect
                        value=""
                        required
                        aria-label={`Thêm người ${cat.label}`}
                        placeholder="+ Chọn nhân viên…"
                        searchPlaceholder="Gõ tên để tìm nhân viên…"
                        className="h-10 border-dashed font-medium"
                        options={staff
                          .filter((st) => !chosenIds.has(st.id))
                          .map((st) => ({
                            value: String(st.id),
                            label: st.fullName,
                            hint: [st.title, st.employeeTypeId ? typeName.get(st.employeeTypeId) : null].filter(Boolean).join(' · ') || undefined,
                          }))}
                        onChange={(v) => {
                          const userId = Number(v);
                          if (!userId) return;
                          setAbsences((list) => [...list, { category: cat.code, userId, detailReason: '' }]);
                          setDirty(true);
                        }}
                      />
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </CardBody>
      </Card>

      <Card className="overflow-hidden">
        <SectionStrip
          icon={<PenLine className="h-5 w-5" />}
          title="3 · Lưu và ký xác nhận"
          tone="navy"
        />
        <CardBody className="space-y-3 py-4 pl-5 pr-4 sm:pl-7">
          {day.locked && can('daily-strength.summary.edit') && (
            <div>
              <Label htmlFor="reason">Lý do sửa trực tiếp ngày đã khóa (bắt buộc với KHTH)</Label>
              <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          )}
          <div>
            <Label htmlFor="sign-note">Ghi chú khi ký (ký thay ghi rõ tại đây)</Label>
            <Input id="sign-note" value={signNote} onChange={(e) => setSignNote(e.target.value)} disabled={readOnly} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={readOnly || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              <Save className="h-4 w-4" /> Lưu quân số
            </Button>
            {can('daily-strength.entry.sign') && (
              <Button
                variant="outline"
                disabled={readOnly || signMutation.isPending}
                onClick={() => signMutation.mutate()}
              >
                <PenLine className="h-4 w-4" /> Ký xác nhận
              </Button>
            )}
            {dept.signedAt && (
              <span className="self-center text-sm text-muted-foreground">
                Đã ký: {dept.signedName}
                {dept.signNote ? ` — ${dept.signNote}` : ''}
              </span>
            )}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
