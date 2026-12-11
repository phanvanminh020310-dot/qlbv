# QLBV — Design contract cho đợt chuẩn hoá toàn bộ giao diện

> **Mục tiêu:** làm giao diện QLBV trông như một sản phẩm phần mềm bệnh viện được thiết kế và kiểm định bởi một đội product design nhiều kinh nghiệm: rõ ràng, tin cậy, gọn, có hệ thống, dễ thao tác trong ca làm việc dài; không giống landing page mẫu hoặc giao diện sinh tự động.
>
> **Trạng thái:** tài liệu yêu cầu và tiêu chí nghiệm thu. Đây chưa phải thông báo rằng toàn bộ 71 trang đã được redesign.
>
> **Cập nhật:** 2026-12-10 · Nhánh `main` đang ở `8d00d0d` tại thời điểm rà soát.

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

THIẾT KẾ LẠI LUỒNG THAO TÁC — KHÔNG CHỈ ĐỔI MÀU VÀ CARD
- Audit từng phân hệ theo nhiệm vụ thật: người dùng vào từ đâu, cần xem/so sánh/chọn gì, thao tác chính/phụ là gì, trạng thái sau mỗi hành động, cách huỷ/hoàn tác và đường thoát. Tạo interaction map trước khi sửa component.
- Với mỗi bảng/grid, định nghĩa rõ: row/column identity, sort/filter/search, selection, pagination/virtualization, fixed/sticky rows/columns, cell editing, bulk action, toolbar/context menu, empty/loading/error, keyboard focus và mobile fallback. Không thêm affordance (click row, double click, drag, swipe, long press) nếu không có chỉ dẫn và alternative keyboard/touch rõ.
- Với nút/menu/tabs/accordion/drawer/dialog/popover: xác định hành động, trạng thái open/closed, trigger, close behavior (Escape, click outside khi an toàn, nút đóng), focus vào đâu khi mở, trả focus về đâu khi đóng, disabled/pending state, và thứ tự tab. Không để overlay che mất trạng thái hoặc nút lưu.
- Bố trí CTA theo tần suất và mức độ rủi ro: hành động chính ổn định một vị trí; hành động hàng loạt chỉ hiện khi chọn dòng; hành động phá huỷ tách khỏi hành động lưu/duyệt; không dùng icon-only nếu không có accessible name và tooltip.
- Khi dữ liệu chưa lưu: không đóng modal, đổi tab, đổi route, đổi nhân viên/kỳ hoặc reset form âm thầm. Báo rõ thay đổi chưa lưu và cho ở lại/huỷ/tiếp tục; giữ draft khi request lỗi.
- Với save async: khóa double submit, hiển thị pending, chống request trùng, báo kết quả đúng sau phản hồi server; rollback optimistic UI nếu lỗi; không tự retry hành động không idempotent.
- Mọi thao tác ảnh hưởng dữ liệu phải giữ endpoint, payload, validation và quyền hiện hữu. Đổi cách bấm/drag không được vô tình đổi selection hay ghi dữ liệu. Bulk edit, reorder hoặc swipe-to-delete không được thêm nếu chưa có xác nhận nghiệp vụ và test hồi quy.
- Tối ưu thao tác lặp bằng keyboard shortcut/chọn nhiều chỉ khi có nhu cầu, có discoverability, không xung đột browser/OS, không cản người dùng screen reader và luôn có đường dùng chuột/touch.

