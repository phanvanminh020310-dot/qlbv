'use client';

/**
 * Lớp tổng quan mặc định cho Dashboard. Đây là lớp đọc số liệu, hoàn toàn độc
 * lập với Studio bên dưới: người dùng luôn có bảng vận hành rõ ràng, còn các
 * trang Studio vẫn giữ nguyên để tự thiết kế khi cần.
 */
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  BarChart3,
  BellRing,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock3,
  FileSpreadsheet,
  HeartPulse,
  LayoutDashboard,
  ShieldCheck,
  Users,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Badge, Card, CardBody, Skeleton } from '@/components/ui/card';
import { QueryError } from '@/components/ui/query-error';
import { useAuth } from '@/lib/auth';
import { apiFetch } from '@/lib/api';
import { RealtimeDot, useRealtimeInvalidate } from '@/lib/realtime';
import { cn, formatDateTime, formatNumber } from '@/lib/utils';

const HsbaTrendChart = dynamic(() => import('./hsba-trend-chart'), { ssr: false, loading: () => <Skeleton className="h-full" /> });

type MyWork = {
  total: number;
  items: Array<{ key: string; module: string; label: string; count: number; href: string; urgency: 'urgent' | 'today' | 'normal' }>;
};

type DashboardSummary = {
  access?: { users: boolean; jobs: boolean; audit: boolean };
  scope: { dataScope: 'OWN' | 'DEPT' | 'ALL'; departmentIds: number[]; departmentId: number | null; isSuperAdmin: boolean };
  hsba: {
    total: number;
    pending: number;
    completed: number;
    returned: number;
    today: number;
    trend: Array<{ day: string; total: number; completed: number }>;
  };
  reports: {
    departments: number;
    departmentsToday: number;
    entriesToday: number;
    entriesPeriod: number;
    trend: Array<{ day: string; cells: number }>;
  };
  users: { users: number; active: number };
  departments: { total: number; reportable: number };
  jobs: Array<{ id: number; name: string; cron: string; active: boolean; lastStatus: string | null; lastRunAt: string | null; failCount?: number }>;
  recentAudit: Array<{ id: number; fullName: string; username: string; description: string; module: string; entity: string | null; createdAt: string }>;
};

function scopeLabel(scope?: DashboardSummary['scope']): string {
  if (!scope) return 'Đang nạp phạm vi dữ liệu';
  if (scope.isSuperAdmin || scope.dataScope === 'ALL') return 'Phạm vi toàn viện';
  if (scope.dataScope === 'DEPT') return 'Phạm vi khoa được phân công';
  return 'Dữ liệu của tôi';
}

function dateLabel(day: string): string {
  const parts = day.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : day;
}

function MetricCard({
  label,
  value,
  hint,
  icon,
  tone,
  href,
}: {
  label: string;
  value: number | string;
  hint: string;
  icon: ReactNode;
  tone: 'blue' | 'emerald' | 'amber' | 'violet';
  href?: string;
}) {
  const tones = {
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-300',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-300',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300',
    violet: 'bg-violet-50 text-violet-600 dark:bg-violet-950/50 dark:text-violet-300',
  };
  const body = (
    <Card className="group h-full overflow-hidden">
      <CardBody className="relative flex items-start justify-between gap-3.5 p-4">
        <div className="min-w-0">
          <div className="text-[11.5px] font-medium uppercase tracking-[0.3px] text-[var(--text-muted)]">{label}</div>
          <div className="mt-1 text-[22px] font-semibold leading-[1.2] tracking-[-0.5px] tabular-nums">{value}</div>
          <div className="mt-1 truncate text-[11px] font-semibold text-[var(--text-muted)]">{hint}</div>
        </div>
        <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-md [&_svg]:size-5', tones[tone])}>
          {icon}
        </div>
        {href ? <ArrowRight className="absolute bottom-3 right-3 size-4 text-[var(--muted-foreground)] opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" /> : null}
      </CardBody>
    </Card>
  );
  return href ? <Link href={href} className="block min-w-0">{body}</Link> : body;
}

