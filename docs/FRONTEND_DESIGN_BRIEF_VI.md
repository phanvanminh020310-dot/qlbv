# QLBV — Design contract cho đợt chuẩn hoá toàn bộ giao diện

> **Mục tiêu:** làm giao diện QLBV trông như một sản phẩm phần mềm bệnh viện được thiết kế và kiểm định bởi một đội product design nhiều kinh nghiệm: rõ ràng, tin cậy, gọn, có hệ thống, dễ thao tác trong ca làm việc dài; không giống landing page mẫu hoặc giao diện sinh tự động.
>
> **Trạng thái:** tài liệu yêu cầu và tiêu chí nghiệm thu. Đây chưa phải thông báo rằng toàn bộ 71 trang đã được redesign.
>
> **Cập nhật:** 2026-12-10 · Nhánh `main` đang ở `0943411` tại thời điểm rà soát.

---

## 1. Lệnh giao việc cho agent sau — prompt có thể sao chép nguyên văn

```text
Bạn là principal product designer kiêm senior frontend engineer, có kinh nghiệm nhiều năm thiết kế và vận hành phần mềm bệnh viện/ERP nhiều phân hệ. Hãy audit rồi chuẩn hoá toàn bộ giao diện hiện có của repo QLBV để đạt chất lượng sản phẩm enterprise thực tế: đáng tin, tinh gọn, sáng rõ, nhất quán, thao tác nhanh và an toàn cho dữ liệu lâm sàng/hành chính.

BỐI CẢNH SẢN PHẨM
- Đây là ứng dụng quản lý bệnh viện đang được sử dụng, không phải trang marketing, landing page hay portfolio.
- Repo hiện dùng Next.js App Router, React, TypeScript, Tailwind CSS v4; frontend có khoảng 71 route page.tsx theo các phân hệ. Design token và CSS toàn cục ở frontend/src/app/globals.css; component dùng chung ở frontend/src/components.
- Thiết kế hiện tại theo hướng nền trắng + xanh y tế là phù hợp. Hãy giữ định hướng đó, làm trắng sạch và trung tính hơn (không ngả xám đục/vàng), phân cấp bề mặt rõ ràng, dùng xanh có chủ đích. Hệ giao diện tối cũng phải được thiết kế đầy đủ, không phải đảo màu máy móc.
- Các commit gần nhất tập trung sửa timeout khôi phục backup, khôi phục migration 0053 để khớp lịch sử database, và cải thiện bảng chấm công. Tuyệt đối không làm thay đổi logic nghiệp vụ, quyền, API, cấu trúc CSDL hay dữ liệu chỉ để đạt mục tiêu thẩm mỹ.

ĐỊNH HƯỚNG THẨM MỸ
Hãy tạo một giao diện “hospital operations software”: nền sáng tinh khiết, chữ than xanh đậm, xanh y tế/blue làm màu hành động chính, phân cấp bằng khoảng trắng và đường kẻ sạch; mật độ vừa đủ cao cho nhân viên làm việc, nhưng không chật hoặc rối. Trông điềm tĩnh, có kỷ luật và đắt giá nhờ typography, alignment, spacing và trạng thái tương tác được làm kỹ — không dựa vào gradient, glow, glassmorphism, hình trang trí hoặc hiệu ứng phô trương.

ĐẶC BIỆT CẤM
- Không dùng gradient tím/lavender, nền tím, glow tím hoặc gradient tối để “làm đẹp”. Xoá/chuẩn hoá các cách dùng tím không mang ý nghĩa nghiệp vụ; nếu màu tím đang gắn với trạng thái/dữ liệu thì trước tiên truy vết nơi dùng và thay bằng token semantic phù hợp, không thay mù.
- Không phủ gradient lên nền trang, sidebar, header, card, button hoặc hero trong ứng dụng nội bộ. Không dùng glassmorphism/neumorphism, blur nền, glow, 3D, shader, ảnh stock hoặc hero marketing trong các màn hình nghiệp vụ.
- Không áp dụng máy móc quy tắc landing-page như “mỗi section cao một màn hình”, hero chiếm viewport, ảnh thật mỗi section, footer bán hàng hoặc scroll scene. Đây là ứng dụng có bảng dữ liệu, biểu mẫu, lịch và tác vụ; ưu tiên tốc độ hiểu và hoàn thành công việc.
- Không tạo card lồng card, badge/pill cho mọi thứ, icon trang trí không có nghĩa, shadow nặng, bo góc quá lớn, typography quá nhỏ hoặc palette trạng thái tuỳ tiện.
- Không đổi text, nhãn nghiệp vụ, thứ tự cột, quy tắc chấm công, quyền, route, API, định dạng export, data-testid hay behavior đang được người dùng dựa vào nếu không có yêu cầu riêng.

CÁCH LÀM — KHÔNG ĐƯỢC BẮT ĐẦU BẰNG VIỆC SỬA 71 TRANG MỘT LƯỢT
1. Đọc README, package scripts, globals.css, app shell/sidebar/topbar, design tokens, các component Button/Card/Input/Table/Dialog/Tabs/PageHeader, auth/layout, module CSS và lịch sử commit. Kiểm tra trạng thái Git; giữ nguyên mọi thay đổi có sẵn.
2. Lập inventory mọi route và gom thành archetype: dashboard, danh sách/bảng, form/edit, detail, workflow/approval, calendar/schedule, analytics/report, admin/config, kiosk/mobile scan. Nêu các route trọng yếu và các component dùng chung trước khi sửa.
3. Audit ảnh chụp ở light/dark và các chiều rộng tối thiểu 1440, 1024, 768, 390, 320 px; kiểm tra cả page cuộn, dialog/dropdown, sticky header/sidebar, table overflow và trạng thái hover/focus/disabled/loading/error/empty. Nếu chưa có login/test data, ghi rõ blocker, không giả vờ đã test.
4. Viết design read ngắn: người dùng chính, tác vụ tốn thời gian nhất, rủi ro khi bấm nhầm, cấu trúc thông tin, điểm lệch hệ thống. Chốt token và 2–4 màn hình đại diện làm pilot trước. Tránh làm thay đổi rộng trước khi review pilot.
5. Chuẩn hoá token + component dùng chung; sau đó migrate theo archetype/module nhỏ, không làm big-bang. Mỗi nhóm thay đổi phải build/typecheck/test và kiểm tra screenshot trước/sau.
6. Chỉ khi pilot đạt tiêu chí mới lan ra toàn hệ thống. Dùng diff nhỏ, giữ business logic và data contract. Không làm refactor backend/migration trong công việc UI.
7. Chạy test, typecheck, production build; dùng browser thật/Playwright nếu môi trường có. Lưu ảnh ở các viewport và theme. Tổng hợp route đã audit, route đã đổi, chưa đổi, lỗi còn mở và cách rollback.

YÊU CẦU HỆ THỐNG THIẾT KẾ
- Tạo một nguồn chuẩn cho token màu, typography, spacing, radius, border, elevation, focus ring, z-index, breakpoints và motion; dùng CSS variables semantic thay vì ghép màu Tailwind rời rạc khắp nơi.
- Màu có vai trò rõ: primary/action, neutral surfaces, text levels, border, info, success, warning, danger, disabled. Không dùng màu chỉ để trang trí.
- Light và dark là hai theme được thiết kế riêng cùng semantic roles. Chuyển theme không được để chữ sáng trên nền trắng, chữ tối trên nền tối, input trắng lẫn vào nền, placeholder quá mờ, hoặc border biến mất. Không dùng selector toàn cục kiểu `.dark .bg-white` áp lên mọi module nếu gây side effect; ưu tiên token/component scope.
- Kiểu chữ phải hỗ trợ tiếng Việt đầy đủ, không nhảy fallback ở dấu; phân cấp title/section/body/label/helper/table. Dùng font local sẵn có nếu phù hợp, hạn chế tải ngoài. Số liệu dùng tabular numerals; tránh toàn chữ in hoa và font-weight đậm ở mọi chỗ.
- Dùng spacing theo thang nhất quán (cơ sở 4/8 px); căn lề và chiều cao control thống nhất. Chỉ dùng card khi cần tạo vùng nội dung; giảm viền/shadow trùng lặp.
- Chuẩn hoá bảng: header rõ, đường chia hàng/cột đủ tương phản, sticky đúng, zebra rất nhẹ, hover/focus dòng và ô không làm chữ mờ, trạng thái ngày nghỉ không chỉ dựa màu. Cho phép cuộn ngang khi bảng thực sự dạng ma trận; không ép co chữ/cột đến mức không đọc được.

RESPONSIVE VÀ THAO TÁC
- Desktop: tận dụng diện tích nhưng duy trì lưới căn chỉnh, hierarchy rõ, vùng làm việc chính ưu tiên; navigation không lấn nội dung.
- Tablet: giữ tác vụ chính có thể thao tác, reflow toolbar/action, không để dropdown/dialog vượt viewport.
- Mobile 390 px và nhỏ nhất 320 px: không có overflow ngang ở page shell; bảng ma trận lớn có phương án cuộn ngang có chỉ dẫn/frozen identity columns hoặc chuyển sang danh sách theo nhân viên/ngày nếu không làm mất khả năng so sánh. Không ẩn hành động quan trọng không có đường truy cập thay thế.
- Touch target mục tiêu tối thiểu 44×44 CSS px cho hành động thường dùng; vùng bấm có nhãn accessible.
- Tôn trọng `prefers-reduced-motion`; motion ngắn, có mục đích, không làm chậm nhập liệu/đọc bảng. Tránh transition trên tất cả thuộc tính.

ACCESSIBILITY VÀ AN TOÀN NGHIỆP VỤ
- Mục tiêu WCAG 2.2 AA: tương phản chữ thường tối thiểu 4.5:1; chữ lớn và thành phần đồ hoạ/viền điều khiển quan trọng tối thiểu 3:1. Không chỉ dùng màu để phân biệt trạng thái; có text/icon/pattern phù hợp.
- Focus keyboard nhìn thấy rõ; tab order hợp lý; label gắn đúng input; dialog có tên, focus management và ESC; trạng thái loading/error được thông báo; bảng có header semantics.
- Luôn làm nổi danh tính nhân viên/người bệnh, khoa/phòng, kỳ/ngày và đối tượng đang thao tác khi phù hợp. Destructive action phải phân biệt, có xác nhận đúng ngữ cảnh; không đặt sát nút lưu chính.
- Không đổi/migrate/xoá dữ liệu, không đổi quyền, validation nghiệp vụ, route hay API. Không sửa file SQL đã phát hành; nếu công việc UI phát hiện vấn đề dữ liệu, ghi riêng để xử lý.

KIỂM ĐỊNH VÀ ĐIỀU KIỆN ĐẠT
- Mọi route trong inventory được phân loại và có trạng thái audit; không được tuyên bố “đã redesign toàn repo” chỉ vì đổi CSS global.
- Mỗi archetype có ảnh trước/sau ở light và dark; tối thiểu desktop 1440×900, tablet 768 px, mobile 390 px; kiểm tra 320 px cho overflow/overlap.
- Chạy `npm run typecheck`, `npm run build` (và test liên quan). Browser review không thay bằng chỉ nhìn source hoặc chỉ dựa build.
- Không có lỗi console, horizontal page overflow, clipping, text contrast failure, broken sticky header, dialog off-screen, focus mất, click target chồng, biểu mẫu mất label hay regression workflow.
- Kiểm tra tối thiểu: dashboard, một list/table dày dữ liệu, một form, một detail/workflow, một lịch, báo cáo, admin; kiểm tra chấm công vì thao tác nhầm nhân viên có rủi ro thực tế.
- Tóm tắt kết quả minh bạch: commit/hash, file/component đổi, kiểm thử đã chạy, viewport/theme đã xem, chưa kiểm tra được gì, DB/data có bị đụng không, hướng rollback.

THỨ TỰ ƯU TIÊN
P0: đọc được và không bấm nhầm; tương phản theme; responsive/overflow; accessibility cơ bản.
P1: đồng nhất token/component; giảm độ rối; alignment/spacing; table/form/dialog.
P2: micro-interaction, icon polish, empty/loading illustrations tối giản.
Không làm P2 khi P0/P1 còn lỗi.

Hãy bắt đầu bằng audit và kế hoạch pilot; không cài skill/script bên ngoài, không chép kit/assets vào repo và không thay đổi toàn bộ app cho đến khi nêu được tác động, tương thích Next/Tailwind hiện tại và có kế hoạch kiểm thử. Nếu cần dùng Taste Skill, dùng nó như nguồn cảm hứng cho anti-generic review và quy trình browser-check, nhưng chọn hướng “redesign existing enterprise app”; loại bỏ các quy tắc dành riêng landing/marketing không phù hợp ứng dụng bệnh viện.
```

