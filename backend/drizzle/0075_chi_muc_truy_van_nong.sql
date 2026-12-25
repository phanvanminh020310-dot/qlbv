-- Chỉ THÊM chỉ mục cho các cột hay lọc/ghép bảng; không đổi cột, không đụng dữ liệu.
-- Phần lớn là khoá ngoại: thiếu chỉ mục thì mỗi lần mở hồ sơ/lọc theo khoa phải quét cả bảng khi dữ liệu lớn dần.
CREATE INDEX IF NOT EXISTS assets_supplier_idx ON assets (supplier_id) WHERE supplier_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS assets_manufacturer_idx ON assets (manufacturer_id) WHERE manufacturer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS asset_transactions_from_department_idx ON asset_transactions (from_department_id) WHERE from_department_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS asset_transactions_to_department_idx ON asset_transactions (to_department_id) WHERE to_department_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS asset_transactions_created_by_idx ON asset_transactions (created_by);
-- Danh sách chờ duyệt mở rất thường xuyên trên trang chủ.
CREATE INDEX IF NOT EXISTS asset_transactions_pending_idx ON asset_transactions (book_id) WHERE status = 'CHO_DUYET';
CREATE INDEX IF NOT EXISTS asset_work_orders_asset_idx ON asset_work_orders (asset_id);
CREATE INDEX IF NOT EXISTS asset_attachments_asset_idx ON asset_attachments (asset_id);
CREATE INDEX IF NOT EXISTS spare_part_movements_part_idx ON spare_part_movements (spare_part_id);
CREATE INDEX IF NOT EXISTS duty_requests_slot_idx ON duty_requests (slot_id);
CREATE INDEX IF NOT EXISTS duty_requests_target_slot_idx ON duty_requests (target_slot_id) WHERE target_slot_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS duty_requests_waiting_idx ON duty_requests (type) WHERE status = 'CHO_DUYET';
-- Kiosk hỏi phiên mở khẩn cấp liên tục; chỉ các phiên chưa kết thúc mới cần xét.
CREATE INDEX IF NOT EXISTS kiosk_global_releases_open_idx ON kiosk_global_releases (activated_at DESC) WHERE ended_at IS NULL;
-- Chống nhắc lặp cảnh báo hệ thống.
CREATE INDEX IF NOT EXISTS notifications_system_alert_idx ON notifications (entity_id, created_at) WHERE module = 'SYSTEM';
