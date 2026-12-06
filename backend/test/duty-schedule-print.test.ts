import 'reflect-metadata';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { PDFDocument } from 'pdf-lib';
import { PERMISSIONS_KEY } from '../src/common/decorators';
import type { AccessContext } from '../src/common/types/access-context';
import { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { DutyController } from '../src/modules/duty/duty.controller';
import { buildSchedulePrintDoc, learnerText, renderSchedulePrintPdf, scheduleCellText, weekChunks, type SchedulePrintInput, type SchedulePrintSlot } from '../src/modules/duty/duty-schedule-print';
import { DutySchedulePrintService } from '../src/modules/duty/duty-schedule-print.service';
import type { DutyService } from '../src/modules/duty/duty.service';
import { StaffLearningService } from '../src/modules/staff-learning/staff-learning.service';

const migration = (file: string) => readFileSync(resolve(__dirname, '..', 'drizzle', file), 'utf8');
const slot = (shiftId: number, names: string[], extra: Partial<SchedulePrintSlot> = {}): SchedulePrintSlot => ({
  roomId: 1, dutyDate: '2026-11-23', shiftId, shiftCode: shiftId === 1 ? 'S' : 'C', start: shiftId === 1 ? 7 : 13,
  assignments: names.map((fullName, index) => ({ userId: index + 1, fullName })), ...extra,
});
const header = { parentName: 'CỤC HẬU CẦN - KỸ THUẬT QĐ34', hospitalName: 'BỆNH VIỆN QUÂN Y 4', docNo: '/DS-BV4', place: 'Thành phố Hồ Chí Minh', title: 'Bác sĩ ngồi khám bệnh tại khu vực phòng khám' };
const week = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];
const flat = (value: unknown): string => JSON.stringify(value);

test('ô Phòng × Ngày: cùng người cả ngày chỉ ghi tên; khác người theo ca ghi “S: … / C: …”; nhiều người cách dấu phẩy', () => {
  assert.equal(scheduleCellText([slot(1, ['Hà Thị Thanh Nhàn']), slot(2, ['Hà Thị Thanh Nhàn'])]), 'Hà Thị Thanh Nhàn');
  assert.equal(scheduleCellText([slot(2, ['Lê Hồng Nguyên']), slot(1, ['Đỗ Ngọc Châu'])]), 'S: Đỗ Ngọc Châu\nC: Lê Hồng Nguyên', 'sắp theo giờ bắt đầu ca');
  assert.equal(scheduleCellText([slot(1, ['Phạm Thái Hà', 'Trương Văn Nam']), slot(1, ['Phạm Thái Hà'], { shiftId: 1 })]), 'Phạm Thái Hà, Trương Văn Nam', 'nhiều vai trò cùng ca không lặp tên');
  assert.equal(scheduleCellText([slot(1, ['Đỗ Ngọc Châu']), slot(2, [])]), 'S: Đỗ Ngọc Châu', 'chỉ ca sáng có người → ghi rõ ca');
  assert.equal(scheduleCellText([slot(1, ['Mai Hữu Thọ'])]), 'Mai Hữu Thọ', 'ca hành chính duy nhất');
  assert.equal(scheduleCellText([slot(1, []), slot(2, [])]), '');
  assert.equal(scheduleCellText([]), '');
});

test('người trong ô lịch học: “Tên (ghi chú)”, không có ghi chú chỉ ghi tên', () => {
  assert.equal(learnerText({ fullName: 'Lê Duy Giáp', note: 'Học buổi sáng' }), 'Lê Duy Giáp (Học buổi sáng)');
  assert.equal(learnerText({ fullName: 'Trần Đức Thắng', note: '  Học cả ngày(  Trực Chợ Rẫy) ' }), 'Trần Đức Thắng (Học cả ngày( Trực Chợ Rẫy))');
  assert.equal(learnerText({ fullName: 'Ngô Thị Hà Giang', note: '' }), 'Ngô Thị Hà Giang');
  assert.equal(learnerText({ fullName: 'Ngô Thị Hà Giang', note: '   ' }), 'Ngô Thị Hà Giang');
});

test('chia kỳ theo tuần Thứ Hai → Chủ nhật', () => {
  assert.deepEqual(weekChunks(week.map((date) => ({ date }))).map((chunk) => chunk.length), [7]);
  const twoWeeks = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'].map((date) => ({ date }));
  assert.deepEqual(weekChunks(twoWeeks).map((chunk) => chunk.map((day) => day.date.slice(8))), [['27', '28', '29'], ['30', '01']]);
});

function sampleInput(learning: SchedulePrintInput['learning']): SchedulePrintInput {
  return {
    period: { startDate: week[0]!, endDate: week[6]! },
    rooms: [{ id: 1, code: 'P1', name: 'Phòng 1' }, { id: 2, code: 'P99', name: 'Phòng không có ca' }],
    days: week.map((date) => ({ date })),
    slots: [slot(1, ['Hà Thị Thanh Nhàn']), slot(1, ['Hà Thị Thanh Nhàn'], { dutyDate: '2026-11-29' })],
    learning,
    header,
  };
}

