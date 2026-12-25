/** Danh sách công việc hai bước và tìm nhật ký qua chỉ mục phải cho đúng kết quả như cách cũ. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../src/db/schema';
import { AuditService } from '../src/modules/audit/audit.service';
import { TasksService } from '../src/modules/tasks/tasks.service';

// Gói chỉ khai kiểu cho moduleResolution mới hơn cấu hình dự án nên nạp bằng require.
const { pg_trgm } = require('@electric-sql/pglite/contrib/pg_trgm');

test('phân trang không trùng/sót, số đếm đúng, tìm nhật ký dùng chỉ mục', async (t) => {
  const pg = await PGlite.create({ extensions: { pg_trgm } });
  t.after(() => pg.close());
  const dir = resolve(__dirname, '../drizzle');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort())
    for (const part of readFileSync(join(dir, f), 'utf8').split('--> statement-breakpoint')) if (part.trim()) await pg.exec(part);
  await pg.exec(`
    insert into users (id, username, password_hash, full_name) values (901, 'ql', 'x', 'Quản lý');
    insert into tasks (id, code, title, status, assigner_id, assignee_id, created_by, updated_at)
      select g, 'CV' || g, 'Việc ' || g, 'ASSIGNED', 901, 901, 901, timestamptz '2026-01-01' + (g / 10) * interval '1 hour' from generate_series(1, 95) g;
    insert into task_checklist_items (task_id, content, done) values (95, 'a', true), (95, 'b', false);
    insert into task_comments (task_id, user_id, content) values (95, 901, 'c');
    insert into audit_logs (username, full_name, action, module, entity, entity_id, description)
      select 'nv' || g, 'Họ Tên', 'UPDATE', 'X', 'phieu', g::text, 'Sửa phiếu ' || g from generate_series(1, 3000) g;
    insert into audit_logs (username, full_name, action, module, entity, entity_id, description) values ('la_100%', 'Khác', 'UPDATE', 'X', 'e', '', '');
    analyze;`);
  const db = drizzle(pg, { schema });
  const Tasks = TasksService as unknown as new (...a: unknown[]) => TasksService;
  const tasks = new Tasks({ db }, {}, {}, {}, {}, {});
  const user = { id: 901, isSuperAdmin: true, dataScope: 'ALL', permissions: [], departmentIds: [], roles: [] } as never;
  const seen: number[] = [];
  for (const page of ['1', '2', '3']) {
    const r = await tasks.list(user, { page, pageSize: '40' } as never);
    assert.equal(r.total, 95);
    seen.push(...r.items.map((x) => x.id));
    if (page === '1') assert.deepEqual([r.items[0].id, r.items[0].checklistTotal, r.items[0].checklistDone, r.items[0].commentCount, r.items[0].assigneeName], [95, 2, 1, 1, 'Quản lý']);
  }
  assert.deepEqual(seen, Array.from({ length: 95 }, (_, i) => 95 - i));

  const audit = new AuditService({ db } as never);
  const find = async (q: string) => (await audit.search({ q, limit: 20, pageSize: 20, offset: 0, page: 1 } as never)).total;
  assert.equal(await find('nv2999'), 1);
  assert.equal(await find('PHIẾU 1234'), 1);
  assert.equal(await find('100%'), 1); // ký tự % là chữ thường, không phải đại diện
  await pg.exec('set enable_seqscan = off'); // bảng thử nhỏ, cần biết chỉ mục có khớp biểu thức không
  const plan = await pg.query(`explain select id from audit_logs where ("audit_logs"."description" || ' ' || "audit_logs"."username" || ' ' || "audit_logs"."full_name" || ' ' || "audit_logs"."entity" || ' ' || "audit_logs"."entity_id") ilike '%nv2999%'`);
  assert.match(JSON.stringify(plan.rows), /audit_logs_search_trgm_idx/);
});
