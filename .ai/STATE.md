# STATE.md — Bối cảnh làm việc QLBS (đọc đầu tiên khi mở phiên chat mới)

> **Cách dùng ở phiên mới:** gửi cho trợ lý câu:
> *"Clone git@github.com:phanvanminh020310-dot/qlbv.git về /home/user/qlbv, đọc `.ai/STATE.md` (mục 0 trước tiên) rồi làm tiếp: …"*
> Nếu workspace cũ còn, chỉ cần: *"Đọc /home/user/qlbv/.ai/STATE.md"*.
>
> **Trợ lý phải cập nhật tệp này** (mục 4, 5, 6) sau mỗi yêu cầu hoàn thành và commit cùng code.
> Luật làm việc: `AGENTS.md` (gốc repo). Lịch sử cũ: `.ai/LICH-SU.md` (chỉ tra khi cần).

---

## 0. TRẠNG THÁI MỚI NHẤT (cập nhật 08/12/2026 — đọc mục này trước)

- **TASK-001 (nhánh `arena/001-tim-kiem-vi-tri-ky`, chờ Muse):** ô chọn có tìm kiếm `components/ui/search-select.tsx` (`SearchSelect`, `SearchableSelect` thay trực tiếp `<Select>`) áp cho danh sách dài; vị trí ký Bảng tổng hợp kiểm kê lấy từ mẫu (khoá tuỳ ý + nút "+ Vị trí ký" trong Trình thiết kế), committee lưu `signTitle` = tên vị trí lúc lưu; sửa lỗi mất người quét khi sửa đợt. Số TASK tiếp theo: **002**.
- **Mới: quy trình Arena ↔ Muse** (`AGENTS.md` §0, `.ai/handoff/README.md`): Arena chỉ code trên nhánh `arena/*` + tạo `TASK-xxx.md`; Muse build/test/deploy, ghi kết quả, chỉ gộp `main` khi đạt.
- **Nâng cấp thương mại toàn codebase (08/12/2026):** đã deploy production `dexx` tới đợt 9 `7e8e5f5`: CI, bỏ `/files/` công khai, che secret, tách quyền backup, health tối thiểu, migration lock/checksum, xóa cache phiên, IAM chống leo thang, maker-checker tài sản/báo cáo, khóa dự án công việc, frontend headers/timeout, rate-limit đăng nhập IP, khóa kiosk avatar/quản trị, phạm vi khoa báo cáo, HSBA chống mạo danh/trả trái bước, chống race yêu cầu ca trực. AI đã khóa bằng shared secret. Còn mở: restore rehearsal staging, data-scope/audit/idempotency toàn hệ thống, cookie HttpOnly/CSRF, pin dependency AI, đa cơ sở/pháp nhân.

- **Mới nhất: chọn mẫu in cho Bảng tổng hợp kiểm kê + Hội đồng theo danh bạ.** `GET /asset-inventories/:id/summary-print?templateId=` kết xuất mẫu tương thích được chọn; thiếu mẫu, mẫu không tương thích hoặc lỗi chuẩn bị/render đều quay về PDF hệ thống. Choices in nhận nhiều `docType` phân cách bằng dấu phẩy, vẫn giữ lựa chọn PDF hệ thống và link tạo mẫu đúng loại. Hội đồng có thể chọn nhân sự, lưu `userId`/`positionKey` cùng ảnh chụp tên/chức vụ và vẫn giữ cấu trúc cũ; chức danh ký, cấp bậc được in theo dữ liệu. Mẫu mặc định A4 ngang ID 9103 đã xác minh 1 trang có bảng, tổng tiền và chữ ký. Không migration. Kiểm tra: backend typecheck + `nest build`; full suite 281 đạt, 0 lỗi, 9 bỏ qua; frontend typecheck + `next build`; Playwright UI dùng API mock, không có pageerror và đã kiểm tra payload lưu Hội đồng. PostgreSQL/Redis local không chạy, chưa xác minh DB thật. Đã commit/push mã lên nhánh `main` (commit tính năng `3188559`); chưa deploy.
- **Trước đó: hạn hoàn thành công việc:** tách ngày và giờ để việc chỉ chọn ngày không bị lưu thành không hạn; giờ trống mặc định 23:59 giờ Việt Nam; chặn nhập chưa đầy đủ, giữ không hạn khi bỏ trống, xoá ngày sẽ xoá giờ. Không migration, không sửa dữ liệu cũ; công việc đã lưu hạn trống phải nhập lại. Kiểm thử: bộ backend 264 đạt, 9 bỏ qua; kiểm thử mô phỏng liên quan 2 đạt; desktop 3 trường hợp mô phỏng; ảnh mobile đã xem, kiểm thử mobile tương tác chưa hoàn tất do môi trường chậm; backend/typecheck/build và frontend typecheck/build đã đạt trước chỉnh sửa xoá giờ khi xoá ngày. Theo yêu cầu mới, ưu tiên kiểm thử mô phỏng nhanh trong sandbox; chỉ dùng VPS để đọc/đối chiếu, không kiểm thử hoặc build trực tiếp trên VPS.

