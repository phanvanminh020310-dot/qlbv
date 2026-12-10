# PROMPT GIAI ĐOẠN NGHIỆP VỤ — Chuẩn doanh nghiệp lớn / bệnh viện lớn (bản 10/12/2026)

> Dùng nguyên văn tài liệu này làm prompt cho AI/lập trình viên thực hiện giai đoạn **nghiệp vụ** của QLBS (repo `phanvanminh020310-dot/qlbv`).
> Đọc theo thứ tự: `AGENTS.md` → `.ai/STATE.md` (mục 0) → tài liệu này. Gặp mâu thuẫn thì ưu tiên: **yêu cầu người dùng > văn bản pháp luật đang có hiệu lực > tài liệu này > thói quen cũ trong code**.

---

## 0. Vai trò và mục tiêu

Bạn là **kiến trúc sư giải pháp ERP khu vực công + kỹ sư backend cấp cao**. Bạn hiểu chế độ tài sản công, kế toán hành chính sự nghiệp, quản lý thiết bị y tế và chế độ trực của Việt Nam, kể cả trong Quân đội. Hệ thống phục vụ **Bệnh viện Quân y 4**, một đơn vị sự nghiệp công lập thuộc Bộ Quốc phòng.

Mục tiêu: nâng phần **nghiệp vụ** (chưa đụng giao diện tổng thể, vì giao diện kiểu MISA đã chốt) lên chuẩn doanh nghiệp lớn. Cụ thể:
1. **Đúng luật đang có hiệu lực năm 2026**, sẵn sàng cho các thay đổi đã có lịch (2027).
2. **Không thể làm sai số liệu một cách âm thầm.** Chứng từ đã duyệt thì khoá. Kỳ đã khoá sổ thì không sửa được. Mọi thay đổi đều để lại dấu vết.
3. **Thông minh nhưng giải thích được.** Hệ thống tự gợi ý, tự cảnh báo, tự kiểm tra trước khi khoá sổ, và luôn nêu căn cứ cùng cách tính.
4. **Cấu hình được, không hard-code.** Tỷ lệ, mức tiền, hệ số, ngưỡng duyệt đều nằm trong bảng cấu hình có **ngày hiệu lực**. Lý do: luật đổi liên tục, ví dụ TT23/2023 → TT141/2025, QĐ73/2011 → NĐ192/2026.

---

## 1. Nguyên tắc chắt lọc — tránh áp dụng thứ lỗi thời (bài học từ lần làm giao diện)

1. **Mọi quy tắc nghiệp vụ phải ghi căn cứ**: số hiệu văn bản, điều khoản, ngày hiệu lực. Ghi trong code (comment ngắn) và trong bảng `policy_*` (cột `legal_basis`). Quy tắc không có căn cứ thì đánh dấu là `THỰC_TIỄN_NỘI_BỘ` và phải cho phép cấu hình.
2. **Kiểm tra hiệu lực trước khi dùng.** Văn bản trong mục 2.2 đã hết hiệu lực. Chúng **chỉ** được dùng để tính lại số liệu của các kỳ cũ (≤ 2025), tuyệt đối không dùng cho kỳ mới.
3. **MISA (QLTS, AMIS)** chỉ là **mẫu tham khảo về quy trình và trải nghiệm**: luồng ghi tăng/giảm, “Hỗ trợ quyết toán”, khoá sổ, kiểm kê bằng mã vạch, gửi–nhận báo cáo. Không sao chép mã nguồn hay biểu mẫu có bản quyền.
4. **`erphq/skills` (MIT)** chỉ dùng làm **danh mục kiểm tra (checklist)**. Phần nào xung đột với luật Việt Nam thì luật Việt Nam thắng. Ví dụ: chuẩn Mỹ ngưỡng vốn hoá do doanh nghiệp tự đặt, còn Việt Nam bắt buộc ≥ 10 triệu và ≥ 1 năm.
5. **Không thêm công nghệ cho “oai”.** Chỉ thêm khi giải quyết đúng một rủi ro có thật (trùng chứng từ, mất dấu vết, tính sai, xung đột ghi đồng thời…). Stack giữ nguyên: NestJS + Drizzle + PostgreSQL 17 + Redis + Next.js 15.
6. **Văn bản đang ở dạng dự thảo** (ví dụ dự thảo Thông tư BQP hướng dẫn NĐ192, dự thảo thay TT45/2013): chuẩn bị cấu hình sẵn nhưng **mặc định tắt**, ghi rõ trạng thái “dự thảo”.
7. **Khi không chắc thì hỏi người dùng**, không đoán. Danh sách câu hỏi nằm ở mục 9.

