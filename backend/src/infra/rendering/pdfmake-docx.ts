/**
 * Chuyển một ĐỊNH NGHĨA TÀI LIỆU pdfmake (đúng cái dùng để in PDF) sang Word (.docx).
 *
 * VÌ SAO: trước đây bản Word được viết tay song song với bản PDF → lệch nhau (Word ra khổ dọc, gộp ô
 * sai, cột co hẹp). Dịch thẳng từ định nghĩa pdfmake thì Word LUÔN giống bản in từ nút In, kể cả khi
 * sau này ai sửa bố cục bản in — không phải sửa hai nơi.
 *
 * Hỗ trợ đúng tập con pdfmake mà các mẫu in của hệ thống đang dùng:
 *   - pageSize A4/A5/A3, pageOrientation, pageMargins, defaultStyle (font, fontSize, lineHeight)
 *   - text (chuỗi hoặc mảng đoạn), bold, italics, fontSize, alignment, decoration: 'underline', margin
 *   - stack, columns (width số / 'x%' / '*' / 'auto'), unbreakable
 *   - canvas line (đường kẻ ngắn dưới tiêu đề)
 *   - table: widths (số / '*' / 'auto'), headerRows (lặp tiêu đề khi sang trang), dontBreakRows,
 *     colSpan / rowSpan (ô giữ chỗ `{}` của pdfmake được bỏ qua đúng cách), layout (độ dày kẻ, lề ô)
 * Phần không hỗ trợ được bỏ qua an toàn (không ném lỗi).
 *
 * LƯU Ý docx: khi đặt orientation LANDSCAPE, thư viện TỰ ĐỔI CHỖ width/height → phải truyền kích
 * thước khổ DỌC. (Truyền sẵn kích thước ngang sẽ bị đổi lại thành khổ dọc — đúng lỗi cũ.)
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  LineRuleType,
  Packer,
  PageOrientation,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';

type Node = unknown;
type Rec = Record<string, unknown>;
interface Style { bold?: boolean; italics?: boolean; fontSize: number; alignment?: string; underline?: boolean; font: string; lineHeight: number }

const PT = 20; // 1 pt = 20 twip
const PAGE_PT: Record<string, [number, number]> = { A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28] };
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const tw = (pt: number) => Math.round(pt * PT);

function align(a?: string) {
  return a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : a === 'justify' ? AlignmentType.JUSTIFIED : AlignmentType.LEFT;
}

/** margin pdfmake: số | [ngang, dọc] | [trái, trên, phải, dưới] → [l, t, r, b] (pt) */
function margins(m: unknown): [number, number, number, number] {
  if (typeof m === 'number') return [m, m, m, m];
  if (Array.isArray(m) && m.length === 2) return [m[0], m[1], m[0], m[1]] as [number, number, number, number];
  if (Array.isArray(m) && m.length === 4) return m as [number, number, number, number];
  return [0, 0, 0, 0];
}

function inherit(base: Style, node: Rec): Style {
  return {
    ...base,
    bold: node.bold !== undefined ? Boolean(node.bold) : base.bold,
    italics: node.italics !== undefined ? Boolean(node.italics) : base.italics,
    fontSize: typeof node.fontSize === 'number' ? node.fontSize : base.fontSize,
    alignment: typeof node.alignment === 'string' ? node.alignment : base.alignment,
    underline: node.decoration !== undefined ? node.decoration === 'underline' : base.underline,
  };
}

function runs(text: unknown, style: Style): TextRun[] {
  const out: TextRun[] = [];
  const push = (value: string, s: Style) => {
    value.split('\n').forEach((line, i) => {
      out.push(new TextRun({ text: line, break: i > 0 ? 1 : undefined, bold: s.bold, italics: s.italics, underline: s.underline ? {} : undefined, font: s.font, size: Math.round(s.fontSize * 2) }));
    });
  };
  if (Array.isArray(text)) {
    for (const part of text) {
      if (typeof part === 'string' || typeof part === 'number') push(String(part), style);
      else if (isRec(part)) push(String(part.text ?? ''), inherit(style, part));
    }
  } else push(String(text ?? ''), style);
  return out;
}

function paragraph(text: unknown, style: Style, m: [number, number, number, number], extra: { keepNext?: boolean } = {}): Paragraph {
  return new Paragraph({
    alignment: align(style.alignment),
    keepNext: extra.keepNext,
    indent: { left: tw(m[0]), right: tw(m[2]) },
    spacing: { before: tw(m[1]), after: tw(m[3]), line: Math.round(240 * style.lineHeight), lineRule: LineRuleType.AUTO },
    children: runs(text, style),
  });
}

/** Đoạn trống cao đúng `pt` — dùng thay cho margin của bảng (Word không có margin cho bảng). */
function spacer(pt: number): Paragraph {
  return new Paragraph({ spacing: { before: 0, after: 0, line: Math.max(tw(pt), 20), lineRule: LineRuleType.EXACT }, children: [new TextRun({ text: '', size: 2 })] });
}

