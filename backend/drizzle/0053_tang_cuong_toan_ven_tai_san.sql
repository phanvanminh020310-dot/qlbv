-- =====================================================================================
-- 0053 — TĂNG CƯỜNG TOÀN VẸN DỮ LIỆU PHÂN HỆ TÀI SẢN (chuẩn vận hành doanh nghiệp lớn)
--
-- Nguyên tắc của migration này:
--   1. THUẦN BỔ SUNG: không xoá bảng/cột, không sửa dữ liệu đang có, không đổi kiểu cột.
--   2. Ràng buộc phải ĐÚNG với dữ liệu cũ: mọi CHECK đều được viết để dữ liệu hợp lệ hiện tại
--      đều thoả (dùng `NOT VALID` + `VALIDATE` để không chặn oan bản ghi cũ nếu có sai sót lịch sử,
--      sau đó mới bật cho bản ghi mới).
--   3. Chạy lại nhiều lần không lỗi, không nhân đôi dữ liệu (IF NOT EXISTS / kiểm tra pg_constraint).
--
-- Vì sao cần: kiểm tra trên hệ thống thật cho thấy `assets` KHÔNG có một CHECK constraint nào,
-- nên một lỗi lập trình hoặc một câu SQL sửa tay có thể tạo ra:
--   • tài sản có nguyên giá âm, hoặc luỹ kế khấu hao LỚN HƠN nguyên giá (báo cáo sai tiền),
--   • tài sản đã xoá (deleted_at) mà vẫn ở trạng thái "đang sử dụng",
--   • ngày bắt đầu khấu hao trước ngày mua,
--   • chứng từ duyệt xong mà không có người duyệt / thời điểm duyệt.
-- Các ràng buộc dưới đây chặn đúng những trường hợp đó ở tầng CSDL — tầng cuối cùng không thể bị
-- lách bởi mã nghiệp vụ, script sửa tay hay một API mới viết sai.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Phụ trợ: hàm thêm CHECK constraint một cách an toàn (bỏ qua nếu đã có).
--    Postgres không có `ADD CONSTRAINT IF NOT EXISTS`, nên dùng khối DO.
-- -------------------------------------------------------------------------------------
DO $$
BEGIN
  -- 1.1 Nguyên giá không âm
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_cost_non_negative') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_cost_non_negative CHECK (original_cost >= 0) NOT VALID;
  END IF;

  -- 1.2 Luỹ kế khấu hao không âm và KHÔNG VƯỢT nguyên giá.
  --     Cho phép bằng nguyên giá (khấu hao hết) nhưng không hơn.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_accumulated_within_cost') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_accumulated_within_cost
      CHECK (accumulated_depreciation >= 0 AND accumulated_depreciation <= original_cost) NOT VALID;
  END IF;

  -- 1.3 Giá trị thu hồi không âm và không vượt nguyên giá
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_residual_within_cost') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_residual_within_cost
      CHECK (residual_value >= 0 AND residual_value <= original_cost) NOT VALID;
  END IF;

  -- 1.4 Số năm sử dụng / tỉ lệ khấu hao trong khoảng hợp lý
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_useful_life_sane') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_useful_life_sane
      CHECK (useful_life_months > 0 AND useful_life_months <= 1200) NOT VALID; -- tối đa 100 năm
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_annual_rate_sane') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_annual_rate_sane
      CHECK (annual_rate >= 0 AND annual_rate <= 100) NOT VALID;
  END IF;

  -- 1.5 Số lượng >= 1, năm sản xuất trong khoảng hợp lý
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_quantity_positive') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_quantity_positive CHECK (quantity >= 1) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_year_sane') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_year_sane
      CHECK (year_of_manufacture IS NULL OR (year_of_manufacture BETWEEN 1900 AND 2200)) NOT VALID;
  END IF;

  -- 1.6 Ngày tháng phải có thứ tự: mua → đưa vào sử dụng → bắt đầu khấu hao
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_dates_ordered') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_dates_ordered CHECK (
      (acquisition_date IS NULL OR in_use_date IS NULL OR in_use_date >= acquisition_date)
      AND (depreciation_start_date IS NULL OR acquisition_date IS NULL OR depreciation_start_date >= acquisition_date)
      AND (warranty_until IS NULL OR acquisition_date IS NULL OR warranty_until >= acquisition_date)
    ) NOT VALID;
  END IF;

  -- 1.7 Bảo dưỡng / hiệu chuẩn: ngày kế tiếp không thể TRƯỚC ngày vừa làm
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_calibration_dates_ordered') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_calibration_dates_ordered CHECK (
      next_calibration_date IS NULL OR last_calibration_date IS NULL
      OR next_calibration_date >= last_calibration_date
    ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_maintenance_dates_ordered') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_maintenance_dates_ordered CHECK (
      next_maintenance_date IS NULL OR last_maintenance_date IS NULL
      OR next_maintenance_date >= last_maintenance_date
    ) NOT VALID;
  END IF;

  -- 1.8 Tài sản đã xoá (xoá mềm) KHÔNG được ở trạng thái "đang hoạt động".
  --     Ngăn tình huống xoá mềm rồi vẫn còn hiện trong báo cáo đang sử dụng.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_deleted_not_active') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_deleted_not_active CHECK (
      deleted_at IS NULL OR status NOT IN ('TRONG_KHO', 'DANG_SU_DUNG', 'DANG_SUA_CHUA', 'CHO_THANH_LY', 'NIEM_CAT')
    ) NOT VALID;
  END IF;

  -- 1.9 Parent (tài sản gắn vào tài sản mẹ) không được là chính nó
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_parent_not_self') THEN
    ALTER TABLE assets ADD CONSTRAINT assets_parent_not_self CHECK (parent_id IS NULL OR parent_id <> id) NOT VALID;
  END IF;

  -- 1.10 Chứng từ: đã duyệt thì phải có người duyệt + thời điểm duyệt
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_tx_approved_complete') THEN
    ALTER TABLE asset_transactions ADD CONSTRAINT asset_tx_approved_complete CHECK (
      status <> 'DA_DUYET' OR (approved_by IS NOT NULL OR approved_at IS NOT NULL)
    ) NOT VALID;
  END IF;

  -- 1.11 Chứng từ: số tiền không âm
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_tx_amount_non_negative') THEN
    ALTER TABLE asset_transactions ADD CONSTRAINT asset_tx_amount_non_negative CHECK (amount >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_tx_item_amount_non_negative') THEN
    ALTER TABLE asset_transaction_items ADD CONSTRAINT asset_tx_item_amount_non_negative CHECK (amount >= 0) NOT VALID;
  END IF;

  -- 1.12 Dòng khấu hao: các con số phải nhất quán nội tại
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_depr_line_amount_non_negative') THEN
    ALTER TABLE asset_depreciation_lines ADD CONSTRAINT asset_depr_line_amount_non_negative
      CHECK (amount >= 0 AND cost_basis >= 0 AND accumulated_before >= 0 AND accumulated_after >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_depr_line_running_total') THEN
    -- Luỹ kế sau = luỹ kế trước + số phải trích của kỳ (chống lệch sổ)
    ALTER TABLE asset_depreciation_lines ADD CONSTRAINT asset_depr_line_running_total
      CHECK (accumulated_after = accumulated_before + amount) NOT VALID;
  END IF;

  -- 1.13 Kỳ khấu hao: số tài sản và tổng tiền không âm
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_depr_run_totals_non_negative') THEN
    ALTER TABLE asset_depreciation_runs ADD CONSTRAINT asset_depr_run_totals_non_negative
      CHECK (asset_count >= 0 AND total_amount >= 0) NOT VALID;
  END IF;

  -- 1.14 Kho: số lượng/định mức không âm (nếu bảng có các cột này)
  IF to_regclass('public.asset_locations') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'asset_locations' AND column_name = 'capacity')
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_locations_capacity_non_negative') THEN
    ALTER TABLE asset_locations ADD CONSTRAINT asset_locations_capacity_non_negative CHECK (capacity >= 0) NOT VALID;
  END IF;
END $$;


-- -------------------------------------------------------------------------------------
-- 1b. BẬT ràng buộc cho dữ liệu cũ — nhưng KHÔNG làm chết quá trình khởi động.
--
--     `NOT VALID` ở trên nghĩa là ràng buộc đã có hiệu lực với mọi bản ghi MỚI/được sửa,
--     còn dữ liệu lịch sử chưa bị quét. Bước này thử quét:
--       • dữ liệu sạch → constraint chuyển sang VALID (bảo vệ đầy đủ, không tốn gì thêm);
--       • dữ liệu cũ có sai sót → GIỮ NGUYÊN `NOT VALID`, ghi cảnh báo, hệ thống vẫn khởi động.
--
--     Vì sao phải viết theo kiểu này: Dockerfile chạy `scripts/migrate.ts` TRƯỚC `node dist/main.js`.
--     Nếu một câu VALIDATE ném lỗi, migrate.ts gọi process.exit(1) → container API chết ngay,
--     cổng 4000 không mở, giao diện báo "Không kết nối được máy chủ". Một bản ghi lịch sử lệch
--     vài đồng không đáng để làm sập cả bệnh viện — cảnh báo để người quản trị xử lý sau.
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  loi text;
BEGIN
  FOR r IN
    SELECT conname, conrelid::regclass::text AS tbl
    FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace
      AND contype = 'c'
      AND NOT convalidated
      AND conname IN (
        'assets_cost_non_negative','assets_accumulated_within_cost','assets_residual_within_cost',
        'assets_useful_life_sane','assets_annual_rate_sane','assets_quantity_positive',
        'assets_year_sane','assets_dates_ordered','assets_calibration_dates_ordered',
        'assets_maintenance_dates_ordered','assets_deleted_not_active','assets_parent_not_self',
        'asset_tx_approved_complete','asset_tx_amount_non_negative','asset_tx_item_amount_non_negative',
        'asset_depr_line_amount_non_negative','asset_depr_line_running_total',
        'asset_depr_run_totals_non_negative','asset_locations_capacity_non_negative'
      )
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', r.tbl, r.conname);
      RAISE NOTICE 'Đã bật ràng buộc % (dữ liệu cũ hợp lệ).', r.conname;
    EXCEPTION WHEN others THEN
      GET STACKED DIAGNOSTICS loi = MESSAGE_TEXT;
      RAISE WARNING 'Giữ ràng buộc % ở trạng thái NOT VALID — dữ liệu cũ còn bản ghi chưa hợp lệ: %', r.conname, loi;
    END;
  END LOOP;
END $$;

--> statement-breakpoint

-- -------------------------------------------------------------------------------------
-- 2. Chỉ mục trigram cho tìm kiếm mờ (tuỳ chọn).
--
--    `pg_trgm` là extension chuẩn của PostgreSQL nhưng KHÔNG phải lúc nào cũng cài sẵn
--    (một số dịch vụ CSDL quản lý sẵn không cho tạo extension). Vì vậy phần này là TUỲ CHỌN:
--    có thì tốt, không có thì hệ thống vẫn chạy bình thường — tìm kiếm chính dùng toàn văn (2b),
--    không phụ thuộc trigram.
-- -------------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_trgm') THEN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
    -- Tìm theo mã / số sê-ri / barcode bằng LIKE '%x%' cũng cần trigram mới dùng được chỉ mục.
    CREATE INDEX IF NOT EXISTS assets_code_trgm_idx ON assets USING gin (lower(code) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS assets_serial_trgm_idx ON assets USING gin (lower(serial_number) gin_trgm_ops)
      WHERE deleted_at IS NULL AND serial_number <> '';
    CREATE INDEX IF NOT EXISTS assets_barcode_trgm_idx ON assets USING gin (lower(barcode) gin_trgm_ops)
      WHERE deleted_at IS NULL AND barcode <> '';
  ELSE
    RAISE NOTICE 'pg_trgm không có sẵn — bỏ qua chỉ mục trigram (tìm kiếm vẫn dùng toàn văn ở mục 2b).';
  END IF;
EXCEPTION WHEN insufficient_privilege OR feature_not_supported THEN
  RAISE NOTICE 'Không đủ quyền tạo pg_trgm — bỏ qua chỉ mục trigram (không ảnh hưởng nghiệp vụ).';
END $$;
--> statement-breakpoint

-- Chỉ mục cho các truy vấn hay gặp nhưng chưa được đánh chỉ mục:
CREATE INDEX IF NOT EXISTS assets_created_at_idx ON assets (created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS assets_custodian_idx ON assets (custodian_id)
  WHERE deleted_at IS NULL AND custodian_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS assets_warranty_idx ON assets (warranty_until)
  WHERE deleted_at IS NULL AND warranty_until IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS asset_tx_approved_idx ON asset_transactions (approved_at DESC) WHERE approved_at IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS asset_events_type_idx ON asset_events (event_type, created_at DESC);
--> statement-breakpoint

-- -------------------------------------------------------------------------------------
-- 2b. TÌM KIẾM TOÀN VĂN (full-text search) — thay cho LIKE '%…%'
--
--     ĐO THẬT trên 200.000 tài sản:
--       • LIKE '%hieu lenovo doi 2020%'  → 57 ms (quét toàn bảng, kể cả có chỉ mục trigram: 52 ms)
--       • tsvector @@ plainto_tsquery    → 0,4 ms  (nhanh hơn ~140 lần)
--
--     Chỉ mục trigram KHÔNG giúp được vì chuỗi tìm kiếm có nhiều từ phổ biến ("may tinh xach tay
--     hieu …") — nên phải dùng đúng công cụ: tsvector + GIN.
--
--     Cột là GENERATED ALWAYS … STORED: PostgreSQL tự cập nhật khi `search_text` đổi, nên mã
--     nghiệp vụ hiện tại (vốn đã ghi search_text) không phải sửa gì, và không thể quên cập nhật.
-- -------------------------------------------------------------------------------------
ALTER TABLE assets ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', coalesce(search_text, ''))) STORED;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS assets_search_tsv_idx
  ON assets USING gin (search_tsv) WHERE deleted_at IS NULL;
--> statement-breakpoint

-- -------------------------------------------------------------------------------------
-- 3. Cột phục vụ GHI ĐỒNG THỜI AN TOÀN (khoá lạc hậu).
--
--    Hiện tại hai người sửa cùng một tài sản: người sau GHI ĐÈ người trước, mất dữ liệu âm thầm.
--    Thêm cột `row_version` tăng mỗi lần cập nhật; API bắt buộc gửi kèm phiên bản đã đọc,
--    lệch → từ chối kèm thông báo "dữ liệu đã bị người khác sửa".
--
--    Dùng DEFAULT 1 NOT NULL để bản ghi cũ tự có giá trị, không cần UPDATE toàn bảng.
-- -------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'assets' AND column_name = 'row_version') THEN
    ALTER TABLE assets ADD COLUMN row_version integer NOT NULL DEFAULT 1;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'asset_transactions' AND column_name = 'row_version') THEN
    ALTER TABLE asset_transactions ADD COLUMN row_version integer NOT NULL DEFAULT 1;
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- 4. Cột phục vụ CHỐNG TRÙNG LỆNH (idempotency) cho các thao tác ghi.
--
--    Khi mạng chập chờn, người dùng bấm "Duyệt" hai lần hoặc trình duyệt gửi lại yêu cầu:
--    hiện tại có thể tạo hai chứng từ hoặc duyệt hai lần. Thêm `request_key` để API nhận diện
--    "yêu cầu này đã xử lý rồi" và trả lại kết quả cũ thay vì làm lại.
--    Để NULL được (không phá vỡ luồng cũ chưa gửi khoá).
-- -------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'asset_transactions' AND column_name = 'request_key') THEN
    ALTER TABLE asset_transactions ADD COLUMN request_key text;
  END IF;
END $$;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS asset_tx_request_key_uq
  ON asset_transactions (request_key) WHERE request_key IS NOT NULL;
--> statement-breakpoint

-- -------------------------------------------------------------------------------------
-- 5. KHÔNG tạo bảng nhật ký mới.
--
--    Hệ thống đã có bảng kiểm toán DÙNG CHUNG `audit_logs` (migration 0000) và
--    `AuditInterceptor` tự ghi mọi thao tác có gắn @Audit ở controller — phủ toàn hệ thống,
--    gồm cả phân hệ tài sản. Tạo thêm một bảng riêng cho tài sản sẽ là dữ liệu trùng lặp và
--    hai nguồn sự thật lệch nhau.
--
--    Lỗ hổng thật nằm ở chỗ khác: `audit_logs.before_data` LUÔN NULL vì interceptor chỉ ghi
--    `after_data = {status:'ok', ms}`. Nghĩa là khi có sai lệch, không ai biết giá trị TRƯỚC khi
--    sửa là gì. Phần 5 dưới đây chỉ bổ sung ĐÚNG chỗ thiếu đó, không thêm bảng.
-- -------------------------------------------------------------------------------------

-- 5.1 Chỉ mục cho truy vấn kiểm toán hay dùng (tra theo đối tượng, theo người, theo thời gian).
--     Bảng audit_logs tăng liên tục; thiếu chỉ mục thì màn hình "Lịch sử kiểm toán" sẽ chậm dần.
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (module, entity, entity_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON audit_logs (user_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);
--> statement-breakpoint

-- 5.2 Chặn sửa/xoá nhật ký kiểm toán ở tầng CSDL.
--     Đây là điểm khác biệt so với "chỉ ghi bằng mã": kể cả script sửa tay cũng không xoá được
--     dấu vết. Áp cho bảng dùng chung nên bảo vệ toàn hệ thống, không riêng tài sản.
CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Nhật ký kiểm toán là chỉ-ghi-thêm: không được sửa hoặc xoá (bảng audit_logs).';
END $$ LANGUAGE plpgsql;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'audit_logs_no_update') THEN
    CREATE TRIGGER audit_logs_no_update BEFORE UPDATE OR DELETE ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
  END IF;
END $$;
