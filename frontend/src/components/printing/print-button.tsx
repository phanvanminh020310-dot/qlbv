'use client';

/**
 * NÚT IN CHUẨN CỦA HỆ THỐNG — mọi chỗ in trên phần mềm dùng nút này (không có trang “In ấn” tập trung).
 *
 *   [ 🖨 In phiếu | ▾ ]
 *      │          └─ bảng cấu hình in: chọn mẫu (theo loại chứng từ), In ngay / Xem trước, số bản,
 *      │             hỏi tham số, ghi nhớ lựa chọn trên máy; sửa mẫu / tạo mẫu mới trong Trình thiết kế
 *      └─ in ngay bằng mẫu đang chọn
 *
 * Màn hình chỉ khai báo LOẠI CHỨNG TỪ và cách lấy dữ liệu:
 *   - `params`        tham số truyền sẵn cho mẫu tự lấy dữ liệu bằng SQL (vd { cong_viec_id: 12 });
 *   - `templatePath`  đường dẫn PDF của màn hình tự gửi dữ liệu, nhận mã mẫu đã chọn (vd biên bản tài sản);
 *   - `systemOptions` bản in dựng sẵn (bố cục hệ thống, in bảng đang xem…).
 * Mẫu mới thiết kế cùng loại chứng từ tự xuất hiện trong danh sách — không phải sửa mã nguồn.
 * Thêm điểm in mới: khai báo docType trong backend `printing/print-points.ts`.
 */
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  Copy as CopyIcon,
  Download,
  ExternalLink,
  Eye,
  FileText,
  LayoutTemplate,
  Minus,
  Pencil,
  Plus,
  Printer,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useAuth } from '@/lib/auth';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  downloadPdfBlob,
  fetchPdf,
  printPdfBlob,
  renderSqlTemplate,
  type PrintChoiceTemplate,
  type PrintChoicesResponse,
} from './print-actions';

export interface PrintSystemOption {
  key: string;
  label: string;
  description?: string;
  /** PDF dựng sẵn từ API (đường dẫn sau /api) — hỗ trợ xem trước, in ngay, nhiều bản */
  pdfPath?: () => string | null;
  /** Cho phép gắn mẫu Print Designer riêng; nếu chưa có mẫu thì vẫn dùng PDF hệ thống làm đường lui. */
  templateDocType?: string;
  templatePath?: (templateId: number) => string;
  moduleCode?: string;
  /** Hành động tuỳ ý (vd in bảng đang xem bằng hộp thoại in của trình duyệt) */
  run?: () => void | Promise<void>;
}

/** Bản in “nhanh” bằng hộp thoại in của trình duyệt (in đúng nội dung đang xem trên màn hình) */
export function screenPrintOption(label = 'In nhanh nội dung đang xem', description = 'Hộp thoại in của trình duyệt — in đúng nội dung trên màn hình'): PrintSystemOption {
  return { key: 'screen', label, description, run: () => window.print() };
}

export interface PrintButtonProps {
  /** Loại chứng từ — danh sách mẫu lấy theo loại này */
  docType: string;
  /** Phân hệ (gợi ý khi tạo mẫu mới) */
  moduleCode?: string;
  label?: string;
  /** Tên chứng từ hiển thị trong bảng cấu hình */
  title?: string;
  /** Tham số truyền sẵn cho mẫu có nguồn SQL */
  params?: Record<string, unknown>;
  /** Màn hình tự gửi dữ liệu: đường dẫn PDF theo mẫu đã chọn (null = mẫu tự động của máy chủ) */
  templatePath?: (templateId: number | null) => string;
  /** Có bố cục dựng sẵn khi chưa có mẫu nào (dùng templatePath(null)) */
  builtinLabel?: string;
  systemOptions?: PrintSystemOption[];
  /** Khoa của chứng từ — để đề xuất mẫu riêng của khoa */
  departmentId?: number | null;
  /** Tên tệp khi tải về */
  fileName?: string;
  disabled?: boolean;
  size?: 'sm' | 'default';
  variant?: 'outline' | 'default' | 'subtle';
  className?: string;
  /** Tuỳ chọn riêng của màn hình hiện trong bảng cấu hình (vd “Chỉ in tài sản chênh lệch”) */
  options?: Array<{ key: string; label: string; checked: boolean; onChange: (checked: boolean) => void }>;
  /** Nội dung tuỳ chọn riêng của màn hình trong bảng cấu hình (vd chọn khoa để in) */
  extraContent?: ReactNode;
  /** Phím tắt in ngay, vd 'F9' */
  hotkey?: string;
  icon?: ReactNode;
}

