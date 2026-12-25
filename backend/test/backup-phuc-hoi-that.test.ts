/** Sao lưu → sửa/xoá → phục hồi thật trên đủ migration, đối chiếu từng dòng mọi bảng. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { DbService } from '../src/db/db.service';
import { BackupsService } from '../src/modules/backups/backups.service';
import { dropTableSql, parseDumpToc, planNewerSchema } from '../src/modules/backups/backup-v2';
import { writeBackup } from '../src/modules/backups/backup-writer';

const DIR = resolve(__dirname, '../drizzle');
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();

async function migrate(pg: PGlite, files: string[]) {
  await pg.exec(`create table if not exists _qlbs_migrations (name text primary key, checksum text not null, applied_at timestamptz not null default now(), duration_ms integer not null default 0)`);
  for (const f of files) {
    for (const part of readFileSync(join(DIR, f), 'utf8').split('--> statement-breakpoint')) if (part.trim()) await pg.exec(part);
    await pg.query(`insert into _qlbs_migrations (name, checksum) values ($1, 'x')`, [f]);
  }
}

const tablesOf = async (pg: PGlite) =>
  (await pg.query<{ t: string }>(`select tablename as t from pg_tables where schemaname = 'public' order by 1`)).rows.map((r) => r.t);

/** Toàn bộ nội dung từng bảng, sắp theo chính nội dung nên không phụ thuộc thứ tự lưu. */
async function snapshot(pg: PGlite) {
  const out: Record<string, string[]> = {};
  for (const t of await tablesOf(pg)) {
    out[t] = (await pg.query<{ r: string }>(`select to_jsonb(x)::text as r from "${t}" x order by 1`)).rows.map((r) => r.r);
  }
  return out;
}

async function seed(pg: PGlite) {
  await pg.exec(`
    insert into departments (code, name) values ('K1', 'Khoa Một'), ('K2', 'Khoa Hai');
    insert into users (username, password_hash, full_name, department_id)
      select 'nv' || g, 'x', 'Nhân viên số ' || g || E' – "nháy" \\\\ xuống\\ndòng', (select min(id) from departments) from generate_series(1, 60) g;
    insert into asset_categories (code, name) values ('MT-T', 'Máy tính thử');
    insert into assets (code, name, category_id, original_cost)
      select 'TS' || g, 'Máy ' || g, (select id from asset_categories where code = 'MT-T'), 12345678.25 + g from generate_series(1, 1500) g;
    insert into notifications (user_id, title, body) select id, 'Thông báo', '' from users;
  `);
}

const service = (pg: PGlite) =>
  new BackupsService({ db: drizzle(pg) } as unknown as DbService, ...([{}, {}, {}, {}, {}, {}, {}] as unknown as [never, never, never, never, never, never, never])) as unknown as {
    applyRestore(data: unknown, safety?: string): Promise<{ rows: number }>;
  };

const read = (file: string) => JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));

test('sao lưu, xoá sửa rồi phục hồi: mọi bảng giống hệt từng dòng, bộ đếm chạy tiếp, bản an toàn dùng được', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qlbs-phuc-hoi-'));
  const pg = await PGlite.create();
  t.after(async () => { await pg.close(); rmSync(dir, { recursive: true, force: true }); });
  await migrate(pg, FILES);
  await seed(pg);
  const before = await snapshot(pg);
  assert.ok(before.asset_depreciation_rules.length > 0);
  await writeBackup(drizzle(pg) as never, join(dir, 'a.json.gz'));

  await pg.exec(`
    delete from notifications; delete from assets where id % 3 = 0;
    update assets set name = 'bị sửa', original_cost = 0; update users set full_name = 'bị sửa';
    delete from asset_depreciation_rules; insert into departments (code, name) values ('MOI', 'Thêm sau sao lưu');
  `);
  const damaged = await snapshot(pg);
  await service(pg).applyRestore(read(join(dir, 'a.json.gz')), join(dir, 'an-toan.json.gz'));
  assert.deepEqual(await snapshot(pg), before);

  const max = (await pg.query<{ m: number }>('select max(id) as m from assets')).rows[0].m;
  const next = await pg.query<{ id: number }>(`insert into assets (code, name, category_id) select 'SAU', 'Sau phục hồi', category_id from assets limit 1 returning id`);
  assert.equal(next.rows[0].id, max + 1);

  // Bản an toàn đưa được về đúng trạng thái ngay trước khi phục hồi.
  await service(pg).applyRestore(read(join(dir, 'an-toan.json.gz')));
  assert.deepEqual(await snapshot(pg), damaged);
});