CÁCH LÀM — KHÔNG ĐƯỢC BẮT ĐẦU BẰNG VIỆC SỬA 71 TRANG MỘT LƯỢT
1. Đọc README, package scripts, globals.css, app shell/sidebar/topbar, design tokens, các component Button/Card/Input/Table/Dialog/Tabs/PageHeader, auth/layout, module CSS và lịch sử commit. Kiểm tra trạng thái Git; giữ nguyên mọi thay đổi có sẵn.
2. Lập inventory mọi route và gom thành archetype: dashboard, danh sách/bảng, form/edit, detail, workflow/approval, calendar/schedule, analytics/report, admin/config, kiosk/mobile scan. Nêu các route trọng yếu và các component dùng chung trước khi sửa.
3. Với mỗi phân hệ, lập task flow theo vai trò: entry point → xem/tìm/lọc → chọn đối tượng → thao tác → xác nhận/lưu → phản hồi → quay lại/đóng/undo. Đánh dấu bước có nguy cơ nhầm nhân viên/người bệnh/khoa/kỳ hoặc ghi đè dữ liệu; xác minh từ source/test, không suy đoán.
4. Audit ảnh chụp ở light/dark và các chiều rộng tối thiểu 1440, 1024, 768, 390, 320 px; kiểm tra cả page cuộn, dialog/dropdown, sticky header/sidebar, table overflow và trạng thái hover/focus/disabled/loading/error/empty. Nếu chưa có login/test data, ghi rõ blocker, không giả vờ đã test.
5. Viết design read ngắn: người dùng chính, tác vụ tốn thời gian nhất, rủi ro khi bấm nhầm, cấu trúc thông tin, điểm lệch hệ thống. Chốt token và 2–4 màn hình đại diện làm pilot trước. Tránh làm thay đổi rộng trước khi review pilot.
6. Chuẩn hoá token + component dùng chung; sau đó migrate theo archetype/module nhỏ, không làm big-bang. Mỗi nhóm thay đổi phải build/typecheck/test và kiểm tra screenshot trước/sau.
7. Chỉ khi pilot đạt tiêu chí mới lan ra toàn hệ thống. Dùng diff nhỏ, giữ business logic và data contract. Không làm refactor backend/migration trong công việc UI.
8. Chạy test, typecheck, production build; dùng browser thật/Playwright nếu môi trường có. Lưu ảnh ở các viewport và theme. Tổng hợp route đã audit, route đã đổi, chưa đổi, lỗi còn mở và cách rollback.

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
- Mỗi hành động mở/đóng phải có quy tắc nhất quán: drawer mở từ nút nào, overlay có đóng bằng Escape không, click ngoài có an toàn không, focus vào tiêu đề/control nào, đóng xong focus quay về đâu. Tab/panel giữ state khi chuyển nếu không gây stale data; nếu route đổi thì báo state đã đổi.
- Với grid/table có edit: chọn rõ cell/row selection và edit mode; không dùng click một lần vừa chọn vừa ghi. Enter/F2 hoặc nút sửa có thể bắt đầu edit nếu pattern nhất quán; Escape huỷ draft ô; Enter/Tab commit đúng theo quy tắc đã có; lỗi giữ nguyên draft và focus về ô lỗi. Không thêm keyboard shortcut làm submit/delete bất ngờ.
- Drag-and-drop chỉ dùng cho sắp xếp có thể đảo ngược; có drag handle riêng, trạng thái kéo, vùng thả, phương án nút “Lên/Xuống” hoặc menu cho keyboard/touch. Không dùng swipe/long-press để xoá hoặc ghi dữ liệu nếu không có bước xác nhận rõ.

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

Rà soát lịch sử tại `8d00d0d`:

| Commit | Nội dung | Ý nghĩa với đợt thiết kế |
|---|---|---|
| `8d00d0d` | Thêm design contract cho đợt chuẩn hoá giao diện | Đợt tiếp theo bổ sung interaction map và tiêu chí thao tác an toàn xuyên phân hệ; tài liệu vẫn là hướng dẫn, chưa phải redesign toàn bộ. |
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

## 6.1 Thiết kế luồng thao tác xuyên phân hệ

Agent phải cải thiện **cách người dùng tìm, mở, thao tác, xác nhận, đóng và quay lại chức năng**, không chỉ sắp xếp lại card. Trước khi đổi layout, lập bản đồ tác vụ có vai trò và rủi ro dữ liệu:

| Điểm trong luồng | Câu hỏi bắt buộc | Tiêu chí thiết kế |
|---|---|---|
| Vào chức năng | Người dùng đến từ sidebar, dashboard, link chi tiết hay thông báo? | Breadcrumb/tiêu đề/đối tượng hiện tại rõ; active nav đúng; không tạo nhiều đường dẫn trùng gây nhầm. |
| Tìm và thu hẹp | Có search, filter, kỳ, khoa, trạng thái? | Control đặt gần dữ liệu; filter active nhìn thấy; reset dễ tìm; không mất filter ngoài ý muốn khi mở/đóng detail. |
| Chọn đối tượng | Đang thao tác trên nhân viên, người bệnh, tài sản, khoa hay kỳ nào? | Tên + mã/định danh phải hiển thị ở điểm xác nhận; selection không mơ hồ; không ngầm đổi đối tượng khi load lại. |
| Thực hiện | Đây là xem, sửa, duyệt, xuất, khoá hay xoá? | Nút dùng động từ rõ; primary/secondary/destructive phân biệt; action gần hàng tương ứng; quyền disabled có lý do. |
| Xác nhận/lưu | Có lưu tức thì, lưu theo form, autosave hay transaction nhiều bước? | Hiển thị phạm vi ảnh hưởng; pending; khóa double-submit; phản hồi success/error chỉ sau kết quả server. |
| Hoàn tất/quay lại | Đóng modal quay về đâu? Filter/scroll/selection có giữ? | Trả focus về trigger; giữ context khi hợp lý; trạng thái mới được cập nhật và thông báo. |
| Huỷ/đóng | Có draft chưa lưu hoặc request đang chạy? | Cảnh báo mất thay đổi; cancel an toàn; không đóng trong lúc mutation không thể huỷ mà không báo. |

