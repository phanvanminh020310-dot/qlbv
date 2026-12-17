'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Copy, Lock, PenLine, Save, Trash2, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader, StatCard } from '@/components/shared/page-header';
import { Badge, Card, CardBody, CardHeader, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/page-loading';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { DayStrength } from '@/lib/quan-so';
import { STATUS_LABEL } from '@/lib/quan-so';
import { cn, todayISO } from '@/lib/utils';

interface Staff { id: number; fullName: string; title: string; employeeTypeId: number | null }
interface AbsenceDraft { category: string; userId: number; detailReason: string }

/** Màn nhập quân số của khoa — ưu tiên điện thoại, số theo loại nhân viên + vắng chọn theo người. */
export default function NhapQuanSoPage() {
  const can = useAuth((s) => s.can);
  const queryClient = useQueryClient();
  const [date, setDate] = useState(todayISO());
  const [departmentId, setDepartmentId] = useState<number | null>(null);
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
  const readOnly = lockedForMe || !can('daily-strength.entry.edit');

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

  return (
    <div className="space-y-4">
      <PageHeader
        title="Nhập quân số hôm nay"
        description="Quân số theo loại nhân viên và danh sách vắng của khoa. Qua ngày hệ thống tự khóa."
        actions={
          <>
            <Input type="date" value={date} max={day.today} onChange={(e) => setDate(e.target.value)} className="w-40" />
            {day.departments.length > 1 && (
              <Select
                value={dept.departmentId}
                onChange={(e) => setDepartmentId(Number(e.target.value))}
                className="w-56"
                aria-label="Khoa/phòng"
              >
                {day.departments.map((d) => (
                  <option key={d.departmentId} value={d.departmentId}>
                    {d.name}
                  </option>
                ))}
              </Select>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Tổng quân số" value={total} hint={dept.name} />
        <StatCard label="Quân số có mặt (tự tính)" value={present} hint="Chỉ hiện trên màn hình" />
        <StatCard label="Vắng" value={absences.length} hint="người" />
        <StatCard
          label="Trạng thái"
          value={STATUS_LABEL[dept.status]}
          hint={dept.signedAt ? `${dept.signedName} ký` : day.locked ? 'Ngày đã khóa' : 'Đang mở nhập'}
        />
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

      <Card>
        <CardHeader
          title="Quân số theo loại nhân viên"
          description="Load từ danh mục loại nhân viên. Tổng tự tính, không nhập tay."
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
        <CardBody>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {day.employeeTypes.map((t) => {
              const actual = headcount.get(t.id);
              const declared = Number.parseInt(quantities[t.id] ?? '0', 10) || 0;
              const mismatch = actual !== undefined && actual !== declared;
              return (
                <div key={t.id}>
                  <Label htmlFor={`qty-${t.id}`}>{t.name}</Label>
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
                    className={cn('text-lg font-semibold', mismatch && 'border-amber-400')}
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
          <p className="mt-3 text-sm font-semibold">
            Tổng quân số: <span className="text-base text-[var(--accent-foreground)]">{total}</span>
            <span className="ml-3 font-normal text-muted-foreground">Có mặt (tự tính): {present}</span>
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Vắng mặt theo lý do"
          description="Chỉ chọn nhân viên của khoa mình. Công tác/Đi học/Khác bắt buộc ghi nơi công tác/trường học/lý do chi tiết."
        />
        <CardBody className="space-y-4">
          {day.categories.map((cat) => {
            const rows = absences.filter((a) => a.category === cat.code);
            return (
              <div key={cat.code}>
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="text-sm font-medium">{cat.label}</span>
                  <Badge>{rows.length}</Badge>
                </div>
                <div className="space-y-2">
                  {rows.map((row) => {
                    const person = staff.find((s) => s.id === row.userId);
                    return (
                      <div key={row.userId} className="flex flex-wrap items-center gap-2">
                        <span className="min-w-40 text-sm font-medium">
                          {person?.fullName ?? `#${row.userId}`}
                          {person?.title ? <span className="font-normal text-muted-foreground"> · {person.title}</span> : null}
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
                          className="min-w-52 flex-1"
                        />
                        <Button
                          variant="ghost"
                          size="sm"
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
                      <UserPlus className="h-4 w-4 text-muted-foreground" />
                      <Select
                        value=""
                        aria-label={`Thêm người ${cat.label}`}
                        onChange={(e) => {
                          const userId = Number(e.target.value);
                          if (!userId) return;
                          setAbsences((list) => [...list, { category: cat.code, userId, detailReason: '' }]);
                          setDirty(true);
                        }}
                        className="max-w-72"
                      >
                        <option value="">+ Chọn nhân viên…</option>
                        {staff
                          .filter((s) => !chosenIds.has(s.id))
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.fullName}
                              {s.title ? ` · ${s.title}` : ''}
                            </option>
                          ))}
                      </Select>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-3">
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
          <p className="text-xs text-muted-foreground">
            Nhắc nhập: khoa ký xác nhận trước 8h30 mỗi ngày. Sửa số sau khi ký sẽ làm chữ ký mất hiệu lực.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