/** Chia độ rộng cột: số (pt) giữ nguyên, 'x%' theo tỉ lệ, '*'/'auto' chia đều phần còn lại. */
function columnWidths(widths: unknown[], available: number, padding = 0): number[] {
  // pdfmake: độ rộng số của cột bảng KHÔNG gồm lề trong ô (paddingLeft + paddingRight) → cộng thêm.
  const fixed = widths.map((w) => (typeof w === 'number' ? tw(w) + padding : typeof w === 'string' && w.endsWith('%') ? Math.round((available * parseFloat(w)) / 100) : 0));
  const stars = widths.filter((w) => !(typeof w === 'number' || (typeof w === 'string' && w.endsWith('%')))).length;
  const rest = Math.max(0, available - fixed.reduce((a, b) => a + b, 0));
  const each = stars ? Math.floor(rest / stars) : 0;
  return fixed.map((f, i) => (typeof widths[i] === 'number' || (typeof widths[i] === 'string' && (widths[i] as string).endsWith('%')) ? f : each));
}

function convert(node: Node, style: Style, width: number): Array<Paragraph | Table> {
  if (node === null || node === undefined) return [];
  if (typeof node === 'string' || typeof node === 'number') return [paragraph(String(node), style, [0, 0, 0, 0])];
  if (Array.isArray(node)) {
    // Tiêu đề mục đứng ngay trước bảng → giữ cùng trang với bảng (không bị bỏ lại cuối trang).
    return node.flatMap((n, i) => {
      const next = node[i + 1];
      const beforeTable = isRec(n) && 'text' in n && !n.table && isRec(next) && (!!next.table || Array.isArray(next.stack));
      return convert(beforeTable ? { ...(n as Rec), keepWithNext: true } : n, style, width);
    });
  }
  if (!isRec(node)) return [];
  const s = inherit(style, node);
  const m = margins(node.margin);

  if (node.table && isRec(node.table)) return withMargin(convertTable(node, s, width - tw(m[0]) - tw(m[2])), m);
  if (Array.isArray(node.columns)) return withMargin(convertColumns(node, s, width - tw(m[0]) - tw(m[2]), tw(m[0])), m);
  if (Array.isArray(node.stack)) {
    const inner = node.stack.flatMap((n) => convert(n, s, width - tw(m[0]) - tw(m[2])));
    return withMargin(inner, m);
  }
  if (Array.isArray(node.canvas)) {
    const line = (node.canvas as Rec[]).find((c) => c.type === 'line');
    if (!line) return [];
    const len = tw(Math.abs(Number(line.x2 ?? 0) - Number(line.x1 ?? 0)));
    const side = s.alignment === 'center' ? Math.max(0, Math.round((width - len) / 2)) : tw(m[0]);
    return [new Paragraph({
      indent: { left: side, right: s.alignment === 'center' ? side : Math.max(0, width - len - side) },
      spacing: { before: tw(m[1]), after: tw(m[3]), line: 20, lineRule: LineRuleType.EXACT },
      border: { bottom: { style: BorderStyle.SINGLE, size: Math.max(2, Math.round(Number(line.lineWidth ?? 0.6) * 8)), color: '000000', space: 0 } },
      children: [new TextRun({ text: '', size: 2 })],
    })];
  }
  if ('text' in node) return [paragraph(node.text, s, m, { keepNext: Boolean(node.keepWithNext) })];
  return [];
}

/** Áp margin của khối (stack/bảng): trên/dưới thành khoảng trống, trái thành thụt lề đoạn văn. */
function withMargin(items: Array<Paragraph | Table>, m: [number, number, number, number]): Array<Paragraph | Table> {
  const out = [...items];
  if (m[1] > 0) out.unshift(spacer(m[1]));
  if (m[3] > 0) out.push(spacer(m[3]));
  return out;
}

function convertColumns(node: Rec, style: Style, width: number, indent = 0): Table[] {
  const cols = (node.columns as Node[]).filter((c) => c !== null && c !== undefined);
  const widths = columnWidths(cols.map((c) => (isRec(c) ? c.width ?? '*' : '*')), width);
  return [new Table({
    width: { size: width, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    indent: indent ? { size: indent, type: WidthType.DXA } : undefined,
    borders: NO_BORDERS,
    rows: [new TableRow({
      cantSplit: Boolean(node.unbreakable),
      children: cols.map((c, i) => new TableCell({
        width: { size: widths[i]!, type: WidthType.DXA },
        borders: NO_BORDERS,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        children: ensure(convert(c, style, widths[i]!)),
      })),
    })],
  })];
}

const ensure = (items: Array<Paragraph | Table>) => {
  // Ô Word bắt buộc kết thúc bằng một đoạn văn.
  const list = items.length ? items : [new Paragraph({ children: [] })];
  return list[list.length - 1] instanceof Table ? [...list, new Paragraph({ spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT }, children: [] })] : list;
};

