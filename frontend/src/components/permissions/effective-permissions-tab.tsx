'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardPaste, Copy, ShieldAlert, Trash2, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Card, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Input, Label, Select } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn, normalizeVN } from '@/lib/utils';

/**
 * Quyền theo tài khoản — bố cục kiểu phần mềm HIS:
 * cột trái là các phân hệ, bảng bên phải mỗi dòng là một chức năng với cột tích
 * Cho phép / Xem / Thêm / Sửa / Xóa. Tích/bỏ tích nhiều ô rồi lưu một lần kèm lý do
 * (hệ thống tự tạo ngoại lệ cấp/thu riêng cho tài khoản, vai trò nền giữ nguyên).
 * Kèm Sao chép quyền của một người rồi Dán sang người khác (xem trước phần khác biệt).
 *
 * Hợp đồng API:
 * - Tìm tài khoản: GET /users?q=&pageSize=100 (tìm phía máy chủ, debounce).
 * - Quyền hiệu lực: GET /users/:id/effective-permissions (quyền + nhóm + nguồn + trạng thái).
 *   Nếu máy chủ chưa trả đủ danh mục (bản cũ chỉ trả quyền đang có) thì tạm đọc
 *   GET /roles/users/:id/effective — cùng dữ liệu, đủ danh mục để tích cấp thêm.
 * - Ngoại lệ: PUT/DELETE /roles/users/:id/override (như hiện tại).
 * - Sao chép/dán: GET /users/:id/permission-copy-preview?sourceUserId= ;
 *   POST /users/:id/permission-copy { sourceUserId, reason, expiresAt? }.
 */

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === 'object' ? (v as Rec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (v == null ? '' : String(v));

interface PickedUser {
  id: number;
  fullName: string;
  username: string;
  employeeCode: string;
  departmentName: string;
  title: string;
  managementPosition: string;
}

interface NormPerm {
  code: string;
  name: string;
  module: string;
  action: string;
  groupKey: string;
  groupLabel: string;
  effective: boolean;
  /** Mã/tên vai trò cấp quyền này (rỗng = vai trò không cấp) */
  roleSources: string[];
  overrideEffect: 'GRANT' | 'DENY' | null;
  overrideExpired: boolean;
  overrideReason: string;
  overrideExpiresAt: string | null;
}

interface NormOverride {
  id: number;
  code: string;
  effect: 'GRANT' | 'DENY';
  reason: string;
  expiresAt: string | null;
  expired: boolean;
}

interface NormScopeDept { id: number; name: string }
interface NormScope {
  baseScope: string;
  baseDepartments: NormScopeDept[];
  effectiveScope: string;
  effectiveDepartments: NormScopeDept[];
  source: 'ROLE' | 'OVERRIDE' | 'SUPER_ADMIN';
  override: {
    scope: string;
    departmentIds: number[];
    departments: NormScopeDept[];
    reason: string;
    expiresAt: string | null;
    expired: boolean;
  } | null;
}

interface NormData {
  user: PickedUser & { active?: boolean };
  roles: { code: string; name: string; color?: string; dataScope: string }[];
  dataScope: string;
  scope: NormScope | null;
  isSuperAdmin: boolean;
  overrides: NormOverride[];
  permissions: NormPerm[];
  effectiveCount: number;
  totalCount: number;
}

const SCOPE: Record<string, string> = { ALL: 'Toàn viện', DEPT: 'Theo khoa', OWN: 'Cá nhân' };

/** Nhãn chức năng (module) — đồng bộ với trang Vai trò */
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
  'print.datasource': 'In ấn — nguồn dữ liệu',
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
  bhyt: 'BHYT — xử lý cảnh báo',
  'bhyt.icd10': 'BHYT — danh mục Mã ICD10',
  duty: 'Lịch trực khám',
  'duty-attendance': 'Chấm công trực',
  'daily-strength': 'Quân số hằng ngày',
  'daily-strength.entry': 'Quân số — nhập khoa',
  'daily-strength.summary': 'Quân số — tổng hợp',
  'daily-strength.day': 'Quân số — khóa/xác nhận ngày',
  'daily-strength.config': 'Quân số — cấu hình',
  'staff-learning': 'Lịch học cán bộ nhân viên',
  task: 'Quản lý công việc',
  job_title: 'Danh mục chức danh',
  management_position: 'Danh mục chức vụ',
  employee_type: 'Danh mục loại nhân viên',
  system: 'Hệ thống',
};

/** Phân hệ (cột trái) suy từ module; backend gửi sẵn nhóm thì ưu tiên nhóm của backend */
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

function groupOf(module: string, rawGroup: string, rawGroupName: string): { key: string; label: string } {
  if (rawGroupName) return { key: rawGroup || rawGroupName, label: rawGroupName };
  if (ADMIN_MODULES.has(module)) return { key: 'admin', label: 'Quản trị hệ thống' };
  const prefix = module.split('.')[0] ?? module;
  return GROUP_BY_PREFIX[prefix] ?? { key: prefix, label: MODULE_LABEL[module] ?? prefix };
}

/** Nhãn ngắn cho các quyền nằm ở cột "Cho phép" (ngoài Xem/Thêm/Sửa/Xóa) */
const ACTION_LABEL: Record<string, string> = {
  'view-all': 'Xem toàn viện',
  'all-departments': 'Mọi khoa',
  manage: 'Quản trị',
  'manage-all': 'Quản trị toàn viện',
  'catalog.manage': 'Quản trị danh mục',
  'period.manage': 'Quản trị kỳ',
  export: 'Xuất dữ liệu',
  import: 'Nhập dữ liệu',
  approve: 'Duyệt',
  'swap.approve': 'Duyệt đổi lịch',
  print: 'In',
  pdf: 'Xuất PDF',
  excel: 'Xuất Excel',
  word: 'Xuất Word',
  report: 'Báo cáo',
  assign: 'Gán việc',
  'assign-role': 'Gán vai trò',
  'assign-requester': 'Chỉ định người đề nghị',
  doctor: 'Xử lý ca được gán',
  reconcile: 'Đối chiếu',
  'reset-password': 'Đặt lại mật khẩu',
  unlock: 'Mở khóa',
  lock: 'Khóa',
  confirm: 'Xác nhận',
  cancel: 'Hủy',
  return: 'Trả lại',
  comment: 'Ghi ý kiến',
  sign: 'Ký',
  'sign-requester': 'Ký (người đề nghị)',
  'sign-khtb': 'Duyệt ký KHTH',
  'sign-insurance': 'Ký bảo hiểm',
  'sign-finance': 'Ký tài chính',
  register: 'Đăng ký',
  publish: 'Công bố',
  upload: 'Tải lên',
  download: 'Tải xuống',
  scan: 'Quét',
  run: 'Chạy tác vụ',
  restore: 'Phục hồi',
  cleanup: 'Dọn dẹp',
  sql: 'Truy vấn SQL',
  'view-audit': 'Xem nhật ký',
  'info.view': 'Xem thông tin',
  'exception.resolve': 'Xử lý ngoại lệ',
  dashboard: 'Xem bảng điều khiển',
};

type ColumnKey = 'allow' | 'view' | 'create' | 'update' | 'delete';
const COLUMNS: { key: ColumnKey; label: string; hint: string }[] = [
  { key: 'allow', label: 'Cho phép', hint: 'Các quyền đặc biệt ngoài Xem/Thêm/Sửa/Xóa (duyệt, xuất, quản trị…). Mỗi thẻ là một quyền chi tiết: tích = cấp riêng cho tài khoản này, bỏ tích quyền vai trò đang có = thu riêng. Lưu mới áp dụng.' },
  { key: 'view', label: 'Xem', hint: 'Quyền XEM dữ liệu của chức năng ở dòng này. Tích = cấp ngoại lệ riêng cho tài khoản này; bỏ tích khi vai trò đang cấp = thu riêng cho người này. Chưa lưu thì chưa áp dụng.' },
  { key: 'create', label: 'Thêm', hint: 'Quyền THÊM/TẠO MỚI của chức năng ở dòng này. Tích = cấp ngoại lệ riêng; bỏ tích quyền vai trò = thu riêng. Lưu mới áp dụng.' },
  { key: 'update', label: 'Sửa', hint: 'Quyền SỬA/CẬP NHẬT của chức năng ở dòng này. Tích = cấp ngoại lệ riêng; bỏ tích quyền vai trò = thu riêng. Lưu mới áp dụng.' },
  { key: 'delete', label: 'Xóa', hint: 'Quyền XÓA của chức năng ở dòng này. Tích = cấp ngoại lệ riêng; bỏ tích quyền vai trò = thu riêng. Lưu mới áp dụng.' },
];

function columnOf(action: string): ColumnKey {
  if (action === 'view') return 'view';
  if (action === 'create') return 'create';
  if (action === 'update' || action === 'edit') return 'update';
  if (action === 'delete') return 'delete';
  return 'allow';
}

const SENSITIVE_PREFIXES = ['user.', 'role.', 'setting.', 'backup.', 'system.', 'data.', 'audit.'];

/* ------------------------------------------------------------------ Chuẩn hoá dữ liệu API */

function normUser(raw: unknown): PickedUser {
  const u = rec(raw);
  return {
    id: Number(u.id),
    fullName: str(u.fullName),
    username: str(u.username),
    employeeCode: str(u.employeeCode ?? u.manv),
    departmentName: str(u.departmentName),
    title: str(u.title ?? u.jobTitleName ?? u.jobTitle),
    managementPosition: str(u.managementPosition ?? u.managementPositionName),
  };
}

