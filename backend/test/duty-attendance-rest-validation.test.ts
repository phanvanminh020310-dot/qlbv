import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { AccessContext } from '../src/common/types/access-context';
import { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { DutyAttendanceService } from '../src/modules/duty-attendance/duty-attendance.service';

const actor: AccessContext = {
  id: 99, username: 'manager', fullName: 'Quản lý', title: '', departmentId: 10, departmentName: 'Khoa A',
  roles: ['NHAP_CHAM_CONG_TRUC_KHOA'], permissions: ['duty-attendance.view', 'duty-attendance.update'],
  dataScope: 'DEPT', departmentIds: [10], isSuperAdmin: false, sessionId: 'test',
};
const actorB: AccessContext = { ...actor, id: 98, username: 'manager-b', departmentId: 20, departmentName: 'Khoa B', departmentIds: [20] };

const MIGRATIONS = ['0005_them_danh_muc_chuc_danh.sql', '0025_bang_cham_cong_truc.sql', '0029_cau_hinh_bo_cuc_bang_cham_cong.sql', '0030_nhom_ky_hieu_cham_cong.sql', '0031_cong_thuc_nghiep_vu_cham_cong.sql', '0032_lich_nghi_le_nha_nuoc_theo_nam.sql', '0033_ngay_lam_bu_va_dieu_chinh_lich_le.sql', '0034_ma_nhan_vien_lien_thong.sql', '0035_lich_su_chuyen_khoa_cham_cong.sql', '0037_danh_muc_chuc_vu_va_thu_tu_cham_cong.sql', '0052_danh_muc_loai_nhan_vien.sql', '0039_ghi_chu_cham_cong_theo_ngay.sql', '0040_nhieu_ky_hieu_cham_cong_trong_ngay.sql', '0047_nhom_tieu_de_cot_cham_cong.sql', '0048_nghi_bu_truc_ngay_lien_sau.sql', '0063_duty_overtime_metrics.sql', '0064_doi_ten_lam_them_ngay_le.sql'];

async function fixture() {
  const pg = await PGlite.create();
  await pg.exec(readFileSync(resolve(__dirname, '..', 'drizzle', '0000_init_khoi_tao.sql'), 'utf8'));
  for (const file of MIGRATIONS) await pg.exec(readFileSync(resolve(__dirname, '..', 'drizzle', file), 'utf8'));
  await pg.exec(`
    INSERT INTO departments (id, code, name, active) VALUES (10, 'A', 'Khoa A', true), (20, 'B', 'Khoa B', true);
    INSERT INTO users (id, username, password_hash, full_name, department_id, active) VALUES
      (1, 'nv001', 'hash', 'Nhân viên Một', 20, true),
      (2, 'nv002', 'hash', 'Nhân viên Hai', 20, true),
      (98, 'manager-b', 'hash', 'Quản lý B', 20, true),
      (99, 'manager', 'hash', 'Quản lý', 10, true);
    -- Nhân viên 1 làm ở Khoa A đến hết tháng 2/2098 rồi chuyển sang Khoa B (01/03/2098).
    -- Nhân viên 2 chuyển từ Khoa A sang Khoa B giữa tháng, từ 16/03/2098.
    INSERT INTO duty_attendance_department_assignments (user_id, department_id, effective_from) VALUES
      (1, 10, DATE '1900-01-01'), (1, 20, DATE '2098-03-01'),
      (2, 10, DATE '1900-01-01'), (2, 20, DATE '2098-03-16');
  `);
  const db = drizzle(pg, { schema });
  return { pg, service: new DutyAttendanceService({ db, transaction: db.transaction.bind(db) } as unknown as DbService) };
}

async function withRestCodes(service: DutyAttendanceService) {
  await service.createCode({ code: 'NB', name: 'Nghỉ bù', group: 'OTHER', countValue: '1', calculationRole: 'REST', deductsWorkday: true, restSource: 'ANY_DUTY', sortOrder: 80, active: true });
  await service.createCode({ code: 'NB2', name: 'Nghỉ bù nửa ngày', group: 'OTHER', countValue: '0.5', calculationRole: 'REST', deductsWorkday: true, restSource: 'ANY_DUTY', sortOrder: 81, active: true });
}

test('trừ lần: Trực T2 + T4 → nghỉ bù T6 và T2 tuần sau được, nghỉ bù thứ ba bị chặn vì đã bằng số ca Trực; không lưu dở', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);

  // Trực thứ Hai 06/01 và thứ Tư 08/01; nghỉ bù thứ Sáu 10/01 (trừ ca 08/01) và thứ Hai 13/01 (trừ ca 06/01).
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', code: 'T' }, { userId: 1, workDate: '2098-01-08', code: 'T' }] });
  const before = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.deepEqual(before.restCredits['1']?.['2098-01-10'], { amount: 1, dutyDate: '2098-01-08', available: 2 }, 'giao diện biết nghỉ bù 10/01 trừ ca 08/01');
  assert.equal(before.restCredits['1']?.['2098-01-11'], undefined, 'Thứ Bảy không mở nghỉ bù');
  assert.equal(before.restExpiry, 'MONTH_BRIDGE');
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-10', code: 'NB' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-13', code: 'NB' }] });
  // Đã nghỉ bù bằng số ca Trực → chặn.
  await assert.rejects(
    service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-14', code: 'NB2' }] }),
    /Không thể nhập nghỉ bù ngày 14\/01\/2098 cho Nhân viên Một: đã nghỉ bù hết số ca Trực \(2 ca Trực trong hạn, đã nghỉ bù 2\)/,
  );
  // Tăng cường không phải ca Trực → không phát sinh nghỉ bù.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-15', code: 'TC' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-16', code: 'NB' }] }), /đã nghỉ bù hết số ca Trực/);
  // Chưa từng Trực → chặn với lý do riêng.
  await assert.rejects(
    service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-01-07', code: 'NB' }] }),
    /Không thể nhập nghỉ bù ngày 07\/01\/2098 cho Nhân viên Hai: trước ngày này không có ca Trực nào còn được nghỉ bù/,
  );
  // Ca Trực và nghỉ bù trong cùng một yêu cầu được xét theo trạng thái sau khi áp dụng; NB2 cũng dùng hết một ca Trực.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-01-20', codes: ['T'] }, { userId: 2, workDate: '2098-01-21', codes: ['NB2'] }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-01-22', codes: ['NB2'] }] }), /Nhân viên Hai: đã nghỉ bù hết số ca Trực \(1 ca Trực trong hạn, đã nghỉ bù 1\)/, 'nghỉ bù nửa ngày thì ca Trực đó coi như đã bù xong');
  // Mỗi ngày tối đa một ngày nghỉ bù, kể cả còn nhiều ca Trực chưa bù.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-01-27', code: 'T' }, { userId: 2, workDate: '2098-01-28', code: 'T' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-01-29', codes: ['NB', 'NB2'] }] }), /mỗi ngày chỉ nghỉ bù tối đa 1 \(chọn NB hoặc NB2, không nhập cả hai\)/);

  const board = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(board.entries['1:2098-01-14'], undefined, 'yêu cầu bị chặn không được lưu');
  assert.equal(board.entries['2:2098-01-07'], undefined);
  assert.equal(board.entries['2:2098-01-29'], undefined);
  assert.equal(board.rowValues['1']?.SYS_TRUC_NGAY_THUONG, 2);
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 2, 'NB 10/01 + NB 13/01');
  assert.equal(board.rowValues['1']?.SYS_TRUC_CHUA_NGHI_BU, 0);
  assert.equal(board.entries['2:2098-01-22'], undefined);
  assert.equal(board.rowValues['2']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0.5, 'NB2 21/01 tính 0,5 ngày');
  assert.equal(board.rowValues['2']?.SYS_TRUC_CHUA_NGHI_BU, 2, 'ca 27/01 và 28/01 chưa nghỉ bù');
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 0);
  assert.deepEqual(board.calculationWarnings, {});
  assert.deepEqual(board.restCredits['1'], { '2098-01-10': { amount: 1, dutyDate: '2098-01-08', available: 2 }, '2098-01-13': { amount: 1, dutyDate: '2098-01-06', available: 1 } }, 'hết ca Trực chưa bù → chỉ còn đổi NB ↔ NB2 ở ngày đã nghỉ bù');
  assert.deepEqual(board.restCredits['2']?.['2098-01-30'], { amount: 1, dutyDate: '2098-01-28', available: 2 });
  assert.deepEqual(board.dutyDates['1'], ['2098-01-06', '2098-01-08']);
});

