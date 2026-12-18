-- 0066 · Đồng bộ lại việc bỏ ràng buộc assets_deleted_not_active (đã khai ở 0054).
-- Sự cố 18/12/2026: CSDL dexx còn ràng buộc này dù _qlbs_migrations ghi 0054 đã
-- chạy (schema lệch lịch sử migration), nên phục hồi bản sao từ máy đã bỏ ràng
-- buộc bị từ chối khi gặp tài sản xoá mềm giữ trạng thái lịch sử.
-- Chỉ xoá ràng buộc nếu còn tồn tại, không đụng dữ liệu. Lặp lại an toàn.
ALTER TABLE "assets" DROP CONSTRAINT IF EXISTS "assets_deleted_not_active";