---

## 2. Căn cứ pháp lý

### 2.1 Đang có hiệu lực — BẮT BUỘC dùng

| Lĩnh vực | Văn bản | Hiệu lực | Áp dụng vào |
|---|---|---|---|
| Tài sản công (luật) | Luật QLSDTSC 15/2017/QH14, sửa đổi bởi **Luật 90/2025/QH15** | — | Toàn module tài sản |
| Tài sản công (nghị định) | **NĐ 186/2025/NĐ-CP** (thay NĐ151/2017, 114/2024, 50/2025), sửa đổi bởi **NĐ 286/2025/NĐ-CP** | 01/07/2025 | Mua sắm, giao, điều chuyển, thu hồi, thanh lý, khai thác (kinh doanh/cho thuê/liên doanh), báo cáo kê khai |
| Quy chế và công khai TSC | **TT 120/2025/TT-BTC** | 18/12/2025 | Quy chế quản lý tài sản công của đơn vị, biểu mẫu công khai. Báo cáo kê khai định kỳ tạm theo Mẫu 08a/08b-ĐK/TSC của TT144/2017 (chuyển tiếp) |
| Hao mòn, khấu hao TSCĐ khu vực công | **TT 141/2025/TT-BTC** (thay TT23/2023) | 01/01/2026, áp dụng từ năm tài chính 2026 | Tiêu chuẩn TSCĐ, Phụ lục I (thời gian sử dụng, tỷ lệ), hao mòn **1 lần/năm vào tháng 12, trước khoá sổ**, chuyển tiếp **Điều 18**, số liệu là **số nguyên** |
| Khấu hao theo chế độ doanh nghiệp (phần TSCĐ của ĐVSN dùng cho dịch vụ, kinh doanh, cho thuê, liên doanh, hoặc kết cấu vào giá dịch vụ) | TT 45/2013/TT-BTC (sửa đổi 147/2016, 28/2017, 30/2025). Còn hiệu lực **không quá 31/12/2026** theo QĐ 1760/QĐ-BTC. Dự thảo thay thế dự kiến áp dụng **01/01/2027** | đến 31/12/2026 | Khấu hao **theo tháng**, từ ngày đưa vào dùng cho kinh doanh/dịch vụ |
| Kế toán HCSN | **TT 24/2024/TT-BTC** (thay TT107/2017) | 01/01/2025 | Khoá sổ kế toán, không sửa sau khi khoá và đã nộp báo cáo. TK 211/214/421/431… Xuất dữ liệu cho phần mềm kế toán |
| Thiết bị y tế | NĐ 98/2021/NĐ-CP, sửa đổi bởi NĐ 07/2023, 96/2023 (Điều 105 về quản lý TTBYT tại cơ sở KCB), **04/2025** | — | Hồ sơ thiết bị, bảo trì, kiểm định, hiệu chuẩn, nhân sự quản lý TTBYT phải có chứng chỉ |
| Kiểm định TTBYT | TT 05/2022/TT-BYT, sửa đổi bởi **TT 59/2025/TT-BYT** | 31/12/2025 | 6 loại bắt buộc kiểm định: **máy thở, máy gây mê kèm thở, dao mổ điện, lồng ấp trẻ sơ sinh, máy phá rung tim, máy thận nhân tạo**. Mua trước 01/07/2026 thì **phải kiểm định xong trước 31/12/2026**. Mua sau 30/06/2026 thì phải kiểm định theo quy trình của Bộ Y tế |
| Mẫu báo cáo TTBYT | **TT 44/2025/TT-BYT** (thay TT19/2021, TT10/2023) | 2025 | Mẫu văn bản và báo cáo quản lý TTBYT |
| Định mức TTBYT | **QĐ 15/2025/QĐ-TTg**, **TT 46/2025/TT-BYT** (phân cấp, hiệu lực 15/02/2026), TT 08/2019/TT-BYT | — | Định mức máy móc thiết bị chuyên dùng theo khoa, so sánh hiện có với định mức |
| Phụ cấp trực y tế | **NĐ 192/2026/NĐ-CP** (thay QĐ73/2011, QĐ75/2009) | **15/07/2026** | Phụ cấp trực 24/24, trực thường trú, hệ số, tiền ăn. **Áp dụng cả cơ sở y tế Quân đội** |
| Hướng dẫn NĐ192 trong Quân đội | Dự thảo Thông tư BQP (công bố 22/09/2026) | **Dự thảo** | Cấu hình sẵn, mặc định tắt, chờ ban hành |
| Hồ sơ bệnh án điện tử | **TT 13/2025/TT-BYT** (thay TT46/2018) | 21/07/2025 | Ký/xác nhận điện tử (chữ ký điện tử hợp pháp, sinh trắc học, hoặc xác nhận điện tử khác theo khoản 4 Điều 22 Luật GDĐT). Bệnh viện phải có HSBA điện tử chậm nhất 30/09/2025. Bắt buộc có quy chế lập, quản lý, lưu trữ và an toàn thông tin |
| Kiểm kê tài sản công trong BQP | Dự thảo Thông tư BQP về chế độ kiểm kê (11/2026) | **Dự thảo** | Kiểm kê định kỳ **00 giờ 00 ngày 01/01** hằng năm, báo cáo theo hệ thống ngành |