test('bỏ/đổi ca Trực mà nghỉ bù đang trừ vào bị chặn (còn ca khác thì nghỉ bù chuyển sang ca đó); nhập nghỉ bù sớm hơn làm mất căn cứ của nghỉ bù sau cũng bị chặn', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await service.save(actor, { departmentId: 10, entries: [
    { userId: 1, workDate: '2098-01-06', code: 'T' },
    { userId: 1, workDate: '2098-01-07', code: 'NB' },
  ] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: [] }] }), /Không thể bỏ ca Trực ngày 06\/01\/2098 của Nhân viên Một: nghỉ bù ngày 07\/01\/2098 đang được trừ vào ca Trực này/);
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: ['TC'] }] }), /Không thể bỏ ca Trực/, 'đổi Trực thành Tăng cường cũng mất căn cứ nghỉ bù');
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-07', codes: [] }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: ['T', 'TC'] }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-07', code: 'NB' }] }), /trước ngày này không có ca Trực nào còn được nghỉ bù/, 'T ghép TC không cấp tín dụng nghỉ bù');
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: [] }] });

  // Trực 13/01 + 15/01, nghỉ bù 17/01 (trừ ca 15/01). Bỏ ca 15/01 được — nghỉ bù chuyển sang ca 13/01; bỏ tiếp ca 13/01 thì chặn.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-13', code: 'T' }, { userId: 1, workDate: '2098-01-15', code: 'T' }, { userId: 1, workDate: '2098-01-17', code: 'NB' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-15', codes: [] }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-13', codes: [] }] }), /Không thể bỏ ca Trực ngày 13\/01\/2098.*nghỉ bù ngày 17\/01\/2098/);
  // Nhập nghỉ bù 14/01 sẽ "lấy" ca 13/01 của nghỉ bù 17/01 → chặn, báo rõ.
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-14', code: 'NB' }] }), /Không thể nhập nghỉ bù ngày 14\/01\/2098 cho Nhân viên Một: ca Trực còn lại đã được trừ cho nghỉ bù ngày 17\/01\/2098/);
  // Chuyển nghỉ bù từ 17/01 sang 14/01 trong một lần lưu thì được.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-17', codes: [] }, { userId: 1, workDate: '2098-01-14', codes: ['NB'] }] });
  const board = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(board.entries['1:2098-01-06'], undefined);
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 0);
});

