-- Dòng kiểm kê hiệu lực: sync_state DA_XOA (hồ sơ xoá mềm trong đợt) và NGOAI_PHAM_VI
-- (hồ sơ ra khỏi phạm vi trong đợt) là dòng tombstone giữ để đối chiếu/phụ lục,
-- loại khỏi mẫu số tiến độ, theo sổ, tiến độ khoa, tổng in chính, Excel, khoá số liệu,
-- xử lý chênh lệch, duyệt hoàn tất và kiểm kê hàng loạt. Cột đã có từ 0074 (text),
-- migration này chỉ thêm chỉ mục + chú thích; đối soát dữ liệu cũ chạy tự động khi
-- API khởi động sau deploy (chỉ đợt DANG_KIEM_KE, idempotent, ghi log + audit counts).
CREATE INDEX IF NOT EXISTS asset_inv_items_sync_state_idx
  ON asset_inventory_items (inventory_id, sync_state);
COMMENT ON COLUMN asset_inventory_items.sync_state IS
  'Đồng bộ trong đợt: '''' | BO_SUNG (bổ sung trong đợt) | DA_XOA (hồ sơ đã xoá, tombstone) | NGOAI_PHAM_VI (ra khỏi phạm vi, tombstone)';