---

## 2. Đọc tình trạng repo trước khi thiết kế

### 2.1 Các commit gần nhất trên `main`

Rà soát lịch sử tại `0943411`:

| Commit | Nội dung | Ý nghĩa với đợt thiết kế |
|---|---|---|
| `0943411` | Sửa tương phản bảng chấm công ở giao diện tối | Đã thêm quy tắc scoped cho `.att-board`; kiểm chứng theme không chỉ ở màu nền tổng thể mà từng ô và chữ. |
| `873ce92` | Tăng độ tương phản viền bảng chấm công | Tăng viền lưới bảng. Cần review bằng browser; screenshot gần nhất cho thấy vẫn cần kiểm định hiển thị thực tế. |
| `4e33045` | Hiện mặc định phần đếm công và tăng viền bảng | Chỉnh mặc định hiển thị phần ký hiệu/tính công trong bảng. |
| `7144d0a` | Khôi phục migration `0053` đã phát hành | Bài học: tuyệt đối không sửa lại migration đã chạy để làm đẹp/đơn giản hoá code. |
| `d876955` | Sửa timeout khi phục hồi backup lâu | UI thao tác dài phải có trạng thái chờ, timeout hợp lý và thông báo không gây hiểu nhầm dữ liệu đã/ chưa phục hồi. |
| `290bb0d` | Sửa ghi chú trạng thái chấm công | Giữ semantics nghiệp vụ và cách trình bày trạng thái khi polish UI. |
| `d02e299`, `8f20fbc` | Điều chỉnh chấm công trực, làm thêm và lọc ngày xuất | Bảng chấm công là màn hình vận hành quan trọng; không hy sinh mật độ/khả năng so sánh cho thẩm mỹ. |
| `429e92c` | Tạm dừng viết lại phân hệ tài sản | Không tự ý tiếp tục một rewrite bị dừng; thiết kế lại có kiểm soát, theo pilot và phạm vi được duyệt. |

