'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  Copy,
  Crown,
  KeyRound,
  Plus,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/shared/page-header';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Input, Label, Select } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn, normalizeVN } from '@/lib/utils';
import { EffectivePermissionsTab } from '@/components/permissions/effective-permissions-tab';

const SUPER_ADMIN_ROLE = 'SUPER_ADMIN';

interface Role {
  id: number;
  code: string;
  name: string;
  description?: string;
  dataScope: 'OWN' | 'DEPT' | 'ALL';
  priority: number;
  color?: string;
  userCount?: number;
  isSystem: boolean;
  active: boolean;
}

interface Permission {
  id: number;
  code: string;
  module: string;
  action: string;
  name: string;
  description?: string;
}

interface Matrix {
  roles: Role[];
  permissions: Permission[];
  granted: Record<string, string[]>;
}

interface RoleMember {
  id: number;
  username: string;
  fullName: string;
  title?: string;
}

interface RoleDetail extends Role {
  members: RoleMember[];
}

/** Nhãn tiếng Việt cho nhóm quyền — giúp read ma trận phân quyền nhanh, không bị rối mã kỹ thuật. */
const MODULE_LABEL: Record<string, string> = {
  dashboard: 'Tổng quan',
  department: 'Khoa — phòng ban',
  'hsba.request': 'HSBA — đề xuất sửa',
  'hsba.workflow': 'HSBA — luồng ký duyệt',
  'report.view': 'Báo cáo — xem',
  'report.entry': 'Báo cáo — nhập liệu',
  'report.snapshot': 'Báo cáo — chốt kỳ',
  'report.summary': 'Báo cáo — tổng hợp',
  'report.template': 'Báo cáo — mẫu biểu',
  'report.export': 'Báo cáo — xuất dữ liệu',
  asset: 'Tài sản',
  'asset.catalog': 'Tài sản — danh mục',
  'asset.transaction': 'Tài sản — phiếu biến động',
  'asset.depreciation': 'Tài sản — hao mòn / khấu hao',
  'asset.inventory': 'Tài sản — kiểm kê',
  'asset.report': 'Tài sản — báo cáo',
  'asset.label': 'Tài sản — in tem nhãn',
  'print.template': 'In ấn — mẫu in',
  'print.render': 'In ấn — in/sử dụng mẫu',
  'studio.report': 'Studio — báo cáo động',
  'studio.dashboard': 'Studio — dashboard động',
  user: 'Người dùng',
  role: 'Vai trò & phân quyền',
  'audit.log': 'Nhật ký hệ thống',
  setting: 'Cấu hình hệ thống',
  backup: 'Sao lưu — phục hồi',
  job: 'Tác vụ định kỳ',
  utility: 'Tiện ích',
  file: 'Tệp đính kèm',
  data: 'Dữ liệu — nhập/xuất',
  'data-tools': 'Công cụ dữ liệu',
  bhyt: 'BHYT — xử lý cảnh báo', 'bhyt.icd10': 'BHYT — danh mục Mã ICD10',
  duty: 'Lịch trực khám', 'duty-attendance': 'Chấm công trực',
  'daily-strength.entry': 'Quân số — nhập khoa', 'daily-strength.summary': 'Quân số — tổng hợp',
  'daily-strength.day': 'Quân số — khóa/xác nhận ngày', 'daily-strength.config': 'Quân số — cấu hình',
  'daily-strength': 'Quân số hằng ngày', 'staff-learning': 'Lịch học cán bộ nhân viên',
  task: 'Quản lý công việc', job_title: 'Danh mục chức danh',
  management_position: 'Danh mục chức vụ', employee_type: 'Danh mục loại nhân viên',
  'print.datasource': 'In ấn — nguồn dữ liệu', system: 'Hệ thống',
};

/** Quyền nhạy cảm: cần cân nhắc kỹ khi gán — hiển thị cảnh báo đỏ. */
const SENSITIVE_PREFIXES = ['user.', 'role.', 'setting.', 'backup.', 'audit.', 'print.datasource.', 'data.', 'data-tools.', 'system.'];
const SENSITIVE_CODES = new Set(['duty.manage-all','duty.exception.resolve','duty.period.manage','asset.delete','asset.import','asset.transaction.approve','asset.inventory.approve','asset.view-all','hsba.request.view-all','report.view.all-departments','bhyt.manage','job.run','file.delete']);

/** Màu preset để gắn nhận diện vai trò trên giao diện. */
const ROLE_COLORS = [
  '#d63939', '#f76707', '#f59f00', '#65A30D', '#2fb344', '#1abb9c',
  '#17a2b8', '#066fd1', '#4F46E5', '#ae3ec9', '#C026D3', '#d6336c',
  '#626d7d', '#1e2633',
];

const SCOPE_LABEL: Record<string, string> = {
  ALL: 'Toàn viện',
  DEPT: 'Theo khoa',
  OWN: 'Cá nhân',
};

const isSensitive = (code: string): boolean => SENSITIVE_CODES.has(code) || SENSITIVE_PREFIXES.some((p) => code.startsWith(p));

