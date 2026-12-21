-- 0070 · BHYT nhập nhiều sheet trong cùng một file Excel vào một phiên.
-- Chỉ THÊM cột mới + điền ngược từ dữ liệu cũ — không sửa/xoá dữ liệu cũ, chạy lại không lỗi.
ALTER TABLE bhyt_cases ADD COLUMN IF NOT EXISTS source_sheet text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bhyt_cases ADD COLUMN IF NOT EXISTS mo_ta text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bhyt_sessions ADD COLUMN IF NOT EXISTS sheet_names jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE bhyt_import_configs ADD COLUMN IF NOT EXISTS sheets jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
-- Điền ngược: ca cũ lấy sheet của phiên; phiên/cấu hình cũ thành danh sách một sheet.
UPDATE bhyt_cases c SET source_sheet = s.sheet_name
FROM bhyt_sessions s
WHERE s.id = c.session_id AND c.source_sheet = '' AND s.sheet_name <> '';
--> statement-breakpoint
UPDATE bhyt_sessions SET sheet_names = jsonb_build_array(sheet_name)
WHERE sheet_name <> '' AND sheet_names = '[]'::jsonb;
--> statement-breakpoint
UPDATE bhyt_import_configs
SET sheets = jsonb_build_array(jsonb_build_object('sheetName', sheet_name, 'columnMapping', column_mapping))
WHERE sheets = '[]'::jsonb;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS bhyt_cases_session_source_sheet_idx ON bhyt_cases(session_id, source_sheet);
