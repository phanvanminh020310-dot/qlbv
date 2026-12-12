# QLBV — Phase 0: kiểm kê và audit giao diện

**Ngày audit:** 2026-12-10  
**Branch / baseline:** `main`; các thay đổi audit/pilot hiện được commit và push theo từng task.
**Loại audit:** source audit + pilot browser checks với dữ liệu/API mock; không phải xác nhận visual toàn bộ route hoặc tích hợp backend thật.
**DB/deploy:** không truy cập, không sửa, không chạy migration hay `update.sh`; không deploy production.

---

## 1. Kết quả kiểm kê

Đếm tự động `frontend/src/app/**/page.tsx`: **71 route page**. Tổng hợp theo module:

| Module | Số route | Archetype chính | Ưu tiên audit |
|---|---:|---|---|
| Tài sản | 17 | dashboard, list, detail, inventory scan, transaction, report, catalog | P0/P1: số lượng lớn, nhiều hành động vòng đời/scan |
| Quản trị | 15 | CRUD, settings, audit, backup/restore, schema, SQL, printing | P0/P1: thao tác quyền/cấu hình/backup có rủi ro cao |
| Công việc | 10 | overview, list, Kanban, calendar, detail, project, report, template | P1: tương tác row/status/calendar cần nhất quán |
| Lịch trực | 7 | schedule grid, personal schedule, requests, period/catalog, tracking | P0/P1: xếp lịch, duyệt/đổi ca, nhiều trạng thái |
| Báo cáo | 6 | input, view, summary, templates, custom reports | P1: filter, kỳ dữ liệu, export cần rõ scope |
| Hồ sơ bệnh án | 4 | list, create, detail, workflow | P0: định danh đúng bệnh nhân/phiếu, workflow và audit |
| Chấm công | 2 | attendance matrix, catalog/config | P0: tránh nhầm nhân viên/ngày, bảng dày dữ liệu |
| Dashboard | 2 | dashboard, custom dashboard detail | P1: KPI/chart phải có ngữ cảnh và đơn vị |
| Cá nhân | 2 | profile, password | P2 |
| Thông báo | 1 | notification list | P2 |
| Tiện ích mã truy cập `/ts/[code]` | 1 | public/utility | P1: xác định mục đích/permission từ route/API |
| Public/root/login/kiosk/scan | 4 | login, root, kiosk, scan | P0: kiosk/scan dùng ngoài app shell, cần audit thiết bị và offline/touch |

### Danh sách route đã phát hiện