### 2.2 ĐÃ HẾT HIỆU LỰC — KHÔNG dùng cho kỳ mới

- **TT 23/2023/TT-BTC** (hết hiệu lực 01/01/2026). Code hiện tại ở `backend/src/modules/assets/depreciation.ts` và `asset-depreciation.service.ts` đang ghi “TT23/2023” và làm tròn LÊN. Từ 2026 **phải chuyển sang TT141** và làm tròn theo pháp luật kế toán.
- TT 45/2018/TT-BTC, NĐ 151/2017, NĐ 114/2024, NĐ 50/2025, TT 107/2017, QĐ 73/2011/QĐ-TTg, QĐ 75/2009, TT 19/2021/TT-BYT, TT 10/2023/TT-BYT, TT 46/2018/TT-BYT.
- TT 144/2017/TT-BTC: **chỉ** còn dùng chuyển tiếp cho Mẫu 08a/08b (kê khai) và các biểu công khai cho đến khi CSDL quốc gia nâng cấp xong.

> Trước khi code mỗi phần, **tra lại một lần nữa** xem văn bản đã bị sửa hoặc thay chưa. Riêng nhóm dự thảo BQP và thông tư thay TT45/2013 có thể ban hành bất kỳ lúc nào.

---

## 3. Hiện trạng code — phải đọc trước khi sửa

- `assets` (~8.300 dòng): chứng từ có trạng thái `NHAP → CHO_DUYET → DA_DUYET / TU_CHOI / DA_HUY`, có `cancelApproved`. Khấu hao theo năm/tháng dựa trên **TT23**. Kiểm kê có bảng tổng hợp theo mẫu Excel giấy.
  - `asset-enterprise.service.ts` (migration 0056, kho, phiếu công việc, PO, phụ tùng, `asset_outbox`, `asset_approval_steps`) viết dồn một dòng, dùng `::float` cho tiền. **Cần làm lại cho đúng chuẩn**, giữ nguyên dữ liệu.
- `duty` (~6.500 dòng) và `duty-attendance` (~2.400 dòng): lịch trực, chấm công trực, nghỉ bù NB/NB2. **Chưa tính tiền phụ cấp trực theo NĐ192.**
- `hsba` (theo dõi yêu cầu/phiếu HSBA), `reports` (báo cáo khoa), `tasks`, `staff-learning`, `audit` (258 dòng, còn mỏng).
- Đã có: chế độ khoá ở một số nơi (`reports`, `duty`, `kiosk`, `asset-audit`). Idempotency **gần như chưa có**.
- Tiền đang lẫn `numeric`, `float`, `number`. TT141 yêu cầu các chỉ tiêu nguyên giá, hao mòn, giá trị còn lại là **số nguyên (đồng)**.

---

## 4. Nền tảng nghiệp vụ dùng chung (làm TRƯỚC, các module dùng lại)

### 4.1 Bộ máy chứng từ (Document Engine)
- **Máy trạng thái khai báo** cho từng loại chứng từ: bảng chuyển trạng thái nằm trong code, có kiểm tra ở DB (CHECK hoặc trigger chặn chuyển sai).
  - Trạng thái chuẩn: `NHAP → CHO_DUYET → DA_DUYET → DA_GHI_SO`, cùng `TU_CHOI` (quay về NHAP để sửa) và `DA_HUY` (chỉ khi chưa ghi sổ).
