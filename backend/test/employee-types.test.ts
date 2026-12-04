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
import { EmployeeTypesService } from '../src/modules/employee-types/employee-types.service';
import { UsersService } from '../src/modules/users/users.service';

const migration = (file: string) => readFileSync(resolve(__dirname, '..', 'drizzle', file), 'utf8');
const admin: AccessContext = { id: 99, username: 'manager', fullName: 'Quản lý', title: '', departmentId: 10, departmentName: 'Khoa A', roles: ['SUPER_ADMIN'], permissions: [], dataScope: 'ALL', departmentIds: [], isSuperAdmin: true, sessionId: 'test' };
const BASE = ['0000_init_khoi_tao.sql', '0005_them_danh_muc_chuc_danh.sql', '0013_telegram_link.sql', '0025_bang_cham_cong_truc.sql', '0029_cau_hinh_bo_cuc_bang_cham_cong.sql', '0030_nhom_ky_hieu_cham_cong.sql', '0031_cong_thuc_nghiep_vu_cham_cong.sql', '0032_lich_nghi_le_nha_nuoc_theo_nam.sql', '0033_ngay_lam_bu_va_dieu_chinh_lich_le.sql', '0034_ma_nhan_vien_lien_thong.sql', '0035_lich_su_chuyen_khoa_cham_cong.sql', '0036_tach_chuc_danh_chuyen_mon_va_chuc_vu.sql', '0037_danh_muc_chuc_vu_va_thu_tu_cham_cong.sql', '0039_ghi_chu_cham_cong_theo_ngay.sql', '0040_nhieu_ky_hieu_cham_cong_trong_ngay.sql', '0045_tong_hop_cong_viec_hang_tuan.sql', '0047_nhom_tieu_de_cot_cham_cong.sql', '0048_nghi_bu_truc_ngay_lien_sau.sql'];

async function fixture() {
  const pg = await PGlite.create();
  for (const file of BASE) await pg.exec(migration(file));
  // Dữ liệu có sẵn TRƯỚC khi nâng cấp: người dùng cũ và một vai trò quản lý danh mục chức danh.
  await pg.exec(`
    INSERT INTO departments (id, code, name, active) VALUES (10, 'A', 'Khoa A', true);
    INSERT INTO users (id, username, password_hash, full_name, department_id, active, title) VALUES
      (1, 'nv001', 'hash', 'Nhân viên Một', 10, true, 'Bác sĩ'),
      (2, 'nv002', 'hash', 'Nhân viên Hai', 10, true, 'Điều dưỡng'),
      (99, 'manager', 'hash', 'Quản lý', 10, true, '');
    SELECT setval('users_id_seq', 100);
    INSERT INTO permissions (code, name, module, action) VALUES ('job_title.view', 'Xem chức danh', 'job_title', 'view'), ('job_title.update', 'Sửa chức danh', 'job_title', 'update') ON CONFLICT (code) DO NOTHING;
    INSERT INTO roles (id, code, name) VALUES (50, 'QL_DANH_MUC', 'Quản lý danh mục');
    INSERT INTO role_permissions (role_id, permission_id) SELECT 50, id FROM permissions WHERE module = 'job_title' AND action IN ('view', 'update');
  `);
  await pg.exec(migration('0052_danh_muc_loai_nhan_vien.sql'));
  const db = drizzle(pg, { schema });
  const dbService = { db, transaction: db.transaction.bind(db) } as unknown as DbService;
  const users = new UsersService(
    dbService,
    { hashPassword: async () => 'hash', invalidateUserCache: async () => undefined, revokeAllSessions: async () => undefined } as never,
    {} as never,
    { passwordMinLength: async () => 1 } as never,
  );
  return { pg, db, dbService, users, types: new EmployeeTypesService(dbService) };
}