/** Nhóm vai trò theo phân hệ để danh sách 22+ vai trò không còn phẳng, rối. */
function roleGroup(r: Role): string {
  const c = r.code;
  if (['SUPER_ADMIN','ADMIN','LANH_DAO'].includes(c)) return '1 · Quản trị & điều hành';
  if (c.startsWith('BHYT')) return '2 · BHYT';
  if (['KHTB','BAO_HIEM','TAI_CHINH','NHAP_LIEU'].includes(c)) return '3 · Hồ sơ bệnh án & phê duyệt';
  if (c.includes('TAI_SAN')) return '4 · Tài sản';
  if (c.includes('BAO_CAO')) return '5 · Báo cáo khoa';
  if (c.includes('TRUC') || c.includes('CHAM_CONG') || c.includes('LICH_HOC') || c.includes('CONG_VIEC')) return '6 · Lịch trực · chấm công · công việc';
  if (c === 'TRUONG_KHOA') return '7 · Khoa/phòng dùng chung';
  return '8 · Vai trò tùy biến / khác';
}

function RoleDot({ color }: { color?: string }) {
  return (
    <span
      className="inline-block size-2.5 shrink-0 rounded-full ring-2 ring-[var(--background)]"
      style={{ background: color || '#7e8896' }}
      title={color}
    />
  );
}

/** Phân hệ (nhóm lớn) của một module quyền — đồng bộ với thẻ Quyền theo tài khoản. */
const ADMIN_MODULES = new Set([
  'user', 'role', 'department', 'job_title', 'management_position', 'employee_type',
  'setting', 'backup', 'audit.log', 'job', 'utility', 'file', 'data', 'data-tools', 'system',
]);
const GROUP_BY_PREFIX: Record<string, { key: string; label: string }> = {
  dashboard: { key: 'dashboard', label: 'Tổng quan' },
  asset: { key: 'asset', label: 'Tài sản' },
  report: { key: 'report', label: 'Báo cáo' },
  hsba: { key: 'hsba', label: 'Hồ sơ bệnh án (HSBA)' },
  bhyt: { key: 'bhyt', label: 'Bảo hiểm y tế (BHYT)' },
  'daily-strength': { key: 'daily-strength', label: 'Quân số hằng ngày' },
  duty: { key: 'duty', label: 'Lịch trực & chấm công' },
  'duty-attendance': { key: 'duty', label: 'Lịch trực & chấm công' },
  print: { key: 'print', label: 'In ấn' },
  studio: { key: 'studio', label: 'Studio báo cáo động' },
  'staff-learning': { key: 'staff-learning', label: 'Lịch học / đào tạo' },
  task: { key: 'task', label: 'Công việc' },
};
const GROUP_ORDER = [
  'dashboard', 'bhyt', 'hsba', 'report', 'asset', 'daily-strength', 'duty',
  'staff-learning', 'task', 'print', 'studio', 'admin',
];
function groupOfModule(module: string): { key: string; label: string } {
  if (ADMIN_MODULES.has(module)) return { key: 'admin', label: 'Quản trị hệ thống' };
  const prefix = module.split('.')[0] ?? module;
  return GROUP_BY_PREFIX[prefix] ?? { key: prefix, label: MODULE_LABEL[module] ?? prefix };
}

/**
 * Chọn quyền theo phân hệ dạng accordion: điều hướng nhanh bằng chip phân hệ,
 * tìm quyền (tự mở nhóm khớp), đếm x/y từng phân hệ và từng chức năng,
 * chọn/bỏ cả phân hệ hoặc cả chức năng. Dùng chung cho sửa quyền vai trò
 * (panel chính) và thêm vai trò mới (trong hộp thoại) để hai nơi không lệch.
 * Mobile: chip cuộn ngang trong khung, lưới quyền 1 cột, nút bấm đủ lớn.
 */