- **Chứng từ đã duyệt hoặc đã ghi sổ là BẤT BIẾN.** Muốn sửa thì lập **chứng từ điều chỉnh** hoặc **chứng từ đảo (storno)**, liên kết với chứng từ gốc. Không có `UPDATE`/`DELETE` trên chứng từ đã duyệt; DB chặn bằng trigger.
- **Phân tách nhiệm vụ (maker–checker):** người lập ≠ người duyệt ≠ người ghi sổ. Có cấu hình ngoại lệ, và ngoại lệ phải ghi lý do.
- **Ma trận phê duyệt cấu hình được** theo loại chứng từ × khoảng giá trị × khoa × sổ. Hỗ trợ duyệt **nhiều bước** và **uỷ quyền có thời hạn** (người được uỷ quyền, từ ngày, đến ngày, phạm vi). Có SLA và nhắc hoặc leo thang khi quá hạn.
- **Ba ngày tách biệt:** ngày chứng từ, ngày ghi sổ (quyết định kỳ), ngày tạo (hệ thống).
- **Đánh số không nhảy số** theo sổ × loại × năm, dùng bảng sequence với khoá dòng trong cùng transaction. Huỷ thì giữ số và đánh dấu huỷ, không tái sử dụng.

### 4.2 Kỳ kế toán và khoá sổ (học “Hỗ trợ quyết toán” của MISA)
- Bảng `fiscal_periods` theo **sổ × kỳ (tháng/năm)**: `MO → DANG_KHOA → DA_KHOA`. Có thêm `DA_NOP_BAO_CAO`, trạng thái mà TT24/2024 cấm sửa.
- **Checklist trước khoá sổ, tự động**:
  - chứng từ còn NHAP/CHO_DUYET trong kỳ;
  - tài sản chưa tính hao mòn năm;
  - tài sản tăng mà chưa có chứng từ ghi tăng;
  - kiểm kê có chênh lệch chưa xử lý;
  - TTBYT quá hạn kiểm định;
  - so sánh với năm trước và chỉ ra nguyên nhân chênh lệch.
  Mỗi mục có liên kết “xử lý ngay”.
- Mở lại kỳ đã khoá: chỉ vai trò cao nhất, bắt buộc ghi lý do, ghi audit, thông báo kế toán trưởng. **Không cho mở** khi đã `DA_NOP_BAO_CAO`.
- Mọi API ghi dữ liệu đều kiểm tra kỳ của *ngày ghi sổ*. Kỳ đã khoá thì trả 409 kèm thông điệp tiếng Việt.

### 4.3 An toàn ghi dữ liệu
- **Idempotency-Key** (header) cho mọi POST/PATCH tạo hoặc chuyển trạng thái chứng từ. Bảng lưu khoá, hash request và response trong 24 giờ. Gửi lặp thì trả lại kết quả cũ. Frontend tự sinh khoá cho mỗi lần bấm.
- **Optimistic concurrency:** cột `version` và header `If-Match`. Lệch version thì trả 409 “Chứng từ vừa được người khác thay đổi — tải lại”.
- **Tiền là số nguyên đồng (`bigint`)**, không dùng `float`. Làm tròn theo quy tắc có ghi căn cứ. Phần chênh lệch làm tròn dồn vào kỳ cuối để lũy kế đúng bằng nguyên giá.
- **Outbox pattern** cho thông báo và tích hợp: tổng quát hoá `asset_outbox` thành `outbox_events`, xử lý at-least-once, consumer chống trùng.

### 4.4 Dấu vết kiểm toán
- Bảng audit **chỉ ghi thêm**, lưu: actor, vai trò, IP, user-agent, hành động, thực thể, **diff trước/sau (JSON)**, lý do. **Chuỗi băm** (`hash = sha256(prev_hash + payload)`) giúp phát hiện sửa lén. Có API “kiểm tra toàn vẹn”.
- Ghi cả **lượt xem dữ liệu nhạy cảm**, đặc biệt HSBA (ai mở, lúc nào).
- Không xoá cứng dữ liệu nghiệp vụ. Dùng soft-delete, bắt buộc có lý do.

### 4.5 Chính sách có hiệu lực theo thời gian và ảnh chụp chính sách
- Các bảng cấu hình `policy_*` (tỷ lệ hao mòn, mức phụ cấp, hệ số, ngưỡng duyệt, danh mục kiểm định…) có `effective_from`, `effective_to`, `legal_basis`, `status (HIEU_LUC | DU_THAO | HET_HIEU_LUC)`.
- Khi duyệt chứng từ hoặc chốt bảng tính, **chụp lại (snapshot)** tham số đã dùng vào chứng từ. Nhờ vậy, sau này đổi chính sách cũng không làm thay đổi số liệu lịch sử.
- Có công cụ “**Cập nhật chế độ mới**” giống MISA khi chuyển TT23 → TT141: chạy thử, xem trước chênh lệch, rồi mới áp dụng.