- **Tài sản (17):** `/tai-san`, `/tai-san/[id]`, `/tai-san/bao-cao`, `/tai-san/bao-tri`, `/tai-san/danh-muc`, `/tai-san/doanh-nghiep`, `/tai-san/in-tem`, `/tai-san/khau-hao`, `/tai-san/kiem-ke`, `/tai-san/kiem-ke/[id]`, `/tai-san/kiem-ke/[id]/quet`, `/tai-san/nghiep-vu`, `/tai-san/nghiep-vu/[id]`, `/tai-san/nghiep-vu/tao-moi`, `/tai-san/so-quan-ly`, `/tai-san/tra-cuu`, `/tai-san/danh-sach`.
- **Quản trị (15):** `/quan-tri/cau-hinh`, `/quan-tri/chuc-danh`, `/quan-tri/chuc-vu`, `/quan-tri/khoa-phong`, `/quan-tri/kiosk-khan-cap`, `/quan-tri/loai-nhan-vien`, `/quan-tri/mau-in`, `/quan-tri/nguoi-dung`, `/quan-tri/nhat-ky`, `/quan-tri/sao-luu`, `/quan-tri/so-do-csdl`, `/quan-tri/tac-vu`, `/quan-tri/tien-ich`, `/quan-tri/truy-van-sql`, `/quan-tri/vai-tro`.
- **Công việc (10):** `/cong-viec`, `/cong-viec/[id]`, `/cong-viec/bao-cao`, `/cong-viec/danh-sach`, `/cong-viec/du-an`, `/cong-viec/du-an/[id]`, `/cong-viec/kanban`, `/cong-viec/khoi-luong`, `/cong-viec/lich`, `/cong-viec/mau`.
- **Lịch trực (7):** `/lich-truc`, `/lich-truc/cua-toi`, `/lich-truc/danh-muc`, `/lich-truc/ky-lich`, `/lich-truc/lich-hoc`, `/lich-truc/theo-doi-xac-thuc`, `/lich-truc/yeu-cau`.
- **Báo cáo (6):** `/bao-cao`, `/bao-cao/mau`, `/bao-cao/nhap-lieu`, `/bao-cao/tong-hop`, `/bao-cao/tuy-bien`, `/bao-cao/tuy-bien/[id]`.
- **Hồ sơ bệnh án (4):** `/ho-so-benh-an`, `/ho-so-benh-an/[id]`, `/ho-so-benh-an/quy-trinh`, `/ho-so-benh-an/tao-moi`.
- **Chấm công (2):** `/cham-cong-truc`, `/cham-cong-truc/danh-muc`.
- **Dashboard (2):** `/dashboard`, `/dashboard/trang/[id]`.
- **Cá nhân (2):** `/ca-nhan`, `/ca-nhan/doi-mat-khau`.
- **Thông báo (1):** `/thong-bao`.
- **Tiện ích mã truy cập (1):** `/ts/[code]`.
- **Public/kiosk/scan/root (4):** `/`, `/login`, `/kiosk/[roomCode]`, `/scan/[sessionId]`.

---

## 2. Shared UI / interaction baseline (source audit)

### Đã xác nhận từ source

- Stack: Next.js App Router, React, TypeScript, Tailwind CSS v4; 71 page routes; global theme ở `frontend/src/app/globals.css`; shared primitives trong `frontend/src/components/ui` và `frontend/src/components/shared`.
- Shell: desktop sidebar sticky 288 px; mobile sidebar dạng overlay/drawer; `AppShell` đóng drawer bằng Escape, có skip link và `Ctrl/⌘+K` focus tìm menu. Sidebar lưu trạng thái nhóm bằng localStorage, lọc theo permission và prefetch route khi idle.
- Topbar có search theo ngữ cảnh, theme switch, notification popover; theme lưu trong localStorage. Cần test lần tải đầu để xem flash theme và click-away/focus của từng popover.
- `Button`, `Card`, `Input`, `TableWrap`, `Dialog`, `CrudTable`, `PageHeader` là các shared component ảnh hưởng nhiều route. Button dùng CSS variables cho primary; Card mặc định border + shadow; TableWrap dùng table border-collapse; CRUD table có sort/filter/pagination/form/delete.
- `globals.css` có token theme sáng/tối nhưng utility classes trực tiếp (`bg-white`, `text-slate-*`, `dark:*`) vẫn phổ biến. Primary token hiện thiên xanh lá, trong khi chủ sản phẩm yêu cầu direction trắng–xanh/blue. Cần migrate từng component có test, không thay màu toàn cục một lượt.
- Tìm kiếm pattern `gradient` trong `frontend/src`: có ở dashboard, login, hồ sơ cá nhân, attendance, tài sản, kiosk/scan và inventory scan. Có gradient teal–sky/indigo và teal–green; chưa kết luận gradient nào phải bỏ trước khi chụp màn hình/kiểm tra meaning. Màu violet/indigo cũng xuất hiện ở nhãn loại cột formula/manual và báo cáo; đó có thể là taxonomy semantic nên không được xoá hàng loạt.

### Rủi ro tương tác cần ưu tiên xác minh (P0)