- **Repo:** `git@github.com:phanvanminh020310-dot/qlbv.git`, nhánh `main`. Commit tính năng mới nhất: **Word lịch khám giống bản In (A4 ngang) + khung chờ tải trang `PageLoading` + `AGENTS.md`** (mục 4 dòng 50, không migration; luật làm việc cho agent ở `AGENTS.md` — đọc trước tệp này); trước đó **Sửa API không khởi động sau cập nhật** (dòng 49, migration `0054`); trước đó **Huỷ chứng từ tài sản ĐÃ DUYỆT (hoàn tác) + thông báo xoá tài sản nêu rõ chứng từ vướng** (mục 4 dòng 48, không migration); trước đó **Cầu nối tháng theo LẦN NHẬP ĐẦU TIÊN của tháng mới** (dòng 47, không migration); trước đó **Ca Trực cuối cùng của tháng được cầu sang tháng sau + mặc định Loại nhân viên = Lao động hợp đồng khi tạo người dùng** (dòng 46, không migration); trước đó **NB2 dùng trọn ca + cầu nối cuối tháng + Danh mục Loại nhân viên** (dòng 45, migration `0052`, cấu hình `dutyAttendance.showEmployeeType`); trước đó **Nghỉ bù trực "trừ lần"** (dòng 44, `30c5808`), **Tài sản — Sổ quản lý** (dòng 43, migration `0051`), `62b32b0` nghỉ bù trực không cộng dồn (dòng 42), Nghỉ bù trực dời qua cuối tuần/ngày lễ (dòng 41); `c785e4e` Sổ thiết bị CNTT — liên kết dữ liệu cũ (dòng 40, migration `0050`), `6a999f4` (Sổ thiết bị CNTT DSMay — chép từ repo `qlbv2` commit `bd77fb3`), `5cde91e` (làm nổi bật giao điểm hàng × cột bảng chấm công trực), `ba59be6` (NB chỉ vào ngày làm việc), `c11024e`/`0543e68` (in lịch bác sĩ khám), `1baceb2` (quy tắc nghỉ bù trực ngày liền sau), `cef3b1e` (in tại chỗ), `4d53ec9` (Quản lý công việc). Backend **272 test** đạt; `nest build` + `next build` đạt.
- **Push:** SSH deploy key — sandbox này dùng `/home/user/.ssh/qlbv` (fingerprint `SHA256:20tWLnAjZzkHF/K/pLsejXAZWdroncL66r3zWs/JNPc`, title `arena-sandbox`, tạo 04/12/2026; `~/.ssh/config` đã trỏ `github.com` sang key này nên `git push` thường dùng được ngay). Môi trường khác có thể dùng key cũ `/home/user/.ssh/qlbv_github_persistent_deploy_ed25519` (`chmod 600` trước):
  `GIT_SSH_COMMAND='ssh -i /home/user/.ssh/qlbv -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new' git push git@github.com:phanvanminh020310-dot/qlbv.git HEAD:main`, rồi kiểm tra bằng `git ls-remote`. Commit với `-c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)"`.
