'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/input';
import { apiFetch, downloadFile } from '@/lib/api';
import { cn } from '@/lib/utils';
import { readSavedBook, useAssetBooks } from '@/lib/assets';

interface Preview {
  dryRun: boolean;
  blocked?: boolean;
  summary: {
    sheet?: string; total: number; create: number; update: number; error: number; newSuppliers: string[]; columns: string[];
    assets?: number; newCategories?: string[]; newModels?: string[]; newLocations?: number; newFundingSources?: string[]; catalogErrors?: string[];
    created?: number; updated?: number; failed?: number;
  };
  rows?: { line: number; code: string; name: string; action: 'create' | 'update' | 'error'; errors: string[]; warnings?: string[]; copies?: number }[];
  failures?: { line: number; error: string }[];
}

export function AssetImportDialog({ open, onClose, bookId: initialBook }: { open: boolean; onClose: () => void; bookId?: number }) {
  const qc = useQueryClient();
  const books = useAssetBooks(true).data ?? [];
  const [bookId, setBookId] = useState(0);
  const book = books.find((b) => b.id === bookId);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [update, setUpdate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<Preview | null>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);

  const [page, setPage] = useState(0);
  const request = useRef(0);
  useEffect(() => {
    request.current++;
    setBusy(false);
    setUpdate(false);
    setPage(0);
    setOnlyErrors(false);
    if (open) {
      setBookId(initialBook ?? readSavedBook());
      setFile(null);
      setPreview(null);
      setDone(null);
    }
  }, [open, initialBook]);

  const send = async (f: File, dryRun: boolean, upd = update, bk = bookId) => {
    const token = ++request.current;
    setBusy(true);
    if (dryRun) setPreview(null);
    setPage(0);
    try {
      const r = await apiFetch<Preview>(`/assets/import?name=${encodeURIComponent(f.name)}&dryRun=${dryRun}&updateExisting=${upd}${bk ? `&book=${bk}` : ''}`, { method: 'POST', body: f });
      if (token !== request.current) return;
      if (dryRun || r.dryRun) setPreview(r);
      else {
        setDone(r);
        qc.invalidateQueries({ queryKey: ['assets'] });
        qc.invalidateQueries({ queryKey: ['asset-catalog'] });
        qc.invalidateQueries({ queryKey: ['asset-books'] });
        qc.invalidateQueries({ queryKey: ['asset'] });
        qc.invalidateQueries({ queryKey: ['asset-dashboard'] });
        toast.success(`Đã nhập ${r.summary.created ?? 0} mới, cập nhật ${r.summary.updated ?? 0}`);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (token === request.current) setBusy(false);
    }
  };

  const pick = (f?: File | null) => {
    if (!f || busy) return;
    setFile(f);
    setPreview(null);
    setDone(null);
    send(f, true);
  };

  const rows = (preview?.rows ?? []).filter((r) => !onlyErrors || r.action === 'error');
  const s = preview?.summary;

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      size="xl"
      title="Ghi tăng đầu kỳ — nhập tài sản từ Excel"
      description="Đưa nhanh thiết bị đang sử dụng vào phần mềm theo mẫu chuẩn của từng sổ. Hệ thống chạy thử, báo lỗi từng dòng; chỉ ghi khi hết lỗi."
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={() => downloadFile(`/assets/import/template${book ? `?book=${encodeURIComponent(book.code)}` : ''}`, `mau-ghi-tang-dau-ky${book ? `-${book.code.toLowerCase()}` : ''}.xlsx`).catch(e => toast.error(e.message))}>
            <Download className="size-4" /> Tải mẫu chuẩn{book ? ` (${book.shortName || book.code})` : ''}
          </Button>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Đóng
          </Button>
          {preview && !done ? (
            <Button className="bg-[var(--primary)] hover:bg-[var(--primary-hover)]" disabled={!file || !!s?.error || !s?.total} loading={busy} onClick={() => file && send(file, false)}>
              Ghi {(s?.create ?? 0) + (s?.update ?? 0)} dòng
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Sổ quản lý</span>
          <select
            className="h-9 rounded-lg border bg-[var(--background)] px-2 text-sm"
            value={bookId}
            disabled={busy || !!done}
            onChange={(e) => { const v = Number(e.target.value); setBookId(v); if (file && !done) send(file, true, update, v); }}
          >
            <option value={0}>Theo cột “Sổ quản lý” / loại tài sản trong tệp</option>
            {books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          {book?.fields.length ? <span className="text-xs text-[var(--muted-foreground)]">Trường riêng: {book.fields.map((f) => f.label).join(', ')}</span> : null}
        </label>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => (e.preventDefault(), pick(e.dataTransfer.files?.[0]))}
          role="button" tabIndex={0} aria-label="Chọn tệp Excel hoặc CSV"
          onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); input.current?.click(); } }}
          onClick={() => !busy && input.current?.click()}
          className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-[var(--border)] bg-[var(--accent)]/40 px-4 py-6 text-center hover:bg-[var(--accent)]"
        >
          {file ? <FileSpreadsheet className="size-8 text-[var(--accent-foreground)]" /> : <Upload className="size-8 text-[var(--accent-foreground)]" />}
          <div className="text-sm font-medium">{file ? file.name : 'Kéo thả hoặc bấm để chọn tệp .xlsm, .xlsx hoặc .csv'}</div>
          {busy && <span role="status" className="text-sm font-medium text-[var(--accent-foreground)]">Đang xử lý tệp…</span>}
          <div className="text-xs text-[var(--muted-foreground)]">Đọc sheet “Thiết bị” (hoặc sheet đầu), kèm sheet “Danh mục loại”, “Mẫu máy” nếu có. Tiêu đề cột nhận cả có dấu / không dấu, thứ tự tuỳ ý.</div>
          <input ref={input} type="file" disabled={busy} accept=".xlsm,.xlsx,.csv,.txt,.tsv" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        </div>
        <div className="flex items-center gap-2">
          <Switch disabled={busy || !!done} checked={update} onCheckedChange={(v) => (setUpdate(v), file && !done && send(file, true, v))} />
          <span className="text-sm">Cập nhật tài sản đã có (trùng mã hoặc serial) thay vì báo lỗi</span>
        </div>

        {done ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="size-5" /> Hoàn tất: thêm {done.summary.created}, cập nhật {done.summary.updated}
              {done.summary.failed ? `, lỗi ${done.summary.failed}` : ''}
            </div>
            {done.failures?.length ? (
              <ul className="mt-2 list-disc pl-5 text-red-700">
                {done.failures.map((f) => (
                  <li key={f.line}>
                    Dòng {f.line}: {f.error}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {preview && !done ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ['Tổng dòng', s?.total, 'text-[var(--foreground)]'],
                ['Tài sản sẽ tạo', s?.assets ?? s?.create, 'text-[var(--accent-foreground)]'],
                ['Cập nhật', s?.update, 'text-blue-700'],
                ['Lỗi', s?.error, s?.error ? 'text-red-600' : 'text-emerald-600'],
              ].map(([l, n, c]) => (
                <div key={String(l)} className="rounded-xl border bg-[var(--card)] p-3">
                  <div className="text-xs text-[var(--muted-foreground)]">{l}</div>
                  <div className={cn('text-2xl font-bold tabular-nums', String(c))}>{Number(n ?? 0)}</div>
                </div>
              ))}
            </div>
            {s?.catalogErrors?.length ? (
              <ul className="list-disc rounded-lg border border-red-200 bg-red-50 py-2 pl-7 pr-3 text-xs text-red-700">{s.catalogErrors.map((e) => <li key={e}>{e}</li>)}</ul>
            ) : null}
            {s?.newCategories?.length ? <div className="text-xs text-[var(--muted-foreground)]">Sẽ thêm loại tài sản: {s.newCategories.join(', ')}</div> : null}
            {s?.newModels?.length ? <div className="text-xs text-[var(--muted-foreground)]">Sẽ thêm mẫu máy: {s.newModels.join(', ')}</div> : null}
            {s?.newFundingSources?.length ? <div className="text-xs text-[var(--muted-foreground)]">Sẽ thêm nguồn vốn: {s.newFundingSources.join(', ')}</div> : null}
            {s?.newLocations ? <div className="text-xs text-[var(--muted-foreground)]">Sẽ thêm {s.newLocations} vị trí mới (gắn với khoa của dòng)</div> : null}
            {s?.newSuppliers?.length ? <div className="text-xs text-[var(--muted-foreground)]">Sẽ thêm vào danh mục hãng/NCC: {s.newSuppliers.join(', ')}</div> : null}
            <div className="flex items-center justify-between">
              <details className="text-xs text-[var(--muted-foreground)]"><summary className="cursor-pointer">Xem các cột nhận diện</summary>{s?.columns?.join(' · ')}</details>
              {s?.error ? (
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={onlyErrors} onChange={(e) => { setOnlyErrors(e.target.checked); setPage(0); }} className="accent-[var(--primary)]" /> Chỉ dòng lỗi
                </label>
              ) : null}
            </div>
            <div className="thin-scroll max-h-72 overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-[var(--muted)] text-left text-xs">
                  <tr>
                    <th className="p-2">Dòng</th>
                    <th className="p-2">Mã</th>
                    <th className="p-2">Tên</th>
                    <th className="p-2">Kết quả</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(page * 50, (page + 1) * 50).map((r) => (
                    <tr key={r.line} className="border-t align-top">
                      <td className="p-2 tabular-nums text-xs">{r.line}</td>
                      <td className="p-2 font-mono text-xs">{r.code || <span className="text-[var(--muted-foreground)]">tự sinh</span>}</td>
                      <td className="p-2">{r.name}</td>
                      <td className="p-2 text-xs">
                        {r.action === 'error' ? (
                          <span className="flex items-start gap-1 text-red-600">
                            <XCircle className="mt-0.5 size-3.5 shrink-0" />
                            {r.errors.join('; ')}
                          </span>
                        ) : r.action === 'update' ? (
                          <span className="text-blue-700">Cập nhật</span>
                        ) : (
                          <span className="text-[var(--accent-foreground)]">Thêm mới{r.copies && r.copies > 1 ? ` ${r.copies} chiếc (mỗi chiếc một mã)` : ''}</span>
                        )}
                        {r.warnings?.map(w => <div key={w} className="mt-1 text-amber-700">{w}</div>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 50 && <div className="flex items-center justify-end gap-3 text-xs">
              <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Trước</Button>
              Trang {page + 1}/{Math.ceil(rows.length / 50)}
              <Button size="sm" variant="outline" disabled={(page + 1) * 50 >= rows.length} onClick={() => setPage(page + 1)}>Sau</Button>
            </div>}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
