-- Sổ thiết bị CNTT (DSMay) — liên kết dữ liệu cũ, tiêu chí phân cấp, danh mục máy.
-- Bổ sung thuần tuý: không sửa 0049, không đụng khoa/phòng và người dùng đã khai báo.

-- 1) Tiêu chí: thứ tự như Excel, kiểu dữ liệu, danh sách chọn, ẩn/hiện.
ALTER TABLE asset_register_columns ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE asset_register_columns ADD COLUMN IF NOT EXISTS data_type text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE asset_register_columns ADD COLUMN IF NOT EXISTS options jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE asset_register_columns ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE asset_register_columns ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';
--> statement-breakpoint

-- 2) Bảng đối chiếu giá trị trong sổ → danh mục có sẵn (khoa, loại, nguồn kinh phí).
--    Chỉ lưu ánh xạ, không bao giờ tạo/ghi đè khoa hay người dùng.
CREATE TABLE IF NOT EXISTS asset_register_aliases (
  id serial PRIMARY KEY,
  kind text NOT NULL,
  alias_key text NOT NULL,
  alias text NOT NULL,
  target_id integer NOT NULL,
  created_by integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, alias_key)
);
--> statement-breakpoint

-- 3) Danh mục máy (sheet DMMay): Mã loại → tên, nhóm, đơn giá, loại tài sản.
CREATE TABLE IF NOT EXISTS asset_models (
  id serial PRIMARY KEY,
  code text NOT NULL,
  name text NOT NULL DEFAULT '',
  group_name text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT 'Cái',
  unit_price numeric(18, 2) NOT NULL DEFAULT 0,
  category_id integer REFERENCES asset_categories(id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS asset_models_code_uq ON asset_models (lower(code));
--> statement-breakpoint

-- 4) Dọn dữ liệu đã nhập: cột không tiêu đề (vd "Mở rộng › Cột 38") gộp vào Ghi chú.
WITH junk AS (
  SELECT r.asset_id,
         array_agg(e.key) AS keys,
         string_agg(nullif(btrim(e.value), ''), ' · ' ORDER BY e.key) AS extra
  FROM asset_register_rows r, jsonb_each_text(r.cells) e
  WHERE e.key ~ '^Mở rộng › Cột [0-9]+$'
  GROUP BY r.asset_id
)
UPDATE asset_register_rows r
SET cells = CASE
  WHEN j.extra IS NULL THEN r.cells - j.keys
  ELSE (r.cells - j.keys) || jsonb_build_object(
    'Ghi chú › Ghi chú',
    concat_ws(' · ', nullif(r.cells ->> 'Ghi chú › Ghi chú', ''), j.extra))
END
FROM junk j
WHERE j.asset_id = r.asset_id;
--> statement-breakpoint
DELETE FROM asset_register_columns WHERE path ~ '^Mở rộng › Cột [0-9]+$';
--> statement-breakpoint

-- 5) "Sai" là kết quả công thức kiểm tra W = tổng phân cấp chất lượng, web tự tính lại.
UPDATE asset_register_rows
SET cells = cells - 'Ghi chú › Ghi chú'
WHERE cells ->> 'Ghi chú › Ghi chú' = 'Sai';