test('migration 0052: thêm danh mục Quân nhân / Nhân viên hợp đồng, người dùng cũ để trống, chạy lại an toàn, cấp quyền theo vai trò quản lý chức danh', async (t) => {
  const { pg } = await fixture();
  t.after(() => pg.close());
  await pg.exec(migration('0052_danh_muc_loai_nhan_vien.sql'));
  const types = await pg.query<{ code: string; name: string }>('SELECT code, name FROM employee_types ORDER BY sort_order');
  assert.deepEqual(types.rows, [{ code: 'QUAN_NHAN', name: 'Quân nhân' }, { code: 'HOP_DONG', name: 'Nhân viên hợp đồng' }]);
  const legacy = await pg.query<{ id: number; employee_type_id: number | null; title: string }>('SELECT id, employee_type_id, title FROM users ORDER BY id');
  assert.deepEqual(legacy.rows.map((row) => [row.id, row.employee_type_id, row.title]), [[1, null, 'Bác sĩ'], [2, null, 'Điều dưỡng'], [99, null, '']], 'không đụng tới dữ liệu người dùng hiện tại');
  const granted = await pg.query<{ code: string }>(`SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = 50 AND p.module = 'employee_type' ORDER BY p.code`);
  assert.deepEqual(granted.rows.map((row) => row.code), ['employee_type.update', 'employee_type.view']);
  // Xoá loại đang gán → người dùng về trống (ON DELETE SET NULL ở mức CSDL).
  await pg.exec(`INSERT INTO employee_types (code, name) VALUES ('TAM', 'Tạm'); UPDATE users SET employee_type_id = (SELECT id FROM employee_types WHERE code = 'TAM') WHERE id = 2; DELETE FROM employee_types WHERE code = 'TAM';`);
  assert.equal((await pg.query<{ employee_type_id: number | null }>('SELECT employee_type_id FROM users WHERE id = 2')).rows[0]?.employee_type_id, null);
});

test('danh mục loại nhân viên: thêm loại mới, chặn trùng, đếm số người, không xoá loại đang dùng', async (t) => {
  const { pg, types, users } = await fixture();
  t.after(() => pg.close());
  const added = await types.create({ code: 'cnvqp', name: 'Công nhân viên quốc phòng' });
  assert.equal(added?.code, 'CNVQP');
  assert.equal(added?.sortOrder, 3, 'tự xếp cuối');
  await assert.rejects(types.create({ code: 'CNVQP', name: 'Khác' }), /Mã loại nhân viên "CNVQP" đã tồn tại/);
  await assert.rejects(types.create({ code: 'X1', name: 'quân nhân' }), /Loại nhân viên "Quân nhân" đã tồn tại/);
  await users.update(1, { employeeTypeId: added!.id }, admin);
  const page = await types.list({ page: 1, pageSize: 20 } as never);
  assert.deepEqual(page.items.map((row) => [row.code, row.userCount]), [['QUAN_NHAN', 0], ['HOP_DONG', 0], ['CNVQP', 1]]);
  await assert.rejects(types.remove(added!.id), /Đang có 1 người dùng thuộc loại "Công nhân viên quốc phòng"/);
  await types.update(added!.id, { active: false });
  assert.deepEqual((await types.options()).map((row) => row.code), ['QUAN_NHAN', 'HOP_DONG'], 'loại ngừng dùng không hiện ở ô chọn');
  const hopDong = (await types.options()).find((row) => row.code === 'HOP_DONG')!;
  await types.remove((await types.create({ code: 'XOA', name: 'Sẽ xoá' }))!.id);
  assert.ok(hopDong);
});

