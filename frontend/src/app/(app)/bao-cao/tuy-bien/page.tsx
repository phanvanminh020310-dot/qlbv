'use client';

/** Báo cáo tuỳ biến — danh sách trang REPORT (củA tôi + vai trò + hệ thống) */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BarChart3, Copy, Plus, Star, StarOff, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, ConfirmDialog } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth';
import { studioApi, type StudioPage } from '@/lib/studio';
import { formatDateTime } from '@/lib/utils';

export default function CustomReportsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // Mọi người có quyền xem đều tạo được báo cáo cá nhân; backend chỉ yêu cầu manage cho trang dùng chung
  const canManage = useAuth((s) => s.can)('studio.report.view');
  const user = useAuth((s) => s.user);
  const isAdmin = !!user?.isSuperAdmin || (user?.roles ?? []).includes('ADMIN');
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('Báo cáo của tôi');
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<StudioPage | null>(null);
  const [removing, setRemoving] = useState(false);

  const pages = useQuery({
    queryKey: ['studio', 'pages', 'REPORT'],
    queryFn: () => studioApi.pages('REPORT'),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['studio'] });

  const create = async () => {
    const name = newName.trim().slice(0, 120);
    if (!name || creating) return;
    setCreating(true);
    try {
      const created = await studioApi.createPage({ name, kind: 'REPORT', layout: { widgets: [] } });
      setShowCreate(false);
      router.push(`/bao-cao/tuy-bien/${created.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không tạo được báo cáo');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Báo cáo tuỳ biến"
        description="Tự thiết kế báo cáo từ các nguồn dữ liệu được phép: chọn chỉ số, nhóm, lọc, biểu đồ và bảng — xuất Excel ngay trên từng ô"
        breadcrumb={<Link href="/bao-cao" className="hover:underline">Báo cáo</Link>}
        actions={
          canManage ? (
            <Button onClick={() => setShowCreate(true)}>
              <Plus className="size-4" /> Tạo báo cáo
            </Button>
          ) : undefined
        }
      />

      {pages.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32" />)}
        </div>
      ) : pages.isError ? (
        <div role="alert">
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <div className="font-semibold">Không tải được danh sách báo cáo tuỳ biến</div>
              <div className="text-sm text-[var(--muted-foreground)]">Thử tải lại trước khi tạo hoặc quản lý báo cáo.</div>
            </div>
            <Button variant="outline" disabled={pages.isFetching} onClick={() => void pages.refetch()}>{pages.isFetching ? 'Đang tải…' : 'Thử lại'}</Button>
          </Card>
        </div>
      ) : !pages.data?.length ? (
        <Card>
          <EmptyState
            title="Chưa có báo cáo tuỳ biến nào"
            description="Bấm 'Tạo báo cáo' để bắt đầu thiết kế báo cáo riêng của bạn"
            action={canManage ? <Button onClick={() => setShowCreate(true)}><Plus className="size-4" /> Tạo báo cáo</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {pages.data.map((p: StudioPage) => {
            const canEdit = isAdmin || (p.scope === 'PERSONAL' && p.ownerId === user?.id);
            return (
              <Card key={p.id} className="flex flex-col">
                <div className="flex-1 space-y-1 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/bao-cao/tuy-bien/${p.id}`} className="block truncate font-semibold hover:text-[var(--accent-foreground)]">
                        {p.name}
                      </Link>
                      <div className="line-clamp-2 text-xs text-[var(--muted-foreground)]">
                        {p.description || '—'}
                      </div>
                    </div>
                    <BarChart3 className="size-4 shrink-0 text-[var(--muted-foreground)]" />
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    {p.scope === 'SYSTEM' ? <Badge tone="brand">Hệ thống</Badge> : null}
                    {p.scope === 'ROLE' ? <Badge tone="muted">{p.roleCode}</Badge> : null}
                    {p.scope === 'PERSONAL' ? <Badge tone="success">CủA tôi</Badge> : null}
                    {p.isDefault ? <Badge tone="warning">Mặc định</Badge> : null}
                  </div>
                  <div className="text-[11px] text-[var(--muted-foreground)]">
                    {p.layout.widgets.length} ô · cập nhật {formatDateTime(p.updatedAt)}
                  </div>
                </div>
                <div className="flex items-center gap-1 border-t px-2 py-1.5">
                  <Button size="sm" variant="ghost" onClick={() => router.push(`/bao-cao/tuy-bien/${p.id}`)}>
                    Mở
                  </Button>
                  <div className="flex-1" />
                  {canEdit ? (
                    <button
                      type="button"
                      title={p.isDefault ? 'Bỏ mặc định' : 'Đặt mặc định'}
                      aria-label={`${p.isDefault ? 'Bỏ mặc định' : 'Đặt mặc định'}: ${p.name}`}
                      className="rounded p-1.5 hover:bg-[var(--accent)]"
                      onClick={async () => { try { await studioApi.setDefault(p.id, !p.isDefault); await refresh(); } catch (error) { toast.error(error instanceof Error ? error.message : 'Không cập nhật được báo cáo mặc định'); } }}
                    >
                      {p.isDefault ? <StarOff className="size-4" /> : <Star className="size-4" />}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    title="Nhân bản"
                    className="rounded p-1.5 hover:bg-[var(--accent)]"
                    aria-label={`Nhân bản báo cáo ${p.name}`}
                    onClick={async () => { try { const c = await studioApi.duplicatePage(p.id); await refresh(); router.push(`/bao-cao/tuy-bien/${c.id}`); } catch (error) { toast.error(error instanceof Error ? error.message : 'Không nhân bản được báo cáo'); } }}
                  >
                    <Copy className="size-4" />
                  </button>
                  {canEdit ? (
                    <button
                      type="button"
                      title="Xoá"
                      aria-label={`Xoá báo cáo ${p.name}`}
                      className="rounded p-1.5 text-rose-500 hover:bg-rose-50"
                      onClick={() => setDeleting(p)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <Dialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Tạo báo cáo tuỳ biến"
        description="Tạo trang báo cáo cá nhân mới để bắt đầu thiết kế."
        size="sm"
        footer={<>
          <Button variant="outline" onClick={() => setShowCreate(false)}>Huỷ</Button>
          <Button type="submit" form="custom-report-create" loading={creating} disabled={!newName.trim()}>Tạo báo cáo</Button>
        </>}
      >
        <form id="custom-report-create" onSubmit={(event) => { event.preventDefault(); void create(); }} className="space-y-2">
          <Label htmlFor="custom-report-name">Tên báo cáo</Label>
          <Input id="custom-report-name" autoFocus required maxLength={120} value={newName} onChange={(event) => setNewName(event.target.value)} />
        </form>
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        title="Xoá báo cáo tuỳ biến?"
        message={<>Báo cáo <b>{deleting?.name}</b> sẽ bị xoá. Thao tác này không thể hoàn tác.</>}
        confirmText="Xoá báo cáo"
        loading={removing}
        onClose={() => { if (!removing) setDeleting(null); }}
        onConfirm={async () => {
          if (!deleting || removing) return;
          setRemoving(true);
          try {
            await studioApi.removePage(deleting.id);
            await refresh();
            setDeleting(null);
            toast.success('Đã xoá báo cáo');
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Không xoá được báo cáo');
          } finally { setRemoving(false); }
        }}
      />
    </div>
  );
}