### 2.2 Hiện trạng kỹ thuật đã xác nhận

- `frontend/src/app/globals.css` là nguồn toàn cục cho font, màu, theme, dark overrides và giờ đã có scoped rule cho bảng `.att-board`.
- Font Inter được khai báo local; Tailwind CSS v4; Next.js App Router; component shared có tại `frontend/src/components/ui` và `frontend/src/components/shared`.
- Có khoảng **71 `page.tsx`** dưới `frontend/src/app`; các phân hệ gồm hồ sơ bệnh án, chấm công, lịch trực, tài sản, công việc, báo cáo, quản trị, kiosk/scan.
- App hỗ trợ light/dark; theme hiện dùng các utility Tailwind xen với CSS variables. Đây là điểm cần audit kỹ để tránh quy tắc `.dark` toàn cục làm chữ và nền từng component lệch nhau.
- `globals.css` hiện khai báo nền light `#f3f5f8`, card trắng, border `#e6e9ee`, primary token xanh lá; phần lớn UI có thêm utility class trực tiếp. Đợt chuẩn hoá cần quyết định token xanh y tế/blue theo mong muốn chủ sản phẩm, đồng thời không xoá màu semantic green/success đang có nghĩa nghiệp vụ.
- Đây là hệ thống có ma trận dữ liệu dày; nguyên tắc marketing của Taste Skill (hero, ảnh lớn, section theo viewport, visual moment) **không phù hợp để áp thẳng** vào các màn hình vận hành.