test('người dùng: chọn/đổi/bỏ loại nhân viên ở hồ sơ; danh sách có cột Loại nhân viên; hồ sơ cũ để trống', async (t) => {
  const { pg, types, users } = await fixture();
  t.after(() => pg.close());
  const [quanNhan, hopDong] = await types.options();
  const created = await users.create({ manv: 'NV09', username: 'nv009', fullName: 'Nhân viên Chín', departmentId: 10, employeeTypeId: hopDong!.id }, admin);
  assert.equal((await users.findOne(created.id)).employeeTypeName, 'Nhân viên hợp đồng');
  await users.update(1, { employeeTypeId: quanNhan!.id }, admin);
  await users.update(1, { fullName: 'Nhân viên Một (sửa tên)' }, admin);
  const one = await users.findOne(1);
  assert.equal(one.employeeTypeId, quanNhan!.id, 'sửa trường khác không làm mất loại nhân viên');
  assert.equal(one.employeeTypeName, 'Quân nhân');
  const list = await users.list({ page: 1, pageSize: 50, limit: 50, offset: 0, sortBy: 'employeeTypeName', sortDir: 'asc' } as never);
  const byId = new Map(list.items.map((row) => [row.id, row]));
  assert.equal(byId.get(2)?.employeeTypeName, '', 'hồ sơ cũ chưa khai báo → trống');
  assert.equal(byId.get(2)?.employeeTypeId, null);
  assert.equal(byId.get(created.id)?.employeeTypeName, 'Nhân viên hợp đồng');
  const found = await users.list({ page: 1, pageSize: 50, limit: 50, offset: 0, q: 'quân nhân' } as never);
  assert.deepEqual(found.items.map((row) => row.id), [1], 'tìm được theo loại nhân viên');
  await users.update(1, { employeeTypeId: null }, admin);
  assert.equal((await users.findOne(1)).employeeTypeId, null, 'bỏ chọn → trống');
  await assert.rejects(users.update(1, { employeeTypeId: 9999 }, admin), /Loại nhân viên không tồn tại/);
});

test('bảng chấm công trực: cột Loại nhân viên đứng ngay sau cột Chức vụ (màn hình + xuất tệp); tắt được trong Cấu hình', async (t) => {
  const { pg, dbService, types, users } = await fixture();
  t.after(() => pg.close());
  const [quanNhan] = await types.options();
  await users.update(1, { employeeTypeId: quanNhan!.id }, admin);
  const actor: AccessContext = { ...admin, roles: ['NHAP_CHAM_CONG_TRUC_KHOA'], permissions: ['duty-attendance.view', 'duty-attendance.update'], dataScope: 'DEPT', departmentIds: [10], isSuperAdmin: false };
  let show: unknown = true;
  const service = new DutyAttendanceService(dbService, { get: async (key: string, fallback: unknown) => key === 'dutyAttendance.showEmployeeType' ? show : fallback } as never);
  const board = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(board.showEmployeeType, true);
  const byId = new Map(board.staff.map((person) => [person.id, person]));
  assert.equal(byId.get(1)?.employeeType, 'Quân nhân');
  assert.equal(byId.get(2)?.employeeType, '', 'chưa khai báo → ô trống');
  const columns = (service as unknown as { displayColumns: (data: unknown) => Array<{ key: string; name: string }> }).displayColumns(board);
  const keys = columns.map((column) => column.key);
  assert.deepEqual(keys.slice(0, 5), ['STT', 'USERNAME', 'FULL_NAME', 'TITLE', 'EMPLOYEE_TYPE']);
  assert.equal(columns[4]?.name, 'Loại nhân viên');
  const matrix = (service as unknown as { matrix: (data: unknown) => unknown[][] }).matrix(board);
  const row1 = matrix[board.staff.findIndex((person) => person.id === 1)]!;
  assert.equal(row1[4], 'Quân nhân', 'giá trị đi vào Excel/Word/PDF');
  const excel = await service.exportExcel(actor, '2098-01', 10);
  assert.ok(excel, 'xuất Excel chạy được với cột mới');
  show = false;
  const hidden = await service.month(actor, { departmentId: 10, month: '2098-01' });
  assert.equal(hidden.showEmployeeType, false);
  assert.equal((service as unknown as { displayColumns: (data: unknown) => Array<{ key: string }> }).displayColumns(hidden).some((column) => column.key === 'EMPLOYEE_TYPE'), false);
  // Không có SettingsService (môi trường cũ) → mặc định hiện cột.
  assert.equal((await new DutyAttendanceService(dbService).month(actor, { departmentId: 10, month: '2098-01' })).showEmployeeType, true);
});