type Choice =
  | { id: string; kind: 'template'; label: string; groupLabel?: string; t: PrintChoiceTemplate; usable: boolean; renderPath?: (templateId: number) => string }
  | { id: string; kind: 'builtin'; label: string; description?: string }
  | { id: string; kind: 'system'; label: string; description?: string; opt: PrintSystemOption };

interface Remembered {
  choice?: string;
  mode?: 'print' | 'preview';
  copies?: number;
  ask?: boolean;
}

const STORE_PREFIX = 'qlbs.print.';
const PANEL_W = 400;

function readRemembered(docType: string): Remembered | null {
  try {
    const raw = localStorage.getItem(STORE_PREFIX + docType);
    return raw ? (JSON.parse(raw) as Remembered) : null;
  } catch {
    return null;
  }
}

function writeRemembered(docType: string, v: Remembered | null) {
  try {
    if (v) localStorage.setItem(STORE_PREFIX + docType, JSON.stringify(v));
    else localStorage.removeItem(STORE_PREFIX + docType);
  } catch {
    /* trình duyệt chặn lưu trữ — bỏ qua */
  }
}

const ORIENT: Record<string, string> = { portrait: 'dọc', landscape: 'ngang' };

export function PrintButton({
  docType,
  moduleCode,
  label = 'In',
  title,
  params,
  templatePath,
  builtinLabel,
  systemOptions,
  departmentId,
  fileName,
  disabled,
  size = 'sm',
  variant = 'outline',
  className,
  options,
  extraContent,
  hotkey,
  icon,
}: PrintButtonProps) {
  const can = useAuth((s) => s.can);
  const canList = can('print.render.view');
  const canManage = can('print.template.update') || can('print.template.create');
  const canCreate = can('print.template.create');
  const canViewTemplates = can('print.template.view');

  const anchorRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; maxH: number } | null>(null);
  const [preview, setPreview] = useState<{ url: string; blob: Blob; name: string } | null>(null);

  const [choiceId, setChoiceId] = useState<string | null>(null);
  const [mode, setMode] = useState<'print' | 'preview'>('print');
  const [copies, setCopies] = useState<number>(1);
  const [ask, setAsk] = useState<boolean>(false);
  const [remember, setRemember] = useState<boolean>(true);
  // Lựa chọn đã ghi nhớ trên máy (đọc sau khi gắn để không lệch với bản dựng phía máy chủ)
  useEffect(() => {
    const r = readRemembered(docType);
    setChoiceId(r?.choice ?? null);
    setMode(r?.mode === 'preview' ? 'preview' : 'print');
    setCopies(Math.max(1, Math.min(50, Number(r?.copies) || 1)));
    setAsk(!!r?.ask);
  }, [docType]);

  const choiceDocTypes = useMemo(
    () => [...new Set([docType, ...(systemOptions ?? []).map((option) => option.templateDocType).filter((value): value is string => !!value)])],
    [docType, systemOptions],
  );
  const choiceDocTypeParam = choiceDocTypes.join(',');
  const query = useQuery({
    queryKey: ['print', 'choices', choiceDocTypeParam, departmentId ?? null],
    enabled: canList,
    staleTime: 30_000,
    retry: false,
    queryFn: () =>
      apiFetch<PrintChoicesResponse>(`/print/choices?docType=${encodeURIComponent(choiceDocTypeParam)}${departmentId ? `&departmentId=${departmentId}` : ''}`),
  });
  const point = query.data?.points?.find((item) => item.docType === docType);

  const choices: Choice[] = useMemo(() => {
    const out: Choice[] = [];
    const templates = query.data?.items ?? [];
    const primaryTemplates = templates.filter((template) => template.docType === docType);
    for (const t of primaryTemplates) out.push({ id: `tpl:${t.id}`, kind: 'template', label: t.name, t, usable: !!templatePath || t.hasSql });
    // Chưa có mẫu chính → vẫn để người dùng dùng bố cục dựng sẵn, dù màn hình có thêm lựa chọn hệ thống.
    if (templatePath && !primaryTemplates.length)
      out.push(
        builtinLabel
          ? { id: 'builtin', kind: 'builtin', label: builtinLabel, description: 'Bố cục dựng sẵn của phần mềm — tạo mẫu mới để tự thiết kế' }
          : { id: 'builtin', kind: 'builtin', label: 'Mẫu đang áp dụng', description: 'Máy chủ tự chọn mẫu theo khoa / mẫu mặc định' },
      );
    // Mẫu của một tuỳ chọn hệ thống được đưa vào cùng danh sách; chưa có mẫu thì giữ nguyên PDF hệ thống.
    for (const option of systemOptions ?? []) {
      const related = option.templateDocType && option.templatePath
        ? templates.filter((template) => template.docType === option.templateDocType)
        : [];
      if (related.length && option.templatePath) {
        for (const t of related) out.push({
          id: `tpl:${t.id}`,
          kind: 'template',
          label: t.name,
          groupLabel: option.label,
          t,
          usable: true,
          renderPath: option.templatePath,
        });
      }
      // Luôn giữ lựa chọn hệ thống để người dùng có thể quay về bản in cũ, kể cả khi đã có mẫu thiết kế.
      out.push({ id: `sys:${option.key}`, kind: 'system', label: option.label, description: option.description, opt: option });
    }
    return out;
  }, [query.data, templatePath, builtinLabel, systemOptions, docType]);

  const defaultChoice = useMemo(() => {
    for (const option of systemOptions ?? []) {
      if (!option.templateDocType) continue;
      const related = choices.filter((choice) => choice.kind === 'template' && choice.groupLabel === option.label && choice.usable);
      if (related.length) {
        const recommendedId = query.data?.recommended?.[option.templateDocType] ?? null;
        return related.find((choice) => choice.kind === 'template' && choice.t.id === recommendedId) ?? related[0] ?? null;
      }
    }
    const recId = query.data?.recommended?.[docType] ?? null;
    const rec = choices.find((choice) => choice.kind === 'template' && choice.t.docType === docType && choice.t.id === recId && choice.usable);
    const strongRec = rec && rec.kind === 'template' && (rec.t.isDefault || rec.t.departmentId !== null);
    const sys = choices.find((choice) => choice.kind === 'system');
    const builtin = choices.find((choice) => choice.kind === 'builtin');
    if (sys) return strongRec ? rec : sys;
    return rec ?? builtin ?? choices.find((choice) => choice.kind !== 'template' || choice.usable) ?? null;
  }, [choices, query.data, docType, systemOptions]);

  const current = choices.find((c) => c.id === choiceId && (c.kind !== 'template' || c.usable)) ?? defaultChoice;
  // Mẫu đã ghi nhớ bị ngừng ban hành → quay về mẫu đề xuất
  useEffect(() => {
    if (choiceId && choices.length && !choices.some((c) => c.id === choiceId)) setChoiceId(null);
  }, [choiceId, choices]);

  const supportsCopies = !!current && !(current.kind === 'system' && !current.opt.pdfPath);
  const supportsPreview = supportsCopies;
  const hasParams = current?.kind === 'template' && !current.renderPath && !templatePath && current.t.hasSql && current.t.params.length > 0;

  /* ----------------------------------------------------------------- Định vị bảng cấu hình */
  const place = useCallback(() => {
    const a = anchorRef.current?.getBoundingClientRect();
    if (!a) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(PANEL_W, vw - 16);
    const left = Math.max(8, Math.min(a.right - w, vw - w - 8));
    const below = vh - a.bottom - 12;
    const above = a.top - 12;
    if (below >= 360 || below >= above) setPos({ top: a.bottom + 6, left, maxH: Math.max(220, below) });
    else setPos({ top: Math.max(8, a.top - 6 - Math.min(above, 620)), left, maxH: Math.min(above, 620) });
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const h = () => place();
    window.addEventListener('resize', h);
    window.addEventListener('scroll', h, true);
    return () => {
      window.removeEventListener('resize', h);
      window.removeEventListener('scroll', h, true);
    };
  }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  /* ------------------------------------------------------------------------------ In */
  const persist = (c: Choice | null) => {
    if (!remember) return writeRemembered(docType, null);
    writeRemembered(docType, { choice: c?.id, mode, copies, ask });
  };

  const execute = async (forceMode?: 'print' | 'preview', target: Choice | null = current) => {
    if (!target) {
      toast.error('Chưa có mẫu in cho chứng từ này' + (canManage ? ' — bấm ▾ → “Tạo mẫu mới”' : ' — liên hệ quản trị để thiết kế mẫu'));
      return;
    }
    if (target.kind === 'template' && !target.usable) {
      toast.error(`Mẫu “${target.label}” cần nguồn dữ liệu SQL để in tại màn hình này — mở Trình thiết kế để bổ sung`);
      return;
    }
    const m = forceMode ?? mode;
    const n = Math.max(1, Math.min(50, copies || 1));
    setBusy(true);
    try {
      let blob: Blob | null = null;
      if (target.kind === 'system') {
        if (target.opt.run && !target.opt.pdfPath) {
          await target.opt.run();
          persist(target);
          setOpen(false);
          return;
        }
        const path = target.opt.pdfPath?.();
        if (!path) return;
        blob = await fetchPdf(path, n);
      } else if (target.kind === 'builtin') {
        blob = await fetchPdf(templatePath!(null), n);
      } else if (target.renderPath) {
        blob = await fetchPdf(target.renderPath(target.t.id), n);
      } else if (templatePath) {
        blob = await fetchPdf(templatePath(target.t.id), n);
      } else {
        blob = await renderSqlTemplate(target.t, params ?? {}, { copies: n, askAlways: ask && target.t.params.length > 0 });
      }
      if (!blob) return;
      persist(target);
      setOpen(false);
      const name = fileName ?? (target.kind === 'template' ? target.t.code : docType);
      if (m === 'print' && printPdfBlob(blob)) {
        toast.success(n > 1 ? `Đang mở hộp thoại in (${n} bản)…` : 'Đang mở hộp thoại in…');
        return;
      }
      setPreview({ url: URL.createObjectURL(blob), blob, name: `${name}.pdf` });
    } catch (err) {
      toast.error((err as Error).message || 'Không in được');
    } finally {
      setBusy(false);
    }
  };

  // Phím tắt
  useEffect(() => {
    if (!hotkey || disabled) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === hotkey) {
        e.preventDefault();
        void execute();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const closePreview = () => {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null);
  };

  const designerNew = (() => {
    const fromId = current?.kind === 'template' && current.t.docType === docType ? current.t.id : query.data?.recommended?.[docType] ?? null;
    const qs = new URLSearchParams({ new: '1', docType, module: moduleCode ?? point?.module ?? 'GENERIC' });
    if (fromId) qs.set('from', String(fromId));
    if (title) qs.set('name', title);
    return `/quan-tri/mau-in?${qs.toString()}`;
  })();
  const designerNewFor = (option: PrintSystemOption) => {
    if (!option.templateDocType) return null;
    const qs = new URLSearchParams({
      new: '1',
      docType: option.templateDocType,
      module: option.moduleCode ?? moduleCode ?? point?.module ?? 'GENERIC',
      name: option.label,
    });
    return `/quan-tri/mau-in?${qs.toString()}`;
  };

  const currentLabel = current ? current.label : 'Chưa có mẫu in';
  const tip = `${currentLabel}${hotkey ? ` (${hotkey})` : ''}${mode === 'preview' ? ' — xem trước' : ''}${copies > 1 ? ` — ${copies} bản` : ''}`;

  return (
    <>
      <div ref={anchorRef} className={cn('inline-flex items-stretch', className)}>
        <Button
          type="button"
          variant={variant}
          size={size}
          className="rounded-r-none"
          disabled={disabled || busy}
          loading={busy}
          title={tip}
          onClick={() => void execute()}
        >
          {busy ? null : icon ?? <Printer />} {label}
          {hotkey ? <span className="hidden text-[10px] opacity-60 lg:inline">({hotkey})</span> : null}
        </Button>
        <Button
          type="button"
          variant={variant}
          size={size}
          className={cn('rounded-l-none border-l-0 px-1.5', variant !== 'outline' && 'border-l border-white/25')}
          disabled={disabled}
          aria-label="Tuỳ chọn in"
          aria-expanded={open}
          title="Chọn mẫu in, số bản, xem trước, thiết kế mẫu"
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
      </div>

      {open && pos && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Cấu hình in"
              style={{ top: pos.top, left: pos.left, width: Math.min(PANEL_W, window.innerWidth - 16), maxHeight: pos.maxH }}
              className="fixed z-[90] flex flex-col overflow-hidden rounded-xl border bg-[var(--card)] text-sm shadow-2xl ring-1 ring-black/5"
            >
              <div className="flex items-start gap-2.5 border-b bg-[var(--muted)]/50 px-3.5 py-2.5">
                <div className="mt-0.5 rounded-lg bg-[var(--primary)]/10 p-1.5 text-[var(--accent-foreground)]">
                  <Printer className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{title ?? point?.label ?? 'Cấu hình in'}</div>
                  <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                    Loại chứng từ <span className="font-mono">{docType}</span>
                  </div>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto">
                <SectionTitle>Mẫu in</SectionTitle>
                <div className="space-y-0.5 px-2 pb-2">
                  {query.isLoading ? <div className="px-2 py-3 text-xs text-[var(--muted-foreground)]">Đang tải danh sách mẫu…</div> : null}
                  {!query.isLoading && choices.length === 0 ? (
                    <div className="rounded-lg border border-dashed px-3 py-3 text-xs text-[var(--muted-foreground)]">
                      Chưa có mẫu in cho chứng từ này.{canCreate ? ' Bấm “Tạo mẫu mới” để thiết kế.' : ' Liên hệ quản trị để thiết kế mẫu.'}
                    </div>
                  ) : null}
                  {choices.map((c, index) => {
                    const active = current?.id === c.id;
                    const isTpl = c.kind === 'template';
                    const disabledItem = isTpl && !c.usable;
                    const previous = choices[index - 1];
                    const showGroup = !!(isTpl && c.groupLabel && !(previous?.kind === 'template' && previous.groupLabel === c.groupLabel));
                    return (
                      <div key={c.id}>
                        {showGroup ? (
                          <div className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                            Mẫu thiết kế cho: {c.groupLabel}
                          </div>
                        ) : null}
                        <div
                          className={cn(
                            'group flex items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors',
                            active ? 'border-[var(--primary)] bg-[var(--primary)]/5' : 'border-transparent hover:bg-[var(--muted)]',
                            disabledItem && 'opacity-55',
                          )}
                        >
                        <button
                          type="button"
                          disabled={disabledItem}
                          onClick={() => setChoiceId(c.id)}
                          onDoubleClick={() => void execute(undefined, c)}
                          className="flex min-w-0 flex-1 items-start gap-2 text-left"
                          title={disabledItem ? 'Mẫu chưa có nguồn dữ liệu SQL — mở Trình thiết kế để bổ sung' : 'Bấm để chọn, bấm đúp để in ngay'}
                        >
                          <span
                            className={cn(
                              'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                              active ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]' : 'border-[var(--border)]',
                            )}
                          >
                            {active ? <Check className="size-3" /> : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1">
                              {c.kind === 'template' ? <FileText className="size-3.5 text-[var(--muted-foreground)]" /> : c.kind === 'builtin' ? <Sparkles className="size-3.5 text-amber-500" /> : <LayoutTemplate className="size-3.5 text-sky-600" />}
                              <span className="font-medium leading-tight">{c.label}</span>
                              {isTpl && c.groupLabel ? <Tag tone="slate">Mẫu thiết kế</Tag> : null}
                              {isTpl && c.t.isDefault ? <Tag tone="teal">Mặc định</Tag> : null}
                              {isTpl && c.t.departmentId ? <Tag tone="violet">{c.t.departmentName ?? 'Riêng khoa'}</Tag> : null}
                              {c.kind === 'system' ? <Tag tone="slate">Hệ thống</Tag> : null}
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-[var(--muted-foreground)]">
                              {isTpl
                                ? `${c.t.paperSize} ${ORIENT[c.t.orientation] ?? c.t.orientation} · v${c.t.version}${c.t.hasSql ? ' · tự lấy dữ liệu' : ''}${c.t.description ? ` · ${c.t.description}` : ''}`
                                : c.description ?? ''}
                            </span>
                          </span>
                        </button>
                        {isTpl && canManage ? (
                          <a
                            href={`/quan-tri/mau-in?edit=${c.t.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded p-1 text-[var(--muted-foreground)] opacity-70 hover:bg-[var(--card)] hover:text-[var(--accent-foreground)] group-hover:opacity-100"
                            title="Sửa mẫu này trong Trình thiết kế (tab mới)"
                          >
                            <Pencil className="size-3.5" />
                          </a>
                        ) : c.kind === 'system' && c.opt.templateDocType && canCreate ? (
                          <a
                            href={designerNewFor(c.opt) ?? '#'}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded p-1 text-[var(--muted-foreground)] opacity-70 hover:bg-[var(--card)] hover:text-[var(--accent-foreground)] group-hover:opacity-100"
                            title="Tạo mẫu chỉnh sửa từ bố cục hệ thống (tab mới)"
                          >
                            <Pencil className="size-3.5" />
                          </a>
                        ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <SectionTitle>Tuỳ chọn in</SectionTitle>
                <div className="space-y-2.5 px-3.5 pb-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[var(--muted-foreground)]">Khi bấm In</span>
                    <div className="inline-flex rounded-lg border p-0.5 text-xs">
                      {(
                        [
                          ['print', 'In ngay', Printer],
                          ['preview', 'Xem trước', Eye],
                        ] as const
                      ).map(([k, l, I]) => (
                        <button
                          key={k}
                          type="button"
                          disabled={!supportsPreview && k === 'preview'}
                          onClick={() => setMode(k)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md px-2.5 py-1 disabled:opacity-40',
                            mode === k ? 'bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm' : 'hover:bg-[var(--muted)]',
                          )}
                        >
                          <I className="size-3.5" /> {l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                      <CopyIcon className="size-3.5" /> Số bản
                    </span>
                    <div className={cn('inline-flex items-center rounded-lg border', !supportsCopies && 'opacity-40')}>
                      <button type="button" disabled={!supportsCopies || copies <= 1} className="px-2 py-1 hover:bg-[var(--muted)] disabled:opacity-40" onClick={() => setCopies((v) => Math.max(1, v - 1))} aria-label="Giảm số bản">
                        <Minus className="size-3.5" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        disabled={!supportsCopies}
                        value={copies}
                        onChange={(e) => setCopies(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                        className="w-10 bg-transparent text-center text-sm tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                        aria-label="Số bản in"
                      />
                      <button type="button" disabled={!supportsCopies || copies >= 50} className="px-2 py-1 hover:bg-[var(--muted)] disabled:opacity-40" onClick={() => setCopies((v) => Math.min(50, v + 1))} aria-label="Tăng số bản">
                        <Plus className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  {extraContent}
                  {(options ?? []).map((o) => (
                    <label key={o.key} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input type="checkbox" className="accent-[var(--primary)]" checked={o.checked} onChange={(e) => o.onChange(e.target.checked)} />
                      {o.label}
                    </label>
                  ))}
                  {hasParams ? (
                    <label className="flex cursor-pointer items-center gap-2 text-xs">
                      <input type="checkbox" className="accent-[var(--primary)]" checked={ask} onChange={(e) => setAsk(e.target.checked)} />
                      Hỏi tham số trước khi in (đổi kỳ, khoa…)
                    </label>
                  ) : null}
                  <label className="flex cursor-pointer items-center gap-2 text-xs">
                    <input type="checkbox" className="accent-[var(--primary)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                    Ghi nhớ lựa chọn trên máy này
                  </label>
                  {!supportsCopies && current ? <p className="text-[11px] text-[var(--muted-foreground)]">Bản in này dùng hộp thoại in của trình duyệt — chọn số bản ngay trong hộp thoại.</p> : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t bg-[var(--muted)]/40 px-2.5 py-2">
                {canCreate ? (
                  <a href={designerNew} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--accent-foreground)] hover:bg-[var(--card)]" title="Tạo mẫu mới cho chứng từ này (sao chép từ mẫu đang chọn nếu có)">
                    <Plus className="size-3.5" /> Tạo mẫu mới
                  </a>
                ) : null}
                {canViewTemplates ? (
                  <a href={`/quan-tri/mau-in?docType=${encodeURIComponent(docType)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--card)] hover:text-[var(--foreground)]" title="Mở danh sách mẫu cùng loại chứng từ">
                    <Settings2 className="size-3.5" /> Quản lý mẫu
                  </a>
                ) : null}
                <div className="ml-auto flex gap-1.5">
                  {supportsPreview ? (
                    <Button type="button" size="sm" variant="outline" disabled={busy || !current} onClick={() => void execute('preview')}>
                      <Eye /> Xem trước
                    </Button>
                  ) : null}
                  <Button type="button" size="sm" disabled={busy || !current} loading={busy} onClick={() => void execute(supportsPreview ? 'print' : undefined)}>
                    {busy ? null : <Printer />} In{supportsCopies && copies > 1 ? ` ${copies} bản` : ''}
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      <Dialog
        open={!!preview}
        onClose={closePreview}
        size="xl"
        title={`Xem trước — ${title ?? point?.label ?? docType}`}
        description={current ? `Mẫu: ${current.label}${copies > 1 && supportsCopies ? ` · ${copies} bản` : ''}` : undefined}
        footer={
          preview ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => downloadPdfBlob(preview.blob, preview.name)}>
                <Download /> Tải PDF
              </Button>
              <a href={preview.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs hover:bg-[var(--muted)]">
                <ExternalLink className="size-4" /> Mở tab mới
              </a>
              <Button
                size="sm"
                onClick={() => {
                  if (!printPdfBlob(preview.blob)) window.open(preview.url, '_blank');
                }}
              >
                <Printer /> In
              </Button>
            </>
          ) : null
        }
      >
        {preview ? <iframe title="Xem trước bản in" src={preview.url} className="h-[70vh] w-full rounded-lg border bg-white" /> : null}
      </Dialog>
    </>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="px-3.5 pb-1 pt-2.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{children}</div>;
}

function Tag({ children, tone }: { children: ReactNode; tone: 'teal' | 'violet' | 'slate' }) {
  const tones = {
    teal: 'bg-[var(--primary)]/10 text-[var(--primary-hover)] ring-[var(--primary)]/30 dark:bg-[var(--primary)]/20 dark:text-[var(--primary)] dark:ring-[var(--primary)]/40',
    violet: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900',
    slate: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  } as const;
  return <span className={cn('rounded px-1.5 py-px text-[10px] font-medium ring-1 ring-inset', tones[tone])}>{children}</span>;
}