### 4.6 Báo cáo tái lập được
- Mọi báo cáo nhận tham số `tại_ngày` (as-of) và phải tái lập đúng số đã nộp trước đó. Báo cáo đã nộp được lưu bản chụp (PDF + JSON số liệu + hash).

---

## 5. Nghiệp vụ theo module

### 5.1 Tài sản: TSCĐ, CCDC, TTBYT (ưu tiên CAO — đang tháng 12/2026)
1. **Tiêu chuẩn ghi nhận theo TT141 Điều 3:** đất, nhà, công trình thì không xét giá trị. Tài sản khác phải đồng thời **≥ 1 năm và ≥ 10.000.000 đ**. Không đạt thì gợi ý quản lý như **CCDC** (phân bổ, theo dõi hiện vật). Khi ghi tăng, kiểm tra và cảnh báo.
2. **Danh mục loại tài sản theo Phụ lục I TT141**, nạp sẵn có ngày hiệu lực. Ví dụ: bàn ghế làm việc 7 năm (14,29%); tủ tài liệu, điều hoà 8 năm (12,5%); thang máy, két sắt 10 năm (10%). TTBYT chuyên dùng lấy thời gian theo pháp luật chuyên ngành. Cho phép **điều chỉnh tỷ lệ ±20%** khi có quyết định của bộ hoặc ngành (lưu số quyết định).
3. **Hao mòn năm (khu vực công):**
   - Chạy **1 lần vào tháng 12, trước khoá sổ**.
   - Mức năm = nguyên giá × tỷ lệ. Năm cuối lấy đúng phần còn lại.
   - **Chuyển tiếp Điều 18 cho tài sản đưa vào dùng trước 2026:** mức năm từ 2026 = GTCL tại 31/12/2025 ÷ (thời gian theo TT141 − số năm đã dùng). Nếu đã hết thời gian thì năm 2026 tính hết GTCL.
   - Kiểm thử bằng ví dụ chính thức: GTCL 7.200.000, còn 4 năm thì mỗi năm 1.800.000.
   - Tài sản đã tính đủ hao mòn mà vẫn dùng: vẫn quản lý hiện vật. Khi thay đổi nguyên giá thì tính tiếp cho thời gian còn lại.
4. **Khấu hao tháng (chế độ doanh nghiệp)** cho TSCĐ dùng vào dịch vụ, kinh doanh, cho thuê, liên doanh, hoặc kết cấu giá dịch vụ: bắt đầu từ ngày đưa vào sử dụng cho mục đích đó, dừng khi kết thúc. Một tài sản có thể vừa hao mòn vừa khấu hao theo **tỷ lệ phân bổ mục đích sử dụng**. Chuẩn bị cấu hình cho thông tư thay TT45/2013 từ 2027.
5. **Ghi tăng ngay khi bàn giao**, không chờ quyết toán dự án (BTC nhấn mạnh khi triển khai TT141). Nguyên giá tạm tính; khi quyết toán thì lập chứng từ điều chỉnh nguyên giá.
6. **Nghiệp vụ đầy đủ, mỗi nghiệp vụ có chứng từ và biên bản in được:**
   - ghi tăng theo nhiều nguồn hình thành;
   - đánh giá lại;
   - điều chuyển nội bộ giữa khoa, có biên bản giao nhận và hai bên xác nhận;
   - điều chuyển ra ngoài hoặc thu hồi theo NĐ186;
   - **thanh lý** theo NĐ186 (đề nghị → hội đồng → quyết định → thực hiện → ghi giảm → thu và chi thanh lý);
   - mất, hỏng, bồi thường;
   - chuyển TSCĐ thành CCDC;
   - khai thác tài sản (đề án, nguồn thu, nộp ngân sách tối thiểu 2% doanh thu nếu thuộc diện).
7. **Kiểm kê:**
   - định kỳ **00:00 ngày 01/01** (theo dự thảo BQP, cấu hình được) và kiểm kê đột xuất;
   - quét QR offline trên điện thoại, tự đối chiếu sổ sách;
   - chênh lệch thừa/thiếu/sai vị trí/hỏng sinh **đề xuất chứng từ xử lý**, người dùng chỉ việc duyệt;
   - biên bản và bảng tổng hợp theo mẫu đã có, giữ nguyên các tính năng TASK-001 và bảng tổng hợp kiểm kê.
