-- Ngoại lệ quyền theo tài khoản (GRANT/DENY có lý do, hết hạn). Chỉ thêm bảng mới,
-- không đổi dữ liệu vai trò/quyền hiện có.
CREATE TABLE IF NOT EXISTS "user_permission_overrides" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "permission_id" integer NOT NULL REFERENCES "permissions"("id") ON DELETE CASCADE,
  "effect" text NOT NULL CHECK ("effect" IN ('GRANT','DENY')),
  "reason" text DEFAULT '' NOT NULL,
  "expires_at" timestamp with time zone,
  "granted_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_perm_override_uq" ON "user_permission_overrides" ("user_id","permission_id");
CREATE INDEX IF NOT EXISTS "user_perm_override_user_idx" ON "user_permission_overrides" ("user_id");
CREATE INDEX IF NOT EXISTS "user_perm_override_expires_idx" ON "user_permission_overrides" ("expires_at");
