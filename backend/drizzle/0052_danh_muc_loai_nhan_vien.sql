-- 0052 · Danh mục Loại nhân viên (Nhân viên hợp đồng, Quân nhân… — thêm loại mới trong Quản trị → Tổ chức & danh mục)
-- và liên kết users.employee_type_id. CHỈ THÊM: cột mới cho phép NULL nên người dùng hiện có không đổi gì
-- (hiển thị trống cho tới khi quản trị chọn loại). Lặp lại an toàn.
CREATE TABLE IF NOT EXISTS "employee_types" (
  "id" serial PRIMARY KEY NOT NULL,
  "code" text NOT NULL,
  "name" text NOT NULL,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "note" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "employee_types_code_uq" ON "employee_types" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "employee_types_name_uq" ON "employee_types" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "employee_types_sort_idx" ON "employee_types" USING btree ("sort_order", "name");--> statement-breakpoint

INSERT INTO "employee_types" ("code", "name", "sort_order", "note") VALUES
  ('QUAN_NHAN', 'Quân nhân', 1, ''),
  ('HOP_DONG', 'Nhân viên hợp đồng', 2, '')
ON CONFLICT DO NOTHING;--> statement-breakpoint

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "employee_type_id" integer;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_employee_type_id_fk') THEN
    ALTER TABLE "users" ADD CONSTRAINT "users_employee_type_id_fk" FOREIGN KEY ("employee_type_id") REFERENCES "employee_types"("id") ON DELETE SET NULL;
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "users_employee_type_idx" ON "users" USING btree ("employee_type_id");--> statement-breakpoint

-- Quyền quản lý danh mục loại nhân viên; vai trò vốn quản lý danh mục chức danh nhận quyền tương ứng.
INSERT INTO "permissions" ("code", "name", "module", "action", "description", "is_system", "sort_order") VALUES
  ('employee_type.view', 'Xem danh mục loại nhân viên', 'employee_type', 'view', '', true, 1011),
  ('employee_type.create', 'Thêm loại nhân viên', 'employee_type', 'create', '', true, 1012),
  ('employee_type.update', 'Sửa loại nhân viên', 'employee_type', 'update', '', true, 1013),
  ('employee_type.delete', 'Xoá loại nhân viên', 'employee_type', 'delete', '', true, 1014)
ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT rp."role_id", employee_permission."id"
FROM "role_permissions" rp
JOIN "permissions" title_permission ON title_permission."id" = rp."permission_id" AND title_permission."module" = 'job_title'
JOIN "permissions" employee_permission ON employee_permission."module" = 'employee_type' AND employee_permission."action" = title_permission."action"
ON CONFLICT DO NOTHING;
