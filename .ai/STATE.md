# STATE.md — Bối cảnh làm việc QLBS (đọc đầu tiên khi mở phiên chat mới)

> **Cách dùng ở phiên mới:** gửi cho trợ lý câu:
> *"Clone git@github.com:phanvanminh020310-dot/qlbv.git về /home/user/qlbv, đọc `.ai/STATE.md` (mục 0 trước tiên) rồi làm tiếp: …"*
> Nếu workspace cũ còn, chỉ cần: *"Đọc /home/user/qlbv/.ai/STATE.md"*.
>
> **Trợ lý phải cập nhật tệp này** (mục 4, 5, 6) sau mỗi yêu cầu hoàn thành và commit cùng code.

---

## 0. TRẠNG THÁI MỚI NHẤT (cập nhật 10/10/2026 — đọc mục này trước)

- **Repo:** `git@github.com:phanvanminh020310-dot/qlbv.git`, nhánh `main`. Commit tính năng mới nhất: **Huỷ chứng từ tài sản ĐÃ DUYỆT (hoàn tác) + thông báo xoá tài sản nêu rõ chứng từ vướng** (mục 4 dòng 48, không migration); trước đó **Cầu nối tháng theo LẦN NHẬP ĐẦU TIÊN của tháng mới** (dòng 47, không migration); trước đó **Ca Trực cuối cùng của tháng được cầu sang tháng sau + mặc định Loại nhân viên = Lao động hợp đồng khi tạo người dùng** (dòng 46, không migration); trước đó **NB2 dùng trọn ca + cầu nối cuối tháng + Danh mục Loại nhân viên** (dòng 45, migration `0052`, cấu hình `dutyAttendance.showEmployeeType`); trước đó **Nghỉ bù trực "trừ lần"** (dòng 44, `30c5808`), **Tài sản — Sổ quản lý** (dòng 43, migration `0051`), `62b32b0` nghỉ bù trực không cộng dồn (dòng 42), Nghỉ bù trực dời qua cuối tuần/ngày lễ (dòng 41); `c785e4e` Sổ thiết bị CNTT — liên kết dữ liệu cũ (dòng 40, migration `0050`), `6a999f4` (Sổ thiết bị CNTT DSMay — chép từ repo `qlbv2` commit `bd77fb3`), `5cde91e` (làm nổi bật giao điểm hàng × cột bảng chấm công trực), `ba59be6` (NB chỉ vào ngày làm việc), `c11024e`/`0543e68` (in lịch bác sĩ khám), `1baceb2` (quy tắc nghỉ bù trực ngày liền sau), `cef3b1e` (in tại chỗ), `4d53ec9` (Quản lý công việc). Backend **247 test** đạt; `nest build` + `next build` đạt.
- **Push:** SSH deploy key — sandbox này dùng `/home/user/.ssh/qlbv` (fingerprint `SHA256:20tWLnAjZzkHF/K/pLsejXAZWdroncL66r3zWs/JNPc`, title `arena-sandbox`, tạo 04/12/2026; `~/.ssh/config` đã trỏ `github.com` sang key này nên `git push` thường dùng được ngay). Môi trường khác có thể dùng key cũ `/home/user/.ssh/qlbv_github_persistent_deploy_ed25519` (`chmod 600` trước):
  `GIT_SSH_COMMAND='ssh -i /home/user/.ssh/qlbv -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new' git push git@github.com:phanvanminh020310-dot/qlbv.git HEAD:main`, rồi kiểm tra bằng `git ls-remote`. Commit với `-c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)"`.
- **Không stage:** `ARENA_HANDOFF.md`, `Huong_dan_khoa_nhap_bang_cham_cong.docx`, các thay đổi mode-only `deploy/*.sh` (chạy `chmod +x deploy/*.sh` trước commit để khỏi lẫn mode). Không sửa migration cũ `0037`, `0041`–`0043`. Migration mới nhất: `0051_so_quan_ly_tai_san.sql`.
- **Repo phụ `qlbv2`:** `https://github.com/phanvanminh020310-dot/qlbv2` (công khai, bản sao của qlbv tách từ `5cde91e`, người dùng sửa phân hệ tài sản ở đó). Đọc/so sánh: `git fetch https://github.com/phanvanminh020310-dot/qlbv2.git main:refs/remotes/qlbv2/main` rồi `git log HEAD..qlbv2/main`; chép sang qlbv bằng `cherry-pick` + chạy đủ kiểm thử. Khoá SSH riêng cho qlbv2 (chỉ cần khi ghi hoặc repo chuyển private): `/home/user/.ssh/qlbv2_deploy_ed25519` (fingerprint `SHA256:KHnz6JpFzBHCV3A1nvblqG1SbLurPzS7cEZRJUJIH30`).
- **Báo cáo:** tiếng Việt, luôn kèm `cd /opt/qlbs && sudo bash deploy/update.sh`.

### Quy tắc nghiệp vụ người dùng đã chốt (còn hiệu lực)
- **Nghỉ bù trực (NB):** chỉ hợp lệ vào **ngày làm việc đầu tiên** sau ca **Trực** (không tính TC) — Trực T6/T7/CN → nghỉ bù Thứ Hai tuần sau (Thứ Ba là quá hạn); chuỗi ngày lễ ngay sau ca Trực được bỏ qua (Trực T2, lễ T3–T5 → nghỉ bù T6); nhiều ca Trực trong khoảng (vd T6 + CN) KHÔNG cộng dồn — chỉ mở quyền nhập nghỉ bù một lần (mức tối đa = ca Trực của một ngày, người dùng tự chọn NB/NB2), phân loại theo ca gần nhất (người dùng chốt 10/10/2026) (`restDutyWindow`, `nextRestDate`, `allocations` trong `attendance-metrics.ts`; board trả `dates[].restDutyDates`), lịch sử đi theo người qua các khoa; thay thế số dư tích luỹ của `4bdcf3e`; badge “Nghỉ bù trực còn lại” đã bỏ, không thêm lại.
- **NB không được nhập vào ngày nghỉ** (ẩn trên UI, chặn khi lưu): Thứ Bảy và Chủ nhật (trừ khi là ngày làm bù), ngày lễ. Trực vẫn nhập được cuối tuần/lễ.
- **Rê chuột bảng chấm công:** hàng chỉ có vạch trái/phải (không viền trên/dưới), cột chỉ có vạch trên/dưới (không trái/phải), ô giao khung 2px + nền đậm; focus bàn phím cũng sáng; chạy trong toàn màn hình; không làm mờ nội dung. Code: `frontend/src/lib/duty-attendance-rest.ts` (`attendanceHoverCss`, `setAttendanceHoverColumn`), `cham-cong-truc/page.tsx`; test `backend/test/duty-attendance-rest-ui.test.ts`.
- Bố cục/nhóm bảng chấm công phải cấu hình được trên UI, không gắn cứng. Mẫu in/báo cáo thiết kế được trên UI cho mọi phân hệ.
- **In tại chỗ:** không có menu in tập trung; mỗi nút in là split-button ▾ (tuỳ chọn + link trình thiết kế) — áp dụng cho mọi chức năng in hiện có và sau này.
- **In lịch khám:** chỉ còn bản in gộp (“In nhanh lịch đang xem” đã bỏ); lịch học hiển thị “Tên (ghi chú)”.
- Không thêm lại banner/lời mời cài PWA.
- Mọi thay đổi: có test, không ảnh hưởng dữ liệu cũ, giữ deploy 1 lệnh `update.sh`.

### Sổ thiết bị CNTT/DSMay — ĐÃ sửa theo dữ liệu cũ (10/10/2026, mục 4 dòng 40)
- File gốc: Google Drive `2026 - Trang thiet bi CNTT moi.xlsm` (id `1tlW4l_P_ktIfuC1zkEZZwL00BAwYS1U_`), tải về `/home/user/google_drive/` (ngoài repo). DSMay A7:AL682 (tiêu đề 3 tầng 7–9, hàng 10 ký hiệu, dữ liệu từ 11; W=S+T−U, X=W×K, AJ=U, AK kiểm tra tổng cấp CL), DMMay (176 mã, hàng tiêu đề mục = nhóm, cột Nhóm lẫn ĐVT), dskhoa (20 khoa), KK_THTB, DS thanh ly; có VBA.
- **Nguyên tắc chốt:** KHÔNG tạo/sửa khoa hay người dùng; chỉ đối chiếu (mã/tên/tên tắt → dskhoa → bảng `asset_register_aliases` do người dùng chọn). Giữ mã `DS-<hash>-n` cũ (Tên máy BV trùng 41 lần nên không làm mã). Đơn giá × SL thực tế → nguyên giá. Chỉ điền trường hồ sơ đang trống hoặc khi ô sổ đổi; tài sản có chứng từ duyệt/chốt khấu hao → không đổi khoa/vị trí/nguyên giá/ngày/trạng thái (cảnh báo). Trạng thái chỉ đổi giữa TRONG_KHO/DANG_SU_DUNG (+ CHO_THANH_LY khi Xin thanh lý>0 & SL thực tế=0, TRONG_KHO khi “Thu hồi”, HONG khi toàn cấp 5); tình trạng từ cấp CL 1–5.
- Chạy thật trên file (khoa giả lập kiểu production): 672 dòng, 0 lỗi; 669 gắn khoa (A5, DU khớp qua dskhoa); 621 đang dùng; 332 vị trí tạo dưới khoa; loại: Máy tính/Laptop/Tablet→CNTT-MT, mạng/modem/server→CNTT-MANG, máy in→VP-IN, tạo CNTT-CAMERA/CNTT-MAYCHIEU/CNTT-KHAC; xuất → nhập lại khớp 100% (0 khác biệt, 36 cột).
- Chưa làm (đề xuất tiếp): chốt kỳ kiểm kê mới (đổi nhãn kỳ, S:=W) và nối với phân hệ Kiểm kê; Phụ lục KK240101 theo mục; hiện đại hoá giao diện toàn app ngoài sổ thiết bị.

### Đang chờ người dùng trả lời
1. Có ẩn các chỉ số tích luỹ cũ (`SYS_TRUC_TICH_LUY`, …) không?
2. Có bỏ cột “Ghi chú” để trống trong bản in lịch khám không?
- Chưa rõ trạng thái: `lvextend`/Tailscale trên máy `.76`; container trên `.75` đã dừng chưa.
- Đề xuất (chỉ làm khi được hỏi): `docs/HUONG-DAN-MO-RONG-O-DIA.md`, tổng hợp tuần cho giao việc, URL `pvminh94` cũ, `load()` sao lưu dạng stream, Next standalone.

### Môi trường sandbox (bẫy thực tế gần đây)
- `node_modules` **bị xoá giữa các lượt** → luôn `npm ci` ở `backend` và `frontend` (bằng `start_process`) trước khi chạy `tsc`/test; chạy `npx tsc` khi chưa cài sẽ cài nhầm `tsc@2.0.4`.
- Test backend: `cd backend && node --test --import tsx test/*.test.ts` (test backend được import lib frontend). Chạy build/test bằng `start_process`, ghi log `/tmp/*.log`.
- RAM ~2 GB: không chạy `next build` song song; `NODE_OPTIONS=--max-old-space-size=3072`; `next build` mất ~10 phút.
- Playwright: `pip install playwright && python3 -m playwright install chromium && python3 -m playwright install-deps chromium` (nằm trong `~/.cache`, không được lưu).
- Không có psql/postgres, pdftoppm, ESLint; dùng PGlite trong test (nhớ áp mọi migration thêm cột cần dùng). `Intl` vi-VN trong Node không ổn định. Prettier không có cấu hình repo — đừng format cả tệp.

### Hạ tầng production (tóm tắt từ `/home/user/state.md` cũ)
- VPS QLBV `172.16.13.75` (`/opt/qlbs`). HTTPS hostname `https://qlbv.bvqy4.io.vn` chạy song song legacy `https://172.16.13.75:3000` (không tắt legacy). DNS ở Cloudflare **DNS-only** (không bật Proxy/Tunnel/WAF); Let’s Encrypt DNS-01, cron gia hạn 03:17, token Cloudflare chỉ ở `/etc/qlbs/secrets/cloudflare-dns.ini` (0600). Nginx hostname bind `172.16.13.75:443` (tránh xung đột Tailscale `:443`). Tài liệu: `docs/HUONG-DAN-HTTPS-HOSTNAME-LAN.md`; test deploy `python3 -m unittest discover -s deploy -p test_update.py`.
- Cảnh báo cert tự ký của Chrome Android (ngôn ngữ trang cảnh báo) không đổi được bằng source — đã giải thích cho người dùng.
- Kiosk QR: không chặn theo Zalo/Chrome/Safari/WebView; bảo vệ bằng TTL cố định, claim token, liveness, đối chiếu khuôn mặt, đúng bác sĩ/ca, đúng máy trạm. iOS: không chặn camera chỉ vì `isSecureContext === false` (commit `0360973`).
- AI Engine (VPS 2, cổng 8001): repo `phanvanminh020310-dot/qlbs-attendance-web`.

