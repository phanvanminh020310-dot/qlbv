'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';

export interface RegisterRow {
  id: number;
  code: string;
  name: string;
  cells: Record<string, string>;
}
export const splitPath = (p: string) => p.split(' › ');

export function RegisterEditor({
  row,
  columns,
  onClose,
  onImport,
}: {
  row?: RegisterRow;
  columns: string[];
  onClose: () => void;
  onImport?: () => void;
}) {
  const [cells, setCells] = useState(row?.cells ?? {});
  const [paths, setPaths] = useState(columns);
  const [group, setGroup] = useState('Nhận diện');
  const [adding, setAdding] = useState(false);
  const [newGroup, setNewGroup] = useState('');
  const [label, setLabel] = useState('');
  const qc = useQueryClient();
  const groups = [...new Set(paths.map((p) => splitPath(p)[0]))];
  const save = useMutation({
    mutationFn: () =>
      apiFetch(row ? `/assets/register/${row.id}` : '/assets/register', {
        method: row ? 'PUT' : 'POST',
        body: { cells, previous: row?.cells },
      }),
    onSuccess: () => {
      for (const key of ['asset-register', 'asset', 'assets', 'asset-dashboard'])
        qc.invalidateQueries({ queryKey: [key] });
      toast.success('Đã lưu thiết bị');
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const add = () => {
    const g = newGroup.trim(),
      l = label.trim();
    if (!g || !l) return;
    const path = g + ' › ' + l;
    if (paths.includes(path)) {
      toast.error('Tiêu chí đã tồn tại');
      return;
    }
    setPaths([...paths, path]);
    setGroup(splitPath(path)[0]);
    setAdding(false);
    setCells({ ...cells, [path]: '' });
    setLabel('');
  };
  return (
    <Dialog
      open
      onClose={() => !save.isPending && onClose()}
      size="lg"
      title={row ? row.name : 'Thêm thiết bị CNTT'}
      description={row ? row.code : 'Điền tên máy, loại máy hoặc thông số nhận diện.'}
      footer={
        <>
          {!row && onImport && (
            <Button variant="outline" className="mr-auto" onClick={onImport}>
              Nhập từ DSMay
            </Button>
          )}
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>
            Đóng
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Lưu thiết bị
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-3 border-b pb-4">
        <label className="min-w-48 flex-1 text-xs font-medium">
          Nhóm tiêu chí
          <Select value={group} onChange={(e) => setGroup(e.target.value)}>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </Select>
        </label>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setNewGroup(group);
            setAdding(!adding);
          }}
        >
          Thêm tiêu chí
        </Button>
      </div>
      {adding && (
        <div className="my-3 grid items-end gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto]">
          <label className="text-xs">
            Nhóm
            <Input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} />
          </label>
          <label className="text-xs">
            Tên tiêu chí
            <Input value={label} onChange={(e) => setLabel(e.target.value)} autoFocus />
          </label>
          <Button size="sm" disabled={!label.trim() || !newGroup.trim()} onClick={add}>
            Thêm
          </Button>
        </div>
      )}
      <div className="grid gap-4 pt-4 sm:grid-cols-2">
        {paths
          .filter((p) => splitPath(p)[0] === group)
          .map((p) => (
            <label key={p} className="space-y-1 text-sm">
              {splitPath(p).slice(1).join(' / ')}
              <Input value={cells[p] ?? ''} onChange={(e) => setCells({ ...cells, [p]: e.target.value })} />
            </label>
          ))}
      </div>
    </Dialog>
  );
}