test('hạn nghỉ bù (mặc định): Trực cuối tháng → được bù bởi lần nghỉ bù đầu tiên tháng sau (ngày nào cũng được); quá hạn bị chặn; dữ liệu cũ sai vẫn cho sửa ô khác', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-10-31', code: 'T' }] }); // Thứ Năm
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-01', code: 'NB2' }] }); // Thứ Sáu = ngày làm việc đầu tiên
  // NB2 đã dùng hết ca Trực 31/10 → không còn ca nào để bù.
  await assert.rejects(
    service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-04', code: 'NB2' }] }),
    /Không thể nhập nghỉ bù ngày 04\/11\/2097 cho Nhân viên Một: trước ngày này không có ca Trực nào còn được nghỉ bù/,
  );
  // Nhân viên 2: Trực 31/10, lần nghỉ bù đầu tiên tháng 11 vào Thứ Tư 06/11 (không phải ngày đầu tháng) vẫn được.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-10-31', code: 'T' }] });
  const beforeFirst = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(beforeFirst.restCredits['2']?.['2097-11-06']?.dutyDate, '2097-10-31', 'giao diện mở NB cho mọi ngày làm việc tới lần nghỉ bù đầu tiên');
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-11-06', code: 'NB' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-11-04', code: 'NB' }] }), /ca Trực còn lại đã được trừ cho nghỉ bù ngày 06\/11\/2097/, 'nhập lần đầu sớm hơn sẽ lấy mất ca của 06/11');
  const november = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(november.rowValues['1']?.SYS_TRUC_NGAY_THUONG, 0);
  assert.equal(november.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0.5, 'nghỉ bù 01/11 dựa vào ca Trực ngày thường 31/10');
  assert.deepEqual(november.restCredits['1'], { '2097-11-01': { amount: 1, dutyDate: '2097-10-31', available: 1 } }, 'chỉ 01/11 còn đổi được (NB2 → NB), các ngày sau hết hạn');
  assert.equal(november.rowValues['2']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'NB 06/11 bù ca Trực 31/10');
  assert.deepEqual(november.dutyDates['1'], ['2097-10-31'], 'ngày Trực tháng trước có trong dữ liệu gửi giao diện');
  const october = await service.month(actor, { departmentId: 10, month: '2097-10' });
  assert.equal(october.rowValues['1']?.SYS_TRUC_CHUA_NGHI_BU, 0, 'tháng 10: ca Trực 31/10 đã bù xong bằng NB2');
  assert.equal(october.rowValues['2']?.SYS_TRUC_CHUA_NGHI_BU, 0);

  // Dữ liệu cũ có nghỉ bù không có ca Trực: vẫn hiển thị cảnh báo và cho sửa ô khác.
  await pg.exec(`INSERT INTO duty_attendance_entry_codes (department_id, user_id, work_date, code_id)
    SELECT 10, 1, DATE '2098-02-10', id FROM duty_attendance_codes WHERE code = 'NB'`);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-20', code: 'T' }] });
  const board = await service.month(actor, { departmentId: 10, month: '2098-02' });
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 1);
  assert.match(board.calculationWarnings['1']?.[0] ?? '', /10\/02\/2098: nghỉ bù nhưng trước đó không có ca Trực nào còn trong hạn/);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-10', codes: [] }] });
});