### Bố cục bảng và grid

1. **Chọn đúng mô hình:** HTML table cho dữ liệu đọc; data grid chỉ khi cần tương tác từng ô/selection/keyboard; calendar/schedule grid cho thời gian; card list cho mobile nếu có thể giữ đủ định danh và so sánh. Đừng gắn role `grid` vào table tĩnh nếu không triển khai đầy đủ keyboard model.
2. **Thông tin nhận diện:** cột tên/mã/đơn vị và kỳ/ngày là anchor; freeze/sticky có giới hạn, z-index đúng; không để sticky columns che tiêu đề hoặc cell đang focus.
3. **Toolbar theo ngữ cảnh:** search/filter/export luôn sẵn khi phù hợp; bulk action chỉ hiện khi có dòng chọn và ghi rõ số lượng/đối tượng tác động; nhóm action hiếm vào menu “Thêm”.
4. **Sort/filter:** thể hiện cột đang sort, chiều sort, filter áp dụng và count kết quả; không sắp xếp nếu thay đổi thứ tự làm mất thứ bậc nghiệp vụ (ví dụ thứ tự ưu tiên hoặc STT cố định).
5. **Selection/edit:** phân biệt checkbox chọn dòng với click mở chi tiết và click edit cell. Hành vi nhất quán trên cả row/cell; tránh cả row là link khi row chứa nút/input.
6. **Edit cell:** chỉ bật nếu hành vi hiện hữu cho phép; ô focus có outline rõ; trạng thái chưa lưu/lỗi/locked rõ; điều hướng Tab/Enter không nhảy tới đối tượng khác một cách bất ngờ; không commit khi chỉ đổi focus nếu hiện tại không làm vậy.
7. **Table density:** cung cấp density compact/comfortable chỉ khi có nhu cầu; giữ line-height đọc được, hit target đủ lớn. Không giảm font để ép tất cả cột vào viewport; cuộn trong table container, có hint cuộn và giữ cột định danh.
8. **Long data:** pagination/virtualization chỉ sau khi đo; giữ selection/filter khi chuyển page nếu expected; không giả lập virtual rows làm screen reader mất thông tin.
9. **Empty/error/loading:** skeleton phản ánh cấu trúc; empty state nói filter nào đang loại hết dữ liệu và cách reset; lỗi giữ filter/draft, có retry; partial error không che dữ liệu còn đọc được.
10. **Chống thao tác nhầm:** với bảng chấm công/nhân sự, cell label accessible chứa tên + ngày; đang focus phải hiện cả dòng và cột nhưng không làm nội dung mờ; trước khi lưu bulk change cho xem summary đối tượng và số ô bị ảnh hưởng.

### Mẫu interaction cần audit theo phân hệ (xác minh với code/role hiện hành trước khi đổi)

