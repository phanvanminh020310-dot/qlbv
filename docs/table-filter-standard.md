# Chuẩn lọc bảng kiểu Excel (toàn hệ thống)

Mọi bảng danh sách trong QLBS dùng chung một cơ chế sắp xếp/lọc theo cột kiểu
Excel. Không tự chế popup lọc riêng cho từng trang.

| Thành phần | Tệp |
|---|---|
| Component tiêu đề cột + popup | `frontend/src/components/shared/excel-column-filter.tsx` (`ExcelColumnFilter`, `ExcelFilterTh`) |
| Kiểu dữ liệu + helper thuần logic | `frontend/src/lib/excel-filter.ts` |
| Chuẩn này | `docs/table-filter-standard.md` |

## Trải nghiệm người dùng (giống Excel)

- Mỗi tiêu đề cột có nhãn bấm được (sắp xếp tăng → giảm → bỏ sắp xếp) và nút
  lọc hình phễu. Cột đang sắp xếp: nhãn đậm màu nhấn + mũi tên ↑/↓. Cột đang
  lọc: nút phễu tô nền `--primary`. `aria-sort` đặt trên `<th>`.
- Popup tiếng Việt, theo thứ tự Excel:
  1. **Sắp xếp** theo kiểu cột: chữ A→Z / Z→A, số nhỏ→lớn / lớn→nhỏ,
     ngày cũ→mới / mới→cũ. Bấm là áp dụng ngay, giữ nguyên lọc hiện có.
  2. **Xoá lọc từ "Tên cột"** (mờ khi cột chưa lọc). Áp dụng ngay, giữ sắp xếp.
  3. **Lọc theo màu ▸** — chỉ hiện khi trang truyền `colors`; bấm hàng này
     mở panel con chứa các màu để tích nhiều màu (hàng hiện tóm tắt số màu
     đang chọn). Đang lọc theo màu thì panel tự mở khi mở popup.
  4. **Bộ lọc số / chữ / ngày ▸** — hàng menu con kiểu Excel; bấm mở panel
     con chứa điều kiện + ô nhập giá trị: bằng, khác, lớn hơn (hoặc bằng),
     nhỏ hơn (hoặc bằng), trong khoảng, chứa, không chứa, bắt đầu bằng,
     kết thúc bằng, trống, không trống (danh sách rút theo kiểu cột, xem
     bảng `op` bên dưới). Hàng hiện tóm tắt điều kiện đang chọn; đang lọc
     điều kiện thì panel tự mở khi mở popup.
  5. **Tìm giá trị + danh sách tích chọn** — **luôn hiện** như Excel, với
     giá trị thật của cột lấy từ `options` (trang truyền sẵn) hoặc
     `loadOptions` (tải từ máy chủ, xem hợp đồng bên dưới). Không có cả hai
     (hoặc `options` rỗng) thì ô tìm vẫn hiện (mờ) kèm thông báo "Chưa tải
     được danh sách giá trị của cột này" — mục này không bao giờ biến mất.
     Có "(Chọn tất cả)" ba trạng thái, nút Chọn tất cả / Bỏ chọn, mỗi giá
     trị kèm số dòng (`count`) nếu có, ô trống hiện "(Trống)" (hoặc `label`
     trang truyền, vd "(Chưa gán)"). Giá trị đã chọn/loại trừ từ trước mà
     chưa nằm trong trang giá trị đang tải được ghim trên đầu danh sách
     (ghi "ngoài danh sách đang tải") để vẫn thấy và bỏ tích được; dòng
     trạng thái ghi rõ đã chọn/loại trừ bao nhiêu, hiện bao nhiêu/tổng.
     Ngữ nghĩa chọn tất cả theo Excel, kể cả khi chưa tải hết danh sách:
     - Chưa chạm gì = tích tất cả = không lọc.
     - Bỏ tích một/vài giá trị từ trạng thái tất cả → lọc loại trừ
       (`op: 'notIn'`, `values` = các giá trị bị bỏ), đúng ngay cả khi
       danh sách chưa tải hết — không liệt kê thiếu phần còn lại.
     - Không tìm mà bấm Chọn tất cả → bỏ lọc danh sách (không lọc), kể cả
       khi mới tải một phần danh sách.
     - Không tìm mà bỏ chọn tất cả rồi tích lại vài giá trị → `op: 'in'`
       với đúng tập đã tích. Bỏ hết thì không bấm được OK.
     - Đang tìm mà bấm "(Chọn tất cả kết quả tìm)" → chọn đúng các giá trị
       khớp từ khoá (`op: 'in'`); nếu kết quả khớp chưa tải hết, component
       tự tải nốt các trang còn lại trước khi áp dụng (hiện trạng thái
       đang tải, lỗi thì giữ nguyên bản nháp và báo thử lại) — không chọn
       thiếu phần chưa tải. Bỏ chọn kết quả tìm thì loại các giá trị khớp
       khỏi lựa chọn hiện tại (từ trạng thái tất cả → `notIn` các giá trị
       khớp).
  6. **OK / Huỷ** ở chân popup. Điều kiện, danh sách tích và màu là ba cách
     lọc loại trừ nhau (cách chạm vào sau cùng thắng), bấm OK mới áp dụng,
     Huỷ/Esc/bấm ra ngoài thì bỏ bản nháp. Enter = OK.