function normPerm(raw: unknown, fallbackModule: string, fallbackGroup: string, fallbackGroupName: string): NormPerm {
  const p = rec(raw);
  const code = str(p.code ?? p.permissionCode);
  const module = str(p.module) || fallbackModule || code.split('.').slice(0, -1).join('.');
  const action = str(p.action) || (code.startsWith(`${module}.`) ? code.slice(module.length + 1) : code.split('.').at(-1) ?? '');
  const group = groupOf(module, str(p.group ?? p.groupKey) || fallbackGroup, str(p.groupName ?? p.groupLabel) || fallbackGroupName);

  const roleSources: string[] = [];
  let overrideEffect: 'GRANT' | 'DENY' | null = null;
  const noteSource = (label: string) => {
    const upper = label.toUpperCase();
    if (!label) return;
    if (upper.includes('THU') || upper.includes('DENY') || upper.includes('REVOKE')) overrideEffect = 'DENY';
    else if (upper.includes('NGOẠI LỆ') || upper.includes('GRANT') || upper.includes('CẤP THÊM') || upper.includes('OVERRIDE')) {
      if (!overrideEffect) overrideEffect = 'GRANT';
    } else if (!roleSources.includes(label)) roleSources.push(label);
  };
  for (const s of arr(p.sources)) {
    if (typeof s === 'string') noteSource(s);
    else {
      const o = rec(s);
      noteSource(str(o.label ?? o.name ?? o.roleCode ?? o.roleName ?? o.type ?? o.kind ?? o.source ?? o.effect));
    }
  }
  if (typeof p.source === 'string') noteSource(p.source);
  for (const r of arr(p.fromRoles)) noteSource(typeof r === 'string' ? r : str(rec(r).code ?? rec(r).name));

  const override = rec(p.override);
  const rawEffect = str(p.overrideEffect ?? override.effect).toUpperCase();
  if (rawEffect === 'GRANT' || rawEffect === 'DENY') overrideEffect = rawEffect;
  const status = str(p.status ?? p.state).toUpperCase();
  if (!overrideEffect && (status.includes('DENY') || status.includes('REVOKE') || status.includes('THU'))) overrideEffect = 'DENY';
  if (!overrideEffect && (status.includes('GRANT') || status.includes('OVERRIDE'))) overrideEffect = 'GRANT';

  const expiresAt = str(p.overrideExpiresAt ?? override.expiresAt) || null;
  const overrideExpired = Boolean(p.overrideExpired ?? override.expired)
    || (!!expiresAt && new Date(expiresAt).getTime() <= Date.now());

  const effective = typeof p.effective === 'boolean'
    ? p.effective
    : typeof p.granted === 'boolean'
      ? p.granted
      : overrideEffect === 'DENY' && !overrideExpired
        ? false
        : true;

  return {
    code,
    name: str(p.name ?? p.permissionName) || code,
    module,
    action,
    groupKey: group.key,
    groupLabel: group.label,
    effective,
    roleSources,
    overrideEffect,
    overrideExpired,
    overrideReason: str(p.overrideReason ?? override.reason),
    overrideExpiresAt: expiresAt,
  };
}

function normData(raw: unknown): NormData {
  const d = rec(raw);
  const overrides: NormOverride[] = arr(d.overrides).map((o) => {
    const r = rec(o);
    const expiresAt = str(r.expiresAt) || null;
    return {
      id: Number(r.id),
      code: str(r.code ?? r.permissionCode),
      effect: str(r.effect).toUpperCase() === 'DENY' ? 'DENY' : 'GRANT',
      reason: str(r.reason),
      expiresAt,
      expired: Boolean(r.expired) || (!!expiresAt && new Date(expiresAt).getTime() <= Date.now()),
    };
  });

  // QUAN TRỌNG: /users/:id/effective-permissions trả `permissions` = chỉ quyền
  // ĐANG CÓ, còn toàn bộ danh mục nằm ở `allPermissions`. Đọc nhầm `permissions`
  // khiến mọi ô đều đã tích: "Tích hết phân hệ này" thành vô tác dụng trong khi
  // "Bỏ tích hết" vẫn chạy. Bảng tích phải dựng từ danh mục đầy đủ.
  const catalog = arr(d.allPermissions).length ? arr(d.allPermissions) : arr(d.permissions);
  let permissions: NormPerm[] = catalog.map((p) => normPerm(p, '', '', ''));
  if (!permissions.length && arr(d.groups).length) {
    permissions = arr(d.groups).flatMap((g) => {
      const gr = rec(g);
      return arr(gr.permissions).map((p) => normPerm(p, str(gr.module ?? gr.key), str(gr.key ?? gr.group), str(gr.name ?? gr.label ?? gr.groupName)));
    });
  }
  // Bổ sung lý do/thời hạn ngoại lệ từ danh sách overrides nếu từng quyền chưa kèm
  const overrideByCode = new Map(overrides.map((o) => [o.code, o]));
  permissions = permissions.map((p) => {
    const o = overrideByCode.get(p.code);
    if (!o) return p;
    return {
      ...p,
      overrideEffect: p.overrideEffect ?? o.effect,
      overrideExpired: o.expired,
      overrideReason: p.overrideReason || o.reason,
      overrideExpiresAt: p.overrideExpiresAt ?? o.expiresAt,
    };
  });

  const effectiveCount = Number(d.effectiveCount ?? d.permissionCount ?? permissions.filter((p) => p.effective).length);
  const rawScope = rec(d.scope);
  const namedDepts = (v: unknown): NormScopeDept[] =>
    arr(v).map((x) => ({ id: Number(rec(x).id), name: str(rec(x).name) })).filter((x) => x.id > 0);
  const rawOverride = rec(rawScope.override);
  const scope: NormScope | null = d.scope
    ? {
        baseScope: str(rawScope.baseScope) || str(d.dataScope) || 'OWN',
        baseDepartments: namedDepts(rawScope.baseDepartments),
        effectiveScope: str(rawScope.effectiveScope) || str(d.dataScope) || 'OWN',
        effectiveDepartments: namedDepts(rawScope.effectiveDepartments),
        source: (str(rawScope.source) as NormScope['source']) || 'ROLE',
        override: rawScope.override
          ? {
              scope: str(rawOverride.scope),
              departmentIds: arr(rawOverride.departmentIds).map(Number).filter((n) => n > 0),
              departments: namedDepts(rawOverride.departments),
              reason: str(rawOverride.reason),
              expiresAt: str(rawOverride.expiresAt) || null,
              expired: Boolean(rawOverride.expired),
            }
          : null,
      }
    : null;
  return {
    user: { ...normUser(d.user), active: typeof rec(d.user).active === 'boolean' ? Boolean(rec(d.user).active) : undefined },
    roles: arr(d.roles).map((r) => {
      const role = rec(r);
      return { code: str(role.code), name: str(role.name) || str(role.code), color: str(role.color) || undefined, dataScope: str(role.dataScope) };
    }),
    dataScope: scope?.effectiveScope || str(d.dataScope) || 'OWN',
    scope,
    isSuperAdmin: Boolean(d.isSuperAdmin),
    overrides,
    permissions,
    effectiveCount,
    totalCount: Number(d.totalCount ?? permissions.length),
  };
}

/** Dữ liệu đã đủ danh mục + nguồn để tích cấp/thu chưa (bản cũ chỉ trả quyền đang có) */
function isRichData(raw: unknown): boolean {
  const d = rec(raw);
  if (Array.isArray(d.overrides) || Array.isArray(d.groups)) return true;
  return arr(d.permissions).some((p) => typeof rec(p).effective === 'boolean' || Array.isArray(rec(p).sources));
}

interface DiffItem { code: string; name: string; module: string }
interface CopyDiff {
  grant: DiffItem[];
  revoke: DiffItem[];
  unchanged: number | null;
  /** Số ngoại lệ sẽ ghi/gỡ (có thể >0 kể cả khi quyền hiệu lực đã giống nhau — dọn ngoại lệ thừa/hết hạn) */
  changesCount: number;
  canApply: boolean;
  /** Mã quyền vượt quá quyền của người thao tác — máy chủ sẽ từ chối dán */
  exceedsActorPermissions: string[];
}

function normDiffItems(list: unknown[]): DiffItem[] {
  return list.map((item) => {
    if (typeof item === 'string') return { code: item, name: item, module: '' };
    const o = rec(item);
    const code = str(o.code ?? o.permissionCode);
    return { code, name: str(o.name ?? o.permissionName) || code, module: str(o.module) };
  }).filter((i) => i.code);
}

function normDiff(raw: unknown): CopyDiff {
  const root = rec(rec(raw).diff ?? rec(raw).preview ?? raw);
  const pick = (...keys: string[]): unknown[] => {
    for (const k of keys) if (Array.isArray(root[k])) return root[k] as unknown[];
    return [];
  };
  let grant = normDiffItems(pick('grant', 'grants', 'toGrant', 'add', 'added', 'additions', 'capThem'));
  let revoke = normDiffItems(pick('revoke', 'revokes', 'toRevoke', 'remove', 'removed', 'removals', 'thuHoi'));
  const changes = pick('changes', 'items');
  if (!grant.length && !revoke.length && changes.length) {
    for (const c of changes) {
      const o = rec(c);
      const kind = str(o.effect ?? o.action ?? o.type ?? o.direction ?? o.change).toUpperCase();
      const item = normDiffItems([c])[0];
      if (!item) continue;
      if (kind.includes('GRANT') || kind.includes('ADD') || kind.includes('CẤP')) grant.push(item);
      else if (kind.includes('REVOKE') || kind.includes('REMOVE') || kind.includes('DENY') || kind.includes('THU')) revoke.push(item);
    }
  }
  const counts = rec(root.counts);
  const unchangedRaw = counts.unchanged ?? root.unchanged ?? root.unchangedCount ?? root.sameCount;
  return {
    grant,
    revoke,
    unchanged: unchangedRaw == null ? null : Array.isArray(unchangedRaw) ? unchangedRaw.length : Number(unchangedRaw),
    changesCount: changes.length || grant.length + revoke.length,
    canApply: root.canApply !== false,
    exceedsActorPermissions: arr(root.exceedsActorPermissions).map((c) => str(c)).filter(Boolean),
  };
}

/* ------------------------------------------------------------------ Chọn tài khoản (tìm phía máy chủ) */

function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function userOptionLabel(u: PickedUser): string {
  return u.fullName || u.username;
}
function userOptionHint(u: PickedUser): string {
  return [u.employeeCode ? `MANV ${u.employeeCode}` : '', u.username ? `@${u.username}` : '', u.departmentName, u.title, u.managementPosition]
    .filter(Boolean)
    .join(' · ');
}