test('bố cục văn bản: quốc hiệu, đơn vị, số, tiêu đề, khoảng ngày, phần 1 lịch khám và phần 2 lịch học', () => {
  const doc = buildSchedulePrintDoc(sampleInput({
    departments: [{ id: 10, code: 'A1', name: 'Khoa A1', shortName: 'A1' }, { id: 11, code: 'B1', name: 'Khoa B1', shortName: 'B1' }, { id: 12, code: 'C1', name: 'Khoa C1', shortName: '' }],
    entries: {
      '10:2026-11-23': [{ userId: 1, fullName: 'Dương Thanh Minh', note: '' }],
      '12:2026-11-29': [{ userId: 2, fullName: 'Nguyễn Minh Thiện', note: 'chỉ học buổi sáng' }],
    },
  }));
  assert.equal(doc.pageOrientation, 'landscape');
  const text = flat(doc.content);
  for (const expected of ['CỤC HẬU CẦN - KỸ THUẬT QĐ34', 'BỆNH VIỆN QUÂN Y 4', 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'Độc lập - Tự do - Hạnh phúc', '/DS-BV4', 'Thành phố Hồ Chí Minh, ngày        tháng 11 năm 2026', 'DANH SÁCH', '(Từ ngày 23/11/2026 đến ngày 29/11/2026)', '1. Lịch Bác sĩ ngồi khám bệnh:', '2. Lịch học cán bộ nhân viên:', 'Lịch học của Bác sĩ, Điều dưỡng, Kỹ thuật y.....', 'Nguyễn Minh Thiện (chỉ học buổi sáng)']) {
    assert.ok(text.includes(expected), expected);
  }
  const tables = (doc.content as Array<{ table?: { body: Array<Array<{ text?: string }>> } }>).filter((item) => item.table);
  assert.equal(tables.length, 2);
  const [schedule, learning] = tables.map((item) => item.table!.body);
  assert.deepEqual(schedule![0]!.map((c) => c.text), ['Phòng', 'Thứ Hai\n23/11', 'Thứ Ba\n24/11', 'Thứ Tư\n25/11', 'Thứ Năm\n26/11', 'Thứ Sáu\n27/11', 'Thứ Bảy\n28/11', 'Chủ nhật\n29/11']);
  assert.equal(schedule!.length, 2, 'phòng không có ca trong kỳ không in');
  assert.deepEqual(schedule![1]!.map((c) => c.text), ['P1', 'Hà Thị Thanh Nhàn', '', '', '', '', '', 'Hà Thị Thanh Nhàn']);
  // Lịch học: Thứ Hai–Sáu, Chủ nhật hiện vì có người đăng ký, Thứ Bảy không; chỉ khoa có người học.
  assert.deepEqual(learning![1]!.filter((c) => c.text).map((c) => c.text), ['Thứ Hai\n23/11', 'Thứ Ba\n24/11', 'Thứ Tư\n25/11', 'Thứ Năm\n26/11', 'Thứ Sáu\n27/11', 'Chủ nhật\n29/11']);
  assert.deepEqual(learning!.slice(2).map((row) => [row[0]!.text, row[1]!.text]), [['1', 'A1'], ['2', 'Khoa C1']]);
  assert.equal(learning![3]![7]!.text, 'Nguyễn Minh Thiện (chỉ học buổi sáng)', 'ghi chú in trong ngoặc ngay trong ô ngày');
  assert.equal(learning![2]![2]!.text, 'Dương Thanh Minh', 'không có ghi chú thì chỉ ghi tên');
  assert.equal(learning![3]![8]!.text, '', 'ghi chú không còn lặp ở cột Ghi chú');
});

test('không có quyền xem lịch học → bản in bỏ hẳn phần 2; kỳ nhiều tuần in từng tuần', () => {
  const doc = buildSchedulePrintDoc(sampleInput(null));
  assert.equal(flat(doc.content).includes('Lịch học cán bộ'), false);
  const long = buildSchedulePrintDoc({ ...sampleInput({ departments: [], entries: {} }), period: { startDate: '2026-11-23', endDate: '2026-12-06' }, days: [] });
  const text = flat(long.content);
  assert.ok(text.includes('Tuần 1: 23/11 – 29/11') && text.includes('Tuần 2: 30/11 – 06/12'));
  assert.ok(text.includes('Không có cán bộ đăng ký lịch học trong tuần'));
});

