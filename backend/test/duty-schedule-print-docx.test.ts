import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { pdfmakeToDocx } from '../src/infra/rendering/pdfmake-docx';
import { buildSchedulePrintDoc, type SchedulePrintInput } from '../src/modules/duty/duty-schedule-print';
import { renderSchedulePrintDocx } from '../src/modules/duty/duty-schedule-print-docx';

/**
 * Bản Word “Danh sách bác sĩ ngồi khám bệnh” phải GIỐNG bản in PDF từ nút In:
 * A4 ngang, cùng lưới cột, cùng ô gộp, cùng nội dung. Lỗi cũ: Word ra khổ dọc (docx tự đổi chỗ
 * width/height khi LANDSCAPE), thừa ô ở hàng gộp cột → bảng lịch học lệch thêm cột trống.
 */
const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
const header = { parentName: 'CỤC HẬU CẦN - KỸ THUẬT QĐ34', hospitalName: 'BỆNH VIỆN QUÂN Y 4', docNo: '/DS-BV4', place: 'Thành phố Hồ Chí Minh', title: 'Bác sĩ ngồi khám bệnh tại khu vực phòng khám', signerTitle: 'Giám đốc', signerName: 'Nguyễn Văn A' };

function input(over: Partial<SchedulePrintInput> = {}): SchedulePrintInput {
  return {
    period: { startDate: week[0]!, endDate: week[6]! },
    rooms: [{ id: 1, code: 'P1', name: 'Phòng 1' }, { id: 2, code: 'P2', name: 'Phòng 2' }],
    days: week.map((date) => ({ date })),
    slots: [
      { roomId: 1, dutyDate: week[0]!, shiftId: 1, shiftCode: 'S', start: 420, assignments: [{ userId: 1, fullName: 'Hà Thị Thanh Nhàn' }] },
      { roomId: 2, dutyDate: week[1]!, shiftId: 1, shiftCode: 'S', start: 420, assignments: [{ userId: 2, fullName: 'Đặng Văn Công' }] },
    ],
    learning: {
      departments: [{ id: 10, code: 'A1', name: 'A1 - Khoa Nội', shortName: 'A1 - Khoa Nội' }, { id: 11, code: 'B1', name: 'B1 - Khoa Ngoại', shortName: 'B1 - Khoa Ngoại' }],
      entries: {
        [`10:${week[0]}`]: [{ userId: 3, fullName: 'Dương Thanh Minh', note: '' }],
        [`11:${week[2]}`]: [{ userId: 4, fullName: 'Lê Duy Giáp', note: 'Học buổi sáng' }, { userId: 5, fullName: 'Lê Văn Sơn', note: '' }],
      },
    },
    header,
    ...over,
  };
}

async function documentXml(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  return zip.file('word/document.xml')!.async('string');
}
const attr = (xml: string, tag: string, name: string) => Number(new RegExp(`<${tag}\\b[^>]*\\b${name}="(\\d+)"`).exec(xml)?.[1]);
const plain = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

