-- 0064 · Đổi tên biến SYS_LAM_THEO_NGAY_LE → SYS_LAM_THEM_NGAY_LE (cột "Làm theo ngày lễ" → "Làm thêm ngày lễ").
-- Chỉ sửa CẤU HÌNH công thức/tên cột; không đụng tới bất kỳ dòng chấm công, ghi chú hay số liệu đã nhập.
-- Phần mềm vẫn hiểu mã cũ (ATTENDANCE_LEGACY_METRIC_KEYS) nên chạy lại nhiều lần cũng an toàn.
-- 1) Đổi tên biến trong công thức cột và ràng buộc đã lưu.
UPDATE duty_attendance_columns
SET formula = regexp_replace(formula, '\[\s*SYS_LAM_THEO_NGAY_LE\s*\]', '[SYS_LAM_THEM_NGAY_LE]', 'gi'),
    updated_at = now()
WHERE formula ~* '\[\s*SYS_LAM_THEO_NGAY_LE\s*\]';
--> statement-breakpoint
UPDATE duty_attendance_validations
SET expression = regexp_replace(expression, '\[\s*SYS_LAM_THEO_NGAY_LE\s*\]', '[SYS_LAM_THEM_NGAY_LE]', 'gi'),
    updated_at = now()
WHERE expression ~* '\[\s*SYS_LAM_THEO_NGAY_LE\s*\]';
--> statement-breakpoint
-- 2) Cột mặc định do migration 0063 thêm (mã LAM_THEO_NGAY_LE, công thức đúng một biến) → mã/tên mới,
--    chỉ khi mã mới chưa tồn tại. Cột do đơn vị tự đặt tên/mã khác giữ nguyên.
UPDATE duty_attendance_columns
SET key = 'LAM_THEM_NGAY_LE',
    name = CASE WHEN lower(name) = lower('Làm theo ngày lễ') THEN 'Làm thêm ngày lễ' ELSE name END,
    updated_at = now()
WHERE key = 'LAM_THEO_NGAY_LE'
  AND formula ~* '^\s*\[\s*SYS_LAM_THEM_NGAY_LE\s*\]\s*$'
  AND NOT EXISTS (SELECT 1 FROM duty_attendance_columns WHERE key = 'LAM_THEM_NGAY_LE');
