# Đặc tả thiết kế Gentelella v4 — để đổi giao diện qlbv giống 99%

> Nguồn trích xuất: repo `ColorlibHQ/gentelella`, bản **4.2.2**, commit `3f9d772` (2026-11-17), clone tại `/tmp/gentelella`.
> Toàn bộ số đo lấy trực tiếp từ SCSS gốc `src/scss/v4/` (không Bootstrap, không jQuery — design system tự chứa).
> Live demo tương ứng: https://preview.colorlib.com/theme/gentelella/production/index.html
> Ngày trích: 2026-12-16. Chỉ đọc, không sửa repo qlbv.

## 0. Bản đồ file nguồn (tên file thực tế)

| File | Dòng | Nội dung |
|---|---|---|
| `src/scss/v4/main.scss` | 15 | Entry, `@use` theo thứ tự: tokens → layout → components → forms → widgets → pages → datatable → auth → apps → rtl |
| `src/scss/v4/_tokens.scss` | 164 | CSS variables sáng + tối, reset, body, scrollbar, link |
| `src/scss/v4/_layout.scss` | 660 | Sidebar, topbar, breadcrumb, search, main, grid, footer, responsive, rail mode |
| `src/scss/v4/_components.scss` | 1715 | Button, card, table, status, progress, toggle, toast, menu-popover, modal, avatar, tooltip, tabs, pagination, stepper, accordion, drawer, timeline, banner, popover, empty state, cmdk |
| `src/scss/v4/_forms.scss` | 919 | Input/select/textarea/checkbox/radio/switch/slider/tag-input/OTP/multi-select/date-range/rich-text |
| `src/scss/v4/_widgets.scss` | 354 | Stat card, chart card, activity, visitors, todo, donut |
| `src/scss/v4/_pages.scss` | 1510 | Pagination (bản trang), alert, chip, calendar, inbox, invoice, project/product card… |
| `src/scss/v4/_datatable.scss` | 178 | Override DataTables v2: toolbar, search, paging, sort indicator |
| `src/scss/v4/_auth.scss` | 219 | Login/register/error/maintenance |
| `src/scss/v4/_apps.scss` | 1644 | Kanban, chat, file manager, pricing, FAQ… (ít liên quan qlbv) |
| `src/scss/v4/_rtl.scss` | 100 | Override RTL (qlbv không cần) |

**Nguyên tắc cốt lõi (DNA ghi trong `_tokens.scss`):** sidebar tối luôn luôn (kể cả light mode) · teal `#1ABB9C` · nền trang `#f5f7fb` · Inter 14px base, line-height 1.4286 · radius 4/6/8 · shadow gần như vô hình (viền 1px là chính).

---

## 1. Token màu

### 1.1. Token chính — sáng (`:root`) và tối (`[data-theme="dark"]`)

Dark mode **chỉ ghi đè các token trong bảng này**; mọi token không liệt kê ở cột tối giữ nguyên giá trị sáng (đặc biệt: toàn bộ sidebar, primary, bảng màu phụ).

| Token | Sáng | Tối | Ghi chú |
|---|---|---|---|
| `--primary` | `#1ABB9C` | *(giữ nguyên)* | Teal thương hiệu |
| `--primary-dk` | `#169f85` | *(giữ nguyên)* | Hover của nút primary; đầu cuối gradient avatar |
| `--primary-lt` | `rgba(26,187,156,0.06)` | `rgba(26,187,156,0.14)` | Nền nhạt primary: focus ring, active menu con, chip, icon stat |
| `--body-bg` | `#f5f7fb` | `#0f1623` | Nền trang; cũng là nền hover của icon-button topbar/card-opt |
| `--bg-surface` | `#ffffff` | `#1a2332` | Card, modal, dropdown, input |
| `--bg-surface-secondary` | `#f9fafb` | `#141d2b` | Header bảng, hover hàng bảng, nền tabs-pill, input disabled, skeleton |
| `--border-color` | `#e6e7eb` | `rgba(255,255,255,0.08)` | Viền chính: card, input, topbar dưới |
| `--border-color-light` | `#eff0f3` | `rgba(255,255,255,0.05)` | Viền nhẹ: header/footer card, hàng bảng, footer trang |
| `--border-translucent` | `rgba(4,32,69,0.08)` | `rgba(255,255,255,0.08)` | Vòng 1px trong shadow-card/popover |
| `--text` | `#1e2633` | `#e6ebf2` | Chữ chính |
| `--text-secondary` | `#626d7d` | `#b3bccb` | Chữ phụ, ô bảng, nút outline |
| `--text-muted` | `#7e8896` | `#8a93a3` | Chữ mờ, header bảng, icon topbar |
| `--text-disabled` | `#c0c7cf` | `#5a6473` | Placeholder, separator breadcrumb, page disabled |
| `--shadow` | `rgba(30,38,51,0.04) 0 2px 4px 0` | `rgba(0,0,0,0.4) 0 2px 4px 0` | Shadow mặc định (card, nút outline) |
| `--shadow-card` | `0 0 0 1px var(--border-translucent), rgba(30,38,51,0.04) 0 2px 4px 0` | `0 0 0 1px var(--border-translucent), rgba(0,0,0,0.3) 0 2px 4px 0` | Auth card |

### 1.2. Sidebar (giống hệt ở cả sáng và tối — sidebar luôn tối)

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--sidebar-bg` | `#1a2332` | Nền sidebar (trùng `--bg-surface` của dark) |
| `--sidebar-hover` | `rgba(255,255,255,0.04)` | Nền hover nav-link, sublink, sidebar-user |
| `--sidebar-active` | `rgba(26,187,156,0.08)` | Nền nav-link/sublink active |
| `--sidebar-text` | `#7b8fa3` | Chữ menu thường, role user, icon more |
| `--sidebar-text-hover` | `#c5d0dc` | Chữ menu hover; parent của nhóm đang chứa trang active |
| `--sidebar-text-active` | `#ffffff` | Chữ menu active |
| `--sidebar-border` | `rgba(255,255,255,0.06)` | Viền dưới brand, trên footer, đường guide submenu |
| Nhãn nhóm `.nav-label` | `rgba(123,143,163,0.5)` | = sidebar-text ở 50% |
| Guide submenu khi mở | `rgba(255,255,255,0.10)` | Đường dọc; tick hover `rgba(255,255,255,0.25)` |
| Scrollbar sidebar | thumb `rgba(255,255,255,0.08)`, rộng 3px | |
| Brand name / tên user | `#ffffff` | Phần phụ của brand (`small`) dùng `--sidebar-text` |

