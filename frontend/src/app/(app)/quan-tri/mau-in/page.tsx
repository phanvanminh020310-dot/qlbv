'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, History, Plus, Printer, Trash2, Upload } from 'lucide-react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared/page-header';
import { PrintDesigner } from '@/components/printing/print-designer';
import { emptyDocument, type PrintDocument } from '@/components/printing/print-types';
import { AdvancedFilter } from '@/components/shared/advanced-filter';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { TableWrap, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/utils';
import type { Paginated } from '@/types/api';
import { SearchableSelect } from '@/components/ui/search-select';

interface PrintTemplateRow {
  id: number;
  code: string;
  name: string;
  description: string;
  module: string;
  docType: string;
  paperSize: string;
  orientation: string;
  version: number;
  active: boolean;
  departmentId: number | null;
  departmentName?: string | null;
  updatedAt: string;
  updatedByName?: string | null;
}

interface PrintTemplateDetail extends PrintTemplateRow {
  document: PrintDocument;
  pageMargins?: Record<string, number>;
}

/** Phân hệ/loại chứng từ lấy từ máy chủ (gợi ý + mã đã dùng) — nhập mã mới cho phân hệ thêm sau này */
interface PrintModuleOption {
  code: string;
  label: string;
  docTypes: string[];
  templates: number;
}
const toCode = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, '_')
    .replace(/^_+/, '');

interface TemplateForm {
  code: string;
  name: string;
  description: string;
  module: string;
  docType: string;
  departmentId: number | null;
}

const EMPTY_FORM: TemplateForm = {
  code: '',
  name: '',
  description: '',
  module: 'GENERIC',
  docType: 'GENERIC',
  departmentId: null,
};

/**
 * Liên kết sâu từ nút in ở từng màn hình (PrintButton):
 *  - ?edit=<id>                                  → mở trình thiết kế mẫu
 *  - ?new=1&docType=&module=&from=<id>&name=     → tạo mẫu mới (sao chép thiết kế từ mẫu `from` nếu có)
 *  - ?docType=<X>                                → lọc danh sách theo loại chứng từ
 */
export default function PrintTemplatesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <PrintTemplatesInner />
    </Suspense>
  );
}