| Phân hệ | Context luôn cần thấy | Bố cục thao tác nên xem xét | Guard chống nhầm |
|---|---|---|---|
| Hồ sơ bệnh án | Bệnh nhân + mã hồ sơ/đợt khám + trạng thái | Timeline/section hồ sơ, panel phụ, hành động theo quyền và trạng thái workflow | Trước hành động ảnh hưởng hồ sơ, xác nhận đúng bệnh nhân/đợt; tránh đặt action lâm sàng sát nhau; không tự đổi tab/record khi refresh. |
| Chấm công | Khoa/phòng + tháng + tên/MANV + ngày đang chọn | Toolbar filter tháng/khoa; cố định cột định danh; cell grid; phần tính tổng có toggle; legend ngày | Accessible label cho nhân viên + ngày; hover/focus cả row/column; không lưu do rê/chọn; pending cell rõ; bulk update phải có preview. |
| Lịch trực | Khoa/phòng + tuần/tháng + người/ca | Calendar/grid có chuyển kỳ và filter; side panel chi tiết khi cần giữ lịch nền | Drag chỉ nếu nghiệp vụ hiện tại cho phép; chỉ lưu sau xác nhận/response server; hiển thị xung đột/khóa trước khi commit. |
| Tài sản | Mã tài sản/serial + vị trí + trạng thái vòng đời | List có filter/search, detail pane, scan/barcode flow; nhóm action theo trạng thái | Confirm đúng mã tài sản và vị trí; nhận/điều chuyển/kiểm kê không được chạy do click row; giữ trace/audit hiện có. |
| Công việc/dự án | Tên task + người phụ trách + hạn + trạng thái | List/board/calendar tùy tác vụ; lọc nhanh; menu row; detail side panel | Đổi trạng thái qua transition được server chấp nhận; drag/drop không được vượt permission/workflow; tránh mất draft khi mở task khác. |
| Báo cáo | Kỳ + đơn vị + bộ lọc + thời điểm áp dụng | Filter bar/panel, preview bảng/chart, export action tách biệt | Trước export hiển thị scope/kỳ; disable nếu filter chưa hợp lệ; không để export lấy nhầm filter cũ hoặc nhiều khoa ngoài ý muốn. |
| Quản trị/cấu hình | Đối tượng cấu hình + phạm vi ảnh hưởng | Form sectioned, action lưu/hủy cố định, preview/diff nếu setting ảnh hưởng nhiều người | Nêu rõ phạm vi và hiệu lực; cảnh báo dirty state; destructive action tách xa save; không tự áp dụng khi chỉ đổi tab. |

Bảng này là **checklist audit**, không khẳng định mọi chức năng đều có đúng workflow trên. Đọc source, permission, API và tests để xác nhận từng luồng trước khi đề xuất thay đổi.

### Quy tắc nút, menu, modal, tab và chuyển màn

- Dùng button cho action, link cho điều hướng; không gắn click handler vào text/div nếu thiếu semantics và keyboard support.
- Một vùng có một primary CTA. Lưu/duyệt nằm ở vị trí ổn định; Cancel/Back là secondary; Delete/Lock/Reject có màu semantic và khoảng cách. Icon-only chỉ được dùng khi icon phổ biến, có accessible name và tooltip.
- Menu mở bằng click/keyboard, giữ focus logic; Escape đóng; click ngoài đóng khi không có draft/hoặc đóng không làm mất dữ liệu; menu item điều hướng phải đóng menu. Không dùng hover-only menu.
- Modal/dialog: tiêu đề nêu đối tượng và tác vụ; focus vào heading hoặc field đầu tiên theo context; Escape/backdrop theo mức an toàn; close trả focus về trigger. Dialog form có unsaved guard; modal không được vượt viewport và nội dung dài có vùng cuộn bên trong.
- Drawer dùng cho detail/filters khi cần giữ context bảng; mobile drawer phải có focus trap/close control; mở panel không làm mất scroll/filter của list.
- Tabs không dùng làm thay thế cho phân cấp trang nếu nội dung có thể deep-link; khi đổi tab có draft thì guard; active tab luôn nhìn ra được và keyboard arrow hỗ trợ khi phù hợp.
- Toast chỉ cho kết quả ngắn, không thay thế lỗi inline hoặc xác nhận nguy hiểm; thông điệp phải nêu việc gì đã xảy ra, không chỉ “Thành công”.
- Swipe chỉ dùng cho thao tác không phá huỷ hoặc khi có affordance rõ; không đặt delete/approve thành gesture ẩn. Drag có handle và phương án keyboard/touch. Không thêm shortcut toàn cục trùng browser.

### Contract an toàn dữ liệu và release một lệnh