- Mobile: popup thành tấm đáy màn hình (cách mép 8px, cao tối đa
  `100dvh - 16px`, cuộn trong), hàng bấm cao ≥ 36px. Desktop: popup rộng
  320px neo dưới nút lọc, tự lật lên trên/kẹp trong màn hình, cuộn trang
  hoặc đổi cỡ cửa sổ thì đóng. Sáng/tối theo biến CSS hiện có
  (`--card`, `--foreground`, `--muted`, `--border`, `--primary`,
  `--accent`…) — component không chứa màu cứng ngoài màu lọc do trang truyền.

## API component

```tsx
import { ExcelFilterTh } from '@/components/shared/excel-column-filter';
import {
  parseColFilters, serializeColFilters, setColumnFilterState,
  type ColumnFilters,
} from '@/lib/excel-filter';

// Trang giữ MỘT bản đồ trạng thái cho cả bảng (khởi tạo từ URL nếu muốn chia sẻ link)
const [colFilters, setColFilters] = useState<ColumnFilters>(() => parseColFilters(searchParams.get('colFilters')));
const onCol = (key: string) => (next) => setColFilters((s) => setColumnFilterState(s, key, next));

<thead><tr>
  <ExcelFilterTh label="Tên tài sản" type="text"
    value={colFilters.name} onChange={onCol('name')}
    options={distinctNames} />               {/* string[] hoặc {value,label?,count?}[] */}
  <ExcelFilterTh label="Nguyên giá" type="money" align="right"
    value={colFilters.originalCost} onChange={onCol('originalCost')}
    loadOptions={({ q, offset, limit }) =>
      api.get(`/assets/column-values?key=originalCost&q=${encodeURIComponent(q)}&offset=${offset}&limit=${limit}`)} />
  <ExcelFilterTh label="Hạn kiểm định" type="date"
    value={colFilters.nextCalibrationDate} onChange={onCol('nextCalibrationDate')} />
  <ExcelFilterTh label="Trạng thái" type="select"
    value={colFilters.status} onChange={onCol('status')}
    options={[{ value: 'ACTIVE', label: 'Đang theo dõi', count: 120 }, { value: '' }]}
    colors={[{ value: '#2fb344', label: 'Xanh' }, { value: '#d63939', label: 'Đỏ' }]} />
</tr></thead>

// Gửi lên API (bỏ tham số khi rỗng):
const query = { colFilters: serializeColFilters(colFilters) || undefined };
```

Props `ExcelColumnFilter` / `ExcelFilterTh` (bản `Th` thêm `thClassName`,
`colSpan`, `rowSpan` và tự render `<th aria-sort>`):

| Prop | Kiểu | Mặc định | Ý nghĩa |
|---|---|---|---|
| `label` | `string` | — | Tên cột |
| `type` | `'text' \| 'select' \| 'bool' \| 'number' \| 'money' \| 'date'` | `'text'` | Quyết định nhãn sắp xếp + toán tử |
| `value` | `ColumnFilterState \| undefined` | — | Trạng thái cột này |
| `onChange` | `(next: ColumnFilterState \| undefined) => void` | — | Trạng thái mới của cột này |
| `options` | `(string \| {value, label?, count?})[]` | — | Giá trị phân biệt có sẵn để tích chọn; `value: ''` = ô trống |
| `loadOptions` | `({q, offset, limit}) => Promise<{options, total}>` | — | Tải giá trị phân biệt từ máy chủ (hợp đồng dưới); ưu tiên hơn `options` khi truyền cả hai. Không có cả hai/`options` rỗng = ô tìm + thông báo chưa tải được |
| `colors` | `(string \| {value, label?})[]` | — | Màu để lọc; `value` là mã màu CSS đồng thời là giá trị lưu |
| `align` | `'left' \| 'right'` | `'left'` | Căn tiêu đề (số/tiền dùng `right`) |
| `sortable` / `filterable` | `boolean` | `true` | Tắt sắp xếp / tắt nút lọc |
| `disabled`, `className` | — | — | Như thường lệ |

Hợp đồng `loadOptions` (cột nhiều giá trị, không truyền hết qua `options`):

