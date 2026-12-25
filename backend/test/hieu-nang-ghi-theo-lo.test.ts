/** Ghi/tính theo lô phải cho đúng kết quả như khi làm từng dòng (test chạy đạt trên cả mã cũ lẫn mã mới). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../src/db/schema';
import { ReportsService } from '../src/modules/reports/reports.service';
import { DutyService } from '../src/modules/duty/duty.service';
import { Icd10Service } from '../src/modules/icd10/icd10.service';

const make = <T>(C: unknown, ...a: unknown[]) => new (C as new (...x: unknown[]) => T)(...a);

test('số liệu báo cáo, sao chép lịch và nhập ICD10 theo lô giữ nguyên kết quả', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const dir = resolve(__dirname, '../drizzle');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort())
    for (const part of readFileSync(join(dir, f), 'utf8').split('--> statement-breakpoint')) if (part.trim()) await pg.exec(part);
  await pg.exec(`
    insert into departments (id, code, name) values (901, 'KA', 'Khoa A');
    insert into users (id, username, password_hash, full_name, active) values (901, 'a', 'x', 'A', true), (902, 'b', 'x', 'B', true), (903, 'c', 'x', 'C', false);
    insert into report_templates (id, department_id, code, name) values (901, 901, 'M1', 'Mẫu');
    insert into report_sections (id, template_id, title) values (901, 901, 'Phần');
    insert into report_columns (template_id, col_key, label, kind) values (901, 'c1', 'Cột', 'INPUT');`);
  const aggs = ['SUM', 'AVG', 'MIN', 'MAX', 'FIRST', 'LAST'];
  for (const [i, agg] of aggs.entries()) await pg.exec(`insert into report_rows (id, section_id, row_label, agg) values (${901 + i}, 901, '${agg}', '${agg}')`);
  const db = drizzle(pg, { schema });
  const dbs = { db, transaction: (fn: never) => db.transaction(fn) };
  const user = { id: 901, username: 'a', fullName: 'A', isSuperAdmin: true, dataScope: 'ALL', departmentIds: [], permissions: [] } as never;

  /* Báo cáo */
  const cache = { get: async () => null, set: async () => undefined, delByPrefix: async () => 0 };
  const rep = make<ReportsService>(ReportsService, dbs, cache, { log: async () => undefined }, { publish: () => undefined });
  const save = (entryDate: string, values: [number, number, string?][]) =>
    rep.upsertEntries({ templateId: 901, entryDate, values: values.map(([rowId, value, note]) => ({ rowId, colKey: 'c1', value, note })) } as never, user);
  const all = (v: number): [number, number][] => aggs.map((_, i) => [901 + i, v]);
  assert.equal((await save('2026-03-02', all(0.1))).created, 6);
  await save('2026-03-03', all(0.2));
  await save('2026-03-04', all(0));
  await save('2026-03-05', all(7));
  const r = await save('2026-03-05', [[901, 0.3, "ghi 'chú'"], [902, 0.3], [903, 0.3], [904, 0.3], [905, 0.3], [906, 0.3], [901, 0.4]]);
  assert.deepEqual([r.created, r.updated], [0, 7]);
  assert.equal((await save('2026-03-05', [[902, 0.3]])).updated, 0); // không đổi thì không ghi
  const raw = await pg.query<{ value: number; note: string; updated_by: number }>(`select value, note, updated_by from report_entries where row_id = 901 and entry_date = '2026-03-05'`);
  assert.deepEqual(raw.rows, [{ value: 0.4, note: '', updated_by: 901 }]); // gửi hai lần một ô: lần sau thắng
  assert.equal((await pg.query<{ n: number }>('select count(*)::int n from report_entry_audits')).rows[0].n, 31);
  const built = await rep.buildReport({ templateId: 901, period: 'range', dateFrom: '2026-03-01', dateTo: '2026-03-31' } as never, user);
  const cells = built.sections[0].blocks.flatMap((b) => b.rows).map((x) => x.cells[0]);
  assert.deepEqual(cells.map((c) => c.value), [0.1 + 0.2 + 0 + 0.4, (0.1 + 0.2 + 0 + 0.3) / 4, 0, 0.3, 0.1, 0.3]);
  assert.deepEqual([built.entryCount, built.completeness.daysWithData, (cells[0] as { samples?: number }).samples], [24, 4, 3]);

  /* Sao chép lịch */
  await pg.exec(`
    insert into duty_rooms (id, code, name) values (901, 'P1', 'P1'), (902, 'P2', 'P2');
    update duty_rooms set active = false where id = 902;
    insert into duty_shift_types (id, code, name, start_time, end_time) values (901, 'ZS', 'Sáng', '07:00', '11:00');
    insert into duty_roles (id, code, name) values (901, 'ZR', 'BS');
    insert into duty_periods (id, name, start_date, end_date, lock_at) values (901, 'Cũ', '2026-01-05', '2026-01-11', now()), (902, 'Mới', '2026-01-12', '2026-01-18', now());
    insert into duty_slots (id, period_id, duty_date, room_id, shift_id, role_id) values (901, 901, '2026-01-05', 901, 901, 901), (902, 901, '2026-01-07', 901, 901, 901), (903, 901, '2026-01-06', 902, 901, 901);
    insert into duty_assignments (slot_id, user_id, note) values (901, 901, 'giữ'), (902, 902, ''), (902, 903, ''), (903, 901, '');`);
  const duty = make<{ copyPeriodSlots(...a: unknown[]): Promise<unknown> }>(DutyService, dbs, {}, {});
  assert.deepEqual(await db.transaction((tx) => duty.copyPeriodSlots(tx, 901, 901, 902, '2026-01-12', '2026-01-18', true)), { copiedSlots: 2, copiedAssignments: 2 });
  const copied = await pg.query(`select s.duty_date::text d, a.user_id u, a.note n from duty_slots s join duty_assignments a on a.slot_id = s.id where s.period_id = 902 order by 1`);
  assert.deepEqual(copied.rows, [{ d: '2026-01-12', u: 901, n: 'Sao chép: giữ' }, { d: '2026-01-14', u: 902, n: 'Sao chép từ tuần trước' }]);
  assert.deepEqual(await db.transaction((tx) => duty.copyPeriodSlots(tx, 901, 901, 902, '2026-01-12', '2026-01-18', true)), { copiedSlots: 0, copiedAssignments: 0 });

  /* ICD10 */
  const icd = make<Icd10Service>(Icd10Service, dbs);
  await pg.exec('delete from icd10_codes');
  await icd.importApply([{ code: 'A00', name: 'Bệnh tả' }]);
  await pg.exec(`update icd10_codes set created_at = now() - interval '1 day'`);
  const rows = [{ code: 'A00', name: 'Bệnh tả mới' }, { code: 'A01', name: 'Thương hàn' }, { code: 'A01', name: 'Trùng' }, { code: '', name: '' }];
  const pre = await icd.importPreview(rows);
  assert.deepEqual([pre.create, pre.update, pre.dupInFile, pre.invalid, pre.items.map((x: { status: string }) => x.status)], [1, 1, 1, 1, ['update', 'create', 'dup-file', 'invalid']]);
  assert.deepEqual(await icd.importApply(rows), { created: 1, updated: 1, skipped: 2 });
  assert.deepEqual((await pg.query('select code, name from icd10_codes order by code')).rows, [{ code: 'A00', name: 'Bệnh tả mới' }, { code: 'A01', name: 'Thương hàn' }]);
});
