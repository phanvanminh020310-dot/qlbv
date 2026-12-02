'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, ListTree, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { ColumnMeta, ColumnType } from './register-types';

const TYPES: { value: ColumnType | ''; label: string }[] = [
  { value: 'text', label: 'Văn bản' },
  { value: 'number', label: 'Số' },
  { value: 'money', label: 'Tiền (đ)' },
  { value: 'date', label: 'Ngày' },
  { value: 'select', label: 'Danh sách chọn' },
];
const ROLE_LABEL: Record<string, string> = {
  GROUP_CODE: 'Mã DMMay', DEPT: 'Khoa', LOCATION: 'Vị trí', TYPE: 'Loại máy', NAME: 'Tên máy', PRICE: 'Đơn giá → nguyên giá',
  FUNDING: 'Nguồn kinh phí', DATE: 'Ngày đưa vào dùng', STATUS: 'Tình trạng', OPEN: 'KK đầu kỳ', INC: 'Tăng', DEC: 'Giảm',
  ACTUAL: 'SL thực tế (công thức)', AMOUNT: 'Thành tiền (công thức)', DISPOSE: 'Xin thanh lý', Q1: 'Cấp 1', Q2: 'Cấp 2',
  Q3: 'Cấp 3', Q4: 'Cấp 4', Q5: 'Cấp 5', SERIAL: 'Serial', MODEL: 'Model', SPEC: 'Thông số', NOTE: 'Ghi chú',
};

/** Tab "Tiêu chí": cây tiêu chí nhiều tầng, kiểu dữ liệu, danh sách chọn, ẩn/hiện; thêm tiêu chí mới không cần sửa mã. */
export function RegisterCriteria({ columns, editable }: { columns: ColumnMeta[]; editable: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState('');
  const [group, setGroup] = useState('');
  const [label, setLabel] = useState('');
  const [type, setType] = useState<ColumnType>('text');
  const tree = useMemo(() => {
    const m = new Map<string, ColumnMeta[]>();
    for (const c of columns) {
      const g = c.levels.length > 1 ? c.levels[0] : 'Thông tin máy (cột A–R)';
      m.set(g, [...(m.get(g) ?? []), c]);
    }
    return [...m];
  }, [columns]);
  const save = async (path: string, patch: Record<string, unknown>) => {
    setBusy(path);
    try {
      await apiFetch('/assets/register/schema', { method: 'PUT', body: { path, ...patch } });
      await qc.invalidateQueries({ queryKey: ['asset-register'] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const add = async () => {
    const g = group.trim().split(/\s*[›/>]\s*/).filter(Boolean).join(' › ');
    const l = label.trim();
    if (!g || !l) return toast.error('Nhập nhóm và tên tiêu chí');
    const path = g + ' › ' + l;
    if (columns.some((c) => c.path === path)) return toast.error('Tiêu chí đã tồn tại');
    await save(path, { dataType: type });
    toast.success('Đã thêm tiêu chí ' + path);
    setLabel('');
  };
  return (
    <div className="space-y-4">
      {editable && (
        <section className="rounded-xl border bg-[var(--card)] p-4">
          <h3 className="mb-1 flex items-center gap-2 font-semibold">
            <Plus className="size-4 text-teal-700" /> Thêm tiêu chí
          </h3>
          <p className="mb-3 text-xs text-[var(--muted-foreground)]">
            Nhóm có thể nhiều tầng, viết cách nhau bằng dấu › hoặc / (vd: Số lượng KK 0h ngày 01.01.2026 / Thực tế kiểm kê). Tiêu chí mới
            xuất hiện ngay trên bảng, trong biểu mẫu sửa và trong tệp Excel xuất ra.
          </p>
          <div className="flex flex-wrap gap-2">
            <Input className="min-w-60 flex-1" list="criteria-groups" placeholder="Nhóm" value={group} onChange={(e) => setGroup(e.target.value)} />
            <datalist id="criteria-groups">
              {[...new Set(columns.filter((c) => c.levels.length > 1).map((c) => c.levels.slice(0, -1).join(' › ')))].map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
            <Input className="min-w-48 flex-1" placeholder="Tên tiêu chí" value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
            <Select className="w-auto" value={type} onChange={(e) => setType(e.target.value as ColumnType)}>
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
            <Button onClick={add} loading={busy !== '' && busy === group + ' › ' + label}>
              Thêm
            </Button>
          </div>
        </section>
      )}
      {tree.map(([g, list]) => (
        <section key={g} className="rounded-xl border bg-[var(--card)]">
          <h3 className="flex items-center gap-2 border-b px-4 py-2.5 font-semibold">
            <ListTree className="size-4 text-teal-700" /> {g}
            <span className="text-xs font-normal text-[var(--muted-foreground)]">{list.length} tiêu chí</span>
          </h3>
          <div className="divide-y">
            {list.map((c) => (
              <div key={c.path} className={cn('flex flex-wrap items-center gap-2 px-4 py-2 text-sm', c.hidden && 'opacity-60')}>
                <div className="min-w-56 flex-1">
                  <div className="font-medium">{c.levels.slice(c.levels.length > 1 ? 1 : 0).join(' › ')}</div>
                  <div className="text-[11px] text-[var(--muted-foreground)]">
                    {ROLE_LABEL[c.role] ? `Vai trò: ${ROLE_LABEL[c.role]}` : 'Tiêu chí mở rộng'}
                  </div>
                </div>
                <Select
                  aria-label={'Kiểu ' + c.path}
                  className="h-8 w-40 text-xs"
                  disabled={!editable || busy === c.path}
                  value={c.type}
                  onChange={(e) => save(c.path, { dataType: e.target.value })}
                >
                  {TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </Select>
                {c.type === 'select' && (
                  <Input
                    aria-label={'Danh sách chọn ' + c.path}
                    className="h-8 min-w-60 flex-1 text-xs"
                    disabled={!editable}
                    defaultValue={c.options.join('; ')}
                    placeholder="Các lựa chọn, cách nhau dấu ;"
                    onBlur={(e) => {
                      const next = e.target.value.split(';').map((x) => x.trim()).filter(Boolean);
                      if (next.join(';') !== c.options.join(';')) save(c.path, { options: next });
                    }}
                  />
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!editable || busy === c.path}
                  aria-label={c.hidden ? 'Hiện tiêu chí' : 'Ẩn tiêu chí'}
                  title={c.hidden ? 'Đang ẩn trên bảng — bấm để hiện' : 'Ẩn khỏi bảng (dữ liệu vẫn giữ và vẫn xuất Excel)'}
                  onClick={() => save(c.path, { hidden: !c.hidden })}
                >
                  {c.hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </Button>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
