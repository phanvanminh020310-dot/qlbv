-- 0069 · Phân hệ BHYT: phiên làm việc, ca lỗi BHYT, lịch sử, cấu hình nhập Excel.
-- Chỉ THÊM bảng/quyền/vai trò mới — không sửa/xoá dữ liệu cũ, chạy lại không lỗi.
CREATE TABLE IF NOT EXISTS bhyt_sessions (
  id serial PRIMARY KEY,
  name text NOT NULL,
  note text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  sheet_name text NOT NULL DEFAULT '',
  imported_at timestamptz,
  total_cases integer NOT NULL DEFAULT 0,
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS bhyt_cases (
  id serial PRIMARY KEY,
  session_id integer NOT NULL REFERENCES bhyt_sessions(id) ON DELETE CASCADE,
  ma_lk text NOT NULL,
  ma_thuoc text NOT NULL DEFAULT '',
  ten_hoat_chat text NOT NULL DEFAULT '',
  ten_thuoc text NOT NULL DEFAULT '',
  ma_benh_his text NOT NULL DEFAULT '',
  ma_benh_yeu_cau text NOT NULL DEFAULT '',
  ma_loi text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'DANG_XU_LY',
  assignee_id integer REFERENCES users(id) ON DELETE SET NULL,
  assigned_at timestamptz,
  assigned_by integer REFERENCES users(id) ON DELETE SET NULL,
  confirmed_error_at timestamptz,
  confirmed_error_by integer REFERENCES users(id) ON DELETE SET NULL,
  fixed_at timestamptz,
  fixed_by integer REFERENCES users(id) ON DELETE SET NULL,
  reconciled_at timestamptz,
  reconciled_by integer REFERENCES users(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS bhyt_case_events (
  id serial PRIMARY KEY,
  case_id integer NOT NULL REFERENCES bhyt_cases(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  from_status text,
  to_status text,
  assignee_id integer REFERENCES users(id) ON DELETE SET NULL,
  actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS bhyt_import_configs (
  id serial PRIMARY KEY,
  user_id integer REFERENCES users(id) ON DELETE CASCADE,
  sheet_name text NOT NULL DEFAULT 'WARN_DM07',
  column_mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS bhyt_cases_session_status_idx ON bhyt_cases(session_id, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS bhyt_cases_assignee_status_idx ON bhyt_cases(assignee_id, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS bhyt_cases_ma_lk_idx ON bhyt_cases(ma_lk);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS bhyt_cases_ma_loi_idx ON bhyt_cases(ma_loi);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS bhyt_cases_created_at_idx ON bhyt_cases(created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS bhyt_case_events_case_idx ON bhyt_case_events(case_id, created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS bhyt_import_configs_user_uq ON bhyt_import_configs(user_id) WHERE user_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS bhyt_import_configs_global_uq ON bhyt_import_configs((1)) WHERE user_id IS NULL;
--> statement-breakpoint
INSERT INTO permissions (code, name, module, action, description, is_system, sort_order) VALUES
 ('bhyt.view','Xem phân hệ BHYT','bhyt','view','Xem phiên làm việc và danh sách ca lỗi BHYT',true,910),
 ('bhyt.manage','Quản trị BHYT','bhyt','manage','Tạo phiên, nhập Excel, hoàn lùi mọi bước, cấu hình nhập chung',true,911),
 ('bhyt.assign','Gán ca BHYT','bhyt','assign','Gán nhân viên xử lý ca lỗi BHYT',true,912),
 ('bhyt.doctor','BHYT-BS xử lý ca được gán','bhyt','doctor','Chỉ thấy/thao tác ca BHYT được gán cho mình (xác nhận lỗi, sửa hoàn tất)',true,913),
 ('bhyt.reconcile','Đối chiếu BHYT','bhyt','reconcile','Xác nhận đối chiếu, kết thúc ca BHYT',true,914)
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
-- Vai trò mới: BHYT (tổ CNTT / tổ BHYT / Dược-TB) và BHYT-BS (bác sĩ xử lý ca được gán).
-- Chỉ tạo vai trò, KHÔNG tự gán cho người dùng nào — quản trị gán trong Người dùng & phân quyền.
INSERT INTO roles (code, name, description, data_scope, priority, color, is_system, sort_order, active) VALUES
 ('BHYT','BHYT (CNTT / BHYT / Dược-TB)','Phân hệ BHYT: tạo phiên, nhập Excel cảnh báo, gán ca, đối chiếu, hoàn lùi', 'ALL', 30, '#0e7490', true, 910, true),
 ('BHYT_BS','BHYT-BS (bác sĩ xử lý ca)','Chỉ thấy và thao tác ca BHYT được gán cho mình: xác nhận lỗi, sửa hoàn tất', 'OWN', 60, '#15803d', true, 911, true)
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE (r.code = 'BHYT' AND p.code IN ('bhyt.view','bhyt.manage','bhyt.assign','bhyt.reconcile','bhyt.icd10.view'))
   OR (r.code = 'BHYT_BS' AND p.code IN ('bhyt.view','bhyt.doctor','bhyt.icd10.view'))
   OR (r.code = 'ADMIN' AND p.code IN ('bhyt.view','bhyt.manage','bhyt.assign','bhyt.reconcile'))
   OR (r.code = 'BAO_HIEM' AND p.code IN ('bhyt.view','bhyt.manage','bhyt.assign','bhyt.reconcile'))
ON CONFLICT DO NOTHING;