test('hạn nghỉ bù (mặc định): ca Trực cuối cùng của tháng không phải ngày cuối tháng vẫn được cầu sang lần nghỉ bù đầu tiên tháng sau', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  // Nhân viên 1: Trực Thứ Hai 28/10 là ca cuối cùng của tháng 10 (29–31/10 là ngày làm việc nhưng không có ca Trực)
  // → nghỉ bù Thứ Hai 04/11 được, trừ vào ca 28/10.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-10-28', code: 'T' }] });
  const november = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(november.restCredits['1']?.['2097-11-04']?.dutyDate, '2097-10-28', 'giao diện mở NB tháng 11 cho ca cuối cùng của tháng 10');
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-04', code: 'NB' }] });
  await assert.rejects(
    service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-05', code: 'NB' }] }),
    /Không thể nhập nghỉ bù ngày 05\/11\/2097 cho Nhân viên Một: trước ngày này không có ca Trực nào còn được nghỉ bù/,
    'ca 28/10 đã dùng ở lần đầu → lần sau hết hạn',
  );
  // Nhân viên 2: Trực 28/10 và 30/10 → 28/10 không phải ca cuối cùng, hết hạn khi sang tháng 11; chỉ 30/10 được cầu.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-10-28', code: 'T' }, { userId: 2, workDate: '2097-10-30', code: 'T' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-11-04', code: 'NB' }] });
  await assert.rejects(
    service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-11-05', code: 'NB' }] }),
    /Không thể nhập nghỉ bù ngày 05\/11\/2097 cho Nhân viên Hai: trước ngày này không có ca Trực nào còn được nghỉ bù/,
    'ca 28/10 không phải ca cuối cùng của tháng 10 → không được cầu',
  );
  const board = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(board.rowValues['2']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  const october = await service.month(actor, { departmentId: 10, month: '2097-10' });
  assert.equal(october.rowValues['1']?.SYS_TRUC_CHUA_NGHI_BU, 0, 'ca 28/10 đã bù xong ở tháng 11');
  assert.equal(october.rowValues['2']?.SYS_TRUC_CHUA_NGHI_BU, 1, 'ca 28/10 hết hạn chưa bù; ca 30/10 đã bù ở tháng 11');
});

