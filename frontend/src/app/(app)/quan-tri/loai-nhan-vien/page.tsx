"use client";

import { CrudTable, type CrudField } from "@/components/shared/crud-table";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/card";
import { useAuth } from "@/lib/auth";

/** Danh mục loại nhân viên (Quân nhân, Nhân viên hợp đồng…) — gán cho người dùng ở hồ sơ người dùng. */
export default function EmployeeTypesPage() {
  const can = useAuth((state) => state.can);
  const fields: CrudField[] = [
    { name: "code", label: "Mã", required: true, placeholder: "HOP_DONG", help: "Viết liền, không dấu — tự chuyển chữ hoa" },
    { name: "name", label: "Tên loại nhân viên", required: true, placeholder: "Nhân viên hợp đồng" },
    { name: "sortOrder", label: "Thứ tự", type: "number", hideInTable: true, help: "Thứ tự hiển thị trong ô chọn." },
    { name: "active", label: "Đang sử dụng", type: "switch", defaultValue: true, help: "Tắt để ẩn khỏi ô chọn; không làm mất loại đã gán cho hồ sơ cũ." },
    { name: "note", label: "Ghi chú", type: "textarea", hideInTable: true, placeholder: "Không bắt buộc" },
  ];
  return <>
    <PageHeader title="Loại nhân viên" description="Danh mục loại nhân viên (Quân nhân, Nhân viên hợp đồng…). Chọn loại cho từng người ở Quản trị → Người dùng; hiển thị ở cột Loại nhân viên cạnh cột Chức vụ." />
    <CrudTable
      title="Danh sách loại nhân viên"
      endpoint="/employee-types"
      fields={fields}
      createLabel="Thêm loại nhân viên"
      searchPlaceholder="Tìm theo mã, tên loại nhân viên…"
      canCreate={can("employee_type.create")}
      canEdit={can("employee_type.update")}
      canDelete={can("employee_type.delete")}
      labelKey="name"
      pageSize={50}
      columns={[
        { key: "sortOrder", label: "TT", className: "w-12 text-[var(--muted-foreground)]" },
        { key: "code", label: "Mã", render: (row) => <span className="font-mono text-xs">{String(row.code)}</span> },
        { key: "name", label: "Tên loại nhân viên", render: (row) => <span className="font-medium">{String(row.name)}</span> },
        { key: "userCount", label: "Số người", render: (row) => Number(row.userCount) > 0 ? <Badge tone="info">{String(row.userCount)} người</Badge> : <span className="text-[var(--muted-foreground)]">—</span> },
        { key: "active", label: "Trạng thái", render: (row) => row.active ? <Badge tone="success">Đang dùng</Badge> : <Badge tone="muted">Ngừng</Badge> },
      ]}
    />
  </>;
}
