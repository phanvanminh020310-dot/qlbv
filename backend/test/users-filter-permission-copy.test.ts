import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { AccessContext } from '../src/common/types/access-context';
import { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { UserQueryDto } from '../src/modules/users/dto/user.dto';
import { UsersService } from '../src/modules/users/users.service';
import { RolesService } from '../src/modules/roles/roles.service';

const migration = (...parts: string[]) => readFileSync(resolve(__dirname, '..', 'drizzle', ...parts), 'utf8');

const ALL_CODES = ['user.view', 'user.create', 'user.update', 'user.delete', 'role.view', 'role.update'];
const actor = (permissions: string[] = ALL_CODES): AccessContext => ({
  id: 99, username: 'admin.phong', fullName: 'Quản trị', title: '', departmentId: null,
  departmentName: '', roles: ['ADMIN'], permissions, dataScope: 'ALL', departmentIds: [],
  isSuperAdmin: false, sessionId: 'test',
});

async function setup() {
  const pg = await PGlite.create();
  for (const file of [
    '0000_init_khoi_tao.sql',
    '0005_them_danh_muc_chuc_danh.sql',
    '0013_telegram_link.sql',
    '0034_ma_nhan_vien_lien_thong.sql',
    '0035_lich_su_chuyen_khoa_cham_cong.sql',
    '0036_tach_chuc_danh_chuyen_mon_va_chuc_vu.sql',
    '0037_danh_muc_chuc_vu_va_thu_tu_cham_cong.sql',
    '0052_danh_muc_loai_nhan_vien.sql',
    '0071_ngoai_le_quyen_theo_tai_khoan.sql',
    '0072_ngoai_le_pham_vi_theo_tai_khoan.sql',
  ]) await pg.exec(migration(file));
  const db = drizzle(pg, { schema });
  const dbService = { db, transaction: db.transaction.bind(db) } as unknown as DbService;
  const auth = {
    hashPassword: async (v: string) => `hash:${v}`,
    invalidateUserCache: async () => undefined,
    revokeAllSessions: async () => undefined,
    buildSystemContext: async (id: number) => ({
      id, username: '', fullName: '', title: '', departmentId: null, departmentName: '',
      roles: [], permissions: [], dataScope: 'DEPT', departmentIds: [2],
      isSuperAdmin: false, sessionId: 'test',
    }),
  };
  const settings = { passwordMinLength: async () => 1 };
  await pg.exec(`
    DELETE FROM role_permissions; DELETE FROM permissions; DELETE FROM roles;
    INSERT INTO departments (id, code, name) VALUES (1, 'NOI', 'Khoa Nội'), (2, 'NGOAI', 'Khoa Ngoại');
    INSERT INTO job_titles (id, code, name) VALUES (1, 'BS', 'Bác sĩ'), (2, 'DD', 'Điều dưỡng');
    INSERT INTO management_positions (id, code, name, sort_order) VALUES
      (1, 'CNK', 'Chủ nhiệm khoa', 10), (2, 'PCNK', 'Phó chủ nhiệm khoa', 20);
    INSERT INTO users (id, manv, username, password_hash, full_name, title, department_id, active) VALUES
      (1, 'SRC01', 'nguon.a', 'hash', 'Nguyễn Nguồn', 'Bác sĩ', 1, true),
      (2, 'TGT01', 'dich.b', 'hash', 'Trần Đích', 'Điều dưỡng', 2, true),
      (3, 'OTH01', 'khac.c', 'hash', 'Lê Khác', 'Bác sĩ', 2, true);
    INSERT INTO user_management_positions (user_id, management_position_id) VALUES (1, 1), (2, 2), (3, 1);
    INSERT INTO permissions (id, code, name, module, action, sort_order) VALUES
      (1, 'user.view', 'Xem người dùng', 'user', 'view', 1),
      (2, 'user.create', 'Thêm người dùng', 'user', 'create', 2),
      (3, 'user.update', 'Sửa người dùng', 'user', 'update', 3),
      (4, 'user.delete', 'Xoá người dùng', 'user', 'delete', 4),
      (5, 'role.view', 'Xem vai trò', 'role', 'view', 1),
      (6, 'role.update', 'Sửa vai trò', 'role', 'update', 2);
    INSERT INTO roles (id, code, name, data_scope) VALUES
      (1, 'SRC_ROLE', 'Vai trò nguồn', 'DEPT'),
      (2, 'TGT_ROLE', 'Vai trò đích', 'OWN'),
      (3, 'SUPER_ADMIN', 'Quản trị tối cao', 'ALL');
    INSERT INTO role_permissions (role_id, permission_id) VALUES (1, 1), (1, 2), (2, 1), (2, 3);
    INSERT INTO user_roles (user_id, role_id) VALUES (1, 1), (2, 2);
    INSERT INTO user_permission_overrides (user_id, permission_id, effect, reason) VALUES
      (1, 5, 'GRANT', 'Nguồn được xem vai trò'),
      (2, 3, 'DENY', 'Đích bị thu sửa người dùng');
  `);
  return {
    pg,
    users: new UsersService(dbService, auth as never, {} as never, settings as never),
    roles: new RolesService(dbService, {} as never, auth as never),
  };
}

const query = (extra: Record<string, unknown>) =>
  ({ page: 1, pageSize: 20, limit: 20, offset: 0, sortDir: 'desc', ...extra }) as never;

test('GET /users lọc kết hợp khoa + chức danh + chức vụ + q, total/phân trang đúng phía máy chủ', async (t) => {
  const f = await setup();
  t.after(() => f.pg.close());

  const dto = plainToInstance(UserQueryDto, { departmentId: '2', jobTitleId: '1', managementPositionId: '1', q: 'khac' });
  assert.equal((await validate(dto)).length, 0);
  assert.equal(dto.jobTitleId, 1);
  assert.equal(dto.managementPositionId, 1);

  // Khoa Ngoại + Bác sĩ + Chủ nhiệm khoa + q khớp username => chỉ Lê Khác
  const combined = await f.users.list(query({ departmentId: 2, jobTitleId: 1, managementPositionId: 1, q: 'khac' }));
  assert.equal(combined.total, 1);
  assert.deepEqual(combined.items.map((i) => i.id), [3]);
  assert.equal(combined.items[0]?.jobTitle, 'Bác sĩ');
  assert.equal(combined.items[0]?.jobTitleId, 1);

  // jobTitle theo tên và theo mã danh mục đều khớp users.title
  assert.equal((await f.users.list(query({ jobTitle: 'Điều dưỡng' }))).total, 1);
  assert.equal((await f.users.list(query({ jobTitle: 'BS' }))).total, 2);
  // chức vụ: hai người kiêm Chủ nhiệm khoa
  assert.equal((await f.users.list(query({ managementPositionId: 1 }))).total, 2);
  // q tìm cả tên khoa
  assert.equal((await f.users.list(query({ q: 'Khoa Nội' }))).total, 1);
  // phân trang: total là tổng sau lọc, không phải số dòng của trang
  const page2 = await f.users.list(query({ jobTitleId: 1, page: 2, pageSize: 1, limit: 1, offset: 1 }));
  assert.equal(page2.total, 2);
  assert.equal(page2.items.length, 1);
  assert.equal(page2.totalPages, 2);
  // tham số cũ vẫn chạy
  assert.equal((await f.users.list(query({ departmentId: 1 }))).total, 1);
  assert.equal((await f.users.list(query({ roleCode: 'TGT_ROLE' }))).total, 1);
});

test('tìm tài khoản options phía máy chủ trên toàn bộ danh sách, không mất người sau 50', async (t) => {
  const f = await setup();
  t.after(() => f.pg.close());
  const fillers = Array.from({ length: 60 }, (_, i) =>
    `(${100 + i}, 'FILL${i}', 'filler${i}', 'hash', 'Người Đệm ${String(i).padStart(2, '0')}', 'Điều dưỡng', 1, true)`).join(',');
  await f.pg.exec(`INSERT INTO users (id, manv, username, password_hash, full_name, title, department_id, active) VALUES ${fillers}`);

  const all = await f.roles.userOptions('');
  assert.equal(all.length, 63, 'không giới hạn cứng 50 khi chưa tìm');
  const byManv = await f.roles.userOptions('TGT01');
  assert.deepEqual(byManv.map((u) => u.id), [2]);
  assert.equal(byManv[0]?.employeeCode, 'TGT01');
  assert.equal(byManv[0]?.departmentName, 'Khoa Ngoại');
  assert.equal(byManv[0]?.jobTitle, 'Điều dưỡng');
  assert.deepEqual((await f.roles.userOptions('dich.b')).map((u) => u.id), [2], 'tìm theo tài khoản');
  assert.ok((await f.roles.userOptions('Khoa Ngoại')).some((u) => u.id === 2), 'tìm theo khoa');
  assert.equal((await f.roles.userOptions('', 5)).length, 5, 'limit tường minh được tôn trọng');

  const viaUsers = await f.users.options('SRC01');
  assert.deepEqual(viaUsers.map((u) => u.id), [1]);
  assert.equal(viaUsers[0]?.employeeCode, 'SRC01');
});

test('sao chép quyền: preview diff, apply đồng bộ bằng ngoại lệ, không đổi vai trò, có audit', async (t) => {
  const f = await setup();
  t.after(() => f.pg.close());

  const preview = await f.roles.permissionCopyPreview(2, 1, actor());
  assert.deepEqual(preview.grant.map((p) => p.code).sort(), ['role.view', 'user.create']);
  assert.deepEqual(preview.revoke, []);
  assert.equal(preview.counts.unchanged, 4);
  assert.equal(preview.counts.sourceEffective, 3);
  assert.equal(preview.counts.targetEffective, 1);
  assert.equal(preview.canApply, true);
  // preview không ghi gì
  assert.equal((await f.roles.effectivePermissions(2)).effectiveCount, 1);

  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  const applied = await f.roles.applyPermissionCopy(2, { sourceUserId: 1, reason: 'Sao chép quyền từ Nguyễn Nguồn', expiresAt }, actor());
  assert.deepEqual(applied.grant.map((p) => p.code).sort(), ['role.view', 'user.create']);
  const eff = await f.roles.effectivePermissions(2);
  assert.deepEqual(
    eff.permissions.filter((p) => p.effective).map((p) => p.code).sort(),
    ['role.view', 'user.create', 'user.view'],
    'quyền hiệu lực đích = nguồn',
  );
  assert.deepEqual(eff.roles.map((r) => r.code), ['TGT_ROLE'], 'không đổi vai trò của người đích');
  const grantOverride = eff.overrides.find((o) => o.code === 'user.create');
  assert.equal(grantOverride?.effect, 'GRANT');
  assert.ok(grantOverride?.expiresAt, 'ngoại lệ dán mang thời hạn đã chọn');
  assert.match(grantOverride?.reason ?? '', /Sao chép quyền/);
  assert.equal(eff.overrides.find((o) => o.code === 'user.update')?.effect, 'DENY', 'quyền vai trò đích mà nguồn không có vẫn bị thu');

  const audits = (await f.pg.query<{ description: string }>(
    "SELECT description FROM audit_logs WHERE entity = 'user_permission_override' AND entity_id = '2'",
  )).rows;
  assert.equal(audits.length, 1);
  assert.match(audits[0]?.description ?? '', /Sao chép|Dán quyền/);

  // Dán ngược từ tài khoản không quyền (Lê Khác): thu hồi toàn bộ, gỡ GRANT thừa, DENY vai trò nền
  const back = await f.roles.applyPermissionCopy(2, { sourceUserId: 3, reason: 'Thu hồi theo tài khoản trống' }, actor());
  assert.deepEqual(back.revoke.map((p) => p.code).sort(), ['role.view', 'user.create', 'user.view']);
  const eff2 = await f.roles.effectivePermissions(2);
  assert.equal(eff2.effectiveCount, 0);
  assert.deepEqual(eff2.overrides.map((o) => `${o.code}:${o.effect}`).sort(), ['user.update:DENY', 'user.view:DENY']);
});

test('sao chép quyền: chặn tự sao chép, thiếu lý do, cấp vượt quyền người thao tác, nguồn/đích tối cao', async (t) => {
  const f = await setup();
  t.after(() => f.pg.close());

  await assert.rejects(f.roles.permissionCopyPreview(2, 2, actor()), /chính mình|tự sao chép/i);
  await assert.rejects(
    f.roles.applyPermissionCopy(2, { sourceUserId: 2, reason: 'Lý do đủ dài' }, actor()),
    /chính mình|tự sao chép/i,
  );
  await assert.rejects(
    f.roles.applyPermissionCopy(2, { sourceUserId: 1, reason: 'x' }, actor()),
    /lý do/i,
  );
  await assert.rejects(
    f.roles.applyPermissionCopy(2, { sourceUserId: 1, reason: 'Lý do đủ dài', expiresAt: '2000-01-01T00:00:00.000Z' }, actor()),
    /tương lai/i,
  );
  const weak = actor(ALL_CODES.filter((c) => c !== 'role.view'));
  const preview = await f.roles.permissionCopyPreview(2, 1, weak);
  assert.equal(preview.canApply, false);
  assert.deepEqual(preview.exceedsActorPermissions, ['role.view']);
  await assert.rejects(
    f.roles.applyPermissionCopy(2, { sourceUserId: 1, reason: 'Lý do đủ dài' }, weak),
    /vượt quyền/i,
  );
  await f.pg.exec("INSERT INTO user_roles (user_id, role_id) VALUES (3, 3)");
  await assert.rejects(f.roles.permissionCopyPreview(2, 3, actor()), /tối cao/i, 'không sao chép từ Quản trị tối cao');
  await assert.rejects(f.roles.permissionCopyPreview(3, 1, actor()), /tối cao/i, 'không dán lên Quản trị tối cao');
  await assert.rejects(f.roles.permissionCopyPreview(2, 999, actor()), /Không tìm thấy/);
  await assert.rejects(
    f.roles.applyPermissionCopy(2, { sourceUserId: Number.NaN, reason: 'Lý do đủ dài' }, actor()),
    /sourceUserId/,
  );
});

test('effective-permissions đủ nhóm, nguồn từng quyền, trạng thái hiệu lực (roles + users)', async (t) => {
  const f = await setup();
  t.after(() => f.pg.close());

  const eff = await f.roles.effectivePermissions(2);
  const byCode = new Map(eff.permissions.map((p) => [p.code, p]));
  assert.equal(byCode.get('user.view')?.effective, true);
  assert.deepEqual(byCode.get('user.view')?.fromRoles, ['TGT_ROLE']);
  assert.equal(byCode.get('user.view')?.group, 'user');
  assert.equal(byCode.get('user.view')?.action, 'view');
  assert.equal(byCode.get('user.update')?.effective, false, 'DENY thắng vai trò');
  assert.equal(byCode.get('user.update')?.baseEffective, true);
  assert.equal(byCode.get('user.update')?.override?.effect, 'DENY');
  assert.ok(byCode.get('user.update')?.sourceTypes.includes('DENY_OVERRIDE'));
  assert.ok(byCode.get('user.view')?.sourceTypes.includes('ROLE'));
  const userGroup = eff.groups.find((g) => g.module === 'user');
  assert.equal(userGroup?.total, 4);
  assert.equal(userGroup?.effectiveCount, 1);
  assert.deepEqual(userGroup?.permissionCodes, ['user.view', 'user.create', 'user.update', 'user.delete']);

  const src = await f.roles.effectivePermissions(1);
  const roleView = src.permissions.find((p) => p.code === 'role.view');
  assert.equal(roleView?.effective, true);
  assert.ok(roleView?.sourceTypes.includes('GRANT_OVERRIDE'));

  // /users/:id/effective-permissions: permissions = chỉ quyền hiệu lực thật (kèm ngoại lệ),
  // allPermissions = toàn bộ danh mục để dựng bảng tích theo nhóm
  const viaUsers = await f.users.effectivePermissions(2);
  assert.deepEqual(viaUsers.permissions.map((p: { code: string }) => p.code), ['user.view']);
  assert.equal(viaUsers.permissionCount, 1);
  assert.equal(viaUsers.allPermissions.length, 6);
  assert.equal(viaUsers.allPermissions.find((p) => p.code === 'user.update')?.effective, false);
  assert.equal(viaUsers.groups.length, 2);
  assert.equal(viaUsers.overrides.length, 1);
  // Phạm vi hiệu lực tính từ vai trò nền + ngoại lệ phạm vi (không còn lấy từ ctx giả):
  // TGT_ROLE là OWN, khoa nền vẫn là khoa chính 2.
  assert.equal(viaUsers.dataScope, 'OWN');
  assert.deepEqual(viaUsers.departmentIds, [2]);
  assert.equal(viaUsers.scope.baseScope, 'OWN');
  assert.equal(viaUsers.scope.effectiveScope, 'OWN');
  assert.equal(viaUsers.scope.source, 'ROLE');
  assert.equal(viaUsers.scope.override, null);
});
