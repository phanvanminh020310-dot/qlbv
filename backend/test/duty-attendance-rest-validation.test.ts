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

const MIGRATIONS = ['0005_them_danh_muc_chuc_danh.sql', '0025_bang_cham_cong_truc.sql', '0029_cau_hinh_bo_cuc_bang_cham_cong.sql', '0030_nhom_ky_hieu_cham_cong.sql', '0031_cong_thuc_nghiep_vu_cham_cong.sql', '0032_lich_nghi_le_nha_nuoc_theo_nam.sql', '0033_ngay_lam_bu_va_dieu_chinh_lich_le.sql', '0034_ma_nhan_vien_lien_thong.sql', '0035_lich_su_chuyen_khoa_cham_cong.sql', '0037_danh_muc_chuc_vu_va_thu_tu_cham_cong.sql', '0039_ghi_chu_cham_cong_theo_ngay.sql', '0040_nhieu_ky_hieu_cham_cong_trong_ngay.sql', '0047_nhom_tieu_de_cot_cham_cong.sql', '0048_nghi_bu_truc_ngay_lien_sau.sql'];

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

test('nghỉ bù chỉ nhập được ngay ngày liền sau ca Trực; để sang ngày thứ hai bị chặn và không lưu dở', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);

  // Trực thứ Hai 06/01 → nghỉ bù thứ Ba 07/01 hợp lệ.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', code: 'T' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-07', code: 'NB' }] });
  // Để sang thứ Tư 08/01 → chặn.
  await assert.rejects(
    service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-08', code: 'NB' }] }),
    /Không thể nhập nghỉ bù ngày 08\/01\/2098 cho Nhân viên Một: nghỉ bù trực chỉ được nhập vào ngày làm việc đầu tiên sau ca Trực, nhưng ngày 07\/01\/2098 không có ca Trực/,
  );
  // Tăng cường không phải ca Trực → không được nghỉ bù.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-14', code: 'TC' }] }); // Thứ Ba
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-15', code: 'NB2' }] }), /chỉ được nhập vào ngày làm việc đầu tiên sau ca Trực/);
  // Nghỉ bù vượt số ca Trực ngày trước (NB + NB2 = 1,5 > 1) cũng bị chặn.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-12', code: 'T' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-13', codes: ['NB', 'NB2'] }] }), /nghỉ bù 1,5 vượt số ca Trực ngày 12\/01\/2098 \(1\)/);
  // Ca Trực và nghỉ bù trong cùng một yêu cầu được xét theo trạng thái sau khi áp dụng.
  await service.save(actor, { departmentId: 10, entries: [
    { userId: 1, workDate: '2098-01-20', codes: ['T'] },
    { userId: 1, workDate: '2098-01-21', codes: ['NB2'] },
  ] });

  const board = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(board.entries['1:2098-01-08'], undefined, 'yêu cầu bị chặn không được lưu');
  assert.equal(board.entries['1:2098-01-13'], undefined);
  assert.equal(board.rowValues['1']?.SYS_TRUC_NGAY_THUONG, 2, 'Trực thứ Hai 06/01 và thứ Ba 20/01');
  assert.equal(board.rowValues['1']?.SYS_TRUC_NGAY_NGHI, 1, 'Trực Chủ nhật 12/01');
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1.5, 'NB 07/01 + NB2 21/01');
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 0);
  assert.deepEqual(board.calculationWarnings, {});
  assert.deepEqual(board.dutyDates['1'], ['2098-01-06', '2098-01-12', '2098-01-20'], 'giao diện biết ngày nào có Trực để mở nghỉ bù');
});

test('bỏ/đổi ca Trực khi ngày hôm sau đã nghỉ bù bị chặn; bỏ nghỉ bù trước thì được', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await service.save(actor, { departmentId: 10, entries: [
    { userId: 1, workDate: '2098-01-06', code: 'T' },
    { userId: 1, workDate: '2098-01-07', code: 'NB' },
  ] });

  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: [] }] }), /Không thể bỏ ca Trực ngày 06\/01\/2098 của Nhân viên Một: ngày 07\/01\/2098 đã nhập nghỉ bù/);
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: ['TC'] }] }), /Không thể bỏ ca Trực/, 'đổi Trực thành Tăng cường cũng mất căn cứ nghỉ bù');
  // Giữ T và thêm ký hiệu khác không ảnh hưởng.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: ['T', 'TC'] }] });

  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-07', codes: [] }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-06', codes: [] }] });
  const board = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(board.entries['1:2098-01-06'], undefined);
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0);
});

test('qua tháng: Trực ngày cuối tháng → nghỉ bù ngày 1 tháng sau; dữ liệu cũ sai vẫn cho sửa ô khác', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-10-31', code: 'T' }] }); // Thứ Năm
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2097-11-01', code: 'NB2' }] }); // Thứ Sáu
  const november = await service.month(actor, { departmentId: 10, month: '2097-11' });
  assert.equal(november.rowValues['1']?.SYS_TRUC_NGAY_THUONG, 0);
  assert.equal(november.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0.5, 'nghỉ bù 01/11 dựa vào ca Trực ngày thường 31/10');
  assert.deepEqual(november.dutyDates['1'], ['2097-10-31'], 'ngày Trực cuối tháng trước có trong dữ liệu gửi giao diện');

  // Dữ liệu cũ (trước quy tắc mới) có nghỉ bù sai ngày: vẫn hiển thị cảnh báo và cho sửa ô khác.
  await pg.exec(`INSERT INTO duty_attendance_entry_codes (department_id, user_id, work_date, code_id)
    SELECT 10, 1, DATE '2098-02-10', id FROM duty_attendance_codes WHERE code = 'NB'`);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-20', code: 'T' }] });
  const board = await service.month(actor, { departmentId: 10, month: '2098-02' });
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 1);
  assert.match(board.calculationWarnings['1']?.[0] ?? '', /10\/02\/2098: nghỉ bù nhưng từ 07\/02\/2098 đến 09\/02\/2098 không có ca Trực/);
  // Bỏ nghỉ bù sai luôn được phép.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-10', codes: [] }] });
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
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_LE, 1, 'nghỉ bù 12/02 sau Trực ngày lễ 11/02');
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
  await assert.rejects(service.save(actorB, { departmentId: 20, entries: [{ userId: 2, workDate: '2098-03-17', code: 'NB' }] }), /chỉ được nhập vào ngày làm việc đầu tiên sau ca Trực/);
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

