/**
 * BẢNG TỔNG HỢP KIỂM KÊ (theo mẫu máy / danh mục) — bố cục theo bảng Excel giấy của bệnh viện
 * ("Bảng tổng hợp kiểm kê trang bị CNTT"): A4 ngang, tiêu đề 3 tầng, chữ dọc ở cột hẹp, nhóm theo
 * danh mục (I, II, III… có dòng cộng nhóm), dòng tổng, ngày ký và khối chữ ký Hội đồng kiểm kê.
 *
 * Chỉ đọc dữ liệu của đợt kiểm kê — không ghi gì vào cơ sở dữ liệu.
 *
 * Ánh xạ cột (dữ liệu phần mềm → cột bảng giấy):
 *  - SL sổ sách = số tài sản có trong sổ của phạm vi lúc chốt sổ (expected).
 *  - Tăng = tài sản trong sổ có ngày ghi tăng từ 01/01 năm kiểm kê đến ngày chốt sổ.
 *  - Giảm = tài sản đã thanh lý/báo mất (chứng từ ĐÃ DUYỆT) trong cùng khoảng thời gian, thuộc phạm vi.
 *  - SL đầu năm (KK ngày 01.01) = SL sổ sách − Tăng + Giảm.
 *  - SL thực tế / Thành tiền = tài sản quét thấy (gồm cả thừa) và nguyên giá của chúng.
 *    Đợt chưa quét tài sản nào: Thành tiền tạm tính theo sổ sách (ghi chú rõ dưới bảng). Dưới tổng có dòng "Bằng chữ".
 *  - Thừa = thừa + chưa có hồ sơ; Thiếu = thiếu.
 *  - Phân cấp chất lượng 1–5 (tài sản thấy): tình trạng thực tế khi kiểm kê → cấp chất lượng trong hồ sơ →
 *    tình trạng sổ sách (Tốt 1, Khá 2, Trung bình 3, Kém 4, Hỏng 5).
 *  - Phân bố: Kho đơn vị = trong kho/niêm cất; Cơ sở sản xuất = đang sửa chữa; Kho cấp bộ: phần mềm chưa theo dõi.
 *  - SL không thích hợp: Đề nghị điều đi = chênh lệch xử lý bằng điều chuyển; Xin thanh lý = chờ thanh lý / báo hỏng.
 */
import { vnMoneyWords } from '../../common/utils/vn-number-words';
import { fontRegistry, DEFAULT_FONT_FAMILY, type FontVariant } from '../../infra/rendering/font-registry';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const PdfPrinter = require('pdfmake') as new (fonts: Record<string, Record<string, Buffer | string>>) => {
  createPdfKitDocument(doc: unknown): NodeJS.ReadableStream & { end(): void };
};

/** Một dòng kiểm kê (một tài sản / một mã quét) đã nối hồ sơ, mẫu máy, loại */
export interface SummaryItemInput {
  modelId: number | null;
  modelCode: string;
  modelName: string;
  modelGroup: string;
  modelPrice: number;
  categoryCode: string;
  categoryName: string;
  name: string;
  unit: string;
  qty: number;
  cost: number;
  expected: boolean;
  found: boolean;
  result: string;
  /** Ngày ghi tăng nằm trong [01/01, ngày chốt sổ] */
  increased: boolean;
  actualCondition: string;
  bookCondition: string;
  qualityGrade: number | null;
  bookStatus: string;
  resolution: string;
  /** '' | BO_SUNG | DA_XOA | NGOAI_PHAM_VI — hai trạng thái cuối là tombstone, loại khỏi tổng chính */
  syncState?: string;
}

/** Tài sản ghi giảm trong kỳ (thanh lý / mất) */
export interface SummaryDecreaseInput {
  modelId: number | null;
  modelCode: string;
  modelName: string;
  modelGroup: string;
  modelPrice: number;
  categoryCode: string;
  categoryName: string;
  name: string;
  unit: string;
  qty: number;
}

export const SUMMARY_NUMERIC_KEYS = [
  'opening', 'increase', 'decrease', 'book', 'real', 'realCost', 'surplus', 'shortage',
  'g1', 'g2', 'g3', 'g4', 'g5', 'storeTop', 'storeUnit', 'factory', 'transfer', 'dispose',
] as const;
export type SummaryNumericKey = (typeof SUMMARY_NUMERIC_KEYS)[number];
export type SummaryNumbers = Record<SummaryNumericKey, number>;