function RolePermissionPicker({
  permissions,
  checked,
  onToggle,
  onToggleMany,
  disabled = false,
  idPrefix,
}: {
  permissions: Permission[];
  checked: Set<string>;
  onToggle: (code: string, value: boolean) => void;
  onToggleMany: (codes: string[], value: boolean) => void;
  disabled?: boolean;
  idPrefix: string;
}) {
  const [keyword, setKeyword] = useState('');
  const [openGroups, setOpenGroups] = useState<Set<string> | null>(null);

  const groups = useMemo(() => {
    const kw = normalizeVN(keyword.trim());
    const byGroup = new Map<string, { key: string; label: string; modules: Map<string, Permission[]>; total: number; selected: number }>();
    for (const perm of permissions) {
      const g = groupOfModule(perm.module);
      let group = byGroup.get(g.key);
      if (!group) {
        group = { key: g.key, label: g.label, modules: new Map(), total: 0, selected: 0 };
        byGroup.set(g.key, group);
      }
      group.total += 1;
      if (checked.has(perm.code)) group.selected += 1;
      if (kw && !normalizeVN(`${perm.name} ${perm.code} ${perm.module} ${MODULE_LABEL[perm.module] ?? ''} ${g.label}`).includes(kw)) continue;
      const list = group.modules.get(perm.module) ?? [];
      list.push(perm);
      group.modules.set(perm.module, list);
    }
    return [...byGroup.values()]
      .filter((g) => g.modules.size > 0)
      .sort((a, b) => {
        const ia = GROUP_ORDER.indexOf(a.key);
        const ib = GROUP_ORDER.indexOf(b.key);
        if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        return a.label.localeCompare(b.label, 'vi');
      });
  }, [permissions, checked, keyword]);

  const searching = keyword.trim().length > 0;
  const isOpen = (key: string, selected: number) =>
    searching ? true : openGroups ? openGroups.has(key) : selected > 0;
  const toggleGroup = (key: string, selected: number) => {
    setOpenGroups((prev) => {
      const next = new Set(prev ?? groups.filter((g) => g.selected > 0).map((g) => g.key));
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    void selected;
  };
  const jumpTo = (key: string) => {
    setOpenGroups((prev) => new Set([...(prev ?? groups.filter((g) => g.selected > 0).map((g) => g.key)), key]));
    requestAnimationFrame(() => {
      document.getElementById(`${idPrefix}-group-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  return (
    <div className="relative space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <Input
            aria-label="Tìm quyền theo tên hoặc mã"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm quyền… (tên, mã, phân hệ)"
            className="h-9 w-full pl-8 text-sm"
          />
        </div>
        <span className="text-xs text-[var(--muted-foreground)]">
          Đang chọn <b className="text-[var(--foreground)]">{checked.size}/{permissions.length}</b> quyền
        </span>
        <span className="ml-auto flex gap-1.5">
          <Button type="button" variant="outline" size="sm" className="min-h-9" onClick={() => setOpenGroups(new Set(groups.map((g) => g.key)))}>
            Mở hết
          </Button>
          <Button type="button" variant="outline" size="sm" className="min-h-9" onClick={() => setOpenGroups(new Set())}>
            Thu gọn hết
          </Button>
        </span>
      </div>

      {/* Điều hướng nhanh phân hệ */}
      <nav aria-label="Đi nhanh tới phân hệ" className="-mx-0.5 flex gap-1.5 overflow-x-auto px-0.5 pb-1">
        {groups.map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => jumpTo(g.key)}
            className={cn(
              'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium',
              g.selected > 0
                ? 'border-[var(--primary)]/50 bg-[var(--primary-lt)] text-[var(--accent-foreground)]'
                : 'hover:bg-[var(--muted)]',
            )}
          >
            {g.label}
            <span className="rounded-full bg-[var(--muted)] px-1.5 text-[10px] font-semibold text-[var(--muted-foreground)]">
              {g.selected}/{g.total}
            </span>
          </button>
        ))}
      </nav>

      {groups.length === 0 ? (
        <EmptyState title="Không tìm thấy quyền phù hợp" description="Thử từ khóa khác hoặc xóa ô tìm kiếm." />
      ) : (
        groups.map((group) => {
          const open = isOpen(group.key, group.selected);
          const groupCodes = [...group.modules.values()].flat().map((perm) => perm.code);
          const allGroupCodes = permissions.filter((perm) => groupOfModule(perm.module).key === group.key).map((perm) => perm.code);
          const allChecked = group.selected === group.total && group.total > 0;
          const partial = group.selected > 0 && !allChecked;
          return (
            <section key={group.key} id={`${idPrefix}-group-${group.key}`} className="scroll-mt-3 overflow-hidden rounded-xl border">
              <div className="flex items-center gap-2 bg-[var(--muted)]/50 px-2 py-1.5 sm:px-3">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggleGroup(group.key, group.selected)}
                  className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-left"
                >
                  <ChevronDown className={cn('size-4 shrink-0 transition-transform', open ? '' : '-rotate-90')} />
                  <span className="min-w-0 truncate text-[13px] font-semibold">{group.label}</span>
                  <Badge tone={group.selected > 0 ? 'success' : 'muted'}>{group.selected}/{group.total}</Badge>
                </button>
                <label
                  className={cn(
                    'flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-[11.5px] text-[var(--muted-foreground)]',
                    disabled && 'pointer-events-none opacity-60',
                  )}
                  title={`Chọn/bỏ mọi quyền của phân hệ ${group.label}`}
                >
                  <input
                    type="checkbox"
                    className="size-4"
                    disabled={disabled}
                    checked={disabled ? true : allChecked}
                    ref={(el) => { if (el) el.indeterminate = !disabled && partial; }}
                    aria-checked={partial ? 'mixed' : undefined}
                    aria-label={`Chọn cả phân hệ ${group.label}`}
                    onChange={(e) => onToggleMany(allGroupCodes, e.target.checked)}
                  />
                  <span className="hidden sm:inline">Cả phân hệ</span>
                </label>
              </div>
              {open ? (
                <div className="space-y-3 p-2.5 sm:p-3">
                  {[...group.modules.entries()].map(([module, perms]) => {
                    const selectedInModule = perms.filter((perm) => checked.has(perm.code)).length;
                    const moduleAll = permissions.filter((perm) => perm.module === module);
                    const moduleSelectedAll = moduleAll.filter((perm) => checked.has(perm.code)).length;
                    return (
                      <div key={module}>
                        <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1">
                          <span className="text-xs font-semibold">{MODULE_LABEL[module] ?? module}</span>
                          <span className="font-mono text-[10px] text-[var(--muted-foreground)]">{module}</span>
                          <span className="text-[11px] text-[var(--muted-foreground)]">{moduleSelectedAll}/{moduleAll.length}</span>
                          {!disabled ? (
                            <span className="ml-auto flex gap-2 text-[11px] font-medium">
                              <button type="button" className="min-h-8 px-1 text-[var(--accent-foreground)] hover:underline" onClick={() => onToggleMany(moduleAll.map((perm) => perm.code), true)}>
                                Chọn hết
                              </button>
                              <button type="button" className="min-h-8 px-1 text-red-600 hover:underline dark:text-red-400" onClick={() => onToggleMany(moduleAll.map((perm) => perm.code), false)}>
                                Bỏ hết
                              </button>
                            </span>
                          ) : null}
                        </div>
                        <div className="grid gap-1 sm:grid-cols-2">
                          {perms.map((perm) => {
                            const sensitive = isSensitive(perm.code);
                            return (
                              <label
                                key={perm.code}
                                className={cn(
                                  'flex min-h-11 items-start gap-2 rounded-lg px-2 py-2 text-sm hover:bg-[var(--muted)]',
                                  disabled ? 'cursor-default' : sensitive ? 'cursor-pointer bg-red-50/50 hover:bg-red-50 dark:bg-red-950/20 dark:hover:bg-red-950/40' : 'cursor-pointer',
                                )}
                                title={perm.description || perm.name}
                              >
                                <input
                                  type="checkbox"
                                  className="mt-0.5 size-4 shrink-0"
                                  disabled={disabled}
                                  checked={disabled ? true : checked.has(perm.code)}
                                  onChange={(e) => onToggle(perm.code, e.target.checked)}
                                />
                                <span className="min-w-0">
                                  <span className="flex flex-wrap items-center gap-1.5">
                                    <span className="break-words">{perm.name}</span>
                                    {sensitive ? <Badge tone="danger">Nhạy cảm</Badge> : null}
                                  </span>
                                  <span className="block break-all font-mono text-[10px] text-[var(--muted-foreground)]">{perm.code}</span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                        <span className="sr-only">{selectedInModule} quyền đang hiện được chọn trong {module}</span>
                      </div>
                    );
                  })}
                  {searching && groupCodes.length < allGroupCodes.length ? (
                    <p className="px-1 text-[11px] text-[var(--muted-foreground)]">
                      Đang hiện {groupCodes.length}/{allGroupCodes.length} quyền khớp từ khóa trong phân hệ này; “Cả phân hệ” vẫn áp cho toàn bộ phân hệ.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>
          );
        })
      )}
    </div>
  );
}

/** Vai trò & ma trận phân quyền chi tiết theo từng chức năng. */
export default function RolesPage() {
  const can = useAuth((s) => s.can);
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [pendingRoleId, setPendingRoleId] = useState<number | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [deleting, setDeleting] = useState<Role | null>(null);
  const [duplicating, setDuplicating] = useState<Role | null>(null);
  const [newCode, setNewCode] = useState('');
  const [showMembers, setShowMembers] = useState(false);
  const [tab, setTab] = useState<'roles' | 'effective'>('roles');
  const [roleKeyword, setRoleKeyword] = useState('');
  const [roleScope, setRoleScope] = useState('');
  const [checkedNew, setCheckedNew] = useState<Set<string>>(new Set());

  const matrixQuery = useQuery({
    queryKey: ['roles-matrix'],
    queryFn: () => apiFetch<Matrix>('/roles/matrix'),
  });
  const { data: matrix, isLoading, isError, isFetching, refetch } = matrixQuery;

  const roles = matrix?.roles ?? [];
  const selected = roles.find((r) => r.id === selectedId) ?? null;
  const isSuper = selected?.code === SUPER_ADMIN_ROLE;
  const roleDetail = useQuery({
    queryKey: ['roles-detail', selectedId],
    enabled: !!selectedId,
    queryFn: () => apiFetch<RoleDetail>(`/roles/${selectedId}`),
  });

  useEffect(() => {
    if (!selectedId && roles.length) setSelectedId(roles[0].id);
  }, [roles, selectedId]);

  useEffect(() => {
    if (selected) setChecked(new Set(matrix?.granted[selected.code] ?? []));
  }, [selected, matrix]);


  const groupedRoles = useMemo(() => {
    const kw = normalizeVN(roleKeyword.trim());
    const map = new Map<string, Role[]>();
    for (const r of roles) {
      if (roleScope && r.dataScope !== roleScope) continue;
      if (kw && !normalizeVN(`${r.name} ${r.code} ${r.description ?? ''}`).includes(kw)) continue;
      const g = roleGroup(r); map.set(g, [...(map.get(g) ?? []), r]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [roles, roleKeyword, roleScope]);

  /** Quyền nhạy cảm mới được tick so với dữ liệu đã lưu — cảnh báo trước khi lưu. */
  const savedPermissions = selected ? matrix?.granted[selected.code] ?? [] : [];
  const permissionDirty = !!selected && (
    checked.size !== savedPermissions.length || savedPermissions.some((code) => !checked.has(code))
  );
  const selectRole = (roleId: number) => {
    if (roleId === selectedId) return;
    if (permissionDirty) setPendingRoleId(roleId);
    else setSelectedId(roleId);
  };

  const newlyGrantedSensitive = useMemo(() => {
    if (!selected) return [];
    const saved = new Set(matrix?.granted[selected.code] ?? []);
    return [...checked].filter((c) => isSensitive(c) && !saved.has(c));
  }, [checked, matrix, selected]);

  const savePermissions = useMutation({
    mutationFn: (payload: { id: number; codes: string[] }) =>
      apiFetch(`/roles/${payload.id}/permissions`, { method: 'PUT', body: { permissionCodes: payload.codes } }),
    onSuccess: async () => {
      toast.success('Đã lưu phân quyền');
      await queryClient.invalidateQueries({ queryKey: ['roles-matrix'] });
      await queryClient.invalidateQueries({ queryKey: ['roles-detail'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const saveRole = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing && editing !== 'new'
        ? apiFetch(`/roles/${(editing as Role).id}`, { method: 'PUT', body: payload })
        : apiFetch('/roles', { method: 'POST', body: payload }),
    onSuccess: async () => {
      toast.success('Đã lưu vai trò');
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ['roles-matrix'] });
      await queryClient.invalidateQueries({ queryKey: ['roles-detail'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const removeRole = useMutation({
    mutationFn: (id: number) => apiFetch(`/roles/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast.success('Đã xoá vai trò');
      setDeleting(null);
      setSelectedId(null);
      await queryClient.invalidateQueries({ queryKey: ['roles-matrix'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const duplicateRole = useMutation({
    mutationFn: (payload: { id: number; code: string }) =>
      apiFetch(`/roles/${payload.id}/duplicate`, { method: 'POST', body: { code: payload.code } }),
    onSuccess: async () => {
      toast.success('Đã nhân bản vai trò');
      setDuplicating(null);
      setNewCode('');
      await queryClient.invalidateQueries({ queryKey: ['roles-matrix'] });
    },
    onError: (err) => toast.error((err as Error).message),
  });

  const openRoleForm = (role: Role | 'new'): void => {
    if (role === 'new') setCheckedNew(new Set());
    setEditing(role);
    setForm(
      role === 'new'
        ? { code: '', name: '', description: '', dataScope: 'DEPT', priority: 50, color: ROLE_COLORS[10] }
        : { ...role },
    );
  };

  const toggleCodes = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    codes: string[],
    value: boolean,
  ): void => {
    setter((prev) => {
      const next = new Set(prev);
      for (const code of codes) {
        if (value) next.add(code);
        else next.delete(code);
      }
      return next;
    });
  };

  const editingIsSuper = editing !== 'new' && (form.code === SUPER_ADMIN_ROLE);

  return (
    <div className="space-y-4 lg:flex lg:h-[calc(100dvh-10.375rem)] lg:flex-col">
      <PageHeader
        title="Vai trò & phân quyền"
        description="Mỗi vai trò gồm tập quyền chi tiết theo chức năng và phạm vi dữ liệu được xem"
        actions={
          can('role.create') ? (
            <Button onClick={() => openRoleForm('new')}>
              <Plus /> Thêm vai trò
            </Button>
          ) : null
        }
      />

      <div className="flex gap-2" role="tablist" aria-label="Phân quyền">
        <Button variant={tab === 'roles' ? 'default' : 'outline'} size="sm" onClick={() => setTab('roles')}>Vai trò</Button>
        <Button variant={tab === 'effective' ? 'default' : 'outline'} size="sm" onClick={() => setTab('effective')}>Quyền theo tài khoản</Button>
      </div>
      {tab === 'effective' ? <EffectivePermissionsTab /> : isLoading ? (
        <div className="grid gap-3 lg:grid-cols-[340px_1fr]">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      ) : isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-sm">
          <span>Không tải được ma trận vai trò và quyền. Các thao tác quản trị đang bị ẩn cho đến khi dữ liệu tải thành công.</span>
          <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? 'Đang tải…' : 'Thử lại'}</Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[340px_minmax(0,1fr)]">
          {/* Chiều cao vừa khít phần còn lại của màn hình (trừ topbar/tiêu đề/tab/chân trang)
              để trang không cuộn thừa ra khoảng trắng dưới chân trang; chỉ hai cột tự cuộn. */}
          <Card className="max-h-[46vh] min-w-0 overflow-y-auto lg:h-full lg:max-h-none lg:min-h-0">
            <div className="space-y-2 border-b px-3 py-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                {roles.length} vai trò · nhóm theo phân hệ
              </div>
              <Input aria-label="Tìm vai trò" value={roleKeyword} onChange={(e) => setRoleKeyword(e.target.value)} placeholder="Tìm vai trò…" className="h-8.5 text-sm" />
              <Select aria-label="Lọc phạm vi vai trò" value={roleScope} onChange={(e) => setRoleScope(e.target.value)} className="h-8.5 text-sm">
                <option value="">Mọi phạm vi</option><option value="ALL">Toàn viện</option><option value="DEPT">Theo khoa</option><option value="OWN">Cá nhân</option>
              </Select>
            </div>
            <div className="divide-y">
              {groupedRoles.map(([group, groupRoles]) => (
                <div key={group}>
                  <div className="bg-[var(--muted)]/60 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{group} · {groupRoles.length}</div>
                  {groupRoles.map((role) => {
                const count = (matrix?.granted[role.code] ?? []).length;
                const isSup = role.code === SUPER_ADMIN_ROLE;
                return (
                  <button
                    key={role.id}
                    type="button"
                    aria-pressed={selectedId === role.id}
                    onClick={() => selectRole(role.id)}
                    className={cn(
                      'flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors',
                      selectedId === role.id ? 'bg-[var(--accent)]' : 'hover:bg-[var(--muted)]',
                    )}
                  >
                    <RoleDot color={role.color} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{role.name}</span>
                        {isSup ? <Crown className="size-3.5 shrink-0 text-amber-500" /> : null}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
                        <span className="font-mono">{role.code}</span>
                        <span>· {SCOPE_LABEL[role.dataScope]}</span>{role.userCount !== undefined ? <span>· {role.userCount} người</span> : null}
                      </div>
                    </div>
                    <Badge tone={isSup ? 'danger' : 'muted'}>{isSup ? 'Toàn quyền' : `${count} quyền`}</Badge>
                  </button>
                );
                  })}
                </div>
              ))}
            </div>
          </Card>

          {selected ? (
            <Card className="flex max-h-none min-w-0 flex-col lg:h-full lg:min-h-0">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <div>
                  <div className="flex items-center gap-2 text-base font-semibold">
                    <RoleDot color={selected.color} />
                    <ShieldCheck className="size-4 text-[var(--accent-foreground)]" />
                    {selected.name}
                    {roleDetail.data?.isSystem ? <Badge tone="muted">Hệ thống</Badge> : null}
                  </div>
                  {selected.description ? <div className="max-w-2xl text-xs text-[var(--muted-foreground)]">{selected.description}</div> : null}
                  <div className="text-xs text-[var(--muted-foreground)]">
                    Mã <span className="font-mono">{selected.code}</span> · phạm vi {SCOPE_LABEL[selected.dataScope]}{selected.dataScope === 'ALL' ? ' (cảnh báo: dữ liệu toàn viện)' : ''} ·{' '}
                    {isSuper ? (
                      <>toàn bộ quyền trong hệ thống</>
                    ) : (
                      <>đang có {checked.size}/{(matrix?.permissions ?? []).length} quyền</>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {can('role.create') ? (
                    <Button variant="outline" size="sm" onClick={() => setDuplicating(selected)}>
                      <Copy /> Nhân bản
                    </Button>
                  ) : null}
                  {can('role.update') ? (
                    <Button variant="outline" size="sm" onClick={() => openRoleForm(selected)}>
                      Sửa vai trò
                    </Button>
                  ) : null}
                  {can('role.delete') && !roleDetail.isLoading && !roleDetail.isError && !(roleDetail.data?.isSystem ?? false) ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[var(--danger)]"
                      onClick={() => setDeleting(selected)}
                    >
                      <Trash2 /> Xoá
                    </Button>
                  ) : null}
                  {!isSuper && can('role.update') ? (
                    <Button
                      size="sm"
                      loading={savePermissions.isPending}
                      disabled={!permissionDirty || savePermissions.isPending}
                      onClick={() => savePermissions.mutate({ id: selected.id, codes: [...checked] })}
                    >
                      <Save /> Lưu phân quyền
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Người đang giữ vai trò — xem nhanh để không xoá/sửa nhầm vai trò đang dùng */}
              <div className="border-b px-4 py-2">
                <button
                  type="button"
                  aria-expanded={showMembers}
                  aria-controls="role-members-list"
                  className="flex w-full items-center gap-2 text-left text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  onClick={() => setShowMembers((s) => !s)}
                >
                  <Users className="size-3.5" />
                  <b>{roleDetail.data?.members?.length ?? '…'}</b>&nbsp;người đang giữ vai trò này
                  <span className="ml-auto">{showMembers ? '▲ thu gọn' : '▼ xem danh sách'}</span>
                </button>
                {showMembers ? (
                  <div id="role-members-list" className="mt-2 flex flex-wrap gap-1.5">
                    {roleDetail.isError ? (
                      <div role="alert" className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-xs">
                        <span>Không tải được thành viên và trạng thái hệ thống của vai trò. Xoá vai trò bị khoá an toàn.</span>
                        <Button size="sm" variant="outline" disabled={roleDetail.isFetching} onClick={() => void roleDetail.refetch()}>{roleDetail.isFetching ? 'Đang tải…' : 'Thử lại'}</Button>
                      </div>
                    ) : roleDetail.isLoading ? (
                      <span role="status" className="text-xs text-[var(--muted-foreground)]">Đang tải thành viên…</span>
                    ) : (roleDetail.data?.members ?? []).length === 0 ? (
                      <span className="text-xs text-[var(--muted-foreground)]">Chưa có ai — có thể xoá nếu không dùng.</span>
                    ) : (
                      (roleDetail.data?.members ?? []).map((m) => (
                        <Badge key={m.id} tone="muted">
                          {m.fullName}
                          {m.title ? <span className="opacity-70"> · {m.title}</span> : null}
                        </Badge>
                      ))
                    )}
                  </div>
                ) : null}
              </div>

              {isSuper ? (
                <div className="flex items-start gap-3 border-b bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                  <Crown className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <b>Quản trị tối cao</b> — vai trò này luôn có mọi quyền trong hệ thống (kể cả quyền mới được thêm về
                    sau). Không thể chỉnh sửa tập quyền; chỉ Quản trị tối cao khác mới được gán vai trò này cho người
                    dùng.
                  </div>
                </div>
              ) : null}

              {!isSuper && newlyGrantedSensitive.length > 0 ? (
                <div className="flex items-start gap-3 border-b bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-300">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                  <div>
                    Sắp cấp <b>{newlyGrantedSensitive.length} quyền nhạy cảm</b> (quản trị người dùng/vai trò/cấu
                    hình/sao lưu/nhật ký). Hãy chắc chắn vai trò này thực sự cần — nhấn Lưu để xác nhận.
                  </div>
                </div>
              ) : null}

              <div className="min-h-0 flex-1 p-3 sm:p-4 lg:overflow-y-auto">
                <RolePermissionPicker
                  idPrefix="role-edit"
                  permissions={matrix?.permissions ?? []}
                  checked={checked}
                  disabled={isSuper || !can('role.update')}
                  onToggle={(code, value) => toggleCodes(setChecked, [code], value)}
                  onToggleMany={(codes, value) => toggleCodes(setChecked, codes, value)}
                />
              </div>
              {!isSuper && can('role.update') ? (
                <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-[var(--card)]/95 px-3 py-2.5 backdrop-blur sm:px-4" role="status">
                  {permissionDirty ? (
                    <>
                      <b className="text-sm">
                        {Math.abs(checked.size - savedPermissions.length) > 0
                          ? `${checked.size > savedPermissions.length ? 'Thêm' : 'Bớt'} ${Math.abs(checked.size - savedPermissions.length)} quyền`
                          : 'Đã thay đổi tập quyền'}{' '}
                        chưa lưu
                      </b>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {savedPermissions.length} → {checked.size} quyền · chưa áp dụng cho tới khi bấm Lưu phân quyền
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-[var(--muted-foreground)]">Tập quyền đang khớp bản đã lưu ({checked.size} quyền).</span>
                  )}
                  <span className="ml-auto flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-10"
                      disabled={!permissionDirty || savePermissions.isPending}
                      onClick={() => setChecked(new Set(savedPermissions))}
                    >
                      Hoàn tác
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="min-h-10"
                      loading={savePermissions.isPending}
                      disabled={!permissionDirty || savePermissions.isPending}
                      onClick={() => savePermissions.mutate({ id: selected.id, codes: [...checked] })}
                    >
                      <Save /> Lưu phân quyền
                    </Button>
                  </span>
                </div>
              ) : null}
            </Card>
          ) : (
            <Card className="flex items-center justify-center p-10 text-sm text-[var(--muted-foreground)]">
              Chọn một vai trò để xem và chỉnh tập quyền.
            </Card>
          )}
        </div>
      )}

      {/* Thêm / sửa vai trò */}
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Thêm vai trò' : `Sửa vai trò: ${String(form.name ?? '')}`}
        description={
          editingIsSuper
            ? 'Quản trị tối cao là vai trò bất biến — chỉ đổi được mô tả và màu nhận diện.'
            : undefined
        }
        size={editing === 'new' ? 'lg' : 'sm'}
        footer={
          <>
            <Button variant="outline" className="min-h-10" onClick={() => setEditing(null)}>
              Huỷ
            </Button>
            <Button form="role-form" type="submit" className="min-h-10" loading={saveRole.isPending}>
              <KeyRound /> {editing === 'new' ? `Tạo vai trò (${checkedNew.size} quyền)` : 'Lưu'}
            </Button>
          </>
        }
      >
        <form
          id="role-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (editingIsSuper) {
              saveRole.mutate({ description: form.description, color: form.color });
              return;
            }
            saveRole.mutate(
              editing === 'new' ? { ...form, permissionCodes: [...checkedNew] } : form,
            );
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="role-code">Mã vai trò *</Label>
            <Input
              id="role-code"
              value={String(form.code ?? '')}
              onChange={(e) => setForm((s) => ({ ...s, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') }))}
              required
              disabled={editing !== 'new'}
              placeholder="TRUONG_KHOA"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role-name">Tên vai trò *</Label>
            <Input
              id="role-name"
              value={String(form.name ?? '')}
              onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
              required
              disabled={editingIsSuper}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role-scope">Phạm vi dữ liệu</Label>
            <Select
              id="role-scope"
              value={String(form.dataScope ?? 'DEPT')}
              onChange={(e) => setForm((s) => ({ ...s, dataScope: e.target.value }))}
              disabled={editingIsSuper}
            >
              <option value="OWN">Chỉ dữ liệu do mình tạo</option>
              <option value="DEPT">Theo khoa được gán</option>
              <option value="ALL">Toàn viện</option>
            </Select>
            <p className="text-[11px] text-[var(--muted-foreground)]">
              Một người có nhiều vai trò sẽ hưởng phạm vi RỘNG NHẤT trong các vai trò đó.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role-priority">Thứ tự ưu tiên (số nhỏ → vai trò quan trọng hơn, hiển thị trước)</Label>
            <Input
              id="role-priority"
              type="number"
              min={0}
              max={1000}
              value={Number(form.priority ?? 50)}
              onChange={(e) => setForm((s) => ({ ...s, priority: Number(e.target.value) || 0 }))}
              disabled={editingIsSuper}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Màu nhận diện</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              {ROLE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm((s) => ({ ...s, color: c }))}
                  className={cn(
                    'size-6 rounded-full ring-offset-2 transition-transform hover:scale-110',
                    form.color === c ? 'ring-2 ring-[var(--foreground)] ring-offset-[var(--background)]' : '',
                  )}
                  style={{ background: c }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role-desc">Mô tả</Label>
            <Input
              id="role-desc"
              value={String(form.description ?? '')}
              onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))}
            />
          </div>
          {editing === 'new' ? (
            <div className="space-y-2 border-t pt-3">
              <div>
                <Label>Quyền của vai trò mới</Label>
                <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                  Mở từng phân hệ để tích quyền, hoặc dùng chip đi nhanh và ô tìm quyền.
                  Có thể để trống rồi bổ sung sau ở panel vai trò; phạm vi dữ liệu chọn ở trên quyết định
                  vai trò thấy dữ liệu Toàn viện/Khoa/Cá nhân.
                </p>
              </div>
              <div className="max-h-[46vh] overflow-y-auto pr-0.5">
                <RolePermissionPicker
                  idPrefix="role-new"
                  permissions={matrix?.permissions ?? []}
                  checked={checkedNew}
                  onToggle={(code, value) => toggleCodes(setCheckedNew, [code], value)}
                  onToggleMany={(codes, value) => toggleCodes(setCheckedNew, codes, value)}
                />
              </div>
            </div>
          ) : !editingIsSuper ? (
            <p className="rounded-lg bg-[var(--muted)] px-3 py-2 text-[11.5px] text-[var(--muted-foreground)]">
              Tập quyền của vai trò sửa ở panel chính theo từng phân hệ (accordion) rồi bấm “Lưu phân quyền” —
              hộp này chỉ sửa tên, phạm vi, ưu tiên, màu và mô tả.
            </p>
          ) : null}
        </form>
      </Dialog>

      <Dialog
        open={!!duplicating}
        onClose={() => setDuplicating(null)}
        title={`Nhân bản vai trò: ${duplicating?.name ?? ''}`}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setDuplicating(null)}>
              Huỷ
            </Button>
            <Button
              loading={duplicateRole.isPending}
              disabled={!newCode.trim()}
              onClick={() => duplicating && duplicateRole.mutate({ id: duplicating.id, code: newCode.trim().toUpperCase() })}
            >
              Nhân bản
            </Button>
          </>
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor="dup-code">Mã vai trò mới *</Label>
          <Input id="dup-code" value={newCode} onChange={(e) => setNewCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))} placeholder="TRUONG_KHOA_2" />
          <p className="text-[11px] text-[var(--muted-foreground)]">
            Toàn bộ quyền của vai trò gốc sẽ được sao chép sang vai trò mới (kèm phạm vi dữ liệu, màu, độ ưu tiên).
          </p>
        </div>
      </Dialog>

      <ConfirmDialog
        open={pendingRoleId !== null}
        title="Bỏ thay đổi phân quyền?"
        message="Các quyền vừa chọn hoặc bỏ chọn chưa được lưu. Nếu chuyển sang vai trò khác, thay đổi này sẽ bị mất."
        confirmText="Bỏ thay đổi và chuyển"
        onClose={() => setPendingRoleId(null)}
        onConfirm={() => {
          if (pendingRoleId !== null) setSelectedId(pendingRoleId);
          setPendingRoleId(null);
        }}
      />

      <ConfirmDialog
        open={!!deleting}
        title="Xoá vai trò"
        message={
          <>
            Xoá vai trò <b>{deleting?.name}</b>? Chỉ xoá được khi chưa có người dùng nào được gán.
          </>
        }
        confirmText="Xoá"
        loading={removeRole.isPending}
        onConfirm={() => deleting && removeRole.mutate(deleting.id)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
