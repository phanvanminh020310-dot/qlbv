-- 0068 · Danh mục BHYT: bảng Mã ICD10 (chỉ thêm bảng/quyền mới).
CREATE TABLE IF NOT EXISTS icd10_codes (
  id serial PRIMARY KEY,
  code text NOT NULL,
  code_normalized text NOT NULL,
  name text NOT NULL,
  name_normalized text NOT NULL DEFAULT '',
  chapter_code text NOT NULL DEFAULT '',
  chapter_name text NOT NULL DEFAULT '',
  block_code text NOT NULL DEFAULT '',
  parent_code text,
  level integer NOT NULL DEFAULT 1,
  is_leaf boolean NOT NULL DEFAULT true,
  marker text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT '',
  version text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS icd10_codes_code_normalized_uq ON icd10_codes(code_normalized);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS icd10_codes_chapter_code_idx ON icd10_codes(chapter_code, code_normalized);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS icd10_codes_parent_idx ON icd10_codes(parent_code);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS icd10_codes_active_code_idx ON icd10_codes(active, code_normalized);
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name='pg_trgm') THEN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
    CREATE INDEX IF NOT EXISTS icd10_codes_name_trgm_idx ON icd10_codes USING gin (name_normalized gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS icd10_codes_code_trgm_idx ON icd10_codes USING gin (code_normalized gin_trgm_ops);
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Không đủ quyền pg_trgm — tìm kiếm vẫn dùng btree/ILIKE.';
END $$;
--> statement-breakpoint
INSERT INTO permissions (code, name, module, action, description, is_system, sort_order) VALUES
 ('bhyt.icd10.view','Xem danh mục Mã ICD10','bhyt.icd10','view','Xem/tra cứu danh mục mã bệnh ICD10',true,900),
 ('bhyt.icd10.manage','Quản trị danh mục Mã ICD10','bhyt.icd10','manage','Thêm/sửa/ngừng dùng/nhập danh mục mã bệnh ICD10',true,901),
 ('bhyt.icd10.export','Xuất danh mục Mã ICD10','bhyt.icd10','export','Xuất Excel danh mục mã bệnh ICD10',true,902)
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE (r.code IN ('ADMIN','KHTB','BAO_HIEM') AND p.code LIKE 'bhyt.icd10.%')
   OR (r.code IN ('LANH_DAO','TRUONG_KHOA','XEM_BAO_CAO') AND p.code IN ('bhyt.icd10.view','bhyt.icd10.export'))
ON CONFLICT DO NOTHING;