1. **Shared `Dialog` focus lifecycle (pilot source):** đã thêm `aria-labelledby`/`aria-describedby`, initial focus ưu tiên autofocus, Tab trap, trả focus khi đóng và `closeDisabled` cho Escape/nút X. Chưa xác nhận bằng browser/a11y test; focus lifecycle ở nested dialog vẫn cần chú ý.
2. **CRUD draft protection (pilot source):** đã thêm snapshot-based dirty check, xác nhận bỏ draft, ngăn đóng khi save pending; cần xác minh trên browser cả create/edit, save lỗi và dialog lồng nhau.
3. **Sort semantics (pilot source):** tiêu đề sortable là button keyboard-accessible; `aria-sort` chỉ nằm trên cột đang sort. Table primitive render `<th>` thực tế; vẫn cần kiểm tra screen reader/browser.
4. **Row click có thể xung đột action:** shared `Tr` có `onClick` toàn dòng, action buttons stopPropagation ở cột action; cần kiểm tra mọi trang truyền `onRowClick`, vùng bấm input/checkbox/link trong row và keyboard focus để tránh mở detail ngoài ý muốn. **→ Đã xử lý (12/12, batch confirm/gradient):** `Tr` bỏ qua click phát ra từ `a/button/input/select/textarea/label/[role=button|checkbox|menuitem]/[data-row-click-ignore]` và khi đang bôi đen chữ; hàng có `onClick` được `tabIndex=0`, Enter/Space mở, focus ring rõ. Hiện không trang nào truyền `onRowClick` (đã grep), nên đây là gia cố source dùng chung — chưa có route để browser-test.
5. **Nhiều thao tác destructive dùng `window.confirm`:** xuất hiện ở inventory scan, group management, HSBA attachments/comments, print designer, custom reports, studio, tasks, attendance catalog. Không thay đồng loạt trước khi kiểm kê mức rủi ro/dirty state; native confirm có hành vi browser và không cho biết đối tượng/phạm vi nhất quán. **→ Đã xử lý (12/12):** thêm `confirmAction()` + `<ConfirmHost/>` (`components/ui/confirm-host.tsx`, gắn trong `Providers`): promise-based, hàng đợi, portal vào `document.fullscreenElement` khi đang toàn màn hình (print designer), focus trap/Esc/trả focus dùng lại `Dialog`. Đã thay **17** chỗ native confirm: tasks (tệp đính kèm, mẫu), thông báo (xoá đã đọc), studio (trang, đăng ký ấn bản), HSBA (trao đổi, tệp), nhóm cột chấm công, danh mục chấm công (8), print designer (xoá trang, thoát khi chưa lưu, mẫu trống). Mỗi hộp thoại nêu tên đối tượng + phạm vi; thao tác không phá huỷ dùng `tone="primary"`. Print designer chặn phím tắt canvas khi hộp xác nhận mở. **Còn lại duy nhất:** `components/assets/inventory-scan.tsx` — giữ nguyên vì phân hệ tài sản đang tạm dừng theo yêu cầu người dùng.
6. **Mobile drawer:** Escape và click backdrop đóng; cần kiểm tra lock body scroll, focus trap/restore, aria semantics, kích thước target và không đóng khi click vào nội dung.

Đây là findings từ code, chưa phải test chứng minh có lỗi trong production; phải dựng test để xác nhận trước khi sửa.

---

## 3. Phân kỳ và trạng thái thực hiện