test('cầu nối tháng theo lần nhập đầu tiên: NB đầu tháng bù ca tháng cũ; nếu nhập Trực trước thì ca tháng cũ hết hạn, không cộng dồn', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  // (a) Nhân viên 1: ca cuối tháng 10 là Trực Thứ Sáu 31/10; lần nhập đầu tiên của tháng 11 là nghỉ bù 04/11 → bù ca 31/10.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-10-31', code: 'T' }] });
  const nov = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(nov.restCredits['1']?.['2097-11-04']?.dutyDate, '2097-10-31');
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-04', code: 'NB' }] });
  const novAfter = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(novAfter.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal((await service.month(actor, { departmentId: 10, month: '2097-10' })).rowValues['1']?.SYS_TRUC_CHUA_NGHI_BU, 0, 'ca 31/10 đã bù ở tháng 11');

  // (b) Nhân viên 2: ca cuối tháng 10 là Trực 30/10; tháng 11 nhập TRỰC 03/11 trước → ca 30/10 hết hạn (không cộng dồn
  // thành 2 ca). Nghỉ bù 04/11 trừ ca 03/11; nghỉ bù 05/11 bị chặn vì chỉ còn 1 ca tháng 11.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-10-30', code: 'T' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-11-03', code: 'T' }] });
  const novDutyFirst = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(novDutyFirst.restCredits['2']?.['2097-11-04']?.dutyDate, '2097-11-03', 'chỉ tính ca Trực tháng 11');
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-11-04', code: 'NB' }] });
  await assert.rejects(
    service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2097-11-05', code: 'NB' }] }),
    /Không thể nhập nghỉ bù ngày 05\/11\/2097 cho Nhân viên Hai/,
    'không cộng dồn 1 ca tháng 10 + 1 ca tháng 11',
  );
  const board = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(board.rowValues['2']?.SYS_NGHI_BU_TRUC_NGAY_NGHI, 1, 'Trực 03/11 là Chủ nhật → nghỉ bù trực ngày nghỉ');
  assert.equal(board.rowValues['2']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0);
  assert.equal(board.rowValues['2']?.SYS_NGHI_BU_CHUA_GAN, 0, 'nb 05/11 bị chặn, không lưu');
  const october2 = await service.month(actor, { departmentId: 10, month: '2097-10' });
  assert.equal(october2.rowValues['2']?.SYS_TRUC_CHUA_NGHI_BU, 1, 'ca 30/10 hết hạn, chưa bù');
});

test('hạn nghỉ bù theo cấu hình: "đến hết tháng sau" và "không giới hạn"', async (t) => {
  const { pg, service: base } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(base);
  let policy = 'NEXT_MONTH';
  const db = (base as unknown as { db: DbService }).db;
  const service = new DutyAttendanceService(db, { get: async (key: string, fallback: unknown) => key === 'dutyAttendance.restExpiry' ? policy : fallback } as never);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-10-29', code: 'T' }, { userId: 1, workDate: '2097-10-30', code: 'T' }] }); // Thứ Ba, Thứ Tư
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-04', code: 'NB2' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-28', code: 'NB2' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-29', code: 'T' }] }); // Thứ Sáu
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-02', code: 'NB' }] }), /ca Trực được bù đến hết tháng sau/);
  const november = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(november.restExpiry, 'NEXT_MONTH');
  assert.equal(november.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  policy = 'NONE';
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-02', code: 'NB' }] });
  const january = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(january.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'nghỉ bù 02/01/2098 trừ ca Trực 29/11/2097');
  assert.deepEqual(Object.keys(january.restCredits['1'] ?? {}), ['2098-01-02'], 'không còn ca chưa bù: chỉ ngày đã nghỉ bù còn đổi được');
});

test('nghỉ bù không nhập vào ngày nghỉ: Trực Thứ Bảy → Chủ nhật, Trực Thứ Sáu → Thứ Bảy, Trực trước ngày lễ đều bị chặn; ngày làm bù thì được', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await pg.exec(`
    INSERT INTO duty_attendance_holidays (holiday_date, name) VALUES (DATE '2098-02-11', 'Lễ thử nghiệm');
    INSERT INTO duty_attendance_workday_overrides (work_date, name) VALUES (DATE '2098-02-15', 'Làm bù thử nghiệm');
  `);
  // Trực Thứ Bảy 04/01 → Chủ nhật 05/01 là ngày nghỉ.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-04', code: 'T' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-05', code: 'NB' }] }), /Không thể nhập nghỉ bù ngày 05\/01\/2098 cho Nhân viên Một: ngày này là Chủ nhật \(ngày nghỉ\) — nghỉ bù trực chỉ nhập vào ngày làm việc/);
  // Trực Thứ Sáu 03/01 → Thứ Bảy 04/01 cũng là ngày nghỉ.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-03', code: 'T' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-04', codes: ['T', 'NB2'] }] }), /ngày này là Thứ Bảy \(ngày nghỉ\)/);
  // Trực Thứ Hai 10/02 → Thứ Ba 11/02 là ngày lễ.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-10', code: 'T' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-11', code: 'NB2' }] }), /ngày này là ngày lễ \(Lễ thử nghiệm\)/);
  // Thêm Trực và nghỉ bù vào ngày lễ trong cùng một lần lưu cũng bị chặn.
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-02-10', code: 'T' }, { userId: 2, workDate: '2098-02-11', code: 'NB' }] }), /ngày lễ/);
  // Thứ Bảy 15/02 là ngày làm bù (ngày làm việc) → Trực Thứ Sáu 14/02 được nghỉ bù, tính ngày thường.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-14', code: 'T' }, { userId: 1, workDate: '2098-02-15', code: 'NB' }] });
  // Trực ngày nghỉ/lễ vẫn nhập bình thường.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-11', code: 'T' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-12', code: 'NB' }] }); // Thứ Tư sau Trực ngày lễ

  const january = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(january.entries['1:2098-01-05'], undefined, 'yêu cầu bị chặn không được lưu');
  assert.deepEqual(january.calculationWarnings, {});
  const february = await service.month(actor, { departmentId: 10, month: '2098-02' });
  assert.equal(february.entries['1:2098-02-11']?.codes?.includes('NB2') ?? false, false);
  assert.equal(february.entries['2:2098-02-10'], undefined, 'không lưu dở một phần');
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'nghỉ bù vào ngày làm bù 15/02');
  // Lần nhập ghép đầu tiên của tháng 2 là ca TRỰC 10/02 → ca Trực cuối cùng của tháng 1 (04/01) hết hạn, không cộng dồn:
  // nghỉ bù 12/02 trừ ca Trực ngày lễ 11/02 (ca gần nhất còn chưa bù của tháng 2).
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_NGHI, 0, 'ca Trực 04/01 (tháng 1) đã hết hạn khi tháng 2 mở đầu bằng ca Trực');
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_LE, 1, 'nghỉ bù 12/02 trừ ca Trực ngày lễ 11/02');
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 0);
  assert.equal(february.dates.find((day) => day.date === '2098-02-11')?.isRest, true, 'giao diện biết ngày lễ để ẩn nghỉ bù');
  assert.equal(february.dates.find((day) => day.date === '2098-02-15')?.isRest, false, 'ngày làm bù vẫn cho nhập nghỉ bù');

  // Dữ liệu cũ đã có nghỉ bù vào Chủ nhật: hiện cảnh báo, không tính vào nghỉ bù trực, sửa ô khác vẫn được.
  await pg.exec(`INSERT INTO duty_attendance_entry_codes (department_id, user_id, work_date, code_id)
    SELECT 10, 1, DATE '2098-01-05', id FROM duty_attendance_codes WHERE code = 'NB'`);
  const legacy = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(legacy.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_NGHI, 0);
  assert.equal(legacy.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 1);
  assert.match(legacy.calculationWarnings['1']?.[0] ?? '', /05\/01\/2098: nghỉ bù vào ngày nghỉ cuối tuần — nghỉ bù trực chỉ nhập vào ngày làm việc/);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-20', code: 'T' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-05', codes: [] }] });
});