/** Tách các bảng CẤP NGOÀI CÙNG (bảng có viền), mỗi bảng → các hàng → tổng gridSpan từng hàng. */
function tables(xml: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  const re = /<w:tbl>|<\/w:tbl>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[0] === '<w:tbl>') { if (depth++ === 0) start = m.index; }
    else if (--depth === 0) out.push(xml.slice(start, m.index + m[0].length));
  }
  return out;
}
function rowSpans(tbl: string): number[] {
  const rows = [...tbl.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((m) => m[0]);
  return rows.map((row) => [...row.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].reduce((sum, c) => sum + (Number(/<w:gridSpan w:val="(\d+)"/.exec(c[1]!)?.[1]) || 1), 0));
}
const gridCols = (tbl: string) => [...(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/.exec(tbl)?.[1] ?? '').matchAll(/<w:gridCol\b/g)].length;

test('Word: khổ A4 NGANG thật (w > h, orient=landscape) và lề trang giống bản in PDF', async () => {
  const xml = await documentXml(await renderSchedulePrintDocx(input()));
  assert.match(xml, /<w:pgSz [^>]*w:orient="landscape"/);
  assert.equal(attr(xml, 'w:pgSz', 'w:w'), 16838, 'rộng = cạnh dài A4');
  assert.equal(attr(xml, 'w:pgSz', 'w:h'), 11906, 'cao = cạnh ngắn A4');
  const pdf = buildSchedulePrintDoc(input()) as unknown as { pageMargins: number[]; pageOrientation: string };
  assert.equal(pdf.pageOrientation, 'landscape');
  assert.equal(attr(xml, 'w:pgMar', 'w:left'), Math.round(pdf.pageMargins[0]! * 20));
  assert.equal(attr(xml, 'w:pgMar', 'w:top'), Math.round(pdf.pageMargins[1]! * 20));
});

test('Word: mọi hàng của bảng lịch khám và bảng lịch học có đúng số cột lưới (không thừa ô ở hàng gộp)', async () => {
  const xml = await documentXml(await renderSchedulePrintDocx(input()));
  const bordered = tables(xml).filter((t) => /<w:tcBorders><w:top w:val="single"/.test(t));
  assert.equal(bordered.length, 2, 'một bảng lịch khám + một bảng lịch học');
  const [schedule, learning] = bordered as [string, string];
  assert.equal(gridCols(schedule), 8, 'Phòng + 7 ngày');
  for (const sum of rowSpans(schedule)) assert.equal(sum, 8);
  // Lịch học: STT, Đơn vị, 5 ngày làm việc, Ghi chú. Hàng tiêu đề 2 gộp dọc nên ít ô hơn nhưng vẫn khớp lưới.
  assert.equal(gridCols(learning), 8);
  const spans = rowSpans(learning);
  assert.equal(spans[0], 8, 'hàng tiêu đề 1 phủ đủ 8 cột');
  assert.equal(spans[1], 8, 'hàng tiêu đề 2 (STT/Đơn vị/Ghi chú gộp dọc từ hàng 1)');
  for (const sum of spans.slice(2)) assert.equal(sum, 8);
  assert.equal((learning.match(/<w:vMerge w:val="restart"\/>/g) ?? []).length, 3, 'STT, Đơn vị, Ghi chú gộp dọc');
});

test('Word: cùng nội dung với bản in — tiêu đề, khoảng ngày, tên người, “Tên (ghi chú)”, chữ ký', async () => {
  const xml = await documentXml(await renderSchedulePrintDocx(input()));
  const text = plain(xml);
  for (const expected of ['DANH SÁCH', 'BỆNH VIỆN QUÂN Y 4', '(Từ ngày 07/12/2026 đến ngày 13/12/2026)', '1. Lịch Bác sĩ ngồi khám bệnh:', '2. Lịch học cán bộ nhân viên:', 'Hà Thị Thanh Nhàn', 'Đặng Văn Công', 'Lê Duy Giáp (Học buổi sáng)', 'Lê Văn Sơn', 'Nơi nhận:', 'GIÁM ĐỐC', 'Nguyễn Văn A']) {
    assert.ok(text.includes(expected), `thiếu “${expected}”`);
  }
  assert.match(xml, /w:rFonts w:ascii="Times New Roman"/, 'font Times New Roman như bản in');
  assert.match(xml, /<w:tblHeader\/>/, 'tiêu đề bảng lặp lại khi sang trang');
});

test('Word: không có lịch học / không có phòng vẫn xuất được, lưới bảng vẫn đúng', async () => {
  for (const over of [{ learning: null }, { learning: { departments: [], entries: {} } }, { rooms: [], slots: [] }] as Partial<SchedulePrintInput>[]) {
    const xml = await documentXml(await renderSchedulePrintDocx(input(over)));
    for (const tbl of tables(xml).filter((t) => /<w:tcBorders><w:top w:val="single"/.test(t))) {
      const cols = gridCols(tbl);
      for (const sum of rowSpans(tbl)) assert.equal(sum, cols);
    }
  }
});

test('pdfmakeToDocx: khổ dọc giữ dọc; ô giữ chỗ của colSpan/rowSpan pdfmake không sinh ô thừa', async () => {
  const xml = await documentXml(await pdfmakeToDocx({
    pageSize: 'A4', pageMargins: [40, 40, 40, 40], defaultStyle: { font: 'TimesNewRoman', fontSize: 12 },
    content: [{ table: { widths: [30, '*', '*'], body: [
      [{ text: 'A', rowSpan: 2 }, { text: 'B', colSpan: 2 }, {}],
      [{}, 'C', 'D'],
      ['1', '2', '3'],
    ] } }],
  }));
  assert.equal(attr(xml, 'w:pgSz', 'w:w'), 11906);
  assert.equal(attr(xml, 'w:pgSz', 'w:h'), 16838);
  const [tbl] = tables(xml);
  assert.deepEqual(rowSpans(tbl!), [3, 3, 3]);
});
