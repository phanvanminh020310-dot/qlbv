-- Thêm các cột tính làm thêm dựa trên ca Trực đơn độc và nghỉ bù đã ghép.
-- Chỉ thêm khi mã/tên chưa tồn tại; không ghi đè bố cục hoặc công thức tùy chỉnh của đơn vị.
WITH default_columns(key, name, formula, sort_order) AS (
  VALUES
    ('LAM_THEM_NGAY_THUONG', 'Làm thêm ngày thường', '[SYS_LAM_THEM_NGAY_THUONG]', 150),
    ('LAM_THEM_NGAY_NGHI', 'Làm thêm ngày nghỉ', '[SYS_LAM_THEM_NGAY_NGHI]', 160),
    ('LAM_THEO_NGAY_LE', 'Làm theo ngày lễ', '[SYS_LAM_THEO_NGAY_LE]', 170)
)
INSERT INTO duty_attendance_columns (section_id, key, name, column_type, data_type, formula, placeholder, sort_order, active)
SELECT section.id, defaults.key, defaults.name, 'FORMULA', 'NUMBER', defaults.formula, '', defaults.sort_order, true
FROM duty_attendance_sections AS section
CROSS JOIN default_columns AS defaults
WHERE section.code = 'REPORT'
  AND NOT EXISTS (SELECT 1 FROM duty_attendance_columns WHERE key = defaults.key)
  AND NOT EXISTS (SELECT 1 FROM duty_attendance_columns WHERE lower(name) = lower(defaults.name));