- **Không stage:** `ARENA_HANDOFF.md`, `Huong_dan_khoa_nhap_bang_cham_cong.docx`, các thay đổi mode-only `deploy/*.sh` (chạy `chmod +x deploy/*.sh` trước commit để khỏi lẫn mode). Không sửa migration cũ `0037`, `0041`–`0043`. Migration mới nhất: `0054_bo_rang_buoc_xoa_mem_tai_san.sql`.
- **Repo phụ `qlbv2`:** `https://github.com/phanvanminh020310-dot/qlbv2` (công khai, bản sao của qlbv tách từ `5cde91e`, người dùng sửa phân hệ tài sản ở đó). Đọc/so sánh: `git fetch https://github.com/phanvanminh020310-dot/qlbv2.git main:refs/remotes/qlbv2/main` rồi `git log HEAD..qlbv2/main`; chép sang qlbv bằng `cherry-pick` + chạy đủ kiểm thử. Khoá SSH riêng cho qlbv2 (chỉ cần khi ghi hoặc repo chuyển private): `/home/user/.ssh/qlbv2_deploy_ed25519` (fingerprint `SHA256:KHnz6JpFzBHCV3A1nvblqG1SbLurPzS7cEZRJUJIH30`).
- **Báo cáo:** tiếng Việt, luôn kèm `cd /opt/qlbs && sudo bash deploy/update.sh`.

### Quy tắc nghiệp vụ người dùng đã chốt (còn hiệu lực)
- **Nghỉ bù trực (NB) — quy tắc “trừ lần” hiện hành** (thay mọi quy tắc cũ “ngày làm việc đầu tiên”/“không cộng dồn”): NB/NB2 nhập tự do vào bất kỳ ngày làm việc nào sau ca Trực (chỉ tính Trực, không tính TC); mỗi NB/NB2 dùng TRỌN một ca Trực chưa nghỉ gần nhất trước đó (cũng quyết định phân loại), NB2 không còn nửa ca dư; tổng NB không vượt số ca Trực; giá trị đếm NB = 1, NB2 = 0,5, tối đa 1/ngày. Cầu nối cuối tháng: lần NB/NB2 nhập ĐẦU TIÊN của tháng mới (ngày làm việc bất kỳ) nhận ca Trực cuối tháng trước. Hết hạn theo cấu hình `dutyAttendance.restExpiry` = MONTH_BRIDGE / NEXT_MONTH / NONE. Dư → `SYS_NGHI_BU_CHUA_GAN`, còn lại → `SYS_TRUC_CHUA_NGHI_BU`. Lịch sử đi theo người qua các khoa (`attendance-metrics.ts`). Badge “Nghỉ bù trực còn lại” đã bỏ, không thêm lại.
- **NB không được nhập vào ngày nghỉ** (ẩn trên UI, chặn khi lưu): Thứ Bảy và Chủ nhật (trừ khi là ngày làm bù), ngày lễ. Trực vẫn nhập được cuối tuần/lễ.
- **Rê chuột bảng chấm công:** hàng chỉ có vạch trái/phải (không viền trên/dưới), cột chỉ có vạch trên/dưới (không trái/phải), ô giao khung 2px + nền đậm; focus bàn phím cũng sáng; chạy trong toàn màn hình; không làm mờ nội dung. Code: `frontend/src/lib/duty-attendance-rest.ts` (`attendanceHoverCss`, `setAttendanceHoverColumn`), `cham-cong-truc/page.tsx`; test `backend/test/duty-attendance-rest-ui.test.ts`.
- Bố cục/nhóm bảng chấm công phải cấu hình được trên UI, không gắn cứng. Mẫu in/báo cáo thiết kế được trên UI cho mọi phân hệ.
- **In tại chỗ:** không có menu in tập trung; mỗi nút in là split-button ▾ (tuỳ chọn + link trình thiết kế) — áp dụng cho mọi chức năng in hiện có và sau này.
- **In lịch khám:** chỉ còn bản in gộp (“In nhanh lịch đang xem” đã bỏ); lịch học hiển thị “Tên (ghi chú)”.
- Không thêm lại banner/lời mời cài PWA.
- Mọi thay đổi: có test, không ảnh hưởng dữ liệu cũ, giữ deploy 1 lệnh `update.sh`.