- Component gọi khi mở popup (`q: ''`), khi gõ tìm (debounce ~300ms, `q` đã
  cắt khoảng trắng) và khi bấm "Tải thêm giá trị" (trang tiếp theo); luôn
  `limit: 100`, `offset` = số giá trị đã tải của từ khoá hiện tại.
- Trả `{ options, total }`: một trang giá trị phân biệt thật của cột
  (`{value, label?, count?}`, `value: ''` cho ô trống — đặt `label` vd
  "(Chưa gán)" nếu muốn) và `total` = tổng số giá trị khớp `q` (để hiện
  "Hiện x/total" và nút Tải thêm). Thứ tự phải ổn định giữa các trang
  (vd sắp xếp theo giá trị) để không trùng/thiếu; component tự khử trùng
  theo `value` khi ghép trang.
- Máy chủ tìm `q` trên giá trị hiển thị (không phân biệt hoa/thường, bỏ dấu
  tiếng Việt như lọc chữ), trong phạm vi quyền của người dùng và theo cùng
  ngữ cảnh lọc của các cột khác nếu module hỗ trợ. `count` là số dòng mang
  giá trị đó trong cùng phạm vi.
- Kết quả của yêu cầu cũ bị bỏ qua khi đổi từ khoá hoặc đóng popup (trang
  không cần tự huỷ). Lỗi tải: popup hiện thông báo + nút Thử lại (tải lại
  trang đầu, hoặc tải tiếp trang dở dang); bản nháp tích chọn giữ nguyên.

Quy ước key: key trong `ColumnFilters` là **key lọc phía máy chủ**
(vd `originalCost`, `categoryName`), không nhất thiết trùng key hiển thị của
cột. Một bảng chỉ sắp xếp theo một cột: `setColumnFilterState` tự xoá `sort`
của cột khác khi một cột nhận sắp xếp mới.

## Kiểu dữ liệu và helper (`@/lib/excel-filter`)

```ts
interface ColumnFilterState {
  sort?: 'asc' | 'desc';
  op?: ExcelFilterOp;   // xem bảng dưới
  value?: string;       // giá trị điều kiện; số giữ nguyên chuỗi nhập, ngày ISO yyyy-mm-dd
  value2?: string;      // đầu trên của 'between'
  values?: string[];    // 'in': đã tích · 'notIn': bị loại trừ · 'color': mã màu; '' = ô trống
}
type ColumnFilters = Record<string, ColumnFilterState>;
```

| Helper | Việc |
|---|---|
| `serializeColFilters(filters, {includeSort?})` | → chuỗi JSON cho query `colFilters` (`''` khi trống). `includeSort:false` khi trang trích sắp xếp riêng |
| `parseColFilters(raw)` | Đọc ngược từ URL/query; hỏng/rỗng → `{}` |
| `setColumnFilterState(filters, key, next)` | Ghi một cột, trả bản đồ mới, tự dọn cột rỗng + xoá sort cột khác |
| `clearColumnFilterKeepSort(filters, key)` | Xoá lọc một cột, giữ sắp xếp |
| `extractColumnSort(filters)` | → `{sortBy, sortDir}` cho API kiểu cũ |
| `cleanColumnFilter(state)` | Chuẩn hoá một cột; `undefined` khi không lọc/sắp xếp |
| `isColumnFilterActive(state)` / `countActiveColumnFilters(filters)` | Kiểm tra đang lọc / đếm cột đang lọc (badge) |
| `describeColumnFilter(state, type)` | Mô tả tiếng Việt cho tooltip/chip |
| `excelSortLabel(dir, type)` / `excelFilterOpLabel(op, type)` / `excelConditionOps(type)` | Nhãn + danh sách toán tử theo kiểu cột |
| `matchesColumnFilter(cell, state, type)` | Lọc tại trình duyệt cho bảng đã tải hết dữ liệu |
| `compareExcelValues(a, b, type, dir)` | So sánh sắp xếp tại trình duyệt (trống xuống cuối, chữ theo `vi`) |
| `parseExcelNumber(raw)` | Đọc số kiểu Việt `1.234.567,89` lẫn kiểu máy `1234.56` |
| `nextSortDir(current)` | Chiều sắp xếp kế tiếp khi bấm tiêu đề |

Ví dụ `colFilters` trên URL/API (đã URL-encode khi truyền thật):

```json
{"status":{"sort":"asc","op":"in","values":["ACTIVE",""]},
 "originalCost":{"op":"between","value":"1.000.000","value2":"5000000"},
 "name":{"op":"contains","value":"máy in"},
 "department":{"op":"notIn","values":["KHOA-CU"]}}
```

## Ngữ nghĩa `op` (hợp đồng máy chủ)