8. **TTBYT** (theo NĐ98 sửa đổi, Điều 105 NĐ96/2023, TT05/2022 sửa đổi TT59/2025):
   - hồ sơ thiết bị gồm số lưu hành, phân loại A/B/C/D, hướng dẫn NSX, nhật ký sử dụng;
   - **kế hoạch bảo trì, hiệu chuẩn, kiểm định**;
   - phiếu công việc PM/CM, sự cố, báo cáo chất lượng;
   - chỉ số MTBF, MTTR, thời gian ngừng máy, chi phí vòng đời;
   - **Cảnh báo khẩn:** 6 loại thiết bị bắt buộc kiểm định, mua trước 01/07/2026 phải kiểm định **trước 31/12/2026**. Cần màn hình đếm ngược và danh sách thiết bị chưa đạt **ngay trong giai đoạn đầu**.
   - định mức theo khoa (QĐ15/2025, TT46/2025, TT08/2019): so sánh hiện có với định mức, đề xuất mua sắm hoặc điều chuyển;
   - nhân sự quản lý TTBYT có chứng chỉ (lưu và nhắc hạn);
   - xuất báo cáo theo mẫu TT44/2025.
9. **Báo cáo:**
   - sổ TSCĐ, sổ theo dõi tại nơi sử dụng;
   - tăng/giảm trong năm, hao mòn/khấu hao;
   - kê khai 08a/08b (chuyển tiếp);
   - **công khai tài sản công theo TT120/2025**;
   - tệp xuất cho phần mềm kế toán (MISA Mimosa hoặc tương đương) và CSDL quốc gia khi có chuẩn.
10. **Dược–TB (DUOC_TB)** là sổ riêng, theo quy định BQP và dân sự như đã chốt. **Một module, nhiều Sổ.**

### 5.2 Lịch trực, chấm công trực, phụ cấp trực (NĐ 192/2026 — hiệu lực 15/07/2026)
1. **Giữ nguyên toàn bộ quy tắc người dùng đã chốt** về Trực, nghỉ bù NB/NB2, cầu nối cuối tháng, hạn dùng nghỉ bù, không NB vào T7/CN/lễ… (xem `AGENTS.md`/`STATE.md`).
2. **Bảng tính phụ cấp trực theo phiên**, cấu hình theo **hạng bệnh viện**:
   - Trực 24/24 ngày làm việc: hạng đặc biệt/I là **325.000**; hạng II là **255.000**; còn lại là **185.000** đ/người/phiên.
   - Trực thường trú: **160.000 / 125.000 / 90.000**.
   - Hệ số: khoa hoặc khu vực đặc biệt **×1,5**; ngày nghỉ hằng tuần **×1,3**; lễ, Tết **×1,8**; ca 12/24 là **0,5**; ca 16/24 là **0,75** mức 24/24.
   - **Tiền ăn 40.000 đ/người/phiên.**
   - Ca trực trước 15/07/2026 tính theo QĐ73/2011. Đó là chính sách cũ có ngày hết hiệu lực, chỉ dùng để tính lại kỳ cũ.
3. Danh mục **khoa/khu vực đặc biệt** và **lịch ngày lễ, Tết, ngày làm bù** là cấu hình có năm áp dụng. Không hard-code.
4. **Quy trình chốt bảng chấm công tháng:** khoa lập → trưởng khoa xác nhận → phòng chức năng duyệt → BGĐ duyệt → **khoá**. Sau khoá, muốn sửa phải lập **phiếu điều chỉnh** sang kỳ sau. Xuất bảng thanh toán phụ cấp (PDF/Excel) có chữ ký theo mẫu in đã thiết kế được.
5. **Kiểm tra thông minh:**
   - trực quá số phiên tối đa;
   - hai ca liền không đủ thời gian nghỉ;
   - trực trùng lịch học hoặc lịch khám;
   - người đã chuyển khoa vẫn còn trong lịch cũ;
   - thiếu người trực theo định biên khoa.
6. Cấu hình sẵn phần **Thông tư BQP hướng dẫn NĐ192** (dự thảo 22/09/2026) ở trạng thái `DU_THAO`, bật khi ban hành.

