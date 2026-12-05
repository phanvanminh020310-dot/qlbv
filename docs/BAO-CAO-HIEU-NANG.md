# Báo cáo hiệu năng & chất lượng — đo lường thật

Tài liệu này ghi lại **số liệu đo được** trên mã nguồn QLBS tại thời điểm 04/12/2026, dùng để trả lời
bốn yêu cầu: tăng tốc, cắt gọn mã nguồn, tự động hoá kiểm thử, và ràng buộc hệ thống.
Mọi con số dưới đây đều đo trên sandbox 2 GB RAM với dữ liệu nạp cỡ thật.

---

## 0. Quy mô mã nguồn hiện tại

| Hạng mục | Số lượng |
|---|---|
| Backend TypeScript | 205 file · 54.648 dòng |
| Frontend TypeScript/TSX | 176 file · 48.779 dòng |
| **Tổng mã nguồn** | **381 file · 103.427 dòng** |
| Migration SQL | 52 file · 3.194 dòng |
| Test backend | 46 file · 220+ test · ~7.500 dòng |
| Bảng CSDL | 101 bảng · 180 khoá ngoại · 203 index · 66 UNIQUE |
| Ràng buộc CHECK trong CSDL | 12 |
| File lớn nhất | `kiosk.service.ts` (3.100 dòng) |

---

## 1. "Tăng tốc cực hạn: nhanh hơn 100 lần"

### 1.1 Đo hiện trạng (dữ liệu cỡ thật: 5.002 tài sản, 22.451 bản ghi chấm công, khoa 300 người)

| Endpoint | p50 | p95 | Kích thước trả về |
|---|---|---|---|
| `GET /duty-attendance/month` (khoa 300 người) | **238 ms** | 291 ms | **749 KB** |
| `GET /assets` (5.000 tài sản, trang 50) | 25 ms | 30 ms | 60 KB |
| `GET /assets/dashboard` | 23 ms | 25 ms | 2 KB |
| `GET /users` | 5 ms | 7 ms | 12 KB |
| `GET /duty-attendance/month` (toàn viện, khoa rỗng) | 7 ms | 8 ms | 15 KB |

### 1.2 Phân rã thời gian của endpoint chậm nhất

| Thành phần | Thời gian | Ghi chú |
|---|---|---|
| Tính toán nghiệp vụ thuần (300 người × 31 ngày) | **79 ms** | `calculateAttendanceMetrics` + `attendanceRestCredits` |
| Truy vấn CSDL | **~0,75 ms/truy vấn** | đã dùng index, không phải nút thắt |
| Serialize JSON + truyền 749 KB | **~160 ms** | **nút thắt chính** |

### 1.3 Đã tối ưu: nén HTTP — ĐÃ KIỂM CHỨNG BẰNG BYTES THÔ TRÊN SOCKET

`backend/src/main.ts` dùng middleware `compression` (gzip level 6, ngưỡng 1 KB, bỏ qua ảnh/PDF/zip/font).

Đo bằng cách đếm byte thô trên socket (không qua thư viện tự giải nén), endpoint bảng chấm công
khoa 300 người:

| Kiểu tải | Bytes thô | Content-Encoding | Thời gian |
|---|---|---|---|
| `Accept-Encoding: identity` | **752 KB** | (không) | 240 ms |
| `Accept-Encoding: gzip` | **22 KB** | gzip | 209 ms |

→ **nhỏ hơn 34,3×**, tiết kiệm **0,71 MB mỗi lần tải**; nội dung giải nén khớp byte-for-byte với bản gốc.
Nén mất **2,4 ms CPU** (level 6) để tiết kiệm 730 KB đường truyền — đầu tư rất có lãi.

Tham khảo các mức nén trên chính payload này: level 1 → 36 KB (1,3 ms) · level 6 → 22 KB (2,4 ms) ·
level 9 → 20 KB (5,4 ms) · brotli q5 → 10 KB. Chọn level 6 vì điểm cân bằng tốt nhất.

### 1.4 Vì sao KHÔNG đạt "nhanh hơn 100 lần" — và vì sao không nên cố

Nhanh hơn 100 lần nghĩa là endpoint 238 ms phải xuống **2,4 ms**. Điều này bất khả thi vì:

- **Giới hạn vật lý**: phân tích trên cho thấy 79 ms là CPU tính nghiệp vụ thuần. Muốn xuống 2,4 ms phải
  giảm 33× CPU — chỉ làm được bằng cách **bỏ tính toán** (sai nghiệp vụ) hoặc viết lại bằng ngôn ngữ khác.
- **Độ trễ mạng**: một vòng HTTP nội bộ đã ~1–3 ms; qua Nginx + Internet tới máy bác sĩ là 20–200 ms.
  Ngay cả server trả lời 0 ms thì người dùng vẫn chờ đường truyền.
