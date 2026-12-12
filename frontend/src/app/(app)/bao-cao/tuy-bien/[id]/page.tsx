'use client';

/** Thiết kế / xem một báo cáo tuỳ biến theo id */
import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { studioApi } from '@/lib/studio';
import { StudioPageFrame, useStudioMeta } from '@/components/studio/studio-page';

export default function CustomReportByIdPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = Number(params.id);
  const searchParams = useSearchParams();
  const openSubs = searchParams.get('an-ban') === '1';

  const meta = useStudioMeta();
  const page = useQuery({
    queryKey: ['studio', 'page', id],
    queryFn: () => studioApi.getPage(id),
    enabled: Number.isInteger(id) && id > 0,
    retry: false,
  });
  const pages = useQuery({
    queryKey: ['studio', 'pages', 'REPORT'],
    queryFn: () => studioApi.pages('REPORT'),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title={page.data?.name ?? 'Báo cáo tuỳ biến'}
        description={page.data?.description || 'Báo cáo tuỳ biến'}
        breadcrumb={<a href="/bao-cao/tuy-bien" className="hover:underline">Báo cáo tuỳ biến</a>}
      />
      {page.isLoading || meta.isLoading ? (
        <Skeleton className="h-72" />
      ) : page.isError || !page.data ? (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 rounded-[var(--radius-card)] border bg-[var(--card)] p-8 text-sm text-[var(--muted-foreground)]">
          <span>Không tải được báo cáo. Có thể báo cáo không tồn tại hoặc bạn không có quyền xem.</span>
          {Number.isInteger(id) && id > 0 ? <Button variant="outline" disabled={page.isFetching} onClick={() => void page.refetch()}>{page.isFetching ? 'Đang tải…' : 'Thử lại'}</Button> : null}
        </div>
      ) : (
        <>
          {meta.isError ? <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">Không tải được danh sách nguồn dữ liệu.<Button size="sm" variant="outline" disabled={meta.isFetching} onClick={() => void meta.refetch()}>{meta.isFetching ? 'Đang tải…' : 'Thử lại'}</Button></div> : null}
          {pages.isError ? <div role="status" className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">Không tải được danh sách báo cáo để chuyển nhanh.<Button size="sm" variant="outline" disabled={pages.isFetching} onClick={() => void pages.refetch()}>{pages.isFetching ? 'Đang tải…' : 'Thử lại'}</Button></div> : null}
          <StudioPageFrame
          page={page.data}
          pages={pages.data ?? [page.data]}
          autoOpenSubscriptions={openSubs}
          sources={meta.data?.sources ?? []}
          vocabulary={meta.data?.vocabulary ?? { aggs: {}, filterOps: {}, datePresets: {}, buckets: {} } as never}
          onNavigate={(pid) => {
            if (pid !== id) router.push(`/bao-cao/tuy-bien/${pid}`);
          }}
          />
        </>
      )}
    </div>
  );
}