/** Sinh mã mẫu gợi ý không trùng: <DOCTYPE>_<yyMMddHHmm> */
function suggestCode(docType: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${(docType || 'MAU').slice(0, 40)}_${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`;
}

function PrintTemplatesInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const can = useAuth((s) => s.can);
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [form, setForm] = useState<TemplateForm>(EMPTY_FORM);
  const [document, setDocument] = useState<PrintDocument>(emptyDocument());
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [savedForm, setSavedForm] = useState<TemplateForm>(EMPTY_FORM);
  const [deleting, setDeleting] = useState<PrintTemplateRow | null>(null);
  const [duplicating, setDuplicating] = useState<PrintTemplateRow | null>(null);
  const [newCode, setNewCode] = useState('');
  const [versionsOf, setVersionsOf] = useState<PrintTemplateRow | null>(null);
  /** Bộ lọc nâng cao dựng từ /meta/filters/print-templates */
  const [deepFilters, setDeepFilters] = useState('');

  const templatesQuery = useQuery({
    queryKey: ['print-templates', deepFilters],
    queryFn: () =>
      apiFetch<Paginated<PrintTemplateRow>>(
        `/print/templates?pageSize=100${deepFilters ? `&filters=${encodeURIComponent(deepFilters)}` : ''}`,
      ),
  });
  const { data, isLoading, isError, isFetching, refetch } = templatesQuery;

  const versions = useQuery({
    queryKey: ['print-template-versions', versionsOf?.id],
    enabled: !!versionsOf,
    queryFn: () =>
      apiFetch<
        { id: number; version: number; note: string; createdByName?: string; createdAt: string }[]
      >(`/print/templates/${versionsOf?.id}/versions`),
  });

  const modules = useQuery({
    queryKey: ['print-modules'],
    queryFn: () => apiFetch<{ items: PrintModuleOption[] }>('/print/modules').then((r) => r.items),
    staleTime: 120_000,
  });
  const moduleOptions = modules.data ?? [];
  const moduleLabel = (code: string) => moduleOptions.find((m) => m.code === code)?.label ?? code;
  const [moduleFilter, setModuleFilter] = useState<string>('');
  const [docTypeFilter, setDocTypeFilter] = useState<string>(() => (searchParams.get('new') ? '' : searchParams.get('docType') ?? ''));

  const departments = useQuery({
    queryKey: ['departments-options'],
    queryFn: () => apiFetch<{ id: number; name: string }[]>('/departments/options'),
  });

  const openNew = (): void => {
    setForm(EMPTY_FORM);
    setSavedForm(EMPTY_FORM);
    setDocument(emptyDocument());
    setInfoOpen(true);
    setEditing('new');
  };

  const openEdit = async (row: PrintTemplateRow): Promise<void> => {
    setEditing(row.id);
    setLoadingDetail(true);
    setInfoOpen(false);
    const f: TemplateForm = {
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      module: row.module,
      docType: row.docType,
      departmentId: row.departmentId,
    };
    setForm(f);
    setSavedForm(f);
    try {
      const detail = await apiFetch<PrintTemplateDetail>(`/print/templates/${row.id}`);
      setDocument(detail.document ?? emptyDocument());
    } catch (err) {
      toast.error(`Không tải được thiết kế: ${(err as Error).message}`);
      setDocument(emptyDocument());
    } finally {
      setLoadingDetail(false);
    }
  };

  /** Mẫu mới từ nút in: điền sẵn phân hệ / loại chứng từ, sao chép bố cục từ mẫu đang dùng (nếu có) */
  const openNewFrom = async (opts: { docType: string; moduleCode: string; name: string; fromId: number | null }): Promise<void> => {
    let doc = emptyDocument();
    let base: PrintTemplateDetail | null = null;
    if (opts.fromId) {
      try {
        base = await apiFetch<PrintTemplateDetail>(`/print/templates/${opts.fromId}`);
        if (base.document) doc = base.document;
      } catch {
        /* không có quyền / mẫu đã xoá → thử mẫu khởi tạo dựng sẵn */
      }
    }
    if (!base && opts.docType) {
      try {
        const seed = await apiFetch<{ document?: PrintDocument }>(`/print/defaults/${encodeURIComponent(opts.docType)}`);
        if (seed.document) doc = seed.document;
      } catch {
        /* loại chứng từ không có thiết kế khởi đầu → dùng trang trắng như trước */
      }
    }
    const f: TemplateForm = {
      code: suggestCode(opts.docType),
      name: opts.name ? `${opts.name}${base ? ' (bản sao)' : ''}` : base ? `${base.name} (bản sao)` : '',
      description: base ? `Sao chép từ ${base.code}` : '',
      module: opts.moduleCode || base?.module || 'GENERIC',
      docType: opts.docType || base?.docType || 'GENERIC',
      departmentId: null,
    };
    setForm(f);
    setSavedForm(EMPTY_FORM);
    setDocument(doc);
    setInfoOpen(true);
    setEditing('new');
  };

  const deepLinkDone = useRef(false);
  useEffect(() => {
    if (deepLinkDone.current) return;
    const editId = Number(searchParams.get('edit'));
    const isNew = searchParams.get('new') === '1';
    if (!editId && !isNew) return;
    if (editId && !data) return; // chờ danh sách để lấy thông tin mẫu
    deepLinkDone.current = true;
    if (isNew) {
      if (!can('print.template.create')) {
        toast.error('Bạn không có quyền tạo mẫu in');
        return;
      }
      const fromId = Number(searchParams.get('from')) || null;
      void openNewFrom({ docType: toCode(searchParams.get('docType') ?? ''), moduleCode: toCode(searchParams.get('module') ?? ''), name: searchParams.get('name') ?? '', fromId });
    } else {
      const row = data?.items.find((r) => r.id === editId);
      if (row) void openEdit(row);
      else
        void apiFetch<PrintTemplateDetail>(`/print/templates/${editId}`)
          .then((detail) => openEdit(detail))
          .catch((e: Error) => toast.error(`Không mở được mẫu in #${editId}: ${e.message}`));
    }
    // Xoá tham số để F5 / đóng trình thiết kế không mở lại
    router.replace('/quan-tri/mau-in' + (searchParams.get('docType') && !isNew ? `?docType=${encodeURIComponent(searchParams.get('docType') ?? '')}` : ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, searchParams]);

  const save = useMutation({
    mutationFn: async (nextDocument: PrintDocument) => {
      if (!form.code.trim() || !form.name.trim()) {
        setInfoOpen(true);
        throw new Error('Cần nhập mã và tên mẫu in (bấm “Thông tin mẫu”)');
      }
      const payload = {
        ...form,
        paperSize: nextDocument.paperSize,
        orientation: nextDocument.orientation,
        document: nextDocument,
      };
      if (typeof editing === 'number') {
        return apiFetch<PrintTemplateRow>(`/print/templates/${editing}`, { method: 'PUT', body: payload });
      }
      return apiFetch<PrintTemplateRow>('/print/templates', { method: 'POST', body: payload });
    },
    onSuccess: async (row) => {
      toast.success('Đã lưu mẫu in');
      // Giữ trình thiết kế mở để tiếp tục chỉnh; mẫu mới chuyển sang chế độ sửa
      if (row && typeof row.id === 'number') setEditing(row.id);
      setSavedForm(form);
      await queryClient.invalidateQueries({ queryKey: ['print-templates'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const publish = useMutation({
    mutationFn: (payload: { id: number; active: boolean }) =>
      apiFetch(`/print/templates/${payload.id}/publish`, { method: 'PATCH', body: { active: payload.active } }),
    onSuccess: async () => {
      toast.success('Đã cập nhật trạng thái ban hành');
      await queryClient.invalidateQueries({ queryKey: ['print-templates'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/print/templates/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast.success('Đã xoá mẫu in');
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: ['print-templates'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const duplicate = useMutation({
    mutationFn: (payload: { id: number; code: string }) =>
      apiFetch(`/print/templates/${payload.id}/duplicate`, { method: 'POST', body: { code: payload.code } }),
    onSuccess: async () => {
      toast.success('Đã sao chép mẫu in');
      setDuplicating(null);
      setNewCode('');
      await queryClient.invalidateQueries({ queryKey: ['print-templates'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const restore = useMutation({
    mutationFn: (payload: { id: number; version: number }) =>
      apiFetch(`/print/templates/${payload.id}/restore/${payload.version}`, { method: 'POST' }),
    onSuccess: async () => {
      toast.success('Đã khôi phục phiên bản thiết kế');
      setVersionsOf(null);
      await queryClient.invalidateQueries({ queryKey: ['print-templates'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  /* ------------------------------------------------------------- Trình thiết kế */

  if (editing !== null) {
    const infoPanel = (
      <div className="grid gap-3 sm:grid-cols-2">
        {departments.isError ? (
          <div role="alert" className="col-span-full flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <span>Không tải được danh sách khoa. Lưu mẫu bị khóa để tránh lưu nhầm phạm vi toàn viện.</span>
            <Button size="sm" variant="outline" disabled={departments.isFetching} onClick={() => void departments.refetch()}>{departments.isFetching ? 'Đang tải…' : 'Thử lại'}</Button>
          </div>
        ) : null}
        {modules.isError ? (
          <div role="alert" className="col-span-full flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <span>Không tải được gợi ý phân hệ và loại chứng từ; hãy xác minh giá trị nhập trước khi lưu.</span>
            <Button size="sm" variant="outline" disabled={modules.isFetching} onClick={() => void modules.refetch()}>{modules.isFetching ? 'Đang tải…' : 'Thử lại'}</Button>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="t-code">Mã mẫu *</Label>
          <Input
            id="t-code"
            value={form.code}
            disabled={editing !== 'new'}
            onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            placeholder="PHIEU_SUA_HSBA"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="t-name">Tên mẫu *</Label>
          <Input id="t-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="t-module">Phân hệ</Label>
          <Input
            id="t-module"
            list="print-module-options"
            value={form.module}
            onChange={(e) => setForm({ ...form, module: toCode(e.target.value) })}
            placeholder="TASK / ASSET / mã phân hệ mới"
          />
          <datalist id="print-module-options">
            {moduleOptions.map((m) => (
              <option key={m.code} value={m.code}>
                {m.label}
              </option>
            ))}
          </datalist>
          <p className="text-[11px] text-[var(--muted-foreground)]">
            {moduleLabel(form.module) !== form.module ? moduleLabel(form.module) : 'Phân hệ mới — nhập mã in hoa không dấu (vd KHO_DUOC)'}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="t-doc">Loại chứng từ</Label>
          <Input
            id="t-doc"
            list="print-doctype-options"
            value={form.docType}
            onChange={(e) => setForm({ ...form, docType: toCode(e.target.value) })}
            placeholder="vd CV_BAO_CAO_TINH_HINH"
          />
          <datalist id="print-doctype-options">
            {Array.from(
              new Set([
                ...(moduleOptions.find((m) => m.code === form.module)?.docTypes ?? []),
                ...moduleOptions.flatMap((m) => m.docTypes),
                'GENERIC',
              ]),
            ).map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
          <p className="text-[11px] text-[var(--muted-foreground)]">Nút “In” ở màn hình nghiệp vụ tìm mẫu theo loại chứng từ này.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="t-dept">Áp dụng cho khoa</Label>
          <SearchableSelect
            id="t-dept"
            value={form.departmentId ?? ''}
            onChange={(e) => setForm({ ...form, departmentId: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">— Toàn viện —</option>
            {(departments.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SearchableSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="t-desc">Mô tả</Label>
          <Input id="t-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
      </div>
    );

    if (loadingDetail) {
      return (
        <div className="app-viewport-fixed fixed inset-x-0 top-0 z-[45] flex items-center justify-center overflow-hidden bg-[var(--background)]">
          <div className="w-full max-w-3xl space-y-3 p-6">
            <Skeleton className="h-10" />
            <Skeleton className="h-[60vh]" />
          </div>
        </div>
      );
    }

    return (
      <PrintDesigner
        document={document}
        title={editing === 'new' ? 'Mẫu in mới' : form.name || form.code}
        subtitle={`${form.code || 'Chưa có mã'} · ${form.module} · ${form.docType}`}
        saving={save.isPending}
        readOnly={!can(editing === 'new' ? 'print.template.create' : 'print.template.update')}
        onSave={async (next) => {
          if (departments.isLoading || departments.isError) {
            toast.error('Chưa thể lưu mẫu in khi danh sách khoa chưa được xác minh. Hãy thử tải lại trước.');
            throw new Error('Danh sách khoa chưa tải thành công');
          }
          return save.mutateAsync(next);
        }}
        extraDirty={JSON.stringify(form) !== JSON.stringify(savedForm)}
        infoPanel={infoPanel}
        infoOpen={infoOpen}
        setInfoOpen={setInfoOpen}
        canManageFonts={can('print.template.update') || can('print.template.create')}
        templateId={editing === 'new' ? null : editing}
        docType={form.docType}
        module={form.module}
        onClose={() => {
          setEditing(null);
          setInfoOpen(false);
        }}
      />
    );
  }

  /* ------------------------------------------------------------------ Danh sách */

  return (
    <div className="space-y-4">
      <PageHeader
        title="Mẫu in & thiết kế bản in"
        description="Khung định dạng bản in chuyên nghiệp: khổ giấy, lề, font, khung viền, bảng động, chữ ký, mã QR — tất cả cấu hình được"
        actions={
          can('print.template.create') ? (
            <Button onClick={openNew}>
              <Plus /> Thêm mẫu in
            </Button>
          ) : null
        }
      />

      <Card>
        <div className="border-b px-4 py-2.5">
          <AdvancedFilter
            resource="print-templates"
            value={deepFilters}
            onChange={setDeepFilters}
          />
          {docTypeFilter ? (
            <div className="mt-2 flex items-center gap-2 text-xs">
              <span className="text-[var(--muted-foreground)]">Đang lọc theo loại chứng từ:</span>
              <span className="rounded-full border border-[var(--primary)] bg-[var(--primary)]/10 px-2.5 py-0.5 font-mono">{docTypeFilter}</span>
              <button type="button" className="text-[var(--accent-foreground)] hover:underline" onClick={() => setDocTypeFilter('')}>
                Bỏ lọc
              </button>
            </div>
          ) : null}
          {moduleOptions.some((m) => m.templates > 0) ? (
            <div className="mt-2 flex flex-wrap gap-1 text-xs">
              {[{ code: '', label: 'Tất cả', templates: data?.items.length ?? 0 }, ...moduleOptions.filter((m) => m.templates > 0)].map((m) => (
                <button
                  key={m.code || 'all'}
                  type="button"
                  onClick={() => setModuleFilter(m.code)}
                  className={`rounded-full border px-2.5 py-0.5 ${moduleFilter === m.code ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]' : 'hover:bg-[var(--muted)]'}`}
                >
                  {m.label} <span className="opacity-70">{m.templates}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {isLoading ? (
          <div className="p-4">
            <Skeleton className="h-64" />
          </div>
        ) : isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <span>Không tải được danh sách mẫu in. Không thể coi lỗi này là danh sách trống.</span>
            <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? 'Đang tải…' : 'Thử lại'}</Button>
          </div>
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title="Chưa có mẫu in nào"
            description="Tạo mẫu in đầu tiên rồi thiết kế trực quan bằng thanh công cụ kéo thả."
            action={
              can('print.template.create') ? (
                <Button onClick={openNew}>
                  <Plus /> Thêm mẫu in
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Mẫu in</Th>
                <Th>Loại chứng từ</Th>
                <Th>Khổ giấy</Th>
                <Th>Phiên bản</Th>
                <Th>Cập nhật</Th>
                <Th>Trạng thái</Th>
                <Th className="text-right">Thao tác</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.filter((row) => (!moduleFilter || row.module === moduleFilter) && (!docTypeFilter || row.docType === docTypeFilter)).map((row) => (
                <Tr key={row.id}>
                  <Td>
                    <div className="flex items-center gap-2">
                      <Printer className="size-4 text-[var(--muted-foreground)]" />
                      <div>
                        <div className="font-medium">{row.name}</div>
                        <div className="font-mono text-[10px] text-[var(--muted-foreground)]">{row.code}</div>
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <Badge tone="info">{moduleLabel(row.module)}</Badge>
                    <div className="mt-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">{row.docType}</div>
                  </Td>
                  <Td className="text-xs">
                    {row.paperSize} · {row.orientation === 'landscape' ? 'ngang' : 'dọc'}
                  </Td>
                  <Td className="text-xs tabular-nums">v{row.version}</Td>
                  <Td className="whitespace-nowrap text-xs">
                    <div>{formatDateTime(row.updatedAt)}</div>
                    <div className="text-[10px] text-[var(--muted-foreground)]">{row.updatedByName ?? ''}</div>
                  </Td>
                  <Td>{row.active ? <Badge tone="success">Đang ban hành</Badge> : <Badge tone="muted">Ngừng dùng</Badge>}</Td>
                  <Td className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      {can('print.template.update') ? (
                        <Button variant="outline" size="sm" onClick={() => void openEdit(row)}>
                          Thiết kế
                        </Button>
                      ) : null}
                      <Button variant="ghost" size="icon" title="Lịch sử phiên bản" onClick={() => setVersionsOf(row)}>
                        <History />
                      </Button>
                      {can('print.template.create') ? (
                        <Button variant="ghost" size="icon" title="Sao chép" onClick={() => setDuplicating(row)}>
                          <Copy />
                        </Button>
                      ) : null}
                      {can('print.template.publish') ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          title={row.active ? 'Ngừng sử dụng' : 'Ban hành'}
                          onClick={() => publish.mutate({ id: row.id, active: !row.active })}
                        >
                          <Upload />
                        </Button>
                      ) : null}
                      {can('print.template.delete') ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-[var(--danger)]"
                          title="Xoá"
                          onClick={() => setDeleting(row)}
                        >
                          <Trash2 />
                        </Button>
                      ) : null}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>

      {/* Lịch sử phiên bản */}
      <Dialog
        open={!!versionsOf}
        onClose={() => setVersionsOf(null)}
        size="lg"
        title={`Phiên bản thiết kế: ${versionsOf?.name ?? ''}`}
        description="Khôi phục về bản cũ sẽ tạo phiên bản mới — không mất dữ liệu"
      >
        {versions.isLoading ? (
          <Skeleton className="h-40" />
        ) : versions.isError ? (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <span>Không tải được lịch sử phiên bản; chưa thể xác nhận phiên bản nào có thể khôi phục.</span>
            <Button size="sm" variant="outline" disabled={versions.isFetching} onClick={() => void versions.refetch()}>{versions.isFetching ? 'Đang tải…' : 'Thử lại'}</Button>
          </div>
        ) : (versions.data ?? []).length === 0 ? (
          <EmptyState title="Chưa có phiên bản nào" />
        ) : (
          <ul className="divide-y">
            {(versions.data ?? []).map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <div className="text-sm font-medium">Phiên bản {v.version}</div>
                  <div className="text-[11px] text-[var(--muted-foreground)]">
                    {v.note || '—'} · {v.createdByName ?? ''} · {formatDateTime(v.createdAt)}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  loading={restore.isPending}
                  onClick={() => versionsOf && restore.mutate({ id: versionsOf.id, version: v.version })}
                >
                  Khôi phục
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Dialog>

      {/* Sao chép */}
      <Dialog
        open={!!duplicating}
        onClose={() => setDuplicating(null)}
        title="Sao chép mẫu in"
        description="Thiết kế được sao chép nguyên trạng, có thể dùng mã khác và gán cho khoa khác"
        footer={
          <>
            <Button variant="outline" onClick={() => setDuplicating(null)}>
              Huỷ
            </Button>
            <Button
              loading={duplicate.isPending}
              disabled={!newCode.trim()}
              onClick={() => duplicating && duplicate.mutate({ id: duplicating.id, code: newCode.trim().toUpperCase() })}
            >
              Sao chép
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor="dup-code">Mã mẫu mới *</Label>
          <Input
            id="dup-code"
            value={newCode}
            onChange={(e) => setNewCode(e.target.value.toUpperCase())}
            placeholder={`${duplicating?.code ?? ''}_COPY`}
          />
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        title="Xoá mẫu in"
        message={
          <>
            Xoá <b>{deleting?.name}</b>? Nếu mẫu đang được dùng, hệ thống sẽ chuyển sang trạng thái ngừng
            dùng thay vì xoá dữ liệu.
          </>
        }
        confirmText="Xoá"
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