### 1.3. Topbar

| Phần tử | Sáng | Tối |
|---|---|---|
| Nền topbar | `rgba(255,255,255,0.85)` + `backdrop-filter: blur(12px)` | `rgba(20,29,43,0.85)` + blur 12px (override riêng trong `_tokens.scss`) |
| Viền dưới | `1px solid var(--border-color)` | như sáng (token tự đổi) |
| Icon-button hover | nền `--body-bg`, chữ `--text` (thường `--text-secondary`) | tự theo token |
| Dot thông báo | nền `--red`, viền `1.5px solid white`; tối: viền `var(--bg-surface)` | |
| Nút Docs (`.tb-docs`) | chữ `--primary`, nền `color-mix(primary 8%)`, viền `color-mix(primary 25%)`; hover nền 15%, chữ `--primary-dk` | tự theo token |

### 1.4. Bảng màu phụ + nền nhạt (`-lt`)

| Token | Giá trị | `-lt` sáng | `-lt` tối |
|---|---|---|---|
| `--blue` (info) | `#066fd1` | `rgba(6,111,209,0.06)` | `rgba(6,111,209,0.18)` |
| `--azure` | `#4299e1` | `rgba(66,153,225,0.06)` | `rgba(66,153,225,0.16)` |
| `--green` (success) | `#2fb344` | `rgba(47,179,68,0.06)` | `rgba(47,179,68,0.16)` |
| `--lime` | `#74b816` | — (không có `-lt`) | — |
| `--yellow` (warning) | `#f59f00` | `rgba(245,159,0,0.06)` | `rgba(245,159,0,0.16)` |
| `--orange` | `#f76707` | — | — |
| `--red` (danger) | `#d63939` | `rgba(214,57,57,0.06)` | `rgba(214,57,57,0.16)` |
| `--pink` | `#d6336c` | — | — |
| `--purple` | `#ae3ec9` | `rgba(174,62,201,0.06)` | `rgba(174,62,201,0.16)` |
| `--indigo` | `#4263eb` | — | — |
| `--cyan` | `#17a2b8` | `rgba(23,162,184,0.06)` | `rgba(23,162,184,0.16)` |

Màu chữ cảnh báo vàng dùng riêng `#b45309` (status-yellow, alert-warning, chip-yellow, calendar-event.yellow) vì `--yellow` trên nền nhạt thiếu tương phản — giữ nguyên cả dark mode (không override).

Màu hover/biên của nút màu (hard-code, không phải token): success hover/viền `#1a8a32`, warning `#c97f00`, danger `#a82b2b`.

Badge trên sidebar (nền tối nên chữ sáng hơn): red nền `rgba(214,57,57,0.15)` chữ `#f87171`; blue nền `rgba(66,153,225,0.12)` chữ `#60a5fa`; teal nền `--primary-lt` chữ `--primary`.

### 1.5. Link, selection, scrollbar, focus

| Hạng mục | Giá trị |
|---|---|
| Link `a` | màu `--primary`, không gạch chân; hover gạch chân |
| Link breadcrumb | kế thừa màu mờ; hover `--primary` + gạch chân offset 2px |
| `::selection` | **Không định nghĩa** — dùng mặc định trình duyệt |
| Scrollbar toàn cục | rộng 6px; track trong suốt; thumb `rgba(0,0,0,0.1)` bo 3px; tối: thumb `rgba(255,255,255,0.12)` |
| Focus bàn phím `:focus-visible` | `outline: 2px solid var(--primary); outline-offset: 2px; border-radius: 4px` (nav-link: offset −2px) |
| Focus input | viền `--primary` + `box-shadow: 0 0 0 3px var(--primary-lt)` (= teal 6% sáng / 14% tối) |
| Skip-link | nền `--primary`, chữ trắng, bo 6px, đệm 8×14, trượt từ trên xuống 150ms |


---

## 2. Typography

| Token | Giá trị |
|---|---|
| `--font` | `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` |
| Nạp font (HTML gốc) | Google Fonts `Inter:wght@300;400;500;600;700` + preconnect |
| `--font-mono` | `'SF Mono', Monaco, Consolas, 'Liberation Mono', monospace` |
| `--font-size` (body) | `0.875rem` = **14px** |
| `--line-height` | **1.4286** (= 20/14) |
| Weight | normal 400 · medium 500 · bold **600** (token `--font-weight-bold` là 600, không phải 700; 700 chỉ dùng điểm: brand-icon, error-code, display) |
| Antialiasing | `-webkit-font-smoothing: antialiased` |

**Lưu ý quan trọng:** SCSS **không** định nghĩa thang `h1–h6` toàn cục (reset `* { margin:0; padding:0 }`). Thang dưới đây lấy từ trang mẫu `production/typography.html` (inline style — đó là chuẩn thị giác của template):

| Cấp | Cỡ / weight / letter-spacing / line-height |
|---|---|
| Display XL | 56px / 700 / −2px / 1.05 |
| Display L | 42px / 700 / −1.4px / 1.1 |
| Display M | 32px / 700 / −1px / 1.15 |
| H1 | 28px / 700 / −0.5px / 1.2 |
| H2 | 22px / 600 / −0.4px / 1.25 |
| H3 | 18px / 600 / 0 / 1.3 |
| H4 | 15px / 600 / 0 / (1.4286) |
| Lead paragraph | 16px / 400 / line-height 1.65 |
| Body | 14px / 400 / 1.4286 (đoạn văn dài: 14px `--text-secondary` / 1.7) |
| Secondary | 13px / 400, màu `--text-secondary` |
| Helper | 12px / 500, màu `--text-muted` |
| Eyebrow/pretitle | 11px / 600 / uppercase / letter-spacing 0.4px, `--text-muted` |
| Small | 11px, `--text-muted` |
| Footnote | 12.5px / 1.55, `--text-muted` |

Cỡ chữ theo ngữ cảnh (từ SCSS, đây mới là phần quyết định cảm giác "giống 99%"):

