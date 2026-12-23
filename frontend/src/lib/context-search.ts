/**
 * Đăng ký ngữ cảnh tìm kiếm của ô tìm kiếm trên cùng (topbar).
 *
 * Nguyên tắc: đang ở phân hệ nào thì tìm trong phân hệ đó. Mỗi phân hệ đăng ký
 * một mục gồm tiền tố route, placeholder, quyền cần có, cách gọi API danh sách
 * sẵn có của phân hệ (backend tự ép quyền + phạm vi dữ liệu, vd BHYT-BS chỉ
 * thấy ca được gán cho mình) và cách biến một bản ghi thành dòng gợi ý.
 *
 * Thêm phân hệ mới trong tương lai: chỉ cần thêm một mục vào CONTEXT_SEARCH
 * (đặt trước mục tiền tố ngắn hơn bao phủ nó), không sửa topbar.
 * Route không thuộc phân hệ nào đã đăng ký → tìm chức năng trong menu.
 */
import { apiFetch } from './api';
import { NAV_GROUPS, type NavItem } from '@/components/layout/nav';

export interface ContextSearchItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  href: string;
}

export interface ContextSearchScope {
  /** Mã phạm vi, vd 'bhyt' */
  key: string;
  /** Tiền tố route thuộc phân hệ này */
  prefixes: string[];
  /** Tên phân hệ hiện trên đầu danh sách gợi ý */
  label: string;
  placeholder: string;
  /** Quyền tối thiểu (một trong các quyền) — thiếu quyền thì không gọi API */
  anyPermissions?: string[];
  /** Tìm gợi ý theo từ khoá (đã debounce ở topbar) */
  search: (keyword: string) => Promise<ContextSearchItem[]>;
  /** Trang danh sách của phân hệ khi nhấn Enter mà không chọn gợi ý */
  listHref: (keyword: string) => string;
}

type Page<T> = { items?: T[] };
const itemsOf = <T,>(data: Page<T> | T[]): T[] => (Array.isArray(data) ? data : (data.items ?? []));
const enc = encodeURIComponent;

/** Bỏ dấu tiếng Việt để so khớp không dấu ở phía trình duyệt (tìm chức năng). */
export function foldSearchText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

const BHYT_PERMS = ['bhyt.view', 'bhyt.manage', 'bhyt.doctor', 'bhyt.assign', 'bhyt.reconcile'];

