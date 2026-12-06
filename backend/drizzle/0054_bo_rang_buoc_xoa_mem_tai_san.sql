-- 0054 · Bỏ ràng buộc assets_deleted_not_active (thêm ở 0053).
-- Lý do: chức năng XOÁ tài sản (assets.service → remove) xoá MỀM và GIỮ NGUYÊN trạng thái để làm lịch sử
-- (chỉ đặt deleted_at + đổi mã thành "<mã>~DEL<id>"). Ràng buộc này cấm deleted_at khác NULL khi trạng thái
-- còn TRONG_KHO/DANG_SU_DUNG… nên MỌI lần xoá tài sản nhập nhầm đều lỗi 500 sau khi chạy 0053.
-- Mọi truy vấn/báo cáo đã lọc deleted_at IS NULL nên bỏ ràng buộc không làm sai số liệu.
-- Chỉ xoá ràng buộc, không đụng dữ liệu. Lặp lại an toàn.
ALTER TABLE "assets" DROP CONSTRAINT IF EXISTS "assets_deleted_not_active";