| Ngữ cảnh | Cỡ / weight / khác |
|---|---|
| Page title | 18px / 600 / line-height 1.3 |
| Page pretitle | 11px / 600 / uppercase / ls 0.4px / margin-bottom 2px |
| Brand sidebar | 15px / 600 / ls −0.2px; phần `small` 13px / 400 |
| Nhãn nhóm sidebar | 10px / 600 / uppercase / ls 0.5px |
| Menu sidebar cấp 1 | 13px / 400; active 500 |
| Menu sidebar cấp 2 (sublink) | 12.5px / 400; active 500 |
| Tên user sidebar / role | 12.5px / 500, lh 1.2 / 11px, lh 1.2 |
| Breadcrumb topbar | 13px; trang hiện tại 500 màu `--text` |
| Search topbar | 13px; placeholder `--text-disabled`; kbd 10px lh 18px |
| Card title / subtitle | 13px / 600 / 11.5px `--text-muted` margin-top 1px |
| Bảng | 13px; header 11px / 600 / uppercase / ls 0.3px |
| Nút | 12.5px / 500 (sm 12px, lg 13.5px) |
| Nhãn form | 12px / 500, màu `--text`, margin-bottom 6px |
| Input | 13px |
| Help/error form | 11.5px |
| Badge sidebar | 10px / 600 / lh 1.6 |
| Chip | 11.5px / 500 |
| Status (chấm + chữ) | 11.5px / 500 |
| Tab pill / underline | 12.5px / 500 / 13px / 500 |
| Phân trang | 12.5px / 500 (bản `_pages` và DataTables: 12px) |
| Modal title | 15px / 600 / ls −0.1px |
| Toast | 13px / 500 |
| Tooltip | 11px / 500 |
| Menu dropdown item | 13px |
| Stat label / value / change | 11.5px / 500 / uppercase / ls 0.3px · 22px / 600 / ls −0.5px / lh 1.2 · 11px / 600 |
| Chart stat | 24px / 600 / ls −0.5px / lh 1 |
| Footer trang | 12px `--text-muted` |
| Code inline / pre | mono 12px / 12.5px lh 1.55 |
| Kbd | 11px / 500, viền dưới dày 2px |
| Số liệu | `font-variant-numeric: tabular-nums` ở slider-value, date-range summary, countdown |

---

## 3. Layout, khoảng cách, radius, shadow

### 3.1. Khung trang

| Hạng mục | Số đo |
|---|---|
| Sidebar mở | rộng **252px** (`--sidebar-w`), fixed trái, full-height, z-index 100, chuyển width 220ms `cubic-bezier(0.2,0,0,1)` |
| Sidebar thu gọn (rail, desktop >768px) | **64px** (ghi đè `--sidebar-w`), chỉ icon |
| Topbar | cao **56px**, fixed, bắt đầu từ `left: var(--sidebar-w)`, đệm ngang 24px, z-index 90 |
| Brand block sidebar | cao 56px (khớp topbar), đệm 0 16px, gap 10px, viền dưới `--sidebar-border` |
| Main | `margin-left: var(--sidebar-w)`, `padding-top: 56px`, min-height 100vh |
| Nội dung `.page-wrapper` | đệm **20px 24px 40px** (mobile ≤768px: 12px) |
| Page header | margin-bottom 20px; hàng title+actions gap 12px, wrap |
| Page actions | gap 6px |
| Footer | đệm 16px 24px, viền trên `--border-color-light`, 12px |
| Grid `.row` | CSS grid, gap 16px, margin-bottom 16px (hàng cuối 0) |
| Cột | `.col-4/3/2/1` chia đều `minmax(0,1fr)`; `.col-8-4` = 2fr:1fr; `.col-4-8` = 1fr:2fr |
| Backdrop sidebar mobile | `rgba(15,23,42,0.4)` + blur 2px, z-index 95 |

### 3.2. Thang khoảng cách (4px base)

`--space-1` 4px · `--space-2` 8px · `--space-3` 12px · `--space-4` 16px · `--space-5` 24px · `--space-6` 32px · `--space-7` 48px · `--space-8` 64px. (Ngoại lệ ngoài thang được phép khi cần: 14px, 10px, 6px… xuất hiện nhiều trong component.)

### 3.3. Radius

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--radius-sm` | **4px** | Nút, input, nav-link, menu item, pagination, tooltip, segmented item |
| `--radius` | **6px** | Search topbar, toast, menu-popover, alert, list-group, accordion, stat-icon, tabs-pill |
| `--radius-lg` | **8px** | Card, modal, auth-card, date-range popover, cmdk |
| Ngoài thang | 3px (badge sidebar, kbd topbar, chart-tab, progress), 7px (brand-icon auth), 10–12px (pill/badge panel/tag), 11px (chip = nửa chiều cao 22), 50% (avatar, chấm), 999px (switch track) | |

### 3.4. Shadow (thang đầy đủ, từ nhẹ tới nặng)

| Mức | Giá trị | Dùng cho |
|---|---|---|
| Card/nút outline | `rgba(30,38,51,0.04) 0 2px 4px 0` | `.card`, `.btn-outline` |
| Card + vòng viền | `0 0 0 1px var(--border-translucent), rgba(30,38,51,0.04) 0 2px 4px 0` | auth-card |
| Tab pill active | `0 1px 2px rgba(15,23,42,0.06)` | |
| Segmented active | `0 1px 3px rgba(15,23,42,0.06), 0 0 0 1px var(--border-translucent)` | |
| Search-suggest | `0 4px 12px rgba(15,23,42,0.06)` | |
| Popover | `0 6px 20px rgba(15,23,42,0.10)` | multi-select menu: `0 6px 16px …0.10` |
| Toast / menu-popover | `0 8px 24px rgba(15,23,42,0.12), 0 0 0 1px var(--border-translucent)` | |
| Rail tooltip | `0 2px 8px rgba(15,23,42,0.18)` | |
| Date-range | `0 10px 30px rgba(15,23,42,0.12), 0 0 0 1px var(--border-translucent)` | |
| Drawer | `−10px 0 30px rgba(0,0,0,0.12)` | |
| CmdK | `0 20px 50px rgba(0,0,0,0.18), 0 0 0 1px var(--border-translucent)` | |
| Modal | `0 24px 48px rgba(15,23,42,0.18), 0 0 0 1px var(--border-translucent)` | |
| Focus ring | `0 0 0 3px var(--primary-lt)` | mọi input/switch/checkbox |
| Núm toggle/switch | `0 1px 3px rgba(0,0,0,0.12–0.16)` | |

Dark: chỉ `--shadow`/`--shadow-card` đổi (đen 0.4/0.3); các shadow popover/modal giữ nguyên giá trị sáng.

### 3.5. Chuyển động + z-index

| Hạng mục | Giá trị |
|---|---|
| Hover màu/nền | 100–120ms |
| Input focus (viền+ring) | 150ms |
| Sidebar width / submenu mở / modal vào | 220ms `cubic-bezier(0.2,0,0,1)` |
| Chevron xoay | 200ms cùng easing; nav-chev 90°, ms-chev/accordion 180° |
| Toast | opacity 180ms + translateY 8px→0, 180ms |
| Menu popover | `menu-in` 140ms: fade + translateY −4px→0 |
| View transition giữa trang | cross-fade 180ms `cubic-bezier(0.2,0,0,1)`; reduced-motion → 0s |
| Z-index | popover nội dung 50 · topbar 90 · backdrop sidebar 95 · sidebar/tooltip 100 · rail tooltip 110 · date-range 220 · drawer backdrop 250 / drawer 260 · cmdk 300 · toast 1000 · menu-popover 1100 · modal 1200 |

### 3.6. Icon

SVG inline `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, stroke-width **1.5** (đa số; một số 2). Kích thước theo ngữ cảnh ở mục 4. SVG không có width/height mặc định 1em.


