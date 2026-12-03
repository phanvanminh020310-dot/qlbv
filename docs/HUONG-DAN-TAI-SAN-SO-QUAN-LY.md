# Quản lý tài sản theo "Sổ quản lý" — hướng dẫn tổ chức dữ liệu và vận hành

Tài liệu này áp dụng từ migration `0051_so_quan_ly_tai_san`. Nó thay cho tính năng cũ "Sổ CNTT – nhập DS máy", đã bỏ.

## 1. Mô hình

Toàn bộ tài sản nằm trong **một phân hệ**, chia thành nhiều **sổ quản lý**. Mỗi sổ có những phần riêng sau:

| Thuộc tính của sổ | Ý nghĩa |
|---|---|
| Mã sổ, tiền tố mã | Ví dụ CNTT → mã tài sản `CNTT-MT-000123`; DUOC_TB → `DTB-…` |
| Khoa/ban quản lý | Ban CNTT, Khoa Dược trang bị… |
| Trường riêng | CNTT có RAM, ổ cứng, IP, MAC, bản quyền… Dược-TB có phân loại trang bị, số lý lịch máy, quyết định cấp phát, đơn vị kiểm định… |
| Trường ẩn | Sổ CNTT ẩn số lưu hành, phân loại TBYT, kiểm định. Sổ Dược-TB hiển thị các trường này. |
| Loại chứng từ dùng được | Ví dụ niêm cất / mở niêm cất chỉ dùng cho trang bị |
| Thành viên | QUẢN LÝ (lập chứng từ), DUYỆT (duyệt chứng từ), XEM |

Các sổ dùng chung lõi: hồ sơ tài sản, chứng từ, kiểm kê, tem QR, báo cáo và mẫu in. Mọi danh sách, báo cáo, lịch bảo trì, in tem và đợt kiểm kê đều lọc được theo sổ.

Ba sổ tạo sẵn:
- **CHUNG** (mã `TS-`);
- **CNTT** (mã `CNTT-`);
- **DUOC_TB**, cho trang bị do Khoa Dược quản lý (mã `DTB-`). Sổ này theo quy định trang bị quân y (cấp chất lượng 1–5, lý lịch máy, niêm cất, điều động theo lệnh cấp trên) và theo quy định TBYT dân sự (phân loại A–D, số lưu hành, kiểm định / hiệu chuẩn).

Bạn có thể thêm sổ mới (Hậu cần, Doanh trại…) và sửa trường ở **Tài sản → Sổ quản lý**. Không cần sửa mã nguồn.

**Mã tài sản** do hệ thống sinh, là duy nhất và không bao giờ đổi. Mã này được in lên tem QR. **Tên máy BV** (A1_01…) là một trường riêng, đổi được khi máy chuyển khoa.

## 2. Tệp "2026 - Trang thiet bi CNTT moi.xlsm": mỗi sheet dùng vào việc gì

| Sheet | Nội dung | Cách dùng trong phần mềm |
|---|---|---|
| **DMMay** | Danh mục chủng loại máy (Mã loại C001, AP002…; tên; nhóm; đơn giá) | Đưa vào **Danh mục → Mẫu máy / chủng loại**. Khi nhập thiết bị, chỉ cần ghi mã mẫu máy; tên, loại và đơn giá tự lấy theo mẫu. |
| **DSMay** | Danh sách từng thiết bị: khoa, vị trí, tên máy BV, cấu hình, serial, nguồn cấp, ngày lắp, tình trạng, khối kiểm kê | Mỗi dòng thành **một hồ sơ tài sản** (sheet "Thiết bị" của mẫu chuẩn) |
| **KK_THTB, KK240101** | Bảng tổng hợp kiểm kê theo khoa / theo nhóm (phụ lục 1.18) | **Không nhập.** Phần mềm tự lập bảng này từ đợt kiểm kê (**Kiểm kê → In biên bản**), kèm chữ ký Tổ kiểm kê / Chủ tịch HĐKK |
| **Trang bi BQP** | Máy do BQP cấp, mỗi serial một dòng (hãng, xuất xứ, năm SX) | Bổ sung hãng / nước / năm SX vào thiết bị cùng serial. Nguồn cấp ghi là "BQP cấp". |
| **KK_PM** | Phần mềm, bản quyền | Nếu muốn theo dõi: tạo loại "Phần mềm" (phân loại *TSCĐ vô hình*), ghi số bản quyền và hạn bản quyền vào các trường của sổ CNTT |
| **KK_TL MMT** | Đường truyền mạng (Viettel, VNPT, mạng QS…) | Là dịch vụ, không phải tài sản. Thiết bị mạng (switch, router, firewall) đã nằm trong DSMay. |
| **dskhoa** | Danh sách khoa | **Không nhập.** Khoa đã khai báo trong phần mềm; khi nhập chỉ đối chiếu theo mã khoa. |
| **DS thanh ly** | Hàng đã đề nghị thanh lý | Không nhập làm tài sản đang dùng. Các đợt thanh lý về sau lập bằng chứng từ *Đề nghị thanh lý → Thanh lý*. |