export const CONTEXT_SEARCH: ContextSearchScope[] = [
  {
    key: 'icd10',
    prefixes: ['/quan-tri/ma-icd10'],
    label: 'Danh mục BHYT · Mã ICD10',
    placeholder: 'Tìm mã ICD10 hoặc tên bệnh…',
    anyPermissions: ['bhyt.icd10.view'],
    search: async (kw) => {
      const rows = await apiFetch<any[]>(`/icd10-codes/search?q=${enc(kw)}&limit=8`);
      return rows.map((r) => ({
        id: `icd10-${r.id ?? r.code}`,
        title: `${r.code} — ${r.name}`,
        subtitle: r.chapterName || undefined,
        href: `/quan-tri/ma-icd10?q=${enc(r.code)}`,
      }));
    },
    listHref: (kw) => `/quan-tri/ma-icd10?q=${enc(kw)}`,
  },
  {
    key: 'users',
    prefixes: ['/quan-tri/nguoi-dung'],
    label: 'Quản trị hệ thống · Người dùng',
    placeholder: 'Tìm người dùng theo tên, tài khoản, chức danh…',
    anyPermissions: ['user.view'],
    search: async (kw) => {
      const data = await apiFetch<Page<any>>(`/users?q=${enc(kw)}&pageSize=8`);
      return itemsOf(data).map((u) => ({
        id: `user-${u.id}`,
        title: u.fullName,
        subtitle: [u.username, u.title, u.departmentName].filter(Boolean).join(' · '),
        href: `/quan-tri/nguoi-dung?q=${enc(u.fullName)}`,
      }));
    },
    listHref: (kw) => `/quan-tri/nguoi-dung?q=${enc(kw)}`,
  },
  {
    key: 'departments',
    prefixes: ['/quan-tri/khoa-phong'],
    label: 'Quản trị hệ thống · Khoa phòng',
    placeholder: 'Tìm khoa/phòng theo mã hoặc tên…',
    anyPermissions: ['department.view'],
    search: async (kw) => {
      const data = await apiFetch<Page<any>>(`/departments?q=${enc(kw)}&pageSize=8`);
      return itemsOf(data).map((d) => ({
        id: `dept-${d.id}`,
        title: d.name,
        subtitle: d.code,
        href: `/quan-tri/khoa-phong?q=${enc(d.name)}`,
      }));
    },
    listHref: (kw) => `/quan-tri/khoa-phong?q=${enc(kw)}`,
  },
  {
    key: 'bhyt',
    prefixes: ['/bhyt'],
    label: 'BHYT · Ca cảnh báo',
    placeholder: 'Tìm ca BHYT theo mã KCB, mã thuốc, tên thuốc…',
    anyPermissions: BHYT_PERMS,
    search: async (kw) => {
      const data = await apiFetch<Page<any>>(`/bhyt/cases?q=${enc(kw)}&page=1&pageSize=8`);
      return itemsOf(data).map((c) => ({
        id: `bhyt-case-${c.id}`,
        title: `${c.maLk} — ${c.tenThuoc || c.tenHoatChat || 'Ca BHYT'}`,
        subtitle: [c.maThuoc, c.maLoi, c.assigneeName || 'Chưa gán', c.sessionName]
          .filter(Boolean)
          .join(' · '),
        badge: c.statusLabel,
        href: `/bhyt?tab=tong&case=${c.id}`,
      }));
    },
    listHref: (kw) => `/bhyt?tab=tong&q=${enc(kw)}`,
  },
  {
    key: 'hsba',
    prefixes: ['/ho-so-benh-an'],
    label: 'Hồ sơ bệnh án · Phiếu đề nghị sửa',
    placeholder: 'Tìm phiếu sửa HSBA theo tên bệnh nhân, mã KCB, thẻ BHYT…',
    anyPermissions: ['hsba.request.view'],
    search: async (kw) => {
      const data = await apiFetch<Page<any>>(`/hsba/requests?q=${enc(kw)}&page=1&pageSize=8`);
      return itemsOf(data).map((r) => ({
        id: `hsba-${r.id}`,
        title: `${r.code} — ${r.patientName}`,
        subtitle: [r.maKcb && `Mã KCB ${r.maKcb}`, r.maTheBhyt, r.departmentName]
          .filter(Boolean)
          .join(' · '),
        href: `/ho-so-benh-an/${r.id}`,
      }));
    },
    listHref: (kw) => `/ho-so-benh-an?q=${enc(kw)}`,
  },
  {
    key: 'assets',
    prefixes: ['/tai-san'],
    label: 'Quản lý tài sản',
    placeholder: 'Tìm tài sản theo mã, tên, serial… hoặc quét mã vạch/QR',
    anyPermissions: ['asset.view'],
    search: async (kw) => {
      const data = await apiFetch<Page<any>>(`/assets?q=${enc(kw)}&page=1&pageSize=8`);
      return itemsOf(data).map((a) => ({
        id: `asset-${a.id}`,
        title: `${a.code} — ${a.name}`,
        subtitle: [a.serialNumber && `Serial ${a.serialNumber}`, a.hostname, a.departmentName]
          .filter(Boolean)
          .join(' · '),
        href: `/tai-san/${a.id}`,
      }));
    },
    listHref: (kw) => `/tai-san/danh-sach?q=${enc(kw)}&status=`,
  },
  {
    key: 'tasks',
    prefixes: ['/cong-viec'],
    label: 'Quản lý công việc',
    placeholder: 'Tìm công việc theo mã hoặc tiêu đề…',
    search: async (kw) => {
      const data = await apiFetch<Page<any>>(`/tasks?q=${enc(kw)}&page=1&pageSize=8`);
      return itemsOf(data).map((t) => ({
        id: `task-${t.id}`,
        title: `${t.code} — ${t.title}`,
        subtitle: [t.assigneeName, t.departmentName, t.projectName].filter(Boolean).join(' · '),
        href: `/cong-viec/${t.id}`,
      }));
    },
    listHref: (kw) => `/cong-viec/danh-sach?q=${enc(kw)}`,
  },
  {
    key: 'reports',
    prefixes: ['/bao-cao'],
    label: 'Báo cáo khoa · Mẫu báo cáo',
    placeholder: 'Tìm mẫu báo cáo khoa…',
    anyPermissions: ['report.template.view'],
    search: async (kw) => {
      const data = await apiFetch<Page<any>>(`/reports/templates?q=${enc(kw)}&page=1&pageSize=8`);
      return itemsOf(data).map((t) => ({
        id: `report-template-${t.id}`,
        title: t.name,
        subtitle: t.code || undefined,
        href: '/bao-cao/mau',
      }));
    },
    listHref: () => '/bao-cao/mau',
  },
  {
    key: 'duty',
    prefixes: ['/lich-truc'],
    label: 'Lịch khám bệnh · Nhân viên',
    placeholder: 'Tìm nhân viên theo tên hoặc chức danh…',
    anyPermissions: ['duty.view', 'duty.manage', 'duty.manage-all'],
    search: async (kw) => {
      const rows = await apiFetch<any[]>(`/duty/staff?q=${enc(kw)}`);
      return rows.slice(0, 8).map((u) => ({
        id: `staff-${u.id}`,
        title: u.fullName,
        subtitle: [u.title, u.departmentName].filter(Boolean).join(' · '),
        href: '/lich-truc',
      }));
    },
    listHref: () => '/lich-truc',
  },
  {
    key: 'duty-attendance',
    prefixes: ['/cham-cong-truc'],
    label: 'Chấm công trực · Nhân viên',
    placeholder: 'Tìm nhân viên theo tên hoặc chức danh…',
    anyPermissions: ['duty-attendance.view', 'duty.view'],
    search: async (kw) => {
      const rows = await apiFetch<any[]>(`/duty/staff?q=${enc(kw)}`);
      return rows.slice(0, 8).map((u) => ({
        id: `staff-${u.id}`,
        title: u.fullName,
        subtitle: [u.title, u.departmentName].filter(Boolean).join(' · '),
        href: '/cham-cong-truc',
      }));
    },
    listHref: () => '/cham-cong-truc',
  },
  {
    key: 'notifications',
    prefixes: ['/thong-bao'],
    label: 'Thông báo',
    placeholder: 'Tìm trong thông báo của tôi…',
    search: async (kw) => {
      const data = await apiFetch<Page<any>>('/notifications?limit=50');
      const folded = foldSearchText(kw);
      return itemsOf(data)
        .filter((n) => foldSearchText(`${n.title} ${n.body ?? ''}`).includes(folded))
        .slice(0, 8)
        .map((n) => ({
          id: `notif-${n.id}`,
          title: n.title,
          subtitle: n.body || undefined,
          href: n.link || '/thong-bao',
        }));
    },
    listHref: () => '/thong-bao',
  },
];

