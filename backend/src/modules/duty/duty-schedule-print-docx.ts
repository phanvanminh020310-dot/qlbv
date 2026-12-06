/**
 * Xuất bản “Danh sách bác sĩ ngồi khám bệnh” ra **Word (.docx)** — nội dung GIỐNG HỆT bản in PDF.
 *
 * NGUYÊN TẮC THIẾT KẾ: hai đầu ra không được phép lệch nhau.
 *   Vì vậy tệp này KHÔNG dựng lại bố cục từ dữ liệu thô, mà dùng lại đúng `SchedulePrintInput`
 *   mà bản PDF dùng. Nếu sau này ai sửa bố cục PDF, phần dữ liệu vào Word vẫn khớp; chỉ phần trình
 *   bày (bảng, font) là viết riêng vì Word không hiểu khái niệm của pdfmake.
 *
 * Vì sao cần bản Word: phòng hành chính thường phải sửa tên, thêm dòng “Nơi nhận” hoặc chỉnh
 * chức danh người ký trước khi trình lãnh đạo. PDF không sửa được — Word thì được.
 *
 * Bố cục theo Nghị định 30/2020/NĐ-CP về thể thức văn bản hành chính:
 *   quốc hiệu → tên đơn vị → số/ký hiệu + địa danh ngày tháng → tên văn bản → nội dung
 *   → “Nơi nhận” (trái) và chức danh người ký (phải).
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import {
  WEEKDAY_FULL,
  learnerText,
  scheduleCellText,
  weekChunks,
  type SchedulePrintInput,
} from './duty-schedule-print';
import { dateRange, isoWeekday } from './duty-rules';

const FONT = 'Times New Roman';
const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const dmy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

/** Đường kẻ mảnh cho ô bảng — Word mặc định kẻ đậm hơn bản in giấy. */
const thin = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const cellBorders = { top: thin, bottom: thin, left: thin, right: thin };

const text = (
  value: string,
  opts: { bold?: boolean; italics?: boolean; size?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; underline?: boolean } = {},
): TextRun =>
  new TextRun({
    text: value,
    bold: opts.bold,
    italics: opts.italics,
    underline: opts.underline ? {} : undefined,
    font: FONT,
    // docx dùng half-point: 11pt → 22
    size: (opts.size ?? 11) * 2,
  });

const para = (
  value: string,
  opts: Parameters<typeof text>[1] & { spacingAfter?: number; spacingBefore?: number; keepNext?: boolean } = {},
): Paragraph =>
  new Paragraph({
    alignment: opts.align,
    keepNext: opts.keepNext,
    spacing: { after: opts.spacingAfter ?? 0, before: opts.spacingBefore ?? 0 },
    children: [text(value, opts)],
  });

/** Một ô trong bảng. `span` để gộp cột (tương đương colSpan của pdfmake). */
const cell = (children: Paragraph[], opts: { span?: number; verticalAlign?: 'top' | 'center' | 'bottom' } = {}): TableCell =>
  new TableCell({
    children: children.length ? children : [new Paragraph({ children: [] })],
    columnSpan: opts.span,
    // Kiểu của docx cho ô bảng chỉ nhận top/center/bottom (khác VerticalAlign có thêm "both")
    verticalAlign: opts.verticalAlign ?? VerticalAlign.CENTER,
    borders: cellBorders,
    margins: { top: 40, bottom: 40, left: 60, right: 60 },
  });

/** Dòng tiêu đề bảng: mỗi dòng trong chuỗi thành một Paragraph (giữ xuống dòng như bản in). */
const headCell = (value: string, opts: { span?: number } = {}): TableCell =>
  cell(
    value.split('\n').map((line) => para(line, { bold: true, align: AlignmentType.CENTER, size: 10.5 })),
    { span: opts.span },
  );

/**
 * Dựng tài liệu Word từ CÙNG dữ liệu vào của bản PDF.
 * Trả về Buffer để controller gửi trực tiếp cho trình duyệt.
 */