export interface SummaryRow extends SummaryNumbers {
  code: string;
  name: string;
  unit: string;
  unitPrice: number;
  note: string;
}
export interface SummarySection extends SummaryNumbers {
  name: string;
  rows: SummaryRow[];
}

const CONDITION_GRADE: Record<string, number> = { TOT: 1, KHA: 2, TRUNG_BINH: 3, KEM: 4, HONG: 5 };
const zero = (): SummaryNumbers => Object.fromEntries(SUMMARY_NUMERIC_KEYS.map((k) => [k, 0])) as SummaryNumbers;
const naturalCmp = (a: string, b: string) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });

export function gradeOf(i: Pick<SummaryItemInput, 'actualCondition' | 'qualityGrade' | 'bookCondition'>): number | null {
  if (CONDITION_GRADE[i.actualCondition]) return CONDITION_GRADE[i.actualCondition]!;
  if (i.qualityGrade && i.qualityGrade >= 1 && i.qualityGrade <= 5) return i.qualityGrade;
  return CONDITION_GRADE[i.bookCondition] ?? null;
}

type Keyed = Pick<SummaryItemInput, 'modelId' | 'modelCode' | 'modelName' | 'modelGroup' | 'modelPrice' | 'categoryCode' | 'categoryName' | 'name' | 'unit'>;
function identity(i: Keyed & { result?: string }) {
  if (i.result === 'KHONG_RO') return { key: 'KHONG_RO', section: 'Tài sản chưa có hồ sơ', sectionSort: '2|', code: '', name: 'Mã quét được nhưng chưa có hồ sơ tài sản', unit: 'Cái', price: 0 };
  const section = i.modelGroup.trim() || i.categoryName.trim() || 'Khác';
  const sectionSort = i.categoryCode ? `0|${i.categoryCode}|${section}` : `1|${section}`; // nhóm chưa có loại xếp sau
  if (i.modelId) return { key: `m${i.modelId}`, section, sectionSort, code: i.modelCode, name: i.modelName || i.name, unit: i.unit || 'Cái', price: i.modelPrice };
  const name = i.name.trim() || 'Không tên';
  return { key: `n${section}|${name.toLowerCase()}|${i.unit}`, section, sectionSort, code: '', name, unit: i.unit || 'Cái', price: 0 };
}

/** Gộp dòng kiểm kê theo nhóm → mẫu máy (hoặc tên tài sản khi chưa gắn mẫu máy). */
/**
 * opts.valueByBook — đợt chưa quét tài sản nào (toàn bộ CHUA_KIEM): cột Thành tiền tạm tính theo sổ sách
 * (SL sổ sách × đơn giá = nguyên giá trên sổ) thay vì để trống; SL thực tế vẫn để trống vì chưa kiểm.
 */
