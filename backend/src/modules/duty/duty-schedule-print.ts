/**
 * Bản in “DANH SÁCH Bác sĩ ngồi khám bệnh tại khu vực phòng khám” (nút In ở màn hình Lịch bác sĩ khám).
 *
 * Bố cục theo văn bản giấy của bệnh viện (A4 ngang, Times New Roman):
 *   - Quốc hiệu / tiêu ngữ, cơ quan cấp trên + tên đơn vị, “Số: …/DS-…”, địa danh – ngày tháng.
 *   - DANH SÁCH + tiêu đề + (Từ ngày … đến ngày …).
 *   - 1. Lịch Bác sĩ ngồi khám bệnh: Phòng × các ngày trong kỳ (lặp tiêu đề khi sang trang).
 *        Ô có nhiều ca khác người → “S: … / C: …” theo mã ca; cùng người cả ngày → chỉ ghi tên.
 *   - 2. Lịch học cán bộ nhân viên: STT | Đơn vị | Lịch học của Bác sĩ, Điều dưỡng, Kỹ thuật y… (Thứ Hai–Thứ Sáu;
 *        Thứ Bảy/Chủ nhật chỉ hiện khi có người đăng ký) | Ghi chú. Ghi chú lúc nhập lịch học in trong ngoặc sau tên:
 *        “Lê Duy Giáp (Học buổi sáng)”.
 * Chỉ đọc dữ liệu — không ghi gì vào cơ sở dữ liệu.
 */
import { fontRegistry, DEFAULT_FONT_FAMILY, type FontVariant } from '../../infra/rendering/font-registry';
import { dateRange, isoWeekday } from './duty-rules';

// pdfmake (bản Node) không kèm định nghĩa kiểu.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PdfPrinter = require('pdfmake') as new (fonts: Record<string, Record<string, Buffer | string>>) => {
  createPdfKitDocument(doc: unknown): NodeJS.ReadableStream & { end(): void };
};

export const WEEKDAY_FULL = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];

export interface SchedulePrintSlot {
  roomId: number;
  dutyDate: string;
  shiftId: number;
  shiftCode: string;
  start: number;
  assignments: Array<{ userId: number; fullName: string }>;
}

export interface SchedulePrintInput {
  period: { startDate: string; endDate: string };
  rooms: Array<{ id: number; code: string; name: string }>;
  days: Array<{ date: string; closed?: boolean; closedName?: string }>;
  slots: SchedulePrintSlot[];
  /** null = tài khoản không được xem lịch học → bỏ hẳn phần 2 */
  learning: null | {
    departments: Array<{ id: number; code: string; name: string; shortName: string }>;
    entries: Record<string, Array<{ userId: number; fullName: string; note: string }>>;
  };
  header: {
    parentName: string; hospitalName: string; docNo: string; place: string; title: string;
    /** Chức danh người ký (vd "GIÁM ĐỐC") — cấu hình được, mặc định GIÁM ĐỐC */
    signerTitle?: string;
    /** Họ tên người ký — cấu hình được, để trống thì chỉ in chức danh và chừa chỗ ký tay */
    signerName?: string;
  };
}

const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const dmy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

/** Nội dung một ô Phòng × Ngày. */
export function scheduleCellText(slots: SchedulePrintSlot[]): string {
  const byShift = new Map<number, { code: string; start: number; names: string[] }>();
  for (const slot of [...slots].sort((a, b) => a.start - b.start || a.shiftId - b.shiftId)) {
    const entry = byShift.get(slot.shiftId) ?? { code: slot.shiftCode, start: slot.start, names: [] };
    for (const person of slot.assignments) if (!entry.names.includes(person.fullName)) entry.names.push(person.fullName);
    byShift.set(slot.shiftId, entry);
  }
  const shifts = [...byShift.values()];
  const staffed = shifts.filter((shift) => shift.names.length);
  if (!staffed.length) return '';
  const same = staffed.length === shifts.length && staffed.every((shift) => shift.names.join('|') === staffed[0]!.names.join('|'));
  if (shifts.length <= 1 || same) return staffed[0]!.names.join(', ');
  return staffed.map((shift) => `${shift.code}: ${shift.names.join(', ')}`).join('\n');
}

/** Chia các ngày của kỳ thành từng tuần (Thứ Hai → Chủ nhật) — kỳ 1 tuần là một bảng như mẫu giấy. */
export function weekChunks<T extends { date: string }>(days: T[]): T[][] {
  const chunks: T[][] = [];
  for (const day of days) {
    const last = chunks[chunks.length - 1];
    if (!last || isoWeekday(day.date) === 1 || last.length >= 7) chunks.push([day]);
    else last.push(day);
  }
  return chunks;
}

