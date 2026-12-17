'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared/page-header';
import { Card, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Switch } from '@/components/ui/input';
import { PageLoading } from '@/components/ui/page-loading';
import { TableWrap, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch } from '@/lib/api';

interface ColumnItem {
  departmentId: number;
  code: string;
  name: string;
  label: string;
  sortOrder: number;
  active: boolean;
}

/** Cấu hình cột khoa hiển thị trên bảng quân số (nhãn in, thứ tự, ẩn/hiện). */
export default function CauHinhQuanSoPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['daily-strength-columns'],
    queryFn: () => apiFetch<ColumnItem[]>('/daily-strength/columns'),
  });
  const [items, setItems] = useState<ColumnItem[]>([]);
  useEffect(() => {
    if (data) setItems(data);
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/daily-strength/columns', {
        method: 'PUT',
        body: {
          items: items.map((i) => ({
            departmentId: i.departmentId,
            label: i.label,
            sortOrder: i.sortOrder,
            active: i.active,
          })),
        },
      }),
    onSuccess: () => {
      toast.success('Đã lưu cấu hình cột quân số');
      void queryClient.invalidateQueries({ queryKey: ['daily-strength-columns'] });
      void queryClient.invalidateQueries({ queryKey: ['daily-strength-day'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  if (isLoading) return <PageLoading label="Đang tải cấu hình cột…" />;
  if (!items.length) return <EmptyState title="Chưa có khoa/phòng nào" />;

  const patch = (departmentId: number, changes: Partial<ColumnItem>) =>
    setItems((list) => list.map((i) => (i.departmentId === departmentId ? { ...i, ...changes } : i)));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cấu hình cột quân số"
        description="Cột luôn gắn khoa/phòng thật trong danh mục. Ẩn khoa không báo cáo mà không xóa lịch sử."
        actions={
          <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            <Save className="h-4 w-4" /> Lưu cấu hình
          </Button>
        }
      />
      <Card>
        <TableWrap>
          <table className="w-full">
            <thead>
              <tr>
                <Th>Khoa/phòng</Th>
                <Th>Nhãn cột trên bảng</Th>
                <Th>Thứ tự</Th>
                <Th>Hiển thị</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <Tr key={item.departmentId}>
                  <Td>
                    <span className="font-medium">{item.name}</span>{' '}
                    <span className="text-muted-foreground">({item.code})</span>
                  </Td>
                  <Td>
                    <Input
                      value={item.label}
                      onChange={(e) => patch(item.departmentId, { label: e.target.value })}
                      className="w-40"
                      aria-label={`Nhãn cột ${item.name}`}
                    />
                  </Td>
                  <Td>
                    <Input
                      type="number"
                      value={item.sortOrder}
                      onChange={(e) => patch(item.departmentId, { sortOrder: Number(e.target.value) || 0 })}
                      className="w-24"
                      aria-label={`Thứ tự ${item.name}`}
                    />
                  </Td>
                  <Td>
                    <Switch
                      checked={item.active}
                      onCheckedChange={(checked: boolean) => patch(item.departmentId, { active: checked })}
                    />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>
    </div>
  );
}