---

## 4. Component

### 4.1. Sidebar

| Phần tử | Số đo |
|---|---|
| Brand icon | 28×28, nền `--primary`, bo 6px, chữ trắng 700 13px (auth: 32×32 bo 7px chữ 14px) |
| Nav cuộn | flex 1, `overflow-y:auto`, đệm 8px 0, scrollbar 3px |
| Nhóm `.nav-group` | đệm ngang 8px, margin-bottom 2px |
| Nhãn nhóm | đệm 16px 12px 4px; 10px/600/uppercase/ls 0.5px; `rgba(123,143,163,0.5)` |
| **Nav-link** | flex, gap 10px, đệm **6px 12px**, min-height **32px**, bo 4px, 13px, màu `--sidebar-text`, margin-bottom 1px, transition nền/chữ 120ms |
| Nav-link hover | chữ `--sidebar-text-hover`, nền `--sidebar-hover` |
| Nav-link active | chữ trắng, nền `--sidebar-active` (teal 8%), weight 500 — **không có thanh chỉ báo dọc**, chỉ nền + đậm chữ |
| Icon nav-link | 18×18, opacity 0.5 → hover/active 0.85 |
| Badge trong nav-link | đẩy phải (`margin-left:auto`), 10px/600, đệm 1px 6px, bo 3px, lh 1.6 (màu ở §1.4) |
| Chevron nhóm | đẩy phải, opacity 0.55 → hover 0.9; mở: xoay 90°, opacity 1; 200ms |
| Parent khi con active | chữ `--sidebar-text-hover`, icon opacity 0.85 (kể cả khi đóng) |
| Submenu | mở bằng grid-rows 0fr→1fr 220ms; vùng con đệm 4px 0 4px **28px** |
| Đường guide dọc | 1px, cách trái 19px, top/bottom 4px, `--sidebar-border`; khi mở `rgba(255,255,255,0.10)` |
| **Sublink** | đệm **7px 12px**, 12.5px, bo 4px, margin dọc 1px, gap 10px |
| Tick ngang sublink | 8×1px ở trái −9px giữa chiều cao, `--sidebar-border`; hover `rgba(255,255,255,0.25)`; **active: teal `--primary`, dài 12px, trái −13px** |
| Sublink hover/active | như nav-link (active thêm weight 500) |
| Accordion | mở một nhóm đóng các nhóm khác; nhóm chứa trang active tự mở |
| Footer user | viền trên `--sidebar-border`, đệm 8px; hàng user đệm 8px bo 4px hover nền `--sidebar-hover`, gap 10px |
| Avatar user sidebar | 32×32 tròn, gradient `135deg, --primary → --primary-dk`, chữ 12px/600 trắng; chấm online 8×8 `--green`, viền 2px màu `--sidebar-bg`, góc dưới phải −1px |
| Nút more user | 24×24, ẩn (opacity 0) → hover hàng user hiện |
| **Rail mode (64px)** | brand căn giữa, ẩn tên; ẩn nhãn nhóm, chữ menu, badge, chevron, info user; nav-link căn giữa đệm 8px; submenu inline ẩn → flyout khi click; tooltip hover: nền `--text`, chữ `--bg-surface`, 11.5px/500, đệm 5px 9px, bo 4px, cách trái 100%+12px, shadow `0 2px 8px rgba(15,23,42,0.18)`, fade+trượt 120ms; icon toggle xoay 180° |

### 4.2. Topbar

| Phần tử | Số đo |
|---|---|
| Bố cục | flex space-between, đệm 0 24px; trái gap 12px, phải gap 2px |
| Nút toggle sidebar | 34×34, bo 4px, icon 18×18, màu `--text-secondary`, hover nền `--body-bg` chữ `--text`; luôn hiện (desktop: rail; mobile: drawer) |
| Breadcrumb | 13px `--text-muted`, gap 4px; hiện tại `--text` 500; separator `--text-disabled` |
| **Search box** | rộng **240px**; input cao **32px**, đệm 0 10px 0 32px, nền `--body-bg`, viền `--border-color`, bo **6px**, 13px; focus viền primary + ring 3px `--primary-lt`; icon 14×14 cách trái 9px màu `--text-muted`; kbd góc phải 6px, 10px, nền surface, viền border, bo 3px, lh 18px, đệm 0 5px |
| Icon-button `.tb-btn` | 32×32, bo 4px, icon 18×18, màu `--text-secondary`, hover nền `--body-bg` chữ `--text`, transition 120ms |
| Dot trên tb-btn | 6×6 `--red`, viền 1.5px trắng, top/right 6px |
| Avatar topbar | 28×28 tròn, gradient primary, chữ 11px/600, margin-left 6px, hover `scale(1.06)` 120ms |
| Dropdown (thông báo/tin nhắn/user) | dùng `.menu-popover` / `.menu-panel` ở §4.9 |

### 4.3. Card