/** Ô chọn tài khoản: gõ tới đâu máy chủ tìm tới đó trên toàn bộ nhân sự (không giới hạn danh sách nạp sẵn) */
function UserPicker({
  selected,
  onPick,
  placeholder,
  excludeId,
  ariaLabel,
}: {
  selected: PickedUser | null;
  onPick: (user: PickedUser | null) => void;
  placeholder: string;
  excludeId?: number;
  ariaLabel: string;
}) {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query.trim(), 300);
  const search = useQuery({
    queryKey: ['users-server-search', debouncedQuery],
    queryFn: () =>
      apiFetch<{ items: unknown[]; total?: number }>(
        `/users?q=${encodeURIComponent(debouncedQuery)}&pageSize=100`,
      ),
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });

  const found = useMemo(
    () => arr(search.data?.items).map(normUser).filter((u) => u.id && u.id !== excludeId),
    [search.data, excludeId],
  );
  const options = useMemo(() => {
    const list = found.map((u) => ({ value: String(u.id), label: userOptionLabel(u), hint: userOptionHint(u) }));
    // Giữ người đang chọn trong danh sách để ô chọn luôn hiện đúng tên kể cả khi kết quả tìm đã đổi
    if (selected && !list.some((o) => o.value === String(selected.id))) {
      list.unshift({ value: String(selected.id), label: userOptionLabel(selected), hint: userOptionHint(selected) });
    }
    return list;
  }, [found, selected]);

  const total = search.data?.total;
  return (
    <div className="space-y-1">
      <SearchSelect
        aria-label={ariaLabel}
        value={selected ? String(selected.id) : ''}
        onChange={(value) => {
          if (!value) return onPick(null);
          onPick(found.find((u) => String(u.id) === value) ?? selected);
        }}
        onQueryChange={setQuery}
        loading={search.isFetching}
        placeholder={placeholder}
        searchPlaceholder="Gõ tên, MANV, tài khoản, khoa… (không dấu cũng được)"
        options={options}
      />
      <p className="text-[11px] text-[var(--muted-foreground)]" role="status">
        {search.isError
          ? 'Chưa tìm được danh sách tài khoản — kiểm tra kết nối rồi gõ lại.'
          : total != null && total > found.length
            ? `Đang hiện ${found.length}/${total} tài khoản khớp — gõ thêm để thu hẹp.`
            : total != null
              ? `${total} tài khoản khớp.`
              : 'Tìm trên toàn bộ nhân sự.'}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ Ô tích quyền */

type SourceKind = 'role' | 'grant' | 'deny' | 'none';

function sourceKind(p: NormPerm): SourceKind {
  if (p.overrideEffect && !p.overrideExpired) return p.overrideEffect === 'GRANT' ? 'grant' : 'deny';
  return p.roleSources.length ? 'role' : 'none';
}

function sourceLabel(p: NormPerm): string {
  const kind = sourceKind(p);
  if (kind === 'grant') return 'Cấp riêng';
  if (kind === 'deny') return 'Thu riêng';
  if (kind === 'role') return 'Vai trò';
  return '';
}

function permTitle(p: NormPerm, displayEffective: boolean, isPending: boolean): string {
  const lines = [`${p.name} (${p.code})`];
  const kind = sourceKind(p);
  if (kind === 'role') {
    const names = p.roleSources.map((s) => (s === 'ROLE' ? 'vai trò' : s)).join(', ');
    lines.push(`Đang có nhờ vai trò: ${names}`);
  } else if (kind === 'grant') lines.push('Đang có nhờ ngoại lệ cấp riêng cho tài khoản này');
  else if (kind === 'deny') lines.push('Vai trò có cấp nhưng đã bị thu riêng cho tài khoản này');
  else lines.push('Chưa có quyền này');
  if (p.overrideEffect && p.overrideExpired) lines.push('Ngoại lệ cũ đã hết hạn — không còn tác dụng');
  if (p.overrideReason) lines.push(`Lý do ngoại lệ: ${p.overrideReason}`);
  if (p.overrideExpiresAt) lines.push(`Ngoại lệ hết hạn: ${new Date(p.overrideExpiresAt).toLocaleString('vi-VN')}`);
  if (isPending) lines.push(displayEffective ? 'Sẽ CẤP khi bấm Lưu thay đổi' : 'Sẽ THU khi bấm Lưu thay đổi');
  lines.push(
    'Mỗi ô là MỘT quyền chi tiết. Tích ô chưa có = cấp ngoại lệ riêng cho tài khoản này (vai trò nền không đổi); ' +
      'bỏ tích ô đang có nhờ vai trò = thu riêng cho người này, người khác cùng vai trò không bị ảnh hưởng. ' +
      'Tích/bỏ tích mới chỉ là bản nháp — bấm “Lưu thay đổi” (kèm lý do) mới áp dụng.',
  );
  return lines.join('\n');
}

const CELL_STYLE: Record<string, string> = {
  role: 'border-[var(--primary)] bg-[var(--primary)] text-white',
  grant: 'border-amber-500 bg-amber-500 text-white dark:border-amber-400 dark:bg-amber-400 dark:text-amber-950',
  deny: 'border-red-400 bg-red-50 text-red-600 dark:border-red-500/70 dark:bg-red-950/50 dark:text-red-300',
  none: 'border-[var(--border)] bg-[var(--card)] text-transparent hover:border-[var(--primary)]',
  pendingGrant: 'border-emerald-500 bg-emerald-500 text-white ring-2 ring-emerald-300 ring-offset-1 ring-offset-[var(--card)] dark:ring-emerald-700',
  pendingRevoke: 'border-red-500 bg-red-500 text-white ring-2 ring-red-300 ring-offset-1 ring-offset-[var(--card)] dark:ring-red-800',
};

function PermCheckbox({
  perm,
  displayEffective,
  isPending,
  editable,
  onToggle,
}: {
  perm: NormPerm;
  displayEffective: boolean;
  isPending: boolean;
  editable: boolean;
  onToggle: (perm: NormPerm) => void;
}) {
  const kind = sourceKind(perm);
  const styleKey = isPending ? (displayEffective ? 'pendingGrant' : 'pendingRevoke') : kind;
  const label = isPending ? (displayEffective ? 'Sẽ cấp' : 'Sẽ thu') : sourceLabel(perm);
  return (
    <span className="inline-flex flex-col items-center gap-0.5">
      <button
        type="button"
        role="checkbox"
        aria-checked={displayEffective}
        aria-label={`${perm.name} — ${displayEffective ? 'đang có' : 'chưa có'}${label ? ` (${label})` : ''}`}
        title={permTitle(perm, displayEffective, isPending)}
        disabled={!editable}
        onClick={() => onToggle(perm)}
        className={cn(
          'flex size-6 items-center justify-center rounded-[5px] border transition-colors sm:size-5',
          CELL_STYLE[styleKey],
          editable ? 'cursor-pointer' : 'cursor-default opacity-90',
        )}
      >
        {displayEffective ? <Check className="size-3.5" strokeWidth={3} /> : kind === 'deny' || isPending ? <X className="size-3.5" strokeWidth={3} /> : null}
      </button>
      <span
        className={cn(
          'min-h-3 text-[9.5px] leading-3',
          isPending
            ? displayEffective
              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
              : 'font-semibold text-red-600 dark:text-red-400'
            : kind === 'grant'
              ? 'font-medium text-amber-600 dark:text-amber-400'
              : kind === 'deny'
                ? 'font-medium text-red-600 dark:text-red-400'
                : 'text-[var(--muted-foreground)]',
        )}
      >
        {label || ' '}
      </span>
    </span>
  );
}

/** Quyền ở cột "Cho phép" hiện dạng thẻ nhỏ có tên ngắn để tích/bỏ tích */
function PermChip({
  perm,
  displayEffective,
  isPending,
  editable,
  onToggle,
}: {
  perm: NormPerm;
  displayEffective: boolean;
  isPending: boolean;
  editable: boolean;
  onToggle: (perm: NormPerm) => void;
}) {
  const kind = sourceKind(perm);
  const short = ACTION_LABEL[perm.action] ?? perm.name;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={displayEffective}
      aria-label={`${perm.name} — ${displayEffective ? 'đang có' : 'chưa có'}`}
      title={permTitle(perm, displayEffective, isPending)}
      disabled={!editable}
      onClick={() => onToggle(perm)}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-4 transition-colors',
        isPending
          ? displayEffective
            ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-700 ring-1 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300'
            : 'border-red-500 bg-red-50 font-semibold text-red-700 ring-1 ring-red-300 dark:bg-red-950/50 dark:text-red-300'
          : kind === 'role'
            ? 'border-[var(--primary)]/50 bg-[var(--primary-lt)] font-medium text-[var(--accent-foreground)]'
            : kind === 'grant'
              ? 'border-amber-500/70 bg-amber-50 font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
              : kind === 'deny'
                ? 'border-red-400/70 bg-red-50 text-red-600 line-through dark:bg-red-950/40 dark:text-red-300'
                : 'border-[var(--border)] text-[var(--muted-foreground)] hover:border-[var(--primary)] hover:text-[var(--foreground)]',
        editable ? 'cursor-pointer' : 'cursor-default',
      )}
    >
      {displayEffective ? <Check className="size-3 shrink-0" strokeWidth={3} /> : kind === 'deny' || isPending ? <X className="size-3 shrink-0" strokeWidth={3} /> : null}
      <span className="truncate">{short}</span>
      {!isPending && kind === 'grant' ? <span className="shrink-0 text-[9px] font-semibold uppercase">riêng</span> : null}
      {isPending ? <span className="shrink-0 text-[9px] font-semibold uppercase">{displayEffective ? 'sẽ cấp' : 'sẽ thu'}</span> : null}
    </button>
  );
}

/* ------------------------------------------------------------------ Dựng dòng bảng theo chức năng */

interface PermRow {
  module: string;
  label: string;
  groupKey: string;
  groupLabel: string;
  perms: NormPerm[];
  byColumn: Record<ColumnKey, NormPerm[]>;
  effectiveCount: number;
}

function buildRows(permissions: NormPerm[]): PermRow[] {
  const map = new Map<string, PermRow>();
  for (const p of permissions) {
    let row = map.get(p.module);
    if (!row) {
      row = {
        module: p.module,
        label: MODULE_LABEL[p.module] ?? p.module,
        groupKey: p.groupKey,
        groupLabel: p.groupLabel,
        perms: [],
        byColumn: { allow: [], view: [], create: [], update: [], delete: [] },
        effectiveCount: 0,
      };
      map.set(p.module, row);
    }
    row.perms.push(p);
    row.byColumn[columnOf(p.action)].push(p);
    if (p.effective) row.effectiveCount += 1;
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'));
}

function initials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'ND';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts.at(-2)?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase();
}

