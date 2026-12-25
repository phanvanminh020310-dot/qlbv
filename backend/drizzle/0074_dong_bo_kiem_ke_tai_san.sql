-- Đồng bộ có kiểm soát danh sách tài sản ↔ đợt kiểm kê đang chạy:
-- đánh dấu dòng bổ sung trong đợt / hồ sơ đã xoá trong đợt, giữ ảnh chụp chốt sổ để đối chiếu.
ALTER TABLE asset_inventory_items ADD COLUMN IF NOT EXISTS sync_state text NOT NULL DEFAULT '';
ALTER TABLE asset_inventory_items ADD COLUMN IF NOT EXISTS sync_at timestamptz;
ALTER TABLE asset_inventory_items ADD COLUMN IF NOT EXISTS sync_by_name text NOT NULL DEFAULT '';
ALTER TABLE asset_inventory_items ADD COLUMN IF NOT EXISTS sync_note text NOT NULL DEFAULT '';
ALTER TABLE asset_inventory_items ADD COLUMN IF NOT EXISTS snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;