test('bản sao lưu hỏng giữa chừng: quay lui toàn bộ, không mất dòng nào', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qlbs-phuc-hoi-'));
  const pg = await PGlite.create();
  t.after(async () => { await pg.close(); rmSync(dir, { recursive: true, force: true }); });
  await migrate(pg, FILES);
  await seed(pg);
  await writeBackup(drizzle(pg) as never, join(dir, 'a.json.gz'));
  const before = await snapshot(pg);
  const bad = read(join(dir, 'a.json.gz'));
  bad.tables.assets[5].category_id = 999999;
  await assert.rejects(service(pg).applyRestore(bad), /khoá ngoại/);
  assert.deepEqual(await snapshot(pg), before);
});

test('bản sao lưu từ phiên bản trước (chưa có bảng quy định hao mòn) vẫn phục hồi được', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qlbs-phuc-hoi-'));
  const old = await PGlite.create();
  const now = await PGlite.create();
  t.after(async () => { await old.close(); await now.close(); rmSync(dir, { recursive: true, force: true }); });
  const oldFiles = FILES.filter((f) => f < '0075');
  await migrate(old, oldFiles);
  await seed(old);
  await writeBackup(drizzle(old) as never, join(dir, 'cu.json.gz'));
  await migrate(now, FILES);
  const rules = (await snapshot(now)).asset_depreciation_rules;

  await service(now).applyRestore(read(join(dir, 'cu.json.gz')));
  const after = await snapshot(now);
  assert.equal(after.assets.length, 1500);
  assert.deepEqual(after.users, (await snapshot(old)).users);
  assert.deepEqual(after.asset_depreciation_rules, rules);

  // Đường pg_restore: dựng mục lục như `pg_restore --list` của bản cũ rồi gỡ đúng những gì --clean sẽ gỡ.
  const oldFks = (await old.query<{ c: string; n: string }>(`select cl.relname c, k.conname n from pg_constraint k join pg_class cl on cl.oid = k.conrelid where k.contype = 'f'`)).rows;
  const oldTables = await tablesOf(old);
  const toc = parseDumpToc([
    ';', ...oldTables.map((x, i) => `${i + 1}; 1259 ${i} TABLE public ${x} qlbs`),
    '900; 0 5 TABLE DATA public assets qlbs',
    ...oldFks.map((k, i) => `${i + 1000}; 2606 ${i} FK CONSTRAINT public ${k.c} ${k.n} qlbs`),
  ].join('\n'));
  assert.equal(toc.tables.size, oldTables.length);
  const oldViews = (await old.query<{ v: string }>(`select viewname as v from pg_views where schemaname = 'public'`)).rows;
  const clean = [
    ...oldViews.map((x) => `drop view if exists public."${x.v}" cascade`), // pg_restore gỡ view theo đúng thứ tự phụ thuộc
    ...oldFks.map((k) => `alter table if exists only public."${k.c}" drop constraint if exists "${k.n}"`),
    ...oldTables.map((x) => `drop table if exists public."${x}"`),
  ].join(';');
  const plan = await planNewerSchema(drizzle(now) as never, toc);
  assert.deepEqual(plan.extraTables, ['asset_depreciation_policies', 'asset_depreciation_rules']);
  await assert.rejects(now.exec(`begin; ${clean}; commit`).catch((e) => { throw new Error(`${e.message} ${e.detail}`); }), /asset_depreciation|asset_books/); // lỗi trước khi sửa
  await now.exec('rollback');

  const defs = `select conrelid::regclass::text || conname || pg_get_constraintdef(oid) as d from pg_constraint order by 1`;
  const original = (await now.query(defs)).rows;
  for (const q of plan.dropForeignKeys) await now.exec(q);
  for (const q of plan.restoreForeignKeys) await now.exec(q);
  assert.deepEqual((await now.query(defs)).rows, original, 'phục hồi lỗi thì ràng buộc trở lại y như cũ');

  for (const q of plan.dropForeignKeys) await now.exec(q);
  await now.exec(`begin; ${clean}; commit`);
  for (const x of plan.extraTables) await now.exec(dropTableSql(x));
  assert.deepEqual(await tablesOf(now), []);
});