/* ------------------------------------------------------------------ Thẻ chính */

export function EffectivePermissionsTab() {
  const can = useAuth((s) => s.can);
  const queryClient = useQueryClient();
  const canUpdate = can('role.update');

  const [picked, setPicked] = useState<PickedUser | null>(null);
  const [groupKey, setGroupKey] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [onlyEffective, setOnlyEffective] = useState(false);
  /** Thay đổi đang tích dở: mã quyền → trạng thái muốn có (chưa lưu) */
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveReason, setSaveReason] = useState('');
  const [saveExpiresAt, setSaveExpiresAt] = useState('');
  const [saveErrors, setSaveErrors] = useState<string[]>([]);
  const [removeTarget, setRemoveTarget] = useState<NormOverride | null>(null);
  // Ngoại lệ phạm vi dữ liệu
  const [scopeOpen, setScopeOpen] = useState(false);
  const [scopeForm, setScopeForm] = useState<{ scope: string; departmentIds: number[]; reason: string; expiresAt: string }>({
    scope: 'DEPT', departmentIds: [], reason: '', expiresAt: '',
  });
  const [scopeRemoveOpen, setScopeRemoveOpen] = useState(false);

  // Sao chép / dán quyền
  const [clipboard, setClipboard] = useState<PickedUser | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteSource, setPasteSource] = useState<PickedUser | null>(null);
  const [pasteReason, setPasteReason] = useState('');
  const [pasteExpiresAt, setPasteExpiresAt] = useState('');

  const userId = picked?.id;
  const eff = useQuery({
    queryKey: ['user-effective-permissions', userId],
    enabled: !!userId,
    queryFn: async (): Promise<NormData> => {
      try {
        const raw = await apiFetch<unknown>(`/users/${userId}/effective-permissions`);
        if (isRichData(raw)) return normData(raw);
      } catch {
        // Chưa có quyền user.view hoặc endpoint chưa sẵn sàng — đọc đường cũ bên dưới
      }
      const legacy = await apiFetch<unknown>(`/roles/users/${userId}/effective`);
      return normData(legacy);
    },
  });
  const data = eff.data;
  const editable = !!data && !data.isSuperAdmin && canUpdate;

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['user-effective-permissions', userId] });
    await queryClient.invalidateQueries({ queryKey: ['roles-effective'] });
    await queryClient.invalidateQueries({ queryKey: ['roles-matrix'] });
    await queryClient.invalidateQueries({ queryKey: ['user-effective-perms'] });
  };

  const pickUser = (user: PickedUser | null) => {
    setPicked(user);
    setPending({});
    setGroupKey('all');
    setKeyword('');
  };

  /* ----- Nhóm phân hệ + dòng bảng ----- */
  const rows = useMemo(() => buildRows(data?.permissions ?? []), [data]);
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; effective: number; total: number; hasOverride: boolean }>();
    for (const row of rows) {
      const g = map.get(row.groupKey) ?? { key: row.groupKey, label: row.groupLabel, effective: 0, total: 0, hasOverride: false };
      g.effective += row.effectiveCount;
      g.total += row.perms.length;
      if (row.perms.some((p) => p.overrideEffect && !p.overrideExpired)) g.hasOverride = true;
      map.set(row.groupKey, g);
    }
    return [...map.values()].sort((a, b) => {
      const ia = GROUP_ORDER.indexOf(a.key);
      const ib = GROUP_ORDER.indexOf(b.key);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return a.label.localeCompare(b.label, 'vi');
    });
  }, [rows]);

  const kw = normalizeVN(keyword.trim());
  const visibleSections = useMemo(() => {
    const matchRow = (row: PermRow) => {
      if (onlyEffective && row.effectiveCount === 0) return false;
      if (!kw) return true;
      const hay = normalizeVN(`${row.label} ${row.module} ${row.groupLabel} ${row.perms.map((p) => `${p.name} ${p.code}`).join(' ')}`);
      return kw.split(/\s+/).every((w) => hay.includes(w));
    };
    const sections = groups
      .filter((g) => kw || groupKey === 'all' || g.key === groupKey)
      .map((g) => ({ ...g, rows: rows.filter((r) => r.groupKey === g.key && matchRow(r)) }))
      .filter((s) => s.rows.length > 0);
    return sections;
  }, [groups, rows, groupKey, kw, onlyEffective]);

  /* ----- Tích / bỏ tích (ghi dở, lưu một lần) ----- */
  const displayEffective = (p: NormPerm) => pending[p.code] ?? p.effective;
  const toggle = (p: NormPerm) => {
    if (!editable) return;
    setPending((prev) => {
      const next = { ...prev };
      const desired = !(next[p.code] ?? p.effective);
      if (desired === p.effective) delete next[p.code];
      else next[p.code] = desired;
      return next;
    });
  };
  const stageMany = (perms: NormPerm[], desired: boolean) => {
    if (!editable) return;
    setPending((prev) => {
      const next = { ...prev };
      for (const p of perms) {
        if (desired === p.effective) delete next[p.code];
        else next[p.code] = desired;
      }
      return next;
    });
  };

  const pendingList = useMemo(() => {
    const byCode = new Map((data?.permissions ?? []).map((p) => [p.code, p]));
    return Object.entries(pending)
      .map(([code, desired]) => ({ perm: byCode.get(code), desired }))
      .filter((x): x is { perm: NormPerm; desired: boolean } => !!x.perm)
      .sort((a, b) => a.perm.name.localeCompare(b.perm.name, 'vi'));
  }, [pending, data]);
  const pendingGrant = pendingList.filter((x) => x.desired);
  const pendingRevoke = pendingList.filter((x) => !x.desired);

  /** Cách áp một thay đổi: tạo ngoại lệ cấp/thu, hoặc gỡ ngoại lệ để quay về theo vai trò */
  const opOf = (p: NormPerm, desired: boolean): 'GRANT' | 'DENY' | 'REMOVE' => {
    if (p.overrideEffect && !p.overrideExpired) {
      if (desired && p.overrideEffect === 'DENY') return 'REMOVE';
      if (!desired && p.overrideEffect === 'GRANT') return 'REMOVE';
    }
    return desired ? 'GRANT' : 'DENY';
  };
  const needsReason = pendingList.some((x) => opOf(x.perm, x.desired) !== 'REMOVE');
  const hasSensitiveGrant = pendingGrant.some((x) => SENSITIVE_PREFIXES.some((prefix) => x.perm.code.startsWith(prefix)));

  const applyChanges = useMutation({
    mutationFn: async () => {
      const errors: string[] = [];
      const done: string[] = [];
      for (const { perm, desired } of pendingList) {
        const op = opOf(perm, desired);
        try {
          if (op === 'REMOVE') {
            await apiFetch(`/roles/users/${userId}/override/${encodeURIComponent(perm.code)}`, { method: 'DELETE' });
          } else {
            await apiFetch(`/roles/users/${userId}/override`, {
              method: 'PUT',
              body: {
                permissionCode: perm.code,
                effect: op,
                reason: saveReason.trim(),
                expiresAt: saveExpiresAt ? new Date(saveExpiresAt).toISOString() : null,
              },
            });
          }
          done.push(perm.code);
        } catch (e) {
          errors.push(`${perm.name} (${perm.code}): ${(e as Error).message}`);
        }
      }
      return { errors, done };
    },
    onSuccess: async ({ errors, done }) => {
      setPending((prev) => {
        const next = { ...prev };
        for (const code of done) delete next[code];
        return next;
      });
      await invalidate();
      if (errors.length) {
        setSaveErrors(errors);
        toast.error(`Đã áp ${done.length} thay đổi, còn ${errors.length} thay đổi chưa áp được`);
      } else {
        toast.success(`Đã lưu ${done.length} thay đổi quyền cho ${data?.user.fullName ?? 'tài khoản'}`);
        setSaveOpen(false);
        setSaveReason('');
        setSaveExpiresAt('');
        setSaveErrors([]);
      }
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const removeOverride = useMutation({
    mutationFn: (code: string) =>
      apiFetch(`/roles/users/${userId}/override/${encodeURIComponent(code)}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast.success('Đã gỡ ngoại lệ — quyền quay về theo vai trò');
      setRemoveTarget(null);
      await invalidate();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const deptOptions = useQuery({
    queryKey: ['departments-options'],
    enabled: scopeOpen,
    queryFn: () => apiFetch<{ id: number; code: string; name: string }[]>('/departments/options'),
    staleTime: 60_000,
  });
  const saveScope = useMutation({
    mutationFn: () =>
      apiFetch(`/roles/users/${userId}/scope-override`, {
        method: 'PUT',
        body: {
          scope: scopeForm.scope,
          departmentIds: scopeForm.scope === 'DEPT' ? scopeForm.departmentIds : [],
          reason: scopeForm.reason.trim(),
          expiresAt: scopeForm.expiresAt ? new Date(scopeForm.expiresAt).toISOString() : null,
        },
      }),
    onSuccess: async () => {
      toast.success('Đã đặt ngoại lệ phạm vi — áp dụng ngay cho tài khoản này');
      setScopeOpen(false);
      await invalidate();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const removeScope = useMutation({
    mutationFn: () => apiFetch(`/roles/users/${userId}/scope-override`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast.success('Đã gỡ ngoại lệ phạm vi — quay về phạm vi vai trò nền');
      setScopeRemoveOpen(false);
      await invalidate();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const openScopeForm = () => {
    const cur = data?.scope;
    setScopeForm({
      scope: cur?.override && !cur.override.expired ? cur.override.scope : cur?.effectiveScope ?? 'DEPT',
      departmentIds: cur?.override?.departmentIds?.length
        ? cur.override.departmentIds
        : (cur?.effectiveDepartments ?? []).map((d) => d.id),
      reason: '',
      expiresAt: '',
    });
    setScopeOpen(true);
  };

  /* ----- Sao chép / dán quyền ----- */
  const pastePreview = useQuery({
    queryKey: ['permission-copy-preview', userId, pasteSource?.id],
    enabled: pasteOpen && !!userId && !!pasteSource && pasteSource.id !== userId,
    queryFn: async (): Promise<CopyDiff> =>
      normDiff(await apiFetch<unknown>(`/users/${userId}/permission-copy-preview?sourceUserId=${pasteSource?.id}`)),
  });
  const applyPaste = useMutation({
    mutationFn: () =>
      apiFetch<Rec>(`/users/${userId}/permission-copy`, {
        method: 'POST',
        body: {
          sourceUserId: pasteSource?.id,
          reason: pasteReason.trim(),
          ...(pasteExpiresAt ? { expiresAt: new Date(pasteExpiresAt).toISOString() } : {}),
        },
      }),
    onSuccess: async (res) => {
      const granted = Number(res.granted ?? res.grantCount ?? pastePreview.data?.grant.length ?? 0);
      const revoked = Number(res.revoked ?? res.revokeCount ?? pastePreview.data?.revoke.length ?? 0);
      toast.success(
        str(res.message) || `Đã dán quyền: cấp thêm ${granted}, thu hồi ${revoked} quyền cho ${data?.user.fullName ?? 'tài khoản'}`,
      );
      setPasteOpen(false);
      setPasteReason('');
      setPasteExpiresAt('');
      setPending({});
      await invalidate();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const openPaste = () => {
    setPasteSource(clipboard && clipboard.id !== userId ? clipboard : null);
    setPasteReason('');
    setPasteExpiresAt('');
    setPasteOpen(true);
  };

  const selectedInfo: PickedUser | null = data
    ? {
        ...data.user,
        departmentName: data.user.departmentName || picked?.departmentName || '',
        title: data.user.title || picked?.title || '',
        managementPosition: data.user.managementPosition || picked?.managementPosition || '',
        employeeCode: data.user.employeeCode || picked?.employeeCode || '',
      }
    : picked;

  return (
    <div className="space-y-4">
      {/* Chọn tài khoản + thông tin người được chọn + sao chép/dán */}
      <Card className="space-y-3 p-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(280px,420px)_minmax(0,1fr)]">
          <div className="space-y-1.5">
            <Label>Tài khoản cần xem / cấp quyền</Label>
            <UserPicker
              selected={picked}
              onPick={pickUser}
              placeholder="Chọn tài khoản…"
              ariaLabel="Chọn tài khoản cần xem hoặc cấp quyền"
            />
            <p className="text-[11px] text-[var(--muted-foreground)]">
              Gõ tên, MANV hoặc tài khoản để tìm trong toàn bộ nhân sự. Quyền nền theo vai trò;
              tích thêm/bỏ tích ở bảng dưới sẽ tạo ngoại lệ riêng cho người này.
            </p>
          </div>

          {selectedInfo ? (
            <div className="min-w-0 space-y-2.5">
              <div className="flex flex-wrap items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary)] text-sm font-bold text-[var(--primary-foreground)] shadow-sm">
                  {initials(selectedInfo.fullName)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-[15px]">{selectedInfo.fullName}</b>
                    {data?.isSuperAdmin ? <Badge tone="danger">Quản trị tối cao — mọi quyền</Badge> : null}
                    {data ? (
                      <Badge tone="success">
                        {data.isSuperAdmin ? data.totalCount : data.effectiveCount}/{data.totalCount} quyền đang có
                      </Badge>
                    ) : null}
                    {data ? <Badge tone={data.dataScope === 'ALL' ? 'danger' : 'muted'}>Phạm vi: {SCOPE[data.dataScope] ?? data.dataScope}</Badge> : null}
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[var(--muted-foreground)]">
                    {[
                      selectedInfo.employeeCode ? `MANV ${selectedInfo.employeeCode}` : '',
                      selectedInfo.username ? `@${selectedInfo.username}` : '',
                      selectedInfo.departmentName || 'Chưa gán khoa',
                      selectedInfo.title,
                      selectedInfo.managementPosition,
                    ].filter(Boolean).join(' · ')}
                  </div>
                  {data?.roles.length ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {data.roles.map((r) => (
                        <Badge key={r.code} tone="muted">
                          <span className="inline-flex items-center gap-1">
                            <span className="inline-block size-2 rounded-full" style={{ background: r.color || '#7e8896' }} />
                            {r.name}
                            {r.dataScope ? <span className="text-[var(--muted-foreground)]">· {SCOPE[r.dataScope] ?? r.dataScope}</span> : null}
                          </span>
                        </Badge>
                      ))}
                    </div>
                  ) : data ? (
                    <div className="mt-1.5 text-xs text-[var(--muted-foreground)]">Chưa gán vai trò nào — quyền chỉ có nếu được cấp riêng ở bảng dưới.</div>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-10"
                  disabled={!data}
                  onClick={() => {
                    if (!selectedInfo) return;
                    setClipboard(selectedInfo);
                    toast.success(`Đã sao chép quyền của ${selectedInfo.fullName}. Chọn người nhận rồi bấm “Dán quyền vào người này”.`);
                  }}
                >
                  <Copy /> Sao chép quyền người này
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-10"
                  disabled={!data || data.isSuperAdmin || !canUpdate}
                  title={
                    data?.isSuperAdmin
                      ? 'Quản trị tối cao giữ toàn quyền — không dán quyền vào'
                      : !canUpdate
                        ? 'Bạn chưa có quyền sửa phân quyền'
                        : 'Dán quyền từ một người khác vào người này (xem trước phần khác biệt)'
                  }
                  onClick={openPaste}
                >
                  <ClipboardPaste /> Dán quyền vào người này
                </Button>
                {clipboard ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--primary)]/40 bg-[var(--primary-lt)] py-0.5 pl-2.5 pr-1 text-xs font-medium text-[var(--accent-foreground)]">
                    Đã sao chép quyền của {clipboard.fullName}
                    {clipboard.id === userId ? ' (đang chọn chính người này — hãy chọn người nhận)' : ''}
                    <button type="button" aria-label="Bỏ bản sao chép" title="Bỏ bản sao chép" className="rounded-full p-0.5 hover:bg-[var(--card)] hover:text-red-600" onClick={() => setClipboard(null)}>
                      <X className="size-3" />
                    </button>
                  </span>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex items-center text-sm text-[var(--muted-foreground)]">
              Chọn một tài khoản ở ô bên trái để xem người đó đang có quyền gì, cấp thêm hoặc thu hồi từng quyền,
              hoặc sao chép quyền từ người khác sang.
            </div>
          )}
        </div>

        {data && !canUpdate ? (
          <p className="rounded-lg bg-[var(--muted)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
            Bạn chỉ xem được quyền của tài khoản; cần quyền “Sửa vai trò và gán quyền” để tích cấp/thu hoặc dán quyền.
          </p>
        ) : null}
        {data?.isSuperAdmin ? (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
            <ShieldAlert className="mt-px size-4 shrink-0" />
            Quản trị tối cao luôn có mọi quyền, kể cả quyền mới thêm về sau — bảng dưới chỉ để xem, không tích cấp/thu được.
          </p>
        ) : null}
      </Card>

      {!picked ? (
        <Card className="p-2">
          <EmptyState
            title="Chưa chọn tài khoản"
            description="Chọn tài khoản ở trên, sau đó chọn phân hệ ở cột trái và tích quyền cần cấp ở bảng bên phải."
          />
        </Card>
      ) : eff.isLoading ? (
        <Card className="p-6 text-sm text-[var(--muted-foreground)]" >
          <span role="status">Đang tải quyền của {picked.fullName}…</span>
        </Card>
      ) : eff.isError || !data ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <span role="alert">Không tải được quyền của tài khoản này.</span>
          <Button variant="outline" size="sm" disabled={eff.isFetching} onClick={() => void eff.refetch()}>
            {eff.isFetching ? 'Đang tải…' : 'Thử lại'}
          </Button>
        </Card>
      ) : (
        <>
          {/* Phạm vi dữ liệu: nền vai trò vs hiệu lực, ngoại lệ có lý do/thời hạn/audit */}
          {data.scope ? (
            <Card className="space-y-2.5 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-sm">Phạm vi dữ liệu</b>
                <Badge tone={data.scope.effectiveScope === 'ALL' ? 'danger' : data.scope.effectiveScope === 'DEPT' ? 'warning' : 'muted'}>
                  Hiệu lực: {SCOPE[data.scope.effectiveScope] ?? data.scope.effectiveScope}
                </Badge>
                <span className="text-xs text-[var(--muted-foreground)]">
                  Nguồn:{' '}
                  {data.scope.source === 'SUPER_ADMIN'
                    ? 'Quản trị tối cao (luôn toàn viện)'
                    : data.scope.source === 'OVERRIDE'
                      ? 'ngoại lệ riêng của tài khoản này'
                      : 'vai trò nền'}
                </span>
                {canUpdate && !data.isSuperAdmin ? (
                  <span className="ml-auto flex gap-2">
                    <Button variant="outline" size="sm" className="min-h-10" onClick={openScopeForm}>
                      Đặt ngoại lệ phạm vi
                    </Button>
                    {data.scope.override ? (
                      <Button variant="ghost" size="sm" className="text-[var(--danger)]" onClick={() => setScopeRemoveOpen(true)}>
                        Gỡ ngoại lệ
                      </Button>
                    ) : null}
                  </span>
                ) : null}
              </div>
              <div className="grid gap-2 text-[12.5px] sm:grid-cols-2">
                <div className="rounded-lg border px-3 py-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Phạm vi nền (vai trò)</div>
                  <div className="mt-0.5 font-medium">{SCOPE[data.scope.baseScope] ?? data.scope.baseScope}</div>
                  {data.scope.baseScope === 'DEPT' ? (
                    <div className="text-xs text-[var(--muted-foreground)]">
                      {data.scope.baseDepartments.length
                        ? data.scope.baseDepartments.map((d) => d.name).join(' · ')
                        : 'Chưa gán khoa nào'}
                    </div>
                  ) : null}
                </div>
                <div className="rounded-lg border px-3 py-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Phạm vi hiệu lực (API đang ép)</div>
                  <div className="mt-0.5 font-medium">{SCOPE[data.scope.effectiveScope] ?? data.scope.effectiveScope}</div>
                  {data.scope.effectiveScope === 'DEPT' ? (
                    <div className="text-xs text-[var(--muted-foreground)]">
                      {data.scope.effectiveDepartments.length
                        ? data.scope.effectiveDepartments.map((d) => d.name).join(' · ')
                        : 'Chưa gán khoa nào'}
                    </div>
                  ) : data.scope.effectiveScope === 'OWN' ? (
                    <div className="text-xs text-[var(--muted-foreground)]">Chỉ dữ liệu của chính tài khoản này</div>
                  ) : (
                    <div className="text-xs text-[var(--muted-foreground)]">Dữ liệu mọi khoa/phòng</div>
                  )}
                </div>
              </div>
              {data.scope.override ? (
                <p className={cn('rounded-lg px-3 py-2 text-xs', data.scope.override.expired
                  ? 'bg-[var(--muted)] text-[var(--muted-foreground)]'
                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200')}>
                  Ngoại lệ đang {data.scope.override.expired ? 'ĐÃ HẾT HẠN (không còn tác dụng, đang theo vai trò nền)' : 'có hiệu lực'}:{' '}
                  <b>{SCOPE[data.scope.override.scope] ?? data.scope.override.scope}</b>
                  {data.scope.override.scope === 'DEPT' && data.scope.override.departments.length
                    ? ` (${data.scope.override.departments.map((d) => d.name).join(' · ')})`
                    : ''}
                  {' · '}Lý do: {data.scope.override.reason}
                  {data.scope.override.expiresAt
                    ? ` · hết hạn ${new Date(data.scope.override.expiresAt).toLocaleString('vi-VN')}`
                    : ' · không hạn'}
                </p>
              ) : (
                <p className="text-xs text-[var(--muted-foreground)]">
                  Chưa có ngoại lệ phạm vi. Cấp thêm quyền ở bảng dưới <b>không</b> tự mở phạm vi;
                  muốn đổi Toàn viện/Khoa/Cá nhân cho riêng người này phải đặt ngoại lệ phạm vi kèm lý do
                  (mở rộng bắt buộc thời hạn, mọi thay đổi ghi nhật ký kiểm toán).
                </p>
              )}
            </Card>
          ) : null}

          {/* Chú thích màu nguồn quyền */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-[var(--muted-foreground)]">
            <span className="font-medium text-[var(--foreground)]">Chú thích:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn('flex size-4 items-center justify-center rounded border', CELL_STYLE.role)}><Check className="size-3" strokeWidth={3} /></span>
              Có nhờ vai trò
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn('flex size-4 items-center justify-center rounded border', CELL_STYLE.grant)}><Check className="size-3" strokeWidth={3} /></span>
              Cấp riêng cho người này
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn('flex size-4 items-center justify-center rounded border', CELL_STYLE.deny)}><X className="size-3" strokeWidth={3} /></span>
              Thu riêng (vai trò có nhưng người này bị thu)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn('flex size-4 items-center justify-center rounded border', CELL_STYLE.none)} />
              Chưa có
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn('flex size-4 items-center justify-center rounded border', CELL_STYLE.pendingGrant)}><Check className="size-3" strokeWidth={3} /></span>
              Đang tích dở — bấm “Lưu thay đổi” mới áp dụng
            </span>
            <span className="basis-full text-[11.5px] leading-relaxed">
              Mỗi ô <b>Xem / Thêm / Sửa / Xóa</b> (và mỗi thẻ ở cột Cho phép) là <b>một quyền chi tiết</b> của chức năng ở dòng đó.
              Tích một ô chưa có = <b>cấp ngoại lệ riêng</b> cho tài khoản này, vai trò nền không đổi.
              Bỏ tích một ô đang có nhờ vai trò = <b>thu riêng</b> cho người này, người khác cùng vai trò không bị ảnh hưởng.
              Tích/bỏ tích mới là bản nháp trên màn hình — chỉ khi bấm <b>Lưu thay đổi</b> và ghi lý do mới áp dụng thật.
              Cấp thêm quyền không tự mở phạm vi dữ liệu (Toàn viện/Khoa/Cá nhân ở thẻ Phạm vi bên dưới).
            </span>
          </div>

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[248px_minmax(0,1fr)]">
            {/* Cột trái: phân hệ */}
            <Card className="min-w-0 space-y-2.5 p-3 lg:sticky lg:top-3">
              <div className="space-y-1.5">
                <Label htmlFor="perm-search">Tìm chức năng / quyền</Label>
                <Input
                  id="perm-search"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="Ví dụ: tài sản, duyệt, bhyt…"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[12.5px]">
                <input type="checkbox" checked={onlyEffective} onChange={(e) => setOnlyEffective(e.target.checked)} />
                Chỉ hiện chức năng đang có quyền
              </label>
              <nav aria-label="Phân hệ" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:max-h-[52vh] lg:flex-col lg:overflow-y-auto lg:px-0 lg:pb-0">
                <button
                  type="button"
                  onClick={() => setGroupKey('all')}
                  className={cn(
                    'flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] lg:w-full',
                    groupKey === 'all' && !kw ? 'bg-[var(--primary-lt)] font-semibold text-[var(--accent-foreground)]' : 'hover:bg-[var(--muted)]',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">Tất cả phân hệ</span>
                  <span className="shrink-0 rounded-full bg-[var(--muted)] px-1.5 text-[10.5px] font-medium text-[var(--muted-foreground)]">
                    {data.effectiveCount}/{data.totalCount}
                  </span>
                </button>
                {groups.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => setGroupKey(g.key)}
                    className={cn(
                      'flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] lg:w-full',
                      groupKey === g.key && !kw ? 'bg-[var(--primary-lt)] font-semibold text-[var(--accent-foreground)]' : 'hover:bg-[var(--muted)]',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{g.label}</span>
                    {g.hasOverride ? <span className="size-2 shrink-0 rounded-full bg-amber-500" title="Phân hệ này có quyền cấp/thu riêng" /> : null}
                    <span className={cn(
                      'shrink-0 rounded-full px-1.5 text-[10.5px] font-medium',
                      g.effective > 0 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-[var(--muted)] text-[var(--muted-foreground)]',
                    )}>
                      {g.effective}/{g.total}
                    </span>
                  </button>
                ))}
              </nav>
              {kw ? <p className="text-[11px] text-[var(--muted-foreground)]">Đang tìm trên mọi phân hệ. Xóa ô tìm để quay lại danh sách phân hệ.</p> : null}
            </Card>

            {/* Bảng quyền của phân hệ */}
            <Card className="min-w-0 overflow-hidden">
              {visibleSections.length === 0 ? (
                <EmptyState title="Không có chức năng phù hợp" description="Thử xóa ô tìm kiếm hoặc bỏ chọn “Chỉ hiện chức năng đang có quyền”." />
              ) : (
                <div className="max-h-[68vh] overflow-auto">
                  <table className="w-full min-w-[560px] border-collapse text-[13px] sm:min-w-[680px]">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-[var(--muted)] text-left">
                        <th scope="col" className="border-b px-3 py-2 font-semibold">Chức năng</th>
                        {COLUMNS.map((col) => {
                          const colPerms = visibleSections.flatMap((section) => section.rows.flatMap((r) => r.byColumn[col.key]));
                          const colOn = colPerms.filter((perm) => displayEffective(perm)).length;
                          return (
                            <th key={col.key} scope="col" title={col.hint} className={cn('border-b px-2 py-2 text-center font-semibold', col.key === 'allow' ? 'min-w-[150px] sm:min-w-[190px]' : 'w-[84px] sm:w-[92px]')}>
                              <span className="block">{col.label}</span>
                              {colPerms.length ? (
                                <span className="mt-0.5 block text-[10px] font-normal text-[var(--muted-foreground)]">{colOn}/{colPerms.length} đang tích</span>
                              ) : null}
                              {editable && colPerms.length ? (
                                <span className="mt-1 flex justify-center gap-1.5 text-[10.5px] font-medium">
                                  <button
                                    type="button"
                                    className="text-[var(--accent-foreground)] hover:underline"
                                    title={`Tích hết cột ${col.label} của phân hệ đang xem (${colPerms.length} quyền) — vẫn phải bấm Lưu mới áp dụng`}
                                    onClick={() => stageMany(colPerms, true)}
                                  >
                                    Tích cột
                                  </button>
                                  <span aria-hidden="true" className="text-[var(--muted-foreground)]">·</span>
                                  <button
                                    type="button"
                                    className="text-red-600 hover:underline dark:text-red-400"
                                    title={`Bỏ tích hết cột ${col.label} của phân hệ đang xem — vẫn phải bấm Lưu mới áp dụng`}
                                    onClick={() => stageMany(colPerms, false)}
                                  >
                                    Bỏ cột
                                  </button>
                                </span>
                              ) : null}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleSections.map((section) => (
                        <Fragment key={section.key}>
                          <tr className="bg-[var(--primary-lt)]/60">
                            <td colSpan={6} className="border-b px-3 py-1.5">
                              <span className="flex flex-wrap items-center gap-2">
                                <b className="text-[12.5px] text-[var(--accent-foreground)]">{section.label}</b>
                                <span className="text-[11px] text-[var(--muted-foreground)]">{section.effective}/{section.total} quyền đang có</span>
                                {editable ? (
                                  <span className="ml-auto flex gap-2 text-[11px]">
                                    <button
                                      type="button"
                                      className="inline-flex min-h-9 items-center px-1 font-medium text-[var(--accent-foreground)] hover:underline"
                                      title="Tích mọi quyền của phân hệ này (kể cả dòng đang bị lọc ẩn) — bấm Lưu thay đổi mới áp dụng"
                                      onClick={() => stageMany(rows.filter((r) => r.groupKey === section.key).flatMap((r) => r.perms), true)}
                                    >
                                      Tích hết phân hệ này
                                    </button>
                                    <button
                                      type="button"
                                      className="inline-flex min-h-9 items-center px-1 font-medium text-red-600 hover:underline dark:text-red-400"
                                      title="Bỏ tích mọi quyền của phân hệ này (kể cả dòng đang bị lọc ẩn) — bấm Lưu thay đổi mới áp dụng"
                                      onClick={() => stageMany(rows.filter((r) => r.groupKey === section.key).flatMap((r) => r.perms), false)}
                                    >
                                      Bỏ tích hết
                                    </button>
                                  </span>
                                ) : null}
                              </span>
                            </td>
                          </tr>
                          {section.rows.map((row) => (
                            <tr key={row.module} className="border-b border-[var(--border-light)] align-top last:border-b-0 hover:bg-[var(--muted)]/50">
                              <th scope="row" className="px-3 py-2 text-left font-normal">
                                <span className="block font-medium leading-snug">{row.label}</span>
                                <span className="mt-0.5 block text-[10.5px] text-[var(--muted-foreground)]">
                                  {row.effectiveCount}/{row.perms.length} quyền · <span className="font-mono">{row.module}</span>
                                </span>
                              </th>
                              <td className="px-2 py-2">
                                {row.byColumn.allow.length ? (
                                  <span className="flex flex-wrap justify-center gap-1">
                                    {row.byColumn.allow.map((p) => (
                                      <PermChip key={p.code} perm={p} displayEffective={displayEffective(p)} isPending={p.code in pending} editable={editable} onToggle={toggle} />
                                    ))}
                                  </span>
                                ) : (
                                  <span className="block text-center text-[var(--muted-foreground)]">—</span>
                                )}
                              </td>
                              {(['view', 'create', 'update', 'delete'] as const).map((col) => (
                                <td key={col} className="px-2 py-2 text-center">
                                  {row.byColumn[col].length ? (
                                    <span className="inline-flex flex-col items-center gap-1">
                                      {row.byColumn[col].map((p) => (
                                        <PermCheckbox key={p.code} perm={p} displayEffective={displayEffective(p)} isPending={p.code in pending} editable={editable} onToggle={toggle} />
                                      ))}
                                    </span>
                                  ) : (
                                    <span className="text-[var(--muted-foreground)]" title="Chức năng này không có quyền thuộc cột này">—</span>
                                  )}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          {/* Thanh lưu thay đổi đang tích dở */}
          {pendingList.length > 0 ? (
            <div className="sticky bottom-3 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--primary)]/40 bg-[var(--card)] px-4 py-3 shadow-[0_8px_28px_rgb(15_23_42/0.16)]" role="status">
              <b className="text-sm">{pendingList.length} thay đổi chưa lưu</b>
              {pendingGrant.length ? <Badge tone="success">Cấp thêm {pendingGrant.length}</Badge> : null}
              {pendingRevoke.length ? <Badge tone="danger">Thu hồi {pendingRevoke.length}</Badge> : null}
              <span className="text-xs text-[var(--muted-foreground)]">cho {data.user.fullName} — chưa áp dụng cho tới khi bấm Lưu.</span>
              <span className="ml-auto flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setPending({})}>Hủy các tích dở</Button>
                <Button size="sm" onClick={() => { setSaveErrors([]); setSaveOpen(true); }}>Xem &amp; lưu thay đổi</Button>
              </span>
            </div>
          ) : null}

          {/* Ngoại lệ hiện có */}
          {data.overrides.length > 0 ? (
            <Card className="space-y-2 p-4">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="size-4" /> Quyền cấp/thu riêng của {data.user.fullName} ({data.overrides.length})
              </div>
              <p className="text-xs text-[var(--muted-foreground)]">
                Đây là phần khác với vai trò nền. Gỡ một dòng thì quyền đó quay về đúng theo vai trò.
              </p>
              <div className="space-y-1.5">
                {data.overrides.map((o) => {
                  const perm = data.permissions.find((p) => p.code === o.code);
                  return (
                    <div key={`${o.id}-${o.code}`} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                      <Badge tone={o.expired ? 'muted' : o.effect === 'GRANT' ? 'warning' : 'danger'}>
                        {o.effect === 'GRANT' ? 'Cấp riêng' : 'Thu riêng'}{o.expired ? ' · đã hết hạn' : ''}
                      </Badge>
                      <span className="font-medium">{perm?.name ?? o.code}</span>
                      <span className="font-mono text-[11px] text-[var(--muted-foreground)]">{o.code}</span>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {o.reason}
                        {o.expiresAt ? ` · hết hạn ${new Date(o.expiresAt).toLocaleString('vi-VN')}` : ' · không hạn'}
                      </span>
                      {canUpdate && !data.isSuperAdmin ? (
                        <Button variant="ghost" size="sm" className="ml-auto text-[var(--danger)]" onClick={() => setRemoveTarget(o)}>
                          <Trash2 /> Gỡ
                        </Button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </Card>
          ) : null}
        </>
      )}

      {/* Đặt ngoại lệ phạm vi dữ liệu */}
      <Dialog
        open={scopeOpen}
        onClose={() => !saveScope.isPending && setScopeOpen(false)}
        title={`Ngoại lệ phạm vi: ${data?.user.fullName ?? ''}`}
        description="Thay phạm vi nền của vai trò cho riêng tài khoản này. API ép phạm vi hiệu lực thật ở mọi phân hệ lọc theo khoa/toàn viện/cá nhân."
        size="lg"
        footer={
          <>
            <Button variant="outline" disabled={saveScope.isPending} onClick={() => setScopeOpen(false)}>Huỷ</Button>
            <Button
              loading={saveScope.isPending}
              disabled={
                scopeForm.reason.trim().length < 5 ||
                (!scopeForm.expiresAt &&
                  ((scopeForm.scope === 'ALL' && data?.scope?.baseScope !== 'ALL') ||
                    (scopeForm.scope === 'DEPT' &&
                      (data?.scope?.baseScope === 'OWN' ||
                        scopeForm.departmentIds.some(
                          (id) => !(data?.scope?.baseDepartments ?? []).some((d) => d.id === id),
                        )))))
              }
              onClick={() => saveScope.mutate()}
            >
              Áp dụng phạm vi {SCOPE[scopeForm.scope] ?? scopeForm.scope}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
            <ShieldAlert className="mt-px size-4 shrink-0" />
            <span>
              Cảnh báo: mở rộng lên <b>Toàn viện</b> hoặc thêm khoa ngoài phạm vi nền cho người này xem/thao tác dữ liệu
              ngoài khoa của họ ở mọi phân hệ. Mở rộng bắt buộc đặt thời hạn; hết hạn tự quay về phạm vi vai trò.
              Lý do bắt buộc và thay đổi được ghi nhật ký kiểm toán.
            </span>
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="scope-override-scope">Phạm vi ngoại lệ</Label>
            <Select
              id="scope-override-scope"
              value={scopeForm.scope}
              onChange={(e) => setScopeForm((f) => ({ ...f, scope: e.target.value }))}
            >
              <option value="OWN">Cá nhân — chỉ dữ liệu của chính mình</option>
              <option value="DEPT">Theo khoa — chỉ các khoa được chọn bên dưới</option>
              <option value="ALL">Toàn viện — mọi khoa/phòng</option>
            </Select>
            <p className="text-[11px] text-[var(--muted-foreground)]">
              Phạm vi nền hiện tại: {data?.scope ? (SCOPE[data.scope.baseScope] ?? data.scope.baseScope) : '—'}.
              Đặt hẹp hơn là thu hẹp riêng người này; đặt rộng hơn là mở rộng có thời hạn.
            </p>
          </div>
          {scopeForm.scope === 'DEPT' ? (
            <div className="space-y-1.5">
              <Label>Khoa được phép (bỏ trống = giữ danh sách khoa nền)</Label>
              <div className="max-h-44 overflow-y-auto rounded-lg border p-2">
                {deptOptions.isLoading ? (
                  <p className="px-1 py-2 text-xs text-[var(--muted-foreground)]">Đang tải danh sách khoa…</p>
                ) : deptOptions.isError ? (
                  <p className="px-1 py-2 text-xs text-red-600">Không tải được danh sách khoa — kiểm tra quyền xem khoa/phòng.</p>
                ) : (
                  <div className="grid gap-1 sm:grid-cols-2">
                    {(deptOptions.data ?? []).map((d) => (
                      <label key={d.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[12.5px] hover:bg-[var(--muted)]">
                        <input
                          type="checkbox"
                          checked={scopeForm.departmentIds.includes(d.id)}
                          onChange={(e) =>
                            setScopeForm((f) => ({
                              ...f,
                              departmentIds: e.target.checked
                                ? [...f.departmentIds, d.id]
                                : f.departmentIds.filter((id) => id !== d.id),
                            }))
                          }
                        />
                        <span className="min-w-0 truncate">{d.name}</span>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--muted-foreground)]">{d.code}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Đang chọn {scopeForm.departmentIds.length} khoa. Danh sách này là chốt cuối: khoa chính không tự được cộng thêm nếu không tích.
              </p>
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="scope-override-reason">Lý do (bắt buộc)</Label>
              <Input
                id="scope-override-reason"
                value={scopeForm.reason}
                onChange={(e) => setScopeForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="Ví dụ: Ủy quyền điều phối toàn viện trong đợt kiểm kê"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="scope-override-expires">Thời hạn (mở rộng phạm vi thì bắt buộc)</Label>
              <Input
                id="scope-override-expires"
                type="datetime-local"
                value={scopeForm.expiresAt}
                onChange={(e) => setScopeForm((f) => ({ ...f, expiresAt: e.target.value }))}
              />
            </div>
          </div>
        </div>
      </Dialog>
      <ConfirmDialog
        open={scopeRemoveOpen}
        title="Gỡ ngoại lệ phạm vi?"
        message={
          <>
            Gỡ ngoại lệ phạm vi của <b>{data?.user.fullName}</b>? Tài khoản quay về phạm vi nền của vai trò
            ({data?.scope ? (SCOPE[data.scope.baseScope] ?? data.scope.baseScope) : '—'}) ngay lập tức.
          </>
        }
        confirmText="Gỡ ngoại lệ phạm vi"
        loading={removeScope.isPending}
        onConfirm={() => removeScope.mutate()}
        onClose={() => setScopeRemoveOpen(false)}
      />

      {/* Xác nhận lưu các tích dở */}
      <Dialog
        open={saveOpen}
        onClose={() => !applyChanges.isPending && setSaveOpen(false)}
        title={`Lưu thay đổi quyền: ${data?.user.fullName ?? ''}`}
        description="Cấp thêm/thu hồi sẽ thành ngoại lệ riêng của tài khoản này; vai trò nền không đổi. Gỡ ngoại lệ thì quyền quay về theo vai trò."
        size="lg"
        footer={
          <>
            <Button variant="outline" disabled={applyChanges.isPending} onClick={() => setSaveOpen(false)}>Quay lại tích tiếp</Button>
            <Button
              loading={applyChanges.isPending}
              disabled={pendingList.length === 0 || (needsReason && saveReason.trim().length < 5)}
              onClick={() => applyChanges.mutate()}
            >
              Áp dụng {pendingList.length} thay đổi
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {hasSensitiveGrant ? (
            <p className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
              <ShieldAlert className="mt-px size-4 shrink-0" />
              Trong phần cấp thêm có quyền quản trị nhạy cảm (người dùng, vai trò, cấu hình, sao lưu…).
              Chỉ cấp khi thật sự cần và ghi rõ lý do.
            </p>
          ) : null}
          <div className="grid max-h-[38vh] gap-3 overflow-y-auto sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Cấp thêm ({pendingGrant.length})</div>
              {pendingGrant.length === 0 ? <p className="text-xs text-[var(--muted-foreground)]">Không có.</p> : pendingGrant.map(({ perm }) => (
                <div key={perm.code} className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                  <span className="font-medium">{perm.name}</span>
                  <span className="block font-mono text-[10px] text-[var(--muted-foreground)]">
                    {perm.code}{opOf(perm, true) === 'REMOVE' ? ' · gỡ phần thu riêng, quay về theo vai trò' : ' · cấp riêng'}
                  </span>
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-red-700 dark:text-red-400">Thu hồi ({pendingRevoke.length})</div>
              {pendingRevoke.length === 0 ? <p className="text-xs text-[var(--muted-foreground)]">Không có.</p> : pendingRevoke.map(({ perm }) => (
                <div key={perm.code} className="rounded-lg border border-red-200 bg-red-50/60 px-2.5 py-1.5 text-xs dark:border-red-900 dark:bg-red-950/30">
                  <span className="font-medium">{perm.name}</span>
                  <span className="block font-mono text-[10px] text-[var(--muted-foreground)]">
                    {perm.code}{opOf(perm, false) === 'REMOVE' ? ' · gỡ phần cấp riêng, quay về theo vai trò' : ' · thu riêng, thắng vai trò'}
                  </span>
                </div>
              ))}
            </div>
          </div>
          {needsReason ? (
            <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
              <div className="space-y-1.5">
                <Label htmlFor="perm-save-reason">Lý do cấp/thu riêng (bắt buộc)</Label>
                <Input
                  id="perm-save-reason"
                  value={saveReason}
                  onChange={(e) => setSaveReason(e.target.value)}
                  placeholder="Ví dụ: ủy quyền xử lý BHYT khi trưởng bộ phận đi công tác"
                />
                {saveReason.trim().length > 0 && saveReason.trim().length < 5 ? (
                  <p className="text-[11px] text-red-600">Lý do cần ít nhất 5 ký tự.</p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="perm-save-expires">Hết hạn (để trống = không hạn)</Label>
                <Input id="perm-save-expires" type="datetime-local" value={saveExpiresAt} onChange={(e) => setSaveExpiresAt(e.target.value)} />
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--muted-foreground)]">
              Các thay đổi này chỉ gỡ ngoại lệ cũ để quyền quay về theo vai trò, nên không cần lý do và thời hạn mới.
            </p>
          )}
          {saveErrors.length > 0 ? (
            <div role="alert" className="space-y-1 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300">
              <b>Chưa áp được {saveErrors.length} thay đổi (vẫn giữ ở trạng thái tích dở):</b>
              {saveErrors.map((err) => <div key={err}>{err}</div>)}
            </div>
          ) : null}
        </div>
      </Dialog>

      {/* Dán quyền từ người khác */}
      <Dialog
        open={pasteOpen}
        onClose={() => !applyPaste.isPending && setPasteOpen(false)}
        title={`Dán quyền vào ${data?.user.fullName ?? 'tài khoản này'}`}
        description="Chọn người nguồn, xem trước phần quyền sẽ cấp thêm và thu hồi, nhập lý do rồi mới áp dụng. Vai trò nền của người nhận không đổi."
        size="lg"
        footer={
          <>
            <Button variant="outline" disabled={applyPaste.isPending} onClick={() => setPasteOpen(false)}>Huỷ</Button>
            <Button
              loading={applyPaste.isPending}
              disabled={
                !pasteSource
                || pasteSource.id === userId
                || pastePreview.isLoading
                || pastePreview.isError
                || !pastePreview.data
                || !pastePreview.data.canApply
                || pastePreview.data.changesCount === 0
                || pasteReason.trim().length < 5
              }
              onClick={() => applyPaste.mutate()}
            >
              Áp dụng dán quyền
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Người nguồn (lấy quyền của người này)</Label>
            <UserPicker
              selected={pasteSource}
              onPick={setPasteSource}
              placeholder="Chọn người nguồn…"
              excludeId={userId}
              ariaLabel="Chọn người nguồn để sao chép quyền"
            />
            {pasteSource ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                Nguồn: <b className="text-[var(--foreground)]">{pasteSource.fullName}</b>
                {[pasteSource.departmentName, pasteSource.title, pasteSource.managementPosition].filter(Boolean).length
                  ? ` · ${[pasteSource.departmentName, pasteSource.title, pasteSource.managementPosition].filter(Boolean).join(' · ')}`
                  : ''}
                {' '}→ Người nhận: <b className="text-[var(--foreground)]">{data?.user.fullName}</b>
                {selectedInfo?.departmentName ? ` · ${selectedInfo.departmentName}` : ''}
              </p>
            ) : null}
          </div>

          {!pasteSource ? (
            <p className="rounded-lg bg-[var(--muted)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
              Chưa chọn người nguồn. Gõ tên/MANV để tìm trong toàn bộ nhân sự.
            </p>
          ) : pastePreview.isLoading ? (
            <p role="status" className="text-sm text-[var(--muted-foreground)]">Đang so sánh quyền của hai người…</p>
          ) : pastePreview.isError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
              <span>Chưa xem trước được phần khác biệt: {(pastePreview.error as Error)?.message ?? 'lỗi không rõ'}</span>
              <Button variant="outline" size="sm" disabled={pastePreview.isFetching} onClick={() => void pastePreview.refetch()}>
                {pastePreview.isFetching ? 'Đang tải…' : 'Thử lại'}
              </Button>
            </div>
          ) : pastePreview.data ? (
            pastePreview.data.changesCount === 0 ? (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                Hai tài khoản đã có quyền giống hệt nhau — không cần dán.
              </p>
            ) : (
              <div className="space-y-2">
                {!pastePreview.data.canApply ? (
                  <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
                    <ShieldAlert className="mt-px size-4 shrink-0" />
                    <span>
                      Không dán được: phần cấp thêm có {pastePreview.data.exceedsActorPermissions.length} quyền vượt quá quyền của chính bạn
                      ({pastePreview.data.exceedsActorPermissions.map((code) => data?.permissions.find((p) => p.code === code)?.name ?? code).join(', ')}).
                      Cần người có đủ các quyền đó thực hiện.
                    </span>
                  </p>
                ) : null}
                {pastePreview.data.grant.length + pastePreview.data.revoke.length === 0 ? (
                  <p className="rounded-lg bg-[var(--muted)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
                    Quyền hiệu lực của hai người đã giống nhau; dán sẽ chỉ đồng bộ lại {pastePreview.data.changesCount} ngoại lệ riêng
                    (gỡ phần thừa/hết hạn, cập nhật lý do/thời hạn) cho gọn và dễ truy vết.
                  </p>
                ) : null}
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <Badge tone="success">Cấp thêm {pastePreview.data.grant.length}</Badge>
                  <Badge tone="danger">Thu hồi {pastePreview.data.revoke.length}</Badge>
                  {pastePreview.data.unchanged != null ? <Badge tone="muted">Giữ nguyên {pastePreview.data.unchanged}</Badge> : null}
                </div>
                <div className="grid max-h-[36vh] gap-3 overflow-y-auto sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Sẽ cấp thêm</div>
                    {pastePreview.data.grant.length === 0 ? <p className="text-xs text-[var(--muted-foreground)]">Không có.</p> : pastePreview.data.grant.map((item) => (
                      <div key={item.code} className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                        <span className="font-medium">+ {item.name}</span>
                        <span className="block font-mono text-[10px] text-[var(--muted-foreground)]">{item.code}</span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-red-700 dark:text-red-400">Sẽ thu hồi</div>
                    {pastePreview.data.revoke.length === 0 ? <p className="text-xs text-[var(--muted-foreground)]">Không có.</p> : pastePreview.data.revoke.map((item) => (
                      <div key={item.code} className="rounded-lg border border-red-200 bg-red-50/60 px-2.5 py-1.5 text-xs dark:border-red-900 dark:bg-red-950/30">
                        <span className="font-medium">− {item.name}</span>
                        <span className="block font-mono text-[10px] text-[var(--muted-foreground)]">{item.code}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              </div>
            )
          ) : null}

          <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
            <div className="space-y-1.5">
              <Label htmlFor="perm-paste-reason">Lý do dán quyền (bắt buộc)</Label>
              <Input
                id="perm-paste-reason"
                value={pasteReason}
                onChange={(e) => setPasteReason(e.target.value)}
                placeholder="Ví dụ: nhân viên mới cùng vị trí với người nguồn"
              />
              {pasteReason.trim().length > 0 && pasteReason.trim().length < 5 ? (
                <p className="text-[11px] text-red-600">Lý do cần ít nhất 5 ký tự.</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="perm-paste-expires">Hết hạn (để trống = không hạn)</Label>
              <Input id="perm-paste-expires" type="datetime-local" value={pasteExpiresAt} onChange={(e) => setPasteExpiresAt(e.target.value)} />
            </div>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!removeTarget}
        title="Gỡ quyền cấp/thu riêng?"
        message={
          <>
            Gỡ ngoại lệ <b>{removeTarget?.effect === 'GRANT' ? 'cấp riêng' : 'thu riêng'}</b> quyền{' '}
            <b>{data?.permissions.find((p) => p.code === removeTarget?.code)?.name ?? removeTarget?.code}</b> của{' '}
            <b>{data?.user.fullName}</b>? Quyền này sẽ quay về đúng theo vai trò.
          </>
        }
        confirmText="Gỡ ngoại lệ"
        loading={removeOverride.isPending}
        onConfirm={() => removeTarget && removeOverride.mutate(removeTarget.code)}
        onClose={() => setRemoveTarget(null)}
      />
    </div>
  );
}