| Phần tử | Số đo |
|---|---|
| Card | nền `--bg-surface`, viền 1px `--border-color`, bo **8px**, shadow `--shadow`; **không hover nâng** (chỉ transition shadow 150ms) |
| Header | flex space-between, gap ≥16px, wrap, đệm **12px 16px**, min-height **44px**, viền dưới `--border-color-light` |
| Title / subtitle | 13px/600 `--text` / 11.5px `--text-muted` margin-top 1px |
| Nút option header | 26×26 bo 4px, icon 14×14, màu muted, hover nền `--body-bg` |
| Body | đệm **16px** (`.p-0` = 0, dùng cho bảng tràn viền) |
| Footer | đệm 10px 16px, viền trên `--border-color-light` |
| Khoảng cách giữa card | grid gap 16px, hàng cách nhau 16px |
| Stat card | đệm 16px, gap 14px; icon-box 40×40 bo 6px nền `-lt` chữ màu tương ứng, icon 20×20; label/value/change ở §2; sparkline cao 28px cột rộng 4px gap 2px bo 2px opacity 0.25/0.4 (lẻ)/0.8 (cuối) |
| Chart card | header đệm 16px 16px 0; vùng chart đệm 16px cao 200px; lưới `stroke --border-color-light` dash 4 3; nhãn trục 10px muted; đường stroke-width 1.5 bo đầu; fill opacity 0.04 |

### 4.4. Nút

| Hạng mục | Số đo |
|---|---|
| Base `.btn` | inline-flex, gap 5px, cao **32px**, đệm 0 12px, bo **4px**, 12.5px/500, lh 1, viền 1px trong suốt, nowrap, transition 120ms; icon 14×14 |
| `.btn-sm` | cao 28px, đệm 0 10px, 12px |
| `.btn-lg` | cao **38px**, đệm 0 16px, 13.5px (nút submit auth: btn-primary cao 38px full-width căn giữa) |
| `.btn-icon` | vuông theo size: 32 / 28 (sm) / 38 (lg), đệm 0 |
| Primary | nền `--primary`, chữ trắng, viền `--primary-dk`; hover nền `--primary-dk` |
| Outline | nền `--bg-surface`, chữ `--text-secondary`, viền `--border-color`, shadow `--shadow`; hover nền `--bg-surface-secondary` chữ `--text` |
| Success / Warning / Danger | nền `--green`/`--yellow`/`--red`, chữ trắng, viền+hover `#1a8a32`/`#c97f00`/`#a82b2b` |
| Ghost | trong suốt, chữ `--text-secondary`; hover nền `--bg-surface-secondary` chữ `--text` |
| Disabled | **SCSS không có rule `.btn:disabled`** — trang mẫu dùng inline `opacity:.5;cursor:not-allowed` (form_buttons) |
| Loading | `[aria-busy=true]`: chặn click, opacity 0.85; spinner 12×12 viền 1.5px quay 700ms |
| Button group | các nút dính nhau margin −1px, chỉ bo góc ngoài 4px; `.active`: nền `--primary-lt`, chữ+viền `--primary` |
| Không có | variant info/azure/purple, nút bo tròn (pill), nút block riêng |

### 4.5. Form

| Phần tử | Số đo |
|---|---|
| Form-group | margin-bottom 16px |
| Label | 12px/500 `--text`, margin-bottom 6px; dấu `*` required màu `--red` cách 2px |
| Help / error | 11.5px `--text-muted` / `--red`, margin-top 4px |
| **Input `.form-control`** | cao **36px**, đệm 0 12px, 13px, nền `--bg-surface`, viền 1px `--border-color`, bo **4px**, transition viền/ring 150ms |
| Placeholder | `--text-disabled` |
| Hover (chưa focus) | viền `--text-muted` |
| Focus | viền `--primary` + ring `0 0 0 3px var(--primary-lt)` |
| Disabled | nền `--bg-surface-secondary`, chữ `--text-muted`, `not-allowed` |
| Invalid | viền `--red`; focus ring `0 0 0 3px var(--red-lt)` |
| Textarea | min-height 90px, đệm 8px 12px, lh 1.5, resize dọc |
| Select | như input + ẩn mũi tên gốc, đệm phải 32px, chevron SVG 12×12 stroke `#9ba5b1` cách phải 10px |
| Input trong modal | cao 34px, đệm 0 10px, bo 6px; label 12px/500 `--text-secondary` margin-bottom 5px; hàng cách 14px |
| Checkbox/radio | **16×16**, viền 1.5px `--border-color`, bo 4px (radio tròn), nền surface; hover viền primary; checked nền+viền `--primary`, dấu tick trắng 4×8 viền 1.5px xoay 45° / chấm radio trắng 6×6; focus-visible ring 3px `--primary-lt`; hàng `.form-check` gap 8px đệm dọc 4px chữ 13px |
| **Switch** | track **36×20** bo 999px nền `--border-color` (bản `.toggle` trong components: nền `#d1d5db` bo 10px); núm trắng 16×16 cách 2px shadow `0 1px 3px rgba(0,0,0,0.16)`; checked nền `--primary`, núm trượt 16px; transition 150ms; nhãn 13px gap 10px |
| Hàng toggle có mô tả | đệm dọc 8px, viền dưới light; nhãn 13px, mô tả 11.5px muted |
| Input-group icon | đệm trái input 36px; icon 14×14 cách trái 11px muted |
| Input affix (prefix/suffix) | khung viền bo 4px; affix đệm 0 12px, 12.5px muted, nền secondary, viền ngăn `--border-color`; focus-within ring primary |
| Segmented | nền secondary bo 6px đệm 3px gap 2px; item đệm 6px 14px 12px/500 muted bo 4px; active nền surface chữ `--text` shadow segmented (§3.4) |
| Slider | rãnh cao 4px nền `--border-color` bo 2px; núm 16×16 primary viền 2px surface + ring 1px primary; giá trị 12.5px/500 tabular min-width 40px |
| Tag-input / multi-select | min-height 36px, đệm 6px 8px (ms: 4px 8px 4px 4px), viền bo 4px, focus ring; pill nền `--primary-lt` chữ primary 12px/500 đệm 2px 4px 2px 8px bo 12px, nút × 16–18px tròn hover nền teal 18%; menu ms: cách 4px, max-height 220px, đệm 4px, bo 4px, shadow `0 6px 16px rgba(15,23,42,0.10)`, option đệm 7px 10px 13px hover/active nền `--primary-lt` chữ primary |
| OTP | ô 44×48, chữ 18px/600 căn giữa, bo 4px, gap 8px; có số → viền primary |
| File input | khung viền bo 4px; nút chọn đệm 0 14px nền secondary 12.5px/500; tên file 12.5px muted đệm 0 12px |
| Stepper số | khung viền bo 4px; nút ± rộng 32px nền secondary; input rộng 56px căn giữa 13px/500 |
| Form-row | grid 2 cột (`.cols-3`: 3), gap 12px 16px; ≤768px: 1 cột |
| Form-actions | margin-top 20px, đệm trên 16px, viền trên light, gap 8px |