| Phase | Trạng thái | Đầu ra kế tiếp |
|---|---|---|
| 0 — Inventory/source audit | **Inventory 71 route + source audit đã hoàn tất ở mức source; visual audit repo vẫn chưa hoàn tất** | Chưa có browser screenshot thực tế cho mọi route/theme; tiếp tục ghi rõ theo phase và không tuyên bố đã audit toàn app. |
| 1 — Foundations + pilot | **Pilot slice hoàn tất** (Dialog/CrudTable + login + sort semantics) | Shared Dialog/CRUD behavior pass với mock; Dialog/CRUD discard modal đã visual-smoke light/dark desktop và light mobile; login pass 10 tổ hợp viewport/theme. `Dialog/CrudTable` và login pilot đã commit; chưa áp dụng token migration toàn repo, giữ cho các phase sau để tránh big-bang. |
| 2 — Core workflows | **Đang làm theo route tiêu biểu** | HSBA tạo phiếu có mocked browser regression và fix race draft. Attendance có 59 backend/source regression pass; Chromium mock-data smoke 1440/390/320 kiểm tra grid shell/cột nhân viên, không overflow/JS error; header đổi gradient trang trí sang nền phẳng. Task list mock browser 1440/390/320: filter view cập nhật query + `aria-pressed`, link title keyboardable, không overflow/error; selected view blue. Task calendar mock browser 1440/390/320: responsive default mode, chọn mode semantic, điều hướng kỳ và task link pass; mode active blue, nav buttons có accessible names rõ hơn. Kanban mock browser: filter select có labels, action menu dùng viewer allowed-actions, task link keyboardable, không JS error. Asset list cũng có mock browser smoke 1440/390/320: không overflow/error; sort button chuyển `aria-sort=ascending`; chọn checkbox hiển thị số lượng cho export mà không tạo POST/PUT/PATCH/DELETE. Sort header được bổ sung `aria-sort`, accessible label và focus ring xanh. Lịch trực/chi tiết tài sản/báo cáo và tích hợp thật còn chờ audit. |
| 3 — Reports/admin | **Hoàn tất source audit và UI regression mock; đã commit/push `c400685` (12/12/2026)** | Các trang báo cáo (view/template/input/custom/detail/summary) và 15 route admin đã rà soát theo query-state/source; shared `CrudTable` có error/retry riêng. Khóa thao tác rủi ro khi metadata/phạm vi chưa tải; quyền PDF tách khỏi Excel. Kiểm tra: `frontend` typecheck/build; `deploy/test_update.py` 17/17; Confirm/gradient/a11y smoke 174/174; CrudTable error/retry mocked production-browser pass. Không dùng backend/staging thật, không khẳng định E2E custom-report trước đó; không thay backend/schema hay thêm migration. Phase 4 responsive/accessibility toàn app và phase 5 token/legacy styling vẫn mở riêng. |
| 4 — Responsive/accessibility | **Hoàn tất theo scope responsive/a11y mock regression (12/12/2026).** Tất cả **71/71 route** (67 route app + root/login/kiosk/scan) đã mount trên desktop 1440px và mobile 390px: **142/142**, không tràn trang hoặc lỗi JS. Core workflow smoke thêm 16 route tiêu biểu ở 1440/390/320: **48/48**. Admin/report 13 route × 5 viewport × sáng/tối **130/130**; phát hiện và sửa menu tài khoản thiếu accessible name trên mobile (`aria-label`, `aria-haspopup`, `aria-expanded`). Lưới báo cáo 10/10, 96/96 ô nhập có accessible name + keyboard focus/Tab; lịch trực 7 route × 3 viewport 21/21 và ArrowRight tab navigation; CrudTable dialog 2/2 desktop/mobile — ARIA, focus trap/Shift+Tab, Escape và focus-return. CrudTable error/retry pass; Confirm/gradient/a11y 174/174 gồm focus-visible/reduced-motion; frontend typecheck/build pass. | Giới hạn xác minh: API đều mock/empty fixture, chỉ xác nhận shell, mount, overflow và tương tác được nêu; không thay thế UAT/backend thật hoặc audit bằng screen reader. Inventory scan confirm còn là hạng mục interaction riêng, không thuộc đợt token/legacy styling Phase 5. |
| 5 — Remove legacy styling | **Hoàn tất source/token audit và mocked visual regression (2026-12-10)** | Chuyển primary teal sang `--primary`/`--primary-hover` và neutral utility sang `--card/--muted/--foreground/--muted-foreground/--border` trên app shell, route tài sản, chấm công, kiosk/scan, lịch trực, task, studio, user và UI dùng chung; giữ theme xanh lá đã duyệt. Không còn utility `teal-*` trong TS/TSX; neutral utility còn lại chỉ trong printing/canvas/preview và được giữ có chủ đích vì màu giấy/trang in/SQL editor/canvas; semantic status palette (đỏ/cam/xanh dương/tím) được giữ. Login dùng `--login-*` với giá trị cũ; sidebar + AssetSubnav có entry `/tai-san/doanh-nghiep`; active/primary state theo token. Regression sau batch cuối: typecheck + production build pass; core responsive **126/126** (21 route × 3 viewport × 2 theme); app shell **142/142** (71 route × desktop/mobile); PO classification **3/3** gồm LEASED/CIP; login token **2/2**; Python smoke compile + `git diff --check` sạch. Không thay backend/schema/migration hay logic nghiệp vụ; chưa xác minh API thật/staging/screen reader. |