### 5.3 Hồ sơ bệnh án (module theo dõi HSBA)
- Luồng mượn, trả, sao chụp, cung cấp HSBA có SLA, hạn trả, nhắc quá hạn và **nhật ký truy cập** (ai xem, ai in).
- Sẵn sàng ký/xác nhận điện tử theo **TT13/2025 Điều 3** (chữ ký điện tử hợp pháp, sinh trắc học, OTP hoặc xác nhận điện tử khác). Lưu bằng chứng ký: hash tài liệu, thời điểm, phương thức.
- Thời hạn lưu trữ HSBA: lấy theo quy định hiện hành (Luật KCB 2023 và văn bản hướng dẫn) — **tra lại trước khi code**, rồi cấu hình theo loại hồ sơ.

### 5.4 Báo cáo khoa
- Khoá số liệu theo ngày hoặc kỳ. Nộp muộn phải có lý do. Có quy tắc kiểm tra hợp lệ. Mỗi lần sửa sau nộp tạo **phiên bản mới**, xem được khác biệt.

### 5.5 Liên kết Nhân sự ↔ Tài sản ↔ Chứng từ ↔ Trực
- Lịch sử công tác có hiệu lực theo thời gian (khoa, chức vụ, loại nhân viên). Người giữ tài sản luôn là user hiện có, không tạo trùng.
- **Quy trình nghỉ việc hoặc chuyển công tác:** kiểm tra tài sản đang giữ (bắt buộc thu hồi hoặc bàn giao), lịch trực tương lai, HSBA đang mượn, việc đang giao. Xong hết mới khoá tài khoản.

---

## 6. Lộ trình triển khai (mỗi giai đoạn: commit riêng, test, deploy một lệnh `update.sh`)

| GĐ | Nội dung | Vì sao làm trước | Tiêu chí nghiệm thu |
|---|---|---|---|
| **P0** (ngay) | Bảng `policy_*` có hiệu lực + nạp **TT141 Phụ lục I** + **NĐ192** + **6 loại TTBYT bắt buộc kiểm định**. Dashboard cảnh báo **kiểm định trước 31/12/2026** | Hạn luật trong tháng này | Dashboard ra đúng danh sách. Chính sách có căn cứ và ngày hiệu lực |
| **P1** | Hao mòn năm theo **TT141 + chuyển tiếp Điều 18**. Tiền `bigint`. Công cụ “Cập nhật chế độ” chạy thử → xem chênh lệch → áp dụng | Phải chạy hao mòn tháng 12/2026 trước khoá sổ | Golden test khớp ví dụ chính thức. Dữ liệu ≤ 2025 không đổi |
| **P2** | Nền tảng chứng từ: máy trạng thái + trigger bất biến + chứng từ điều chỉnh/đảo + đánh số không nhảy + idempotency + version + audit chuỗi băm | Chống sai số liệu cho mọi module | Test: sửa chứng từ đã duyệt bị chặn ở cả API lẫn DB; gửi trùng không tạo 2 chứng từ |
| **P3** | Kỳ kế toán + **checklist trước khoá sổ** + khoá/mở lại có kiểm soát | Khoá sổ năm 2026 | Ghi vào kỳ đã khoá trả 409. Checklist liệt kê đúng việc còn tồn |
| **P4** | Phụ cấp trực NĐ192 + quy trình chốt bảng chấm công tháng + phiếu điều chỉnh | Tiền của nhân viên | Golden test các hệ số. Kỳ trước 15/07/2026 tính theo chế độ cũ |
| **P5** | Ma trận phê duyệt nhiều bước + uỷ quyền + SLA; TTBYT PM/CM/MTBF; định mức; công khai TT120; nghỉ việc/chuyển công tác; HSBA ký điện tử; làm lại `asset-enterprise` | Hoàn thiện chuẩn doanh nghiệp lớn | Theo từng tính năng |

---

## 7. Định nghĩa hoàn thành (DoD) — bắt buộc cho mọi thay đổi

1. **Migration chỉ thêm (additive)**, an toàn với dữ liệu cũ.
   - **Không viết lại** migration 0037, 0041–0043.
   - Backfill phải có chế độ chạy thử và báo cáo số dòng bị ảnh hưởng.
2. **Test:**
   - unit test cho công thức (golden test theo ví dụ trong văn bản);
   - test chuyển trạng thái (mọi cặp không hợp lệ đều bị chặn);
   - test đồng thời (2 người duyệt cùng lúc) và test idempotency;
   - toàn bộ test hiện có phải xanh.
