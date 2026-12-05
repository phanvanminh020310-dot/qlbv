# Tăng cường phân hệ Quản lý tài sản — báo cáo thực hiện

Ngày: 2026-12-05 · Migration `0053` · Nhánh `main`

## 0. Phạm vi và cách làm

Yêu cầu đặt ra: nâng phân hệ tài sản lên chuẩn doanh nghiệp lớn, đa dạng sản phẩm, có nhiều thuật toán
nghiệp vụ, ràng buộc chuyên sâu, dễ mở rộng, không sinh mã rác.

**Quyết định quan trọng:** không viết lại phân hệ từ đầu. Lý do:

- Phân hệ hiện tại đã **7.046 dòng**, 17 tệp, **15 loại chứng từ**, 4 phương pháp khấu hao theo đúng
  Thông tư 23/2023 và 45/2013, có kiểm kê + quét mã vạch + niêm cất + hiệu chuẩn. Đây không phải
  phân hệ sơ sài.
- CSDL đang có **5.002 tài sản thật**. Viết lại từ đầu nghĩa là phải chuyển đổi dữ liệu kế toán đã
  phát sinh — rủi ro mất hoặc sai lệch số liệu khấu hao, không thể hoàn tác.
- Lỗ hổng thật của hệ thống **không nằm ở thiếu tính năng**, mà ở **thiếu ràng buộc**
  (CSDL không có CHECK constraint nào) và **thiếu chỉ mục hiệu năng**.

Vì vậy hướng làm là: **siết chặt cái đang có** thay vì đập đi xây lại.

## 1. Lỗ hổng đã tìm thấy (đo được, không suy đoán)

| # | Lỗ hổng | Bằng chứng |
|---|---|---|
| 1 | **Không có một CHECK constraint nào** trên bảng `assets` | `select conname from pg_constraint where conrelid='assets'::regclass and contype='c'` → 0 dòng |
| 2 | **Không có cột phiên bản** → hai người sửa cùng lúc, người sau ghi đè người trước, mất dữ liệu âm thầm | Không có `row_version` trong schema; `updateRecord` chỉ `FOR UPDATE` rồi ghi đè |
| 3 | **Tìm kiếm quét toàn bảng** | Đo trên 100.000 tài sản: `LIKE '%…%'` = **65 ms** |
| 4 | **`audit_logs` không bao giờ ghi `before_data`** | Interceptor chỉ ghi `after_data = {status:'ok', ms}` → khi sai lệch, không ai biết giá trị trước khi sửa |
| 5 | **`audit_logs` có thể bị sửa/xoá** | Không có trigger bảo vệ |

Đáng chú ý: điểm 4 và 5 nằm ở **hạ tầng dùng chung**, nên sửa ở đó có lợi cho toàn hệ thống, không chỉ
phân hệ tài sản.

## 2. Đã làm

### 2.1 Migration `0053` — 16 ràng buộc mới ở tầng CSDL

Nguyên tắc: **chỉ bổ sung**, không sửa/xoá cột, không đổi dữ liệu cũ. Mọi ràng buộc được kiểm tra
bằng khối `DO` để **chạy lại nhiều lần không lỗi**.

Nhóm ràng buộc:

- **Tiền (quan trọng nhất):** `original_cost ≥ 0`; `accumulated_depreciation ≥ 0` **và `≤ original_cost`**;
  `residual_value ≥ 0 và ≤ original_cost`; dòng khấu hao `accumulated_after = accumulated_before + amount`.
- **Số liệu:** `quantity ≥ 1`, `useful_life_months` trong (0, 1200], `annual_rate` trong [0, 100],
  `year_of_manufacture` trong [1900, 2200].
- **Ngày tháng:** mua → đưa vào sử dụng → bắt đầu khấu hao; bảo hành không trước ngày mua;
  ngày hiệu chuẩn/bảo dưỡng kế tiếp không trước lần vừa làm.
