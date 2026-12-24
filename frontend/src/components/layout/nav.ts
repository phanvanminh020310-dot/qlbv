import {
  Activity,
  Bell,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  GraduationCap,
  Radio,
  UserCheck,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  History,
  LayoutDashboard,
  Layers,
  PenLine,
  Printer,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  DatabaseBackup,
  FolderTree,
  BadgeCheck,
  Boxes,
  ArrowLeftRight,
  TrendingDown,
  QrCode,
  ScanLine,
  PackageSearch,
  Terminal,
  Network,
  Unlock,
  ListTodo,
  KanbanSquare,
  FolderKanban,
  ListChecks,
  Copy,
  Gauge,
  Database,
  LayoutTemplate,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  /** Đường dẫn — mục cha có `children` thì không cần */
  href?: string;
  label: string;
  icon: LucideIcon;
  /** Quyền tối thiểu để hiện mục này (bỏ trống = ai cũng thấy) */
  permission?: string;
  /** Một trong các quyền thay thế cũng được mở mục này (OR). */
  anyPermissions?: string[];
  /** Chỉ hiện với vai trò ADMIN hoặc SUPER_ADMIN (dùng cho công cụ hạ tầng nhạy cảm). */
  adminOnly?: boolean;
  /** Menu con (thu gọn/mở rộng được). Mục cha tự ẩn khi không có quyền xem mục con nào. */
  children?: NavItem[];
}

/** Toàn bộ đường dẫn của menu (kể cả menu con) */
export function navHrefs(items: NavItem[]): string[] {
  return items.flatMap((i) => [...(i.href ? [i.href] : []), ...navHrefs(i.children ?? [])]);
}

export interface NavGroup {
  label: string;
  /** Biểu tượng của phân hệ (hiện ở tiêu đề nhóm thu gọn được) */
  icon: LucideIcon;
  /** false = luôn mở (không thu gọn), mặc định thu gọn được */
  collapsible?: boolean;
  items: NavItem[];
}

