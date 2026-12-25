/** Các cột "số người", "số ca" trong danh mục phải đếm đúng dòng cha, không so với id của bảng con. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../src/db/schema';
import { RolesService } from '../src/modules/roles/roles.service';
import { DutyCatalogService } from '../src/modules/duty/duty-catalog.service';
import { ManagementPositionsService } from '../src/modules/management-positions/management-positions.service';

test('đếm người theo vai trò/chức vụ và số ca theo khung giờ/vị trí', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const dir = resolve(__dirname, '../drizzle');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort())
    for (const part of readFileSync(join(dir, f), 'utf8').split('--> statement-breakpoint')) if (part.trim()) await pg.exec(part);
  await pg.exec(`
    insert into users (id, username, password_hash, full_name) select g, 'u' || g, 'x', 'Người ' || g from generate_series(501, 505) g;
    insert into roles (id, code, name) values (701, 'V1', 'Vai một'), (702, 'V2', 'Vai hai');
    insert into user_roles (user_id, role_id) values (501, 701), (502, 701), (503, 701), (504, 702);
    insert into management_positions (id, code, name) values (801, 'CV1', 'Chức vụ thử');
    insert into user_management_positions (user_id, management_position_id) values (501, 801), (502, 801);
    insert into duty_rooms (id, code, name) values (901, 'P1', 'Phòng 1');
    insert into duty_shift_types (id, code, name, start_time, end_time) values (902, 'S1', 'Sáng', '07:00', '11:00');
    insert into duty_roles (id, code, name) values (903, 'R1', 'Bác sĩ');
    insert into duty_periods (id, name, start_date, end_date, lock_at) values (904, 'Kỳ', '2026-01-01', '2026-01-07', now());
    insert into duty_slots (period_id, duty_date, room_id, shift_id, role_id) values (904, '2026-01-01', 901, 902, 903), (904, '2026-01-02', 901, 902, 903);`);
  const db = drizzle(pg, { schema });
  const q = { page: 1, pageSize: 200, limit: 200, offset: 0 } as never;
  const make = <T>(C: unknown) => new (C as new (...a: unknown[]) => T)({ db }, {}, {}, {});
  const roles = make<RolesService>(RolesService);
  const by = (rows: unknown[], code: string) => (rows as { code: string }[]).find((r) => r.code === code) as Record<string, unknown>;
  const list = (await roles.list(q)).items;
  assert.deepEqual([by(list, 'V1').userCount, by(list, 'V2').userCount], [3, 1]);
  const matrix = (await roles.matrix()) as unknown as { roles: unknown[] };
  assert.deepEqual([by(matrix.roles, 'V1').userCount, by(matrix.roles, 'V2').userCount], [3, 1]);
  assert.equal(by((await make<ManagementPositionsService>(ManagementPositionsService).list(q) as { items: unknown[] }).items, 'CV1').userCount, 2);
  const duty = make<Record<string, (q: never) => Promise<{ items: unknown[] }>>>(DutyCatalogService);
  for (const [fn, code] of [['listRooms', 'P1'], ['listShifts', 'S1'], ['listRoles', 'R1']]) assert.equal(by((await duty[fn](q)).items, code).slotCount, 2, fn);
});
