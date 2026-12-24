-- Quyền riêng cho menu Công cụ dữ liệu (Sơ đồ quan hệ CSDL, SQL Console).
-- Trước đây hai mục này khóa cứng theo vai trò ADMIN/SUPER_ADMIN trong code.
-- Nay cấp/thu được theo vai trò và ngoại lệ theo tài khoản như mọi quyền khác.
-- Mặc định giữ nguyên người đang thấy được: chỉ gán cho ADMIN và SUPER_ADMIN,
-- không gán cho vai trò nào khác, không đụng phân quyền tùy chỉnh hiện có.
-- Migration chỉ chạy một lần: quản trị thu quyền khỏi ADMIN sau này sẽ không
-- bị gán lại khi cập nhật tính năng mới (seed đồng bộ không khôi phục mặc định).
INSERT INTO permissions (code, name, module, action, description, is_system, sort_order) VALUES
 ('data-tools.view', 'Xem công cụ dữ liệu', 'data-tools', 'view',
  'Hiện menu Công cụ dữ liệu (Sơ đồ quan hệ CSDL, SQL Console) và cho phép dùng các API tương ứng; quyền nhạy cảm, chỉ cấp cho người thật sự cần',
  true, 920)
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code IN ('ADMIN', 'SUPER_ADMIN')
  AND p.code = 'data-tools.view'
ON CONFLICT DO NOTHING;