export function summarizeInventory(items: SummaryItemInput[], decreases: SummaryDecreaseInput[] = [], opts: { valueByBook?: boolean } = {}) {
  const sections = new Map<string, { name: string; sort: string; rows: Map<string, SummaryRow & { _cost: number; _qtyCost: number; _bookCost: number; _bookQty: number; _misplaced: number; _cond: number }> }>();
  const rowOf = (i: Keyed & { result?: string }) => {
    const id = identity(i);
    let s = sections.get(id.section);
    if (!s) sections.set(id.section, (s = { name: id.section, sort: id.sectionSort, rows: new Map() }));
    if (id.sectionSort < s.sort) s.sort = id.sectionSort;
    let r = s.rows.get(id.key);
    if (!r) s.rows.set(id.key, (r = { ...zero(), code: id.code, name: id.name, unit: id.unit, unitPrice: id.price, note: '', _cost: 0, _qtyCost: 0, _bookCost: 0, _bookQty: 0, _misplaced: 0, _cond: 0 }));
    return r;
  };
  for (const i of items) {
    // Dòng tombstone (hồ sơ đã xoá / ra khỏi phạm vi trong đợt) chỉ ở phụ lục, không vào tổng chính
    if (i.syncState === 'DA_XOA' || i.syncState === 'NGOAI_PHAM_VI') continue;
    const r = rowOf(i);
    const q = Math.max(1, Math.trunc(i.qty) || 1);
    if (i.expected) {
      r.book += q;
      r._bookCost += i.cost;
      r._bookQty += q;
      if (opts.valueByBook) r.realCost += i.cost;
    }
    if (i.expected && i.increased) r.increase += q;
    if (i.result === 'THIEU') r.shortage += q;
    if (i.result === 'THUA' || i.result === 'KHONG_RO') r.surplus += q;
    if (i.result === 'SAI_VI_TRI') r._misplaced += q;
    if (i.result === 'SAI_TINH_TRANG') r._cond += q;
    if (i.found) {
      r.real += q;
      r.realCost += i.cost;
      r._cost += i.cost;
      r._qtyCost += q;
      const g = gradeOf(i);
      if (g) r[`g${g}` as SummaryNumericKey] += q;
      if (i.bookStatus === 'TRONG_KHO' || i.bookStatus === 'NIEM_CAT') r.storeUnit += q;
      if (i.bookStatus === 'DANG_SUA_CHUA') r.factory += q;
    }
    if (i.resolution === 'DIEU_CHUYEN') r.transfer += q;
    if (i.bookStatus === 'CHO_THANH_LY' || i.resolution === 'BAO_HONG') r.dispose += q;
  }
  for (const d of decreases) rowOf(d).decrease += Math.max(1, Math.trunc(d.qty) || 1);

  const out: SummarySection[] = [...sections.values()]
    .sort((a, b) => naturalCmp(a.sort, b.sort))
    .map((s) => {
      const rows = [...s.rows.values()]
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        .map(({ _cost, _qtyCost, _bookCost, _bookQty, _misplaced, _cond, ...r }) => {
          r.opening = Math.max(0, r.book - r.increase + r.decrease);
          if (!r.unitPrice && _qtyCost) r.unitPrice = Math.round(_cost / _qtyCost);
          if (!r.unitPrice && _bookQty) r.unitPrice = Math.round(_bookCost / _bookQty);
          r.note = [_misplaced && `Sai vị trí ${_misplaced}`, _cond && `Khác tình trạng ${_cond}`].filter(Boolean).join('; ');
          return r;
        })
        .sort((a, b) => (a.code && b.code ? naturalCmp(a.code, b.code) : a.code ? -1 : b.code ? 1 : naturalCmp(a.name, b.name)));
      const sum = zero();
      for (const r of rows) for (const k of SUMMARY_NUMERIC_KEYS) sum[k] += r[k];
      return { name: s.name, rows, ...sum };
    });
  const total = zero();
  for (const s of out) for (const k of SUMMARY_NUMERIC_KEYS) total[k] += s[k];
  return { sections: out, total };
}

/* ------------------------------------------------------------------ Bản in (pdfmake) */