/**
 * Menu điều hướng — mục nào không đủ quyền sẽ tự ẩn.
 * Quản trị viên có thể thêm tiện ích mới trong mục "Tiện ích" mà không cần sửa mã nguồn.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Tổng quan',
    icon: LayoutDashboard,
    collapsible: false,
    items: [
      { href: '/dashboard', label: 'Bảng điều khiển', icon: LayoutDashboard, permission: 'dashboard.view' },
      { href: '/thong-bao', label: 'Thông báo', icon: Bell },
    ],
  },
  {
    label: 'Quản lý công việc',
    icon: FolderKanban,
    items: [
      { href: '/cong-viec', label: 'Tổng quan công việc', icon: ListTodo },
      { href: '/cong-viec/danh-sach', label: 'Danh sách công việc', icon: ListChecks },
      { href: '/cong-viec/kanban', label: 'Bảng Kanban', icon: KanbanSquare },
      { href: '/cong-viec/lich', label: 'Lịch công việc', icon: CalendarDays },
      { href: '/cong-viec/khoi-luong', label: 'Khối lượng công việc', icon: Gauge, anyPermissions: ['task.assign', 'task.manage', 'task.report'] },
      { href: '/cong-viec/du-an', label: 'Dự án', icon: FolderKanban },
      { href: '/cong-viec/bao-cao', label: 'Báo cáo hiệu suất', icon: BarChart3, permission: 'task.report' },
      { href: '/cong-viec/mau', label: 'Mẫu công việc', icon: Copy, permission: 'task.assign' },
    ],
  },
  {
    label: 'Hồ sơ bệnh án',
    icon: ClipboardList,
    items: [
      { href: '/ho-so-benh-an', label: 'Phiếu đề nghị sửa', icon: ClipboardList, permission: 'hsba.request.view' },
      { href: '/ho-so-benh-an/tao-moi', label: 'Tạo phiếu mới', icon: PenLine, permission: 'hsba.request.create' },
      { href: '/ho-so-benh-an/quy-trinh', label: 'Quy trình ký', icon: Layers, permission: 'hsba.workflow.view' },
    ],
  },
  {
    label: 'BHYT',
    icon: ShieldCheck,
    items: [
      { href: '/bhyt', label: 'Phiên làm việc', icon: FileSpreadsheet, anyPermissions: ['bhyt.view', 'bhyt.manage', 'bhyt.doctor', 'bhyt.assign', 'bhyt.reconcile'] },
      { href: '/bhyt?tab=tong', label: 'Danh sách ca tổng', icon: ClipboardList, anyPermissions: ['bhyt.view', 'bhyt.manage', 'bhyt.doctor', 'bhyt.assign', 'bhyt.reconcile'] },
    ],
  },
  {
    label: 'Báo cáo khoa',
    icon: BarChart3,
    items: [
      {
        label: 'Báo cáo tuần',
        icon: FileSpreadsheet,
        children: [
          { href: '/bao-cao/nhap-lieu', label: 'Nhập số liệu', icon: FileSpreadsheet, permission: 'report.entry.view' },
          { href: '/bao-cao', label: 'Xem báo cáo', icon: BarChart3, permission: 'report.view.view' },
          { href: '/bao-cao/tong-hop', label: 'Tổng hợp toàn viện', icon: Activity, permission: 'report.summary.view' },
          { href: '/bao-cao/mau', label: 'Mẫu báo cáo', icon: FileText, permission: 'report.template.view' },
          { href: '/bao-cao/tuy-bien', label: 'Báo cáo tuỳ biến', icon: SlidersHorizontal, permission: 'studio.report.view' },
        ],
      },
      {
        label: 'Tổng hợp quân số hằng ngày',
        icon: Users,
        children: [
          { href: '/bao-cao/quan-so/nhap', label: 'Nhập quân số hôm nay', icon: PenLine, anyPermissions: ['daily-strength.entry.view', 'daily-strength.entry.edit', 'daily-strength.summary.edit'] },
          { href: '/bao-cao/quan-so/tong-hop', label: 'Bảng tổng hợp toàn viện', icon: BarChart3, permission: 'daily-strength.summary.view' },
          { href: '/bao-cao/quan-so/lich-su', label: 'Lịch sử theo ngày', icon: History, anyPermissions: ['daily-strength.entry.view', 'daily-strength.summary.view'] },
          { href: '/bao-cao/quan-so/cau-hinh', label: 'Cấu hình cột', icon: Settings2, permission: 'daily-strength.config.manage' },
        ],
      },
    ],
  },
  {
    label: 'Quản lý tài sản',
    icon: Boxes,
    items: [
      { href: '/tai-san', label: 'Tổng quan tài sản', icon: Boxes, permission: 'asset.view' },
      { href: '/tai-san/danh-sach', label: 'Danh sách tài sản', icon: PackageSearch, permission: 'asset.view' },
      { href: '/tai-san/nghiep-vu', label: 'Chứng từ nghiệp vụ', icon: ArrowLeftRight, permission: 'asset.transaction.view' },
      { href: '/tai-san/kiem-ke', label: 'Kiểm kê tài sản', icon: ClipboardList, permission: 'asset.inventory.view' },
      { href: '/tai-san/khau-hao', label: 'Khấu hao / hao mòn', icon: TrendingDown, permission: 'asset.depreciation.view' },
      { href: '/tai-san/bao-tri', label: 'Lịch bảo trì / kiểm định', icon: CalendarClock, permission: 'asset.view' },
      { href: '/tai-san/bao-cao', label: 'Báo cáo tài sản', icon: BarChart3, permission: 'asset.report.view' },
      { href: '/tai-san/in-tem', label: 'In tem QR / mã vạch', icon: QrCode, permission: 'asset.label.print' },
      { href: '/tai-san/tra-cuu', label: 'Quét mã', icon: ScanLine, permission: 'asset.view' },
      { href: '/tai-san/danh-muc', label: 'Danh mục tài sản', icon: FolderTree, permission: 'asset.catalog.view' },
      { href: '/tai-san/so-quan-ly', label: 'Sổ quản lý tài sản', icon: FolderTree, permission: 'asset.catalog.view' },
      { href: '/tai-san/doanh-nghiep', label: 'Quản trị tài sản doanh nghiệp', icon: Building2, permission: 'asset.view' },
    ],
  },
  {
    label: 'Lịch khám bệnh',
    icon: CalendarDays,
    items: [
      { href: '/lich-truc', label: 'Lịch bác sĩ khám', icon: CalendarDays, permission: 'duty.view' },
      { href: '/lich-truc/lich-hoc', label: 'Lịch học cán bộ nhân viên', icon: GraduationCap, permission: 'staff-learning.view' },
      { href: '/lich-truc/cua-toi', label: 'Lịch khám của tôi', icon: UserCheck, permission: 'duty.view' },
      { href: '/lich-truc/theo-doi-xac-thuc', label: 'Theo dõi ca khám', icon: Radio, permission: 'duty.manage', anyPermissions: ['duty.manage-all'] },
      { href: '/lich-truc/yeu-cau', label: 'Yêu cầu đổi lịch khám', icon: ArrowLeftRight, permission: 'duty.manage', anyPermissions: ['duty.manage-all', 'duty.swap.approve', 'duty.exception.resolve'] },
      { href: '/lich-truc/ky-lich', label: 'Kỳ lịch khám', icon: CalendarRange, permission: 'duty.period.manage' },
      { href: '/lich-truc/danh-muc', label: 'Danh mục lịch khám', icon: Settings2, permission: 'duty.catalog.manage' },
    ],
  },
  {
    label: 'Chấm công',
    icon: CalendarClock,
    items: [
      { href: '/cham-cong-truc', label: 'Chấm công trực và khác', icon: CalendarDays, permission: 'duty-attendance.view' },
      { href: '/cham-cong-truc/danh-muc', label: 'Khai báo - Quy ước', icon: Settings2, permission: 'duty-attendance.catalog.manage' },
    ],
  },
  {
    label: 'Quản trị hệ thống',
    icon: ShieldCheck,
    /*
     * Gom theo nhóm chức năng — bấm tên nhóm để mở menu con (mỗi lúc mở một nhóm cho gọn).
     * Thêm chức năng quản trị mới: đặt vào nhóm phù hợp (hoặc thêm một nhóm `children` mới);
     * nhóm tự ẩn khi người dùng không có quyền xem mục con nào.
     */
    items: [
      {
        label: 'Tổ chức & danh mục',
        icon: FolderTree,
        children: [
          {
            label: 'Danh mục chung',
            icon: FolderTree,
            children: [
              { href: '/quan-tri/khoa-phong', label: 'Khoa phòng', icon: Building2, permission: 'department.view' },
              { href: '/quan-tri/chuc-danh', label: 'Chức danh chuyên môn', icon: BadgeCheck, permission: 'job_title.view' },
              { href: '/quan-tri/chuc-vu', label: 'Chức vụ kiêm nhiệm', icon: BadgeCheck, permission: 'management_position.view' },
              { href: '/quan-tri/loai-nhan-vien', label: 'Loại nhân viên', icon: BadgeCheck, permission: 'employee_type.view' },
            ],
          },
          {
            label: 'Danh mục BHYT',
            icon: ClipboardList,
            children: [
              { href: '/quan-tri/ma-icd10', label: 'Mã ICD10', icon: ClipboardList, permission: 'bhyt.icd10.view' },
            ],
          },
        ],
      },
      {
        label: 'Người dùng & phân quyền',
        icon: Users,
        children: [
          { href: '/quan-tri/nguoi-dung', label: 'Người dùng', icon: Users, permission: 'user.view' },
          { href: '/quan-tri/vai-tro', label: 'Vai trò & quyền', icon: ShieldCheck, permission: 'role.view' },
          { href: '/quan-tri/nhat-ky', label: 'Nhật ký kiểm toán', icon: History, permission: 'audit.log.view' },
        ],
      },
      {
        label: 'Biểu mẫu & tiện ích',
        icon: LayoutTemplate,
        children: [
          { href: '/quan-tri/mau-in', label: 'Thiết kế bản in', icon: Printer, permission: 'print.template.view' },
          { href: '/quan-tri/tien-ich', label: 'Tiện ích', icon: SlidersHorizontal, permission: 'utility.view' },
        ],
      },
      {
        label: 'Vận hành hệ thống',
        icon: Settings2,
        children: [
          { href: '/quan-tri/cau-hinh', label: 'Cấu hình hệ thống', icon: Settings2, permission: 'setting.view' },
          { href: '/quan-tri/tac-vu', label: 'Tác vụ định kỳ', icon: CalendarClock, permission: 'job.view' },
          { href: '/quan-tri/sao-luu', label: 'Sao lưu & phục hồi', icon: DatabaseBackup, permission: 'backup.view' },
          { href: '/quan-tri/kiosk-khan-cap', label: 'Mở khẩn cấp Kiosk', icon: Unlock, adminOnly: true },
        ],
      },
      {
        label: 'Công cụ dữ liệu',
        icon: Database,
        children: [
          { href: '/quan-tri/so-do-csdl', label: 'Sơ đồ quan hệ CSDL', icon: Network, permission: 'data-tools.view' },
          { href: '/quan-tri/truy-van-sql', label: 'SQL Console', icon: Terminal, permission: 'data-tools.view' },
        ],
      },
    ],
  },
];