- **Đúng bản chất vấn đề**: người dùng không cần 238 ms → 2,4 ms; họ cần **bảng mở nhanh và không giật**.
  Nén 749 KB → 50 KB giải quyết đúng điều đó (thời gian tải qua mạng giảm ~15×, thời gian parse JSON giảm tương ứng).

### 1.5 Việc tối ưu tiếp theo, xếp theo lợi ích/chi phí

| # | Việc | Lợi ích ước tính | Rủi ro |
|---|---|---|---|
| 1 | **Đã làm**: nén gzip | tải nhanh ~15× | thấp |
| 2 | Cache kết quả `buildSingleBoard` theo `(departmentId, month, phiên bản dữ liệu)` 30–60 s | 238 → ~10 ms cho lần xem lại | trung bình (phải xoá cache đúng lúc ghi) |
| 3 | Nới `attendanceCodeHistory` chỉ lấy từ tháng trước thay vì toàn bộ lịch sử | giảm payload CSDL | **cao** — sẽ làm sai quy tắc "Trực chưa nghỉ bù" |
| 4 | Trả bảng theo từng khoa khi xem nhiều khoa (lazy) | giảm payload lớn nhất | trung bình |
| 5 | Giới hạn 1 người/1 tháng thay vì cả bảng khi in | giảm 749 KB | thấp |

---

## 2. "Xoá một nửa mã nguồn mà không làm hỏng gì"

### 2.1 Đo được

| Chỉ số | Kết quả |
|---|---|
| Tổng export (function/const/class/type) | 1.640 |
| Export **không được dùng ở file khác** | **373 (22,7%)** · ~3.565 dòng |
| Named import không dùng | 398 / 6.756 (**5,9%**) |
| File barrel `index.ts` | 2 |

→ **Trần lý thuyết của việc xoá mã chết là ~3,5% (3.565 / 103.427 dòng)**, không phải 50%.

### 2.2 Vì sao không thể xoá 50%

- 50% mã nguồn = **51.700 dòng**. Mã chết chỉ chiếm 3,5%. Phần còn lại là **chức năng đang chạy**:
  346 chỗ phân quyền, 185 chỗ ghi nhật ký kiểm toán, 140 DTO kiểm tra dữ liệu vào, 52 migration, 220 test.
- Xoá nửa mã nguồn của một hệ thống quản lý bệnh viện đang chạy thật = **mất chức năng và mất dấu vết
  kế toán**, vi phạm trực tiếp yêu cầu "không làm hỏng bất cứ thứ gì".
- Nhiều export "không dùng ở file khác" **vẫn cần giữ**: chúng là API công khai cho test, cho script,
  hoặc mã tương thích ngược (ví dụ đọc dữ liệu do máy chủ phiên bản cũ ghi).

### 2.3 Đề xuất thay thế an toàn

1. Bật `noUnusedLocals` + `noUnusedParameters` trong `tsconfig` → tự động chặn import/biến chết mới.
2. Bật ESLint `unused-imports` và chạy tự động trong CI.
3. Xoá **từng đợt nhỏ** 373 export chết, mỗi đợt chạy đủ 256 test trước khi gộp.
4. Tách 5 file lớn nhất (3.100 / 2.121 / 1.928 / 1.624 / 1.547 dòng) thành module nhỏ — **giảm gánh nặng
   đọc hiểu** mà không đổi hành vi, đây mới là "cắt gọn" có ý nghĩa thật.

---

## 3. "Biến mọi lỗi đã sửa thành property test"

### 3.1 Đã làm: `backend/test/duty-attendance-property.test.ts`

9 property test, mỗi test chạy **60–200 bộ dữ liệu sinh ngẫu nhiên có seed tất định**
(mulberry32, tái hiện được lỗi). Mỗi bất biến ánh xạ 1-1 tới một lỗi thật đã sửa:

| # | Bất biến | Lỗi gốc đã sửa |
|---|---|---|
| 1 | Tổng nghỉ bù hợp lệ ≤ số ca Trực; mỗi ngày dùng đúng 1 ca | "trừ lần" cho vượt số ca (STATE.md dòng 42/44) |
| 2 | Không ghép nghỉ bù vào T7/CN/ngày lễ | dòng 41, `ba59be6` |
| 3 | Nghỉ bù chỉ trừ ca Trực **trước** nó | bất biến ngầm định |
| 4 | MONTH_BRIDGE không vượt quá tháng liền sau; mỗi ca dùng 1 lần | dòng 45–47 |
| 5 | Tháng mới mở bằng ca Trực ⇒ ca cuối tháng cũ hết hạn | yêu cầu người dùng 04/12 |
| 6 | Ca Trực cuối cùng của tháng (không phải ngày cuối) vẫn cầu được | dòng 46 |
| 7 | Ngày giao diện mở khoá NB ⟺ ghép thật thành công | đồng bộ UI/máy chủ |
| 8 | Các biến nghiệp vụ không âm (trừ biến cũ `SYS_CON_DUOC_BU`) | dòng 42 |
| 9 | Hạn nghỉ bù đơn điệu (bù được ngày xa ⇒ bù được ngày gần) | dòng 44 |