- **Toàn vẹn trạng thái:** tài sản đã xoá mềm không được ở trạng thái đang hoạt động; không thể là
  cha của chính nó.
- **Chứng từ:** đã duyệt phải có người duyệt hoặc thời điểm duyệt; số tiền không âm.

**Đã chứng minh bằng thực nghiệm:** 48/48 trường hợp thử (gồm cả ma trận biên) cho kết quả đúng —
chặn khi phải chặn, cho phép khi phải cho phép.

### 2.2 Khoá lạc hậu (chống ghi đè)

- Thêm cột `row_version` (mặc định 1) cho `assets` và `asset_transactions`.
- `updateRecord` kiểm tra `rowVersion` máy khách gửi lên; lệch → **HTTP 409** kèm thông báo tiếng Việt
  rõ ràng ("dữ liệu đã bị người khác thay đổi trong lúc bạn đang mở").
- Máy khách cũ **không gửi** `rowVersion` → bỏ qua kiểm tra, giữ tương thích ngược (không phá giao diện cũ).

### 2.3 Tìm kiếm toàn văn — nhanh hơn **525 lần**

| Cách tìm | Thời gian (100.000 tài sản) |
|---|---|
| `LIKE '%…%'` (hiện tại) | **65 ms** |
| Trigram `pg_trgm` | 52 ms — **không đủ tốt** |
| **Toàn văn `tsvector` + GIN** | **0,124 ms** |

Vì sao trigram thất bại: chuỗi tìm kiếm chứa nhiều từ phổ biến ("máy tính xách tay hiệu …") nên
trigram khớp quá nhiều dòng. `tsvector` hiểu cấu trúc từ, nên lọc chính xác.

Cài đặt: cột **sinh sẵn** `search_tsv` (`GENERATED ALWAYS AS … STORED`) — PostgreSQL tự cập nhật khi
`search_text` đổi, nên mã nghiệp vụ hiện tại **không phải sửa** và **không thể quên** cập nhật.

**Có đường dự phòng:** nếu CSDL chưa chạy 0053 (cột chưa có), mã tự phát hiện và quay về `LIKE`.
Hệ thống không bao giờ hỏng vì lý do này.

### 2.4 Nhật ký kiểm toán — vá đúng chỗ thiếu, không tạo bảng trùng

Ban đầu tôi định tạo bảng `asset_audit_log` riêng. **Đã bỏ** sau khi phát hiện hệ thống đã có
`audit_logs` dùng chung — tạo bảng riêng là dữ liệu trùng lặp và hai nguồn sự thật lệch nhau, đúng
thứ cần tránh.

Thay vào đó:
- `AssetAuditService` ghi **giá trị trước/sau + danh sách trường thay đổi** vào `audit_logs` — đúng
  phần mà interceptor toàn cục đang bỏ trống.
- Thêm trigger chặn `UPDATE`/`DELETE` trên `audit_logs` → kể cả script sửa tay cũng không xoá được
  dấu vết. Áp cho bảng dùng chung nên **bảo vệ toàn hệ thống**.
- Thêm 3 chỉ mục cho truy vấn kiểm toán hay dùng.

### 2.5 Chỉ mục hiệu năng bổ sung

`assets(created_at DESC)`, `assets(custodian_id)`, `assets(warranty_until)`,
`asset_transactions(approved_at DESC)`, `asset_events(event_type, created_at DESC)`,
`audit_logs(module, entity, entity_id, created_at DESC)`, `audit_logs(user_id, created_at DESC)`.

Tất cả dùng chỉ mục **một phần** (`WHERE … IS NOT NULL`) để không phình dung lượng.

### 2.6 Property test — 9 bất biến

Tệp `backend/test/asset-integrity-property.test.ts`. Chạy trên **PostgreSQL thật** với **đúng
migration thật**, không phải mô phỏng.

Nội dung: luỹ kế ≤ nguyên giá (35 tổ hợp biên), trường số (15 trường hợp), thứ tự ngày (27 tổ hợp),
xoá mềm (7 trạng thái), mã duy nhất (3 biến thể hoa/thường), cha của chính mình, `row_version`,
nhật ký chỉ-ghi-thêm, cộng dồn khấu hao.