---

## 3. Design read và nguyên tắc nghệ thuật

### Đối tượng và môi trường

Nhân viên hành chính, nhân viên bệnh viện, điều dưỡng/bác sĩ theo vai trò, quản trị viên; thao tác thường xuyên, có thể liên tục nhiều giờ, trên màn hình desktop/laptop và một số thiết bị di động. Người dùng cần nhận ra đúng đối tượng/kỳ/khoa, quét bảng nhanh, nhập liệu chính xác, nhận biết ngay trạng thái lưu/lỗi/khóa.

### Cảm giác cần đạt

- **Sạch và sáng:** nền trắng trung tính, không ngả vàng/xám đục; surface trắng phân biệt bằng viền mềm và sắc độ nền page rất nhẹ.
- **Y tế nhưng không “màu bệnh viện” sáo mòn:** xanh cobalt/blue dịu, có độ tin cậy; dùng primary có tiết chế cho CTA, link và focus.
- **Trưởng thành và điềm tĩnh:** ít hiệu ứng, ít màu cạnh tranh; typography, baseline, spacing và grid tạo vẻ chuyên nghiệp.
- **Thông tin quan trọng có thứ bậc:** định danh, trạng thái, số liệu và hành động rõ hơn phần trang trí.
- **Không “AI-looking”:** không dùng các mẫu lặp vô nghĩa như hero gradient, 4 card KPI giống nhau ở mọi trang, icon/emoji ngẫu nhiên, badge dạng viên thuốc khắp nơi, card lồng card, câu quảng cáo chung chung, glow blur và hiệu ứng không phục vụ tác vụ.

