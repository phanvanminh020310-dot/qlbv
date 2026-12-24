'use client';

import { useQuery } from '@tanstack/react-query';
import { Database, GitBranch, KeyRound, RefreshCw, Terminal } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { ErdDiagram } from '@/components/admin/erd-diagram';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { SqlSchemaResponse } from '@/lib/sql-schema';

/** Sơ đồ quan hệ CSDL (ERD) đọc trực tiếp PK/FK từ PostgreSQL đang chạy — chỉ đọc. */
export default function DatabaseRelationModelPage() {
  const user = useAuth((state) => state.user);
  const isAdmin = !!user?.isSuperAdmin || (user?.permissions ?? []).includes('data-tools.view');
  const schema = useQuery({ queryKey: ['sql-console-schema'], queryFn: () => apiFetch<SqlSchemaResponse>('/admin/sql/schema'), enabled: isAdmin, staleTime: 5 * 60_000 });
  const tables = useMemo(() => schema.data?.tables ?? [], [schema.data]);
  const fkCount = tables.reduce((n, t) => n + (t.foreignKeys ?? []).length, 0);
  const pkCount = tables.reduce((n, t) => n + t.primaryKey.length, 0);

  if (!isAdmin) return <EmptyState title="Chưa có quyền Xem công cụ dữ liệu" description="Thông tin bảng, khóa chính và khóa ngoại chỉ mở cho tài khoản được cấp quyền Xem công cụ dữ liệu (data-tools.view)." />;

  return (
    <div className="space-y-3">
      <PageHeader
        title="Sơ đồ quan hệ CSDL"
        description="Toàn cảnh các bảng và liên kết khoá ngoại, đọc trực tiếp từ PostgreSQL đang chạy. Bấm một bảng để xem các bảng liên quan."
        actions={
          <>
            <div className="hidden items-center gap-3 rounded-lg border bg-[var(--card)] px-3 py-1.5 text-xs sm:flex">
              <span className="inline-flex items-center gap-1.5">
                <Database className="size-3.5 text-sky-600" /> <b>{tables.length}</b> bảng
              </span>
              <span className="inline-flex items-center gap-1.5">
                <KeyRound className="size-3.5 text-amber-600" /> <b>{pkCount}</b> cột PK
              </span>
              <span className="inline-flex items-center gap-1.5">
                <GitBranch className="size-3.5 text-violet-600" /> <b>{fkCount}</b> liên kết
              </span>
            </div>
            <Link href="/quan-tri/truy-van-sql">
              <Button variant="outline" size="sm">
                <Terminal /> SQL Console
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={() => schema.refetch()} loading={schema.isFetching}>
              <RefreshCw /> Làm mới
            </Button>
          </>
        }
      />
      {schema.isError ? <EmptyState title="Không đọc được cấu trúc CSDL" description={(schema.error as Error).message} /> : <ErdDiagram tables={tables} loading={schema.isLoading} />}
    </div>
  );
}