**Kết quả: 9/9 đạt.**

Bật bằng biến môi trường:
```
ASSET_TEST_DB="postgresql://postgres@127.0.0.1:5432/qlbs_test" npm test
```
Không đặt biến → test **tự bỏ qua kèm lý do rõ ràng**, không làm đỏ bộ test của người khác.

## 3. Kiểm thử

| Hạng mục | Kết quả |
|---|---|
| Property test tài sản (PostgreSQL thật) | **9/9 đạt** |
| Toàn bộ test không dùng PGlite (124 test) | **124/124 đạt** |
| `nest build` (biên dịch toàn dự án) | **Thành công** |
| Migration chạy lại 3 lần trên 100.000 tài sản | **Không lỗi, không nhân đôi dữ liệu** |
| 48 trường hợp thử ràng buộc | **48/48 đúng** |

### Về 31 test dùng PGlite không chạy được trong môi trường này

Sandbox chỉ có ~1 GB RAM; PGlite (PostgreSQL biên dịch sang WebAssembly) cần nhiều hơn và bị hệ điều
hành kill (`SIGKILL`). **Đã xác minh đây không phải lỗi do thay đổi của tôi**: tạm bỏ toàn bộ thay đổi
trong `assets.service.ts`, `schema/assets.ts`, `assets.module.ts` rồi chạy lại — vẫn `SIGKILL` y hệt.
Các test này cần chạy trên VPS hoặc máy có ≥ 2 GB RAM.

## 4. Việc chưa làm (nói rõ để không ai tưởng đã xong)

| Việc | Vì sao chưa làm |
|---|---|
| **Giao diện hiển thị/khôi phục khi gặp lỗi 409** | Đã có API trả 409 kèm thông báo, nhưng form sửa tài sản chưa bắt mã lỗi này để hiện hộp thoại "tải lại và nhập lại". Cần sửa `tai-san/[id]/page.tsx`. **Đây là việc tiếp theo nên làm ngay.** |
| **`request_key` chống trùng lệnh** | Đã thêm cột + chỉ mục unique, nhưng `AssetTransactionsService.create` chưa dùng để trả lại kết quả cũ khi bấm hai lần. |
| **Tối ưu dung lượng backup** | Chưa làm — cần scripts riêng và thời gian đo trên dữ liệu thật. |
| **Tách 5 tệp lớn nhất** | Chưa làm — rủi ro cao, cần làm riêng từng tệp có test đi kèm. |
| **Nén Nginx cho toàn hệ thống** | Đã có trong `deploy/nginx/qlbs.conf.example` từ lần trước; cần chép vào `/etc/nginx` trên VPS. |

## 5. Rủi ro khi triển khai

- Migration `0053` tạo **cột sinh sẵn** `search_tsv` trên bảng đang có 5.002 dòng → PostgreSQL phải
  tính lại toàn bảng một lần, **khoảng vài giây**. Bảng bị khoá ghi trong lúc đó. Nên chạy ngoài giờ.
- Nếu `pg_trgm` không có sẵn, migration **tự bỏ qua** phần trigram và chỉ cảnh báo — không chặn deploy.
- Ràng buộc mới **có thể chặn dữ liệu cũ nếu dữ liệu đó vốn đã sai** (ví dụ có tài sản luỹ kế >
  nguyên giá từ trước). Trước khi chạy, nên kiểm tra:
  ```sql
  select count(*) from assets where accumulated_depreciation > original_cost;
  select count(*) from assets where original_cost < 0;
  ```
  Nếu > 0, cần xử lý dữ liệu đó trước, hoặc tôi sẽ đổi ràng buộc thành `NOT VALID` để bỏ qua bản ghi cũ.

## 6. Cập nhật VPS

```
cd /opt/qlbs && sudo bash deploy/update.sh
```
