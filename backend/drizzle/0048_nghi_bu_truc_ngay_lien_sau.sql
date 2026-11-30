-- 0048 · Nghỉ bù trực theo quy tắc "ngày liền sau ca Trực".
-- Chỉ sửa CẤU HÌNH công thức/tên cột; không đụng tới bất kỳ dòng chấm công, ghi chú hay số liệu đã nhập.
-- 1) Đổi tên biến SYS_NGHI_TRUC_NGAY_* → SYS_NGHI_BU_TRUC_NGAY_* trong công thức cột và ràng buộc
--    (phần mềm vẫn hiểu mã cũ nên chạy lại nhiều lần cũng an toàn).
UPDATE duty_attendance_columns
SET formula = regexp_replace(formula, '\[\s*SYS_NGHI_TRUC_NGAY_(THUONG|NGHI|LE)\s*\]', '[SYS_NGHI_BU_TRUC_NGAY_\1]', 'gi'),
    updated_at = now()
WHERE formula ~* '\[\s*SYS_NGHI_TRUC_NGAY_(THUONG|NGHI|LE)\s*\]';
--> statement-breakpoint
UPDATE duty_attendance_validations
SET expression = regexp_replace(expression, '\[\s*SYS_NGHI_TRUC_NGAY_(THUONG|NGHI|LE)\s*\]', '[SYS_NGHI_BU_TRUC_NGAY_\1]', 'gi'),
    updated_at = now()
WHERE expression ~* '\[\s*SYS_NGHI_TRUC_NGAY_(THUONG|NGHI|LE)\s*\]';
--> statement-breakpoint
-- 2) Cột chỉ lấy đúng một biến nghỉ bù trực và đang mang tên "Nghỉ trực…" → "Nghỉ bù trực…"
--    (VD cột mặc định "Nghỉ trực ngày lễ" → "Nghỉ bù trực ngày lễ"). Tên do đơn vị tự đặt khác giữ nguyên.
UPDATE duty_attendance_columns
SET name = regexp_replace(name, '^\s*Nghỉ\s+trực', 'Nghỉ bù trực', 'i'),
    updated_at = now()
WHERE formula ~* '^\s*\[\s*SYS_NGHI_BU_TRUC_NGAY_(THUONG|NGHI|LE)\s*\]\s*$'
  AND name ~* '^\s*Nghỉ\s+trực';
--> statement-breakpoint
-- 3) Biến nghỉ tăng cường đã bỏ (Tăng cường không phát sinh nghỉ bù, luôn = 0): ẩn các cột chỉ hiển thị
--    đúng biến đó. Có thể bật lại ở màn hình Cấu hình bảng; công thức khác dùng mã cũ vẫn tính = 0, không lỗi.
UPDATE duty_attendance_columns
SET active = false,
    updated_at = now()
WHERE active = true
  AND formula ~* '^\s*\[\s*SYS_NGHI_TANG_CUONG_NGAY_(THUONG|NGHI|LE)\s*\]\s*$';
--> statement-breakpoint
-- 4) Cột mặc định "Nghỉ bù chưa ghép ca" nay là nghỉ bù không đúng quy tắc ngày liền sau ca Trực.
UPDATE duty_attendance_columns
SET name = 'Nghỉ bù không đúng quy tắc',
    updated_at = now()
WHERE key = 'NGHI_BU_CHUA_GAN'
  AND name = 'Nghỉ bù chưa ghép ca'
  AND formula ~* '^\s*\[\s*SYS_NGHI_BU_CHUA_GAN\s*\]\s*$';