/** Một người trong ô lịch học: ghi chú khi nhập lịch học (nếu có) đặt trong ngoặc — “Lê Duy Giáp (Học buổi sáng)”. */
export function learnerText(person: { fullName: string; note?: string | null }): string {
  const note = (person.note ?? '').trim().replace(/\s+/g, ' ');
  return note ? `${person.fullName} (${note})` : person.fullName;
}

const cell = (text: string, extra: Record<string, unknown> = {}) => ({ text, ...extra });

/** Định nghĩa tài liệu pdfmake (tách riêng để kiểm thử không cần dựng PDF). */
export function buildSchedulePrintDoc(input: SchedulePrintInput) {
  const { period, header } = input;
  const days: SchedulePrintInput['days'] = input.days.length ? input.days : dateRange(period.startDate, period.endDate).map((date) => ({ date }));
  const chunks = weekChunks(days);
  const multiWeek = chunks.length > 1;
  const slotsByCell = new Map<string, SchedulePrintSlot[]>();
  for (const slot of input.slots) {
    const key = `${slot.roomId}|${slot.dutyDate}`;
    (slotsByCell.get(key) ?? slotsByCell.set(key, []).get(key)!).push(slot);
  }
  const rooms = input.rooms.filter((room) => days.some((day) => slotsByCell.has(`${room.id}|${day.date}`)));
  const [y, m] = [period.startDate.slice(0, 4), period.startDate.slice(5, 7)];
  const tableLayout = { hLineWidth: () => 0.6, vLineWidth: () => 0.6, paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 3, paddingBottom: () => 3 };
  const headCell = (text: string, extra: Record<string, unknown> = {}) => cell(text, { bold: true, alignment: 'center', ...extra });

  const content: unknown[] = [
    {
      columns: [
        { width: '42%', stack: [
          ...(header.parentName ? [{ text: header.parentName.toUpperCase(), alignment: 'center' }] : []),
          { text: header.hospitalName.toUpperCase(), bold: true, alignment: 'center', decoration: 'underline' },
        ] },
        { width: '58%', stack: [
          { text: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', bold: true, alignment: 'center' },
          { text: 'Độc lập - Tự do - Hạnh phúc', bold: true, alignment: 'center', decoration: 'underline' },
        ] },
      ],
    },
    {
      columns: [
        { width: '42%', text: `Số:          ${header.docNo}`, alignment: 'center' },
        { width: '58%', text: `${header.place}, ngày        tháng ${m} năm ${y}`, italics: true, alignment: 'center' },
      ],
      margin: [0, 8, 0, 0],
    },
    { text: 'DANH SÁCH', bold: true, alignment: 'center', fontSize: 13, margin: [0, 10, 0, 0] },
    { text: header.title, bold: true, alignment: 'center' },
    { text: `(Từ ngày ${dmy(period.startDate)} đến ngày ${dmy(period.endDate)})`, bold: true, italics: true, alignment: 'center' },
    { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 150, y2: 0, lineWidth: 0.6 }], alignment: 'center', margin: [0, 2, 0, 6] },
    { text: '1. Lịch Bác sĩ ngồi khám bệnh:', bold: true, margin: [20, 0, 0, 4] },
  ];

  chunks.forEach((week, index) => {
    if (multiWeek) content.push({ text: `Tuần ${index + 1}: ${dm(week[0]!.date)} – ${dm(week[week.length - 1]!.date)}`, italics: true, bold: true, margin: [20, index ? 8 : 0, 0, 3] });
    const headRow = [headCell('Phòng'), ...week.map((day) => headCell(`${WEEKDAY_FULL[isoWeekday(day.date)]}\n${dm(day.date)}${day.closed ? `\n(${day.closedName || 'nghỉ'})` : ''}`))];
    const body = rooms.length
      ? rooms.map((room) => [cell(room.code || room.name, { alignment: 'center', bold: false }), ...week.map((day) => cell(scheduleCellText(slotsByCell.get(`${room.id}|${day.date}`) ?? []), { alignment: 'center' }))])
      : [[cell('Chưa có ca khám trong kỳ', { colSpan: week.length + 1, alignment: 'center', italics: true }), ...week.map(() => ({}))]];
    content.push({ table: { headerRows: 1, dontBreakRows: true, widths: [40, ...week.map(() => '*')], body: [headRow, ...body] }, layout: tableLayout });
  });

  if (input.learning) {
    const learning = input.learning;
    content.push({ text: '2. Lịch học cán bộ nhân viên:', bold: true, margin: [20, 12, 0, 4] });
    chunks.forEach((week, index) => {
      const hasEntries = (date: string) => learning.departments.some((department) => learning.entries[`${department.id}:${date}`]?.length);
      const cols = week.filter((day) => isoWeekday(day.date) <= 5 || hasEntries(day.date));
      const departments = learning.departments.filter((department) => week.some((day) => learning.entries[`${department.id}:${day.date}`]?.length));
      if (multiWeek) content.push({ text: `Tuần ${index + 1}: ${dm(week[0]!.date)} – ${dm(week[week.length - 1]!.date)}`, italics: true, bold: true, margin: [20, index ? 8 : 0, 0, 3] });
      if (!cols.length) return;
      const head1 = [headCell('STT', { rowSpan: 2, margin: [0, 9, 0, 0] }), headCell('Đơn vị', { rowSpan: 2, margin: [0, 9, 0, 0] }), headCell('Lịch học của Bác sĩ, Điều dưỡng, Kỹ thuật y.....', { colSpan: cols.length }), ...cols.slice(1).map(() => ({})), headCell('Ghi chú', { rowSpan: 2, margin: [0, 9, 0, 0] })];
      const head2 = [{}, {}, ...cols.map((day) => headCell(`${WEEKDAY_FULL[isoWeekday(day.date)]}\n${dm(day.date)}`)), {}];
      const body = departments.length
        ? departments.map((department, row) => {
          return [
            cell(String(row + 1), { alignment: 'center' }),
            cell(department.shortName || department.name, { alignment: 'center' }),
            ...cols.map((day) => cell((learning.entries[`${department.id}:${day.date}`] ?? []).map(learnerText).join('\n'), { alignment: 'center' })),
            cell(''),
          ];
        })
        : [[cell('Không có cán bộ đăng ký lịch học trong tuần', { colSpan: cols.length + 3, alignment: 'center', italics: true }), ...Array.from({ length: cols.length + 2 }, () => ({}))]];
      content.push({ table: { headerRows: 2, dontBreakRows: true, widths: [30, 60, ...cols.map(() => '*'), 60], body: [head1, head2, ...body] }, layout: tableLayout });
    });
  }

  /* ---------------------------------------------------------------- phần cuối trang
   * Văn bản hành chính theo Nghị định 30/2020/NĐ-CP phải có: nơi nhận (bên trái) và
   * chữ ký người có thẩm quyền (bên phải). Bản in trước đây dừng ở bảng lịch nên thiếu cả hai —
   * khi trình ký phải viết tay bổ sung, sai quy cách.
   *
   * Dùng `stack` + `unbreakable` để khối này KHÔNG bị cắt hoặc tách sang trang khác khi bảng
   * dài nhiều trang — đây chính là lỗi "thiếu phần cuối trang" cần sửa.
   */
  content.push({
    unbreakable: true,
    margin: [20, 18, 0, 0],
    columns: [
      {
        width: '50%',
        stack: [
          { text: 'Nơi nhận:', bold: true, italics: true, fontSize: 10 },
          { text: '- Ban Giám đốc;', fontSize: 10, margin: [8, 1, 0, 0] },
          { text: '- Các khoa, phòng;', fontSize: 10, margin: [8, 0, 0, 0] },
          { text: '- Lưu: VT.', fontSize: 10, margin: [8, 0, 0, 0] },
        ],
      },
      {
        width: '50%',
        stack: [
          { text: (header.signerTitle || 'GIÁM ĐỐC').toUpperCase(), bold: true, alignment: 'center', fontSize: 12 },
          // Khoảng trống để ký và đóng dấu — chiều cao cố định để giữ chỗ như văn bản giấy.
          { text: '', margin: [0, 42, 0, 0] },
          ...(header.signerName ? [{ text: header.signerName, bold: true, alignment: 'center', fontSize: 12 }] : []),
        ],
      },
    ],
  });

  return {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [36, 28, 36, 30],
    defaultStyle: { font: 'TimesNewRoman', fontSize: 11, lineHeight: 1.05 },
    info: { title: `Danh sách bác sĩ khám bệnh ${dmy(period.startDate)} - ${dmy(period.endDate)}` },
    content,
  };
}

function fontSet(): Record<string, Record<string, Buffer>> {
  const pick = (variant: FontVariant) => fontRegistry.bytes(fontRegistry.resolve(DEFAULT_FONT_FAMILY, variant));
  return { TimesNewRoman: { normal: pick('regular'), bold: pick('bold'), italics: pick('italic'), bolditalics: pick('boldItalic') } };
}

export async function renderSchedulePrintPdf(input: SchedulePrintInput): Promise<Buffer> {
  const printer = new PdfPrinter(fontSet());
  const doc = printer.createPdfKitDocument(buildSchedulePrintDoc(input));
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