### 4.6. Bảng

| Phần tử | Số đo |
|---|---|
| Bảng `.table` | full-width, `border-collapse`, 13px |
| **Header `th`** | đệm **8px 16px**, 11px/600, **uppercase**, ls 0.3px, màu `--text-muted`, nền `--bg-surface-secondary`, viền dưới 1px `--border-color`, căn trái |
| Ô `td` | đệm **8px 16px**, viền dưới 1px `--border-color-light`, màu `--text-secondary`, căn giữa dọc; hàng cuối bỏ viền |
| Hover hàng | nền `--bg-surface-secondary`, transition 80ms |
| Hàng được chọn (checkbox) | nền `--primary-lt` |
| Không có | sọc zebra, viền dọc, variant dense/compact |
| Ô nhấn `.cell-strong` | `--text` / 500 |
| Ô mono `.cell-mono` | mono 12px / 500 / `--text` |
| Ô khách hàng | flex gap 8px; avatar 24×24 tròn chữ 9px/600 |
| Cuộn ngang | `.table-responsive { overflow-x: auto }` |
| Toolbar DataTables | hàng đệm 12px 16px, viền ngăn light; search rộng 220px input cao 32px đệm trái 32px nền `--body-bg` bo 6px icon 14px cách trái 9px; info 12px muted |
| Sort indicator | chevron đôi 10×14 màu `#9ba5b1`; chiều đang sort tô `--primary`, chiều kia `#d8dee5`; header đang sort chữ `--text`; gap icon 6px |
| Hàng trống | căn giữa, đệm 32px 16px, muted |
| **Phân trang** (3 bản, chọn 1) | standalone `.pagination .page-btn`: min-width 30px cao 30px đệm 0 8px, 12.5px/500, viền border, bo 4px, gap 2px; bản `_pages` `.page-link` + DataTables: 28×28, 12px, gap 4px, hàng đệm 12px 16px viền trên light + info trái 12px muted. Active: nền `--primary` chữ trắng viền `--primary` (pages/dt: viền `--primary-dk`). Hover: nền secondary chữ `--text`. Disabled: opacity 0.45–0.6 / chữ disabled, not-allowed. Ellipsis: `--text-disabled` đệm 0 4px 12px. Icon prev/next 12×12 |

### 4.7. Badge / chip / status / progress

