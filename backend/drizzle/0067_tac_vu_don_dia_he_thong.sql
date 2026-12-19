-- 0067 · Đăng ký tác vụ định kỳ "Dọn đĩa hệ thống" cho CSDL đã có.
-- Chỉ thêm một dòng cấu hình tác vụ nếu chưa có; không đụng dữ liệu nghiệp vụ.
INSERT INTO "scheduled_jobs" ("code", "name", "description", "handler", "cron", "timezone", "payload", "active")
VALUES (
  'DON_DIA_HE_THONG',
  'Dọn đĩa hệ thống',
  'Chủ nhật 04:00: báo cáo dung lượng đĩa, dọn tệp kết xuất/tệp dở dang quá hạn và xoay vòng sao lưu theo chính sách giữ bản; không đụng tệp HSBA/ảnh khuôn mặt hay dữ liệu nghiệp vụ. Đệm build/image Docker cũ do script máy chủ deploy/disk-cleanup.sh dọn kèm',
  'system.disk-cleanup',
  '0 4 * * 0',
  'Asia/Ho_Chi_Minh',
  '{}'::jsonb,
  true
)
ON CONFLICT ("code") DO NOTHING;
