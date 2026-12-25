'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ClipboardList, FileSpreadsheet, FilterX,
  History, Pencil, Plus, RotateCcw, Search, Trash2, Upload, UserCheck,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared/page-header';
import { ExcelFilterTh } from '@/components/shared/excel-column-filter';
import { serializeColFilters, setColumnFilterState, extractColumnSort, type ColumnFilters } from '@/lib/excel-filter';
import { Button } from '@/components/ui/button';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/page-loading';
import { SearchSelect } from '@/components/ui/search-select';
import { TableScrollFrame } from '@/components/ui/table-scroll-frame';
import { apiFetch } from '@/lib/api';
import { filterValuesLoader } from '@/lib/filter-values';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatNumber } from '@/lib/utils';

/* ------------------------------------------------------------------ Hằng số */
const STATUSES = [
  { value: 'DANG_XU_LY', label: 'Đang xử lý', tone: 'warning' as const },
  { value: 'DA_XAC_NHAN_LOI', label: 'Đã xác nhận lỗi', tone: 'danger' as const },
  { value: 'CHO_DOI_CHIEU', label: 'Chờ đối chiếu', tone: 'info' as const },
  { value: 'DA_KET_THUC', label: 'Đã kết thúc ca', tone: 'success' as const },
];
const statusOf = (s: string) => STATUSES.find((x) => x.value === s) ?? { value: s, label: s, tone: 'muted' as const };

const FIELDS = [
  { key: 'maLk', label: 'Mã KCB (MA_LK) *' },
  { key: 'maThuoc', label: 'Mã thuốc' },
  { key: 'tenHoatChat', label: 'Tên hoạt chất' },
  { key: 'tenThuoc', label: 'Tên thuốc' },
  { key: 'maBenhHis', label: 'Mã bệnh HIS' },
  { key: 'maBenhYeuCau', label: 'Mã bệnh yêu cầu' },
  { key: 'maLoi', label: 'Mã lỗi' },
  { key: 'moTa', label: 'Mô tả (MO_TA)' },
] as const;
type FieldKey = (typeof FIELDS)[number]['key'];
type Mapping = Record<FieldKey, string>;

interface Session {
  id: number; name: string; note: string; fileName: string; sheetName: string; sheetNames?: string[];
  importedAt: string | null; totalCases: number; visibleTotal: number;
  statusCounts: Record<string, number>; createdByName: string | null; createdAt: string;
}
interface CaseRow {
  id: number; sessionId: number; sessionName: string | null; maLk: string; maThuoc: string;
  tenHoatChat: string; tenThuoc: string; maLoi: string; moTa?: string; sourceSheet?: string;
  status: string; statusLabel: string;
  assigneeId: number | null; assigneeName: string | null; createdAt: string;
}
interface Page<T> { items: T[]; total: number; page: number; pageSize: number; totalPages: number; }

const fileToBase64 = async (file: File): Promise<string> => {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
};

/* ------------------------------------------- Mã bệnh ICD10: chip + chú thích */
/** Cache tên bệnh theo mã chuẩn hoá — không tải toàn bộ danh mục, tra theo lô khi mở chi tiết. */
const icdCache = new Map<string, { found: boolean; name: string | null; chapterName?: string }>();
const normalizeCode = (c: string) => c.trim().toUpperCase().replace(/[†*]$/, '');
const splitCodes = (raw: string) => raw.split(';').map((c) => c.trim()).filter(Boolean);

async function prefetchIcd(codes: string[]): Promise<void> {
  const missing = [...new Set(codes.map(normalizeCode))].filter((c) => c && !icdCache.has(c));
  if (!missing.length) return;
  try {
    const rows = await apiFetch<any[]>('/icd10-codes/lookup-batch', { method: 'POST', body: { codes: missing } });
    for (const r of rows) icdCache.set(r.code, { found: !!r.found, name: r.name ?? null, chapterName: r.chapterName });
  } catch {
    for (const c of missing) icdCache.set(c, { found: false, name: null });
  }
}

function IcdCodes({ raw }: { raw: string }) {
  const codes = splitCodes(raw ?? '');
  const [, force] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    prefetchIcd(codes).then(() => { if (alive) force((n) => n + 1); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw]);
  if (!codes.length) return <span className="text-[var(--muted-foreground)]">—</span>;
  const sel = selected ? icdCache.get(normalizeCode(selected)) : undefined;
  return (
    <span className="block">
      <span className="flex flex-wrap gap-1">
        {codes.map((code, i) => {
          const info = icdCache.get(normalizeCode(code));
          const active = selected === code;
          return (
            <button key={`${code}-${i}`} type="button"
              title={info?.found ? `${code} — ${info.name}` : info ? 'Không có trong danh mục ICD10' : 'Đang tra cứu…'}
              onClick={() => setSelected(active ? null : code)}
              className={`rounded border px-1.5 py-0.5 font-mono text-[12px] font-semibold transition-colors ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary-lt)] text-[var(--accent-foreground)] underline decoration-2 underline-offset-2'
                  : 'border-[var(--border)] bg-[var(--muted)]/60 hover:border-[var(--primary)] hover:text-[var(--accent-foreground)]'
              }`}>
              {code}
            </button>
          );
        })}
      </span>
      {selected && (
        <span className="mt-1.5 block rounded border border-[var(--border)] bg-[var(--muted)]/50 px-2 py-1 text-[12.5px]">
          <b className="font-mono underline decoration-[var(--primary)] decoration-2 underline-offset-2">{selected}</b>
          {' — '}
          {sel === undefined ? 'Đang tra cứu danh mục ICD10…'
            : sel.found ? <>{sel.name}{sel.chapterName ? <span className="text-[var(--muted-foreground)]"> · {sel.chapterName}</span> : null}</>
            : <span className="text-red-600 dark:text-red-400">Không có trong danh mục ICD10</span>}
        </span>
      )}
    </span>
  );
}