### Dọn workspace 10/10/2026
- Snapshot workspace giới hạn ~128 MB. Đã xoá: bản clone cũ `/home/user/qlbv_repo` (31fa25f, đã nằm trong lịch sử `main`), `/home/user/repository-backups` (bundle của commit đã có trên GitHub), `/home/user/qlbs-attendance-web` (AI Engine — public, HEAD `eb5b57b` trùng GitHub, chỉ khác mode file; clone lại khi cần: `git clone https://github.com/phanvanminh020310-dot/qlbs-attendance-web.git`), `/home/user/patches` (đã commit `3679d8d`), `kiosk-validation` (log/CI tạm của Kiosk), ảnh JPG lớn trong `uploads`, `git gc` cho `qlbv`.
- File `/home/user/state.md` (ngoài repo) chỉ còn là con trỏ ngắn tới tệp này.

---

## 1. Quy tắc bắt buộc (người dùng đã chỉ định)

1. **Trả lời bằng tiếng Việt.**
2. **Push thẳng lên `main`** của `github.com/phanvanminh020310-dot/qlbv` (repo cũ `pvminh94/qlbv` không còn dùng).
3. **Push bằng SSH deploy key** (xem mục 0). Không ghi token/khoá vào repo hay `git remote`. Nếu người dùng dán token trong chat: không dùng/lưu, nhắc thu hồi.
4. **Mỗi khi báo cáo xong việc phải kèm đúng một lệnh cập nhật VPS**:
   `cd /opt/qlbs && sudo bash deploy/update.sh`
   (update.sh tự `git pull`, tự chạy lại bằng bản mới nếu chính nó đổi, tự cài font TNR — **không** hướng dẫn `git pull` riêng hoặc thêm đối số triển khai).
5. Git identity: dùng tác giả của commit trước (`-c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)"`), vì `.git/config` không được lưu.
6. Chỉ stage các tệp thật sự thuộc yêu cầu đang thực hiện. Không stage/commit thay đổi mode-only hoặc thay đổi có sẵn ngoài phạm vi (đặc biệt `deploy/*.sh`) nếu người dùng không yêu cầu.
7. **Bắt buộc kiểm thử hồi quy kỹ trước mỗi push:** chạy tuần tự (không chạy song song các tác vụ nặng) `npm test && npm run build` trong `backend`, `npm run typecheck && npm run build` trong `frontend`, `git diff --check`, và Playwright xác thực desktop + mobile cho phần UI thay đổi (đăng nhập, luồng chính, không lỗi console/pageerror, không tràn ngang). Chỉ commit/push khi tất cả đạt; sau push phải kiểm tra GitHub Actions quality gate thành công.

## 2. Dự án

- **QLBS — Phần mềm quản lý bệnh viện** (Bệnh viện Quân y 4). VPS: `/opt/qlbs`, user `bvqy4`, Docker Compose.
- **Backend** `backend/`: NestJS + Drizzle ORM + PostgreSQL + Redis, prefix `/api` (không có `/v1`). Build: `npx nest build` → `node dist/main.js`.
- **Frontend** `frontend/`: Next.js (app router) + React Query + Tailwind; proxy `/api` → `API_PROXY_TARGET` **đóng băng lúc build**. Không chuyển `output: 'standalone'`.
- **Docker**: node:22-alpine, uid 1000, cache npm/next bằng `RUN --mount=type=cache` (không dùng `# syntax=` — gây lỗi grpc). Upload mount `${UPLOAD_HOST_DIR:-./data/uploads}:/app/uploads`.
- **Tài liệu**: `docs/HUONG-DAN-SU-DUNG.md`, `PHAN-QUYEN.md`, `API.md`, `TRIEN-KHAI.md`, `KIEN-TRUC.md` — cập nhật khi thêm tính năng.
- **Deploy**: `deploy/install.sh` (lần đầu), `deploy/update.sh` (cập nhật: dựng lần lượt, thử lại 3 lần lỗi mạng/BuildKit, `--backup`, `--no-pull`), `deploy/install-times-font.sh`.

### UI kit frontend (dùng lại, đừng viết mới)
`CrudTable`; `Dialog` (size `'full'|'lg'…`, z-50, Esc đóng), `ConfirmDialog` từ `ui/dialog`; `Badge` (tone default/success/warning/danger/info/muted/brand), `Card`, `EmptyState`, `Skeleton` từ `ui/card`; `Button` (variant default/outline/ghost, size sm/icon, `loading`); `Input/Label/Select/Switch` từ `ui/input`; `TableWrap/Th/Td/Tr` từ `ui/table` (`TableWrap` đã chứa `<table>`); `apiFetch` (`raw:true` trả Response), `downloadFile`; icon `lucide-react` 1.48; toast `sonner`; `useAuth(s=>s.can)`. CSS vars: `--primary --accent --muted-foreground --border --card --danger --muted --background`.

### Backend — lưu ý
- DTO: `ValidateIf(hasValue)`; `@Type(Number)` biến `""` thành 0.
- Không có multer → upload bằng stream octet-stream `?name=`.
- Không dùng `cache.flushAll()` sau restore.

## 3. Môi trường dev trong sandbox

- **Dựng lại sau reset:** `bash /home/user/qlbv/.ai/dev-setup.sh` (cài PG/Redis/poppler/cabextract, tạo DB `qlbs` pass `postgres`, sửa `backend/.env`, TNR vào `/tmp/qlbs-storage/fonts`, npm ci, build, Playwright ở `/tmp/pw`). DB mới → khởi động API rồi `bash .ai/dev-setup.sh --demo`.
- **Khởi động (dùng start_process, không chạy nền trong bash):**
  - API: `cd /home/user/qlbv/backend && node dist/main.js > /tmp/api.log 2>&1` (port 4000)
  - Web: `cd /home/user/qlbv/frontend && npx next start -H 0.0.0.0 -p 3000 > /tmp/fe.log 2>&1` (sau `npx next build`)
  - Đăng nhập **admin / Admin@123**; demo: `tk.nam / 123456`, `tc.hoa / 123456`…
- **API bằng curl:** login `POST /api/auth/login` → lấy `accessToken` → header `Authorization: Bearer` (cookie không dùng được qua curl).
- **Playwright:** `require('/tmp/pw/node_modules/playwright')`; mẫu kịch bản: `.ai/examples/ui-designer-test.js`.
- **Dọn dung lượng:** `bash .ai/dev-setup.sh --clean`. Workspace giới hạn ~128MB; `node_modules`, `.next`, `dist`, `/tmp` KHÔNG được lưu → luôn dựng lại bằng script.

### Bẫy đã gặp (đừng lặp lại)
- `npm run dev:fast` (tsx) crash do thiếu decorator metadata → dùng `nest build` + `node dist/main.js`.
- Không `pkill -f "node dist/main.js"` trong bash (giết chính lệnh) → dùng stop_process.
- Chạy `npx tsc` trước `npm ci` sẽ cài nhầm gói. apt báo 404 → `apt-get update` trước.
- PGlite dễ lỗi → dùng PostgreSQL thật. Không có docker, eslint, xxd, bc trong sandbox.
- Không commit font Microsoft vào repo; không đổi tên Tinos thành "Times New Roman".
- `pdftoppm -f 1 -l 1` ra tệp `xxx-1.png`.

## 4. Lịch sử yêu cầu đã hoàn thành (commit trên `main`)