export async function renderSchedulePrintDocx(input: SchedulePrintInput): Promise<Buffer> {
  const { period, header } = input;
  const days: SchedulePrintInput['days'] = input.days.length
    ? input.days
    : dateRange(period.startDate, period.endDate).map((date) => ({ date }));
  const chunks = weekChunks(days);
  const multiWeek = chunks.length > 1;

  // Gom lịch khám theo (phòng, ngày) — y hệt bản PDF để nội dung ô khớp nhau từng chữ.
  const slotsByCell = new Map<string, typeof input.slots>();
  for (const slot of input.slots) {
    const key = `${slot.roomId}|${slot.dutyDate}`;
    const list = slotsByCell.get(key);
    if (list) list.push(slot);
    else slotsByCell.set(key, [slot]);
  }
  const rooms = input.rooms.filter((room) => days.some((day) => slotsByCell.has(`${room.id}|${day.date}`)));
  const [y, m] = [period.startDate.slice(0, 4), period.startDate.slice(5, 7)];

  const children: Array<Paragraph | Table> = [];

  /* ---------------------------------------------------------------- phần đầu văn bản */
  // Hai cột: cơ quan chủ quản bên trái, quốc hiệu bên phải — dùng bảng 2 cột không viền.
  const noBorder = { top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE } };
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: noBorder,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              borders: noBorder,
              width: { size: 42, type: WidthType.PERCENTAGE },
              children: [
                ...(header.parentName ? [para(header.parentName.toUpperCase(), { align: AlignmentType.CENTER, size: 11 })] : []),
                para(header.hospitalName.toUpperCase(), { bold: true, align: AlignmentType.CENTER, underline: true, size: 11 }),
              ],
            }),
            new TableCell({
              borders: noBorder,
              width: { size: 58, type: WidthType.PERCENTAGE },
              children: [
                para('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { bold: true, align: AlignmentType.CENTER, size: 11 }),
                para('Độc lập - Tự do - Hạnh phúc', { bold: true, align: AlignmentType.CENTER, underline: true, size: 11 }),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              borders: noBorder,
              children: [para(`Số:          ${header.docNo}`, { align: AlignmentType.CENTER, size: 11, spacingBefore: 80 })],
            }),
            new TableCell({
              borders: noBorder,
              children: [para(`${header.place}, ngày        tháng ${m} năm ${y}`, { italics: true, align: AlignmentType.CENTER, size: 11, spacingBefore: 80 })],
            }),
          ],
        }),
      ],
    }),
  );

  children.push(
    para('DANH SÁCH', { bold: true, align: AlignmentType.CENTER, size: 13, spacingBefore: 120 }),
    para(header.title, { bold: true, align: AlignmentType.CENTER, size: 11 }),
    para(`(Từ ngày ${dmy(period.startDate)} đến ngày ${dmy(period.endDate)})`, { bold: true, italics: true, align: AlignmentType.CENTER, size: 11, spacingAfter: 120 }),
    para('1. Lịch Bác sĩ ngồi khám bệnh:', { bold: true, size: 11, spacingAfter: 60, keepNext: true }),
  );

  /* ---------------------------------------------------------------- 1. Lịch khám theo tuần */
  chunks.forEach((week, index) => {
    if (multiWeek) {
      children.push(
        para(`Tuần ${index + 1}: ${dm(week[0]!.date)} – ${dm(week[week.length - 1]!.date)}`, {
          italics: true, bold: true, size: 11, spacingBefore: 80, spacingAfter: 40, keepNext: true,
        }),
      );
    }
    const headRow = new TableRow({
      tableHeader: true, // lặp lại tiêu đề khi bảng sang trang — giống pdfmake headerRows
      children: [
        headCell('Phòng'),
        ...week.map((day) =>
          headCell(`${WEEKDAY_FULL[isoWeekday(day.date)]}\n${dm(day.date)}${day.closed ? `\n(${day.closedName || 'nghỉ'})` : ''}`),
        ),
      ],
    });
    const bodyRows = rooms.length
      ? rooms.map(
          (room) =>
            new TableRow({
              children: [
                cell([para(room.code || room.name, { align: AlignmentType.CENTER, size: 10.5 })]),
                ...week.map((day) => {
                  const content = scheduleCellText(slotsByCell.get(`${room.id}|${day.date}`) ?? []);
                  return cell(
                    content
                      ? content.split('\n').map((line) => para(line, { align: AlignmentType.CENTER, size: 10.5 }))
                      : [new Paragraph({ children: [] })],
                  );
                }),
              ],
            }),
        )
      : [
          new TableRow({
            children: [
              cell([para('Chưa có ca khám trong kỳ', { italics: true, align: AlignmentType.CENTER, size: 10.5 })], { span: week.length + 1 }),
              ...week.slice(1).map(() => cell([])),
            ],
          }),
        ];

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headRow, ...bodyRows],
      }),
    );
  });

  /* ---------------------------------------------------------------- 2. Lịch học cán bộ */
  if (input.learning) {
    const learning = input.learning;
    children.push(para('2. Lịch học cán bộ nhân viên:', { bold: true, size: 11, spacingBefore: 200, spacingAfter: 60, keepNext: true }));

    chunks.forEach((week, index) => {
      const hasEntries = (date: string) => learning.departments.some((department) => learning.entries[`${department.id}:${date}`]?.length);
      const cols = week.filter((day) => isoWeekday(day.date) <= 5 || hasEntries(day.date));
      const departments = learning.departments.filter((department) => week.some((day) => learning.entries[`${department.id}:${day.date}`]?.length));
      if (!cols.length) return;
      if (multiWeek) {
        children.push(
          para(`Tuần ${index + 1}: ${dm(week[0]!.date)} – ${dm(week[week.length - 1]!.date)}`, {
            italics: true, bold: true, size: 11, spacingBefore: 80, spacingAfter: 40, keepNext: true,
          }),
        );
      }
      const head1 = new TableRow({
        tableHeader: true,
        children: [
          headCell('STT'),
          headCell('Đơn vị'),
          headCell('Lịch học của Bác sĩ, Điều dưỡng, Kỹ thuật y.....', { span: cols.length }),
          ...cols.slice(1).map(() => cell([])),
          headCell('Ghi chú'),
        ],
      });
      const head2 = new TableRow({
        tableHeader: true,
        children: [cell([]), cell([]), ...cols.map((day) => headCell(`${WEEKDAY_FULL[isoWeekday(day.date)]}\n${dm(day.date)}`)), cell([])],
      });
      const body = departments.length
        ? departments.map(
            (department, row) =>
              new TableRow({
                children: [
                  cell([para(String(row + 1), { align: AlignmentType.CENTER, size: 10.5 })]),
                  cell([para(department.shortName || department.name, { align: AlignmentType.CENTER, size: 10.5 })]),
                  ...cols.map((day) => {
                    const list = learning.entries[`${department.id}:${day.date}`] ?? [];
                    const value = list.map(learnerText).join('\n');
                    return cell(value ? value.split('\n').map((line) => para(line, { align: AlignmentType.CENTER, size: 10.5 })) : [new Paragraph({ children: [] })]);
                  }),
                  cell([]),
                ],
              }),
          )
        : [
            new TableRow({
              children: [
                cell([para('Không có cán bộ đăng ký lịch học trong tuần', { italics: true, align: AlignmentType.CENTER, size: 10.5 })], { span: cols.length + 3 }),
                ...Array.from({ length: cols.length + 2 }, () => cell([])),
              ],
            }),
          ];
      children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [head1, head2, ...body] }));
    });
  }

  /* ---------------------------------------------------------------- phần cuối văn bản
   * Giữ trong CÙNG một bảng 2 cột không viền (thay vì hai khối rời) để Word không bao giờ
   * đẩy phần chữ ký sang trang khác khi bảng phía trên dài — đây là lỗi cần tránh.
   */
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: noBorder,
      rows: [
        new TableRow({
          // keepNext để Word cố giữ khối này liền mạch với nội dung cuối phía trên
          cantSplit: true,
          children: [
            new TableCell({
              borders: noBorder,
              width: { size: 50, type: WidthType.PERCENTAGE },
              children: [
                para('Nơi nhận:', { bold: true, italics: true, size: 10 }),
                para('- Ban Giám đốc;', { size: 10 }),
                para('- Các khoa, phòng;', { size: 10 }),
                para('- Lưu: VT.', { size: 10 }),
              ],
            }),
            new TableCell({
              borders: noBorder,
              width: { size: 50, type: WidthType.PERCENTAGE },
              children: [
                para((header.signerTitle || 'GIÁM ĐỐC').toUpperCase(), { bold: true, align: AlignmentType.CENTER, size: 12 }),
                // Chừa khoảng trống để ký và đóng dấu như văn bản giấy.
                new Paragraph({ children: [], spacing: { after: 800 } }),
                ...(header.signerName ? [para(header.signerName, { bold: true, align: AlignmentType.CENTER, size: 12 })] : []),
              ],
            }),
          ],
        }),
      ],
    }),
  );

  const doc = new Document({
    creator: header.hospitalName,
    title: `Danh sách bác sĩ khám bệnh ${dmy(period.startDate)} - ${dmy(period.endDate)}`,
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [
      {
        properties: {
          page: {
            // A4 ngang, lề theo bản in PDF (đơn vị twip: 1cm ≈ 567)
            size: { orientation: 'landscape', width: 16838, height: 11906 },
            margin: { top: 567, right: 680, bottom: 567, left: 680 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
