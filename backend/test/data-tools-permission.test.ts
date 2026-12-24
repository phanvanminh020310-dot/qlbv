import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyPermissionOverrides, type AccessContext } from '../src/common/types/access-context';
import { PERMISSIONS, ROLES } from '../src/db/seed-data';
import { SqlConsoleService } from '../src/modules/sql-console/sql-console.service';

const user = (patch: Partial<AccessContext>): AccessContext => ({
  id: 1,
  username: 'test',
  fullName: 'Test',
  title: '',
  departmentId: null,
  departmentName: '',
  roles: [],
  permissions: [],
  dataScope: 'OWN',
  departmentIds: [],
  isSuperAdmin: false,
  sessionId: 'test',
  ...patch,
});

// Db/Audit không được chạm tới khi kiểm tra chốt chặn quyền (schema bị chặn trước truy vấn).
const service = new SqlConsoleService(undefined as never, undefined as never);
const assertGate = (service as unknown as { assertAdmin(u: AccessContext): void }).assertAdmin.bind(service);

test('quyền data-tools.view có trong danh mục, mặc định chỉ ADMIN (SUPER_ADMIN toàn quyền ngầm)', () => {
  const perm = PERMISSIONS.find((p) => p.code === 'data-tools.view');
  assert.ok(perm, 'thiếu quyền data-tools.view trong seed');
  assert.equal(perm.name, 'Xem công cụ dữ liệu');
  assert.equal(perm.module, 'data-tools');

  const holders = ROLES.filter(
    (r) => r.permissions === '*' || r.permissions.includes('data-tools.view'),
  ).map((r) => r.code);
  assert.deepEqual(holders.sort(), ['ADMIN', 'SUPER_ADMIN']);
});

test('migration 0073 chỉ thêm quyền và gán mặc định ADMIN/SUPER_ADMIN, không gán vai trò khác', () => {
  const sql = readFileSync(join(__dirname, '..', 'drizzle', '0073_quyen_xem_cong_cu_du_lieu.sql'), 'utf8');
  assert.match(sql, /'data-tools\.view', 'Xem công cụ dữ liệu', 'data-tools', 'view'/);
  assert.match(sql, /r\.code IN \('ADMIN', 'SUPER_ADMIN'\)/);
  assert.match(sql, /ON CONFLICT \(code\) DO NOTHING/);
  assert.doesNotMatch(sql, /DELETE|UPDATE\s+role_permissions/i);
});

test('API Công cụ dữ liệu chốt theo quyền hiệu lực, không còn khóa cứng vai trò ADMIN', () => {
  // ADMIN bị thu quyền (không còn data-tools.view trong quyền hiệu lực) → bị chặn.
  assert.throws(
    () => assertGate(user({ roles: ['ADMIN'], permissions: ['user.view'] })),
    /data-tools\.view/,
  );
  // Tài khoản thường được cấp ngoại lệ GRANT → dùng được.
  const granted = applyPermissionOverrides(['dashboard.view'], [
    { code: 'data-tools.view', effect: 'GRANT' },
  ]);
  assert.doesNotThrow(() => assertGate(user({ roles: ['NHAN_VIEN_TRUC'], permissions: granted })));
  // Ngoại lệ DENY thắng quyền từ vai trò ADMIN.
  const denied = applyPermissionOverrides(['data-tools.view'], [
    { code: 'data-tools.view', effect: 'DENY' },
  ]);
  assert.throws(() => assertGate(user({ roles: ['ADMIN'], permissions: denied })), /data-tools\.view/);
  // SUPER_ADMIN giữ toàn quyền ngầm.
  assert.doesNotThrow(() => assertGate(user({ roles: ['SUPER_ADMIN'], isSuperAdmin: true })));
  // Không quyền → chặn.
  assert.throws(() => assertGate(user({})), /data-tools\.view/);
});
