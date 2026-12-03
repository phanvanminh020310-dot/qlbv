-- SỔ QUẢN LÝ TÀI SẢN — một phân hệ, nhiều sổ (CNTT, Dược – trang bị/TBYT, Tài sản chung…).
-- Mỗi sổ có danh mục, tiền tố mã, trường riêng, loại chứng từ, người quản lý/duyệt riêng;
-- dùng chung lõi hồ sơ, chứng từ, kiểm kê, tem QR, in ấn.
-- Bổ sung thuần tuý: không sửa migration cũ, không xoá bảng sổ DSMay (0049/0050 giữ để đối chiếu, chỉ đọc),
-- không tạo/sửa khoa phòng hay người dùng.

CREATE TABLE IF NOT EXISTS asset_books (
  id serial PRIMARY KEY,
  code text NOT NULL,
  name text NOT NULL,
  short_name text NOT NULL DEFAULT '',
  code_prefix text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  managing_department_id integer REFERENCES departments(id) ON DELETE SET NULL,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  hidden_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  tx_types jsonb NOT NULL DEFAULT '[]'::jsonb,
  options jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS asset_books_code_uq ON asset_books (lower(code));
--> statement-breakpoint

-- Người quản lý / duyệt riêng của từng sổ. Sổ chưa khai báo ai → áp dụng quyền chung của vai trò.
CREATE TABLE IF NOT EXISTS asset_book_members (
  id serial PRIMARY KEY,
  book_id integer NOT NULL REFERENCES asset_books(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (book_id, user_id, role)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS asset_book_members_user_idx ON asset_book_members (user_id);
--> statement-breakpoint

INSERT INTO asset_books (code, name, short_name, code_prefix, description, fields, hidden_fields, tx_types, sort_order) VALUES
('CHUNG', 'Sổ tài sản chung', 'Tài sản chung', 'TS',
 'Tài sản, thiết bị không thuộc sổ chuyên ngành (nội thất, điện, phương tiện…).',
 '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 1),
('CNTT', 'Sổ thiết bị công nghệ thông tin', 'CNTT', 'CNTT',
 'Máy tính, máy in, thiết bị mạng, camera, phần mềm/bản quyền — do bộ phận CNTT quản lý.',
 '[
   {"key":"hostname","label":"Tên máy BV (hostname)","type":"text","section":"Định danh","showInList":true,"importAliases":["tenmaybv","hostname","tenmay","tenmaytinh"]},
   {"key":"ram","label":"RAM","type":"text","section":"Cấu hình","importAliases":["ram","bonho"]},
   {"key":"drive","label":"Ổ cứng","type":"text","section":"Cấu hình","importAliases":["drive","ocung","ocungdrive"]},
   {"key":"monitor","label":"Màn hình","type":"text","section":"Cấu hình","importAliases":["manhinh","monitor"]},
   {"key":"os","label":"Hệ điều hành","type":"text","section":"Cấu hình","importAliases":["hedieuhanh","os"]},
   {"key":"ipAddress","label":"Địa chỉ IP","type":"text","section":"Mạng","importAliases":["ip","diachiip"]},
   {"key":"macAddress","label":"Địa chỉ MAC","type":"text","section":"Mạng","importAliases":["mac","diachimac"]},
   {"key":"bandwidth","label":"Băng thông (Mbps)","type":"number","section":"Mạng","importAliases":["bangthong","tocdo","mbps"]},
   {"key":"licenseNo","label":"Số bản quyền / license","type":"text","section":"Phần mềm","importAliases":["sobanquyen","license","banquyen"]},
   {"key":"licenseUntil","label":"Bản quyền đến","type":"date","section":"Phần mềm","importAliases":["thoihanbanquyen","banquyenden","hanbanquyen"]},
   {"key":"acquisitionMethod","label":"Nguồn cấp","type":"select","section":"Nguồn gốc","options":["Đấu thầu","Chỉ định thầu","Mua lẻ","BQP cấp","QK7 cấp","QĐ34 cấp","Cho tặng"],"importAliases":["nguoncap","nguoncapmaymoctrangthietbi","hinhthuccap","hinhthucmua"]},
   {"key":"managingAgency","label":"Cơ quan quản lý","type":"select","section":"Nguồn gốc","options":["Ban CNTT","Máy QS","Dược quản lý","Khoa tự mua","Chưa xác định"],"importAliases":["coquanquanly","coquanql","donviquanly"]},
   {"key":"qualityGrade","label":"Phân cấp chất lượng","type":"select","section":"Nguồn gốc","options":["1","2","3","4","5"],"importAliases":["phancapchatluong","phancap","capchatluong","phancapchatluong15"]}
 ]'::jsonb,
 '["riskClass","registrationNo","calibration"]'::jsonb,
 '["GHI_TANG","CAP_PHAT","DIEU_CHUYEN","THU_HOI","BAO_HONG","SUA_CHUA","HOAN_THANH_SUA","BAO_DUONG","NANG_CAP","DANH_GIA_LAI","DE_NGHI_THANH_LY","THANH_LY","BAO_MAT"]'::jsonb,
 2),
('DUOC_TB', 'Sổ trang bị Dược – thiết bị y tế', 'Dược – TBYT', 'DTB',
 'Trang bị quân y (BQP cấp) và thiết bị y tế mua sắm do Khoa Dược trang bị quản lý: phân cấp chất lượng, lý lịch máy, kiểm định/hiệu chuẩn, bảo dưỡng, niêm cất.',
 '[
   {"key":"equipmentClass","label":"Phân loại trang bị","type":"select","section":"Trang bị","options":["Trang bị quân y (BQP cấp)","Thiết bị y tế mua sắm"],"importAliases":["phanloaitrangbi","loaitrangbi"]},
   {"key":"qualityGrade","label":"Phân cấp chất lượng","type":"select","section":"Trang bị","options":["1","2","3","4","5"],"importAliases":["phancapchatluong","phancap","capchatluong","phancapchatluong15"]},
   {"key":"logbookNo","label":"Số lý lịch máy","type":"text","section":"Trang bị","importAliases":["solylich","lylichmay","solylichmay"]},
   {"key":"allocationDecision","label":"Số QĐ cấp phát / điều động","type":"text","section":"Trang bị","importAliases":["soqd","quyetdinhcap","soqdcapphat"]},
   {"key":"acquisitionMethod","label":"Nguồn cấp","type":"select","section":"Trang bị","options":["BQP cấp","QK7 cấp","QĐ34 cấp","Đấu thầu","Chỉ định thầu","Mua lẻ","Cho tặng"],"importAliases":["nguoncap","hinhthuccap"]},
   {"key":"managingAgency","label":"Cơ quan quản lý","type":"select","section":"Trang bị","options":["Khoa Dược trang bị","Khoa sử dụng","Chưa xác định"],"importAliases":["coquanquanly","coquanql","donviquanly"]},
   {"key":"calibrationOrg","label":"Đơn vị kiểm định / hiệu chuẩn","type":"text","section":"Kỹ thuật","importAliases":["donvikiemdinh","noikiemdinh"]},
   {"key":"importLicense","label":"Giấy phép nhập khẩu","type":"text","section":"Kỹ thuật","importAliases":["giayphepnhapkhau","gpnk"]}
 ]'::jsonb,
 '[]'::jsonb, '[]'::jsonb, 3)
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- Gắn sổ cho danh mục loại (NULL = dùng chung mọi sổ), mẫu máy, tài sản, chứng từ
ALTER TABLE asset_categories ADD COLUMN IF NOT EXISTS book_id integer REFERENCES asset_books(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE asset_models ADD COLUMN IF NOT EXISTS book_id integer REFERENCES asset_books(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE assets ADD COLUMN IF NOT EXISTS book_id integer REFERENCES asset_books(id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE asset_transactions ADD COLUMN IF NOT EXISTS book_id integer REFERENCES asset_books(id) ON DELETE SET NULL;
--> statement-breakpoint

-- Trường quản lý dùng chung nhiều sổ (cột thật để lọc, báo cáo); trường riêng khác lưu trong attributes
ALTER TABLE assets ADD COLUMN IF NOT EXISTS hostname text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE assets ADD COLUMN IF NOT EXISTS acquisition_method text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE assets ADD COLUMN IF NOT EXISTS managing_agency text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE assets ADD COLUMN IF NOT EXISTS quality_grade smallint;
--> statement-breakpoint
ALTER TABLE assets ADD COLUMN IF NOT EXISTS model_id integer REFERENCES asset_models(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS assets_book_status_idx ON assets (book_id, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS assets_hostname_idx ON assets (lower(hostname)) WHERE hostname <> '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS assets_model_idx ON assets (model_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS asset_categories_book_idx ON asset_categories (book_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS asset_transactions_book_idx ON asset_transactions (book_id, status);
--> statement-breakpoint

-- 1) Danh mục: nhóm CNTT → sổ CNTT, nhóm thiết bị y tế → sổ Dược – TBYT; còn lại dùng chung
UPDATE asset_categories c SET book_id = b.id
FROM asset_books b
WHERE c.book_id IS NULL AND c.group_code = 'CNTT' AND b.code = 'CNTT';
--> statement-breakpoint
UPDATE asset_categories c SET book_id = b.id
FROM asset_books b
WHERE c.book_id IS NULL AND c.group_code = 'THIET_BI_Y_TE' AND b.code = 'DUOC_TB';
--> statement-breakpoint
UPDATE asset_models m SET book_id = b.id FROM asset_books b WHERE m.book_id IS NULL AND b.code = 'CNTT';
--> statement-breakpoint

-- 2) Tài sản: dòng sổ DSMay cũ → sổ CNTT; còn lại theo sổ của loại; không có → sổ chung
UPDATE assets a SET book_id = b.id
FROM asset_books b
WHERE a.book_id IS NULL AND b.code = 'CNTT' AND EXISTS (SELECT 1 FROM asset_register_rows r WHERE r.asset_id = a.id);
--> statement-breakpoint
UPDATE assets a SET book_id = c.book_id
FROM asset_categories c
WHERE a.book_id IS NULL AND c.id = a.category_id AND c.book_id IS NOT NULL;
--> statement-breakpoint
UPDATE assets a SET book_id = b.id FROM asset_books b WHERE a.book_id IS NULL AND b.code = 'CHUNG';
--> statement-breakpoint

-- 3) Chứng từ: theo sổ của tài sản đầu tiên
UPDATE asset_transactions t SET book_id = s.book_id
FROM (
  SELECT DISTINCT ON (i.transaction_id) i.transaction_id, a.book_id
  FROM asset_transaction_items i JOIN assets a ON a.id = i.asset_id
  ORDER BY i.transaction_id, i.id
) s
WHERE t.book_id IS NULL AND s.transaction_id = t.id;
--> statement-breakpoint

-- 4) Chuyển dữ liệu sổ DSMay vào hồ sơ tài sản (chỉ điền ô đang trống, không ghi đè)
UPDATE assets a SET
  hostname = CASE WHEN a.hostname = '' THEN coalesce(btrim(r.cells ->> 'Nhận diện › Tên máy BV'), '') ELSE a.hostname END,
  acquisition_method = CASE WHEN a.acquisition_method <> '' THEN a.acquisition_method ELSE
    CASE lower(btrim(coalesce(r.cells ->> 'Nguồn gốc › Nguồn cấp Máy móc trang thiết bị', '')))
      WHEN 'đấu thầu' THEN 'Đấu thầu' WHEN 'chỉ định thầu' THEN 'Chỉ định thầu' WHEN 'mua lẻ' THEN 'Mua lẻ'
      WHEN 'bqp cấp' THEN 'BQP cấp' WHEN 'qk7 cấp' THEN 'QK7 cấp' WHEN 'qđ34 cấp' THEN 'QĐ34 cấp'
      WHEN 'cho tặng' THEN 'Cho tặng'
      ELSE btrim(coalesce(r.cells ->> 'Nguồn gốc › Nguồn cấp Máy móc trang thiết bị', ''))
    END END,
  managing_agency = CASE WHEN a.managing_agency = '' THEN btrim(coalesce(r.cells ->> 'Sử dụng › Cơ quan Quản lý', '')) ELSE a.managing_agency END,
  quality_grade = coalesce(a.quality_grade, (
    SELECT min(g)::smallint FROM generate_series(1, 5) g
    WHERE coalesce(nullif(regexp_replace(coalesce(r.cells ->> ('Phân cấp chất lượng › ' || g), ''), '[^0-9.]', '', 'g'), ''), '0')::numeric > 0
  )),
  model_id = coalesce(a.model_id, (
    SELECT m.id FROM asset_models m WHERE lower(m.code) = lower(btrim(coalesce(r.cells ->> 'Nhận diện › Mã Nhóm', ''))) LIMIT 1
  )),
  attributes = jsonb_strip_nulls(jsonb_build_object(
    'ram', nullif(btrim(coalesce(r.cells ->> 'Kỹ thuật › RAM', '')), ''),
    'drive', nullif(btrim(coalesce(r.cells ->> 'Kỹ thuật › Drive', '')), ''),
    'monitor', nullif(btrim(coalesce(r.cells ->> 'Kỹ thuật › Màn Hình', '')), '')
  )) || a.attributes,
  search_text = ''
FROM asset_register_rows r
WHERE r.asset_id = a.id;
--> statement-breakpoint

-- 5) Tên tài sản: sổ cũ lấy "Tên máy BV" làm tên → đổi thành tên chủng loại (DMMay / Loại máy),
--    tên máy BV đã chuyển sang trường hostname ở bước 4. Ghi lịch sử để tra lại.
WITH fix AS (
  SELECT a.id, a.name AS old_name,
         coalesce(nullif(btrim(m.name), ''), nullif(btrim(r.cells ->> 'Nhận diện › Loại máy'), ''), a.name) AS new_name
  FROM assets a
  JOIN asset_register_rows r ON r.asset_id = a.id
  LEFT JOIN asset_models m ON m.id = a.model_id
  WHERE a.hostname <> '' AND a.name = a.hostname
)
, upd AS (
  UPDATE assets a SET name = f.new_name FROM fix f WHERE a.id = f.id AND f.new_name <> f.old_name
  RETURNING a.id, f.old_name, f.new_name
)
INSERT INTO asset_events (asset_id, event_type, title, detail, user_name)
SELECT id, 'UPDATED', 'Chuẩn hoá theo sổ quản lý: tên máy BV chuyển sang trường riêng',
       jsonb_build_object('changes', jsonb_build_object('name', jsonb_build_object('from', old_name, 'to', new_name))), 'Hệ thống'
FROM upd;
