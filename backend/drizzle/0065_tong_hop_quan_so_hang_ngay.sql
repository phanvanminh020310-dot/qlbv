-- 0065 · Phân hệ Tổng hợp quân số hằng ngày (số hóa sổ giấy).
-- Chỉ THÊM bảng mới; không sửa/xóa bất kỳ dữ liệu phân hệ nào hiện có. Chạy lại an toàn.
CREATE TABLE IF NOT EXISTS daily_strength_days (
  id serial PRIMARY KEY,
  report_date date NOT NULL,
  note text NOT NULL DEFAULT '',
  confirmed_by integer REFERENCES users(id) ON DELETE SET NULL,
  confirmed_name text NOT NULL DEFAULT '',
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS daily_strength_days_date_uq ON daily_strength_days(report_date);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS daily_strength_entries (
  id serial PRIMARY KEY,
  day_id integer NOT NULL REFERENCES daily_strength_days(id) ON DELETE CASCADE,
  department_id integer NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  total_strength integer NOT NULL DEFAULT 0 CHECK (total_strength >= 0),
  signed_by integer REFERENCES users(id) ON DELETE SET NULL,
  signed_name text NOT NULL DEFAULT '',
  signed_title text NOT NULL DEFAULT '',
  signed_at timestamptz,
  sign_hash text NOT NULL DEFAULT '',
  sign_ip text NOT NULL DEFAULT '',
  sign_note text NOT NULL DEFAULT '',
  changed_after_sign boolean NOT NULL DEFAULT false,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS daily_strength_entries_day_dept_uq ON daily_strength_entries(day_id, department_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS daily_strength_entries_dept_idx ON daily_strength_entries(department_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS daily_strength_entry_types (
  id serial PRIMARY KEY,
  entry_id integer NOT NULL REFERENCES daily_strength_entries(id) ON DELETE CASCADE,
  employee_type_id integer REFERENCES employee_types(id) ON DELETE SET NULL,
  type_code text NOT NULL DEFAULT '',
  type_name text NOT NULL DEFAULT '',
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  sort_order integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS daily_strength_entry_types_uq ON daily_strength_entry_types(entry_id, employee_type_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS daily_strength_columns (
  id serial PRIMARY KEY,
  department_id integer NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS daily_strength_columns_dept_uq ON daily_strength_columns(department_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS daily_strength_absences (
  id serial PRIMARY KEY,
  entry_id integer NOT NULL REFERENCES daily_strength_entries(id) ON DELETE CASCADE,
  category text NOT NULL,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  person_name text NOT NULL DEFAULT '',
  person_title text NOT NULL DEFAULT '',
  detail_reason text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS daily_strength_absences_entry_user_uq ON daily_strength_absences(entry_id, user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS daily_strength_absences_user_idx ON daily_strength_absences(user_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS daily_strength_unlocks (
  id serial PRIMARY KEY,
  day_id integer NOT NULL REFERENCES daily_strength_days(id) ON DELETE CASCADE,
  department_id integer REFERENCES departments(id) ON DELETE CASCADE,
  unlocked_by integer REFERENCES users(id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS daily_strength_unlocks_day_idx ON daily_strength_unlocks(day_id, expires_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS daily_strength_audits (
  id serial PRIMARY KEY,
  day_id integer REFERENCES daily_strength_days(id) ON DELETE SET NULL,
  department_id integer,
  action text NOT NULL,
  detail text NOT NULL DEFAULT '',
  actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT '',
  ip text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS daily_strength_audits_day_idx ON daily_strength_audits(day_id, created_at);
--> statement-breakpoint
-- Khởi tạo cột hiển thị từ khoa/phòng đang hoạt động có nhập báo cáo (theo dữ liệu từng máy).
INSERT INTO daily_strength_columns (department_id, label, sort_order, active)
SELECT d.id, COALESCE(NULLIF(d.short_name, ''), d.code), d.sort_order, true
FROM departments d
WHERE d.active = true AND d.deleted_at IS NULL AND d.report_enabled = true
ON CONFLICT (department_id) DO NOTHING;
