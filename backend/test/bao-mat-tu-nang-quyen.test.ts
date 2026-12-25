/** Người quản lý tài khoản không tự gán thêm vai trò/khoa cho chính mình; việc gán cho người khác giữ nguyên. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../src/db/schema';
import { UsersService } from '../src/modules/users/users.service';

test('tự gán vai trò, tự mở rộng khoa bị chặn; gán cho người khác vẫn được', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const dir = resolve(__dirname, '../drizzle');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort())
    for (const part of readFileSync(join(dir, f), 'utf8').split('--> statement-breakpoint')) if (part.trim()) await pg.exec(part);
  await pg.exec(`
    insert into departments (id, code, name) values (901, 'A', 'Khoa A'), (902, 'B', 'Khoa B');
    insert into users (id, username, password_hash, full_name) values (901, 'ql', 'x', 'Quản lý'), (902, 'nv', 'x', 'Nhân viên'), (903, 'toicao', 'x', 'Tối cao');
    insert into roles (id, code, name) values (901, 'QL_TK', 'Quản lý tài khoản'), (902, 'DUYET', 'Người duyệt') on conflict do nothing;
    insert into roles (code, name) values ('SUPER_ADMIN', 'Tối cao') on conflict do nothing;
    insert into user_roles (user_id, role_id) values (901, 901);
    insert into user_roles (user_id, role_id) select 903, id from roles where code = 'SUPER_ADMIN';`);
  const db = drizzle(pg, { schema });
  const auth = { invalidateUserCache: async () => undefined, revokeAllSessions: async () => undefined };
  const make = UsersService as unknown as new (...a: unknown[]) => UsersService;
  const dbs = { db, transaction: (fn: never) => db.transaction(fn) };
  const svc = new make(dbs, auth, {}, {}, {}, {});
  const actor = { id: 901, isSuperAdmin: false, dataScope: 'DEPT', permissions: ['user.assign-role'] } as never;

  await assert.rejects(svc.setRoles(901, { roleCodes: ['QL_TK', 'DUYET'] } as never, actor), /chính mình/);
  await assert.rejects(svc.setRoles(902, { roleCodes: ['SUPER_ADMIN'] } as never, actor), /tối cao/);
  await assert.rejects(svc.setDepartmentScopes(901, { departmentIds: [902] }, actor), /chính mình/);
  await assert.rejects(svc.setDepartmentScopes(903, { departmentIds: [902] }, actor), /tối cao/i);
  await svc.setRoles(901, { roleCodes: ['QL_TK'] } as never, actor);
  await svc.setRoles(902, { roleCodes: ['DUYET'] } as never, actor);
  await svc.setDepartmentScopes(902, { departmentIds: [901, 902] }, actor);
  const n = await pg.query<{ r: number; d: number }>(`select (select count(*)::int from user_roles where user_id = 902) r, (select count(*)::int from user_department_scopes where user_id = 902) d`);
  assert.deepEqual(n.rows[0], { r: 1, d: 2 });
});