test('chuyển khoa: Trực ở khoa cũ ngày cuối → nghỉ bù ở khoa mới ngày đầu; Ngày công mỗi khoa chỉ tính phần ngày của mình', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  // Nhân viên 2 thuộc Khoa A đến hết 15/03 (Thứ Bảy), sang Khoa B từ 16/03 (Chủ nhật — khai báo là ngày làm bù
  // để nghỉ bù hợp lệ; nếu không, Chủ nhật là ngày nghỉ và không được nghỉ bù).
  await pg.exec(`INSERT INTO duty_attendance_workday_overrides (work_date, name) VALUES (DATE '2098-03-16', 'Làm bù')`);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-15', code: 'T' }] });
  await service.save(actorB, { departmentId: 20, entries: [{ userId: 2, workDate: '2098-03-16', code: 'NB' }] });
  await assert.rejects(service.save(actorB, { departmentId: 20, entries: [{ userId: 2, workDate: '2098-03-17', code: 'NB' }] }), /đã nghỉ bù hết số ca Trực/);
  // Khoa A không thể bỏ ca Trực mà nghỉ bù ở Khoa B đang dựa vào.
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-15', codes: [] }] }), /Không thể bỏ ca Trực/);
  // Nhân viên 1: Trực Thứ Sáu 28/02 ở Khoa A, sang Khoa B ngày Thứ Bảy 01/03 — ngày nghỉ nên không nghỉ bù.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-28', code: 'T' }] });
  await assert.rejects(service.save(actorB, { departmentId: 20, entries: [{ userId: 1, workDate: '2098-03-01', code: 'NB' }] }), /Thứ Bảy \(ngày nghỉ\)/);

  const boardB = await service.month(actorB, { departmentId: 20, month: '2098-03' });
  assert.equal(boardB.rowValues['2']?.SYS_TRUC_NGAY_NGHI, 0, 'số liệu tháng của Khoa B không cộng ca ở Khoa A');
  assert.equal(boardB.rowValues['2']?.SYS_NGHI_BU_TRUC_NGAY_NGHI, 1, 'nghỉ bù ở Khoa B dựa vào ca Trực Thứ Bảy ở Khoa A');
  // Nhân viên 2 chuyển khoa từ 16/03: Khoa A tính 10 ngày làm việc (01–15/03), Khoa B 11 ngày + 1 ngày làm bù (16–31/03) trừ 1 nghỉ bù.
  const marchA = await service.month(actor, { departmentId: 10, month: '2098-03' });
  assert.equal(marchA.rowValues['2']?.SYS_NGAY_CONG, 10);
  assert.equal(marchA.rowValues['2']?.NGAY_CONG, 10, 'cột Ngày công mặc định dùng biến đã sửa');
  assert.equal(marchA.rowValues['2']?.SYS_TRUC_NGAY_NGHI, 1);
  assert.equal(marchA.memberDays['2']?.length, 15);
  assert.equal(boardB.rowValues['2']?.SYS_NGAY_CONG, 11, '11 ngày làm việc 16–31/03 + Chủ nhật làm bù, trừ 1 ngày nghỉ bù');
  assert.equal(boardB.memberDays['2']?.[0], '2098-03-16');
  // Nhân viên 1 thuộc Khoa B cả tháng 3 → 21 ngày làm việc + 1 ngày làm bù, không có memberDays.
  assert.equal(boardB.rowValues['1']?.SYS_NGAY_CONG, 22);
  assert.equal(boardB.memberDays['1'], undefined);
});