| `op` | Kiểu cột | Ngữ nghĩa |
|---|---|---|
| `eq` / `neq` | mọi kiểu | Bằng / khác. Chữ: không phân biệt hoa/thường, bỏ dấu tiếng Việt. Số: bằng về giá trị. Ngày: bằng ngày |
| `gt` / `gte` / `lt` / `lte` | số, tiền, ngày | Lớn hơn / lớn hơn hoặc bằng / nhỏ hơn / nhỏ hơn hoặc bằng |
| `between` | số, tiền, ngày | `value ≤ ô ≤ value2`; thiếu một đầu = không chặn đầu đó |
| `contains` / `notContains` | chữ, select, bool | Chứa / không chứa (không hoa/thường, bỏ dấu) |
| `startsWith` / `endsWith` | chữ, select, bool | Bắt đầu bằng / kết thúc bằng (như trên) |
| `empty` / `notEmpty` | mọi kiểu | Ô trống (NULL hoặc chuỗi rỗng) / ô có dữ liệu |
| `in` | mọi kiểu | Ô thuộc `values` (so theo chuỗi hiển thị/giá trị thô đã thống nhất); `''` khớp ô trống |
| `notIn` | mọi kiểu | Ô **không** thuộc `values` (loại trừ vài giá trị từ trạng thái chọn tất cả); `''` trong `values` = loại cả ô trống, không có `''` thì ô trống vẫn khớp |
| `color` | cột có màu | Màu của ô thuộc `values` |

Quy tắc chung:

- Ô trống **không** khớp điều kiện so sánh nào (kể cả `neq`, `notContains`),
  chỉ khớp `empty`, `in` chứa `''`, hoặc `notIn` không chứa `''` — giống Excel.
  `matchesColumnFilter` ở frontend đã cài đúng quy tắc này để hai phía khớp nhau.
- `notIn` với `values` rỗng = không lọc (component không bao giờ gửi; máy chủ
  bỏ qua). Component chỉ sinh `notIn` khi bỏ tích từ trạng thái tất cả nên
  `values` thường ngắn; `in` sinh khi chọn tập con cụ thể (sau khi tìm hoặc
  bỏ chọn tất cả). Giới hạn độ dài `values` phía máy chủ phải đủ cho tập
  khớp tìm kiếm lớn nhất mà người dùng có thể chọn tất cả.
- Nhiều cột lọc cùng lúc = AND. Sắp xếp: ô trống xuống cuối cả hai chiều.
- Máy chủ **chỉ nhận key trong danh sách trắng** của từng module (key lạ bỏ qua,
  không lỗi), `op` lạ bỏ qua, giới hạn số cột lọc (vd 40) và độ dài `values`
  (vd 500), mọi giá trị đều qua tham số hoá (không nối chuỗi SQL); chữ dùng
  `ILIKE` có thoát `%`/`_` và bỏ dấu (`unaccent` nếu có, hoặc cột tìm kiếm
  đã chuẩn hoá sẵn); số/ngày parse lỗi thì bỏ điều kiện đó thay vì trả 500.
- Giá trị phân biệt + `count` (`options` hoặc `loadOptions`) do máy chủ/trang
  cung cấp theo phạm vi quyền của người dùng, không lấy từ trang dữ liệu
  hiện tại của bảng phân trang (sẽ thiếu giá trị). Mọi cột lọc được đều nên
  có một trong hai nguồn này để popup luôn có danh sách giá trị thật.
  Danh sách rất dài: popup vẽ tối đa 1.000 dòng đã tải, người dùng gõ tìm
  để thu hẹp; `loadOptions` tải từng trang 100 qua nút "Tải thêm".

## Tương thích ngược: lọc cột tài sản hiện tại

Trang Danh sách tài sản đang dùng `ExcelTh` nội bộ với định dạng cũ
`{op:'contains'|'in'|'range'|'empty'|'notEmpty', value, values, min, max}` và
backend tài sản (`columnFilterConditions`) mới hiểu các `op` đó. Chuẩn mới là
tập cha: `contains`/`in`/`empty`/`notEmpty` giữ nguyên tên; `range`+`min/max`
đổi thành `between`+`value/value2`; còn lại là `op` mới. Khi chuyển trang tài
sản (và các bảng khác) sang component dùng chung, phải nâng backend của module
đó lên đủ bảng `op` ở trên trong cùng đợt — không đổi frontend một mình,
vì `op` mới gửi lên backend cũ sẽ bị bỏ qua lặng lẽ (lọc không chạy mà
không báo lỗi). Sắp xếp có thể đi kèm trong `colFilters` (`sort` từng cột)
hoặc trích ra `sortBy/sortDir` bằng `extractColumnSort` +
`serializeColFilters(filters, { includeSort: false })` cho API sẵn có.