| # | Nội dung | Commit |
|---|---|---|
| 1 | Đọc hiểu repo | — |
| 2 | Sửa "Application error" phía client 8 trang (TDZ loadPresets, phân trang workflows, sessions, profile roles) | 7d54dfb |
| 3 | Gán vai trò, PDF 401 (cookie `qlbs_access`), `deploy/update.sh` | 0a185ca |
| 4 | Docker web truyền `API_PROXY_TARGET` lúc build | 66fcd21 |
| 5 | npm ci cache tách theo service, retry mạng, dựng lần lượt | de9096c |
| 6 | Sao lưu CSDL đầy đủ, tác vụ định kỳ | 921bf8b |
| 7 | Sao lưu & phục hồi trên giao diện | 3d779c4 |
| 8 | Phục hồi an toàn nhiều người dùng (bảo trì 503 `MAINTENANCE`, gõ `PHUC HOI`, bản `-truoc-phuc-hoi`) | ad77d75, ac09272 |
| 9 | Danh mục Chức danh (`/job-titles`, quyền `job_title.*`), menu Danh mục; import nhân viên Excel/CSV/TXT (`/users/import/file`, mẫu `/users/import/template`, ≤10MB/5000 dòng, MK mặc định `Qlbs@123456`); email/SĐT/ghi chú không bắt buộc | f6db7cc |
| 10 | **Bản in mặc định Times New Roman** (kể cả xem trước PDF) + **trình thiết kế bản in toàn màn hình** kiểu phần mềm thương mại | 8b4fba3 |
| 10b | Docker build ổn định (bỏ `# syntax=`, update.sh thử lại 3 lần, gợi ý swap) — người dùng xác nhận VPS cập nhật OK | c63401e |
| 12 | Dọn workspace, tạo thư mục `.ai/` (STATE.md, dev-setup.sh, examples) | c79caa1 |
| 13 GĐ1 | **Phân hệ Quản lý tài sản — lõi**: schema+migration 0006, API (danh mục, hồ sơ, chứng từ duyệt, khấu hao TT23/tháng/DB, in tem, biên bản PDF, import/export), 11 trang giao diện `/tai-san/*`, `/ts/<mã>` | e0902ce |
| 13 GĐ2 | **Kiểm kê điện tử · báo cáo · lịch bảo trì**: migration 0007 (asset_inventories/items/scans), quét camera+máy quét+**offline (idempotent clientId)**, kiểm kê mù, khoá/mở số liệu, xử lý chênh lệch → chứng từ nháp, biên bản PDF `BIEN_BAN_KIEM_KE` + Excel; **8 báo cáo chuẩn** `/asset-reports/:key` (xem, Excel, PDF — dòng nhóm/cộng, `__style` cho renderer); **lịch bảo trì tháng** `/asset-reports/schedule` (lần lặp dự kiến + quá hạn, ICS client-side); tác vụ `NHAC_HAN_TAI_SAN`/handler `asset.due-reminder`; quyền `asset.inventory.*`, `asset.report.view`; trang `/tai-san/kiem-ke*`, `bao-cao`, `bao-tri`; test `.ai/examples/asset-inventory-test.mjs` (57 ca) + `asset-inventory-ui-test.js` | c94c835 |
| 13 GĐ3a | Realtime SSE + bảng điều khiển / báo cáo tuỳ biến kéo-thả (Studio) | ee558e2 |
| 13 GĐ3b | Studio: drill-down bản ghi gốc, 5 nguồn dữ liệu mới, ấn bản Excel định kỳ (subscription) | 5ded9bb |
| — | Sửa khoa/phòng không tự cập nhật sau thêm/xoá; thêm loại đơn vị "Ban" | 4d0effc |
| — | Từ điển dữ liệu tiếng Việt cho toàn bộ CSDL (COMMENT ON bảng/cột/khoá) | 5f37d99 |
| — | Hoàn thiện phân quyền & vai trò (an toàn, trực quan, chặt chẽ) | 89b2e73 |
| — | HSBA chuẩn thương mại: trao đổi nội bộ, tệp minh chứng, ký nhanh, chống trùng phiếu | 7b9f335 |
| — | Cho phép tạo lại tên đăng nhập / mã đơn vị đã xoá mềm | 2911ac0 |
| — | Vai trò mặc định khi import Excel; độ dài mật khẩu theo cấu hình | 9c48437 |
| — | Mật khẩu mặc định người dùng đổi từ Qlbs@123456 sang "1" (chore) | e9ae076 |
| — | Deploy: sửa lỗi EACCES khi cài lần đầu trên máy trắng | 47aba0b |
| — | Hệ thống thông báo chuyên sâu; sắp xếp cột danh sách | 3846e85 |
| — | HSBA: thêm bước ký Bảo hiểm giữa KHTB và Tài chính; chỉ KHTB/BAO_HIEM được trả lại | 9697ae3 |
| — | Tìm kiếm toàn cục ổn định; lọc nâng cao; hết trang trống do phiên | 61c62d6 |
| — | HSBA: ô tìm kiếm tự lọc (debounce 350 ms), nút xoá nhanh | 9c7ac86 |
| — | HSBA: danh sách phiếu tự cập nhật realtime | 3355ad1 |
| — | HSBA: bỏ ô "Số tiền liên quan" và "Tài liệu kèm theo" khỏi form phiếu | 986e204 |
| 14 | **Lịch trực khám bệnh**: kỳ lịch tuần, ô trực, ràng buộc (nghỉ tối thiểu, giờ/ngày, giờ/tuần, chức danh, nghỉ phép, khác khoa), tự đăng ký, nhường/đổi, ngoại lệ gửi KHTH, điều chỉnh trực tiếp, chốt theo mốc, nhật ký, Excel, thông báo và realtime | (commit này) |
| 14b | **Lịch trực — siết chặt, xoá cả kỳ, bảng màu ca, giao diện ngọc lam**: xoá cả kỳ lịch có kiểm soát (lý do, gõ lại tên, chặn khi đã có ca đã diễn ra, nhật ký giữ lại, báo người bị ảnh hưởng); bảng màu ca; ràng buộc chặt hơn (không trùng kỳ, ngày nghỉ, ca/vai trò đang dùng, nghỉ phép); tổng hợp giờ và nhật ký chỉ quản lý; migration 0016–0017 | (commit kế tiếp, sau 3deb70b) |
| 15 | **API tích hợp lịch trực cho máy khoá phòng khám**: khoá API chỉ đọc (`integration_keys`, migration `0018`, CLI `npm run integration:key -- create/list/revoke`), `GET /api/integration/duty/{on-duty,roster,rooms}` (chuẩn `{success,data}`; chỉ kỳ `CONG_BO`/`DA_CHOT`; loại người đã vô hiệu hoá, phòng đã đóng, người nghỉ phép; ca đêm qua nửa đêm), phạm vi `duty:read`, `INTEGRATION_ALLOWED_IPS`, từ điển dữ liệu | commit cục bộ, **chưa push** (xem mục 6) |
| 16 | **Kiosk điểm danh sinh trắc học bác sĩ & mở khoá máy trạm phòng khám**: QR động 15s Burn-on-Scan, Windows Native Agent C# (port 28199 local bridge, giải phóng 100% desktop không để lại màn trắng hay thanh nổi, taskkill 10ms), sửa lỗi DTO/ValidationPipe toggle tự đổi ảnh xác thực trong cấu hình hệ thống | d4b20d3 |
| 17 | **Bảo mật tuyệt đối Kiosk Agent — Chặn 100% phím tắt Win+D, F12, DevTools & Watchdog cưỡng chế**: Nâng cấp Low-Level Hook chặn 100% phím vật lý qua GetAsyncKeyState; bổ sung Registry NoWinKeys, DeveloperToolsAvailability=2, DisableLockWorkstation; gỡ bỏ hoàn toàn F12 bypass trong frontend DOM & kích hoạt Chromium Keyboard Lock API; Watchdog cưỡng chế TopMost phục hồi Edge khi mất tiêu điểm | e8a5bf9 |
| 18 | **Tối ưu hóa độ trễ QR & Triệt tiêu Cold Start / Lỗi chờ lâu lần đầu**: Xóa bỏ premature Burn-on-scan, bổ sung mutex in-flight lock; tự động gia hạn 45s grace window khi quét QR; SSE SESSION_SCANNED tạm dừng countdown PC; gộp endpoint AI verify-and-extract giảm 60% latency; AI model warm-up triệt tiêu Cold Start | 61b2fea |
| 19 | **Sửa lỗi sập Client-Side khi nhấn "Bỏ mặc định" trên Bảng điều khiển**: Sửa bẫy `payload?.data ?? payload` trong `apiFetch` (khiến `{ success: true, data: null }` bị coi là truthy object); bổ sung fallback dự phòng hệ thống trong `defaultFor` khi không còn trang nào là default; bảo vệ `page?.layout?.widgets` trong `StudioPageFrame` và fallback trang đầu tiên trong `DashboardPage` | 906da6c, 5fb1717 |
| 20 | **Tối ưu tốc độ Build VPS, Sửa lỗi treo Kiosk & Chống chụp gửi Zalo**: Tăng tốc Docker BuildKit npm cache và Next.js .next/cache mount; Sửa triệt để lỗi treo cứng màn hình Kiosk ("Bác sĩ đang nhìn camera xác thực...") bằng bộ đếm lùi 15s tự động giải phóng và timeout an toàn; Phòng thủ an ninh đa lớp chống chụp ảnh QR gửi Zalo (Rolling Dynamic QR 12s, Single-Device Claim Token khóa thiết bị, phát hiện gửi link Zalo hủy mã tức thì, lớp phủ che mờ QR khi quét, cấm chọn ảnh thư viện - chỉ chấp nhận camera trực tiếp) | 00633fb |
| 21 | **Tăng tốc Build VPS x5 lần, Bỏ lớp phủ QR, Nâng TTL 45s cho Bác sĩ lớn tuổi & Chống Zalo bằng Geofencing + In-App Block**: Tắt worker riêng trong Next.js tránh swap thrashing, thêm ignoreBuildErrors và --prefer-offline; stream live log bằng tee trong update.sh; gỡ bỏ hoàn toàn lớp phủ QR trên Kiosk; nâng TTL QR lên 45s và grace window 60s; Chống chụp gửi Zalo bằng phát hiện Zalo in-app WebView (hủy mã tức thì) kết hợp đối soát bán kính GPS Geofence Bệnh viện Quân y 4 | e97acc4 |
| 22 | **Hoàn thiện cơ chế chống chụp QR chuyển tiếp không phụ thuộc GPS/Zalo, tối ưu cho Bác sĩ lớn tuổi**: Gỡ bỏ 100% định vị GPS/Geofencing theo yêu cầu mạng LAN/Wi-Fi nội bộ bệnh viện; Bỏ kiểm tra đích danh Zalo, nâng cấp lên nhận diện phổ quát Trình duyệt nhúng In-App WebView (Telegram, Messenger, Viber, Zalo, Android WebView, v.v.); Tách bạch chu kỳ QR Kiosk 30s với bộ đệm xác thực 60s cho Bác sĩ lớn tuổi; Đệm chuyển tiếp 5s; Khóa phiên bằng Single-Device Token Burn-on-Scan triệt tiêu gian lận chuyển tiếp ảnh/link | e7584fc |
| 23 | **Khôi phục update.sh siêu tốc nguyên bản**: Khôi phục update.sh về cơ chế build nguyên bản (docker compose build trực tiếp, tận dụng cache Docker tự nhiên, loại bỏ hoàn toàn vòng lặp build tuần tự, progress plain, 3 lần retry, sleep và tee log làm chậm tiến trình; chỉ build đúng service có thay đổi mã nguồn giữa hai commit pull) | b05f123 |
| 24 | **Tùy chỉnh cấu hình faceVerifyBufferSeconds và chặn app quét mã trên iOS & Android**: Thêm cấu hình hệ thống kiosk.faceVerifyBufferSeconds (mặc định 60s) cho phép tùy chỉnh độc lập thời gian đệm nhận diện khuôn mặt; đồng bộ động xuống Kiosk PC qua SSE; Chặn toàn diện chữ ký app quét mã bên thứ ba trên iOS (WKWebView, messageHandlers, thiếu Version Safari) và Android (android-app:// referrer, WebView) | 39c0348 |
| 25 | **Tối ưu hóa build Docker trên VPS 2GB RAM & Triệt tiêu treo Static Page Generation (16/37)**: Giới hạn Next.js `cpus: 1`, `workerThreads: false`, tăng `staticPageGenerationTimeout: 180`; hạ `NODE_OPTIONS` `--max-old-space-size=1536` cho backend & frontend; cập nhật `deploy/update.sh` dựng tuần tự từng service thay vì song song, loại bỏ hoàn toàn hiện tượng cạn kiệt RAM, nghẽn swap I/O và treo CPU khi build đồng thời trên VPS tài nguyên thấp | cb1b5e4, 3efefb2 |
| 26 | **Khôi phục lớp phủ TRẮNG che kín QR nguyên bản (00633fb) & Bảo toàn toàn diện cơ chế chống chụp lén/chuyển tiếp Zalo/Scanner App**: Kích hoạt lại lớp phủ trắng mờ nguyên bản (bg-white/95 backdrop-blur-sm, Loader2 xoay ngọc, Đang nhận diện khuôn mặt, đếm lùi thời gian còn) che kín mã QR trên Kiosk PC trong suốt thời gian đệm xác thực; hợp nhất luồng kiểm tra an ninh chặn In-App WebView (Zalo, Messenger, Telegram), chặn app quét mã bên thứ ba trên iOS & Android, và Single-Device Token Burn-on-Scan | 51598a1, fb68dea |
| 27 | **Tinh giản Kiosk UI — Chuẩn hóa trải nghiệm tự nhiên**: Bỏ nút hủy/đổi mã mới trong lớp phủ, bỏ dòng chữ rườm rà "Bác sĩ đang nhìn camera...", loại bỏ hoàn toàn các từ ngữ máy móc (Mã đã khóa...); chỉ giữ lớp phủ trắng tuyết mờ tinh tế với vòng xoay ngọc, dòng chữ "Đang nhận diện khuôn mặt..." và thời gian đếm lùi | e2db3ab |
| 28 | **Triệt tiêu lỗ hổng quét mã QR cũ đã hết hạn / bị chụp gửi đi**: Bổ sung kiểm tra hết hạn nghiêm ngặt (Strict TTL & Outdated QR check) trong `touchSessionScan`, `createQrSession` và `verifyFaceAndUnlock`; tự động hủy diệt ngay lập tức mọi mã QR cũ chưa quét khi Kiosk sinh mã mới; chặn đứng 100% việc dùng ảnh chụp mã cũ quét lại sau khi màn hình đã đổi mã | 33ef71b, 8e0f360 |
| 29 | **Nâng cấp Kiosk Agent (Chờ mạng, tự mở lại khi có mạng, sửa bàn phím IT) & Đối soát lịch trực Realtime**: Kiểm tra có mạng tới máy chủ mới khởi động Kiosk khi mở máy (chống lỗi màn hình trắng); tự động bật lại Kiosk khi mạng phục hồi; mở khóa bàn phím khi kỹ thuật viên IT mở hộp thoại nhập PIN khẩn cấp qua cầu nối `/it-mode`; đồng bộ realtime 100% lịch trực qua SSE `SCHEDULE_UPDATED` và chu kỳ đệm 10s; tự động khóa màn hình và chuyển ca trực của bác sĩ kế tiếp ngay sau khi hết giờ ca trực + ân hạn | b1c89f2 |
| 30 | **SQL Console quản trị**: trang `/quan-tri/truy-van-sql`, schema browser, SELECT/WITH/EXPLAIN read-only, INSERT/UPDATE/DELETE transactional (lý do + `THUC THI`, WHERE bắt buộc), xuất Excel/CSV/JSON; chỉ `ADMIN`/`SUPER_ADMIN`, timeout, chống nhiều lệnh/DDL/ghi audit-migration và audit `SQL_CONSOLE`; không migration, không hồi tố dữ liệu | `36eb44a` |
| 31 | **SQL Console — lọc nhanh kết quả**: lọc tức thời, không phân biệt hoa/thường hoặc dấu tiếng Việt trong tối đa 1.000 dòng xem trước; hiển thị số dòng khớp/trạng thái rỗng, không gọi lại API, không đổi SQL, dữ liệu CSDL hoặc tệp xuất | `03513a9` |
| 32 | **Ổn định bố cục iPhone sau đăng nhập**: app shell dùng viewport ổn định `svh`; chỉ vùng nội dung cuộn, header/footer giữ vị trí; chặn Safari tự đổi cỡ chữ gây nhảy bố cục và cuộn ngang; trang đăng nhập/trạng thái nạp cũng dùng `svh` | (commit này) |
| 33 | **QLBS Kiosk 2.0.6 — cài certificate LAN thuận tiện nhưng an toàn**: chỉ cần chép public `QLBS_Server_Trust.cer` vào ZIP gốc rồi chạy BAT; script kiểm tra certificate không có private key/còn hạn, trust vào LocalMachine Root rồi mở luồng Kiosk có TLS chuẩn. Vẫn hỗ trợ gói riêng pin SHA-256/URL/phòng để triển khai hàng loạt; không tải certificate qua LAN và không bỏ TLS validation | (commit này) |
| 34 | **Menu trái thu gọn theo phân hệ + bản in chung cho mọi phân hệ/bảng**: nhóm phân hệ bấm để mở/đóng, nhớ trạng thái, tự mở nhóm hiện tại, tìm chức năng; nguồn dữ liệu “Chọn bảng” không cần SQL (máy chủ sinh SQL an toàn), tab Trường theo đúng nguồn của mẫu (hết trường HSBA ở mẫu công việc), mã phân hệ/loại chứng từ tự do; không migration, mẫu cũ không đổi | `8d22d29` |
| 35 | **In tại chỗ ở từng màn hình (bỏ menu “In ấn & báo cáo” `/in-an`)**: nút `PrintButton` dạng split-button ▾ — chọn mẫu theo loại chứng từ (mặc định/đề xuất theo khoa, nhớ lựa chọn), In ngay/Xem trước, số bản (1–50), tuỳ chọn riêng màn hình, link sửa/tạo mẫu (có quyền); trình thiết kế hiện trường dữ liệu màn hình truyền sẵn theo `docType` (không cần SQL); deep link `/quan-tri/mau-in?edit=|new=1&docType=&module=&from=|docType=`; menu Quản trị gom 5 nhóm con thu gọn; Sơ đồ quan hệ CSDL thành ERD (zoom/kéo/vừa màn hình, bấm bảng sáng liên kết); không migration | (commit này) |
| 36 | **Chấm công trực — nghỉ bù trực ngày liền sau & Ngày công theo khoa**: nghỉ bù (vai trò REST) chỉ hợp lệ ngay ngày liền sau ca Trực (mọi khoa, qua được tháng), tổng nghỉ trong ngày ≤ số Trực ngày trước, bỏ/đổi Trực khi hôm sau có nghỉ bù bị chặn (`attendance-metrics.ts pairAttendanceRest`, kiểm tra trong `save()` chỉ chặn khi phát sinh/tăng phần sai); bỏ quy tắc số dư tích lũy & nhãn “Nghỉ bù trực còn lại”; biến `SYS_NGHI_BU_TRUC_NGAY_THUONG/NGHI/LE` (mã cũ `SYS_NGHI_TRUC_*`, `SYS_NGHI_TANG_CUONG_*`=0, `SYS_CON_DUOC_BU` vẫn tính ngầm — `ATTENDANCE_LEGACY_METRIC_KEYS`); `SYS_NGAY_CONG` chỉ tính ngày nhân viên thuộc khoa (`memberDates` từ `duty_attendance_department_assignments`); board trả `dutyDates`, `memberDays`; migration `0048` chỉ sửa cấu hình công thức/tên cột | (commit này) |
| 37 | **In lịch bác sĩ khám = văn bản “DANH SÁCH Bác sĩ ngồi khám bệnh” + lịch học CBNV**: `GET /duty/periods/:id/print` (duty.view, `copies`) dựng PDF bằng **pdfmake** (`duty/duty-schedule-print.ts`, font Tinos/Times từ `fontRegistry`; bảng có colSpan/rowSpan) — `DutySchedulePrintService` lấy `DutyService.grid` + `StaffLearningService.printRange` (null khi không có `staff-learning.view` → bỏ phần 2; ghi chú lịch học in “Tên (ghi chú)” trong ô ngày — `learnerText`); tiêu đề từ settings `hospital.parentName/name/place`, `print.dutyScheduleDocNo/Title` (trống → mặc định); nút In ở `lich-truc/page.tsx` bỏ `screenPrintOption`, chỉ còn tuỳ chọn này + mẫu thiết kế LICH_KHAM | (commit này) |
| 38 | **Nghỉ bù trực chỉ vào ngày làm việc + làm nổi bật dòng bảng chấm công**: `pairAttendanceRest({ isWorkingDay })` → `nonWorkingDay` (Thứ Bảy/Chủ nhật không làm bù, ngày lễ) = excess; `calculateAttendanceMetrics` cảnh báo “nghỉ bù vào ngày nghỉ/lễ”; `save()` tải lễ/ngày làm bù của các ngày đang sửa, chặn lỗi mới (dữ liệu cũ vẫn sửa ô khác). UI: `frontend/src/lib/duty-attendance-rest.ts` (`restEntryState`, ẩn NB/NB2 ngày nghỉ/lễ; làm nổi bật giao điểm dòng × cột: `attendanceHoverCss(dates)` sinh CSS trong `<style>` cạnh bảng — dòng `tr:is(:hover,:focus-within)` nền + vạch trái/phải, cột theo `table[data-hcol]` (đặt qua DOM bằng `setAttendanceHoverColumn`, không render lại) nền + vạch trên/dưới, ô giao khung 2px; th/td ngày mang `data-col`, tiêu đề ngày `data-col-top`; inset box-shadow, không opacity) — test `duty-attendance-rest-ui.test.ts` | `ba59be6`, `5cde91e` |
| 39 | **Sổ thiết bị CNTT (DSMay)** (chép từ `qlbv2`): migration `0049_so_thiet_bi_cntt.sql` (bảng mới `asset_register_columns`, `asset_register_rows` — chỉ thêm, không đụng dữ liệu cũ); `asset-register.service.ts`, `ds-may.ts` (đọc tiêu đề nhiều tầng `Nhóm › Tiêu chí`), `keyed-workbook.ts` (tải sổ gốc có cột “Mã tài sản QLBV”, giữ sheet/VBA/công thức), `asset-register-sync.ts` (sửa hồ sơ/chứng từ → cập nhật ô DSMay); nhập Excel tài sản tự nhận sheet `DSMay`; trang `/tai-san/so-may`, `register-editor.tsx`; Ctrl+K tìm chức năng, link “Đến nội dung chính”. Thư viện mới `jszip`, `@xmldom/xmldom`. Test `backend/test/asset-register.test.ts` | `6a999f4` |
| 40 | **Sổ thiết bị CNTT — liên kết dữ liệu cũ, bảng kiểu Excel, KK_THTB**: migration `0050_so_thiet_bi_lien_ket.sql` (chỉ thêm: cột `sort_order/data_type/options/hidden/note` cho `asset_register_columns`; bảng `asset_register_aliases` (DEPT/CATEGORY/FUNDING), `asset_models` (DMMay); gộp cột rác `Mở rộng › Cột N` vào Ghi chú, bỏ “Sai”). Backend: `ds-may.ts` (vai trò cột `columnRole`, kiểu/danh sách chọn mặc định theo Data Validation, chuẩn hoá “mua lẻ/Sừa chữa/Di chuyển/máy tính”, `applyFormulas`, `qualityMismatch`, `parseDmMay`, `parseDsKhoa`, `defaultDsKhoa`), `register-matching.ts` (đối chiếu khoa/loại/nguồn KP, không tạo khoa), `asset-register.service.ts` (nhập: khoa, loại qua DMMay, vị trí tự tạo dưới khoa, nguồn KP, nguyên giá, ngày, trạng thái, tình trạng; `relink`, `mapping`/`setAlias`, `sheet`, `summary` KK_THTB, `schema`/`saveColumn`, xuất Excel đúng mẫu: tiêu đề Phụ lục 1.18, 3 tầng gộp, hàng ký hiệu, công thức sống, sheet KK_THTB/DMMay/dskhoa/DS thanh ly), route `GET register/sheet|schema|summary|models|mapping`, `PUT register/schema|mapping`, `POST register/relink?dryRun=`; `readTabularSheet(..., extraSheets)` đọc DMMay+dskhoa cùng lúc; sync web→sổ ghi mã khoa theo alias. Frontend `/tai-san/so-may`: tab Sổ DSMay (`register-sheet.tsx`: cuộn ảo, tiêu đề 3 tầng, STT, cố định cột, lọc từng cột `=x >0 - *`, sắp xếp, nhóm theo khoa/loại, dòng Cộng, sửa tại ô + phím tắt, toàn màn hình), Tổng hợp KK_THTB, Đối chiếu danh mục (+ Liên kết lại), Danh mục máy, Tiêu chí; hộp nhập hiển thị đối chiếu & chọn khoa chưa khớp. Test thêm 3 ca trong `asset-register.test.ts` | `c785e4e` |
| 41 | **Chấm công trực — nới điều kiện nghỉ bù trực qua cuối tuần/ngày lễ** (giữ quy tắc ngày liền sau, không migration): nghỉ bù được nhập vào ngày làm việc đầu tiên sau ca Trực — `restDutyWindow(restDate, isWorkingDay)` lùi từ ngày liền trước qua chuỗi ngày nghỉ/lễ tới ngày làm việc gần nhất; `nextRestDate`; `pairAttendanceRest` trả `dutyDates`, `allocations` (ưu tiên ca gần nhất → kết quả cũ đúng quy tắc giữ nguyên phân loại; nghỉ bù Thứ Hai cũ sau Trực T6 trước bị cảnh báo nay được tính); `save()` nạp lịch lễ/làm bù ±45 ngày quanh ô sửa, ô ảnh hưởng = ngày sửa + `nextRestDate`, thông báo nêu ngày được phép; board `dates[].restDutyDates`, `dutyDates` lùi đủ khoảng của ngày 1; UI `restEntryState` dùng `restDutyDates`; cập nhật HDSD mục 12. Test thêm ở `duty-attendance-metrics`, `-rest-validation`, `-rest-ui` | `115f37e` |
| 42 | **Nghỉ bù trực — nhiều ca Trực không cộng dồn** (theo yêu cầu người dùng): `pairAttendanceRest` mức bù `duty` = max ca Trực của một ngày trong khoảng (không cộng); thêm `dutyDays`; thông báo “Các ca Trực ngày … chỉ cho phép nhập nghỉ bù vào ngày … một lần (chọn NB hoặc NB2), không cộng dồn”; bỏ một trong các ca Trực vẫn được nếu còn ca khác làm căn cứ; HDSD mục 12 | `62b32b0` |
| 43 | **Tài sản — Sổ quản lý (thay "Sổ CNTT nhập DS máy")**: migration `0051_so_quan_ly_tai_san.sql` (chỉ thêm, chạy lại an toàn): bảng `asset_books` (mã, tiền tố mã, khoa quản lý, `fields`/`hidden_fields`/`tx_types`/`options` jsonb) + `asset_book_members` (QUAN_LY/DUYET/XEM); cột `book_id` cho assets/categories/models/transactions; cột assets `hostname`, `acquisition_method`, `managing_agency`, `quality_grade`, `model_id`; sổ mặc định CHUNG/CNTT/DUOC_TB (trang bị quân y + TBYT); chuyển dữ liệu DSMay cũ vào hồ sơ (bảng `asset_register_*` giữ lại chỉ đọc để đối chiếu). Mã tài sản `<tiền tố sổ>-<tiền tố loại>-NNNNNN` không đổi; `recode-legacy` chuẩn hoá mã DS-… (giữ mã cũ ở mã vạch). Nhập/xuất: mẫu chuẩn theo sổ (`/assets/import/template?book=`) gồm Thiết bị/Danh mục loại/Mẫu máy/Khoa/Vị trí, tạo loại–mẫu máy–vị trí mới, tách từng chiếc, nhận ra máy theo mã/serial/Tên máy BV, nguyên tử. Chứng từ: một sổ/chứng từ, duyệt theo thành viên sổ, NANG_CAP/NIEM_CAT/MO_NIEM_CAT; báo cáo + lịch bảo trì + in tem + kiểm kê (`scope.bookIds`) lọc theo sổ. Frontend: trang `/tai-san/so-quan-ly` (cấu hình sổ, trường, thành viên), `BookTabs` ở danh sách/nghiệp vụ/bảo trì/in tem, danh mục Mẫu máy, form + chi tiết theo trường của sổ; bỏ `/tai-san/so-may` và `asset-register*`. HDSD `docs/HUONG-DAN-TAI-SAN-SO-QUAN-LY.md`. Test `asset-books.test.ts` (6 ca) thay `asset-register.test.ts` | `593257b` |
| 44 | **Nghỉ bù trực "trừ lần"** (thay quy tắc ngày làm việc đầu tiên sau ca Trực — dòng 41/42): NB/NB2 nhập tự do vào ngày làm việc bất kỳ sau ca Trực; mỗi lần trừ ca Trực GẦN NHẤT còn chưa bù & còn hạn (phân loại theo ca đó); không vượt số ca Trực (chặn khi lưu, kể cả bỏ ca Trực / nhập nghỉ bù sớm hơn làm nghỉ bù sau mất căn cứ); mỗi ngày ≤ 1; T7/CN/lễ vẫn cấm. `attendance-metrics.ts`: `allocateAttendanceRest`, `attendanceRestCredits` (ngày nào còn nhập được + ca sẽ bị trừ → payload `restCredits`, `restExpiry`), `restCreditValid`; biến mới `SYS_TRUC_CHUA_NGHI_BU`. Cấu hình `dutyAttendance.restExpiry` (Cấu hình → Chấm công): `MONTH_BRIDGE` mặc định (trong tháng; ca Trực mà ngày làm việc kế tiếp sang tháng mới được bù đúng ngày đó), `NEXT_MONTH`, `NONE`. Bỏ `dates[].restDutyDates`. Dữ liệu cũ sai chỉ cảnh báo, sửa ô khác vẫn được. HDSD mục 12 | `30c5808` |
| 45 | **NB2 dùng trọn 1 ca Trực + cầu nối cuối tháng + Danh mục Loại nhân viên**: (a) mỗi NB/NB2 trừ TRỌN một ca Trực (NB2 không còn "nửa ca bù sau"; số ngày nghỉ bù NB2 vẫn 0,5). (b) `MONTH_BRIDGE`: ca Trực cuối tháng (ngày làm việc kế tiếp sang tháng mới) được bù bằng LẦN NB/NB2 ĐẦU TIÊN của tháng sau vào ngày làm việc bất kỳ, lần đó ưu tiên trừ ca cuối tháng trước (`firstRestInMonth`). (c) Migration `0052_danh_muc_loai_nhan_vien.sql`: bảng `employee_types` (seed QUAN_NHAN, HOP_DONG), `users.employee_type_id` NULL được (FK SET NULL) → người dùng cũ không đổi; quyền `employee_type.view/create/update/delete` cấp theo quyền `job_title` tương ứng. Module `employee-types` (`GET /employee-types/options` chỉ cần đăng nhập; xoá bị chặn khi có người dùng). Trang `/quan-tri/loai-nhan-vien`; form người dùng có ô Loại nhân viên, danh sách có cột. Bảng chấm công (màn hình/Excel/Word/PDF) cột *Loại nhân viên* sau Chức vụ, bật/tắt `dutyAttendance.showEmployeeType` (mặc định bật). Lưu ý SQL: subquery tương quan phải ghi `"users"."employee_type_id"` (drizzle bỏ tiền tố bảng khi select 1 bảng). Test mới `employee-types.test.ts`; 9 test PGlite áp thêm 0052. HDSD §8 + §12, PHAN-QUYEN §9 | `39cb7a4` |
| 46 | **Ca Trực cuối cùng của tháng được cầu sang tháng sau + mặc định Loại nhân viên khi tạo người dùng**: (a) MONTH_BRIDGE mở rộng: ca Trực mới nhất của tháng (không nhất thiết ngày cuối tháng; VD Trực 28/07 là ca cuối cùng của tháng 7 nếu sau đó không còn ca Trực nào trong tháng) được bù bởi lần NB/NB2 đầu tiên của tháng sau — `restCreditValid` thêm cờ `isLastDutyOfMonth` (do `allocateAttendanceRest` tính từ toàn bộ lịch Trực), giữ nguyên điều kiện cũ (ngày làm việc kế tiếp sang tháng sau) nên mọi ca trước đây cầu được vẫn cầu được; lần đầu tháng sau vẫn ưu tiên trừ ca cuối cùng của tháng trước. Nhãn hạn đổi "cuối tháng" → "cuối cùng của tháng" (backend + frontend + HDSD mục 12). (b) Form người dùng (`/quan-tri/nguoi-dung`): khi tạo mới, Loại nhân viên mặc định là Nhân viên hợp đồng (mã `HOP_DONG`) nếu chưa chọn chức vụ kiêm nhiệm; sửa hồ sơ giữ nguyên giá trị cũ. Không migration, không đổi dữ liệu cũ. Test: backend 243 (thêm 2 ca: metrics + validation), Playwright desktop/mobile (form mặc định, bảng chấm công không lỗi/tràn) | (commit này) |
| 47 | **Cầu nối tháng xét theo LẦN NHẬP ĐẦU TIÊN của tháng mới**: mốc "lần nhập đầu tiên" không chỉ là nghỉ bù mà là **ca Trực hoặc nghỉ bù** đầu tiên của tháng (ca Trực tính mọi ngày kể cả T7/CN; nghỉ bù chỉ tính ngày làm việc). Nhánh 1 — lần nhập đầu tiên tháng mới là NB/NB2 → lần đó bù cho **ca Trực cuối cùng của tháng cũ** (ưu tiên trừ ca này), các lần sau trừ ca gần nhất. Nhánh 2 — lần nhập đầu tiên tháng mới là **ca Trực** → ca Trực cuối tháng cũ **hết hạn ngay**, phần mềm chỉ tính 1 ca Trực của tháng mới (**không cộng dồn** 1 ca tháng cũ + 1 ca tháng mới); các NB sau đó chỉ trừ ca tháng mới, ca tháng cũ vẫn hiện ở *Trực chưa nghỉ bù* của tháng cũ. Nhánh 3 — đầu tháng chưa nhập gì → ca cuối tháng cũ còn hạn tới lần nhập đầu tiên. Sửa `allocateAttendanceRest`: `firstRestByMonth` → `firstPairingByMonth`. Nhãn hạn nghỉ bù + HDSD §12 cập nhật theo. Test: metrics +2 nhóm (5 tình huống), validation +1 test service (2 chiều trên PGlite), 2 test cũ đổi kỳ vọng theo luật mới; backend 245/245 (chạy `--test-concurrency=1` vì sandbox 2 GB RAM); kiểm chứng API thật trên Postgres: NB 01/02 bù ca 31/01, còn khi nhập Trực 01/02 trước thì NB 03/02 bị chặn đúng thông điệp | (commit này) |
| 48 | **Huỷ chứng từ tài sản ĐÃ DUYỆT (hoàn tác) + thông báo xoá nêu rõ vướng mắc**: (a) `POST /asset-transactions/:id/cancel-approved` (quyền `asset.transaction.approve`) — hoàn tác nghiệp vụ đã áp dụng bằng đúng ảnh chụp `before` của `asset_transaction_items`, ghi dòng thời gian `TRANSACTION_CANCEL`, chứng từ → `DA_HUY`, lưu lý do vào `note`, báo cho người lập. Chặn: không phải trạng thái ĐÃ DUYỆT, chứng từ GHI_TANG, thiếu lý do, không có quyền duyệt sổ, **còn chứng từ đã duyệt sau đó** (phải huỷ chứng từ mới nhất trước), **đã chốt kỳ khấu hao sau ngày chứng từ**. `detail()` trả thêm `can.cancelApproved`. (b) `AssetsService.remove` khi bị khoá nay liệt kê cụ thể mã chứng từ đã duyệt + kỳ khấu hao đã chốt và hướng dẫn 3 bước (Nghiệp vụ → Huỷ chứng từ đã duyệt → xoá lại), thay cho câu chung "Hãy lập chứng từ Thanh lý". (c) UI: nút **Huỷ chứng từ đã duyệt** trên trang chứng từ + hộp thoại nhập lý do (mô tả rõ sẽ hoàn tác gì); hộp thoại Xoá ở hồ sơ tài sản nêu đúng đường xử lý. HDSD mục 8b bổ sung khối "Xoá một tài sản đã lỡ tạo". Test: `asset-books.test.ts` +2 test (xoá bị chặn + thông báo; huỷ → hoàn tác → xoá được; chặn khi còn chứng từ sau). Backend 89/89 + 158/158 = 247 test đạt (chạy 2 nhóm do sandbox 2 GB RAM); `next build` phải đặt `NODE_OPTIONS=--max-old-space-size=900`. E2E API thật: 409 kèm thông báo → huỷ → DELETE 200 → 404. Playwright desktop/mobile thấy nút, 0 pageerror | (commit này) |
| 49 | **Sửa API không khởi động sau cập nhật (curl lặp "Failed to connect 127.0.0.1:4000")**: (1) `asset-audit.service.ts` nhập `import type { DbService }` → Nest không tiêm được (`Nest can't resolve dependencies of the AssetAuditService (?)`), API sập ngay khi khởi động — sửa thành import thường; test tĩnh mới `nest-di-runtime-imports.test.ts` quét mọi service/controller (tsx/esbuild không phát decorator metadata nên test khác không bắt được). (2) Migration `0054_bo_rang_buoc_xoa_mem_tai_san.sql`: bỏ `assets_deleted_not_active` (0053) vì chặn chức năng Xoá tài sản (xoá mềm giữ trạng thái). (3) `AssetAuditService.write(entry, user, tx?)` ghi CÙNG giao dịch, bọc SAVEPOINT (trước dùng kết nối riêng → treo PGlite, cạn pool khi nhập hàng loạt, nhật ký còn khi rollback). (4) Test: asset-books áp 0053+0054; property test invariant 4 đổi theo 0054 (chạy với `ASSET_TEST_DB`); duty-schedule-print thêm signerTitle/signerName. (5) `update.sh`: không in lỗi curl mỗi lần thử, in tiến độ 15s, phát hiện container `qlbs-api` restart liên tục → dừng chờ sớm + in 60 dòng log; mã HTTP rỗng coi là 000; fake curl trả `%{http_code}`; +2 test (14/14). Kiểm chứng: Postgres 17 thật + Redis, migrate 0001→0054 (kể cả dữ liệu tài sản sai lịch sử), seed, `node dist/main.js` NODE_ENV=production → /health ok; tạo/sửa/tìm/xoá tài sản qua API. Backend 267/267, next build OK | (commit này) |

Sao lưu: job `BACKUP_HANG_NGAY` 23:30, giữ 14 bản, tệp `qlbs-<stamp>[-label].json.gz` v2.

### Trang Người dùng & vai trò trực — quy tắc duy trì
- `/quan-tri/nguoi-dung` dùng thẻ nhân sự trên mobile và bảng đầy đủ từ breakpoint `sm`; thanh tìm kiếm luôn xuống hàng riêng trên mobile, không được che khuất. Bộ lọc nâng cao phải được đặt ngoài header của `CrudTable`, hoạt động được với thao tác thêm điều kiện và không gây tràn ngang.
- `backend/drizzle/0023_gan_vai_tro_truc_cho_bac_si.sql` chỉ **bổ sung** (không thay thế) `NHAN_VIEN_TRUC` cho người dùng chưa xoá có chức danh `Bác sĩ` hoặc `Bác Sỹ`; câu lệnh có thể chạy lặp an toàn.
- Tạo/sửa tài khoản, thay thế danh sách vai trò và nhập Excel/CSV cũng phải tự giữ vai trò `NHAN_VIEN_TRUC` cho đúng chức danh Bác sĩ. Không suy rộng quy tắc này sang các chức danh có chứa chữ “bác sĩ” như `Bác sĩ CKI` nếu danh mục chưa được người dùng yêu cầu.

### Theo dõi xác thực & hồ sơ khuôn mặt — quy tắc duy trì
- PIN IT chỉ được dùng khi đối soát online có ca công bố/chốt đang diễn ra và vẫn phải bị thu hồi theo ranh giới ca/lịch. Mỗi lần mở khẩn cấp phải ghi bền vững sự kiện `IT_EMERGENCY_PIN`/`EMERGENCY_OVERRIDE` gắn với các phân công đang chịu tác động, phát realtime cho điều phối và hiển thị tại `/lich-truc/theo-doi-xac-thuc` là **“Mở khẩn cấp IT”** kèm thời điểm.
- **Không bao giờ** tính PIN IT là sinh trắc học, không đặt `verified=true`, không hiện “Đã xác thực” do PIN, không cấp điểm tin cậy AI. Nếu sau đó bác sĩ xác thực khuôn mặt thật, màn hình có thể hiển thị cả xác thực và ghi chú đã từng mở IT.
- Đăng ký khuôn mặt tại `/ca-nhan` phải yêu cầu người dùng **bấm trực tiếp** “Bật Camera và cấp quyền” rồi mới gọi `getUserMedia`; không tự gọi trong `useEffect` khi dialog mở vì Safari iPhone có thể không hiện hộp thoại cấp quyền. Giữ `playsInline`, camera trước `facingMode: user`, phát hiện lỗi HTTPS/quyền/camera bận rõ ràng, và dừng stream khi đóng/đổi chế độ/chụp xong.
- Khi sửa các luồng này: chạy PGlite/Kiosk regression, runtime API tạo sự kiện PIN IT và xác nhận monitor vẫn `verified=false` nhưng có `itOverrideAt`; Playwright desktop/mobile trang theo dõi và giả lập iPhone cho điều kiện không gọi camera tự động, gọi đúng một lần sau thao tác bấm; kiểm tra không tràn ngang/console error.

### PWA cài ứng dụng & lịch trực trên di động — quy tắc duy trì
- QLBS là PWA cài được khi chạy bằng **HTTPS**: giữ `frontend/src/app/manifest.ts`, icon PNG `public/icons/pwa-192.png`/`pwa-512.png` và `public/sw.js`. Service worker không được cache dữ liệu nghiệp vụ, phiên đăng nhập hoặc API y tế; nó chỉ cung cấp điều kiện cài ứng dụng, mọi dữ liệu luôn đi mạng bình thường.
- `PwaInstallPrompt` KHÔNG hiển thị lời mời/bảng thông báo cài ứng dụng (người dùng yêu cầu bỏ vì hiện mỗi lần tải trang). Component chỉ đăng ký service worker (trừ /kiosk, /scan) và chặn `beforeinstallprompt` để Chrome/Android không tự bật thanh gợi ý cài; ai muốn vẫn tự cài qua menu trình duyệt. Không thêm lại banner cài đặt.
- `/lich-truc` trên mobile là luồng: chọn tuần → chọn ngày → chạm thẻ phòng. Duy trì thẻ ngày cuộn ngang, thẻ phòng dễ chạm, nhãn số vị trí thiếu và bộ lọc **vị trí cần xếp**; không được tạo tràn ngang hay bắt người dùng đọc lưới tuần desktop trên điện thoại.
- `NGUOI_XEP_LICH_TRUC_KHOA` (và luồng `DEPT` không có `duty.manage-all`) thao tác được **mọi phòng khám**: không được kiểm tra `duty_rooms.department_id` để chặn tạo/sửa/xoá ô, xếp/gỡ hoặc lấy ứng viên. Thay vào đó máy chủ phải lọc và tái kiểm tra nhân viên theo `users.department_id ∈ user_department_scopes`, kể cả khi gọi API trực tiếp; mọi ràng buộc ca/giờ/nghỉ/chức danh vẫn giữ. Khi xếp bởi vai trò này, không áp quy tắc khác khoa so với phòng vì phòng là tài nguyên dùng chung.
- Duyệt nghỉ/bận và đổi/nhường của người xếp lịch khoa cũng theo **khoa của nhân viên/yêu cầu**, không theo khoa gắn trên phòng. Theo dõi xác thực Kiosk vẫn giữ phạm vi phòng/khoa cũ để không nới quyền dữ liệu nhạy cảm.
- Ràng buộc mặc định của **kỳ lịch mới**: `maxShiftsPerDay`, `maxHoursPerDay`, `maxHoursPerWeek`, `minRestHours`, `maxShiftsPerPeriod`, `maxNightShiftsPerPeriod` đều là `0` (= không giới hạn). Không hồi tố kỳ lịch đã có vì mỗi kỳ lưu bộ quy tắc riêng. Ràng buộc ca đêm liền kề ca khác vẫn là chặn cứng dù `minRestHours=0`.
- `duty_slots.requiredCount` là **chỉ tiêu** người trực, không phải trần của phân công trực tiếp: người có quyền `duty.manage`, gồm `NGUOI_XEP_LICH_TRUC_KHOA` trong phạm vi nhân sự khoa mình, có thể thêm nhiều người khác nhau vào cùng một ô. Tự đăng ký vẫn tôn trọng chỉ tiêu; trùng giờ, trùng cùng ô, nghỉ phép, chức danh, kỳ chốt/quá ca và các ràng buộc của kỳ vẫn giữ. Kiosk trả/hiển thị `currentScheduledStaff` gồm toàn bộ người trực đang hoạt động; bất kỳ người nào trong danh sách hợp lệ đều có thể xác thực khuôn mặt và mở đúng máy trạm.
- Khi mở `/lich-truc`, mặc định phải chọn kỳ giao với **tuần ISO hiện tại** (kể cả `NHAP` nếu API đã trả về cho người quản lý), trước khi fallback về kỳ chứa hôm nay/kỳ công bố sắp tới. Điều này tránh tuần mới rơi về lịch công bố tuần trước và vẫn đúng khi lịch tuần kết thúc Thứ 7.
- Khi sửa các phần trên: chạy tuần tự backend `npm test && npm run build`, frontend `npm run typecheck && npm run build`, `git diff --check`; Playwright xác nhận manifest + service worker, banner hiện khi chưa cài/ẩn ở standalone, desktop/mobile lịch trực, bộ lọc vị trí thiếu, không console/pageerror hoặc tràn ngang.

## 5. Kiến trúc tham chiếu nhanh (bản in · lịch trực)

### Bản in (Yêu cầu 10)

- **Font** `backend/src/infra/rendering/font-registry.ts`: mặc định `Times New Roman`; ưu tiên font tải lên ở `STORAGE_DIR/fonts` (VPS: `data/uploads/fonts`), fallback nhúng sẵn Tinos/Arimo/Cousine (`backend/assets/fonts`, OFL). Tự nạp lại mỗi 5s. API: `GET/POST/DELETE /print/fonts`, `GET /print/fonts/file`.
- **Renderer** `backend/src/infra/rendering/pdf-renderer.ts` (`renderPrintDocument`): toạ độ mm; phần tử `text|field|table|line|rect|image|pageNumber|datetime|qrcode|barcode|signature`; `{path}` interpolate, `formatValue`, anchor header/footer, `repeatOnEveryPage`, `visibleWhen`, `autoShrink`, bảng nhiều trang (`dataSource`, zebra, totalRow, pushDown), watermark, pageNumbering, `data.system.{day,month,year,date,datetime,page,pages}`. Mọi PDF (HSBA, báo cáo) đi qua renderer này.
- **Dữ liệu in HSBA**: `hsba.service.ts buildPrintData` → `request.*`, field trải phẳng, `signature[stepKey].{fullName,signedTime,…}`; endpoint `GET /hsba/requests/:id/print-data`.
- **Frontend** `frontend/src/components/printing/`:
  - `print-designer.tsx` — khung toàn màn hình (`fixed inset-0 z-[45]`): ribbon Trang chủ/Chèn/Bố trí/Trang in/Xem, cột trái (Công cụ/Trường/Đối tượng/Trang/JSON), inspector phải, thanh trạng thái, phím tắt, menu chuột phải, history (apply/live/commit), clipboard localStorage `qlbs.print.clipboard`.
  - `designer-canvas.tsx` (thước, lưới, marquee, smart guides, resize, sửa chữ trực tiếp, `DND_MIME`), `element-view.tsx` (vẽ phần tử giống PDF), `designer-inspector.tsx`, `preview-dialog.tsx` (dữ liệu mẫu/phiếu HSBA thật/JSON), `font-manager.tsx`, `print-fonts.ts` (`usePrintFonts`), `print-format.ts` (`buildSampleData`, format), `print-types.ts`.
  - Trang `frontend/src/app/(app)/quan-tri/mau-in/page.tsx`: danh sách mẫu + mở designer; "Thông tin mẫu" là dialog; lưu giữ designer mở.
- **Nguồn dữ liệu chung cho mọi phân hệ (không gắn cứng):**
  - `backend/src/modules/printing/print-query-builder.ts`: truy vấn `builder` (bảng → cột/agg → lọc giá trị|`:param` → sort/limit/`scopeColumn`) — máy chủ sinh SQL (định danh `^[a-z_][a-z0-9_]*$` luôn quote, giá trị escape), vẫn qua `assertSafePrintSql`. `normalizeSqlSource` luôn sinh lại `sql` từ `builder`; lưu mẫu lưu bản đã chuẩn hoá. Nhãn cột tiếng Việt: `schema-comments` → PHRASES/WORDS.
  - API: `POST /print/fields` (trường theo nguồn của mẫu, `limit 0`, người không có `print.datasource.sql` chỉ xem SQL đã lưu), `GET /print/modules` (mã phân hệ tự do — `print-modules.ts normalizeModuleCode`), `GET /print/available?module=` (mẫu ban hành có nguồn SQL, lọc theo khoa), `GET /print/sql/catalog` có `label/fieldType/scopeColumn`.
  - Frontend: `print-fields.ts` (`buildFieldCatalog`, `usePrintFields`, `makeTableElement`; trường HSBA chỉ khi module=HSBA), `query-builder-editor.tsx`. `PrintModule` là chuỗi tự do — **không thêm danh sách cứng phân hệ/loại chứng từ ở frontend**.
  - Test: `backend/test/print-query-builder.test.ts`.
- **QUY ƯỚC IN TẠI CHỖ (bắt buộc cho mọi chức năng in hiện có và sau này) — KHÔNG có menu in tập trung:**
  - Mỗi chỗ in dùng `<PrintButton docType="X" … />` (`frontend/src/components/printing/print-button.tsx`): split-button, dropdown liệt kê mẫu cùng `docType` (`GET /print/choices?docType=&departmentId=` → `items/recommended/points`, quyền `print.render.view`), chọn In ngay / Xem trước, số bản, nhớ mẫu ở localStorage `qlbs.print.<docType>`, link “Sửa mẫu / Tạo mẫu mới” (quyền `print.template.*`), phím tắt (`hotkey`).
  - Màn hình tự gửi dữ liệu (biên bản tài sản/kiểm kê, báo cáo, HSBA) truyền `templatePath(templateId)`; backend chọn mẫu bằng `printing/template-pick.ts pickTemplate(db, docType, {templateId, departmentId, fallback})` và nhân bản bằng `pdf-copies.ts applyCopies` (`?copies=`). Mẫu tự lấy dữ liệu (SQL/Chọn bảng) chạy `POST /print/templates/:id/render {params, copies}` (`print-actions.ts`).
  - Bố cục dựng sẵn / in nhanh màn hình là `systemOptions` (`pdfPath` hoặc `run`); `window.print()` **chỉ** được gọi trong `components/printing/` (`screenPrintOption()`).
  - Điểm in khai báo ở `backend/src/modules/printing/print-points.ts` `PRINT_POINTS` (docType, module, nhãn, màn hình, trường dữ liệu màn hình truyền sẵn → tab Trường của trình thiết kế qua `POST /print/fields {docType}`). Thêm chức năng in mới = thêm 1 điểm vào `PRINT_POINTS` + đặt `<PrintButton docType=…>`; test `backend/test/print-points.test.ts` kiểm tra quy ước (không `/in-an`, không `window.print()` ngoài thư mục printing, mọi docType đã khai báo).
  - `PrintParamsHost` gắn toàn cục ở `app/(app)/layout.tsx`.
- **Menu Quản trị**: `NavItem.children` lồng nhiều cấp; `sidebar.tsx renderItems` đệ quy, nhớ mở/đóng khoá `sub:<cha>/<nhãn>`. Thêm trang quản trị mới → đặt vào nhóm con phù hợp trong `nav.ts` (Tổ chức & danh mục / Người dùng & phân quyền / Biểu mẫu & tiện ích / Vận hành hệ thống / Công cụ dữ liệu).
- **Sơ đồ quan hệ CSDL** `/quan-tri/so-do-csdl` → `components/admin/erd-diagram.tsx` (SVG, đọc `GET /admin/sql/schema` có `comment` bảng/cột từ `schema-comments.ts`): tô màu theo nhóm tiền tố bảng, zoom/kéo/chụm, kéo thả bảng (lưu `qlbs.erd.layout.v1`), minimap, tìm bảng, chỉ bảng liên quan, toàn màn hình; phím Esc/F/+/−.
- **Sidebar**: mỗi `NAV_GROUPS` (có `icon`, `collapsible`) là nhóm thu gọn; nhớ trong localStorage `qlbs.sidebar.open` khoá `group:<label>`; tự mở nhóm chứa trang hiện tại; ô tìm chức năng (không dấu).

### Lịch trực khám bệnh — tham chiếu nhanh
- Lõi thuần `backend/src/modules/duty/duty-rules.ts` (`evaluateCandidate`, `shiftInterval`, `isNightWindow`, `normalizeRules`): mọi thời điểm theo Asia/Bangkok (+07:00); kiểm thử `backend/test/duty-rules.test.ts` (`npm test`).
- Service: `duty-core.service.ts` (phạm vi quyền, nạp theo lô và `evaluatePairs`, thông báo sau commit, nhật ký, realtime topic `duty`), `duty.service.ts` (kỳ, ô, phân công, lưới, nghỉ phép, tổng hợp giờ, Excel), `duty-request.service.ts` (nhường/đổi/ngoại lệ/điều chỉnh), `duty-catalog.service.ts` (danh mục). Controller: `duty.controller.ts`, `duty-request.controller.ts`, `duty-catalog.controller.ts`.
- Khoá: transaction + `FOR UPDATE` trên ô + `pg_advisory_xact_lock(9301, userId)`, luôn theo thứ tự id tăng dần; truyền `tx` vào hàm nội bộ.
- Migration `backend/drizzle/0015_lich_truc.sql` (idempotent: bảng, khoá, quyền `duty.*`, vai trò `DIEU_PHOI_TRUC` và `NHAN_VIEN_TRUC`, gán quyền cho vai trò cũ). Seed: `seed-data.ts` (quyền, vai trò, danh mục mặc định `DEFAULT_DUTY_*`) và `scripts/seed.ts` (`seedDutyCatalog`, chỉ thêm mục còn thiếu).
- Từ điển dữ liệu: ghi chú các bảng/cột `duty_*` nằm trong `backend/src/db/schema-comments.ts`.
- Migration `0016_lich_truc_xoa_ky.sql` (nhật ký giữ khi xoá kỳ: FK `ON DELETE SET NULL`; ràng buộc `NOT VALID`: ngày bắt đầu ≤ kết thúc, màu dạng #RRGGBB) và `0017_lich_truc_mau_ca.sql` (đổi màu mặc định cũ của S/C/CD/D sang bảng màu mới; ca đã đổi màu giữ nguyên).
- Xoá cả kỳ: `POST /duty/periods/:id/delete` (quyền `duty.period.manage`, body `{reason, confirmName}`); khoá tư vấn `pg_advisory_xact_lock(9300)` khi tạo/đổi khoảng ngày kỳ lịch.
- Giao diện: bảng màu `frontend/src/components/shared/color-picker.tsx` (kiểu `color` của CrudTable, `SHIFT_PALETTE` trong `lib/duty.ts`); hộp thoại `components/duty/delete-period-dialog.tsx`; lớp chủ đề `.duty-theme` (layout `/lich-truc`) trong `globals.css`.
- Kiểm thử: `node .ai/examples/duty-api-test.mjs` (API :4000, 94 kiểm tra, tự dọn dữ liệu kiểm thử sót, chạy lặp được) và `.ai/examples/duty-ui-test.mjs` (Playwright, chụp ảnh `/tmp/shots`, kiểm tra quyền hiển thị, bảng màu không tràn, hộp thoại xoá; báo lỗi console).

### Tích hợp máy khoá phòng khám (Yêu cầu 15)
- Module `backend/src/modules/integration/`: `integration-key.guard.ts` (`Authorization: Bearer qlbs_int_…`, so khớp băm SHA-256, `@RequireIntegrationScope`, `INTEGRATION_ALLOWED_IPS`), `integration-duty.service.ts` (truy vấn lịch; không lọc cờ `active` của ca; nghỉ phép giao từ ngày trực đến ngày kết thúc ca), `integration-time.ts` (đọc `at`: không múi giờ = Bangkok; ngày ứng viên = hôm nay và hôm trước; phủ ca nửa mở), `integration.controller.ts` (`@Public()` + guard khoá, không dùng JWT), `integration-keys.ts` (sinh và băm khoá).
- CSDL: bảng `integration_keys` trong `backend/src/db/schema/integration.ts`; migration `drizzle/0018_tich_hop_lich_truc.sql` (không có trong `_journal.json`, giống 0015–0017); mô tả trong `schema-comments.ts`.
- CLI: `backend/scripts/integration-key.ts`, chạy bằng `npm run integration:key -- …`. Khoá đầy đủ chỉ in một lần.
- Phía máy khoá (thư mục `/home/user/phongkham-unlock/`, không phải git): `server/qlbs_client.py` (HTTPS, thời gian chờ, lỗi là từ chối), `UNLOCK_SCHEDULE_SOURCE=csv|qlbs`, `admin.py link-doctor/link-room/qlbs-check/qlbs-roster`, `tests/test_qlbs.py`.
- Kiểm thử: `npm test` 29/29; `node .ai/examples/integration-api-test.mjs` 51/51; `duty-api-test.mjs` 94/94; `duty-ui-test.mjs` 7/7.


## 6. Việc đang mở / đề xuất
> Các mục dưới đây là ghi chép lịch sử của Yêu cầu 13–16 (đều đã push). **Việc đang mở hiện hành nằm ở mục 0.**

### Yêu cầu 16 (lượt này): Hiện đại hoá phân hệ lịch trực tuần (tự động tuần ISO, sao chép ô trực, bộ lọc lịch sử)
Nguyên văn (tóm): Khắc phục việc phải nhập lặp lại ngày tháng, tên kỳ, mốc khoá; thêm tính năng tự động phát hiện tuần ISO, tạo tuần 1-chạm, sao chép ô trực từ tuần trước (kèm/không kèm bác sĩ); tổ chức lịch sử khoa học theo Năm/Tháng/Trạng thái và nhảy nhanh về tuần hiện tại; bảo toàn tương thích 100% với kiosk điểm danh và đối soát ca trực.

**Đã làm:**
- **Backend**:
  + Thêm các hàm toán học ngày tuần chuẩn ISO 8601: `isoWeekNumber(ymd)`, `isoWeekRange(year, week)`, `smartPeriodTitle(start, end)`, `defaultLockAt(startDate)` (17h00 Chủ nhật ngay trước tuần trực).
  + Thêm API `GET /api/duty/periods/suggest-next`: tự động phát hiện tuần kế tiếp từ kỳ gần nhất hoặc ngày hiện tại, tính mốc khoá và sinh tên kỳ chuẩn.
  + Mở rộng `POST /api/duty/periods` hỗ trợ `autoGenerateSlots` (tự sinh ô từ danh mục phòng/ca/vai trò) và `copyFromPeriodId` (sao chép ô + phân công).
  + Thêm API `POST /api/duty/periods/:id/clone`: nhân bản nhanh 1-chạm sang tuần tiếp theo (hoặc tuần chỉ định) kèm tuỳ chọn sao chép người trực.
  + Bổ sung bộ lọc cho `GET /api/duty/periods`: lọc theo `year`, `month`, `status` (`NHAP`, `CONG_BO`, `DA_CHOT`, `CURRENT`), `search` theo tên kỳ.
- **Frontend**:
  + Thanh điều hướng tuần thông minh: "Tuần trước", "Tuần tiếp", "Về tuần này" và chỉ báo "Đang diễn ra" (CurrentWeekBadge).
  + Nút "Tạo tuần tiếp theo" 1-chạm: tự động gợi ý thông số, sinh tiêu đề chuẩn hóa, cho phép sao chép cấu trúc từ tuần gần nhất.
  + Hộp thoại tạo kỳ lịch mới: hỗ trợ 2 chế độ (Chọn theo Tuần ISO tự động tính ngày hoặc Chọn ngày tùy ý); tích hợp sao chép ô trực từ tuần trước hoặc tự động sinh từ danh mục.
  + Hộp thoại nhân bản kỳ trực: thao tác 1-chạm trực tiếp trên từng dòng danh sách kỳ lịch.
  + Bộ lọc lịch sử kỳ lịch đa chiều: lọc theo Năm, Tháng, Trạng thái (kèm tab "Tuần hiện tại") và tìm kiếm nhanh; thanh tiến độ % lấp đầy ô trực (progress bar trực quan).
  + Dropdown chọn kỳ lịch nhóm theo Năm, gắn nhãn tuần ISO và huy hiệu "Đang diễn ra".
- **Kiểm thử**:
  + Unit tests đầy đủ: `npm test` 21/21 passed (`backend/test/duty-rules.test.ts`).
  + Sửa lỗi biên dịch `nest build`: bảng `users` dùng `users.active = true` và `users.deletedAt IS NULL` thay vì `users.status`.
- **Tương thích**: Giữ nguyên toàn bộ schema DB hiện tại, không ảnh hưởng đến API Kiosk điểm danh, thuật toán đối soát hay quy tắc phân quyền.
### Yêu cầu 15 (lượt này): API lịch trực cho máy khoá phòng khám
Nguyên văn (tóm): "Giờ đã có lịch trực bác sĩ trên VPS. Lấy nó làm API để lấy danh sách lịch trực cho ứng dụng khoá màn hình phòng khám (codebase `/home/user/phongkham-unlock/`, cài trên VPS khác), để giải quyết vấn đề ban đầu."

**Đã làm:**
- QLBS: API chỉ đọc `GET /api/integration/duty/on-duty?room=&at=`, `/roster?from=&to=&room=`, `/rooms`; khoá API `qlbs_int_…` (băm SHA-256, phạm vi `duty:read`, thu hồi); `INTEGRATION_ALLOWED_IPS` tuỳ chọn; migration 0018; từ điển dữ liệu; tài liệu `docs/API.md` (mục "Tích hợp máy khoá phòng khám").
- Máy khoá: nguồn `qlbs` (`UNLOCK_SCHEDULE_SOURCE`, `UNLOCK_QLBS_URL/KEY/TIMEOUT/CAFILE`); mọi quyết định (tạo yêu cầu, hiện tuỳ chọn, nhận chữ ký) hỏi QLBS tại thời điểm đó; lỗi hoặc hết giờ là từ chối (503 `schedule_unavailable`); cột `doctors.qlbs_username` và `rooms.qlbs_room_code` (tự nâng cấp CSDL cũ); lệnh `admin.py link-doctor`, `link-room`, `qlbs-check`, `qlbs-roster`; `import-schedule` và `assign` bị khoá khi nguồn là QLBS; README mục 4A.

**Kiểm thử đã chạy:** `npm test` 29/29 (backend); `integration-api-test.mjs` 51/51; `duty-api-test.mjs` 94/94; `duty-ui-test.mjs` 7/7; máy khoá `unittest` 59/59; kiểm chứng chéo với API QLBS đang chạy 28/28 (đúng người được mở, người chưa liên kết bị chặn, ca đã hết không mở, khoá sai/đã thu hồi bị từ chối, khoá không lộ trong nhật ký, lệnh CLI hoạt động). Kịch bản chéo: `/home/user/phongkham-unlock/tests/kiem_chung_qlbs.py` (cần `QLBS_ADMIN_PASS`, `QLBS_BACKEND_DIR`; chỉ chạy trên môi trường thử). Thực nghiệm IP: gọi qua web (Next, :3000) và trực tiếp (:4000) cho kết quả giống nhau.

**Lỗi đã gặp và sửa:** (1) lọc `duty_shift_types.active` làm mất phân công ca đêm đã công bố (ca `D` đang tắt trong seed): đã bỏ lọc theo ca, có kiểm thử; (2) client Python không đọc khung `{success,data}` của QLBS: đã sửa và có test.

**Quyết định cần người dùng biết:** ca đã tắt trong danh mục vẫn được tính nếu đã công bố/chốt; phòng đã đóng và nhân sự đã vô hiệu hoá bị loại; nghỉ phép giao với ngày trực hoặc ngày kết thúc ca thì loại khỏi `on-duty`; `at` không ghi múi giờ là giờ Bangkok; `roster` tối đa 31 ngày.

**Chưa làm / lưu ý:**
- **Đã push** lên `origin/main` (2026-10-09). (Bản vá dự phòng cũ đã xoá khi dọn workspace.)
- VPS chưa cập nhật. Sau khi push: `cd /opt/qlbs && sudo bash deploy/update.sh --backup` (migration 0018 chạy khi container khởi động).
- Trên VPS QLBS: tạo khoá (`npm run integration:key -- create --name "Máy khóa phòng khám"`), đặt `INTEGRATION_ALLOWED_IPS` bằng IP công khai của máy khoá (tuỳ chọn, nên có).
- Chưa thử trên Windows và trên điện thoại thật; chưa thử với HTTPS thật của bệnh viện.



### Yêu cầu 14b (lượt này): siết ràng buộc, xoá cả kỳ lịch, bảng màu ca, giao diện ngọc lam
Nguyên văn (tóm): người dùng đồng ý phương án đề xuất (nhân viên thường chỉ đăng ký/nhường/đổi ca của mình; tổng hợp giờ và trang quản lý chỉ người quản lý); chọn màu ca bằng bảng màu thay vì gõ mã; cho xoá cả kỳ lịch (trước đây chỉ xoá được kỳ nháp rỗng); tối ưu ràng buộc và logic cho chặt chẽ; giao diện tông màu tươi mát, phù hợp y khoa.

**Đã làm:**
- Quyền: nhân viên thường không vào được trang Kỳ lịch và Danh mục (kể cả nhập URL); tổng hợp giờ (`/periods/:id/summary`), tab Giờ trực và nhật ký chỉ người quản lý. Nghỉ phép vẫn do nhân viên tự khai (chọn theo khuyến nghị).
- Xoá cả kỳ lịch: `POST /duty/periods/:id/delete {reason, confirmName}`; chặn nếu đã có ca đã diễn ra hoặc đang diễn ra; báo nhân viên đã được xếp (kỳ đã công bố); nhật ký giữ lại (`duty_logs.period_id` về NULL, hành động `PERIOD_DELETE`).
- Ràng buộc mới: kỳ không trùng ngày (khoá tư vấn 9300); mở đăng ký trước mốc chốt; không đánh dấu ngày nghỉ khi đã có ô; không đổi giờ/ca đêm của ca đang dùng; không đổi chức danh của vai trò đang dùng; nghỉ phép không trùng khoảng đã khai và không khai ngày đã qua; CHECK ngày và màu (NOT VALID).
- Màu ca: bảng 12 màu (`SHIFT_PALETTE`) + "Màu khác"; mặc định ca mới ngọc lam `#0F766E`; migration 0017 đổi màu mặc định cũ của S/C/CD/D.
- Giao diện: lớp `.duty-theme` cho khu Lịch trực (nút chính, banner, chỉ số, dải nền ngọc lam nhạt); hộp thoại xoá kỳ có cảnh báo và gõ lại tên.

**Kiểm thử đã chạy:** `npm test` 20/20 (thêm `rangesOverlap`); `duty-api-test.mjs` 94/94 (chạy lặp hai lần đều đạt); `duty-ui-test.mjs` 7/7, không lỗi console; `tsc` backend và frontend, `nest build`, `next build` đạt; migrate 0016–0017 áp dụng trên DB phát triển; nhật ký `PERIOD_DELETE` còn sau khi xoá kỳ.

**Chưa làm / lưu ý:** đã push lên `main` (xem mục chờ người dùng); VPS chưa cập nhật; chưa bấm thử trên trình duyệt thật các luồng xếp người, nhường, duyệt (đã kiểm qua API).

### Yêu cầu 14 (đã làm): Lịch trực khám bệnh
Nguyên văn (tóm): đọc STATE và codebase `pvminh94/qlbv`; viết trang "lịch trực khám bệnh" để nhập lịch trực; đầy đủ tính năng chuẩn chuyên nghiệp; có thời gian chốt lịch; khi sự cố đổi người trực ngoài dự kiến thì báo KHTH, KHTH có tài khoản đổi trực để xử lý ngoại lệ; chủ động thêm ràng buộc thực tế; cấu hình linh động (danh mục phòng khám và danh mục ca trực); giao diện thương mại, đẹp, responsive; thông suốt.

**Đã làm:** backend, migration, quyền, vai trò, danh mục mặc định, từ điển dữ liệu, giao diện `/lich-truc/*` (lưới tuần; trên điện thoại hiển thị theo ngày), nhóm menu "Lịch trực", tài liệu `docs/API.md` (mục Lịch trực), `PHAN-QUYEN.md` (§8), `KIEN-TRUC.md` (§8), `HUONG-DAN-SU-DUNG.md` (§11).

**Kiểm thử đã chạy:** `npm test` 19/19 (lõi ràng buộc); `duty-api-test.mjs` 77/77 (kể cả nhường, đổi hai chiều, ngoại lệ sau chốt, điều chỉnh, mở chốt theo mốc thời gian, xuất Excel, phân quyền 403); `next build` đạt; Playwright chụp 7 trang máy tính và điện thoại, không có lỗi console.

**Giả định cần người dùng xác nhận (đã đặt làm mặc định, sửa được trong Danh mục / Kỳ lịch):**
- Ca: S 07:00–12:00, C 12:00–17:00, CD 07:00–17:00; ca đêm D 17:00–07:00 đang TẮT.
- 15 phòng "Phòng khám số 1…15" là placeholder, chưa gắn khoa. Cần khai báo phòng thật và khoa quản lý; phòng chưa gắn khoa chỉ Điều phối toàn viện xếp được.
- Ràng buộc mặc định: nghỉ tối thiểu 12 giờ giữa hai ca; ≤10 giờ/ngày; ≤48 giờ/tuần; khác khoa chỉ cảnh báo; đổi/nhường ca cần duyệt; ca sáng + chiều liền nhau được phép (theo mẫu lịch thật); tự đăng ký bật.
- Ai được cấp `DIEU_PHOI_TRUC` (tài khoản đổi trực của KHTH) và `NHAN_VIEN_TRUC` (bác sĩ, điều dưỡng).

**Chưa làm / lưu ý:**
- Thông báo dùng trung tâm thông báo trong ứng dụng; chưa kiểm chứng kênh ngoài (email, Zalo) trong luồng lịch trực.
- Playwright mới chụp ảnh và kiểm tra không lỗi console các trang chính; luồng hộp thoại (xếp người, nhường ca, duyệt) kiểm thử qua API, chưa bấm thử trên trình duyệt thật.
- Giai đoạn 2 (chưa bắt đầu): máy chủ sinh trắc học (khuôn mặt…), dashboard quản lý máy chủ, app tại máy phòng bác sĩ. Điểm tích hợp đã định: "ai đang trực phòng X tại thời điểm T" từ `duty_assignments` ⋈ `duty_slots` ⋈ `duty_shift_types`.

### Việc chờ người dùng
- ~~Yêu cầu 15 — cần token để push~~ → đã push từ lâu (lịch sử). Việc chờ hiện hành xem **mục 0**.
- **Dự án máy khoá — thông tin cần cho lần triển khai:** tên miền HTTPS của QLBS (đường dẫn API), IP công khai của VPS máy khoá, mã phòng QLBS nếu khác mã phòng bên máy khoá, `username` QLBS của từng bác sĩ. Câu hỏi (a)–(i) vẫn chưa trả lời.
- **Cập nhật VPS**: commit đã push lên `main`; VPS chưa cập nhật. Chạy `cd /opt/qlbs && sudo bash deploy/update.sh --backup` (migration 0015–0017 chạy khi container khởi động).
- **Thu hồi GitHub token**: token dùng để push phiên này đã được dán trong chat, nên cần thu hồi. Token không được lưu trong sandbox, git remote hay repo.
- **Chính sách xoá kỳ đã có ca**: hiện chặn (409) nếu có phân công có ngày ≤ hôm nay (giờ Bangkok). Chờ người dùng quyết định có cho phép xoá không và điều kiện.
- **Đã chọn theo khuyến nghị** (người dùng đồng ý, không trả lời form): nhân viên thường tự khai nghỉ phép; tổng hợp giờ trực chỉ người quản lý xem.
- **Dự án máy phòng khám mở khoá tự động** (ngoài repo, `/home/user/phongkham-unlock/`): vẫn còn hiệu lực, chưa là trọng tâm. Chưa trả lời: (a) phần mềm khám bệnh là app cài máy hay web; (b) bác sĩ có tài khoản riêng hay dùng chung; (c) iPhone hay Android, có chấp nhận Face ID hoặc vân tay; (d) hostname nội bộ và chứng chỉ HTTPS; (e) dải IP Wi-Fi nhân viên; (f) xác nhận S = sáng, C = chiều, ô không tiền tố = cả ngày, có lấy Thứ 7 không, mốc 12:00; (g) số phòng chính xác; (h) có VM Windows 10 Pro không; (i) khi bác sĩ rời phòng có cần khoá lại không. Ràng buộc đã biết: không webcam, không Bluetooth, Windows 10 Pro, tự code (không dựa Assigned Access hay Shell Launcher); mở máy chỉ khi đúng bác sĩ được xếp đúng phòng và đúng ca; mỗi yêu cầu dùng một lần, hạn khoảng 60 giây; có nhật ký.
- **Chưa rõ:** có gộp phần tài liệu và tài sản đang dở trong `STATE.md` thành một mục hay không.

### Yêu cầu 13 (GĐ1–GĐ3b đã có commit, xem mục 4): Phân hệ QUẢN LÝ TÀI SẢN + báo cáo/dashboard + realtime + làm lại RBAC
Nguyên văn: "viết tiếp phân hệ quản lý tài sản chuyên nghiệp, chi tiết, chuyên sâu, barcode, kiểm kê, in tem… tích hợp đồng bộ, logic với tính năng hiện tại, thêm phần quản lý tạo, edit report, dashboard cho từng phân hệ… cực đẹp chuyên nghiệp, đồng bộ thời gian thực…, cải tiến user, role, permission dễ nhìn, logic, chuyên sâu".

**Quyết định của người dùng (ask_user):**
- Thứ tự: GĐ1 lõi tài sản (✅ xong) → **GĐ2 kiểm kê (quét camera offline rồi đồng bộ + máy quét), bảo trì/sửa chữa kế hoạch, báo cáo tài sản** → GĐ3 trình tạo báo cáo + dashboard mọi phân hệ + realtime → GĐ4 làm lại User/Role/Permission. Mỗi GĐ = 1 lần push, test kỹ.
- Khấu hao: cả hao mòn năm TT23, đường thẳng tháng, số dư giảm dần — cấu hình theo loại/từng tài sản.
- In tem: máy in nhiệt + decal A4. Quét: camera + máy quét USB/BT. Phạm vi: mọi loại tài sản (TBYT: rủi ro A–D, số lưu hành, kiểm định/bảo dưỡng).

**GĐ1 đã làm (tham chiếu):**
- Backend `backend/src/modules/assets/`: `assets.service` (phạm vi khoa: `asset.view-all` hoặc departmentIds hoặc custodian=mình; trường CONTROLLED bị khoá khi `hasHistory`), `asset-transactions.service` (NHAP→CHO_DUYET→DA_DUYET/TU_CHOI/DA_HUY, duyệt khoá dòng FOR UPDATE), `asset-depreciation.service` + `depreciation.ts` (đã kiểm chứng số liệu), `asset-labels.service` (THERMAL/SHEET, đổi tiền tố binding `rN.`), `asset-voucher.service` + `asset-voucher-template.ts` (biên bản `BIEN_BAN_TAI_SAN`), `asset-io.service` (import dry-run/export), `asset-catalogs.service`.
- Mẫu in seed: `TEM_TAI_SAN`, `BIEN_BAN_TAI_SAN` (module `ASSET`). Cấu hình mới: `hospital.parentName`, `hospital.place`.
- Frontend: `lib/assets.ts`, `components/assets/{asset-ui,asset-form,asset-import}.tsx`, trang `app/(app)/tai-san/{page,danh-sach,[id],nghiep-vu,nghiep-vu/tao-moi,nghiep-vu/[id],khau-hao,in-tem,tra-cuu,danh-muc}`, `app/(app)/ts/[code]`. Màu nhấn teal-600. Menu nhóm "Quản lý tài sản".
- Test: `node .ai/examples/asset-api-test.mjs` (48 ca) và `node .ai/examples/asset-ui-test.js` (Playwright, ảnh `/tmp/shots/a*.png`).
- Bẫy: `.env` dev `DB_POOL_MAX=1` → **không dùng `this.db.db` trong `transaction()`**, luôn truyền `tx`; POST trả file cần `@HttpCode(200)`; lỗi Drizzle xem `e.cause`.

- (Đề xuất, chờ người dùng) Script chép bản sao lưu sang NAS/cloud — cần người dùng cho biết đích đến.

**GĐ2 — ghi chú kỹ thuật:**
- Kiểm kê offline: khoá `(inventoryId, clientId)` ở `asset_inventory_scans`; reconciliation `inventoryResultOf()` trong `asset-inventory.service.ts`. Dòng "thiếu" khi finish được đánh `method=AUTO` để reopen trả về `CHUA_KIEM` nguyên trạng (không đụng dòng đã quét/đã có chứng từ).
- Resolve: `DIEU_CHUYEN/CAP_PHAT/THIET_B*` tự chọn loại theo hướng (kho→khoa=CAP_PHAT, khoa→kho=THU_HOI, sai vị trí=DIEU_CHUYEN); một dòng chỉ lập 1 chứng từ (`resolutionTxId`).
- Báo cáo: `ReportResult{columns,rows,summary,chart}`; dòng `_kind: group|subtotal|total`; renderer PDF đọc `row.__style` (đã vá `pdf-renderer.ts` — dòng nhóm in đậm, nền khác, không kẻ ô thụt sai).
- Lịch bảo trì: `schedule()` chiếu `next_* + interval` tới `to`; sự kiện `projected` (đường đứt). ICS sinh ở client (bảo trì page) — không cần thư viện.
- Nhắc hạn: dedupe theo `(userId, module=ASSET, entityId=ngày)` để chạy lại không gửi trùng.