### Kết quả kiểm tra pilot (2026-12-10)

- `frontend`: `npm run typecheck` pass sau khi xóa generated `.next/types` stale do route harness đã bị gỡ; `npm run build` pass sau khi dừng dev server đang chiếm tài nguyên.
- Shared Tabs (`c139594`): mocked browser smoke ở 1440×900 và 390×844 xác nhận tablist/tab/tabpanel semantics, mũi tên phải, Home/End đổi tab và focus theo selection; panel cập nhật đúng, không có JS page error. Temporary harness đã xóa. Typecheck và production build pass.
- Mobile navigation drawer: browser mock ở 390×844 xác nhận dialog semantics, initial focus vào search, Tab containment, Escape close, body scroll lock/restore và trả focus về nút mở; test phát hiện Escape bị global modal guard chặn sau khi thêm `aria-modal`, đã sửa guard để chỉ để drawer tự xử lý khi drawer là modal duy nhất. Không JS error; typecheck/build pass. Temporary harness đã xóa.
- Kiosk controls (source-level): fullscreen warning dùng `alertdialog`/`aria-modal`/heading association; nút khôi phục có autofocus, focus ring và handler rõ ràng. Dialog PIN IT có role/name/aria-modal, input PIN có accessible name, lỗi được announce qua `role=alert` và liên kết `aria-describedby`. Typecheck/build pass; kiosk thật/phần cứng/fullscreen/luồng xác thực PIN chưa được browser-verified.
- `frontend`: `npm run build` pass (Next.js build, 62 static pages); build bỏ qua type validation/lint theo cấu hình Next hiện tại, vì vậy typecheck được chạy riêng.
- `backend`: 3/3 unit test mới cho snapshot/dirty-state pass.
- Playwright Chromium: Dialog harness tạm thời pass kiểm tra initial focus, accessible name link, Tab wrap hai chiều, Escape bị chặn khi guarded, nút X close và restore focus. Harness đã xóa sau test.
- Playwright Chromium với route harness + API mock (không dùng dữ liệu thật) pass: dirty create cảnh báo khi huỷ; tiếp tục chỉnh sửa giữ draft; xác nhận bỏ draft đóng form; create thành công gửi POST; Escape khi edit không bỏ draft; sort header có `aria-sort`; save pending chặn X/Escape; lỗi save giữ nguyên draft và retry thành công. Dialog discard modal visual-smoke light/dark tại 1440×900 và light 390×844; focus vào “Tiếp tục chỉnh sửa”, không overflow. Dark destructive CTA đã đặt đỏ đậm/chữ trắng và contrast ổn định đo được ≥6.7:1 sau transition. Harness đã xóa.
- Login page pilot: Playwright pass **10 tổ hợp** light/dark × 1440×900, 1024×900, 768×900, 390×844, 320×740; không tràn ngang, autoFocus username, label/input hiện diện, không JS page error. Đã bỏ gradient/glow trang trí, đổi surface/CTA sang blue. Kiểm tra contrast CTA ≥4.5:1; visual review phát hiện dark CTA chữ đen, đã sửa thành chữ trắng và xác nhận cả 10 tổ hợp pass. Không submit credential; public branding không có backend, nên không test đăng nhập thật.
- Task list/calendar: mocked Playwright pass trên 1440/390/320. Kanban: mocked Playwright pass kiểm tra nhãn bộ lọc, keyboardable detail link và action menu theo allowedActions. Không test drag/drop mutation thật; không thêm affordance drag mới.
- `npm run build` pass sau login pilot. `npm run typecheck` pass khi chạy riêng sau build (một lần chạy song song với build thất bại do `.next/types` bị tái tạo đồng thời; rerun tuần tự pass).
- Phase 2 benchmark source regression: `node --test --import tsx test/duty-attendance-*.test.ts` pass **59/59** (bao gồm quy tắc nghỉ bù, scope khoa/nhân viên, dữ liệu lịch sử, UI grid classes và export). Đây là regression test backend/source hiện có, không phải browser visual acceptance cho bảng ma trận.
- Full `backend npm test` vượt timeout 600s sau khi chạy ít nhất 199 subtests; command bị dừng, không coi là pass. Unit suite pilot chạy riêng pass 3/3.
- Không có backend thực/staging credentials để kiểm tra tích hợp CRUD với API thật hoặc permission; API test route được mock có chủ đích.
- `npm run lint` chưa chạy được non-interactive: script gọi `next lint` bật wizard cấu hình ESLint (repo chưa có config phù hợp); không tự tạo config/migrate lint trong scope pilot.
- Các pilot hiện đã commit/push; không deploy. Chưa có xác minh trên staging/API thật hoặc test account.