/* ------------------------------------------------------------ Hộp thoại nhập Excel */
function ImportDialog({ open, session, onClose, onDone }: {
  open: boolean; session: Session | null; onClose: () => void; onDone: (sessionId: number) => void;
}) {
  const [fileName, setFileName] = useState('');
  const [contentBase64, setContentBase64] = useState('');
  const [inspect, setInspect] = useState<any>(null);
  const [selectedSheets, setSelectedSheets] = useState<string[]>([]);
  const [mappings, setMappings] = useState<Record<string, Mapping>>({});
  const [preview, setPreview] = useState<any>(null);
  const [sessionName, setSessionName] = useState('');
  const [saveConfig, setSaveConfig] = useState<'' | 'mine' | 'global'>('mine');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setFileName(''); setContentBase64(''); setInspect(null); setSelectedSheets([]);
      setMappings({}); setPreview(null); setSessionName('');
    }
  }, [open]);

  const selections = selectedSheets.map((sheetName) => ({ sheetName, columnMapping: mappings[sheetName] }));
  const missingMaLk = selectedSheets.filter((n) => !mappings[n]?.maLk);
  const canSubmit = !!inspect && selectedSheets.length > 0 && missingMaLk.length === 0;

  const onFile = async (file: File) => {
    setBusy(true);
    try {
      const b64 = await fileToBase64(file);
      const data = await apiFetch<any>('/bhyt/import/inspect', {
        method: 'POST', body: { fileName: file.name, contentBase64: b64 },
      });
      setFileName(file.name); setContentBase64(b64); setInspect(data);
      const preferred: string[] = data.preferredSheets?.length ? data.preferredSheets : [data.preferredSheet];
      setSelectedSheets(preferred);
      setMappings(Object.fromEntries(data.sheets.map((sh: any) => [sh.name, sh.suggestedMapping])));
      setSessionName(session ? '' : file.name.replace(/\.(xlsx|xls)$/i, ''));
      setPreview(null);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const toggleSheet = (name: string, checked: boolean) => {
    setPreview(null);
    setSelectedSheets((prev) => checked
      ? [...prev, name]
      : prev.filter((n) => n !== name));
  };

  const doPreview = async () => {
    setBusy(true);
    try {
      setPreview(await apiFetch('/bhyt/import/preview', {
        method: 'POST',
        body: { contentBase64, sheets: selections, sessionId: session?.id },
      }));
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const doImport = async () => {
    setBusy(true);
    try {
      const r = await apiFetch<any>('/bhyt/import/apply', {
        method: 'POST',
        body: {
          fileName, contentBase64, sheets: selections,
          sessionId: session?.id, sessionName: session ? undefined : sessionName,
          saveConfig: saveConfig || undefined,
        },
      });
      const perSheet = (r.sheets ?? []).map((x: any) => `${x.sheetName}: ${x.imported} ca`).join(' · ');
      toast.success(`Nhập xong ${r.imported} ca mới, ${r.duplicates} trùng, ${r.invalid} dòng lỗi${perSheet ? ` (${perSheet})` : ''}`);
      onDone(r.sessionId);
      onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const configSheets: string[] = inspect?.config?.sheets?.map((x: any) => x.sheetName)
    ?? (inspect?.config?.sheetName ? [inspect.config.sheetName] : []);

  return (
    <Dialog open={open} onClose={onClose} size="xl"
      title={session ? `Nhập Excel vào phiên "${session.name}"` : 'Nhập Excel cảnh báo BHYT'}
      footer={<div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Hủy</Button>
        {inspect && <Button variant="outline" disabled={busy || !canSubmit} onClick={doPreview}>Xem trước</Button>}
        {inspect && <Button disabled={busy || !canSubmit} onClick={doImport}><Upload /> Nhập vào phiên</Button>}
      </div>}>
      <div className="space-y-4 text-sm">
        <label className="flex cursor-pointer items-center gap-2 rounded border border-dashed border-[var(--border)] px-3 py-3 hover:bg-[var(--muted)]/50">
          <FileSpreadsheet className="h-5 w-5 text-[var(--accent-foreground)]" />
          <span>{fileName || 'Chọn file Excel (.xlsx) — có thể nhập nhiều sheet cùng lúc, vd WARN_DM05 + WARN_DM07'}</span>
          <input type="file" accept=".xlsx,.xls" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
        </label>
        {busy && !inspect && <p className="text-[var(--muted-foreground)]">Đang đọc file…</p>}
        {inspect && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  Sheet dữ liệu — tích chọn một hoặc nhiều sheet ({selectedSheets.length} đã chọn)
                </div>
                <div className="max-h-44 space-y-1 overflow-auto rounded border border-[var(--border)] p-2">
                  {inspect.sheets.map((sh: any) => (
                    <label key={sh.name}
                      className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-[var(--muted)]/60 ${selectedSheets.includes(sh.name) ? 'bg-[var(--primary-lt)]/70' : ''}`}>
                      <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]"
                        checked={selectedSheets.includes(sh.name)}
                        onChange={(e) => toggleSheet(sh.name, e.target.checked)} />
                      <span className="font-mono text-[13px] font-semibold">{sh.name}</span>
                      <span className="text-[12px] text-[var(--muted-foreground)]">{formatNumber(sh.rowCount)} dòng dữ liệu</span>
                    </label>
                  ))}
                </div>
                {!selectedSheets.length && (
                  <p className="mt-1 text-[13px] text-red-600 dark:text-red-400">Chưa chọn sheet nào để nhập.</p>
                )}
              </div>
              {!session && (
                <div>
                  <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Tên phiên làm việc</div>
                  <Input value={sessionName} onChange={(e) => setSessionName(e.target.value)}
                    placeholder="Mặc định theo tên file" />
                  <p className="mt-2 text-[12.5px] text-[var(--muted-foreground)]">
                    Các sheet đã chọn nhập chung vào một phiên; mỗi ca ghi rõ sheet nguồn để lọc/đối chiếu.
                  </p>
                </div>
              )}
            </div>
            {selectedSheets.map((sheetName, sheetIdx) => {
              const sheet = inspect.sheets.find((sh: any) => sh.name === sheetName);
              const mapping = mappings[sheetName];
              if (!sheet || !mapping) return null;
              return (
                <details key={sheetName} open={sheetIdx === 0}
                  className="rounded border border-[var(--border)]">
                  <summary className="cursor-pointer px-3 py-2 text-[13px] font-semibold">
                    Ánh xạ cột — <span className="font-mono">{sheetName}</span>
                    <span className="ml-2 font-normal text-[var(--muted-foreground)]">
                      {formatNumber(sheet.rowCount)} dòng · tự nhận diện, chỉnh lại nếu file đổi tiêu đề
                    </span>
                    {!mapping.maLk && <span className="ml-2 font-normal text-red-600 dark:text-red-400">chưa ánh xạ Mã KCB *</span>}
                  </summary>
                  <div className="grid gap-2 border-t border-[var(--border)] p-3 sm:grid-cols-2">
                    {FIELDS.map((f) => (
                      <div key={f.key} className="flex items-center gap-2">
                        <span className="w-36 shrink-0 text-[13px]">{f.label}</span>
                        <div className="min-w-0 flex-1">
                          <SearchSelect value={mapping[f.key]} searchPlaceholder="Gõ tìm cột…"
                            placeholder="— Không dùng —"
                            onChange={(v) => {
                              setMappings({ ...mappings, [sheetName]: { ...mapping, [f.key]: v } });
                              setPreview(null);
                            }}
                            options={sheet.headers.map((h: string) => ({ value: h, label: h }))} />
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              );
            })}
            <label className="flex flex-wrap items-center gap-2 text-[13px]">
              <span>Lưu danh sách sheet + ánh xạ làm mặc định:</span>
              <Select className="w-52" value={saveConfig} onChange={(e) => setSaveConfig(e.target.value as any)}>
                <option value="mine">Cho riêng tôi</option>
                <option value="global">Cho toàn hệ thống</option>
                <option value="">Không lưu</option>
              </Select>
              {inspect.config && <span className="text-[var(--muted-foreground)]">
                (mặc định hiện tại: {configSheets.join(', ')} · {inspect.config.source === 'mine' ? 'của tôi' : inspect.config.source === 'global' ? 'toàn hệ thống' : 'hệ thống'})
              </span>}
            </label>
            {preview && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Badge tone="success">Nạp được {formatNumber(preview.importable)}</Badge>
                  <Badge tone="warning">Trùng {formatNumber(preview.duplicates)}</Badge>
                  <Badge tone="danger">Dòng lỗi {formatNumber(preview.invalid)}</Badge>
                  <span className="text-[var(--muted-foreground)]">Tổng {formatNumber(preview.totalRows)} dòng · {(preview.sheetNames ?? []).join(', ')}</span>
                </div>
                <div className="overflow-auto rounded border border-[var(--border)]">
                  <table className="w-full min-w-[520px] text-[12.5px]">
                    <thead><tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
                      <th className="px-2 py-1.5">Sheet</th><th className="px-2 py-1.5">Tổng dòng</th>
                      <th className="px-2 py-1.5">Nạp được</th><th className="px-2 py-1.5">Trùng</th>
                      <th className="px-2 py-1.5">Dòng lỗi</th>
                    </tr></thead>
                    <tbody>{(preview.sheets ?? []).map((x: any) => (
                      <tr key={x.sheetName} className="border-b border-[var(--border)]/60">
                        <td className="px-2 py-1 font-mono font-semibold">{x.sheetName}</td>
                        <td className="px-2 py-1">{formatNumber(x.totalRows)}</td>
                        <td className="px-2 py-1 font-semibold text-[var(--accent-foreground)]">{formatNumber(x.importable)}</td>
                        <td className="px-2 py-1">{formatNumber(x.duplicates)}</td>
                        <td className="px-2 py-1">{formatNumber(x.invalid)}</td>
                      </tr>))}
                    </tbody>
                  </table>
                </div>
                {preview.invalidRows?.length > 0 && (
                  <p className="text-[13px] text-red-600 dark:text-red-400">
                    Dòng lỗi: {preview.invalidRows.map((r: any) => `${r.sheetName ?? ''} dòng ${r.row} (${r.reason})`).join(', ')}
                  </p>
                )}
                <div className="max-h-64 overflow-auto rounded border border-[var(--border)]">
                  <table className="w-full min-w-[720px] text-[12.5px]">
                    <thead><tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
                      <th className="px-2 py-1.5">Sheet nguồn</th><th className="px-2 py-1.5">Mã KCB</th>
                      <th className="px-2 py-1.5">Mã thuốc</th><th className="px-2 py-1.5">Tên thuốc</th>
                      <th className="px-2 py-1.5">Mã bệnh HIS</th><th className="px-2 py-1.5">Mã bệnh YC</th>
                      <th className="px-2 py-1.5">Mã lỗi / Mô tả</th>
                    </tr></thead>
                    <tbody>{preview.preview.map((r: any, i: number) => (
                      <tr key={i} className="border-b border-[var(--border)]/60">
                        <td className="px-2 py-1 font-mono">{r.sourceSheet}</td>
                        <td className="px-2 py-1 font-mono">{r.maLk}</td><td className="px-2 py-1 font-mono">{r.maThuoc}</td>
                        <td className="px-2 py-1">{r.tenThuoc}</td><td className="px-2 py-1 font-mono">{r.maBenhHis}</td>
                        <td className="px-2 py-1 font-mono">{r.maBenhYeuCau}</td>
                        <td className="px-2 py-1">{r.maLoi || r.moTa}</td>
                      </tr>))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------ Chi tiết ca */
const ACTION_UI: Record<string, { label: string; variant: 'default' | 'success' | 'outline' }> = {
  'confirm-error': { label: 'Xác nhận lỗi', variant: 'default' },
  'fix-done': { label: 'Sửa hoàn tất', variant: 'success' },
  reconcile: { label: 'Xác nhận đối chiếu', variant: 'success' },
  revert: { label: 'Hoàn lùi', variant: 'outline' },
};

function CaseDetailDialog({ caseId, onClose }: { caseId: number | null; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: ['bhyt-case', caseId], enabled: !!caseId,
    queryFn: () => apiFetch<any>(`/bhyt/cases/${caseId}`),
  });
  const d = detail.data;
  const canAssign = !!d?.canAssign;
  const assignees = useQuery({
    queryKey: ['bhyt-assignees'], enabled: !!caseId && canAssign,
    queryFn: () => apiFetch<any[]>('/bhyt/assignees'),
  });
  const [assigneeId, setAssigneeId] = useState('');
  const [note, setNote] = useState('');
  const [actionNote, setActionNote] = useState('');
  useEffect(() => {
    if (d) { setAssigneeId(d.assigneeId ? String(d.assigneeId) : ''); setNote(d.note ?? ''); setActionNote(''); }
  }, [d?.id, d?.assigneeId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (d) void prefetchIcd([...splitCodes(d.maBenhHis ?? ''), ...splitCodes(d.maBenhYeuCau ?? '')]);
  }, [d?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['bhyt-case', caseId] });
    qc.invalidateQueries({ queryKey: ['bhyt-cases'] });
    qc.invalidateQueries({ queryKey: ['bhyt-stats'] });
    qc.invalidateQueries({ queryKey: ['bhyt-sessions'] });
  };
  const assignMut = useMutation({
    mutationFn: () => apiFetch(`/bhyt/cases/${caseId}/assign`, {
      method: 'POST', body: { assigneeId: assigneeId ? Number(assigneeId) : null },
    }),
    onSuccess: () => { toast.success('Đã cập nhật người xử lý'); invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const transitionMut = useMutation({
    mutationFn: (action: string) => apiFetch(`/bhyt/cases/${caseId}/transition`, {
      method: 'POST', body: { action, note: actionNote.trim() },
    }),
    onSuccess: (_r, action) => { toast.success(`Đã ${ACTION_UI[action].label.toLowerCase()}`); setActionNote(''); invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const noteMut = useMutation({
    mutationFn: () => apiFetch(`/bhyt/cases/${caseId}/note`, { method: 'PATCH', body: { note } }),
    onSuccess: () => { toast.success('Đã lưu ghi chú'); invalidate(); },
    onError: (e) => toast.error((e as Error).message),
  });

  const info: [string, React.ReactNode][] = d ? [
    ['Mã KCB (MA_LK)', <span key="lk" className="font-mono font-semibold">{d.maLk}</span>],
    ['Mã thuốc', <span key="mt" className="font-mono">{d.maThuoc || '—'}</span>],
    ['Tên hoạt chất', d.tenHoatChat || '—'],
    ['Tên thuốc', d.tenThuoc || '—'],
    ['Mã bệnh HIS', <IcdCodes key="his" raw={d.maBenhHis} />],
    ['Mã bệnh yêu cầu', <IcdCodes key="yc" raw={d.maBenhYeuCau} />],
    ['Mã lỗi', <span key="ml" className="font-mono font-semibold">{d.maLoi || '—'}</span>],
    ['Mô tả (MO_TA)', d.moTa || '—'],
    ['Sheet nguồn', <span key="sheet" className="font-mono font-semibold">{d.sourceSheet || d.session?.sheetName || '—'}</span>],
    ['Trạng thái', <Badge key="st" tone={statusOf(d.status).tone}>{d.statusLabel}</Badge>],
    ['Phiên làm việc', d.session ? `${d.session.name}${(d.session.sheetNames?.length ? d.session.sheetNames.join(', ') : d.session.sheetName) ? ` · sheet ${d.session.sheetNames?.length ? d.session.sheetNames.join(', ') : d.session.sheetName}` : ''}` : '—'],
    ['Ngày giờ nhập', formatDateTime(d.session?.importedAt ?? d.createdAt)],
    ['Người xử lý', d.assignee ? `${d.assignee.fullName}${d.assignee.title ? ` · ${d.assignee.title}` : ''}` : 'Chưa gán'],
    ['Gán lúc', d.assignedAt ? `${formatDateTime(d.assignedAt)}${d.assignedByUser ? ` · bởi ${d.assignedByUser.fullName}` : ''}` : '—'],
    ['Xác nhận lỗi', d.confirmedErrorAt ? `${formatDateTime(d.confirmedErrorAt)}${d.confirmedErrorByUser ? ` · ${d.confirmedErrorByUser.fullName}` : ''}` : '—'],
    ['Sửa hoàn tất', d.fixedAt ? `${formatDateTime(d.fixedAt)}${d.fixedByUser ? ` · ${d.fixedByUser.fullName}` : ''}` : '—'],
    ['Xác nhận đối chiếu', d.reconciledAt ? `${formatDateTime(d.reconciledAt)}${d.reconciledByUser ? ` · ${d.reconciledByUser.fullName}` : ''}` : '—'],
  ] : [];

  return (
    <Dialog open={!!caseId} onClose={onClose} size="lg"
      title={d ? `Chi tiết ca BHYT — ${d.maLk}` : 'Chi tiết ca BHYT'}
      footer={<div className="flex flex-wrap items-center justify-end gap-2">
        {d?.availableActions?.includes('revert') && (
          <Button variant="outline" disabled={transitionMut.isPending}
            onClick={() => transitionMut.mutate('revert')}><RotateCcw /> Hoàn lùi</Button>
        )}
        {(d?.availableActions ?? []).filter((a: string) => a !== 'revert').map((a: string) => (
          <Button key={a} variant={ACTION_UI[a].variant} disabled={transitionMut.isPending}
            onClick={() => transitionMut.mutate(a)}><CheckCircle2 /> {ACTION_UI[a].label}</Button>
        ))}
        <Button variant="outline" onClick={onClose}>Đóng</Button>
      </div>}>
      {detail.isLoading ? <div className="space-y-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
      : detail.isError ? <EmptyState title="Không mở được ca" description={(detail.error as Error).message} />
      : d && (
        <div className="space-y-4 text-sm">
          <dl className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
            {info.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{k}</dt>
                <dd className="mt-0.5 font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-[12.5px] text-[var(--muted-foreground)]">
            Bấm vào từng mã bệnh để xem tên bệnh theo danh mục ICD10.
          </p>
          {canAssign && (
            <div className="rounded border border-[var(--border)] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                <UserCheck className="h-4 w-4" /> Gán nhân viên xử lý
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="min-w-56 flex-1">
                  <SearchSelect value={assigneeId} onChange={setAssigneeId}
                    placeholder="— Chưa gán —" searchPlaceholder="Gõ tìm nhân viên (không dấu)…"
                    options={(assignees.data ?? []).map((u) => ({
                      value: String(u.id),
                      label: `${u.fullName}${u.isDoctor ? ' · BHYT-BS' : ''}`,
                      hint: [u.title, u.departmentName, u.username].filter(Boolean).join(' · '),
                    }))} />
                </div>
                <Button disabled={assignMut.isPending || assigneeId === String(d.assigneeId ?? '')}
                  onClick={() => assignMut.mutate()}>Lưu gán</Button>
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Ghi chú ca</div>
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú xử lý…" />
              <Button className="mt-1.5" variant="outline" size="sm"
                disabled={noteMut.isPending || note === (d.note ?? '')} onClick={() => noteMut.mutate()}>Lưu ghi chú</Button>
            </div>
            <div>
              <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Lý do / ghi chú bước chuyển</div>
              <Textarea rows={2} value={actionNote} onChange={(e) => setActionNote(e.target.value)}
                placeholder="Áp dụng khi bấm Xác nhận lỗi / Sửa hoàn tất / Đối chiếu / Hoàn lùi…" />
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
              <History className="h-4 w-4" /> Lịch sử ca
            </div>
            <div className="max-h-52 space-y-1 overflow-auto">
              {(d.events ?? []).slice().reverse().map((e: any) => (
                <div key={e.id} className="flex flex-wrap gap-x-2 border-b border-[var(--border)]/60 py-1 text-[12.5px]">
                  <span className="text-[var(--muted-foreground)]">{formatDateTime(e.createdAt)}</span>
                  <span className="font-medium">{e.actorName || 'Hệ thống'}</span>
                  <span>
                    {e.fromStatusLabel && e.toStatusLabel && e.fromStatus !== e.toStatus
                      ? `${e.fromStatusLabel} → ${e.toStatusLabel}` : ''}
                    {e.note ? `${e.fromStatus !== e.toStatus ? ' · ' : ''}${e.note}` : ''}
                  </span>
                </div>
              ))}
              {!d.events?.length && <p className="text-[var(--muted-foreground)]">Chưa có lịch sử.</p>}
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/* ------------------------------------------------------------ Danh sách ca (bộ lọc kiểu Excel) */
function CaseList({ sessionId, showSessionColumn, onOpenCase, initialQ = '' }: {
  sessionId: number | null; showSessionColumn?: boolean; onOpenCase: (id: number) => void; initialQ?: string;
}) {
  const can = useAuth((s) => s.can);
  const canFilterAssignee = can('bhyt.manage') || can('bhyt.assign');
  const [status, setStatus] = useState('');
  const [maLoi, setMaLoi] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [q, setQ] = useState(initialQ);
  const [debounced, setDebounced] = useState(initialQ);
  const [page, setPage] = useState(1);
  const [colFilters, setColFilters] = useState<ColumnFilters>({});
  useEffect(() => { const t = setTimeout(() => { setDebounced(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(1); }, [sessionId]);
  useEffect(() => { setQ(initialQ); setDebounced(initialQ); setPage(1); }, [initialQ]);

  const statsParams = new URLSearchParams();
  if (sessionId) statsParams.set('sessionId', String(sessionId));
  const stats = useQuery({
    queryKey: ['bhyt-stats', statsParams.toString()],
    queryFn: () => apiFetch<any>(`/bhyt/stats?${statsParams}`),
  });
  const assignees = useQuery({
    queryKey: ['bhyt-assignees'], enabled: canFilterAssignee,
    queryFn: () => apiFetch<any[]>('/bhyt/assignees'),
  });

  const params = new URLSearchParams({ page: String(page), pageSize: '50' });
  if (sessionId) params.set('sessionId', String(sessionId));
  if (status) params.set('status', status);
  if (maLoi) params.set('maLoi', maLoi);
  if (assigneeId) params.set('assigneeId', assigneeId);
  if (debounced) params.set('q', debounced);
  const colSer = serializeColFilters(colFilters, { includeSort: false });
  if (colSer) params.set('colFilters', colSer);
  const colSort = extractColumnSort(colFilters);
  if (colSort) { params.set('sortBy', colSort.sortBy); params.set('sortDir', colSort.sortDir); }
  const list = useQuery({
    queryKey: ['bhyt-cases', params.toString()],
    queryFn: () => apiFetch<Page<CaseRow>>(`/bhyt/cases?${params}`),
  });
  const counts = stats.data?.statusCounts ?? {};
  const hasFilter = !!(status || maLoi || assigneeId || debounced || Object.keys(colFilters).length);

  return (
    <Card>
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--border)] p-3">
        <button type="button" onClick={() => { setStatus(''); setPage(1); }}
          className={`rounded-full border px-3 py-1 text-[12.5px] font-medium ${!status ? 'border-[var(--primary)] bg-[var(--primary-lt)] text-[var(--accent-foreground)]' : 'border-[var(--border)] hover:bg-[var(--muted)]'}`}>
          Tất cả · {formatNumber(stats.data?.total ?? 0)}
        </button>
        {STATUSES.map((s) => (
          <button key={s.value} type="button" onClick={() => { setStatus(s.value); setPage(1); }}
            className={`rounded-full border px-3 py-1 text-[12.5px] font-medium ${status === s.value ? 'border-[var(--primary)] bg-[var(--primary-lt)] text-[var(--accent-foreground)]' : 'border-[var(--border)] hover:bg-[var(--muted)]'}`}>
            {s.label} · {formatNumber(counts[s.value] ?? 0)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-3">
        <div className="relative min-w-52 flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-[var(--muted-foreground)]" />
          <Input className="pl-8" placeholder="Tìm mã KCB, mã thuốc, tên thuốc, mô tả, sheet nguồn…"
            value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="w-48">
          <SearchSelect value={maLoi} placeholder="Tất cả mã lỗi" searchPlaceholder="Gõ tìm mã lỗi…"
            onChange={(v) => { setMaLoi(v); setPage(1); }}
            options={(stats.data?.errorCodes ?? []).map((e: any) => ({
              value: e.maLoi, label: e.maLoi, hint: `${formatNumber(e.total)} ca`,
            }))} />
        </div>
        {canFilterAssignee && (
          <div className="w-56">
            <SearchSelect value={assigneeId} placeholder="Tất cả nhân viên" searchPlaceholder="Gõ tìm nhân viên…"
              onChange={(v) => { setAssigneeId(v); setPage(1); }}
              options={[
                { value: 'none', label: 'Chưa gán nhân viên' },
                ...(assignees.data ?? []).map((u) => ({
                  value: String(u.id), label: u.fullName,
                  hint: [u.title, u.departmentName].filter(Boolean).join(' · '),
                })),
              ]} />
          </div>
        )}
        {hasFilter && (
          <Button variant="outline" onClick={() => { setStatus(''); setMaLoi(''); setAssigneeId(''); setQ(''); setColFilters({}); setPage(1); }}>
            <FilterX /> Xoá lọc
          </Button>
        )}
      </div>
      {list.isLoading ? <div className="space-y-2 p-4">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
      : !list.data?.items.length ? (
        <EmptyState title="Không có ca phù hợp"
          description={hasFilter ? 'Thử đổi bộ lọc hoặc từ khoá.' : 'Chưa có ca nào — nhập Excel vào phiên làm việc để bắt đầu.'} />
      ) : (
        <TableScrollFrame>
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
              {([
                ['maLk', 'Mã KCB', 'text', undefined],
                ['maThuoc', 'Mã thuốc', 'text', undefined],
                ['tenHoatChat', 'Tên hoạt chất', 'text', undefined],
                ['tenThuoc', 'Tên thuốc', 'text', undefined],
                ['maLoi', 'Mã lỗi', 'select', (stats.data?.errorCodes ?? []).map((e: any) => ({ value: e.maLoi, count: e.total }))],
                ['assigneeName', 'Nhân viên', 'select', [{ value: '', label: '(Chưa gán)' }, ...(assignees.data ?? []).map((u: any) => u.fullName)]],
                ...(showSessionColumn ? [['sessionName', 'Phiên', 'text', undefined]] : []),
                ['status', 'Trạng thái', 'select', STATUSES.map((st) => ({ value: st.value, label: st.label }))],
                ['sourceSheet', 'Sheet nguồn', 'text', undefined],
                ['createdAt', 'Ngày nhập', 'date', undefined],
              ] as unknown as [string,string,string,unknown][]).map(([key, label, type, options]) => (
                <ExcelFilterTh key={key} label={label} type={type as never} options={options as never} loadOptions={filterValuesLoader('/bhyt/cases', params, key)}
                  thClassName="px-4 py-2.5" value={colFilters[key]}
                  onChange={(next) => { setColFilters((cur) => setColumnFilterState(cur, key, next)); setPage(1); }} />
              ))}
            </tr></thead>
            <tbody>
              {list.data.items.map((r) => (
                <tr key={r.id} onClick={() => onOpenCase(r.id)} tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter') onOpenCase(r.id); }}
                  className="cursor-pointer border-b border-[var(--border)] hover:bg-[var(--muted)]/50">
                  <td className="px-4 py-2">
                    <div className="font-mono text-[13px] font-semibold text-[var(--accent-foreground)]">{r.maLk}</div>
                    {r.sourceSheet && <div className="font-mono text-[11px] text-[var(--muted-foreground)]">{r.sourceSheet}</div>}
                  </td>
                  <td className="px-4 py-2 font-mono text-[13px]">{r.maThuoc || '—'}</td>
                  <td className="px-4 py-2">{r.tenHoatChat || '—'}</td>
                  <td className="px-4 py-2">{r.tenThuoc || '—'}</td>
                  <td className="px-4 py-2">
                    <div className="font-mono text-[13px] font-semibold">{r.maLoi || r.sourceSheet || '—'}</div>
                    {r.moTa && <div className="max-w-56 truncate text-[12px] text-[var(--muted-foreground)]" title={r.moTa}>{r.moTa}</div>}
                  </td>
                  <td className="px-4 py-2">{r.assigneeName ?? <span className="text-[var(--muted-foreground)]">Chưa gán</span>}</td>
                  {showSessionColumn && <td className="px-4 py-2 text-[13px]">{r.sessionName ?? '—'}</td>}
                  <td className="px-4 py-2"><Badge tone={statusOf(r.status).tone}>{r.statusLabel}</Badge></td>
                  <td className="px-4 py-2 font-mono text-[12px]">{r.sourceSheet || '—'}</td>
                  <td className="px-4 py-2 text-[13px]">{formatDateTime(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollFrame>
      )}
      {list.data && list.data.totalPages > 1 && (
        <div className="flex items-center justify-between p-3 text-sm">
          <span className="text-[var(--muted-foreground)]">
            Trang {list.data.page}/{list.data.totalPages} · {formatNumber(list.data.total)} ca
          </span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft /> Trước</Button>
            <Button variant="outline" disabled={page >= list.data.totalPages} onClick={() => setPage(page + 1)}>Sau <ChevronRight /></Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------ Trang chính */
function BhytContent() {
  const params = useSearchParams();
  const can = useAuth((s) => s.can);
  const qc = useQueryClient();
  const canManage = can('bhyt.manage');
  const isDoctor = can('bhyt.doctor') && !canManage;
  const [tab, setTab] = useState<'phien' | 'tong'>(params.get('tab') === 'tong' ? 'tong' : 'phien');
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(
    params.get('session') ? Number(params.get('session')) : null,
  );
  const [caseId, setCaseId] = useState<number | null>(params.get('case') ? Number(params.get('case')) : null);
  const [sessionForm, setSessionForm] = useState<{ id?: number; name: string; note: string } | null>(null);
  const [importTarget, setImportTarget] = useState<Session | null | undefined>(undefined);
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionsCollapsed, setSessionsCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem('qlbs.bhyt.sessionsCollapsed') === '1'; } catch { return false; }
  });
  const [sessionColFilters, setSessionColFilters] = useState<ColumnFilters>({});
  const toggleSessionsCollapsed = () => setSessionsCollapsed((v) => {
    try { localStorage.setItem('qlbs.bhyt.sessionsCollapsed', v ? '0' : '1'); } catch { /* bỏ qua */ }
    return !v;
  });

  useEffect(() => { setTab(params.get('tab') === 'tong' ? 'tong' : 'phien'); }, [params]);
  useEffect(() => {
    const c = params.get('case');
    if (c) setCaseId(Number(c));
  }, [params]);
  const sessionParams = new URLSearchParams({ page: String(sessionPage), pageSize: '5' });
  const sessionColSer = serializeColFilters(sessionColFilters, { includeSort: false });
  if (sessionColSer) sessionParams.set('colFilters', sessionColSer);
  const sessionSort = extractColumnSort(sessionColFilters);
  if (sessionSort) { sessionParams.set('sortBy', sessionSort.sortBy); sessionParams.set('sortDir', sessionSort.sortDir); }
  const sessions = useQuery({
    queryKey: ['bhyt-sessions', sessionParams.toString()],
    queryFn: () => apiFetch<Page<Session>>(`/bhyt/sessions?${sessionParams}`),
  });
  const sessionItems = sessions.data?.items ?? [];
  const selectedSession = useMemo(
    () => sessionItems.find((s) => s.id === selectedSessionId) ?? null,
    [sessionItems, selectedSessionId],
  );

  const [lastSelected, setLastSelected] = useState<Session | null>(null);
  useEffect(() => { if (selectedSession) setLastSelected(selectedSession); }, [selectedSession]);
  const shownSession = selectedSession ?? (selectedSessionId ? lastSelected : null);
  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['bhyt-sessions'] });
    qc.invalidateQueries({ queryKey: ['bhyt-cases'] });
    qc.invalidateQueries({ queryKey: ['bhyt-stats'] });
  };
  const sessionMut = useMutation({
    mutationFn: (f: NonNullable<typeof sessionForm>) => f.id
      ? apiFetch(`/bhyt/sessions/${f.id}`, { method: 'PUT', body: f })
      : apiFetch('/bhyt/sessions', { method: 'POST', body: f }),
    onSuccess: () => { toast.success('Đã lưu phiên làm việc'); setSessionForm(null); invalidateAll(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const deleteMut = useMutation({
    mutationFn: (s: Session) => apiFetch(`/bhyt/sessions/${s.id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Đã xoá phiên'); setDeleteTarget(null); setSelectedSessionId(null); invalidateAll(); },
    onError: (e) => toast.error((e as Error).message),
  });

  if (sessions.isLoading) return <PageLoading label="Đang tải phân hệ BHYT…" />;

  return (
    <>
      <PageHeader title="BHYT — Xử lý cảnh báo danh mục"
        description={isDoctor
          ? 'Ca lỗi BHYT được gán cho bạn: xác nhận lỗi, sửa hoàn tất.'
          : 'Phiên làm việc nhập Excel cảnh báo, gán ca cho bác sĩ, đối chiếu kết thúc ca.'}
        actions={canManage ? <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setSessionForm({ name: '', note: '' })}><Plus /> Tạo phiên</Button>
          <Button onClick={() => setImportTarget(null)}><Upload /> Nhập Excel</Button>
        </div> : undefined} />

      <div className="mb-4 flex flex-wrap gap-1.5">
        {([['phien', 'Phiên làm việc'], ['tong', 'Danh sách tổng']] as const).map(([v, label]) => (
          <button key={v} type="button" onClick={() => setTab(v)}
            className={`rounded-full border px-4 py-1.5 text-[13px] font-medium ${tab === v ? 'border-[var(--primary)] bg-[var(--primary-lt)] text-[var(--accent-foreground)]' : 'border-[var(--border)] hover:bg-[var(--muted)]'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'tong' ? (
        <CaseList initialQ={params.get('q') ?? ''} sessionId={null} showSessionColumn onOpenCase={setCaseId} />
      ) : (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-3 text-[13px] font-semibold">
              <span>
                Phiên làm việc ({formatNumber(sessions.data?.total ?? 0)})
                <span className="ml-2 font-normal text-[var(--muted-foreground)]">
                  {sessionsCollapsed && shownSession ? `Đang chọn: ${shownSession.name}` : 'Ấn vào phiên để xem danh sách ca / nhập Excel'}
                </span>
              </span>
              <Button variant="outline" size="sm" aria-expanded={!sessionsCollapsed} onClick={toggleSessionsCollapsed}>
                {sessionsCollapsed ? <><ChevronDown /> Hiện danh sách phiên</> : <><ChevronUp /> Thu nhỏ danh sách phiên</>}
              </Button>
            </div>
            {sessionsCollapsed ? null : !sessionItems.length ? (
              <EmptyState title="Chưa có phiên làm việc"
                description={canManage ? 'Tạo phiên trước, hoặc nhập Excel để phiên tự tạo theo tên file.' : 'Chưa có ca nào được gán cho bạn.'} />
            ) : (
              <TableScrollFrame>
                <table className="w-full min-w-[860px] text-sm">
                  <thead><tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
                    {([
                      ['name', 'Phiên làm việc', 'text'],
                      ['fileName', 'File / sheet', 'text'],
                      ['importedAt', 'Ngày giờ nhập', 'date'],
                      ['visibleTotal', 'Tiến độ ca', 'number'],
                    ] as const).map(([key, label, type]) => (
                      <ExcelFilterTh key={key} label={label} type={type} thClassName="px-4 py-2.5" loadOptions={filterValuesLoader('/bhyt/sessions', sessionParams, key)}
                        value={sessionColFilters[key]}
                        onChange={(next) => { setSessionColFilters((cur) => setColumnFilterState(cur, key, next)); setSessionPage(1); }} />
                    ))}
                    <th className="px-4 py-2.5 text-right">Thao tác</th>
                  </tr></thead>
                  <tbody>
                    {sessionItems.map((s) => (
                      <tr key={s.id} onClick={() => setSelectedSessionId(s.id === selectedSessionId ? null : s.id)}
                        className={`cursor-pointer border-b border-[var(--border)] hover:bg-[var(--muted)]/50 ${s.id === selectedSessionId ? 'bg-[var(--primary-lt)]/60' : ''}`}>
                        <td className="px-4 py-2">
                          <div className="font-semibold">{s.name}</div>
                          <div className="text-[12px] text-[var(--muted-foreground)]">
                            {s.createdByName ? `Tạo bởi ${s.createdByName} · ` : ''}{formatDateTime(s.createdAt)}
                            {s.note ? ` · ${s.note}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-2 text-[13px]">
                          {s.fileName ? <>{s.fileName}<div className="text-[12px] text-[var(--muted-foreground)]">Sheet {s.sheetNames?.length ? s.sheetNames.join(', ') : s.sheetName}</div></> : 'Chưa nhập file'}
                        </td>
                        <td className="px-4 py-2 text-[13px]">{formatDateTime(s.importedAt)}</td>
                        <td className="px-4 py-2">
                          <div className="flex flex-wrap gap-1">
                            <Badge tone="muted">Tổng {formatNumber(s.visibleTotal)}</Badge>
                            {STATUSES.map((st) => (s.statusCounts[st.value] ?? 0) > 0 && (
                              <Badge key={st.value} tone={st.tone}>{st.label} {formatNumber(s.statusCounts[st.value])}</Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-2" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" title="Xem danh sách ca"
                              onClick={() => setSelectedSessionId(s.id)}><ClipboardList /></Button>
                            {canManage && <>
                              <Button variant="ghost" size="sm" title="Nhập Excel vào phiên này"
                                onClick={() => setImportTarget(s)}><Upload /></Button>
                              <Button variant="ghost" size="sm" title="Sửa phiên"
                                onClick={() => setSessionForm({ id: s.id, name: s.name, note: s.note })}><Pencil /></Button>
                              <Button variant="ghost" size="sm" title="Xoá phiên (chỉ khi mọi ca đang xử lý)"
                                onClick={() => setDeleteTarget(s)}><Trash2 className="text-red-600" /></Button>
                            </>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScrollFrame>
            )}
            {!sessionsCollapsed && sessions.data && sessions.data.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[var(--border)] p-3 text-sm">
                <span className="text-[var(--muted-foreground)]">Trang {sessions.data.page}/{sessions.data.totalPages} · {formatNumber(sessions.data.total)} phiên</span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={sessionPage <= 1} onClick={() => setSessionPage(sessionPage - 1)}><ChevronLeft /> Trước</Button>
                  <Button variant="outline" size="sm" disabled={sessionPage >= sessions.data.totalPages} onClick={() => setSessionPage(sessionPage + 1)}>Sau <ChevronRight /></Button>
                </div>
              </div>
            )}
          </Card>

          {shownSession && (
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold">Danh sách ca — {shownSession.name}</h2>
                {canManage && (
                  <Button variant="outline" size="sm" onClick={() => setImportTarget(shownSession)}>
                    <Upload /> Nhập Excel vào phiên
                  </Button>
                )}
              </div>
              <CaseList initialQ={params.get('q') ?? ''} sessionId={shownSession.id} onOpenCase={setCaseId} />
            </div>
          )}
        </div>
      )}

      <CaseDetailDialog caseId={caseId} onClose={() => setCaseId(null)} />
      <ImportDialog open={importTarget !== undefined} session={importTarget ?? null}
        onClose={() => setImportTarget(undefined)}
        onDone={(sessionId) => { setTab('phien'); setSelectedSessionId(sessionId); invalidateAll(); }} />

      <Dialog open={!!sessionForm} onClose={() => setSessionForm(null)}
        title={sessionForm?.id ? 'Sửa phiên làm việc' : 'Tạo phiên làm việc'}
        footer={<div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setSessionForm(null)}>Hủy</Button>
          <Button disabled={!sessionForm?.name.trim() || sessionMut.isPending}
            onClick={() => sessionForm && sessionMut.mutate(sessionForm)}>Lưu</Button>
        </div>}>
        {sessionForm && <div className="space-y-3">
          <label className="block text-sm">Tên phiên
            <Input className="mt-1" value={sessionForm.name} autoFocus
              placeholder="VD: Cảnh báo danh mục 15-12-2026"
              onChange={(e) => setSessionForm({ ...sessionForm, name: e.target.value })} />
          </label>
          <label className="block text-sm">Ghi chú
            <Textarea className="mt-1" rows={2} value={sessionForm.note}
              onChange={(e) => setSessionForm({ ...sessionForm, note: e.target.value })} />
          </label>
          <p className="text-[13px] text-[var(--muted-foreground)]">
            Tạo phiên trước rồi ấn vào phiên để nhập Excel, hoặc nhập Excel trực tiếp để phiên tự tạo theo tên file.
          </p>
        </div>}
      </Dialog>

      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Xoá phiên làm việc?"
        footer={<div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDeleteTarget(null)}>Hủy</Button>
          <Button variant="danger" disabled={deleteMut.isPending}
            onClick={() => deleteTarget && deleteMut.mutate(deleteTarget)}>Xoá phiên</Button>
        </div>}>
        <div className="space-y-2 text-sm">
          <p>Xoá phiên <b>{deleteTarget?.name}</b> cùng <b>{formatNumber(deleteTarget?.visibleTotal ?? 0)} ca</b> trong phiên? Hành động này không khôi phục được.</p>
          <p className="text-[var(--muted-foreground)]">
            Chỉ xoá được khi mọi ca đang ở trạng thái <b>Đang xử lý</b>
            {deleteTarget ? <> (hiện có {formatNumber(deleteTarget.statusCounts.DANG_XU_LY ?? 0)} ca đang xử lý
            {STATUSES.filter((st) => st.value !== 'DANG_XU_LY' && (deleteTarget.statusCounts[st.value] ?? 0) > 0)
              .map((st) => `, ${formatNumber(deleteTarget.statusCounts[st.value])} ca ${st.label.toLowerCase()}`).join('')})</> : null}.
            Ca ở trạng thái khác sẽ chặn xoá và hệ thống báo rõ số ca chặn, không xoá một phần.
          </p>
        </div>
      </Dialog>
    </>
  );
}

export default function BhytPage() {
  return (
    <Suspense fallback={<PageLoading label="Đang tải phân hệ BHYT…" />}>
      <BhytContent />
    </Suspense>
  );
}