### Tài sản CNTT — ĐÃ NHẬP XONG lên web (07/12/2026)
- Người dùng xác nhận tài sản CNTT đã import thành công vào QLBV. **Google Drive đã ngắt — không đọc lại file Excel CNTT**
  (quy tắc tiết kiệm token: `AGENTS.md` §8b). Chi tiết cách chuyển đổi DSMay cũ: `grep -n "DSMay" .ai/LICH-SU.md`.
- Truy cập VPS (chỉ đọc, chưa sửa gì): Tailscale + SSH vào máy **dexx** (100.116.178.55, LAN `.75`, user `dexx`) đã chạy;
  máy **qlbv** (100.68.51.66, production `.76`) chưa cài key — chỉ vào khi người dùng cho phép. Mọi thay đổi web/DB phải hỏi trước.

### Đang chờ người dùng trả lời
1. Có ẩn các chỉ số tích luỹ cũ (`SYS_TRUC_TICH_LUY`, …) không?
2. Có bỏ cột “Ghi chú” để trống trong bản in lịch khám không?
3. Có thêm cột Loại nhân viên vào file Excel nhập người dùng không?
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

> Chỉ giữ 5 dòng gần nhất. Dòng 1–45 (và chi tiết yêu cầu 13–16) ở `.ai/LICH-SU.md` — tra bằng `grep` khi cần.
> Thêm dòng mới vào cuối bảng này sau mỗi yêu cầu; khi quá ~8 dòng, chuyển các dòng cũ nhất sang `LICH-SU.md`.