---

## 4. Hệ token màu đề xuất để agent đánh giá

Các mã dưới đây là **điểm khởi đầu**, không được thay trực tiếp từng lớp trong toàn repo trước khi audit logo, biểu đồ, trạng thái và screenshots. Token phải là semantic, dùng chung light/dark.

### Light theme

| Vai trò | Màu gợi ý | Dùng cho |
|---|---:|---|
| Page background | `#F5F8FC` | Nền tổng thể, trắng lạnh rất nhẹ, không đục |
| Surface/card | `#FFFFFF` | Khu vực làm việc, modal, bảng |
| Surface subtle | `#EEF3F8` | Toolbar, header nhóm, hover nền rất nhẹ |
| Text primary | `#172B4D` | Tiêu đề, nội dung chính |
| Text secondary | `#526176` | Nhãn phụ, mô tả ngắn |
| Text muted | `#66758A` | Helper/metadata, vẫn phải đạt tương phản |
| Border default | `#D5DEE9` | Chia vùng card/input |
| Border strong | `#A8B6C8` | Grid table, vùng thao tác, divider cần thấy |
| Primary | `#1769AA` | CTA chính, link, focus, selection |
| Primary hover | `#12598F` | Hover/pressed |
| Success | `#16845B` | Hoàn tất/thành công |
| Warning | `#A65B00` | Cần chú ý |
| Danger | `#B4232F` | Lỗi/xoá/nguy hiểm |
| Info | `#1769AA` | Thông tin/trợ giúp |

### Dark theme

| Vai trò | Màu gợi ý | Dùng cho |
|---|---:|---|
| Page background | `#0B1220` | Nền tổng thể |
| Surface/card | `#111B2B` | Khu vực làm việc |
| Surface elevated | `#172438` | Popover/menu/toolbar |
| Surface input | `#0E1726` | Input trên dark surface |
| Text primary | `#F1F5F9` | Nội dung chính |
| Text secondary | `#CBD5E1` | Nội dung phụ |
| Text muted | `#9AA9BC` | Metadata, không dùng cho thông tin bắt buộc |
| Border default | `#34445A` | Viền card/input |
| Border strong | `#596B82` | Lưới bảng, phân chia cần đọc nhanh |
| Primary | `#60A5FA` | CTA/link/focus trên nền tối |
| Success | `#4ADE80` | Thành công |
| Warning | `#FBBF24` | Cảnh báo |
| Danger | `#FDA4AF` | Lỗi/nguy hiểm |

