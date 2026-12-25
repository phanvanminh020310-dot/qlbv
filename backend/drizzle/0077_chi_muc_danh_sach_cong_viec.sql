-- Chỉ THÊM chỉ mục, không đụng dữ liệu. Danh sách công việc mặc định xếp theo lần cập nhật mới nhất.
CREATE INDEX IF NOT EXISTS tasks_updated_live_idx ON tasks (updated_at DESC, id DESC) WHERE deleted_at IS NULL;
--> statement-breakpoint
-- Tìm chữ trong nhật ký: đo trên 250.000 dòng, 1.138 ms xuống 5 ms; tốn thêm khoảng 90 MB mỗi 1 triệu dòng.
-- Biểu thức phải trùng từng chữ với AuditService.search thì PostgreSQL mới dùng chỉ mục.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_trgm') THEN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
    CREATE INDEX IF NOT EXISTS audit_logs_search_trgm_idx ON audit_logs
      USING gin ((description || ' ' || username || ' ' || full_name || ' ' || entity || ' ' || entity_id) gin_trgm_ops);
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Không đủ quyền pg_trgm — tìm nhật ký vẫn chạy, chỉ chậm hơn.';
END $$;