| # | Nội dung | Commit |
|---|---|---|
| 46 | **Ca Trực cuối cùng của tháng được cầu sang tháng sau + mặc định Loại nhân viên khi tạo người dùng**: (a) MONTH_BRIDGE mở rộng: ca Trực mới nhất của tháng (không nhất thiết ngày cuối tháng; VD Trực 28/07 là ca cuối cùng của tháng 7 nếu sau đó không còn ca Trực nào trong tháng) được bù bởi lần NB/NB2 đầu tiên của tháng sau — `restCreditValid` thêm cờ `isLastDutyOfMonth` (do `allocateAttendanceRest` tính từ toàn bộ lịch Trực), giữ nguyên điều kiện cũ (ngày làm việc kế tiếp sang tháng sau) nên mọi ca trước đây cầu được vẫn cầu được; lần đầu tháng sau vẫn ưu tiên trừ ca cuối cùng của tháng trước. Nhãn hạn đổi "cuối tháng" → "cuối cùng của tháng" (backend + frontend + HDSD mục 12). (b) Form người dùng (`/quan-tri/nguoi-dung`): khi tạo mới, Loại nhân viên mặc định là Nhân viên hợp đồng (mã `HOP_DONG`) nếu chưa chọn chức vụ kiêm nhiệm; sửa hồ sơ giữ nguyên giá trị cũ. Không migration, không đổi dữ liệu cũ. Test: backend 243 (thêm 2 ca: metrics + validation), Playwright desktop/mobile (form mặc định, bảng chấm công không lỗi/tràn) | (commit này) |
| 47 | **Cầu nối tháng xét theo LẦN NHẬP ĐẦU TIÊN của tháng mới**: mốc "lần nhập đầu tiên" không chỉ là nghỉ bù mà là **ca Trực hoặc nghỉ bù** đầu tiên của tháng (ca Trực tính mọi ngày kể cả T7/CN; nghỉ bù chỉ tính ngày làm việc). Nhánh 1 — lần nhập đầu tiên tháng mới là NB/NB2 → lần đó bù cho **ca Trực cuối cùng của tháng cũ** (ưu tiên trừ ca này), các lần sau trừ ca gần nhất. Nhánh 2 — lần nhập đầu tiên tháng mới là **ca Trực** → ca Trực cuối tháng cũ **hết hạn ngay**, phần mềm chỉ tính 1 ca Trực của tháng mới (**không cộng dồn** 1 ca tháng cũ + 1 ca tháng mới); các NB sau đó chỉ trừ ca tháng mới, ca tháng cũ vẫn hiện ở *Trực chưa nghỉ bù* của tháng cũ. Nhánh 3 — đầu tháng chưa nhập gì → ca cuối tháng cũ còn hạn tới lần nhập đầu tiên. Sửa `allocateAttendanceRest`: `firstRestByMonth` → `firstPairingByMonth`. Nhãn hạn nghỉ bù + HDSD §12 cập nhật theo. Test: metrics +2 nhóm (5 tình huống), validation +1 test service (2 chiều trên PGlite), 2 test cũ đổi kỳ vọng theo luật mới; backend 245/245 (chạy `--test-concurrency=1` vì sandbox 2 GB RAM); kiểm chứng API thật trên Postgres: NB 01/02 bù ca 31/01, còn khi nhập Trực 01/02 trước thì NB 03/02 bị chặn đúng thông điệp | (commit này) |
| 48 | **Huỷ chứng từ tài sản ĐÃ DUYỆT (hoàn tác) + thông báo xoá nêu rõ vướng mắc**: (a) `POST /asset-transactions/:id/cancel-approved` (quyền `asset.transaction.approve`) — hoàn tác nghiệp vụ đã áp dụng bằng đúng ảnh chụp `before` của `asset_transaction_items`, ghi dòng thời gian `TRANSACTION_CANCEL`, chứng từ → `DA_HUY`, lưu lý do vào `note`, báo cho người lập. Chặn: không phải trạng thái ĐÃ DUYỆT, chứng từ GHI_TANG, thiếu lý do, không có quyền duyệt sổ, **còn chứng từ đã duyệt sau đó** (phải huỷ chứng từ mới nhất trước), **đã chốt kỳ khấu hao sau ngày chứng từ**. `detail()` trả thêm `can.cancelApproved`. (b) `AssetsService.remove` khi bị khoá nay liệt kê cụ thể mã chứng từ đã duyệt + kỳ khấu hao đã chốt và hướng dẫn 3 bước (Nghiệp vụ → Huỷ chứng từ đã duyệt → xoá lại), thay cho câu chung "Hãy lập chứng từ Thanh lý". (c) UI: nút **Huỷ chứng từ đã duyệt** trên trang chứng từ + hộp thoại nhập lý do (mô tả rõ sẽ hoàn tác gì); hộp thoại Xoá ở hồ sơ tài sản nêu đúng đường xử lý. HDSD mục 8b bổ sung khối "Xoá một tài sản đã lỡ tạo". Test: `asset-books.test.ts` +2 test (xoá bị chặn + thông báo; huỷ → hoàn tác → xoá được; chặn khi còn chứng từ sau). Backend 89/89 + 158/158 = 247 test đạt (chạy 2 nhóm do sandbox 2 GB RAM); `next build` phải đặt `NODE_OPTIONS=--max-old-space-size=900`. E2E API thật: 409 kèm thông báo → huỷ → DELETE 200 → 404. Playwright desktop/mobile thấy nút, 0 pageerror | (commit này) |
| 49 | **Sửa API không khởi động sau cập nhật (curl lặp "Failed to connect 127.0.0.1:4000")**: (1) `asset-audit.service.ts` nhập `import type { DbService }` → Nest không tiêm được (`Nest can't resolve dependencies of the AssetAuditService (?)`), API sập ngay khi khởi động — sửa thành import thường; test tĩnh mới `nest-di-runtime-imports.test.ts` quét mọi service/controller (tsx/esbuild không phát decorator metadata nên test khác không bắt được). (2) Migration `0054_bo_rang_buoc_xoa_mem_tai_san.sql`: bỏ `assets_deleted_not_active` (0053) vì chặn chức năng Xoá tài sản (xoá mềm giữ trạng thái). (3) `AssetAuditService.write(entry, user, tx?)` ghi CÙNG giao dịch, bọc SAVEPOINT (trước dùng kết nối riêng → treo PGlite, cạn pool khi nhập hàng loạt, nhật ký còn khi rollback). (4) Test: asset-books áp 0053+0054; property test invariant 4 đổi theo 0054 (chạy với `ASSET_TEST_DB`); duty-schedule-print thêm signerTitle/signerName. (5) `update.sh`: không in lỗi curl mỗi lần thử, in tiến độ 15s, phát hiện container `qlbs-api` restart liên tục → dừng chờ sớm + in 60 dòng log; mã HTTP rỗng coi là 000; fake curl trả `%{http_code}`; +2 test (14/14). Kiểm chứng: Postgres 17 thật + Redis, migrate 0001→0054 (kể cả dữ liệu tài sản sai lịch sử), seed, `node dist/main.js` NODE_ENV=production → /health ok; tạo/sửa/tìm/xoá tài sản qua API. Backend 267/267, next build OK | (commit này) |
| 50 | **Word lịch khám = bản In (A4 ngang) + khung chờ tải trang + AGENTS.md**: (1) Word “Danh sách bác sĩ ngồi khám bệnh” trước ra khổ DỌC (docx tự đổi chỗ width/height khi LANDSCAPE mà code truyền sẵn kích thước ngang) và lệch cột (thừa ô sau ô gộp `columnSpan`) — viết bộ chuyển mới `backend/src/infra/rendering/pdfmake-docx.ts` dịch thẳng định nghĩa pdfmake của bản in sang .docx (A4/hướng/lề, text/stack/columns/canvas line, bảng widths + lề ô, colSpan/rowSpan → gridSpan/vMerge, headerRows lặp, dontBreakRows); `duty-schedule-print-docx.ts` chỉ còn gọi `pdfmakeToDocx(buildSchedulePrintDoc(input))` → Word luôn giống PDF (đã render LibreOffice so từng trang). Test `duty-schedule-print-docx.test.ts` (pgSz 16838×11906 landscape, lưới cột mọi hàng, vMerge STT/Đơn vị/Ghi chú, nội dung, trường hợp rỗng). (2) Trắng ~2 s khi mở Bảng chấm công: do khối `Skeleton` màu #f1f5f9 trên nền #f8fafc gần như vô hình (không phải lỗi route) — component mới `frontend/src/components/ui/page-loading.tsx` (`<PageLoading label variant>`: vòng xoay + chữ, thanh chạy, khung xương có shimmer, thông báo khi tải lâu 1,5 s/10 s, không trễ hiện) dùng cho `cham-cong-truc`, `lich-truc/lich-hoc`, `cong-viec/[id]`, `cong-viec/du-an/[id]`, `tai-san/[id]`, `tai-san/nghiep-vu/[id]`, `tai-san/kiem-ke/[id]/quet` và `(app)/loading.tsx`; CSS `.qlbs-skel`/`.qlbs-page-loading` trong `globals.css`. Playwright (mạng chậm + CPU×4): khung chờ hiện từ ~0,9 s tới khi bảng hiện, không còn khoảng trắng. (3) `AGENTS.md` ở gốc repo: luật làm việc cho agent khác (giao tiếp, git, migration, Nest DI, kiểm thử, deploy, quy tắc sản phẩm, sandbox, checklist). Không migration. |