### Phase 2 — source audit tiếp theo (HSBA tạo phiếu + attendance benchmark)

- `/(app)/ho-so-benh-an/tao-moi`: flow quan sát từ source: vào từ danh sách → nạp user/khoa/người dùng/quy trình → nhập hồ sơ và lý do/nội dung → cảnh báo phiếu trùng theo mã KCB/BHYT → lưu nháp hoặc tạo + ký → khi 409 xác nhận force create → điều hướng sang detail. Có lỗi inline cho requester/patient/reason/content, giữ form khi mutation lỗi, và hiển thị workflow ký trước khi gửi.
- Browser test harness với mock `/api` và tài khoản/dữ liệu giả lập đã pass validation, local draft auto-restore, giữ giá trị sau POST error, server 409 → confirm → force payload, POST success và điều hướng detail. Test bắt được race: debounce local draft còn chờ có thể ghi lại draft sau khi POST thành công; đã sửa bằng cách huỷ timer trước khi xoá draft và test xác nhận storage không còn draft sau thành công.
- Form local draft auto-write đã tồn tại trước pilot; không được diễn giải là tính năng được thêm trong redesign. Rủi ro privacy còn mở: key `hsba-draft` dùng chung trên browser profile, có thể khôi phục giữa user; không đổi key/behavior khi chưa có quyết định product/privacy.
- Đây là browser E2E mức mock, không xác minh API thật, quyền server, hay staging. Cần test account/dataset giả khi được cấp để kiểm chứng integration.

### Kết quả kiểm tra batch confirm/gradient/a11y (2026-12-12)

- `tsc --noEmit` pass; `next build` pass (Next 15.5.26).
- Playwright Chromium, API mock hoàn toàn (`docs/ui-smoke/batch_confirm_gradient_smoke.py`): **174/174 PASS**.
  - ConfirmHost trên `/cong-viec/mau`: hộp thoại nêu tên mẫu, focus nằm trong hộp thoại, Tab không thoát ra, Esc đóng **không** gọi DELETE, focus trả về nút xoá, Xác nhận gọi đúng `DELETE /tasks/templates/7`, không lỗi JS.
  - `/thong-bao`: "Xoá đã đọc" mở ConfirmHost, không phát sinh `window.confirm` gốc, Esc không gọi DELETE.
  - Ma trận `/`, `/ca-nhan`, `/thong-bao`, `/cong-viec/mau` × 1440/1024/768/390/320 × sáng/tối (40 tổ hợp): không tràn ngang, không CSS gradient trong `main`, không lỗi JS, không rơi vào error boundary.
  - Focus bàn phím có outline 2px; `prefers-reduced-motion: reduce` → animation ≈ 0.