test('nới điều kiện: Trực T6/T7/CN → nghỉ bù Thứ Hai tuần sau, sang Thứ Ba là quá hạn; chuỗi ngày lễ dời ngày nghỉ bù sang ngày làm việc kế tiếp', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  // Thứ Ba–Thứ Năm 04–06/03/2098 là lễ liên tiếp.
  await pg.exec(`INSERT INTO duty_attendance_holidays (holiday_date, name) VALUES (DATE '2098-03-04', 'Lễ A'), (DATE '2098-03-05', 'Lễ A'), (DATE '2098-03-06', 'Lễ A');`);

  // Trực Thứ Sáu 07/02 → nghỉ bù Thứ Hai 10/02 hợp lệ (trước đây bị chặn).
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-07', code: 'T' }] });
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-10', code: 'NB' }] });
  // Đã bù 1 ca nên không nhận thêm NB2 cùng ngày.
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-10', codes: ['NB', 'NB2'] }] }), /nghỉ bù 1,5 vượt số ca Trực ngày 07\/02\/2098 \(1\)/);
  // Bỏ ca Trực Thứ Sáu khi Thứ Hai đã nghỉ bù → chặn.
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-07', codes: [] }] }), /Không thể bỏ ca Trực ngày 07\/02\/2098 của Nhân viên Một: ngày 10\/02\/2098 đã nhập nghỉ bù/);

  // Trực Thứ Bảy 15/02 + Chủ nhật 16/02 → Thứ Hai 17/02 được nhập nghỉ bù MỘT lần (không cộng dồn 2 ca); sang Thứ Ba 18/02 là quá hạn.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-15', code: 'T' }, { userId: 1, workDate: '2098-02-16', code: 'T' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-18', code: 'NB' }] }), /nghỉ bù trực chỉ được nhập vào ngày làm việc đầu tiên sau ca Trực, nhưng ngày 17\/02\/2098 không có ca Trực/);
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-17', codes: ['NB', 'NB2'] }] }), /vượt mức được bù \(1\)\. Các ca Trực ngày 15\/02\/2098, 16\/02\/2098 chỉ cho phép nhập nghỉ bù vào ngày 17\/02\/2098 một lần \(chọn NB hoặc NB2\), không cộng dồn/);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-17', codes: ['NB2'] }] });
  // Bỏ một trong hai ca Trực vẫn được vì ca còn lại vẫn là căn cứ nghỉ bù.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-15', codes: [] }] });
  // Nghỉ bù vào chính Chủ nhật vẫn bị chặn, báo ngày được phép.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-21', code: 'T' }] }); // Thứ Sáu
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-23', code: 'NB' }] }), /23\/02\/2098 .*Chủ nhật \(ngày nghỉ\).*ở đây là ngày 24\/02\/2098/);

  // Trực Thứ Hai 03/03, lễ 04–06/03 → nghỉ bù Thứ Sáu 07/03 (nhân viên 2 còn ở khoa A đến 15/03).
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-03', code: 'T' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-05', code: 'NB' }] }), /ngày lễ \(Lễ A\).*ở đây là ngày 07\/03\/2098/);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-07', code: 'NB' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 2, workDate: '2098-03-11', code: 'NB2' }] }), /ngày 10\/03\/2098 không có ca Trực/, 'để sang Thứ Ba tuần sau là quá hạn');

  const february = await service.month(actor, { departmentId: 10, month: '2098-02' });
  assert.equal(february.entries['1:2098-02-18'], undefined, 'nghỉ bù quá hạn không được lưu');
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'NB 10/02 bù Trực Thứ Sáu 07/02');
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_NGHI, 0.5, 'NB2 17/02 bù Trực Chủ nhật 16/02');
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 0);
  assert.deepEqual(february.calculationWarnings, {});
  assert.deepEqual(february.dates.find((day) => day.date === '2098-02-10')?.restDutyDates, ['2098-02-07', '2098-02-08', '2098-02-09'], 'giao diện biết Thứ Hai nhận bù cho T6, T7, CN');
  assert.deepEqual(february.dates.find((day) => day.date === '2098-02-11')?.restDutyDates, ['2098-02-10']);
  assert.deepEqual(february.dates.find((day) => day.date === '2098-02-09')?.restDutyDates, [], 'Chủ nhật không nhận nghỉ bù');
  assert.deepEqual(february.dutyDates['1'], ['2098-02-07', '2098-02-16', '2098-02-21']);
  const march = await service.month(actor, { departmentId: 10, month: '2098-03' });
  assert.deepEqual(march.dates.find((day) => day.date === '2098-03-07')?.restDutyDates, ['2098-03-03', '2098-03-04', '2098-03-05', '2098-03-06']);
  assert.deepEqual(march.dates.find((day) => day.date === '2098-03-03')?.restDutyDates, ['2098-02-28', '2098-03-01', '2098-03-02'], 'Thứ Hai đầu tháng lùi về Thứ Sáu tháng trước');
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
  assert.deepEqual(board.calculationWarnings, {});
});