/** Tìm chức năng trong menu (ngữ cảnh mặc định ngoài các phân hệ đã đăng ký). */
export function searchMenuFunctions(
  keyword: string,
  can: (permission: string) => boolean,
  isAdmin: boolean,
): ContextSearchItem[] {
  const folded = foldSearchText(keyword);
  if (!folded) return [];
  const out: ContextSearchItem[] = [];
  const walk = (items: NavItem[], groupLabel: string): void => {
    for (const item of items) {
      if (item.children) walk(item.children, groupLabel);
      if (!item.href) continue;
      if (item.adminOnly && !isAdmin) continue;
      if (item.permission && !can(item.permission)) continue;
      if (item.anyPermissions && !item.anyPermissions.some((p) => can(p))) continue;
      if (foldSearchText(`${item.label} ${groupLabel}`).includes(folded)) {
        out.push({
          id: `menu-${item.href}`,
          title: item.label,
          subtitle: groupLabel,
          href: item.href,
        });
      }
    }
  };
  for (const group of NAV_GROUPS) walk(group.items, group.label);
  return out.slice(0, 8);
}

export const MENU_SEARCH_SCOPE: Omit<ContextSearchScope, 'search'> = {
  key: 'menu',
  prefixes: [],
  label: 'Chức năng',
  placeholder: 'Tìm chức năng… (vào phân hệ để tìm dữ liệu của phân hệ đó)',
  listHref: () => '/dashboard',
};

/** Ngữ cảnh tìm kiếm theo route hiện tại; không khớp phân hệ nào → tìm chức năng. */
export function resolveContextSearch(pathname: string): ContextSearchScope | null {
  let best: ContextSearchScope | null = null;
  let bestLen = -1;
  for (const scope of CONTEXT_SEARCH) {
    for (const prefix of scope.prefixes) {
      if (
        (pathname === prefix || pathname.startsWith(`${prefix}/`)) &&
        prefix.length > bestLen
      ) {
        best = scope;
        bestLen = prefix.length;
      }
    }
  }
  return best;
}