- Ảnh đã xem: hộp xác nhận (sáng), dashboard 1440 tối + 390 sáng, cá nhân 390 tối — theme xanh lá `decfab2` giữ nguyên.
- Giới hạn: mock-data, chưa xác minh API thật/quyền server; `Tr` row-click guard chưa có route tiêu thụ để test trên browser.

### Pilot ưu tiên

1. **Shared CRUD + Dialog:** tác động nhiều màn, có rủi ro mất draft; chỉ thay sau khi có regression test create/edit/cancel/Escape/pending/invalid/save error.
2. **Tài sản list/detail hoặc báo cáo:** chọn sau khi browser review và test role. Không thay dữ liệu / endpoints / migration.
3. **Bảng chấm công:** benchmark độ rõ lưới, sticky identity, focus cell, light/dark; đã có các commit `4e33045`, `873ce92`, `0943411`, cần chụp ảnh mới trước khi thay tiếp.

---

## 4. Verification blockers và điều kiện tiếp tục

- Workspace không có `frontend/.env.local` hay `backend/.env`; chưa có credential/test user hoặc seed data được cung cấp. Do đó không thể audit screenshot sau đăng nhập hoặc xác nhận permission/workflow trên browser ở thời điểm này.
- Không được dùng production credential hoặc dữ liệu bệnh nhân thật trong test/screenshot. Cần staging/test account ít quyền phù hợp từng phân hệ hoặc bộ dữ liệu giả lập.
- Trước khi Phase 1 bắt đầu, cần ảnh/screenshot hoặc access tới staging để xác nhận design direction và test screens. Nếu không có staging, có thể tiếp tục test static/login và unit interaction, nhưng phải ghi rõ các route authenticated chưa kiểm chứng.
- Phase deploy: chỉ sau merge/CI/build/visual smoke test; UI-only phải không có migration. Không chạy `update.sh` hoặc sửa production như một phần của source audit.

### Phase 5 — token/legacy styling: closeout (2026-12-10)

- Hoàn tất source audit theo theme xanh lá đã duyệt; không đổi palette toàn cục và không mở rộng sang quyết định nghiệp vụ CIP/LEASED/GL.
- Chuyển primary teal sang `--primary`/`--primary-hover` và neutral utility sang token theme trên các routes/components toàn app, gồm tài sản, chấm công, kiosk/scan, lịch trực, task, studio, user và UI dùng chung. Không còn utility `teal-*` trong TS/TSX; không còn neutral utility ngoài khu vực printing/canvas/preview được giữ có chủ đích (màu giấy, vùng làm việc, SQL/code preview). Semantic status palettes như đỏ/cam/xanh dương/tím/emerald giữ nguyên.
- Kiểm tra cuối: frontend typecheck và production build pass; core responsive smoke **126/126** (21 route × 3 viewport × light/dark); full app shell **142/142** (71 route × desktop/mobile); PO classification smoke **3/3**; login theme-token smoke **2/2**; `git diff --check HEAD` và `python3 -m py_compile docs/ui-smoke/*.py` pass.
- Giới hạn: browser smoke dùng mock API và xác nhận mount/overflow/JS/theme-token ở các điểm kiểm tra; không phải UAT backend/staging, screen-reader audit hay soát ảnh từng trạng thái/route. Không đổi backend/schema/migration/logic nghiệp vụ. Chưa commit/push/deploy production.
