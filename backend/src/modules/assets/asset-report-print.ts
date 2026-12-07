import type { ElementStyle, PrintDocument, PrintElement } from '../../db/schema';
import type { ReportResult } from './asset-reports.service';

/** Bố cục dựng sẵn; mẫu người dùng thiết kế vẫn được giữ và chọn riêng. */
export function assetReportDocument(input: {
  report: Pick<ReportResult, 'title' | 'subtitle' | 'columns' | 'orientation'>;
  hospitalName: string; parentOrgName: string; place: string; director: string; creatorName: string; date: string;
}): PrintDocument {
  const { report: r, hospitalName, parentOrgName, place, director, creatorName } = input;
  const landscape = r.orientation === 'landscape';
  const L = 12;
  const W = landscape ? 273 : 186;
  const sigW = W / 3;
  const base: ElementStyle = { fontFamily: 'Times New Roman', color: '#000000', fontSize: 11 };
  const txt = (id: string, x: number, y: number, w: number, h: number, text: string, style: ElementStyle = {}) =>
    ({ id, type: 'text', x, y, w, h, text, style: { ...base, ...style } }) as PrintElement;
  const [y, m, d] = input.date.split('-');
  return {
    paperSize: 'A4', orientation: landscape ? 'landscape' : 'portrait',
    margins: { top: 10, right: 12, bottom: 12, left: 12 },
    pageNumbering: { show: true, position: 'bottom-right', format: 'Trang {page}/{pages}' },
    defaultStyle: base,
    pages: [{ id: 'p1', name: 'Báo cáo', elements: [
      txt('org-parent', L, 10, W * 0.46, 5, parentOrgName, { align: 'center', textTransform: 'uppercase', autoShrink: true }),
      txt('org', L, 15, W * 0.46, 5, hospitalName, { bold: true, align: 'center', textTransform: 'uppercase', autoShrink: true }),
      txt('nation', L + W * 0.46, 10, W * 0.54, 5, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { bold: true, align: 'center', fontSize: 10, autoShrink: true }),
      txt('motto', L + W * 0.46, 15, W * 0.54, 5, 'Độc lập - Tự do - Hạnh phúc', { bold: true, align: 'center', fontSize: 11 }),
      txt('title', L, 24, W, 7, r.title, { bold: true, align: 'center', fontSize: 14, wrap: true }),
      txt('sub', L, 31, W, 6, r.subtitle, { italic: true, align: 'center', wrap: true, autoShrink: true }),
      { id: 'table', type: 'table', x: L, y: 39, w: W, h: 10, style: { ...base, fontSize: 9 },
        table: { dataSource: 'rows', repeatHeader: true, minRowHeight: 5.5, columns: r.columns.map((c) => ({ id: c.key, title: c.title, width: c.width ?? 20, align: ['money', 'int', 'pct'].includes(c.type ?? '') ? 'right' : c.type === 'date' ? 'center' : 'left', binding: { source: 'row', path: c.key } })) },
      } as PrintElement,
      txt('date', L + W - sigW, 53, sigW, 5, `${place ? `${place}, ngày` : 'Ngày'} ${d} tháng ${m} năm ${y}`, { italic: true, align: 'center' }),
      txt('s1', L, 58, sigW, 5, 'NGƯỜI LẬP BIỂU', { bold: true, align: 'center' }),
      txt('s1hint', L, 63, sigW, 5, '(Ký, ghi rõ họ tên)', { italic: true, align: 'center', fontSize: 10 }),
      txt('s1n', L, 85, sigW, 5, creatorName, { bold: true, align: 'center' }),
      txt('s2', L + sigW, 58, sigW, 5, 'KẾ TOÁN TRƯỞNG', { bold: true, align: 'center' }),
      txt('s2hint', L + sigW, 63, sigW, 5, '(Ký, ghi rõ họ tên)', { italic: true, align: 'center', fontSize: 10 }),
      txt('s3', L + 2 * sigW, 58, sigW, 5, 'THỦ TRƯỞNG ĐƠN VỊ', { bold: true, align: 'center' }),
      txt('s3hint', L + 2 * sigW, 63, sigW, 5, '(Ký, ghi rõ họ tên, đóng dấu)', { italic: true, align: 'center', fontSize: 10, autoShrink: true }),
      txt('s3n', L + 2 * sigW, 85, sigW, 5, director, { bold: true, align: 'center' }),
    ] }],
  } as PrintDocument;
}
