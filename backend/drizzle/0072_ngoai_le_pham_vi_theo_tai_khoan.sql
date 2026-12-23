-- Ngoại lệ phạm vi dữ liệu theo tài khoản (Toàn viện/Khoa/Cá nhân).
-- Chỉ thêm bảng mới rỗng: phạm vi hiện có của mọi tài khoản giữ nguyên theo vai trò nền.
CREATE TABLE IF NOT EXISTS "user_scope_overrides" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "scope" text NOT NULL CHECK ("scope" IN ('OWN','DEPT','ALL')),
  "department_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "reason" text DEFAULT '' NOT NULL,
  "expires_at" timestamp with time zone,
  "granted_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_scope_override_user_uq" ON "user_scope_overrides" ("user_id");
CREATE INDEX IF NOT EXISTS "user_scope_override_expires_idx" ON "user_scope_overrides" ("expires_at");