function convertTable(node: Rec, style: Style, width: number): Table[] {
  const table = node.table as Rec;
  const body = (table.body as Node[][]) ?? [];
  if (!body.length) return [];
  const colCount = Math.max(...body.map((r) => r.length));
  const layout = isRec(node.layout) ? (node.layout as Record<string, unknown>) : {};
  const num = (key: string, fallback: number) => (typeof layout[key] === 'function' ? Number((layout[key] as (i: number) => number)(0)) : fallback);
  const widths = columnWidths(Array.isArray(table.widths) ? (table.widths as unknown[]) : Array.from({ length: colCount }, () => '*'), width, tw(num('paddingLeft', 4)) + tw(num('paddingRight', 4)));
  const line = { style: BorderStyle.SINGLE, size: Math.max(2, Math.round(num('hLineWidth', 1) * 8)), color: '000000' };
  const borders = { top: line, bottom: line, left: line, right: line };
  const pad = { left: tw(num('paddingLeft', 4)), right: tw(num('paddingRight', 4)), top: tw(num('paddingTop', 2)), bottom: tw(num('paddingBottom', 2)) };
  const headerRows = Number(table.headerRows ?? 0);

  // Ô bị che bởi rowSpan/colSpan (pdfmake để `{}` giữ chỗ) → không tạo ô Word cho chúng.
  const covered = new Set<string>();
  const rows = body.map((row, r) => {
    const cells: TableCell[] = [];
    for (let c = 0; c < row.length; c++) {
      if (covered.has(`${r}:${c}`)) continue;
      const raw = row[c];
      const cell: Rec = isRec(raw) ? raw : { text: raw ?? '' };
      const colSpan = Math.max(1, Number(cell.colSpan ?? 1));
      const rowSpan = Math.max(1, Number(cell.rowSpan ?? 1));
      for (let dr = 0; dr < rowSpan; dr++) for (let dc = 0; dc < colSpan; dc++) if (dr || dc) covered.add(`${r + dr}:${c + dc}`);
      const cellWidth = widths.slice(c, c + colSpan).reduce((a, b) => a + b, 0);
      // pdfmake căn giữa ô gộp dọc bằng margin trên; Word có căn giữa dọc thật → bỏ margin trên đó.
      const content = rowSpan > 1 ? { ...cell, margin: undefined } : cell;
      cells.push(new TableCell({
        width: { size: cellWidth, type: WidthType.DXA },
        columnSpan: colSpan > 1 ? colSpan : undefined,
        rowSpan: rowSpan > 1 ? rowSpan : undefined,
        verticalAlign: rowSpan > 1 ? VerticalAlign.CENTER : VerticalAlign.TOP,
        borders,
        margins: pad,
        children: ensure(convert(content, style, cellWidth - pad.left - pad.right)),
      }));
      c += colSpan - 1;
    }
    return new TableRow({ tableHeader: r < headerRows, cantSplit: Boolean(table.dontBreakRows), children: cells });
  });

  return [new Table({ width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, rows })];
}

export interface PdfmakeDocxOptions {
  /** Tên font pdfmake → tên font Word, vd { TimesNewRoman: 'Times New Roman' } */
  fonts?: Record<string, string>;
  creator?: string;
}

/** Dựng Word từ định nghĩa tài liệu pdfmake. */
export async function pdfmakeToDocx(doc: Rec, options: PdfmakeDocxOptions = {}): Promise<Buffer> {
  const def = (isRec(doc.defaultStyle) ? doc.defaultStyle : {}) as Rec;
  const fontKey = typeof def.font === 'string' ? def.font : 'Roboto';
  const font = options.fonts?.[fontKey] ?? (fontKey === 'TimesNewRoman' ? 'Times New Roman' : fontKey);
  const style: Style = { font, fontSize: typeof def.fontSize === 'number' ? def.fontSize : 12, lineHeight: typeof def.lineHeight === 'number' ? def.lineHeight : 1, bold: Boolean(def.bold), italics: Boolean(def.italics) };

  const [pw, ph] = PAGE_PT[String(doc.pageSize ?? 'A4').toUpperCase()] ?? PAGE_PT.A4!;
  const landscape = doc.pageOrientation === 'landscape';
  const pm = margins(doc.pageMargins ?? 40);
  const contentWidth = tw((landscape ? ph : pw) - pm[0] - pm[2]);
  const info = isRec(doc.info) ? doc.info : {};

  const document = new Document({
    creator: options.creator ?? 'QLBS',
    title: typeof info.title === 'string' ? info.title : undefined,
    styles: { default: { document: { run: { font, size: Math.round(style.fontSize * 2) }, paragraph: { spacing: { before: 0, after: 0 } } } } },
    sections: [{
      properties: {
        page: {
          // Truyền kích thước KHỔ DỌC; docx tự đổi chỗ khi LANDSCAPE.
          size: { width: tw(pw), height: tw(ph), orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
          margin: { left: tw(pm[0]), top: tw(pm[1]), right: tw(pm[2]), bottom: tw(pm[3]), header: 0, footer: 0 },
        },
      },
      children: ensure(convert(doc.content, style, contentWidth)),
    }],
  });
  return Packer.toBuffer(document);
}
