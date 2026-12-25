-- Quy định hao mòn có ngày hiệu lực: đổi thông tư = thêm một quy định mới trên giao diện, không sửa mã.
-- Chỉ thêm bảng/cột; không đổi số liệu tài sản nào.
CREATE TABLE IF NOT EXISTS asset_depreciation_policies (
  id serial PRIMARY KEY,
  code text NOT NULL,
  name text NOT NULL,
  legal_basis text NOT NULL DEFAULT '',
  effective_year integer NOT NULL,
  book_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  threshold_cost numeric(18,2) NOT NULL DEFAULT 10000000,
  first_year_rule text NOT NULL DEFAULT 'FULL',
  use_asset_rate boolean NOT NULL DEFAULT false,
  spread_remaining boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT asset_depr_policy_valid CHECK (effective_year BETWEEN 1900 AND 2200 AND threshold_cost >= 0 AND first_year_rule IN ('FULL','MONTHLY'))
);
CREATE UNIQUE INDEX IF NOT EXISTS asset_depr_policies_code_uq ON asset_depreciation_policies (lower(code));
CREATE TABLE IF NOT EXISTS asset_depreciation_rules (
  id serial PRIMARY KEY,
  policy_id integer NOT NULL REFERENCES asset_depreciation_policies(id) ON DELETE CASCADE,
  name text NOT NULL,
  life_years numeric(6,2) NOT NULL DEFAULT 0,
  annual_rate numeric(7,3) NOT NULL DEFAULT 0,
  keywords jsonb NOT NULL DEFAULT '[]'::jsonb,
  category_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  no_threshold boolean NOT NULL DEFAULT false,
  use_asset_life boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  CONSTRAINT asset_depr_rule_valid CHECK (life_years >= 0 AND annual_rate BETWEEN 0 AND 100)
);
CREATE INDEX IF NOT EXISTS asset_depr_rules_policy_idx ON asset_depreciation_rules (policy_id, sort_order);

ALTER TABLE asset_depreciation_runs ADD COLUMN IF NOT EXISTS book_id integer REFERENCES asset_books(id) ON DELETE SET NULL;
ALTER TABLE asset_depreciation_runs ADD COLUMN IF NOT EXISTS catch_up_total numeric(18,2) NOT NULL DEFAULT 0;
ALTER TABLE asset_depreciation_runs ADD COLUMN IF NOT EXISTS policy_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE asset_depreciation_lines ADD COLUMN IF NOT EXISTS catch_up_amount numeric(18,2) NOT NULL DEFAULT 0;
ALTER TABLE asset_depreciation_lines ADD COLUMN IF NOT EXISTS policy_id integer;
ALTER TABLE asset_depreciation_lines ADD COLUMN IF NOT EXISTS rule_name text NOT NULL DEFAULT '';
ALTER TABLE asset_depreciation_lines ADD COLUMN IF NOT EXISTS annual_rate numeric(7,3) NOT NULL DEFAULT 0;
-- Một kỳ được chốt nhiều lần cho các nhóm tài sản KHÁC nhau (vd nhập sổ Dược sau khi sổ CNTT đã chốt năm).
-- Tài sản đã tính kỳ đó thì phần mềm bỏ qua nên không bị tính hai lần.
DROP INDEX IF EXISTS asset_depr_runs_period_uq;
CREATE INDEX IF NOT EXISTS asset_depr_runs_period_idx ON asset_depreciation_runs (period, status);

INSERT INTO asset_depreciation_policies (code, name, legal_basis, effective_year, use_asset_rate, spread_remaining, note)
SELECT 'TRUOC-2026', 'Trước năm 2026', 'Thông tư 23/2023/TT-BTC và các văn bản trước đó', 1900, true, false,
  'Tính theo thời gian/tỉ lệ đang ghi trên từng hồ sơ tài sản.'
WHERE NOT EXISTS (SELECT 1 FROM asset_depreciation_policies);
INSERT INTO asset_depreciation_policies (code, name, legal_basis, effective_year, note)
SELECT 'TT141-2025', 'Thông tư 141/2025/TT-BTC', 'Thông tư 141/2025/TT-BTC ngày 31/12/2025, áp dụng từ năm tài chính 2026', 2026,
  'Thời gian và tỉ lệ nạp sẵn theo Phụ lục I; kế toán đối chiếu văn bản gốc trước khi chốt kỳ đầu tiên.'
WHERE EXISTS (SELECT 1 FROM asset_depreciation_policies WHERE code = 'TRUOC-2026')
  AND NOT EXISTS (SELECT 1 FROM asset_depreciation_policies WHERE code <> 'TRUOC-2026');
INSERT INTO asset_depreciation_rules (policy_id, name, life_years, annual_rate, keywords, no_threshold, use_asset_life, is_default, sort_order)
SELECT p.id, r.name, r.life, r.rate, r.kw::jsonb, r.nt, r.al, r.df, r.so
FROM asset_depreciation_policies p CROSS JOIN (VALUES
  ('Máy vi tính, máy in, máy scan, photocopy, điện thoại cố định', 7, 14.29, '["máy tính","máy vi tính","laptop","máy in","máy scan","photocopy","máy huỷ tài liệu","máy hủy tài liệu","điện thoại"]', false, false, false, 10),
  ('Tủ tài liệu, điều hoà, máy bơm, bàn ghế hội trường/phòng ăn', 8, 12.5, '["tủ đựng tài liệu","tủ tài liệu","điều hoà","điều hòa","máy bơm","bàn ghế hội trường","bàn ghế phòng ăn"]', false, false, false, 20),
  ('Bàn ghế làm việc/họp/tiếp khách, giá đựng công văn, thang máy, két sắt', 10, 10, '["bàn ghế","bàn làm việc","giá đựng công văn","thang máy","két sắt"]', false, false, false, 30),
  ('Máy móc, thiết bị khác (gồm chuyên dùng khác)', 5, 20, '[]', false, false, true, 40),
  ('Máy móc chuyên dùng có thời gian sử dụng theo pháp luật liên quan', 0, 0, '[]', false, true, false, 50),
  ('Xe ô tô', 15, 6.67, '["ô tô","xe cứu thương","xe con","xe tải"]', false, false, false, 60),
  ('Phương tiện vận tải khác', 10, 10, '["phương tiện vận tải","xe máy","xe đạp"]', false, false, false, 70),
  ('Biệt thự, công trình cấp đặc biệt, nhà cấp I', 80, 1.25, '["biệt thự","nhà cấp i","nhà cấp 1"]', true, false, false, 80),
  ('Nhà cấp II', 50, 2, '["nhà cấp ii","nhà cấp 2"]', true, false, false, 90),
  ('Nhà cấp III', 25, 4, '["nhà cấp iii","nhà cấp 3"]', true, false, false, 100),
  ('Nhà cấp IV', 15, 6.67, '["nhà cấp iv","nhà cấp 4"]', true, false, false, 110),
  ('Kho, bể chứa, bãi đỗ, sân, bể bơi', 20, 5, '["nhà kho","bể chứa","bãi đỗ","sân","bể bơi"]', true, false, false, 120),
  ('Giếng, tường rào, vật kiến trúc khác', 10, 10, '["giếng","tường rào","vật kiến trúc"]', true, false, false, 130),
  ('Tài sản cố định hữu hình khác', 8, 12.5, '[]', false, false, false, 140)
) AS r(name, life, rate, kw, nt, al, df, so)
WHERE p.code = 'TT141-2025' AND NOT EXISTS (SELECT 1 FROM asset_depreciation_rules x WHERE x.policy_id = p.id);