test('dựng PDF thật bằng font Times New Roman (tương thích), nhiều phòng tự sang trang', async () => {
  const input = sampleInput(null);
  input.rooms = Array.from({ length: 40 }, (_, index) => ({ id: index + 1, code: `P${index + 1}`, name: '' }));
  input.slots = input.rooms.map((room) => slot(1, ['Bs. Nguyễn Hoàng Thiên Phú', "H'VA NI KBUÔR"], { roomId: room.id }));
  const pdf = await renderSchedulePrintPdf(input);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const loaded = await PDFDocument.load(pdf);
  assert.ok(loaded.getPageCount() >= 2);
  const { width, height } = loaded.getPage(0).getSize();
  assert.ok(width > height, 'A4 ngang');
});

test('API in lịch khám cần quyền xem lịch khám (duty.view)', () => {
  assert.deepEqual(Reflect.getMetadata(PERMISSIONS_KEY, DutyController.prototype.printPeriod), ['duty.view']);
});

test('lịch học trong bản in theo đúng phạm vi xem; tiêu đề lấy từ cấu hình, trống thì dùng mặc định', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  for (const file of ['0000_init_khoi_tao.sql', '0034_ma_nhan_vien_lien_thong.sql', '0041_lich_hoc_can_bo_nhan_vien.sql', '0042_vai_tro_dang_ky_lich_hoc_can_bo.sql', '0043_ghi_chu_lich_hoc_can_bo_nhan_vien.sql']) await pg.exec(migration(file));
  await pg.exec(`
    INSERT INTO departments (id, code, name, short_name, sort_order, active) VALUES (10, 'A1', 'Khoa A1', 'A1', 10, true), (11, 'B1', 'Khoa B1', 'B1', 20, true);
    INSERT INTO users (id, manv, username, password_hash, full_name, title, department_id, active) VALUES
      (1, 'NV01', 'nv001', 'hash', 'Nguyễn An', 'Bác sĩ', 10, true), (3, 'NV03', 'nv003', 'hash', 'Lê Chi', 'Kỹ thuật viên', 11, true);
    INSERT INTO staff_learning_registrations (department_id, user_id, study_date, note) VALUES
      (10, 1, DATE '2026-11-23', ''), (11, 3, DATE '2026-11-25', 'buổi chiều'), (11, 3, DATE '2026-12-01', '');
    INSERT INTO settings (key, value, "group", label) VALUES
      ('hospital.parentName', '""'::jsonb, 'hospital', 'Cơ quan cấp trên'),
      ('hospital.name', '"BỆNH VIỆN THỬ"'::jsonb, 'hospital', 'Tên'),
      ('print.dutyScheduleDocNo', '"/DS-KHTH"'::jsonb, 'print', 'Số');
  `);
  const db = drizzle(pg, { schema });
  const dbService = { db, transaction: db.transaction.bind(db) } as unknown as DbService;
  const learning = new StaffLearningService(dbService);
  const ctx = (departmentId: number, dataScope: 'DEPT' | 'ALL', permissions: string[]): AccessContext => ({
    id: 99, username: 'x', fullName: 'X', title: '', departmentId, departmentName: '', roles: [], permissions, dataScope, departmentIds: [departmentId], isSuperAdmin: false, sessionId: 's',
  });

  const all = await learning.printRange(ctx(10, 'ALL', ['duty.view', 'staff-learning.view']), '2026-11-23', '2026-11-29');
  assert.deepEqual(Object.keys(all!.entries).sort(), ['10:2026-11-23', '11:2026-11-25'], 'chỉ trong khoảng ngày của kỳ');
  assert.equal(all!.entries['11:2026-11-25']![0]!.note, 'buổi chiều');
  const deptOnly = await learning.printRange(ctx(10, 'DEPT', ['staff-learning.view']), '2026-11-23', '2026-11-29');
  assert.deepEqual(Object.keys(deptOnly!.entries), ['10:2026-11-23'], 'khoa chỉ thấy lịch học khoa mình');
  assert.equal(await learning.printRange(ctx(10, 'ALL', ['duty.view']), '2026-11-23', '2026-11-29'), null);

  const fakeDuty = { grid: async () => ({ period: { startDate: '2026-11-23', endDate: '2026-11-29' }, rooms: [], days: week.map((date) => ({ date, closed: false, closedName: '' })), slots: [] }) } as unknown as DutyService;
  const service = new DutySchedulePrintService(dbService, fakeDuty, learning);
  const input = await service.input(ctx(10, 'ALL', ['duty.view', 'staff-learning.view']), 1);
  assert.deepEqual(input.header, { parentName: 'CỤC HẬU CẦN - KỸ THUẬT QĐ34', hospitalName: 'BỆNH VIỆN THỬ', place: 'Thành phố Hồ Chí Minh', docNo: '/DS-KHTH', title: 'Bác sĩ ngồi khám bệnh tại khu vực phòng khám', signerTitle: 'GIÁM ĐỐC', signerName: '' });
  const out = await service.render(ctx(10, 'ALL', ['duty.view', 'staff-learning.view']), 1);
  assert.equal(out.fileName, 'danh-sach-bac-si-kham-2026-11-23_2026-11-29.pdf');
  assert.equal(out.buffer.subarray(0, 5).toString(), '%PDF-');
});