3. **Build:** `nest build`, `npx tsc --noEmit -p tsconfig.json` (backend), `next build` (frontend). Không chạy song song với test (giới hạn RAM).
4. **Deploy một lệnh:** `cd /opt/qlbs && sudo bash deploy/update.sh`. `test_update.py` phải đạt.
5. **Giao diện:** giữ kiểu MISA tươi sáng đã chốt (nền trắng dịu, xanh lá, Inter). Không dùng lại kiểu Ledger. Mọi lỗi nghiệp vụ hiển thị bằng tiếng Việt, rõ cách xử lý.
6. Cập nhật `.ai/STATE.md` mục 0. Báo cáo người dùng bằng tiếng Việt, kèm lệnh deploy.

---

## 8. Không được làm (lỗi thời hoặc rủi ro)

- Tính hao mòn kỳ 2026 trở đi theo TT23/2023, hoặc làm tròn lên như TT23.
- Hard-code mức tiền, tỷ lệ, hệ số, ngày lễ.
- Lưu tiền bằng `float`/`double`. Tính tiền ở frontend rồi gửi lên làm số chuẩn.
- Cho sửa hoặc xoá chứng từ đã duyệt. Xoá cứng dữ liệu nghiệp vụ.
- Cron tự sửa số liệu mà không idempotent và không ghi audit.
- Gộp nhiều nghiệp vụ vào một dòng code, hoặc viết service “minified” khó đọc như `asset-enterprise.service.ts` hiện tại.
- Tạo bảng khoa, nhân viên trùng với bảng sẵn có. Sửa khoa, user trên website production.
- Thêm lại banner cài PWA, menu in tập trung, hay mục “Sổ CNTT nhập DS máy”.
- Áp quy trình, ngưỡng của chuẩn nước ngoài (US GAAP, IFRS) thay cho chế độ Việt Nam.

---

## 9. Câu hỏi phải hỏi người dùng TRƯỚC khi code phần liên quan

1. **Hạng bệnh viện** (đặc biệt/I/II/khác)? Quyết định mức phụ cấp trực NĐ192.
2. Danh sách **khoa/khu vực đặc biệt** (hệ số ×1,5)? Ca 12/24, 16/24 áp dụng cho khoa nào?
3. **Quy trình duyệt bảng chấm công trực**: những cấp nào (khoa → phòng TC/KHTH → BGĐ)?
4. **Ma trận phê duyệt chứng từ tài sản**: ngưỡng giá trị, ai duyệt từng ngưỡng?
5. Ai được **khoá sổ** và **mở lại kỳ**? Có xuất dữ liệu sang phần mềm kế toán nào không (MISA Mimosa…)?
6. Tài sản nào đang dùng cho **dịch vụ hoặc kết cấu giá** (phải khấu hao tháng) và tỷ lệ phân bổ?
7. Có quy chế nội bộ hoặc văn bản BQP riêng nào cần ưu tiên hơn văn bản chung không?

---

## 10. Nguồn tham khảo đã dùng để soạn (tra ngày 10/12/2026)

- TT141/2025/TT-BTC: luatvietnam.vn; Help MISA QLTS “cập nhật TT141”; vanban.chinhphu.vn (docid 216466); baomoi (BTC hướng dẫn triển khai, Điều 18).
- NĐ186/2025/NĐ-CP (thay NĐ151/2017…): kehoachtaichinh.medinet.gov.vn; TT120/2025/TT-BTC: thoibaotaichinhvietnam.vn.
- TT24/2024/TT-BTC: thuvienphapluat.vn. TT45/2013 còn hiệu lực đến hết 31/12/2026 (QĐ1760/QĐ-BTC); dự thảo thay thế từ 2027: fts.com.vn, doanhnhan.congly.vn.
- TT59/2025/TT-BYT (lộ trình kiểm định), TT44/2025, TT46/2025/TT-BYT: thuvienphapluat.vn.
- NĐ192/2026/NĐ-CP (phụ cấp trực, hiệu lực 15/07/2026): thuvienphapluat.vn, luatnguyen.vn, vnpa.moh.gov.vn. Dự thảo TT BQP hướng dẫn NĐ192: chinhsachquandoi.gov.vn (22/09/2026).
- TT13/2025/TT-BYT (HSBA điện tử): neac.gov.vn, thuvienphapluat.vn.
- Dự thảo TT BQP về kiểm kê tài sản công: luatvietnam.vn (11/2026).
- MISA QLTS tính năng và khoá sổ: qlts.misa.vn, qltshelp.misa.vn.
- erphq/skills (MIT): `departments/finance-accounting/02/fixed-assets`, chỉ dùng làm checklist.