/** Việc đang chờ chính người dùng xử lý, gom từ mọi phân hệ; bấm vào là tới đúng danh sách đã lọc. */
function MyWorkPanel() {
  const work = useQuery({
    queryKey: ['dashboard-summary', 'my-work'],
    queryFn: () => apiFetch<MyWork>('/dashboard/my-work'),
    staleTime: 15_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const items = work.data?.items ?? [];
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 className="text-base font-semibold">Việc cần xử lý của tôi</h2>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">Gom từ hồ sơ, công việc, lịch trực, tài sản và giám định</p>
        </div>
        {items.length ? <Badge tone={items.some((i) => i.urgency === 'urgent') ? 'danger' : 'warning'}>{formatNumber(work.data!.total)} việc</Badge> : null}
      </div>
      {work.isLoading ? (
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div>
      ) : work.isError && !work.data ? (
        <QueryError error={work.error} onRetry={() => void work.refetch()} retrying={work.isFetching} what="việc cần xử lý" className="m-4" />
      ) : items.length ? (
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-px bg-[var(--border-light)]">
          {items.map((item) => (
            <li key={item.key} className="bg-[var(--card)]">
              <Link href={item.href} className="group flex h-full items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--accent)]">
                <span className={cn('min-w-9 text-right text-[22px] font-semibold leading-none tabular-nums', item.urgency === 'urgent' ? 'text-red-700 dark:text-red-300' : 'text-[var(--foreground)]')}>{formatNumber(item.count)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium leading-snug">{item.label}</span>
                  <span className="block text-xs text-[var(--text-muted)]">{WORK_MODULE[item.module] ?? item.module}{item.urgency === 'urgent' ? ' · cần xử lý ngay' : ''}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-[var(--text-muted)] transition group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-4 py-4 text-[13px] text-[var(--muted-foreground)]"><CheckCircle2 className="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden /> Không có việc nào đang chờ bạn.</p>
      )}
    </Card>
  );
}

function JobStatus({ status, active }: { status: string | null; active: boolean }) {
  if (!active) return <Badge tone="muted">Tạm dừng</Badge>;
  if (status === 'SUCCESS') return <Badge tone="success"><CheckCircle2 className="size-3" /> Ổn định</Badge>;
  if (status === 'FAILED') return <Badge tone="danger">Cần kiểm tra</Badge>;
  return <Badge tone="warning">Chờ chạy</Badge>;
}

const WORK_MODULE: Record<string, string> = { hsba: 'Hồ sơ bệnh án', task: 'Công việc', duty: 'Lịch trực', asset: 'Tài sản', bhyt: 'BHYT' };

export function DashboardOverview() {
  const user = useAuth((state) => state.user);
  const can = useAuth((state) => state.can);
  const [now, setNow] = useState(() => new Date());
  const summary = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiFetch<DashboardSummary>('/dashboard/summary?days=14'),
    staleTime: 20_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  // SSE làm mới ngay các chỉ số bị ảnh hưởng; polling 60 giây chỉ là lưới an
  // toàn cho tab ngủ hoặc kết nối tạm mất.
  useRealtimeInvalidate({
    hsba: [['dashboard-summary']],
    report: [['dashboard-summary']],
    system: [['dashboard-summary']],
  }, 1_000);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const greeting = now.getHours() < 12 ? 'Chào buổi sáng' : now.getHours() < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  const firstName = (user?.fullName ?? '').trim().split(/\s+/).at(-1) ?? '';
  const data = summary.data;
  const trend = useMemo(
    () => (data?.hsba.trend ?? []).map((item) => ({ ...item, label: dateLabel(item.day) })),
    [data?.hsba.trend],
  );
  const quickLinks = [
    can('hsba.request.view') ? { href: '/ho-so-benh-an', label: 'Hồ sơ bệnh án', note: 'Theo dõi yêu cầu', icon: ClipboardList, tone: 'text-blue-700 bg-blue-50 dark:bg-blue-950/45 dark:text-blue-300' } : null,
    can('report.view.view') ? { href: '/bao-cao', label: 'Báo cáo khoa', note: 'Nhập và xem số liệu', icon: BarChart3, tone: 'text-violet-700 bg-violet-50 dark:bg-violet-950/45 dark:text-violet-300' } : null,
    can('duty.manage') || can('duty.manage-all') ? { href: '/lich-truc/theo-doi-xac-thuc', label: 'Ca trực', note: 'Theo dõi xác thực', icon: HeartPulse, tone: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/45 dark:text-emerald-300' } : null,
    can('asset.view') ? { href: '/tai-san', label: 'Tài sản', note: 'Tra cứu nhanh', icon: Building2, tone: 'text-amber-700 bg-amber-50 dark:bg-amber-950/45 dark:text-amber-300' } : null,
  ].filter((item): item is NonNullable<typeof item> => !!item);

  return (
    <section className="space-y-4" aria-label="Tổng quan vận hành">
      <div className="relative overflow-hidden rounded-lg border bg-[var(--card)] p-4 text-[var(--foreground)] shadow-sm">
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="mb-2 inline-flex h-[22px] items-center gap-1.5 rounded-[11px] border border-[rgb(26_187_156/0.2)] bg-[var(--primary-lt)] px-2 text-[11.5px] font-medium text-[var(--accent-foreground)]">
              <LayoutDashboard className="size-3.5" /> Trung tâm điều hành
            </div>
            <h1 className="text-[22px] font-semibold leading-[1.25] tracking-[-0.4px]">{greeting}{firstName ? `, ${firstName}` : ''}</h1>
            <p className="mt-1 max-w-2xl text-[13px] text-[var(--muted-foreground)]">Nắm bắt vận hành bệnh viện từ các chỉ số quan trọng, cập nhật theo thời gian thực trong đúng phạm vi được cấp quyền.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="rounded-md border bg-[var(--muted)] px-3 py-2">
              <div className="text-[var(--muted-foreground)]">{scopeLabel(data?.scope)}</div>
              <div className="mt-0.5 font-medium text-[var(--foreground)]">{new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(now)}</div>
            </div>
            <div className="rounded-md border bg-[var(--muted)] px-3 py-2">
              <RealtimeDot className="text-[var(--foreground)]" />
            </div>
          </div>
        </div>
      </div>

      <MyWorkPanel />

      {summary.isError ? <QueryError error={summary.error} onRetry={() => void summary.refetch()} retrying={summary.isFetching} what="một phần số liệu tổng quan" /> : null}

      <div className={cn('grid gap-3 sm:grid-cols-2', data?.access?.users === false ? 'xl:grid-cols-3' : 'xl:grid-cols-4')}>
        <MetricCard label="Hồ sơ chờ xử lý" value={data ? formatNumber(data.hsba.pending) : '—'} hint={`${data ? formatNumber(data.hsba.today) : '—'} hồ sơ tạo hôm nay`} icon={<ClipboardList className="size-5" />} tone="blue" href={can('hsba.request.view') ? '/ho-so-benh-an' : undefined} />
        <MetricCard label="Hoàn tất trong kỳ" value={data ? formatNumber(data.hsba.completed) : '—'} hint={`${data ? formatNumber(data.hsba.total) : '—'} hồ sơ trong phạm vi`} icon={<CheckCircle2 className="size-5" />} tone="emerald" href={can('hsba.request.view') ? '/ho-so-benh-an' : undefined} />
        <MetricCard label="Báo cáo hôm nay" value={data ? formatNumber(data.reports.entriesToday) : '—'} hint={`${data ? formatNumber(data.reports.departmentsToday) : '—'} khoa đã nhập dữ liệu`} icon={<FileSpreadsheet className="size-5" />} tone="violet" href={can('report.view.view') ? '/bao-cao' : undefined} />
        {data?.access?.users === false ? null : <MetricCard label="Người dùng hoạt động" value={data ? formatNumber(data.users.active) : '—'} hint={`${data ? formatNumber(data.departments.reportable) : '—'} khoa có báo cáo`} icon={<Users className="size-5" />} tone="amber" href={can('user.view') ? '/quan-tri/nguoi-dung' : undefined} />}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(19rem,0.8fr)]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
            <div>
              <div className="text-base font-semibold">Nhịp độ hồ sơ 14 ngày</div>
              <div className="mt-0.5 text-xs text-[var(--muted-foreground)]">Số hồ sơ phát sinh và hoàn tất theo ngày</div>
            </div>
            <Badge tone={data?.hsba.pending ? 'warning' : 'success'}>{data?.hsba.pending ? `${formatNumber(data.hsba.pending)} cần xử lý` : 'Không có tồn đọng'}</Badge>
          </div>
          <CardBody className="h-64 p-3 sm:h-[17.5rem] sm:p-4">
            {summary.isLoading ? <Skeleton className="h-full" /> : trend.length ? (
              <HsbaTrendChart data={trend} />
            ) : <div className="flex h-full items-center justify-center text-sm text-[var(--muted-foreground)]">Chưa có dữ liệu hồ sơ trong 14 ngày gần nhất</div>}
          </CardBody>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b px-4 py-3.5">
            <div>
              <div className="text-base font-semibold">Truy cập nhanh</div>
              <div className="mt-0.5 text-xs text-[var(--muted-foreground)]">Các phân hệ bạn được phép sử dụng</div>
            </div>
            <Activity className="size-4 text-[var(--accent-foreground)]" />
          </div>
          <CardBody className="grid gap-2 p-3">
            {quickLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} className="group flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 transition hover:border-[var(--primary)]/30 hover:bg-[var(--accent)]">
                  <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', item.tone)}><Icon className="size-4.5" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.label}</span><span className="block truncate text-xs text-[var(--muted-foreground)]">{item.note}</span></span>
                  <ArrowRight className="size-4 shrink-0 text-[var(--muted-foreground)] transition group-hover:translate-x-0.5 group-hover:text-[var(--accent-foreground)]" />
                </Link>
              );
            })}
            {!quickLinks.length ? <div className="px-2 py-8 text-center text-sm text-[var(--muted-foreground)]">Chưa có phân hệ nào được cấp quyền.</div> : null}
          </CardBody>
        </Card>
      </div>

      <div className={cn('grid gap-4', data?.access?.jobs === false ? '' : 'xl:grid-cols-2')}>
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b px-4 py-3.5">
            <div><div className="text-base font-semibold">{data?.access?.audit === false ? 'Hoạt động của bạn' : 'Hoạt động gần đây'}</div><div className="mt-0.5 text-xs text-[var(--muted-foreground)]">{data?.access?.audit === false ? 'Các thao tác bạn vừa thực hiện' : 'Nhật ký thao tác hệ thống mới nhất'}</div></div>
            <BellRing className="size-4 text-[var(--accent-foreground)]" />
          </div>
          <CardBody className="p-0">
            {summary.isLoading ? <div className="space-y-3 p-4">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-12" />)}</div> : data?.recentAudit.length ? (
              <div className="divide-y">
                {data.recentAudit.slice(0, 5).map((item) => (
                  <div key={item.id} className="flex min-w-0 items-start gap-3 px-4 py-3">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[var(--primary)]" />
                    <div className="min-w-0 flex-1"><div className="truncate text-sm"><span className="font-semibold">{item.fullName || item.username}</span> <span className="text-[var(--muted-foreground)]">{item.description || item.module}</span></div><div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">{item.module} · {formatDateTime(item.createdAt)}</div></div>
                  </div>
                ))}
              </div>
            ) : <div className="px-4 py-12 text-center text-sm text-[var(--muted-foreground)]">Chưa có hoạt động để hiển thị</div>}
          </CardBody>
        </Card>

        {data?.access?.jobs === false ? null : (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b px-4 py-3.5">
            <div><div className="text-base font-semibold">Tình trạng tác vụ hệ thống</div><div className="mt-0.5 text-xs text-[var(--muted-foreground)]">Theo dõi các tác vụ định kỳ đang bật</div></div>
            <ShieldCheck className="size-4 text-emerald-600" />
          </div>
          <CardBody className="p-0">
            {summary.isLoading ? <div className="space-y-3 p-4">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-12" />)}</div> : data?.jobs.length ? (
              <div className="divide-y">
                {data.jobs.slice(0, 5).map((job) => (
                  <div key={job.id} className="flex min-w-0 items-center gap-3 px-4 py-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[var(--muted)] text-[var(--muted-foreground)]"><Clock3 className="size-4" /></span>
                    <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{job.name}</div><div className="truncate font-mono text-[10px] text-[var(--muted-foreground)]">{job.cron} · {job.lastRunAt ? formatDateTime(job.lastRunAt) : 'chưa chạy'}</div></div>
                    <JobStatus status={job.lastStatus} active={job.active} />
                  </div>
                ))}
              </div>
            ) : <div className="px-4 py-12 text-center text-sm text-[var(--muted-foreground)]">Chưa có tác vụ định kỳ đang bật</div>}
          </CardBody>
        </Card>
        )}
      </div>

    </section>
  );
}