### Quy tắc

1. **Không tím/lavender/gradient tím ở cả hai theme.** Tím trong dữ liệu cũ phải được phân loại trước: màu status, chart series, module identity hay decorative. Semantic color giữ nhất quán; decorative purple bị loại.
2. Không dùng màu cho ý nghĩa khác nhau ở các module. Map token semantic, không map theo tên utility cũ.
3. Nền trắng tinh chỉ dùng ở surface; nền page hơi xanh lạnh rất nhẹ để card/bảng đọc rõ. Đừng biến mọi thành phần thành trắng trên trắng.
4. Mỗi status có cả màu và text/icon; màu sắc không phải tín hiệu duy nhất.
5. Không dùng opacity để làm chữ quan trọng mờ. Disabled phải nhận biết nhưng vẫn đọc được.
6. Biểu đồ dùng palette phân biệt được cho color-vision deficiency; không dùng 8 sắc xanh gần giống nhau.

---

## 5. Typography, bố cục và hình khối

### Typography

- Ưu tiên Inter local hiện có nếu đầy đủ Vietnamese glyph; kiểm tra dấu tiếng Việt, font weight, font loading và fallback khi offline.
- Scale khởi điểm: page title 24–28/32 px; section 18–20/28; body 14–16/22–24; label 12–14/18–20; bảng dense 13–14 px (không thấp hơn nếu công việc cần đọc lâu); caption tối thiểu 12 px và đủ contrast.
- Tối đa 3–4 weight trên một màn hình. Heading không in hoa toàn bộ trừ nhãn bảng ngắn; tránh bold cho mọi button/text.
- Số tiền, ID, mã nhân viên, ngày và tổng số dùng `font-variant-numeric: tabular-nums`; giữ định dạng tiếng Việt và không đổi giá trị.
- Line-height 1.4–1.55 cho nội dung; bảng dùng line-height chặt nhưng không đè dấu.

### Spacing và layout

- Thang 4 px; spacing chính theo 8 px. Page gutter desktop 24–32 px, mobile 16 px; khoảng giữa nhóm tác vụ lớn hơn khoảng trong control.
- Dùng lưới căn trái nhất quán cho title, toolbar, content. Tránh mỗi trang tự chọn padding khác nhau.
- Max-width chỉ áp cho nội dung đọc/form; dashboard/bảng dữ liệu có quyền dùng hết chiều rộng.
- Trang có một tác vụ chính rõ; toolbar phụ gom theo nhóm; CTA chính nổi bật vừa đủ. Hạn chế nhiều hàng toolbar chồng lấn.
- Radius 6–10 px cho input/button; 10–14 px cho panel lớn. Không bo góc pill cho control chữ nhật nghiệp vụ.
- Shadow nhẹ (chỉ elevation thực); dùng border/spacing thay cho card-shadow lặp đi lặp lại.

### Navigation và shell

- Sidebar: hierarchy module rõ, active state nhất quán, icon cùng bộ, nhãn đủ rõ; nhóm điều hướng có thể thu gọn, không nhảy layout.
- Topbar: search, account, notification và theme nằm đúng thứ bậc; không cạnh tranh với page title/CTA.
- Mobile: sidebar thành drawer/compact nav có thể focus bằng keyboard, không che nội dung không báo trước.
- Sticky header/breadcrumb/page title cần test cùng scroll container thực; tránh double scrollbar.

---

## 6. Hướng dẫn theo archetype màn hình

### Dashboard

- Ưu tiên thông tin cần hành động và thay đổi theo thời gian. KPI chỉ dùng khi có định nghĩa, đơn vị, nguồn và kỳ rõ.
- Không clone cùng một dãy KPI bốn card cho mọi module. Chart chỉ khi xu hướng/so sánh hỗ trợ quyết định; có empty state và mô tả dữ liệu.
- Không dùng gradient nền hoặc hiệu ứng trang trí thay cho insight.

### Danh sách và bảng dữ liệu