| 51 | **Hạn hoàn thành công việc:** tránh lưu mất hạn khi chỉ chọn ngày; tách ngày/giờ, giờ trống tính 23:59, chặn nhập chưa đầy đủ; không sửa dữ liệu cũ. Kiểm thử mô phỏng và hồi quy: xem mục 0; mobile tương tác chưa hoàn tất. | (commit này) |
| 52 | **Ẩn nút Word/PDF trên Bảng chấm công** (`188abc3`): chỉ còn nút Excel; PDF bố cục chuẩn vẫn ở ▾ của nút In. Test `duty-attendance-export-buttons.test.ts`. |
| 53 | **Mẫu tham khảo trình ký tài sản** (`9b25db8` + `69b699b`, rà soát/sửa 08/12/2026): mẫu `BIEN_BAN_TAI_SAN_TRINH_KY` (chứng từ, dọc) và `BIEN_BAN_KIEM_KE_TRINH_KY` (kiểm kê, ngang) do `scripts/seed-asset-presentation.ts` thêm khi khởi động (không ghi đè/không thành mặc định; `template-pick.ts` chỉ tự chọn khi người dùng đặt mặc định); báo cáo tài sản tách `asset-report-print.ts` (thêm Quốc hiệu, dòng "(Ký, ghi rõ họ tên)"). **Sửa khi rà soát:** bản 1 thay mất câu kết pháp lý "Biên bản được lập thành 02 bản…" → giữ lại, chèn "Hồ sơ kèm theo"/"Ý kiến, kiến nghị" bên dưới và dời khối duyệt/chữ ký; seed tự nâng cấp mẫu bản 1 chỉ khi người dùng chưa sửa (`updated_at = created_at`); sửa lỗi kiểu trong 2 tệp test (tsc toàn repo). Test `asset-presentation-templates.test.ts` (7 đạt). |
| 54 | **Bảng tổng hợp kiểm kê theo mẫu Excel giấy** (08/12/2026): bản in PDF mới A4 ngang `GET /asset-inventories/:id/summary-print` — `backend/src/modules/assets/asset-inventory-summary.ts` (pdfmake; tiêu đề 3 tầng + dòng đánh số A–E,1–19 lặp mỗi trang; chữ dọc bằng SVG font Times; nhóm I/II/III theo Nhóm mẫu máy → loại; dòng cộng nhóm tô cam; TỔNG CỘNG; "Thành tiền"; ngày; chữ ký từ Hội đồng kiểm kê gộp theo chức trách, Chủ tịch/Trưởng ban bên phải). Ánh xạ: SL sổ sách = expected; Tăng = ngày ghi tăng 01/01→ngày chốt; Giảm = THANH_LY/BAO_MAT đã duyệt trong kỳ thuộc phạm vi; đầu năm = sổ − tăng + giảm; thực tế/thành tiền = quét thấy; Thừa = THUA+KHONG_RO; phân cấp = tình trạng thực tế → quality_grade → tình trạng sổ; Kho đơn vị = TRONG_KHO/NIEM_CAT; Cơ sở SX = DANG_SUA_CHUA; Kho cấp bộ chưa theo dõi; Đề nghị điều đi = xử lý DIEU_CHUYEN; Xin thanh lý = CHO_THANH_LY/BAO_HONG. Chỉ đọc, không migration. Nút: chi tiết đợt kiểm kê → In biên bản ▾ "Bảng tổng hợp kiểm kê"; Báo cáo "Tổng hợp kết quả kiểm kê" → In PDF ▾ mỗi đợt. Test `asset-inventory-summary.test.ts` (5). **Vòng 2:** đợt chưa quét (toàn bộ CHUA_KIEM) → Thành tiền tạm tính theo sổ sách (ghi rõ dưới bảng), ô "-" canh giữa; dòng "Bằng chữ: … đồng." (`common/utils/vn-number-words.ts`); hội đồng thêm `rank` (cấp bậc) + `signTitle` (chức danh ký) trong jsonb committee (không migration, dữ liệu cũ {name,role,position} vẫn in) — khối ký 1 hàng chức danh IN HOA, khoảng ký, 1 hàng "Cấp bậc Họ tên", bỏ "(Ký, ghi rõ họ tên)", Chủ tịch cuối; form có sắp thứ tự ↑↓ + xem trước. |
| 55 | **Hoàn thiện Bảng tổng hợp kiểm kê theo mẫu in (08/12/2026):** chọn mẫu qua `templateId`, lỗi/mẫu không tương thích quay về PDF hệ thống; PrintButton hỗ trợ nhiều `docType`, luôn có PDF hệ thống và lựa chọn tạo mẫu; lưu Hội đồng có nhân sự `userId`/`positionKey`, snapshot tên/chức vụ, tương thích dữ liệu cũ. Co bảng + `meta.shrink` để tổng tiền/chữ ký cùng trang A4 ngang. Không migration. Hồi quy PDF xác nhận 1 trang và nội dung tổng/chữ ký; full backend 281 đạt, 9 bỏ qua; backend/frontend typecheck, backend/frontend build đạt; Playwright API mock xác nhận query, payload Hội đồng và không pageerror. PostgreSQL/Redis local không chạy; mã đã push lên `main` tại commit `3188559`, chưa deploy. |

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

Kiểm thử tương tác mobile đầy đủ cho biểu mẫu công việc khi môi trường cho phép. Xem mục 0 (“Đang chờ người dùng trả lời” và các đề xuất). Ghi chép cũ của yêu cầu 13–16: `.ai/LICH-SU.md` mục B.