test('nhập tự do: Trực T6 → nghỉ bù Thứ Hai; Trực T7 + CN → nghỉ bù Thứ Ba/Thứ Tư tuần sau đều được; ngày lễ không nhập được', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await pg.exec(`INSERT INTO duty_attendance_holidays (holiday_date, name) VALUES (DATE '2098-03-04', 'Lễ A'), (DATE '2098-03-05', 'Lễ A'), (DATE '2098-03-06', 'Lễ A');`);

  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-07', code: 'T' }] }); // Thứ Sáu
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-10', code: 'NB' }] }); // Thứ Hai
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-10', codes: ['NB', 'NB2'] }] }), /mỗi ngày chỉ nghỉ bù tối đa 1/);
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-07', codes: [] }] }), /Không thể bỏ ca Trực ngày 07\/02\/2098 của Nhân viên Một: nghỉ bù ngày 10\/02\/2098 đang được trừ vào ca Trực này/);

  // Trực Thứ Bảy 15/02 + Chủ nhật 16/02 → nghỉ bù Thứ Ba 18/02 (trừ ca CN), NB2 Thứ Tư 19/02 (dùng hết ca T7).
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-15', code: 'T' }, { userId: 1, workDate: '2098-02-16', code: 'T' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-18', code: 'NB' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-19', code: 'NB2' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-20', code: 'NB2' }] }), /đã nghỉ bù hết số ca Trực \(3 ca Trực trong hạn, đã nghỉ bù 3\)/);
  // Nghỉ bù vào Chủ nhật vẫn bị chặn.
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-23', code: 'NB' }] }), /23\/02\/2098 .*Chủ nhật \(ngày nghỉ\)/);

  // Trực Thứ Hai 03/03, lễ 04–06/03 → không nhập vào ngày lễ; Thứ Sáu 07/03 được; hết ca thì Thứ Ba 11/03 bị chặn.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-03', code: 'T' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-05', code: 'NB' }] }), /ngày lễ \(Lễ A\)/);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-07', code: 'NB' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-11', code: 'NB2' }] }), /đã nghỉ bù hết số ca Trực/);

  const february = await service.month(actor, { departmentId: 10, month: '2098-02' });
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'NB 10/02 bù Trực Thứ Sáu 07/02');
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_NGHI, 1.5, 'NB 18/02 bù CN 16/02, NB2 19/02 bù T7 15/02');
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 0);
  assert.equal(february.rowValues['1']?.SYS_TRUC_CHUA_NGHI_BU, 0);
  assert.deepEqual(february.calculationWarnings, {});
  assert.equal('restDutyDates' in (february.dates[0] ?? {}), false, 'bỏ cửa sổ ngày cũ');
  const march = await service.month(actor, { departmentId: 10, month: '2098-03' });
  assert.equal(march.rowValues['2']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'NB 07/03 bù Trực Thứ Hai 03/03');
  assert.equal(march.rowValues['2']?.SYS_NGHI_BU_CHUA_GAN, 0);
});
test('dữ liệu cũ: nghỉ bù Thứ Hai sau Trực Thứ Sáu trước đây bị cảnh báo nay được tính; nghỉ bù cũ đúng quy tắc ngày liền sau giữ nguyên phân loại', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await pg.exec(`INSERT INTO duty_attendance_entry_codes (department_id, user_id, work_date, code_id)
    SELECT 10, 1, v.d::date, c.id FROM duty_attendance_codes c, (VALUES ('2098-02-07'), ('2098-02-11'), ('2098-02-12')) AS v(d) WHERE c.code = 'T';
    INSERT INTO duty_attendance_entry_codes (department_id, user_id, work_date, code_id)
    SELECT 10, 1, v.d::date, c.id FROM duty_attendance_codes c, (VALUES ('2098-02-10'), ('2098-02-13')) AS v(d) WHERE c.code = 'NB';
    INSERT INTO duty_attendance_holidays (holiday_date, name) VALUES (DATE '2098-02-12', 'Lễ B');`);
  const board = await service.month(actor, { departmentId: 10, month: '2098-02' });
  // 13/02 (Thứ Năm) nhận bù cho Trực lễ 12/02 và Trực 11/02 → ưu tiên ngày gần nhất (lễ) đúng như quy tắc cũ.
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_LE, 1);
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'NB 10/02 bù Trực Thứ Sáu 07/02');
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 0);
  assert.equal(board.rowValues['1']?.SYS_TRUC_CHUA_NGHI_BU, 1, 'ca Trực 11/02 chưa nghỉ bù');
  assert.deepEqual(board.calculationWarnings, {});
});