- Header rõ, label ngắn có tooltip khi cần, số liệu căn phải/tabular, tên căn trái, action ở một vị trí.
- Grid table tối thiểu đạt border strong trong light/dark; sticky header đúng; zebra nhẹ; hover/focus row/column không che chữ.
- Có trạng thái loading, empty, error, filter active, pagination/count rõ. Filter có thể reset.
- Với bảng ma trận chấm công: frozen identity columns, mã/tên nhân viên dễ nhận, grid đủ thấy cả hàng/cột, focus intersection nổi bật, weekend/holiday/locked có ký hiệu + legend, tránh chỉ đổi màu.
- Không tự động rút cột nghiệp vụ quan trọng trên mobile; chọn cuộn ngang có hint hoặc card adaptation, và giữ identifier ở tầm nhìn.

### Form và workflow

- Nhóm field theo mục tiêu; label ở trên khi phù hợp; phân biệt required/optional; helper đặt gần field; lỗi ở đúng field.
- Primary action đặt nhất quán, ghi rõ động từ (“Lưu thay đổi”, “Gửi duyệt”), tránh nút chung chung.
- Form dài có section nav/progress nếu giúp hiểu; không biến mọi form thành wizard.
- Confirm dialog chỉ dành cho hành động destructive/khó đảo ngược; nêu đối tượng và hậu quả.
- Lưu async phải phân biệt saving/saved/error/retry; không báo thành công trước server.

### Detail, lịch, báo cáo, admin, kiosk

- Detail: title + status + identifiers và hành động đặt cùng cụm; nội dung chia section có trật tự.
- Calendar: legend, ngày hôm nay, ngày ngoài kỳ, ngày nghỉ/khóa, drag/tap target và timezone rõ.
- Report: bộ lọc/kỳ dữ liệu hiển thị rõ, table/chart có đơn vị; export nói rõ file/khoảng dữ liệu.
- Admin/config: destructive actions cách xa save; giải thích tác động cấu hình; không dùng màu làm trang trí.
- Kiosk/scan: tap target lớn, feedback tức thì, trạng thái camera/loading/offline dễ hiểu; không phụ thuộc hover.

---

## 7. Responsive matrix và kiểm thử

| Viewport | Kiểm tra bắt buộc |
|---|---|
| 1440 × 900 | Căn lề, density, sidebar/topbar, bảng nhiều cột, vùng chính |
| 1024 px | Sidebar, toolbar wrapping, sticky table, panel/modal |
| 768 px | Tablet portrait/landscape, form columns, button wrapping, dialog width |
| 390 px | Điện thoại phổ biến, touch target, không overlap, thao tác chính |
| 320 px | Không tràn/đè text; các bảng lớn có scrolling container riêng và hint rõ |

Mỗi viewport phải được xem ở **light và dark**. Screenshot kiểm tra cả đầu trang, giữa nội dung, dialog/menu đang mở và trạng thái focus. Không chỉ test trang chủ.

### Điều kiện tiếp cận

- Text contrast WCAG AA: 4.5:1 chữ thường, 3:1 chữ lớn; controls/boundaries quan trọng tối thiểu 3:1.
- Focus ring rõ cả hai theme, 2 px trở lên hoặc tương đương; không chỉ `outline: none`.
- Touch target mục tiêu 44×44 px cho mobile.
- Keyboard: Tab/Shift+Tab, Enter/Space, Escape, focus trap trong modal, focus return.
- `prefers-reduced-motion`, 200–250 ms cho transition đơn giản; không animate layout liên tục.

---

## 8. Cách dùng Taste Skill an toàn và phù hợp

Taste Skill là một bộ agent skills công khai trong GitHub; mô tả nó nhấn mạnh art direction, tránh UI chung chung và kiểm tra trang trong browser. Skill `design-taste-frontend` hướng mạnh đến company/marketing pages và chứa quy tắc hero, section-height, photo, moments/effects. QLBV là ứng dụng vận hành bệnh viện nên **chỉ mượn các nguyên tắc hữu ích**: có design read, nhất quán art direction, không dùng template vô thức, kiểm tra bằng screenshot/browser và tiêu chí hoàn thiện rõ. Không đưa ảnh/hero/scroll scene hoặc quy tắc “one section per screen” vào bảng/form nghiệp vụ.