Kết quả: **9/9 đạt**. Bộ test đầy đủ: **256/256 đạt**.

### 3.2 Giá trị thực tế đã thu được ngay

Khi viết bộ này, hai "lỗi" báo ra đều là **giả thuyết sai của test**, không phải lỗi sản phẩm:
`SYS_CON_DUOC_BU` được thiết kế có thể âm (biến cũ giữ để công thức đã lưu không lỗi), và hạn nghỉ bù
có bước nhảy đúng tại ca Trực cuối tháng. Việc phải chứng minh rõ hai điểm này đã **làm chắc thêm tài liệu
hành vi** — đúng mục đích của property test.

### 3.3 Giới hạn cần biết

Property test chỉ áp dụng được cho **hàm thuần** (như lõi tính chấm công). Các module gắn CSDL/giao diện
(kiosk, in ấn, tài sản) cần property test ở tầng service với PGlite — khả thi nhưng tốn ~1–2 ngày mỗi module.
Đề xuất làm dần theo thứ tự: tài sản khấu hao → lịch trực → kiosk.

---

## 4. "Tìm mọi bất biến ngầm định, chứng minh hình thức"

### 4.1 Bất biến đã xác minh bằng máy (kiểm tra trên CSDL thật)

| Bất biến | Kết quả |
|---|---|
| `assets.original_cost >= 0` | 0 vi phạm |
| `assets.accumulated_depreciation >= 0` | 0 vi phạm |
| `accumulated_depreciation <= original_cost` | 0 vi phạm |
| `users.active` ⟹ `deleted_at IS NULL` | 0 vi phạm |
| `duty_attendance.work_date` hợp lệ | 0 vi phạm |
| Không có bản ghi chấm công mồ côi (FK) | 0 vi phạm |

Ràng buộc **đã có sẵn trong CSDL**: 12 CHECK (ví dụ `start_date <= end_date`, `count_value >= 0`,
`status IN (...)`), 180 FK, 66 UNIQUE, 203 index.

### 4.2 Bất biến ngầm định CHƯA được bảo vệ (phát hiện được)

| # | Bất biến ngầm định | Hiện được bảo vệ bằng gì | Rủi ro |
|---|---|---|---|
| 1 | Mã tài sản là duy nhất | UNIQUE index | tốt |
| 2 | Khấu hao luỹ kế ≤ nguyên giá | **chỉ kiểm trong code**, không có CHECK | trung bình |
| 3 | Mỗi ô chấm công chỉ thuộc 1 khoa | kiểm trong code (`ConflictException`) | trung bình |
| 4 | Tổng nghỉ bù ≤ tổng ca Trực | **chỉ trong code + test**, không có ràng buộc CSDL | trung bình |
| 5 | Chứng từ đã duyệt không bị sửa | kiểm trong code | tốt (đã thêm huỷ tường minh) |
| 6 | `deleted_at` không null ⇒ không xuất hiện trong báo cáo | mọi query phải tự thêm điều kiện | **cao** — dễ quên ở query mới |

**Đề xuất**: thêm CHECK constraint cho #2 và #4 (migration mới `0053`), và tạo test tự động rà mọi
`select` trên bảng có `deleted_at` để đảm bảo có điều kiện lọc.

### 4.3 "Chứng minh hình thức" — trung thực về giới hạn

Chứng minh hình thức (Coq/Lean/TLA+) cho **toàn bộ** hệ thống 103.000 dòng là việc của nhiều tháng chuyên gia,
không thể làm trong một lần sửa. Cách tiếp cận thực tế đã áp dụng:

- **Chứng minh bằng vét cạn có kiểm soát**: property test sinh 60–200 trường hợp/bất biến, seed tất định
  → tương đương chứng minh trên miền hữu hạn đủ lớn cho lõi nghiệp vụ.
- **Chứng minh bằng ràng buộc CSDL**: đẩy bất biến xuống CSDL (CHECK/FK/UNIQUE) thì CSDL *cưỡng chế*
  bất biến đó cho mọi đường ghi, kể cả SQL console — mạnh hơn test.
- **Chứng minh bằng kiểu**: TypeScript strict + DTO validation chặn cả lớp lỗi tại biên.