- UI redesign không được thay đổi API/payload/validation/permission, unique keys, thứ tự nghiệp vụ, idempotency, transaction hay audit log. Không thêm autosave hoặc optimistic save nếu chưa chứng minh phù hợp API hiện tại.
- Không thực hiện mutation chỉ bằng hover, focus, row select, mở/đóng panel, đổi tab, scroll, swipe hay kéo thả. User phải chủ động xác nhận action ghi dữ liệu; disable double-submit khi đang pending.
- Test trước/sau ở dữ liệu giả lập và snapshot DB; kiểm tra quyền từng role, request payload, server validation, optimistic rollback, stale data, refresh/retry, double click, chuyển route khi pending và đóng tab khi còn draft.
- Phạm vi giao diện thuần phải giữ **không có migration/backend data change**. Sau khi merge, quy trình deploy VPS phải chỉ cần một lệnh chuẩn `cd /opt/qlbs && sudo bash deploy/update.sh` (không thêm lệnh build/restart thủ công, không dùng `--web` nếu script tự nhận diện diff). Chạy CI/typecheck/build trước; update script phải hoàn tất health check. Nếu có migration bắt buộc, không hứa “một lệnh không lỗi” trước khi test upgrade trên bản sao của database cũ và đường rollback.
- Không tuyên bố deploy production đã thành công khi chỉ có unit test/build; chỉ xác nhận sau khi chạy trên VPS và kiểm tra health/logs.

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

## 8. Skill và tài liệu tham khảo cho từng loại vấn đề

Dùng các nguồn này để tham khảo phương pháp, không coi số sao hay checklist của bên thứ ba là bằng chứng UI của QLBV đã đạt. Không cài/copy code chỉ vì skill nổi tiếng; agent phải xem README/SKILL.md, license, phạm vi, phiên bản/commit, dependencies và tác động trước.

| Nguồn | Phù hợp tham khảo | Giới hạn cần nhớ |
|---|---|---|
| [Taste Skill — `design-taste-frontend`](https://github.com/Leonxlnx/taste-skill) | Art direction, chống giao diện generic, consistency và browser-check. | Hướng nhiều đến company/marketing pages, hero/section/photos/moments. Không áp dụng one-section-per-screen, ảnh lớn hay scroll scene vào dashboard/bảng nghiệp vụ. |
| [UI UX Pro Max Skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | Tạo design-system direction; gợi ý palette/typography/UX rules, domain, chart và stack; có khuyến cáo anti-patterns. Dùng như checklist để so sánh phương án, đặc biệt no purple-gradient. | Kết quả generator là đề xuất, không phải thiết kế đúng tuyệt đối; phải fit với brand hiện tại, tiếng Việt, hospital workflows, Tailwind v4 và component stack. Không nhận token/palette mà chưa contrast-check. |
| [Yafa-UI Dashboard Agent Skill](https://github.com/rejourneyco/yafa-ui-dashboard) | Dashboard/admin analytics, sidebar, KPI/chart/table/filter, responsive behavior và states; liên quan hơn Taste Skill đối với data-heavy product surfaces. | Chỉ lấy patterns phù hợp từng dashboard; không chuyển toàn bộ dashboard template thành layout bắt buộc cho hồ sơ, lịch, form hoặc chấm công. |
| [React Aria — Table / Interactions](https://react-aria.adobe.com/Table/useTable.html) | Reference cho semantics, roving focus, arrow-key navigation, sorting/selection announcements, focus restoration, overlay behavior. | Đây là interaction/accessibility library/reference, không phải “skill” và không đồng nghĩa phải thay thư viện hiện tại. Chỉ mượn behavior patterns tương thích DOM/component có sẵn. |

Taste Skill là agent-skill công khai trên GitHub; mô tả chính nhấn mạnh art direction và kiểm tra browser. UI UX Pro Max công bố searchable design/UX guidance cho nhiều ngành và stack; Yafa tập trung dashboard; React Aria mô tả bảng có tương tác và keyboard. Các nguồn này bổ trợ nhau: **Taste = visual direction; UI UX Pro Max = design-system/UX prompts; Yafa = dashboard architecture patterns; React Aria = interaction semantics/accessibility.** Không có nguồn nào được áp nguyên xi lên toàn bộ app.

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
- [ ] Task flow theo role ghi rõ entry → find/filter → select → action → confirm/save → feedback → close/back/undo.
- [ ] Bảng giữ identifier đối tượng và kỳ/ngày; selection/edit/open-detail không bị trộn; màu trạng thái có text/icon tương trợ.
- [ ] Saving/error/empty/disabled/locked đều nói rõ trạng thái; lỗi không làm mất draft.
- [ ] Modal/menu/drawer/tab có quy tắc mở/đóng/focus/Escape/click-outside/unsaved changes rõ ràng.
- [ ] Double submit, stale data, retry, close while pending và hành động nhiều dòng được kiểm thử.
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
