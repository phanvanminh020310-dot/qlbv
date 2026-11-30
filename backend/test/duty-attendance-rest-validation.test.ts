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
    /Không thể nhập nghỉ bù ngày 08\/01\/2098 cho Nhân viên Một: nghỉ bù trực chỉ được nhập ngay ngày liền sau ca Trực, nhưng ngày 07\/01\/2098 không có ca Trực/,
  );
  // Tăng cường không phải ca Trực → không được nghỉ bù.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-10', code: 'TC' }] });
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-11', code: 'NB2' }] }), /chỉ được nhập ngay ngày liền sau ca Trực/);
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
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-01-31', code: 'T' }] }); // Thứ Sáu
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-01', code: 'NB2' }] });
  const february = await service.month(actor, { departmentId: 10, month: '2098-02' });
  assert.equal(february.rowValues['1']?.SYS_TRUC_NGAY_THUONG, 0);
  assert.equal(february.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0.5, 'nghỉ bù 01/02 dựa vào ca Trực ngày thường 31/01');
  assert.deepEqual(february.dutyDates['1'], ['2098-01-31'], 'ngày Trực cuối tháng trước có trong dữ liệu gửi giao diện');

  // Dữ liệu cũ (trước quy tắc mới) có nghỉ bù sai ngày: vẫn hiển thị cảnh báo và cho sửa ô khác.
  await pg.exec(`INSERT INTO duty_attendance_entry_codes (department_id, user_id, work_date, code_id)
    SELECT 10, 1, DATE '2098-02-10', id FROM duty_attendance_codes WHERE code = 'NB'`);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-20', code: 'T' }] });
  const board = await service.month(actor, { departmentId: 10, month: '2098-02' });
  assert.equal(board.rowValues['1']?.SYS_NGHI_BU_CHUA_GAN, 1);
  assert.match(board.calculationWarnings['1']?.[0] ?? '', /10\/02\/2098: nghỉ bù nhưng ngày liền trước/);
  // Bỏ nghỉ bù sai luôn được phép.
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-10', codes: [] }] });
});

test('chuyển khoa: Trực ở khoa cũ ngày cuối → nghỉ bù ở khoa mới ngày đầu; Ngày công mỗi khoa chỉ tính phần ngày của mình', async (t) => {
  const { pg, service } = await fixture();
  t.after(() => pg.close());
  await withRestCodes(service);
  await service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-28', code: 'T' }] }); // Thứ Sáu ở Khoa A
  await service.save(actorB, { departmentId: 20, entries: [{ userId: 1, workDate: '2098-03-01', code: 'NB' }] }); // Thứ Bảy ở Khoa B
  await assert.rejects(service.save(actorB, { departmentId: 20, entries: [{ userId: 1, workDate: '2098-03-02', code: 'NB' }] }), /chỉ được nhập ngay ngày liền sau ca Trực/);
  const boardB = await service.month(actorB, { departmentId: 20, month: '2098-03' });
  assert.equal(boardB.rowValues['1']?.SYS_TRUC_NGAY_THUONG, 0, 'số liệu tháng của Khoa B không cộng ca ở Khoa A');
  assert.equal(boardB.rowValues['1']?.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'nghỉ bù ở Khoa B dựa vào ca Trực ngày thường ở Khoa A');
  // Khoa A không thể bỏ ca Trực mà nghỉ bù ở Khoa B đang dựa vào.
  await assert.rejects(service.save(actor, { departmentId: 10, entries: [{ userId: 1, workDate: '2098-02-28', codes: [] }] }), /Không thể bỏ ca Trực/);

  // Nhân viên 2 chuyển khoa từ 16/03: Khoa A tính 10 ngày làm việc (01–15/03), Khoa B 11 ngày (16–31/03).
  const marchA = await service.month(actor, { departmentId: 10, month: '2098-03' });
  assert.equal(marchA.rowValues['2']?.SYS_NGAY_CONG, 10);
  assert.equal(marchA.rowValues['2']?.NGAY_CONG, 10, 'cột Ngày công mặc định dùng biến đã sửa');
  assert.equal(marchA.memberDays['2']?.length, 15);
  assert.equal(boardB.rowValues['2']?.SYS_NGAY_CONG, 11);
  assert.equal(boardB.memberDays['2']?.[0], '2098-03-16');
  // Nhân viên 1 thuộc Khoa B cả tháng 3 → đủ 21 ngày làm việc, không có memberDays.
  assert.equal(boardB.rowValues['1']?.SYS_NGAY_CONG, 21);
  assert.equal(boardB.memberDays['1'], undefined);
});
