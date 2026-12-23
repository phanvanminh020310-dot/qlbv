"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, Copy, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Switch, Textarea } from "@/components/ui/input";
import { Badge, Skeleton } from "@/components/ui/card";
import {
  ABSENCE_REASON_LABEL,
  DUTY_KEYS,
  dutyApi,
  fmtDate,
  fmtDateTime,
  fmtDm,
  addDaysYmd,
  isoWeekday,
  periodShortLabel,
  smartPeriodTitle,
  REQUEST_TYPE_LABEL,
  SOURCE_LABEL,
  weekdayLabel,
  type DutyPeriod,
  type GridResponse,
  type GridSlot,
  type RequestType,
} from "@/lib/duty";
import { PeriodPicker } from "./period-picker";
import { errorText, ShiftChip, StaffSelect, ViolationList } from "./duty-shared";

/** Thứ trong tuần của một ngày YYYY-MM-DD */
export function dayName(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return weekdayLabel(d === 0 ? 7 : d);
}

/** Làm mới mọi dữ liệu lịch khám sau khi thay đổi */
export function useRefreshDuty() {
  const qc = useQueryClient();
  return () => {
    for (const key of [["duty-grid"], ["duty-options"], ["duty-me"], ["duty-requests"], ["duty-candidates"], ["duty-periods"], ["duty-period"], ["duty-summary"], ["duty-logs"], ["duty-adjustments"], ["duty-absences"], ["duty-absence-requests"]]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };
}

/** Bộ thao tác dùng chung: mọi thao tác báo kết quả bằng thông báo và làm mới dữ liệu */
export function useDutyActions() {
  const refresh = useRefreshDuty();
  const run = <T,>(fn: (v: T) => Promise<unknown>, ok: string | ((v: T) => string)) =>
    useMutation({
      mutationFn: fn,
      onSuccess: (_res, v) => {
        toast.success(typeof ok === "function" ? ok(v) : ok);
        refresh();
      },
      onError: (e) => toast.error(errorText(e)),
    });
  return {
    refresh,
    assign: run<{ slotId: number; userId: number; force?: boolean; reason?: string }>(
      (v) => dutyApi.assign(v.slotId, { userId: v.userId, force: v.force, reason: v.reason }),
      (v) => (v.force ? "Đã xếp bác sĩ khám (bỏ qua ràng buộc, đã ghi nhật ký)" : "Đã xếp bác sĩ khám"),
    ),
    unassign: run<{ assignmentId: number }>((v) => dutyApi.unassign(v.assignmentId), "Đã gỡ bác sĩ khỏi ca khám"),
    register: run<{ slotId: number }>((v) => dutyApi.register(v.slotId), "Đã đăng ký ca khám"),
    unregister: run<{ slotId: number }>((v) => dutyApi.unregister(v.slotId), "Đã huỷ đăng ký ca khám"),
    accept: run<{ id: number }>(
      (v) => dutyApi.acceptRequest(v.id),
      "Đã đồng ý. Yêu cầu đang chờ Trưởng khoa/Điều phối duyệt",
    ),
    decline: run<{ id: number; note?: string }>((v) => dutyApi.declineRequest(v.id, v.note), "Đã từ chối yêu cầu"),
    cancel: run<{ id: number }>((v) => dutyApi.cancelRequest(v.id), "Đã thu hồi yêu cầu"),
    removeAbsence: run<{ id: number }>((v) => dutyApi.deleteAbsence(v.id), "Đã xoá ghi nhận nghỉ phép"),
  };
}

/* ================================================================== Xếp bác sĩ khám */

export function AssignDialog({
  open,
  onClose,
  slot,
  canManageAll,
  locked,
}: {
  open: boolean;
  onClose: () => void;
  slot: GridSlot | null;
  canManageAll: boolean;
  locked: boolean;
}) {
  const actions = useDutyActions();
  const [q, setQ] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [forceFor, setForceFor] = useState<number | null>(null);
  const [forceReason, setForceReason] = useState("");

  // Candidate evaluation includes roster constraints, so defer the expensive API work
  // until typing pauses rather than invalidating/re-rendering on every keystroke.
  useEffect(() => {
    setQ("");
    setSubmittedQuery("");
    setForceFor(null);
    setForceReason("");
  }, [open, slot?.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSubmittedQuery(q.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [q]);

  const cand = useQuery({
    queryKey: [...DUTY_KEYS.candidates(slot?.id ?? 0), submittedQuery],
    queryFn: () => dutyApi.candidates(slot!.id, submittedQuery || undefined),
    enabled: open && !!slot && !locked,
    staleTime: 5_000,
  });
  if (!slot) return null;
  const targetMet = slot.filled >= slot.requiredCount;
  const list = (cand.data ?? []).slice(0, 80);
  const onAssign = (userId: number, force: boolean) => {
    if (force && forceReason.trim().length < 5) {
      toast.error("Vui lòng ghi lý do bỏ qua ràng buộc (tối thiểu 5 ký tự)");
      return;
    }
    actions.assign.mutate(
      { slotId: slot.id, userId, force, reason: force ? forceReason.trim() : undefined },
      { onSuccess: () => { setForceFor(null); setForceReason(""); } },
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={`Xếp bác sĩ khám · ${slot.roomCode} · ${slot.shiftCode}`}
      description={`${dayName(slot.dutyDate)} ${fmtDate(slot.dutyDate)} · ${slot.startTime}–${slot.endTime} · ${slot.roleName} · chỉ tiêu ${slot.requiredCount} người`}
    >
      <div className="space-y-5">
        {locked ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            Kỳ lịch đã chốt. Muốn đổi bác sĩ khám, hãy dùng mục <b>Yêu cầu đổi lịch khám</b> (ngoại lệ) để gửi KHTH.
          </div>
        ) : null}

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-sm font-semibold">Bác sĩ đã xếp</h4>
            <Badge tone={targetMet ? "success" : "warning"}>
              Đã xếp {slot.filled} · chỉ tiêu {slot.requiredCount}
            </Badge>
          </div>
          {slot.assignments.length === 0 ? (
            <div className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-[var(--muted-foreground)]">Chưa xếp bác sĩ</div>
          ) : (
            <ul className="divide-y rounded-lg border">
              {slot.assignments.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {a.fullName}
                      <span className="ml-1.5 text-xs font-normal text-[var(--muted-foreground)]">{a.title}</span>
                    </div>
                    <div className="text-xs text-[var(--muted-foreground)]">
                      {a.departmentName || "Chưa thuộc khoa"}
                      <span className="ml-2 rounded bg-[var(--muted)] px-1.5 py-px text-[10px]">{SOURCE_LABEL[a.source] ?? a.source}</span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={locked || a.canUnassign === false || actions.unassign.isPending}
                    title={a.canUnassign === false ? 'Bác sĩ thuộc khoa ngoài phạm vi bạn phụ trách — chỉ người xếp lịch khoa đó hoặc điều phối toàn viện mới gỡ được' : undefined}
                    onClick={() => actions.unassign.mutate({ assignmentId: a.id })}
                  >
                    Gỡ
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {!locked ? (
          <section>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">Chọn bác sĩ</h4>
              <div className="space-y-1">
                <Input
                  autoFocus
                  className="h-8 w-56 text-sm"
                  placeholder="Tìm bác sĩ..."
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                <p className="text-[10px] text-[var(--muted-foreground)]">
                  Tìm sau khi dừng gõ 0,3 giây
                </p>
              </div>
            </div>
            {targetMet ? (
              <div className="mb-2 text-xs text-emerald-700 dark:text-emerald-300">
                Ca khám đã đủ chỉ tiêu. Người xếp lịch vẫn có thể thêm bác sĩ khi cần.
              </div>
            ) : null}
            {cand.isLoading ? (
              <div className="py-6 text-center text-sm text-[var(--muted-foreground)]">Đang kiểm tra ràng buộc…</div>
            ) : cand.isError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
                Không tải được danh sách bác sĩ: {errorText(cand.error)}
              </div>
            ) : (
              <ul className="max-h-[52vh] divide-y overflow-y-auto rounded-lg border">
                {list.map((c) => {
                  const clean = c.ok && c.warnings.length === 0;
                  return (
                    <li key={c.userId} className="px-3 py-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-medium">{c.fullName}</span>
                            <span className="text-xs text-[var(--muted-foreground)]">{c.title}</span>
                            {c.managementPosition ? <Badge tone="muted">{c.managementPosition}</Badge> : null}
                            {c.inSchedulerDepartment ? <Badge tone="brand">Khoa phụ trách</Badge> : null}
                          </div>
                          <div className="text-xs text-[var(--muted-foreground)]">{c.departmentName || "Chưa thuộc khoa"}</div>
                          <ViolationList errors={c.errors} warnings={c.warnings} />
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          {clean ? <Badge tone="success">Phù hợp</Badge> : c.ok ? <Badge tone="warning">Có cảnh báo</Badge> : <Badge tone="danger">Không đủ điều kiện</Badge>}
                          {c.ok ? (
                            <Button size="sm" disabled={actions.assign.isPending} onClick={() => onAssign(c.userId, false)}>
                              Xếp
                            </Button>
                          ) : canManageAll ? (
                            <Button size="sm" variant="outline" onClick={() => setForceFor(forceFor === c.userId ? null : c.userId)}>
                              Bỏ qua ràng buộc
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      {forceFor === c.userId ? (
                        <div className="mt-2.5 space-y-2 rounded-lg border border-amber-300 bg-amber-50/60 p-2.5 dark:border-amber-800 dark:bg-amber-950/30">
                          <Label className="text-xs">Lý do bỏ qua ràng buộc (sẽ ghi vào nhật ký)</Label>
                          <Textarea rows={2} value={forceReason} onChange={(e) => setForceReason(e.target.value)} placeholder="Ví dụ: Bác sĩ đổi sang trực thay do sự cố, đã báo Trưởng khoa" />
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="ghost" onClick={() => setForceFor(null)}>Huỷ</Button>
                            <Button size="sm" onClick={() => onAssign(c.userId, true)} disabled={actions.assign.isPending}>Xác nhận xếp</Button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
                {list.length === 0 ? <li className="px-3 py-6 text-center text-sm text-[var(--muted-foreground)]">Không có nhân viên phù hợp với từ khoá</li> : null}
              </ul>
            )}
            <p className="mt-2 text-[11px] text-[var(--muted-foreground)]">
              Bạn có thể xếp cho mọi phòng khám; cùng một bác sĩ có thể được xếp ở nhiều phòng trong cùng một ca. Hệ thống vẫn kiểm tra ca khác bị trùng giờ, khoảng nghỉ, chức danh, nghỉ phép và các giới hạn đã cấu hình.
            </p>
          </section>
        ) : null}
      </div>
    </Dialog>
  );
}

/* ================================================================== Chi tiết một ô (phòng × ngày) */

export function CellDialog({
  open,
  onClose,
  title,
  subtitle,
  slots,
  grid,
  onAssign,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  slots: GridSlot[];
  grid: GridResponse;
  onAssign: (slot: GridSlot) => void;
}) {
  const v = grid.viewer;
  const locked = grid.period.locked;
  return (
    <Dialog open={open} onClose={onClose} size="lg" title={title} description={subtitle}>
      <div className="space-y-3">
        {slots.length === 0 ? <div className="py-8 text-center text-sm text-[var(--muted-foreground)]">Không có ca khám</div> : null}
        {slots.map((s) => {
          const mine = s.assignments.some((a) => a.userId === v.userId);
          return (
            <div key={s.id} className="rounded-xl border bg-[var(--card)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ShiftChip code={s.shiftCode} color={s.shiftColor} />
                  <span className="text-sm font-medium">{s.shiftName}</span>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {s.startTime}–{s.endTime} · {s.roleName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge tone={s.filled >= s.requiredCount ? "success" : "warning"}>
                    {s.filled}/{s.requiredCount}
                  </Badge>
                  {s.past ? <Badge tone="muted">Đã qua</Badge> : null}
                </div>
              </div>

              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {s.assignments.map((a) => (
                  <li
                    key={a.id}
                    className={`rounded-full border px-2.5 py-1 text-xs ${a.userId === v.userId ? "border-[var(--primary)] bg-[var(--accent)] font-semibold" : "bg-[var(--muted)]/40"}`}
                  >
                    {a.fullName}
                    <span className="ml-1 text-[var(--muted-foreground)]">{a.title}</span>
                  </li>
                ))}
                {s.assignments.length === 0 ? <li className="text-xs text-[var(--muted-foreground)]">Chưa xếp bác sĩ</li> : null}
              </ul>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {v.canManage && !locked ? (
                  <Button size="sm" variant="outline" onClick={() => onAssign(s)}>
                    Xếp bác sĩ
                  </Button>
                ) : null}
                {v.canManage && locked ? <span className="text-xs text-[var(--muted-foreground)]">Đã chốt — không đổi bác sĩ tại đây</span> : null}
              </div>
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}

/* ================================================================== Yêu cầu nhường / đổi / ngoại lệ */

export function RequestDialog({
  open,
  onClose,
  mode: initialMode,
  slotChoices,
  grid,
  initialSlotId,
  meId,
}: {
  open: boolean;
  onClose: () => void;
  mode: RequestType;
  slotChoices: Array<{ id: number; label: string }>;
  grid: GridResponse | null;
  initialSlotId?: number;
  meId?: number;
}) {
  const actions = useDutyActions();
  const [mode, setMode] = useState<RequestType>(initialMode);
  const [slotId, setSlotId] = useState<number>(initialSlotId ?? slotChoices[0]?.id ?? 0);
  const [targetUserId, setTargetUserId] = useState<number | null>(null);
  const [targetSlotId, setTargetSlotId] = useState<string>("");
  const [replacementUserId, setReplacementUserId] = useState<number | null>(null);
  const [urgent, setUrgent] = useState(false);
  const [reason, setReason] = useState("");
  const me = grid?.viewer.userId ?? meId ?? 0;
  const mySlot = grid?.slots.find((s) => s.id === slotId);

  // Ca của người khác để đổi (chỉ ca còn có thể thay đổi)
  const swapOptions = (grid?.slots ?? [])
    .filter((s) => s.id !== slotId && !s.past && !s.locked)
    .flatMap((s) => s.assignments.filter((a) => a.userId !== me).map((a) => ({ key: `${s.id}|${a.userId}`, label: `${fmtDm(s.dutyDate)} · ${s.roomCode} · ${s.shiftCode} · ${s.roleName} — ${a.fullName}` })));

  const submit = () => {
    if (reason.trim().length < 5) return toast.error("Vui lòng nêu lý do (tối thiểu 5 ký tự)");
    const body: Record<string, unknown> = { type: mode, slotId, reason: reason.trim(), urgent };
    if (mode === "NHUONG") {
      if (!targetUserId) return toast.error("Vui lòng chọn người nhận ca");
      body.targetUserId = targetUserId;
    }
    if (mode === "DOI") {
      const [sid, uid] = targetSlotId.split("|").map(Number);
      if (!sid || !uid) return toast.error("Vui lòng chọn ca cần đổi");
      body.targetSlotId = sid;
      body.targetUserId = uid;
    }
    if (mode === "NGOAI_LE" && replacementUserId) body.replacementUserId = replacementUserId;
    return createRequest.mutate(body);
  };
  const createRequest = useMutation({
    mutationFn: (body: Record<string, unknown>) => dutyApi.createRequest(body),
    onSuccess: () => {
      toast.success(mode === "NGOAI_LE" ? "Đã gửi yêu cầu ngoại lệ tới KHTH" : "Đã gửi đề nghị tới người nhận");
      setReason("");
      onClose();
      actions.refresh();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={REQUEST_TYPE_LABEL[mode]}
      description={
        mode === "NGOAI_LE"
          ? "Dùng khi có sự cố làm bạn không trực được hoặc cần đổi người sau khi lịch đã chốt. KHTH sẽ xử lý."
          : "Đề nghị gửi tới người nhận. Nếu người nhận đồng ý, yêu cầu còn chờ Trưởng khoa/Điều phối duyệt."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Đóng</Button>
          <Button onClick={submit} disabled={createRequest.isPending}>Gửi yêu cầu</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="rq-mode">Loại yêu cầu</Label>
            <Select id="rq-mode" value={mode} onChange={(e) => setMode(e.target.value as RequestType)}>
              <option value="NHUONG">Nhường ca (cho người khác trực)</option>
              <option value="DOI">Đổi ca (hai chiều)</option>
              <option value="NGOAI_LE">Ngoại lệ / sự cố (gửi KHTH)</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rq-slot">Ca của bạn</Label>
            <Select id="rq-slot" value={String(slotId)} onChange={(e) => setSlotId(Number(e.target.value))} disabled={slotChoices.length <= 1}>
              {slotChoices.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </Select>
            {mySlot ? <div className="text-[11px] text-[var(--muted-foreground)]">{dayName(mySlot.dutyDate)} · {mySlot.startTime}–{mySlot.endTime}</div> : null}
          </div>
        </div>

        {mode === "NHUONG" ? (
          <div className="space-y-1.5">
            <Label htmlFor="rq-target">Người nhận ca</Label>
            <StaffSelect id="rq-target" value={targetUserId} onChange={setTargetUserId} exclude={[me]} />
          </div>
        ) : null}

        {mode === "DOI" ? (
          <div className="space-y-1.5">
            <Label htmlFor="rq-swap">Ca muốn đổi sang (ca của người khác)</Label>
            <Select id="rq-swap" value={targetSlotId} onChange={(e) => setTargetSlotId(e.target.value)}>
              <option value="">— Chọn ca —</option>
              {swapOptions.map((o) => (
                <option key={o.key} value={o.key}>{o.label}</option>
              ))}
            </Select>
            {swapOptions.length === 0 ? <div className="text-[11px] text-[var(--muted-foreground)]">Chưa có ca nào của người khác trong kỳ này để đổi.</div> : null}
          </div>
        ) : null}

        {mode === "NGOAI_LE" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rq-repl">Người thay (nếu đã thoả thuận)</Label>
              <StaffSelect id="rq-repl" value={replacementUserId} onChange={setReplacementUserId} exclude={[me]} placeholder="— Để KHTH chỉ định —" />
            </div>
            <div className="flex items-end gap-2 pb-2">
              <Switch checked={urgent} onCheckedChange={setUrgent} />
              <span className="text-sm">Khẩn cấp (trước giờ trực)</span>
            </div>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="rq-reason">Lý do</Label>
          <Textarea id="rq-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Nêu rõ lý do để người duyệt xem xét nhanh" />
        </div>
      </div>
    </Dialog>
  );
}

/* ================================================================== Duyệt / từ chối (có ghi chú) */

export function ReviewDialog({
  open,
  onClose,
  title,
  description,
  noteLabel,
  requireNote,
  confirmText,
  tone = "default",
  withReplacement = false,
  onConfirm,
  loading,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  noteLabel: string;
  requireNote: boolean;
  confirmText: string;
  tone?: "default" | "danger";
  withReplacement?: boolean;
  onConfirm: (note: string, replacementUserId: number | null, force: boolean) => void;
  loading?: boolean;
}) {
  const [note, setNote] = useState("");
  const [replacement, setReplacement] = useState<number | null>(null);
  const [force, setForce] = useState(false);
  const canForce = withReplacement;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button
            variant={tone === "danger" ? "danger" : "default"}
            disabled={loading || (requireNote && note.trim().length < 3)}
            onClick={() => onConfirm(note.trim(), replacement, force)}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {withReplacement ? (
          <div className="space-y-1.5">
            <Label>Bác sĩ thay khám</Label>
            <StaffSelect value={replacement} onChange={setReplacement} placeholder="— Giữ người thay đã đề xuất —" />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label>{noteLabel}{requireNote ? " *" : ""}</Label>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {canForce ? (
          <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/60 p-2.5 text-xs dark:border-amber-800 dark:bg-amber-950/30">
            <input type="checkbox" className="mt-0.5" checked={force} onChange={(e) => setForce(e.target.checked)} />
            <span>Bỏ qua ràng buộc khi xếp người thay (chỉ dùng khi thật cần, sẽ ghi nhật ký kèm lý do)</span>
          </label>
        ) : null}
      </div>
    </Dialog>
  );
}

/* ================================================================== Điều chỉnh trực tiếp (KHTH) */

/**
 * The direct-adjustment screen can contain hundreds of slots. A native select
 * flattened date, room, shift and role into one unreadable line, especially on
 * iPhone. Pick a day, then choose the exact clinic room from a clear list before
 * touching its shift card; numeric searching never mixes P2 with P12/P22.
 */
export function OverrideSlotPicker({
  periodId,
  slots,
  value,
  onChange,
  disabled,
}: {
  periodId: number;
  slots: GridSlot[];
  value: number;
  onChange: (slotId: number) => void;
  disabled: boolean;
}) {
  const [date, setDate] = useState("");
  const [roomId, setRoomId] = useState("");
  const dates = useMemo(
    () => [...new Set(slots.map((slot) => slot.dutyDate))].sort((a, b) => a.localeCompare(b)),
    [slots],
  );

  useEffect(() => {
    setDate(dates[0] ?? "");
    setRoomId("");
  }, [periodId]);

  useEffect(() => {
    if (date && dates.includes(date)) return;
    setDate(dates[0] ?? "");
  }, [date, dates]);

  const rooms = useMemo(() => {
    const map = new Map<number, { id: number; code: string; name: string }>();
    for (const slot of slots) {
      if (slot.dutyDate === date) map.set(slot.roomId, { id: slot.roomId, code: slot.roomCode, name: slot.roomName });
    }
    return [...map.values()].sort((a, b) => a.code.localeCompare(b.code, "vi", { numeric: true }));
  }, [date, slots]);

  useEffect(() => {
    if (roomId && rooms.some((room) => String(room.id) === roomId)) return;
    setRoomId(rooms[0] ? String(rooms[0].id) : "");
  }, [roomId, rooms]);

  const shownSlots = useMemo(() =>
    slots
      .filter((slot) => slot.dutyDate === date && String(slot.roomId) === roomId)
      .sort((a, b) =>
        `${a.startTime}\u0000${a.shiftCode}\u0000${a.roleName}`.localeCompare(
          `${b.startTime}\u0000${b.shiftCode}\u0000${b.roleName}`,
          "vi",
        ),
      ),
  [date, roomId, slots]);

  const groups = useMemo(() => {
    const byRoom = new Map<string, GridSlot[]>();
    for (const slot of shownSlots) {
      const key = `${slot.roomCode}\u0000${slot.roomName}`;
      byRoom.set(key, [...(byRoom.get(key) ?? []), slot]);
    }
    return [...byRoom.entries()];
  }, [shownSlots]);

  return (
    <section className="space-y-3 rounded-xl border bg-[var(--muted)]/25 p-3" aria-labelledby="ov-slot-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="ov-slot-heading" className="text-sm font-semibold">Chọn ca khám cần điều chỉnh</h3>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">Chọn ngày, chọn đúng phòng trong danh sách rồi chạm vào ca tương ứng.</p>
        </div>
        {date ? <Badge tone="muted">{shownSlots.length} ca hiển thị</Badge> : null}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ov-slot-date">Ngày khám</Label>
          <div className="relative">
            <CalendarDays className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-[var(--muted-foreground)]" />
            <Select
              id="ov-slot-date"
              value={date}
              onChange={(event) => {
                const nextDate = event.target.value;
                setDate(nextDate);
                if (value && slots.some((slot) => slot.id === value && slot.dutyDate !== nextDate)) onChange(0);
              }}
              disabled={disabled || !dates.length}
              className="pl-8"
            >
              {!dates.length ? <option value="">Chưa có ca khám</option> : null}
              {dates.map((item) => (
                <option key={item} value={item}>{dayName(item)} · {fmtDate(item)}</option>
              ))}
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ov-slot-room">Phòng khám</Label>
          <Select
            id="ov-slot-room"
            value={roomId}
            onChange={(event) => {
              setRoomId(event.target.value);
              if (value && slots.some((slot) => slot.id === value && String(slot.roomId) !== event.target.value)) onChange(0);
            }}
            disabled={disabled || !rooms.length}
          >
            {!rooms.length ? <option value="">Chưa có phòng khám trong ngày</option> : null}
            {rooms.map((room) => <option key={room.id} value={room.id}>{room.code} — {room.name}</option>)}
          </Select>
        </div>
      </div>

      <div className="max-h-[min(38vh,19rem)] space-y-3 overflow-y-auto pr-1" role="listbox" aria-label="Danh sách ca khám">
        {groups.map(([room, roomSlots]) => {
          const [roomCode, roomName] = room.split("\u0000");
          return (
            <div key={room} className="overflow-hidden rounded-lg border bg-[var(--card)]" role="group" aria-label={`${roomCode} ${roomName}`}>
              <div className="flex items-center justify-between gap-2 border-b bg-[var(--muted)]/50 px-3 py-2">
                <div className="min-w-0 text-sm font-semibold"><span className="mr-1.5 text-[var(--accent-foreground)]">{roomCode}</span>{roomName}</div>
                <span className="shrink-0 text-xs text-[var(--muted-foreground)]">{roomSlots.length} ca</span>
              </div>
              <div className="divide-y">
                {roomSlots.map((item) => {
                  const selected = value === item.id;
                  const staffTone = item.filled >= item.requiredCount ? "success" : item.filled ? "warning" : "danger";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={disabled}
                      onClick={() => onChange(item.id)}
                      className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50 ${selected ? "bg-[var(--accent)]" : "hover:bg-[var(--muted)]/60"}`}
                    >
                      <span className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${selected ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]" : "border-[var(--border)] text-transparent"}`} aria-hidden="true">
                        <Check className="size-3.5" />
                      </span>
                      <ShiftChip code={item.shiftCode} color={item.shiftColor} className="shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{item.shiftName} <span className="font-normal text-[var(--muted-foreground)]">· {item.startTime}–{item.endTime}</span></span>
                        <span className="block truncate text-xs text-[var(--muted-foreground)]">{item.roleName}{item.requiredTitle ? ` · ${item.requiredTitle}` : ""}</span>
                      </span>
                      <Badge tone={staffTone} className="shrink-0">{item.filled}/{item.requiredCount}</Badge>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {date && roomId && !shownSlots.length ? <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">Phòng đã chọn chưa có ca khám phù hợp.</div> : null}
        {!date ? <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">{periodId ? "Kỳ lịch này chưa có ca khám để điều chỉnh." : "Chọn kỳ lịch khám để xem các ca."}</div> : null}
      </div>
    </section>
  );
}

/** Người xếp lịch khoa chỉ cần chọn ca, bác sĩ đang xếp, bác sĩ thay và lý do. */
export function DepartmentChangeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const actions = useDutyActions();
  const [periodId, setPeriodId] = useState(0);
  const [slotId, setSlotId] = useState(0);
  const [outgoingId, setOutgoingId] = useState<number | null>(null);
  const [replacementId, setReplacementId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const periods = useQuery({ queryKey: DUTY_KEYS.periods, queryFn: () => dutyApi.periods(), enabled: open });
  const grid = useQuery({ queryKey: DUTY_KEYS.grid(periodId), queryFn: () => dutyApi.grid(periodId), enabled: open && periodId > 0 });
  const slot = (grid.data?.slots ?? []).find((item) => item.id === slotId);
  const candidates = useQuery({
    queryKey: [...DUTY_KEYS.candidates(slotId), "department-change", query],
    queryFn: () => dutyApi.candidates(slotId, query.trim() || undefined),
    enabled: open && !!slotId,
  });
  const submit = useMutation({
    mutationFn: () => dutyApi.createDepartmentChange({ slotId, targetUserId: outgoingId, replacementUserId: replacementId, reason: reason.trim() }),
    onSuccess: () => {
      toast.success("Đã gửi yêu cầu đổi lịch khám tới KHTH");
      actions.refresh();
      setReason(""); setReplacementId(null); setOutgoingId(null); setSlotId(0);
      onClose();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const selectSlot = (id: number) => {
    setSlotId(id); setOutgoingId(null); setReplacementId(null); setQuery("");
  };
  // A department scheduler may propose every active doctor in the assigned
  // department, including one with a live-shift constraint. KHTH remains the
  // only approval point and rechecks (or explicitly overrides) that constraint.
  const replacementList = (candidates.data ?? []).filter((person) => person.userId !== outgoingId);
  return (
    <Dialog
      open={open} onClose={onClose} size="lg" title="Yêu cầu đổi lịch khám"
      description="Chọn đúng ca và bác sĩ đang xếp. KHTH duyệt là lịch được thay ngay; tất cả thay đổi đều được lưu lịch sử."
      footer={<><Button variant="ghost" onClick={onClose}>Huỷ</Button><Button disabled={!slotId || !outgoingId || !replacementId || reason.trim().length < 5 || submit.isPending} onClick={() => submit.mutate()}>Gửi KHTH duyệt</Button></>}
    >
      <div className="space-y-4">
        <div className="space-y-1.5"><Label>Kỳ lịch khám</Label><PeriodPicker periods={(periods.data ?? []).filter((period) => period.status !== "NHAP")} value={periodId || null} onChange={(id) => { setPeriodId(id); selectSlot(0); }} placeholder="Chọn kỳ đã công bố" /></div>
        {grid.isLoading ? <Skeleton className="h-56 w-full" /> : <OverrideSlotPicker periodId={periodId} slots={grid.data?.slots ?? []} value={slotId} onChange={selectSlot} disabled={!periodId || grid.isFetching} />}
        {slot ? <div className="space-y-3 rounded-xl border bg-[var(--accent)]/25 p-3">
          <div className="text-sm font-semibold">{dayName(slot.dutyDate)} {fmtDate(slot.dutyDate)} · {slot.roomCode} · {slot.shiftCode} · {slot.roleName}</div>
          <div className="space-y-1.5"><Label>Bác sĩ đang xếp</Label><div className="flex flex-wrap gap-2">{slot.assignments.length ? slot.assignments.map((person) => <button key={person.id} type="button" onClick={() => { setOutgoingId(person.userId); setReplacementId(null); }} className={`rounded-lg border px-3 py-2 text-left text-sm ${outgoingId === person.userId ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]" : "bg-[var(--card)] hover:bg-[var(--muted)]"}`}><span className="font-medium">{person.fullName}</span>{person.title ? <span className="block text-xs opacity-75">{person.title}</span> : null}</button>) : <p className="text-sm text-[var(--muted-foreground)]">Ca này chưa có bác sĩ để thay.</p>}</div></div>
          {outgoingId ? <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><Label>Bác sĩ thay</Label><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm bác sĩ trong khoa…" className="h-8 w-56" /></div><p className="text-xs text-[var(--muted-foreground)]">Hiển thị toàn bộ bác sĩ đang hoạt động trong phạm vi khoa. KHTH sẽ kiểm tra ràng buộc khi duyệt.</p><div className="max-h-44 divide-y overflow-y-auto rounded-lg border bg-[var(--card)]">{candidates.isLoading ? <div className="p-3"><Skeleton className="h-5 w-full" /></div> : replacementList.map((person) => { const needsReview = !person.ok || person.warnings.length > 0; return <button key={person.userId} type="button" onClick={() => setReplacementId(person.userId)} className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${replacementId === person.userId ? "bg-[var(--accent)]" : "hover:bg-[var(--muted)]/60"}`}><span className="min-w-0"><b>{person.fullName}</b>{person.title ? ` — ${person.title}` : ""}{person.managementPosition ? ` · ${person.managementPosition}` : ""}<span className="block text-xs text-[var(--muted-foreground)]">{person.departmentName}</span>{needsReview ? <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-300">Có ràng buộc — KHTH xem xét khi duyệt</span> : null}</span><span className="flex shrink-0 items-center gap-2">{!needsReview ? <Badge tone="success">Có thể thay</Badge> : null}{replacementId === person.userId ? <Check className="size-4 text-[var(--accent-foreground)]" /> : null}</span></button>; })}{!candidates.isLoading && !replacementList.length ? <p className="p-3 text-sm text-[var(--muted-foreground)]">Không tìm thấy bác sĩ đang hoạt động trong phạm vi khoa.</p> : null}</div></div> : null}
        </div> : null}
        <div className="space-y-1.5"><Label>Lý do *</Label><Textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ví dụ: bác sĩ có lịch công tác, đề nghị bác sĩ khác thay ca" /><p className="text-xs text-[var(--muted-foreground)]">KHTH sẽ thấy đầy đủ lý do khi duyệt.</p></div>
      </div>
    </Dialog>
  );
}

export function OverrideDialog({ open, onClose, initialPeriodId }: { open: boolean; onClose: () => void; initialPeriodId?: number }) {
  const actions = useDutyActions();
  const [periodId, setPeriodId] = useState<number>(initialPeriodId ?? 0);
  const [slotId, setSlotId] = useState<number>(0);
  const [removeUserId, setRemoveUserId] = useState<number | null>(null);
  const [addUserId, setAddUserId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [force, setForce] = useState(false);
  const periods = useQuery({ queryKey: DUTY_KEYS.periods, queryFn: () => dutyApi.periods(), enabled: open });
  const grid = useQuery({ queryKey: DUTY_KEYS.grid(periodId), queryFn: () => dutyApi.grid(periodId), enabled: open && periodId > 0 });
  const slots = grid.data?.slots ?? [];
  const slot = slots.find((s) => s.id === slotId);
  const override = useMutation({
    mutationFn: () => dutyApi.override({ slotId, removeUserId, addUserId, reason: reason.trim(), force }),
    onSuccess: (res) => {
      toast.success(res.forced ? "Đã điều chỉnh (bỏ qua ràng buộc, đã ghi nhật ký)" : "Đã điều chỉnh bác sĩ khám");
      setReason("");
      setForce(false);
      actions.refresh();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const selectSlot = (id: number) => {
    setSlotId(id);
    setRemoveUserId(null);
    setAddUserId(null);
  };
  const submit = () => {
    if (!slotId) return toast.error("Chọn ca khám cần điều chỉnh");
    if (!slot) return toast.error("Chọn ca khám cần điều chỉnh");
    if (slot.assignments.length && !removeUserId) return toast.error("Chọn bác sĩ đang xếp cần thay");
    if (!addUserId) return toast.error("Chọn bác sĩ thay");
    if (reason.trim().length < 10) return toast.error("Ghi lý do điều chỉnh (tối thiểu 10 ký tự)");
    override.mutate();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Đổi bác sĩ trực tiếp"
      description="Chọn ca, bác sĩ đang xếp và bác sĩ thay. Lý do là bắt buộc; thay đổi được ghi lịch sử ngay."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Đóng</Button>
          <Button onClick={submit} disabled={override.isPending}>Đổi bác sĩ</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="ov-period">Kỳ lịch khám</Label>
          <PeriodPicker
            id="ov-period"
            periods={(periods.data ?? []).filter((period) => period.status !== "NHAP")}
            value={periodId || null}
            onChange={(id) => {
              setPeriodId(id);
              selectSlot(0);
            }}
            placeholder="Chọn kỳ đã công bố"
          />
        </div>

        {grid.isLoading ? <Skeleton className="h-72 w-full" /> : (
          <OverrideSlotPicker
            periodId={periodId}
            slots={slots}
            value={slotId}
            onChange={selectSlot}
            disabled={!periodId || grid.isFetching}
          />
        )}

        {slot ? (
          <div className="rounded-xl border bg-[var(--accent)]/30 p-3">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Ca đã chọn</span>
              <ShiftChip code={slot.shiftCode} color={slot.shiftColor} />
              <span className="text-sm font-semibold">{dayName(slot.dutyDate)} {fmtDate(slot.dutyDate)} · {slot.roomCode}</span>
              <span className="text-sm text-[var(--muted-foreground)]">{slot.shiftName} · {slot.startTime}–{slot.endTime} · {slot.roleName}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ov-remove">Bác sĩ đang xếp</Label>
                <Select id="ov-remove" value={removeUserId ? String(removeUserId) : ""} onChange={(e) => setRemoveUserId(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">{slot.assignments.length ? "— Chọn bác sĩ cần thay —" : "— Ca đang trống —"}</option>
                  {slot.assignments.map((a) => (
                    <option key={a.userId} value={a.userId}>{a.fullName} — {a.title}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ov-add">Bác sĩ thay</Label>
                <StaffSelect id="ov-add" value={addUserId} onChange={setAddUserId} exclude={removeUserId ? [removeUserId] : []} placeholder="— Chọn bác sĩ thay —" />
              </div>
            </div>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="ov-reason">Lý do *</Label>
          <Textarea id="ov-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: BS A nghỉ ốm đột xuất, KHTH chỉ định BS B trực thay" />
        </div>
        <label className="flex items-start gap-2 rounded-lg border p-2.5 text-xs">
          <input type="checkbox" className="mt-0.5" checked={force} onChange={(e) => setForce(e.target.checked)} />
          <span>Bỏ qua ràng buộc nếu người được thêm vi phạm (ví dụ quá giờ, sai chức danh). Chỉ dùng khi đã có sự thống nhất của lãnh đạo.</span>
        </label>
        {slot && slot.assignments.length === 0 ? <ViolationList warnings={["Ca khám chưa có bác sĩ"]} /> : null}
      </div>
    </Dialog>
  );
}

/* ================================================================== 1-Click Tạo tuần kế tiếp */

export function QuickCreateNextPeriodDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (periodId: number) => void;
}) {
  const refresh = useRefreshDuty();
  const suggest = useQuery({
    queryKey: ["duty-suggest-next"],
    queryFn: () => dutyApi.suggestNext(),
  });

  const [mode, setMode] = useState<"copy" | "empty">("empty");
  const [copyAssignments, setCopyAssignments] = useState(true);
  const [customName, setCustomName] = useState("");

  const data = suggest.data;

  const create = useMutation({
    mutationFn: async () => {
      if (!data) return;
      const body = {
        name: customName.trim() || data.name,
        startDate: data.startDate,
        endDate: data.endDate,
        lockAt: data.lockAt,
        registrationOpensAt: null,
        copyFromPeriodId: mode === "copy" && data.lastPeriod ? data.lastPeriod.id : undefined,
        copyAssignments: mode === "copy" && copyAssignments,
      };
      return dutyApi.createPeriod(body);
    },
    onSuccess: (res) => {
      toast.success(`Đã tạo "${res?.name || "kỳ lịch khám mới"}" thành công!`);
      refresh();
      if (res?.id) onCreated(res.id);
      onClose();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (suggest.isLoading) {
    return (
      <Dialog open onClose={onClose} title="Đang chuẩn bị kỳ lịch khám kế tiếp...">
        <div className="py-8 space-y-3">
          <Skeleton className="h-6 w-3/4 mx-auto" />
          <Skeleton className="h-20 w-full" />
        </div>
      </Dialog>
    );
  }

  if (!data) return null;

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="⚡ Tạo kỳ lịch khám mới (1 chạm)"
      description="Hệ thống tự động tính tuần ISO, ngày Thứ Hai → Chủ Nhật và mốc chốt cho lịch khám."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button
            onClick={() => create.mutate()}
            disabled={create.isPending}
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <Sparkles className="h-4 w-4" /> Khởi tạo {data.name.split(" - ")[0]} ngay
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Banner tóm tắt tuần mới */}
        <div className="rounded-xl border border-[var(--primary)]/30 bg-[var(--primary)]/10 p-4 dark:border-[var(--primary)]/30 dark:bg-[var(--primary)]/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-bold text-sm shadow">
                {data.week}
              </span>
              <div>
                <h4 className="font-bold text-[var(--primary-hover)] dark:text-[var(--primary)]">{data.name}</h4>
                <p className="text-xs text-[var(--primary-hover)] dark:text-[var(--primary)]">
                  {fmtDate(data.startDate)} (Thứ 2) → {fmtDate(data.endDate)} (Chủ nhật) · 7 ngày trọn vẹn
                </p>
              </div>
            </div>
            <Badge tone="info">Tuần {data.week}/{data.year}</Badge>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[var(--primary-hover)] dark:text-[var(--primary)] pt-2 border-t border-[var(--border)]/60 dark:border-[var(--border)]/60">
            <div>
              <span className="opacity-75">Mốc chốt tự động:</span>{" "}
              <strong className="font-semibold">{fmtDateTime(data.lockAt)}</strong>
            </div>
            <div>
              <span className="opacity-75">Trạng thái:</span>{" "}
              <span className="font-medium">Bản nháp (quản lý xem lại trước khi công bố)</span>
            </div>
          </div>
        </div>

        {/* Tùy chọn kế thừa */}
        <div className="space-y-2.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Cấu trúc kỳ lịch
          </Label>

          {data.lastPeriod ? (
            <div
              onClick={() => setMode("copy")}
              className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
                mode === "copy"
                  ? "border-[var(--primary)]/40 bg-[var(--primary)]/10 ring-1 ring-[var(--primary)] dark:bg-[var(--primary)]/20"
                  : "hover:bg-[var(--accent)]"
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="radio"
                  name="gen-mode"
                  checked={mode === "copy"}
                  onChange={() => setMode("copy")}
                  className="mt-1"
                />
                <div className="flex-1 text-sm">
                  <div className="font-semibold flex items-center gap-2">
                    Sao chép cấu trúc từ tuần gần nhất ({data.lastPeriod.name})
                    <Badge tone="success">Khuyên dùng</Badge>
                  </div>
                  <p className="text-xs text-[var(--muted-foreground)] mt-0.5">
                    Tự động tạo {data.lastPeriod.slotCount} ca khám theo đúng các phòng và khung giờ khám của kỳ trước.
                  </p>
                  {mode === "copy" && (
                    <div className="mt-3 pt-2.5 border-t border-dashed flex items-center gap-2">
                      <Switch checked={copyAssignments} onCheckedChange={setCopyAssignments} />
                      <span onClick={() => setCopyAssignments(!copyAssignments)} className="text-xs cursor-pointer font-medium">
                        Sao chép cả danh sách bác sĩ/nhân viên đã xếp ở kỳ trước ({data.lastPeriod.filledCount} lượt phân công)
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : null}


          <div
            onClick={() => setMode("empty")}
            className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
              mode === "empty"
                ? "border-[var(--primary)]/40 bg-[var(--primary)]/10 ring-1 ring-[var(--primary)] dark:bg-[var(--primary)]/20"
                : "hover:bg-[var(--accent)]"
            }`}
          >
            <div className="flex items-start gap-3">
              <input
                type="radio"
                name="gen-mode"
                checked={mode === "empty"}
                onChange={() => setMode("empty")}
                className="mt-1"
              />
              <div className="flex-1 text-sm">
                <div className="font-semibold">Chỉ tạo kỳ khám trống</div>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5">
                  Tạo khung kỳ lịch nháp. Sau đó chọn cách xếp Theo buổi hoặc Hành chính khi sinh ca; hệ thống không tự tạo cả ba ca.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Chỉnh sửa tên nếu muốn */}
        <div className="pt-2">
          <Label htmlFor="quick-name" className="text-xs">Tên kỳ lịch khám (tùy chỉnh nếu cần):</Label>
          <Input
            id="quick-name"
            placeholder={data.name}
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            className="mt-1 text-sm"
          />
        </div>
      </div>
    </Dialog>
  );
}

/* ================================================================== Nhân bản kỳ lịch */

export function ClonePeriodDialog({
  period,
  onClose,
  onCloned,
}: {
  period: DutyPeriod;
  onClose: () => void;
  onCloned: (newId: number) => void;
}) {
  const refresh = useRefreshDuty();
  const nextStart = addDaysYmd(period.endDate, 1);
  const dow = isoWeekday(nextStart);
  const start0 = dow === 1 ? nextStart : addDaysYmd(nextStart, 8 - dow);
  const end0 = addDaysYmd(start0, 6);

  const [startDate, setStartDate] = useState(start0);
  const [endDate, setEndDate] = useState(end0);
  const [name, setName] = useState(smartPeriodTitle(start0, end0));
  const [copyAssignments, setCopyAssignments] = useState(true);

  const clone = useMutation({
    mutationFn: () =>
      dutyApi.clonePeriod(period.id, {
        startDate,
        endDate,
        name: name.trim(),
        copyAssignments,
      }),
    onSuccess: (res) => {
      toast.success(`Đã nhân bản "${periodShortLabel(period)}" sang "${periodShortLabel(res)}" thành công!`);
      refresh();
      if (res.id) onCloned(res.id);
      onClose();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title="Nhân bản kỳ lịch khám sang tuần mới"
      description={`Sao chép toàn bộ cấu trúc ca khám từ "${periodShortLabel(period)}" sang khoảng ngày mới.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button onClick={() => clone.mutate()} disabled={clone.isPending}>
            <Copy className="h-4 w-4" /> Nhân bản ngay
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="cl-name">Tên kỳ lịch khám mới</Label>
          <Input id="cl-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="cl-start">Từ ngày</Label>
            <Input
              id="cl-start"
              type="date"
              value={startDate}
              onChange={(e) => {
                const s = e.target.value;
                setStartDate(s);
                const eDate = addDaysYmd(s, 6);
                setEndDate(eDate);
                setName(smartPeriodTitle(s, eDate));
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cl-end">Đến ngày</Label>
            <Input id="cl-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>
        <div className="flex items-center gap-2 pt-2">
          <Switch checked={copyAssignments} onCheckedChange={setCopyAssignments} />
          <span onClick={() => setCopyAssignments(!copyAssignments)} className="cursor-pointer text-sm font-normal">
            Sao chép cả phân công bác sĩ từ kỳ này
          </span>
        </div>
      </div>
    </Dialog>
  );
}