export interface SummarySignature {
  title: string;
  names: string[];
}
export interface InventorySummaryPrintInput {
  parentOrgName: string;
  hospitalName: string;
  title: string;
  subtitle: string;
  scopeText: string;
  /** yyyy-mm-dd — ngày chốt sổ */
  snapshotDate: string;
  placeDateText: string;
  draft: boolean;
  /** Thành tiền đang tạm tính theo sổ sách (đợt chưa quét) */
  valueByBook?: boolean;
  sections: SummarySection[];
  total: SummaryNumbers;
  signatures: SummarySignature[];
  /** Phụ lục từng chiếc: thiết bị Thừa/ngoài sổ, bổ sung trong đợt, hồ sơ đã xoá trong đợt */
  appendix?: { code: string; name: string; serial: string; department: string; checkedBy: string; note: string }[];
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
export const roman = (n: number) => ROMAN[n] ?? String(n);
const num = (v: number) => (v ? Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '-');
const dot = (iso: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '…');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Ô tiêu đề chữ dọc (xoay 90°, đọc từ dưới lên) — giống ô xoay chữ trong Excel */
function vertical(lines: string[], height: number, width = 20, fontSize = 7.5, bold = true) {
  const lh = fontSize * 1.15;
  const x0 = width / 2 - ((lines.length - 1) * lh) / 2 + fontSize * 0.35;
  const texts = lines
    .map((t, i) => `<text x="0" y="0" transform="translate(${(x0 + i * lh).toFixed(2)},${(height / 2).toFixed(2)}) rotate(-90)" text-anchor="middle" font-family="TimesNewRoman" font-size="${fontSize}" font-weight="${bold ? 'bold' : 'normal'}">${esc(t)}</text>`)
    .join('');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${texts}</svg>`, width, height, alignment: 'center' as const };
}

const NUMERIC_COLS: SummaryNumericKey[] = ['opening', 'increase', 'decrease', 'book', 'real', 'realCost', 'surplus', 'shortage', 'g1', 'g2', 'g3', 'g4', 'g5', 'storeTop', 'storeUnit', 'factory', 'transfer', 'dispose'];

export function buildInventorySummaryDoc(input: InventorySummaryPrintInput) {
  const H1 = 26; // tầng 1
  const H2 = 13; // tầng 2
  const H3 = 56; // tầng 3 (chữ dọc)
  const HALL = H1 + H2 + H3;
  const hs = { bold: true, fontSize: 7.5, alignment: 'center' as const };
  const mid = (text: string, total = HALL, extra: Record<string, unknown> = {}) => ({ text, ...hs, margin: [0, Math.max(0, total / 2 - 6), 0, 0], ...extra });
  const ph = {}; // ô bị gộp (colSpan/rowSpan)

  const header1 = [
    { ...mid('TT'), rowSpan: 3 }, { ...mid('Mã\nsố', HALL - 4), rowSpan: 3 }, { ...mid('Danh mục'), rowSpan: 3 }, { ...mid('ĐVT'), rowSpan: 3 }, { ...mid('Đơn giá'), rowSpan: 3 },
    { ...vertical(['Số lượng KK ngày', `01.01.${input.snapshotDate.slice(0, 4)}`], HALL - 4, 20), rowSpan: 3 },
    { text: 'Số lượng\ntăng giảm', ...hs, colSpan: 2, rowSpan: 2, margin: [0, 6, 0, 0] }, ph,
    { text: `Số lượng KK 0h\nngày ${dot(input.snapshotDate)}`, ...hs, colSpan: 3 }, ph, ph,
    { text: 'Số lượng\nchênh\nlệch', ...hs, colSpan: 2, rowSpan: 2 }, ph,
    { text: 'Phân cấp\nchất lượng', ...hs, colSpan: 5, rowSpan: 2, margin: [0, 6, 0, 0] }, ph, ph, ph, ph,
    { text: 'Phân bố', ...hs, colSpan: 3, rowSpan: 2, margin: [0, 10, 0, 0] }, ph, ph,
    { text: 'SL không\nthích hợp\nvới n.vụ', ...hs, colSpan: 2, rowSpan: 2 }, ph,
    { ...vertical(['Ghi chú'], HALL - 4, 18), rowSpan: 3 },
  ];
  const header2 = [
    ph, ph, ph, ph, ph, ph, ph, ph,
    { ...vertical(['SL sổ sách'], H2 + H3 - 4, 20), rowSpan: 2 },
    { text: 'Thực tế kiểm kê', ...hs, colSpan: 2 }, ph,
    ph, ph, ph, ph, ph, ph, ph, ph, ph, ph, ph, ph, ph,
  ];
  const v3 = (lines: string[], w = 20) => vertical(lines, H3 - 4, w);
  const header3 = [
    ph, ph, ph, ph, ph, ph,
    v3(['Tăng']), v3(['Giảm']), ph, v3(['SL thực tế']), { ...mid('Thành tiền', H3) }, v3(['Thừa']), v3(['Thiếu']),
    ...[1, 2, 3, 4, 5].map((g) => ({ ...mid(String(g), H3) })),
    v3(['Kho cấp bộ']), v3(['Kho đơn vị']), v3(['Cơ sở', 'sản xuất'], 22), v3(['Đề nghị', 'điều đi'], 22), v3(['Xin thanh lý']),
    ph,
  ];
  const numbering = ['A', 'B', 'C', 'D', 'E', ...NUMERIC_COLS.map((_, i) => String(i + 1)), String(NUMERIC_COLS.length + 1)].map((t) => ({ text: t, fontSize: 6.5, italics: true, alignment: 'center' as const }));

  const body: unknown[][] = [header1, header2, header3, numbering];
  const sectionFill = '#F8CBAD';
  const numCells = (r: SummaryNumbers, extra: Record<string, unknown> = {}) => NUMERIC_COLS.map((k) => ({ text: num(r[k]), alignment: (k === 'realCost' && r[k] ? 'right' : 'center') as 'right' | 'center', ...extra }));
  input.sections.forEach((s, si) => {
    const st = { bold: true, fillColor: sectionFill };
    body.push([{ text: roman(si + 1), alignment: 'center', ...st }, { text: '', ...st }, { text: s.name, ...st }, { text: '', ...st }, { text: '', ...st }, ...numCells(s, st), { text: ' ', ...st }]);
    s.rows.forEach((r, ri) =>
      body.push([
        { text: String(ri + 1), alignment: 'center' },
        { text: r.code, bold: true, alignment: 'center' },
        { text: r.name },
        { text: r.unit, alignment: 'center' },
        { text: num(r.unitPrice), alignment: r.unitPrice ? 'right' : 'center' },
        ...numCells(r),
        { text: r.note, fontSize: 7 },
      ]),
    );
  });
  if (!input.sections.length) body.push([{ text: 'Không có dữ liệu kiểm kê', colSpan: 5 + NUMERIC_COLS.length + 1, italics: true, alignment: 'center' }, ...Array(5 + NUMERIC_COLS.length).fill(ph)]);
  body.push([{ text: 'TỔNG CỘNG', colSpan: 5, bold: true, alignment: 'center' }, ph, ph, ph, ph, ...numCells(input.total, { bold: true }), { text: '' }]);

  // Độ rộng (pt) theo tỉ lệ bảng Excel gốc; cột Danh mục lấy phần còn lại (~135pt trên A4 ngang)
  const widths: (number | string)[] = [18, 34, '*', 26, 52, 20, 20, 20, 20, 20, 62, 20, 20, 20, 20, 20, 20, 20, 20, 20, 22, 22, 20, 60];
  // Khối ký giống mẫu Excel: một hàng chức danh (IN HOA) → khoảng trống ký → một hàng "Cấp bậc Họ tên"; tối đa 6 người/hàng
  const sigRows: unknown[] = [];
  const sigs = input.signatures;
  const perRow = sigs.length <= 6 ? Math.max(1, sigs.length) : Math.ceil(sigs.length / Math.ceil(sigs.length / 6));
  for (let i = 0; i < sigs.length; i += perRow) {
    const chunk = sigs.slice(i, i + perRow);
    sigRows.push({
      columns: chunk.map((s) => ({
        width: '*',
        stack: [
          { text: s.title.toUpperCase(), bold: true, alignment: 'center', fontSize: 10.5 },
          { text: s.names.filter(Boolean).join('\n') || ' ', bold: true, alignment: 'center', fontSize: 10.5, margin: [0, 54, 0, 0] },
        ],
      })),
      columnGap: 6,
      margin: [0, i ? 16 : 4, 0, 0],
      unbreakable: true,
    });
  }

  const content: unknown[] = [
    {
      columns: [
        { width: '45%', stack: [{ text: input.parentOrgName.toUpperCase(), alignment: 'center', fontSize: 11 }, { text: input.hospitalName.toUpperCase(), bold: true, alignment: 'center', fontSize: 11 }] },
        { width: '*', text: '' },
      ],
    },
    { text: input.title, bold: true, fontSize: 15, alignment: 'center', margin: [0, 8, 0, 0] },
    ...(input.subtitle ? [{ text: input.subtitle, italics: true, fontSize: 10, alignment: 'center', margin: [0, 2, 0, 0] }] : []),
    ...(input.scopeText ? [{ text: `Phạm vi: ${input.scopeText}`, fontSize: 9.5, alignment: 'center', margin: [0, 1, 0, 0] }] : []),
    ...(input.draft ? [{ text: '(Đợt kiểm kê chưa hoàn tất — số liệu tạm tính)', italics: true, color: '#b91c1c', fontSize: 9, alignment: 'center', margin: [0, 1, 0, 0] }] : []),
    {
      margin: [0, 6, 0, 0],
      fontSize: 8,
      table: { headerRows: 4, dontBreakRows: true, widths, body, heights: (row: number) => (row === 0 ? H1 : row === 1 ? H2 : row === 2 ? H3 : undefined) },
      layout: { paddingLeft: () => 1.5, paddingRight: () => 1.5, paddingTop: () => 1.5, paddingBottom: () => 1.5, hLineWidth: () => 0.6, vLineWidth: () => 0.6 },
    },
    {
      stack: [
        {
          columns: [
            { width: 70, text: 'Thành tiền:', bold: true, fontSize: 11 },
            { width: '*', text: `${num(input.total.realCost)} đồng${input.valueByBook ? ' (tạm tính theo sổ sách — đợt chưa quét kiểm kê)' : ''}`, bold: true, fontSize: 11 },
          ],
        },
        {
          columns: [
            { width: 70, text: 'Bằng chữ:', italics: true, fontSize: 11 },
            { width: '*', text: `${vnMoneyWords(input.total.realCost)}.`, italics: true, fontSize: 11 },
          ],
          margin: [0, 2, 0, 0],
        },
      ],
      margin: [60, 8, 0, 0],
      unbreakable: true,
    },
    ...(input.appendix?.length
      ? [{
          stack: [
            { text: 'PHỤ LỤC: THIẾT BỊ THỪA / NGOÀI SỔ SÁCH, BỔ SUNG, HỒ SƠ ĐÃ XOÁ VÀ NGOÀI PHẠM VI TRONG ĐỢT', bold: true, fontSize: 11, alignment: 'center', margin: [0, 14, 0, 4] },
            {
              fontSize: 8.5,
              table: {
                headerRows: 1,
                widths: [24, 90, '*', 110, 130, 110, 170],
                body: [
                  ['TT', 'Mã tài sản', 'Tên tài sản', 'Serial', 'Khoa/phòng thực tế', 'Người kiểm', 'Ghi chú'].map((t) => ({ text: t, bold: true, alignment: 'center' })),
                  ...input.appendix.map((r, i) => [
                    { text: String(i + 1), alignment: 'center' }, { text: r.code }, { text: r.name }, { text: r.serial },
                    { text: r.department || 'Kho / chưa cấp phát' }, { text: r.checkedBy }, { text: r.note },
                  ]),
                ],
              },
              layout: { paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 2, paddingBottom: () => 2, hLineWidth: () => 0.6, vLineWidth: () => 0.6 },
            },
          ],
        }]
      : []),
    {
      stack: [{ text: input.placeDateText, italics: true, fontSize: 10.5, margin: [20, 8, 0, 4] }, ...sigRows],
      unbreakable: true,
    },
  ];

  return {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [22, 22, 22, 26],
    defaultStyle: { font: 'TimesNewRoman', fontSize: 9, lineHeight: 1.05 },
    info: { title: input.title },
    footer: (page: number, pages: number) => ({ text: `Trang ${page}/${pages}`, alignment: 'right', fontSize: 8, margin: [0, 6, 22, 0] }),
    content,
  };
}

function fontSet(): Record<string, Record<string, Buffer>> {
  const pick = (variant: FontVariant) => fontRegistry.bytes(fontRegistry.resolve(DEFAULT_FONT_FAMILY, variant));
  return { TimesNewRoman: { normal: pick('regular'), bold: pick('bold'), italics: pick('italic'), bolditalics: pick('boldItalic') } };
}

export async function renderInventorySummaryPdf(input: InventorySummaryPrintInput): Promise<Buffer> {
  const printer = new PdfPrinter(fontSet());
  const doc = printer.createPdfKitDocument(buildInventorySummaryDoc(input));
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export const INVENTORY_SUMMARY_TEMPLATE_DOC_TYPE = 'BANG_TONG_HOP_KIEM_KE';

/** Vị trí ký cố định trong mẫu tổng hợp; hội đồng mỗi đợt chỉ gán cán bộ vào các vị trí này. */
export const INVENTORY_SUMMARY_SIGNATURE_POSITIONS = [
  { key: 'secretary', title: 'THƯ KÝ TỔ KIỂM KÊ', role: 'Thư ký', chair: false },
  { key: 'team', title: 'TỔ KIỂM KÊ', role: 'Uỷ viên', chair: false },
  { key: 'finance', title: 'BAN TÀI CHÍNH', role: 'Uỷ viên', chair: false },
  { key: 'it', title: 'PHỤ TRÁCH CNTT', role: 'Uỷ viên', chair: false },
  { key: 'chair', title: 'CHỦ TỊCH HĐKK', role: 'Chủ tịch hội đồng', chair: true },
] as const;

/** Khoá vị trí ký: chữ thường, số, gạch dưới (vd. "it", "ke_toan", "slot_6") — không còn giới hạn 5 vị trí cố định. */
export const SIGNATURE_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

/** Vai trò/vị trí cuối của một vị trí ký: vị trí dựng sẵn giữ cấu hình cũ, vị trí mới suy từ chức danh. */
export function signatureSlotTraits(key: string, title: string): { role: string; chair: boolean } {
  const known = INVENTORY_SUMMARY_SIGNATURE_POSITIONS.find((p) => p.key === key);
  if (known) return { role: known.role, chair: known.chair };
  if (/chủ tịch|trưởng ban/i.test(title)) return { role: 'Chủ tịch hội đồng', chair: true };
  if (/thư ký/i.test(title)) return { role: 'Thư ký', chair: false };
  return { role: 'Uỷ viên', chair: false };
}

export interface SummaryCommitteeMember {
  name: string;
  /** ID cán bộ được chọn (không có ở dữ liệu kiểm kê cũ). */
  userId?: number;
  /** Khoá vị trí ký cố định trong mẫu (không có ở dữ liệu kiểm kê cũ). */
  positionKey?: string;
  /** Cấp bậc in trước họ tên: T1, U4… — hồ sơ người dùng hiện chưa có trường này. */
  rank?: string;
  position?: string;
  role?: string;
  /** Chức danh ký: bản chụp tên vị trí trong mẫu lúc lưu (hoặc chức danh nhập tay ở dữ liệu cũ). */
  signTitle?: string;
}

/**
 * Khối chữ ký từ Hội đồng kiểm kê — theo thứ tự khai báo, gộp người cùng chức danh ký,
 * Chủ tịch/Trưởng ban đứng cuối (bên phải). Họ tên in kèm cấp bậc: "T1 Lê Quang Tuấn".
 * Dữ liệu cũ (chỉ có role/position) vẫn in được: chức danh = role → position.
 */
export function summarySignatures(committee: SummaryCommitteeMember[], fallback: { creatorName: string; approverName: string }): SummarySignature[] {
  const groups = new Map<string, SummarySignature & { chair: boolean }>();
  for (const m of committee) {
    const name = m.name?.trim();
    if (!name) continue;
    const slot = INVENTORY_SUMMARY_SIGNATURE_POSITIONS.find((p) => p.key === m.positionKey);
    // Ưu tiên tên vị trí đã chụp lúc lưu (mẫu có thể đã đổi tên / thêm vị trí mới), rồi tên dựng sẵn, rồi dữ liệu cũ.
    const title = (m.signTitle || slot?.title || m.role || m.position || 'Thành viên').trim().replace(/\s+/g, ' ');
    const key = m.positionKey && SIGNATURE_KEY_RE.test(m.positionKey) ? `k:${m.positionKey}` : title.toLowerCase();
    const chair = m.positionKey && SIGNATURE_KEY_RE.test(m.positionKey)
      ? signatureSlotTraits(m.positionKey, title).chair || /chủ tịch|trưởng ban/i.test(m.role ?? '')
      : /chủ tịch|trưởng ban/i.test(`${title} ${m.role ?? ''}`);
    const g = groups.get(key) ?? { title, names: [], chair: false };
    g.chair ||= chair;
    g.names.push([m.rank?.trim(), name].filter(Boolean).join(' '));
    groups.set(key, g);
  }
  const list = [...groups.values()];
  if (!list.length) return [{ title: 'Người lập', names: [fallback.creatorName] }, { title: 'Thủ trưởng đơn vị', names: [fallback.approverName] }];
  return [...list.filter((s) => !s.chair), ...list.filter((s) => s.chair)].map(({ title, names }) => ({ title, names }));
}
