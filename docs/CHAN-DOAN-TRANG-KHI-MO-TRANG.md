# Chẩn đoán: mở trang lần đầu bị trắng 1–2 giây

## Hiện tượng (theo mô tả của người dùng)

- Vừa đăng nhập, bấm vào **Bảng chấm công** hoặc **Tạo phiếu mới (Hồ sơ bệnh án)** → màn hình
  **trắng trơn 1–2 giây** rồi mới hiện nội dung.
- Đã vào được rồi, chuyển sang trang khác rồi **quay lại thì nhanh** (gần như tức thì).

## Số liệu đo được (bản dựng production, `next build`)

| Trang | JS phải tải (thô) | JS nếu nén gzip | Nén giảm |
|---|---|---|---|
| `/login` | 447 KB | 133 KB | 70% |
| `/cham-cong-truc` | 540 KB | 162 KB | 70% |
| `/ho-so-benh-an/tao-moi` | 480 KB | 144 KB | 70% |
| `/dashboard` | 949 KB | 284 KB | 70% |

Trung bình mỗi lần mở trang lần đầu phải tải **~500 KB JavaScript**, nhưng **~70% trong số đó là văn bản
lặp lại** — nén lại chỉ còn ~160 KB. Cấu hình hiện tại **không nén**.

## Ba nguyên nhân, xếp theo mức đóng góp

### 1. Máy chủ không nén JavaScript (đóng góp lớn nhất: ~330 KB mỗi lần mở trang)

- `deploy/nginx/qlbs.conf.example` **không có** `gzip on` — đã kiểm tra, không một dòng nào.
- Next.js khi tự phục vụ (`next start`) cũng **không nén** phần thân phản hồi.
- Kết quả: trình duyệt tải 540 KB thay vì 162 KB.

### 2. Không có `loading.tsx` / khung chờ (làm 1–2 giây thành "trắng trơn")

- Đã kiểm tra: **0 tệp `loading.tsx`** trong toàn bộ `frontend/src/app`.
- Khi vào trang lần đầu, Next.js phải tải xong JS của trang rồi mới dựng được bất cứ thứ gì.
  Trong lúc chờ, không có khung xương (skeleton) nào → màn hình trắng.
- Đây là lý do **cảm giác** chậm nặng hơn tốc độ thật: 1,2 giây trắng trơn khó chịu hơn nhiều
  so với 1,2 giây có khung xương nhấp nháy.

### 3. Menu không tải trước trang (prefetch)

- `sidebar.tsx` đặt `prefetch={false}` trên **mọi** liên kết menu (dòng 203 và 331).
- Nghĩa là khi đang ở trang A, trình duyệt **không** tải trước JS của trang B. Bấm vào B phải chờ
  tải từ đầu.
- Đây chính là lý do "đã vào rồi thì lần sau nhanh": lần thứ hai JS của trang đã nằm trong bộ nhớ đệm
  trình duyệt, không phải tải lại.

## Vì sao "lần sau quay lại thì nhanh"

| Lần đầu | Lần sau |
|---|---|
| Tải trang HTML | Dùng lại HTML đã có |
| Tải ~540 KB JS **không nén** | JS đã nằm trong cache trình duyệt |
| Biên dịch/chạy JS, dựng giao diện | Chỉ chạy lại React với dữ liệu mới |
| Chưa có dữ liệu → gọi API | React Query còn dữ liệu (staleTime 30 giây) → hiện ngay |

Cả ba tầng đều được lợi ở lần thứ hai, nên chênh lệch rất rõ.

## Hướng sửa

| Sửa | Tác động ước tính |
|---|---|
| Bật nén trong Next.js + thêm `gzip` vào mẫu Nginx | **540 KB → 162 KB** mỗi lần mở trang lần đầu (~3,3×) |
| Thêm `loading.tsx` cho khu vực sau đăng nhập | Hết trắng trơn; hiện khung xương ngay lập tức |
| Bật lại `prefetch` cho menu (tải trước khi rảnh) | Bấm menu gần như tức thì |

Không đổi nghiệp vụ, không đổi CSDL, không đổi dữ liệu cũ.


---

## Đã sửa gì và đo lại kết quả

![Khung chờ](skeleton-preview.png)

### 1. Bật nén (`frontend/next.config.mjs`: `compress: true`)

Đo bằng socket thô trên bản dựng thật (`next start`, cổng 3100):

| Trang | HTML không nén | HTML nén |
|---|---|---|
| `/login` | 12 KB | 4 KB |
| `/cham-cong-truc` | 12 KB | 3 KB |

Phần lớn dữ liệu nằm ở các tệp JS. Đo riêng 19 tệp JS của trang `/cham-cong-truc`:

| | Không nén | Nén gzip |
|---|---|---|
| Tổng JS | **730 KB** | **227 KB** |
| Giảm | — | **69%** |

Kiểm tra trên trình duyệt thật (Playwright, Chromium): **19/20 tài nguyên JS nhận header `content-encoding: gzip`**.

### 2. Thêm khung chờ (`frontend/src/app/(app)/loading.tsx`)

- Trước: khi chuyển trang, màn hình trắng trơn cho tới khi JS của trang tải xong.
- Sau: khung xương hiện sau **332 ms**, đúng bố cục (menu vẫn giữ nguyên, chỉ vùng nội dung có khung chờ).
- Kiểm chứng: Playwright xác nhận chunk `loading-*.js` được tải và chữ "Đang tải trang…" xuất hiện.

### 3. Bật tải trước (`sidebar.tsx`)

- Bỏ `prefetch={false}` trên toàn bộ menu, thay bằng tải trước trong lúc trình duyệt rảnh
  (`requestIdleCallback`), giới hạn 20 trang, **chỉ tải trang người dùng có quyền vào**.
- **Tự tắt khi trình duyệt bật tiết kiệm dữ liệu hoặc mạng 2G/3G** để không tốn 4G của người dùng.
- Kiểm chứng: 19 request tải trước được gửi sau khi trang đầu tải xong.

### Không đổi gì về nghiệp vụ

- Không sửa mã nghiệp vụ, không sửa CSDL, không có migration mới.
- Backend: **256/256 test đạt**; `npm run build` OK. Frontend: `tsc --noEmit` sạch, `next build` OK.