| Phần tử | Số đo |
|---|---|
| Badge chung | **Không có class `.badge` độc lập** — chỉ badge trong sidebar (§4.1) và panel-badge topbar: 10px/600 đệm 1px 6px bo 10px nền `--primary-lt` chữ primary |
| Chip | cao **22px**, đệm 0 8px, 11.5px/500, bo **11px**, viền 1px; mặc định chữ secondary nền secondary viền border; variant primary/blue/green/yellow(#b45309)/red/purple: chữ màu, nền `-lt`, viền màu ở 20% alpha; `.active` = primary-lt/primary; nút × 14×14 tròn opacity 0.55 |
| Status | inline-flex gap 4px, 11.5px/500, chấm 6×6 tròn cùng màu; green `--green`, yellow chữ `#b45309` chấm `--yellow`, blue `--blue`, red `--red` |
| Progress-thin | cao **5px**, nền `--bg-surface-secondary`, bo 3px; thanh trong bo 3px transition width 200ms, màu đặt inline theo ngữ cảnh |
| Live-pulse | chấm 6×6 `--green`, vòng lan 2s (shadow 0→6px mờ dần) |
| Storage bar | cao ~8px chia đoạn; legend chấm 6×6 (chi tiết `_widgets.scss`) |

### 4.8. Tabs, breadcrumb, stepper

| Phần tử | Số đo |
|---|---|
| Tabs pill | nền `--bg-surface-secondary` đệm 3px bo 6px gap 2px, cuộn ngang khi chật; tab đệm 6px 14px 12.5px/500 chữ secondary bo 4px; hover chữ `--text`; active nền surface chữ `--text` shadow `0 1px 2px rgba(15,23,42,0.06)` |
| Tabs underline | viền dưới light, gap 4px, wrap; tab đệm 9px 14px 11px, 13px/500 muted, gạch dưới 2px trong suốt, margin-bottom −1px; hover chữ `--text`; active chữ+viền dưới `--primary` |
| Chart tabs | nền `--body-bg` đệm 2px bo 4px; tab đệm 4px 10px 11.5px/500 muted bo 3px; active nền surface chữ `--text` shadow nhẹ; màn cảm ứng đệm 6px 12px 12px |
| Breadcrumb standalone | 13px, gap 6px, wrap; link muted hover primary; separator disabled; hiện tại `--text` 500 |
| Stepper (quy trình) | vòng số 30×30 viền 1.5px border nền surface 12px/600 muted; nhãn 11.5px/500 muted; done: nền+viền primary chữ trắng dấu tick 14px; active: viền+chữ primary + ring `0 0 0 4px var(--primary-lt)`; đường nối cao 2px nền border margin 15px 4px 0, done tô primary; bước min-width 80px |

### 4.9. Dropdown / popover / tooltip

| Phần tử | Số đo |
|---|---|
| Menu-popover | fixed, min-width 160px, nền surface, viền border, bo 6px, shadow toast, đệm 4px, animation menu-in 140ms, z 1100 |
| Menu-item | đệm 7px 10px, 13px `--text`, bo 4px, hover/focus nền secondary |
| Menu-separator | cao 1px nền light, margin 4px 2px |
| Panel (thông báo) | min-width 320px max 380px, đệm 0; header đệm 12px 14px viền dưới light, title 13px/600, badge §4.7, action 12px/500 primary; danh sách max-height min(72vh, 520px) cuộn; hàng đệm 10px 14px gap 10px viền dưới light hover secondary; chưa đọc: chấm primary 5×5 trái 5px top 18px + tên 600; icon 28×28 tròn nền `-lt`; tên 12.5px/500, nội dung 12px muted 1 dòng ellipsis, giờ 11px muted; footer đệm 10px 14px căn giữa |
| Popover giàu nội dung | rộng 240px, đệm 12px, bo 6px, shadow `0 6px 20px rgba(15,23,42,0.10)`, cách trigger 8px, title 12.5px/600, text 12px/1.5 secondary |
| Tooltip `[data-tooltip]` | trên phần tử cách 6px, nền `--text`, chữ trắng (tối: nền sáng chữ trắng vẫn nguyên — không override), 11px/500, đệm 5px 9px, bo 4px, mũi tên tam giác 4px, fade+trượt 4px 120ms; biến thể `data-tooltip-pos="bottom"` |

### 4.10. Modal, drawer, toast, alert, banner

| Phần tử | Số đo |
|---|---|
| Modal backdrop | `rgba(15,23,42,0.45)` + blur 3px, đệm 24px, fade 180ms, z 1200 |
| Modal dialog | nền surface, viền border, bo 8px, shadow modal, max-width **480px** (sm 360, lg 720), max-height 100vh−48px, vào: translateY 8px + scale 0.98 → 0/1 trong 220ms |
| Modal header/body/footer | đệm 14px 18px / 16px 18px (cuộn) / 12px 18px; ngăn light; footer căn phải gap 8px; title 15px/600 ls −0.1px; nút đóng 28×28 bo 4px muted hover nền secondary |
| Modal mobile ≤480px | backdrop đệm 12px; dialog max-width 100vw−24px; các phần đệm 12px 16px; footer wrap |
| Drawer | rộng min(420px, 100vw), full-height, shadow drawer, trượt 240ms; header đệm 14px 16px title 15px/600, đóng 28×28 tròn; body đệm 16px cuộn; footer đệm 12px 16px gap 8px căn phải; backdrop `rgba(15,22,35,0.4)` blur 2px |
| Toast | góc dưới phải cách 16px, xếp dọc gap 8px, z 1000; nền surface, viền border, bo 6px, shadow toast, đệm 10px 14px, 13px/500, max-width 360px; variant success/error/warning: viền trái 3px `--green`/`--red`/`--yellow` đệm trái 11px; vào fade+translateY 8px 180ms; click để đóng |
| Alert | flex gap 10px, đệm 10px 12px, viền 1px, bo 6px, 12.5px lh 1.45, margin-bottom 12px; icon 16×16; info/success/warning/error: chữ blue/green/#b45309/red, nền `-lt` tương ứng, viền màu 20% alpha |
| Banner/callout | đệm 12px 16px gap 14px bo 6px 13px; mặc định nền `--primary-lt` viền teal 18%; warning/danger/info nền `-lt` viền màu 22% alpha; icon màu tương ứng |
| Accordion | gap 6px; item viền border bo 6px nền surface, hover viền muted, mở viền primary; summary đệm 14px 16px 13.5px/500, chevron 14×14 xoay 180° khi mở + tô primary; nội dung đệm 0 16px 16px, 13px secondary lh 1.6 |
| Empty state | đệm 48px 24px căn giữa gap 6px; icon vòng 48×48 nền secondary icon 22×22 muted; title 14px/500; text 12.5px/1.5 max-width 320px; actions margin-top 12px gap 8px (bản cũ trong components: đệm 36px 20px, icon 64×64 — bản sau ghi đè) |
| List group | viền border bo 6px; item đệm 10px 14px gap 12px 13px viền dưới light, hover secondary, active nền `--primary-lt` chữ primary 500; meta phải 11.5px muted |
| Timeline | đệm trái 24px; trục dọc 2px `--border-color` cách trái 7px; chấm 12×12 viền 2px nền surface (variant tô màu); giờ 11px muted, title 13px/500, desc 12.5px secondary lh 1.5; item đệm dưới 18px |
| Avatar | tròn, gradient primary, chữ trắng 600 uppercase; xs 20/8.5px · sm 26/10px · md 32/11px · lg 44/14px · xl 64/20px · xxl 96/30px; chấm trạng thái 28% (min 6px) viền 2px surface: online green, offline disabled, busy red, away yellow; stack chồng −8px viền 2px surface |
| Spinner | 22×22 viền 2.5px border, đầu primary, quay 700ms; sm 14/1.5, lg 36/3; skeleton gradient secondary↔light shimmer 1.4s bo 4px |

### 4.11. Auth (login — đã triển khai ở qlbv, ghi lại để đối chiếu)

| Phần tử | Số đo |
|---|---|
| Trang | min-height 100vh, căn giữa, đệm 24px; nền 2 radial-gradient teal 6% (20% 30%) + azure 5% (80% 70%) trên `--body-bg` |
| Card | max-width **400px**, nền surface, viền border, bo 8px, shadow-card, đệm **32px** |
| Brand | gap 10px margin-bottom 24px; icon 32×32 bo 7px; tên 16px/600 ls −0.2px |
| Title / subtitle | 20px/600 ls −0.3px margin-bottom 4px / 13px muted margin-bottom 24px |
| Hàng phụ (nhớ đăng nhập / quên mật khẩu) | margin 16px 0, 12.5px; link primary 500 |
| Divider | margin 20px 0, gap 12px, 11.5px muted, đường 1px border |
| Footer | căn giữa 12.5px muted margin-top 20px |
| Nút submit | btn-primary cao 38px full-width |


---

## 5. Responsive

Breakpoint thực tế trong SCSS (không theo thang Bootstrap):

| Mốc | Thay đổi |
|---|---|
| ≤1200px | `.col-4` → 2 cột |
| ≤1100px | `.col-8-4`, `.col-4-8` → 1 cột; inbox 3 cột thu hẹp |
| ≤920px | `.col-3` → 2 cột |
| ≤900px | Một số layout app (inbox, kanban…) xếp lại |
| **≤768px (mốc chính)** | Sidebar thành **drawer**: `transform: translateX(-100%)` → `.open` trượt vào 220ms, kèm backdrop; main bỏ margin trái; topbar bắt đầu từ 0, đệm 0 12px; **ẩn breadcrumb, search box, nút thông báo/tin nhắn**; avatar topbar 32×32; `.col-4/3/2` → 1 cột; page-wrapper đệm 12px; body khóa cuộn khi drawer mở; rail mode vô hiệu (sidebar giữ 252px); form-row → 1 cột; invoice xếp dọc |
| ≥769px | Backdrop sidebar ẩn cưỡng bức; rail mode khả dụng |
| ≤700px | Calendar cuộn ngang snap, ô min-height 70px |
| ≤600px | Date-range xếp dọc, lịch 1 tháng/cột; một số trang app xếp lại |
| ≤480px | Modal thu đệm (§4.10); countdown số 22px |
| `pointer: coarse` | Chart-tab đệm lớn hơn (6px 12px, 12px) |
| `prefers-reduced-motion` | Tắt/giảm animation: view-transition 0s, toast/modal/tooltip chỉ fade 80ms, skeleton đứng yên, spinner chậm lại |

Bảng trên mobile: chỉ `.table-responsive { overflow-x: auto }` — không chuyển thành thẻ, không ẩn cột. Cột grid dùng `minmax(0,1fr)` để bảng rộng không đẩy vỡ viewport.

Hành vi nút toggle sidebar (JS `src/v4/shell.js`): một nút duy nhất, theo viewport — desktop bật/tắt rail (lưu `localStorage['gentelella:sidebar-rail']` = `'1'/'0'`), mobile mở/đóng drawer + backdrop + khóa cuộn body.

---

## 6. Dark mode

### 6.1. Cách kích hoạt

- Thuộc tính trên thẻ html: `<html data-theme="dark">` (sáng: `data-theme="light"` hoặc không có).
- Script pre-paint chạy trước khi body render (chống nháy): đọc `localStorage['theme']`; nếu chưa có thì theo `prefers-color-scheme`; đặt `data-theme` tương ứng. (Trong repo script này được `vite.config.js` chèn vào mọi trang; qlbv/Next.js cần script tương đương trong `<head>` hoặc `next-themes` với attribute `data-theme`.)
- Nút toggle ở topbar (`.theme-toggle`): đổi theme, lưu `localStorage['theme']`; icon hiển thị là icon của trạng thái *sắp tới* (sáng → hiện icon trăng, tối → hiện icon mặt trời).
- Khi hệ điều hành đổi sáng/tối mà user chưa chọn thủ công: tự theo.
- Meta theme-color: sáng `#1ABB9C`, tối `#1a2332` (theo media prefers-color-scheme).

### 6.2. Token tối — toàn bộ phần ghi đè

Chỉ các token ở cột "Tối" trong §1.1 và §1.4 đổi; cộng 4 override điểm:

| Override | Giá trị tối |
|---|---|
| `.topbar` nền | `rgba(20,29,43,0.85)` |
| Scrollbar thumb | `rgba(255,255,255,0.12)` |
| Viền dot thông báo topbar | `var(--bg-surface)` (#1a2332) |
| Viền chấm online avatar sidebar | `var(--sidebar-bg)` (không đổi thực tế) |

**Không đổi trong dark:** toàn bộ sidebar (đã tối sẵn), `--primary`/`--primary-dk`, 11 màu phụ, radius, spacing, shadow popover/modal/toast, màu chữ vàng `#b45309`, tooltip (nền `--text` sẽ thành sáng #e6ebf2 nhưng chữ vẫn trắng theo SCSS gốc — điểm yếu gốc, cân nhắc sửa khi áp vào qlbv), switch track (`--border-color` tự đổi thành trắng 8%), toggle `.toggle` nền `#d1d5db` hard-code (không đổi).

Hệ quả thị giác: nền trang #0f1623 → card #1a2332 (trùng màu sidebar) → vùng phụ/header bảng #141d2b (tối hơn card); viền trắng 8%/5%; chữ #e6ebf2/#b3bccb/#8a93a3/#5a6473; nền nhạt màu đậm hơn (14–18% thay vì 6%).

---

## 7. Ghi chú áp dụng cho qlbv (Next.js + TypeScript + Tailwind, giữ nguyên logic/dữ liệu)

1. **Đưa token vào CSS variables đúng tên gốc** (`--primary`, `--body-bg`, …) trong globals, `[data-theme="dark"]` ghi đè; Tailwind map màu qua `var(--…)` để dark mode chỉ đổi biến, không rải `dark:` khắp nơi. Sidebar dùng token riêng nên không đổi theo theme.
2. **Số đo hay sai nhất nếu làm theo cảm tính:** sidebar 252px (không phải 240/260), topbar+brand 56px, nav-link min-height 32px đệm 6×12 chữ 13px, icon menu 18px opacity 0.5, active menu chỉ nền teal 8% + chữ trắng 500 (không thanh dọc), page đệm 20/24/40, card bo 8 viền #e6e7eb shadow 4% gần như phẳng, header card đệm 12×16 min-height 44, title card chỉ 13px/600, bảng header 11px uppercase nền #f9fafb đệm ô 8×16 chữ ô màu secondary, nút mặc định cao 32 (38 là lg/submit), input 36 bo 4, search topbar 240×32 bo 6 nền body-bg, avatar gradient teal.
3. **Chữ đậm mặc định là 600** (`--font-weight-bold`), body 14px lh 1.4286 nhưng phần lớn UI chạy 13px/12.5px — đây là mật độ đặc trưng, đừng phóng lên 14–16px.
4. **Phần gốc không có, qlbv phải tự quyết nhưng giữ cùng ngôn ngữ:** `::selection` (gợi ý teal 18%), `.btn:disabled` (opacity .5 + not-allowed như trang mẫu), badge độc lập (dùng chip 22px hoặc badge sidebar 10px), thang h1–h6 (dùng bảng §2), tooltip dark (đảo chữ thành `--bg-surface`), trạng thái active khi bấm nút (gốc không có `:active` riêng).
5. **Phân trang:** chọn một bản — khuyến nghị bản `_pages`/DataTables (28×28, 12px, kèm "Hiển thị x–y của z" 12px muted bên trái, hàng đệm 12×16 viền trên light) vì khớp bảng dữ liệu qlbv.
6. **Dark mode qlbv:** script pre-paint trong head đọc localStorage `theme` + prefers-color-scheme đặt `data-theme` lên `<html>` trước paint; toggle lưu lại lựa chọn; rail sidebar lưu riêng nếu triển khai.
7. Kiểm chứng giống 99%: chụp cùng màn hình (dashboard, danh sách tài sản, form, modal, login) ở cả sáng/tối, đặt cạnh demo Gentelella, so từng số đo trong bảng §3–§4 thay vì so cảm giác.

---

## 8. Đối chiếu với số đo đã biết từ việc trước

Khớp toàn bộ: teal/hover, nền, viền, thang chữ, placeholder, Inter, input 36/13/bo4, focus ring 6%/14%, card login 400/32/bo8, dark #0f1623/#1a2332/viền trắng 8%.
Bổ sung/chính xác hoá: nút **mặc định cao 32px** chữ 12.5px (38px là `.btn-lg` và nút submit auth); sidebar rộng **252px**, rail **64px**; topbar **56px** nền trắng 85% blur 12; card shadow chỉ `rgba(30,38,51,0.04) 0 2px 4px`; header bảng uppercase 11px nền `#f9fafb`; dark ghi đè đúng 16 token + 4 override điểm, sidebar không đổi.
