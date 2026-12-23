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
import { UsersService } from '../src/modules/users/users.service';

const migration = (file: string) => readFileSync(resolve(__dirname, '..', 'drizzle', file), 'utf8');
const coordinator: AccessContext = {
  id: 99, username: 'coordinator', fullName: 'Điều phối', title: '', departmentId: 10, departmentName: 'Cấp cứu',
  roles: ['DIEU_PHOI_CHAM_CONG'], permissions: ['duty-attendance.view', 'duty-attendance.update', 'duty-attendance.export'],
  dataScope: 'ALL', departmentIds: [10, 11], isSuperAdmin: true, sessionId: 'test',
};

async function setup() {
  const pg = await PGlite.create();
  for (const file of ['0000_init_khoi_tao.sql', '0005_them_danh_muc_chuc_danh.sql', '0013_telegram_link.sql', '0025_bang_cham_cong_truc.sql', '0029_cau_hinh_bo_cuc_bang_cham_cong.sql', '0030_nhom_ky_hieu_cham_cong.sql', '0031_cong_thuc_nghiep_vu_cham_cong.sql', '0032_lich_nghi_le_nha_nuoc_theo_nam.sql', '0033_ngay_lam_bu_va_dieu_chinh_lich_le.sql', '0034_ma_nhan_vien_lien_thong.sql', '0035_lich_su_chuyen_khoa_cham_cong.sql', '0036_tach_chuc_danh_chuyen_mon_va_chuc_vu.sql', '0037_danh_muc_chuc_vu_va_thu_tu_cham_cong.sql', '0052_danh_muc_loai_nhan_vien.sql', '0039_ghi_chu_cham_cong_theo_ngay.sql', '0040_nhieu_ky_hieu_cham_cong_trong_ngay.sql', '0047_nhom_tieu_de_cot_cham_cong.sql', '0045_tong_hop_cong_viec_hang_tuan.sql']) await pg.exec(migration(file));
  await pg.exec(`
    INSERT INTO departments (id, code, name, active) VALUES (10, 'CC', 'Cấp cứu', true), (11, 'A5', 'Khoa A5', true);
    INSERT INTO users (id, username, password_hash, full_name, department_id, active) VALUES
      (1, 'nvmoi', 'hash', 'Nhân viên mới', 11, true),
      (2, 'nvchuyen', 'hash', 'Nhân viên chuyển khoa', 11, true),
      (3, 'nvcu', 'hash', 'Nhân viên cũ mốc nền', 11, true),
      (4, 'nvimport', 'hash', 'Nhân viên cũ chưa có mốc', 11, true),
      (99, 'coordinator', 'hash', 'Điều phối', 10, true);
    INSERT INTO duty_attendance_department_assignments (user_id, department_id, effective_from, created_by) VALUES
      (1, 11, '2026-12-14', 99),
      (2, 10, '1900-01-01', 99),
      (2, 11, '2026-12-15', 99),
      (3, 11, '1900-01-01', 99),
      (99, 10, '1900-01-01', 99);
    SELECT setval('users_id_seq', 100);
  `);
  const db = drizzle(pg, { schema });
  const attendance = new DutyAttendanceService({ db, transaction: db.transaction.bind(db) } as unknown as DbService);
  const users = new UsersService(
    { db, transaction: db.transaction.bind(db) } as unknown as DbService,
    { hashPassword: async () => 'hash', invalidateUserCache: async () => undefined, revokeAllSessions: async () => undefined } as never,
    {} as never,
    { passwordMinLength: async () => 1 } as never,
  );
  return { pg, attendance, users };
}

test('nhân viên mới bắt đầu 14/12: trước ngày đó ẩn/không tính, từ 14/12 mới nhập ở khoa A5', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-01T04:00:00+07:00'));
  const { pg, attendance } = await setup(); t.after(() => pg.close());
  const a5 = await attendance.month(coordinator, { month: '2026-12', departmentId: 11 });
  assert.deepEqual(a5.memberDays['1'], Array.from({ length: 18 }, (_, i) => `2026-12-${String(14 + i).padStart(2, '0')}`));
  // Chuyển khoa 15/12 giữ nguyên hành vi cũ ở cả hai khoa.
  assert.deepEqual(a5.memberDays['2'], Array.from({ length: 17 }, (_, i) => `2026-12-${String(15 + i).padStart(2, '0')}`));
  const cc = await attendance.month(coordinator, { month: '2026-12', departmentId: 10 });
  assert.deepEqual(cc.memberDays['2'], Array.from({ length: 14 }, (_, i) => `2026-12-${String(1 + i).padStart(2, '0')}`));
  assert.equal(cc.staff.some((p) => p.id === 1), false, 'nhân viên mới không xuất hiện ở khoa khác');
  // Nhân viên cũ (mốc nền 1900 hoặc chưa có mốc) giữ nguyên: tính cả tháng, không bị ẩn ngày nào.
  assert.equal(a5.memberDays['3'], undefined);
  assert.equal(a5.memberDays['4'], undefined);
  // Tháng trước khi bắt đầu làm việc: không xuất hiện trong bảng.
  const nov = await attendance.month(coordinator, { month: '2026-11', departmentId: 11 });
  assert.equal(nov.staff.some((p) => p.id === 1), false);
  // Không nhập được ký hiệu trước ngày bắt đầu; từ ngày bắt đầu nhập bình thường.
  await assert.rejects(attendance.save(coordinator, { departmentId: 11, entries: [{ userId: 1, workDate: '2026-12-13', code: 'T' }] }), /không thuộc khoa\/phòng này/);
  await attendance.save(coordinator, { departmentId: 11, entries: [{ userId: 1, workDate: '2026-12-14', code: 'T' }] });
  const after = await attendance.month(coordinator, { month: '2026-12', departmentId: 11 });
  assert.equal(after.entries['1:2026-12-14']?.code, 'T');
});

test('ngày bắt đầu làm việc ghi vào mốc khoa đầu tiên, sửa được khi nhập sai, không thêm bảng/cột', async (t) => {
  const { pg, users } = await setup(); t.after(() => pg.close());
  const created = await users.create({ manv: 'NV14', username: 'nv14', fullName: 'Vào làm 14/12', departmentId: 11, workStartDate: '2026-12-14' } as never, coordinator);
  assert.equal((created as { workStartDate?: string | null }).workStartDate, '2026-12-14');
  let history = await pg.query<{ department_id: number; effective_from: string }>(`SELECT department_id, effective_from::text FROM duty_attendance_department_assignments WHERE user_id = ${created.id} ORDER BY effective_from`);
  assert.deepEqual(history.rows, [{ department_id: 11, effective_from: '2026-12-14' }]);
  // Sửa ngày bắt đầu (nhập sai) chỉ dời mốc đầu tiên.
  const updated = await users.update(created.id, { workStartDate: '2026-12-16' } as never, coordinator);
  assert.equal((updated as { workStartDate?: string | null }).workStartDate, '2026-12-16');
  history = await pg.query(`SELECT department_id, effective_from::text FROM duty_attendance_department_assignments WHERE user_id = ${created.id} ORDER BY effective_from`);
  assert.deepEqual(history.rows, [{ department_id: 11, effective_from: '2026-12-16' }]);
  // Nhân viên cũ mốc nền: chưa khai ngày bắt đầu thì để trống, hành vi cũ giữ nguyên.
  const legacy = await users.findOne(3);
  assert.equal((legacy as { workStartDate?: string | null }).workStartDate, null);
});
