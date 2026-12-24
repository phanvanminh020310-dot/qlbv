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
  3. **Lọc theo màu** — chỉ hiện khi trang truyền `colors`; tích nhiều màu.
  4. **Bộ lọc số / chữ / ngày** — chọn điều kiện rồi nhập giá trị:
     bằng, khác, lớn hơn (hoặc bằng), nhỏ hơn (hoặc bằng), trong khoảng,
     chứa, không chứa, bắt đầu bằng, kết thúc bằng, trống, không trống
     (danh sách rút theo kiểu cột, xem bảng `op` bên dưới).
  5. **Tìm giá trị + danh sách tích chọn** — chỉ hiện khi trang truyền
     `options`. Có "(Chọn tất cả)" ba trạng thái, nút Chọn tất cả / Bỏ chọn
     (áp dụng cho các giá trị đang hiện sau khi tìm), ô trống hiện "(Trống)".
     Chưa lọc thì mặc định tích tất cả như Excel; tích hết = không lọc;
     bỏ hết thì không bấm được OK.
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
    value={colFilters.originalCost} onChange={onCol('originalCost')} />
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
| `options` | `(string \| {value, label?, count?})[]` | — | Giá trị phân biệt để tích chọn; `value: ''` = ô trống. Không truyền = không có danh sách |
| `colors` | `(string \| {value, label?})[]` | — | Màu để lọc; `value` là mã màu CSS đồng thời là giá trị lưu |
| `align` | `'left' \| 'right'` | `'left'` | Căn tiêu đề (số/tiền dùng `right`) |
| `sortable` / `filterable` | `boolean` | `true` | Tắt sắp xếp / tắt nút lọc |
| `disabled`, `className` | — | — | Như thường lệ |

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
  values?: string[];    // danh sách đã tích của 'in' / mã màu của 'color'; '' = ô trống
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
 "name":{"op":"contains","value":"máy in"}}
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
| `color` | cột có màu | Màu của ô thuộc `values` |

Quy tắc chung:

- Ô trống **không** khớp điều kiện so sánh nào (kể cả `neq`, `notContains`),
  chỉ khớp `empty` hoặc `in` chứa `''` — giống Excel.
  `matchesColumnFilter` ở frontend đã cài đúng quy tắc này để hai phía khớp nhau.
- Nhiều cột lọc cùng lúc = AND. Sắp xếp: ô trống xuống cuối cả hai chiều.
- Máy chủ **chỉ nhận key trong danh sách trắng** của từng module (key lạ bỏ qua,
  không lỗi), `op` lạ bỏ qua, giới hạn số cột lọc (vd 40) và độ dài `values`
  (vd 500), mọi giá trị đều qua tham số hoá (không nối chuỗi SQL); chữ dùng
  `ILIKE` có thoát `%`/`_` và bỏ dấu (`unaccent` nếu có, hoặc cột tìm kiếm
  đã chuẩn hoá sẵn); số/ngày parse lỗi thì bỏ điều kiện đó thay vì trả 500.
- `options` (giá trị phân biệt + `count`) do máy chủ/trang cung cấp theo
  phạm vi quyền của người dùng, không lấy từ trang dữ liệu hiện tại của
  bảng phân trang (sẽ thiếu giá trị). Danh sách rất dài: popup chỉ vẽ 300
  dòng đầu sau khi tìm, người dùng gõ tìm để thu hẹp.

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