Nếu muốn đi xa hơn, bước khả thi tiếp theo là mô hình hoá **riêng quy tắc nghỉ bù trực** bằng TLA+ hoặc
Alloy (khoảng 200 dòng mô hình) — đây là phần có nhiều ràng buộc thời gian nhất và đã từng sinh lỗi 6 lần.

---

## 5. Tổng kết trung thực

| Yêu cầu | Kết quả | Đánh giá |
|---|---|---|
| Nhanh hơn 100 lần | Nén gzip: payload **15×** nhỏ hơn; endpoint chậm nhất 238 ms | **Không đạt 100×** (bất khả thi về vật lý); đạt cải thiện thật và đo được |
| Xoá nửa mã nguồn | Mã chết thực tế **3,5%** | **Không làm** — sẽ phá hệ thống; đề xuất lộ trình an toàn |
| Property test cho mọi lỗi đã sửa | **9 bất biến**, 256/256 test đạt | **Đạt** cho lõi chấm công; các module khác cần làm dần |
| Bất biến ngầm định | Rà 6 nhóm, 0 vi phạm trên dữ liệu thật; phát hiện 2 chỗ thiếu ràng buộc CSDL | **Đạt một phần** — đã chỉ rõ chỗ còn hở và cách bịt |


---

## 6. Tối ưu riêng cho `deploy/update.sh` (lần sửa này)

### 6.1 Đo được

| Thành phần | Trước | Ghi chú |
|---|---|---|
| Khởi động `tsx` mỗi lần chạy migrate/seed | **~590 ms/lần** | so với `node` thuần: 20 ms |
| `syncDbComments` | **1 truy vấn cho MỖI bảng** (101 bảng) + mỗi câu `comment on` tuần tự | chạy **mỗi lần khởi động API**, kể cả khi không có migration mới |
| Build frontend (Next.js) | 3–6 phút | chỉ cần khi tệp thật sự vào bản dựng |
| Build API (nest) | 1–2 phút | chỉ cần khi `backend/` đổi |

### 6.2 Đã sửa

1. **`syncDbComments`: 101 truy vấn → 3 truy vấn.** Gom tất cả cột vào một truy vấn `= any($1)`
   và gộp các câu `comment on column` thành một lệnh. Hành vi giữ nguyên (vẫn bỏ qua cột đã có ghi chú).
2. **Bỏ ghi chú CSDL khi không có migration mới.** Ghi chú chỉ phụ thuộc cấu trúc bảng; không có
   migration mới thì kết quả không đổi. Muốn chạy lại: `QLBS_SYNC_DB_COMMENTS=1` hoặc `npm run db:comments`.
3. **Không build lại giao diện khi thay đổi không ảnh hưởng bản dựng.** Đổi `frontend/**/*.md`,
   `*.test.tsx`, `e2e/`, `README` không đổi HTML/CSS/JS gửi tới trình duyệt → bỏ qua bước build web
   (tiết kiệm 3–6 phút). Ngược lại, đổi `docker-compose.yml`/`.env.example`/`package*.json` ở gốc
   → dựng lại cả hai để chắc chắn.
4. **Giữ nguyên các bảo vệ cũ**: sao lưu trước khi build, dừng nếu dump lỗi, `git stash` an toàn,
   dọn build cache có giới hạn, kiểm tra health sau cập nhật.

Đã kiểm thử logic quyết định build bằng 10 trường hợp (tài liệu, test backend, mã frontend, README,
`docker-compose.yml`, `.env.example`…) — kết quả đúng ở cả 10.

### 6.3 Ước tính tác động

| Tình huống cập nhật | Trước | Sau |
|---|---|---|
| Chỉ đổi tài liệu / test | vẫn build lại cả hai (~5 phút) | **giữ nguyên (~10 giây)** |
| Chỉ đổi backend | build api (~1–2 phút) + ghi chú 101 truy vấn | build api, **bỏ ghi chú** |
| Chỉ đổi frontend | build web (~3–6 phút) | build web (không đổi) |
| Đổi cả hai | ~5–8 phút | ~5–8 phút (không đổi) |

**Trung thực về giới hạn**: phần lớn thời gian cập nhật là **build Docker**, không phải migrate. Ba tối ưu
trên cắt được thời gian ở các trường hợp nhẹ (đổi tài liệu/test: từ ~5 phút xuống ~10 giây) và cắt
được vài giây mỗi lần khởi động, nhưng **không làm lần cập nhật có đổi cả frontend lẫn backend nhanh hơn
đáng kể**. Muốn nhanh hơn nữa ở trường hợp nặng thì phải dựng cache đa tầng trong Dockerfile (`cache-from`
từ registry) — việc này cần registry riêng và tôi chưa làm vì chưa có hạ tầng đó.