test('migration 0064: cột mặc định Làm theo ngày lễ đổi mã/tên/công thức sang Làm thêm ngày lễ, công thức cũ được đổi tên biến', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  const layout = await service.layout();
  const column = layout.columns.find((item) => item.key === 'LAM_THEM_NGAY_LE');
  assert.ok(column, 'cột LAM_THEM_NGAY_LE tồn tại sau migration');
  assert.equal(column.name, 'Làm thêm ngày lễ');
  assert.equal(column.formula, '[SYS_LAM_THEM_NGAY_LE]');
  assert.equal(layout.columns.some((item) => item.key === 'LAM_THEO_NGAY_LE'), false);
  assert.equal(layout.columns.some((item) => item.formula.includes('SYS_LAM_THEO_NGAY_LE')), false, 'không còn công thức cột tham chiếu tên cũ');
  // Chạy lại migration không lỗi và không đổi thêm (idempotent).
  await pg.exec(readFileSync(resolve(__dirname, '..', 'drizzle', '0064_doi_ten_lam_them_ngay_le.sql'), 'utf8'));
  const again = await service.layout();
  assert.equal(again.columns.find((item) => item.key === 'LAM_THEM_NGAY_LE')?.formula, '[SYS_LAM_THEM_NGAY_LE]');
});

test('quy tắc cũ giữ nguyên: hôm sau đã NB2 thì thêm HN2 cạnh T bị chặn, bỏ NB2 trước mới thêm được (chủ dự án chốt 25/12/2026)', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await service.createCode({ code: 'HN2', name: 'Học ngắn hạn nửa ngày', group: 'OTHER', countValue: '0.5', calculationRole: 'NONE', deductsWorkday: true, restSource: 'ANY_DUTY', sortOrder: 82, active: true });
  // Chủ nhật 05/01/2098 Trực, Thứ Hai 06/01 NB2 trừ ca Trực đó (đúng tình huống 13–14/12/2026).
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-05', codes: ['T'] }, { userId: 1, workDate: '2098-01-06', codes: ['NB2'] }] });
  // Thêm HN2 cạnh T trong khi NB2 hôm sau còn đó: bị chặn như trước bản sửa HN2.
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-05', codes: ['T', 'HN2'] }] }), /nghỉ bù/);
  // Bỏ NB2 ngày hôm sau trước thì thêm HN2 cạnh T lưu được.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: [] }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-05', codes: ['T', 'HN2'] }] });
  const board = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.deepEqual(board.entries['1:2098-01-05']?.codes, ['T', 'HN2']);
});