### Ánh xạ cột DSMay → sheet "Thiết bị"

| DSMay | Mẫu chuẩn |
|---|---|
| Mã Nhóm | Mã mẫu máy |
| Khoa | Khoa/phòng sử dụng (mã khoa) |
| Vị trí cụ thể | Vị trí. Vị trí chưa có sẽ được tự tạo và gắn vào khoa. |
| Loại máy | Loại tài sản |
| Tên máy BV | Tên máy BV (hostname) |
| Thông số nhà SX | Thông số kỹ thuật |
| RAM / Drive / Màn hình | RAM / Ổ cứng / Màn hình |
| Đơn giá | Nguyên giá (1 chiếc) |
| Nguồn cấp | Nguồn cấp. Danh sách: Đấu thầu, Chỉ định thầu, Mua lẻ, BQP cấp, QK7 cấp, QĐ34 cấp, Cho tặng. |
| Nguồn kinh phí | Nguồn vốn: Trên cấp → NSNN; BV tự cân đối → QPTSN; Tài trợ → VIEN_TRO |
| Serial / Model | Số serial / Model |
| Cơ quan Quản lý | Cơ quan quản lý. "Dược Quản lý" → **Sổ quản lý = DUOC_TB**. |
| Ngày Lắp máy | Ngày ghi tăng, Ngày đưa vào sử dụng |
| Tình Trạng | Trạng thái: Lắp mới / Thay thế / Nâng cấp / Chuyển khoa → Đang sử dụng; Thu hồi → Trong kho; Sửa chữa → Đang sửa chữa |
| Phân cấp chất lượng 1–5 | Phân cấp chất lượng |
| Số lượng thực tế > 1 | Số lượng, kèm Cách theo dõi = **Từng chiếc**: mỗi chiếc một mã, một tem. Cáp, vật tư dùng **Theo lô**. |

## 3. Cách nhanh nhất để đưa thiết bị đang dùng vào phần mềm

1. Vào **Tài sản → Sổ quản lý → Mẫu Excel** của sổ CNTT. Tệp tải về đã có danh mục loại, mẫu máy, khoa và vị trí của hệ thống.
2. Nếu dùng tệp chuyển đổi sẵn `DSMay-chuyen-doi-mau-chuan.xlsx`, tệp này đã có:
   - 15 loại tài sản dùng chung, toàn bộ DMMay ở sheet Mẫu máy;
   - các dòng thiết bị đã ánh xạ theo bảng trên;
   - sheet **"Cần xác minh"** cho những dòng có số lượng kiểm kê thực tế = 0, serial trùng hoặc mã mẫu máy không có. Phần mềm không đọc sheet này. Sau khi xác minh, chép dòng sang sheet "Thiết bị".
3. Vào **Danh sách tài sản → Nhập Excel**. Để trống ô sổ, vì tệp đã có cột "Sổ quản lý". Bấm **Chạy thử**: phần mềm báo lỗi đến từng dòng và từng ô (khoa không có, serial trùng…). Sửa tệp rồi chạy thử lại cho đến khi hết lỗi.
4. Bấm **Ghi**. Lần ghi là trọn vẹn: có lỗi thì không ghi gì cả.
5. Nhập lại để bổ sung hoặc sửa: bật **"Cập nhật tài sản đã có"**. Phần mềm nhận ra máy theo mã, theo serial, hoặc theo Tên máy BV nếu tên đó là duy nhất trong sổ, nên không tạo trùng.
6. Vào **In tem**, lọc theo sổ CNTT rồi in tem QR và dán lên máy.

## 4. Vận hành sau khi có dữ liệu

Mọi biến động đều lập **chứng từ**, theo quy trình *Lập → Chờ duyệt → Duyệt*. Khi duyệt, hồ sơ tài sản tự cập nhật và có lịch sử, kèm biên bản in.

- **Luân chuyển:** cấp phát, điều chuyển (khi chuyển khoa, sửa Tên máy BV ngay trên hồ sơ), thu hồi.
- **Kỹ thuật:** báo hỏng → sửa chữa → hoàn thành sửa; bảo dưỡng; kiểm định; **nâng cấp** (ghi lại RAM / ổ cứng mới).
- **Trang bị (sổ Dược-TB):** niêm cất / mở niêm cất; điều động theo quyết định cấp trên (ghi vào ô Số quyết định).
- **Ghi giảm:** đề nghị thanh lý → thanh lý; báo mất.
- **Kiểm kê:** khi lập đợt, chọn sổ, khoa và loại. Quét QR bằng điện thoại. Phần mềm tự in biên bản và bảng tổng hợp theo phân cấp chất lượng.

Một chứng từ chỉ gồm tài sản của **một sổ**. Người duyệt là thành viên có vai trò DUYỆT của sổ đó.