Nguồn tham khảo:
- Repo: <https://github.com/Leonxlnx/taste-skill>
- Skill chính: <https://github.com/Leonxlnx/taste-skill/blob/main/skills/taste-skill/SKILL.md>

Trước khi cài skill/script bên thứ ba vào repo, agent phải nêu rõ cần cài gì, phiên bản/commit nào, files nào sẽ thêm, license và tác động. Không tự động chạy installer hoặc để script sửa hàng loạt. Với dự án này, tài liệu này là project-specific design contract; không thay thế audit bảo mật hoặc kiểm tra code của skill.

---

## 9. Phân kỳ thực hiện đề xuất

1. **Phase 0 — Inventory:** route map, component inventory, ảnh hiện trạng, risk/usage priority, theme audit.
2. **Phase 1 — Foundations:** token màu, typography, focus, spacing, shared controls, table primitives. Chọn pilot ở dashboard + bảng chấm công + form đơn giản.
3. **Phase 2 — Core workflows:** hồ sơ bệnh án, chấm công/lịch trực, tài sản, công việc; mỗi phân hệ theo task path thực tế và test data.
4. **Phase 3 — Reporting/admin:** báo cáo, custom report, settings/permissions, audit trail.
5. **Phase 4 — Responsive/accessibility polish:** 768/390/320, keyboard, screen reader labels, reduced motion, contrast.
6. **Phase 5 — Remove legacy styling:** tìm gradient/purple, class mâu thuẫn, dark override lặp; xoá có review theo screenshot và regression test.

Mỗi phase có thể phát hành nhỏ; không yêu cầu một release chứa toàn bộ 71 route. Nếu mục tiêu là “một lệnh update” thì thay đổi cần được gom thành commit/release rõ, `typecheck` + build + smoke test đạt trước khi chạy update trên VPS; UI-only không được thêm migration database.

---

## 10. Checklist nghiệm thu dùng cho PR

### Visual
- [ ] Màn hình có một primary action; hierarchy đọc được trong 5 giây.
- [ ] Nền sáng sạch, không ngả đục; surface phân cấp không lẫn nhau.
- [ ] Không có gradient tím/lavender hoặc decorative gradient; không thêm card/gradient vô cớ.
- [ ] Typography tiếng Việt sắc nét; số liệu căn hàng; không có chữ mờ do opacity.
- [ ] Border, separators, selection, hover và focus rõ trong light + dark.

### Functional safety
- [ ] Không đổi route, quyền, API, validation, business rules, output/export, DB hoặc dữ liệu cũ.
- [ ] Bảng giữ identifier đối tượng và kỳ/ngày; màu trạng thái có text/icon tương trợ.
- [ ] Saving/error/empty/disabled/locked đều nói rõ trạng thái.
- [ ] Không có action nguy hiểm đặt cạnh CTA chính mà không xác nhận.

### Responsive/accessibility
- [ ] Browser review light + dark ở 1440/1024/768/390; kiểm tra 320 px.
- [ ] Không page overflow; table overflow nằm trong vùng cuộn có chủ đích.
- [ ] Keyboard focus, labels, dialog, contrast, touch target và reduced motion đạt.

### Engineering
- [ ] `git diff --check` sạch.
- [ ] `npm run typecheck` và `npm run build` đạt; tests liên quan đạt.
- [ ] Đã kiểm tra console/network errors trên các route pilot.
- [ ] Báo cáo rõ commit, files, routes đã test, routes chưa test, data/migration impact và rollback.

---

## 11. Quyết định phạm vi

Tài liệu này cho phép agent **audit, đề xuất và triển khai theo phase khi được giao**, nhưng không phải quyền để tự động thay toàn bộ UI một lượt, cài bên thứ ba, thay thương hiệu/logo, thay flow nghiệp vụ, cập nhật database hay deploy production. Nếu nhiệm vụ sau chỉ yêu cầu tài liệu/prompt, dừng sau khi lưu và trình bày tài liệu; nếu yêu cầu redesign, bắt đầu bằng inventory và pilot như mục 1.
