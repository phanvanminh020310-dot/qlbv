import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { eq } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AccessContext } from '../src/common/types/access-context';
import type { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { AssetRegisterService } from '../src/modules/assets/asset-register.service';
import { AssetsService } from '../src/modules/assets/assets.service';
import { field, parseDsMay } from '../src/modules/assets/ds-may';
import { keyedWorkbook } from '../src/modules/assets/keyed-workbook';
import { readTabularSheet } from '../src/modules/users/user-import.parser';

test('DSMay: merged headers, zero formula cache, repeat group codes and stable workbook keys', async () => {
  const book = new ExcelJS.Workbook();
  const cover = book.addWorksheet('DMMay');
  for (let i = 0; i < 20; i++) cover.addRow(['Model']);
  const sheet = book.addWorksheet('dSmAy');
  sheet.addRow(['STT', 'Mã Nhóm', 'Loại máy', 'Khoa', 'Kiểm kê']);
  sheet.addRow(['', '', '', '', 'Thực tế']);
  for (const col of 'ABCD') sheet.mergeCells(col + '1:' + col + '2');
  sheet.addRow(['A', 'B', 'C', 'D', '1']);
  sheet.addRow([1, 'PC', 'Máy tính', 'K1', { formula: '1-1', result: 0 }]);
  sheet.addRow([2, 'PC', 'Máy tính', 'K1', 2]);
  const raw = Buffer.from(await book.xlsx.writeBuffer());
  const parse = async (buf: Buffer) => parseDsMay((await readTabularSheet(buf, 'test.xlsx', 'DSMay')).grid);
  const result = await parse(raw);
  assert.deepEqual(
    result.rows.map((r) => r.line),
    [4, 5],
  );
  assert.equal(result.rows[0].cells['Kiểm kê › Thực tế'], '0');
  assert.notEqual(result.rows[0].code, result.rows[1].code);
  const stamped = await keyedWorkbook(raw, 'test.xlsx');
  const next = await parse(stamped);
  assert.deepEqual(next.rows, result.rows);
  const copy = new ExcelJS.Workbook();
  await copy.xlsx.load(stamped as unknown as ArrayBuffer);
  assert.equal(copy.worksheets[0].rowCount, 20);
  assert.equal(copy.worksheets[1].getCell('E4').formula, '1-1');
  assert.equal(copy.worksheets[1].getCell('F1').value, 'Mã tài sản QLBV');
});

test('register import preserves scope, atomicity, legacy balances and stable codes', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  for (const migration of ['0000_init_khoi_tao.sql', '0006_phan_he_tai_san.sql', '0049_so_thiet_bi_cntt.sql']) {
    await pg.exec(readFileSync(resolve(__dirname, '../drizzle', migration), 'utf8'));
  }
  const db = drizzle(pg, { schema });
  const svc = new AssetsService({ db } as unknown as DbService, { publish() {} } as never);
  const register = new AssetRegisterService({ db } as unknown as DbService, svc);
  const admin = {
    id: 1,
    fullName: 'Test',
    permissions: [],
    departmentIds: [],
    isSuperAdmin: true,
  } as unknown as AccessContext;
  const limited = { ...admin, isSuperAdmin: false };
  const fixture = [
    ['Mã Nhóm', 'Loại máy', 'Tên máy BV', 'Mã tài sản QLBV', 'Trạng thái mạng › VLAN'],
    ['PC', 'Máy tính', 'Test A', 'TEST-A', '101'],
    ['PC', 'Máy tính', 'Test B', 'TEST-B', '102'],
  ];
  const create = { dryRun: false, updateExisting: false };
  const dry = await register.import(fixture, { ...create, dryRun: true }, limited);
  assert.equal(dry.summary.error, 2);
  assert.equal((await db.select().from(schema.assets)).length, 0);
  await register.import(fixture, create, admin);
  const first = (await register.list({}, admin)).items[0];
  assert.equal((await register.list({}, limited)).total, 0);
  assert.equal((await register.list({ q: '101' }, admin)).total, 1);
  assert.equal((await register.import(fixture, create, admin)).summary.error, 2);
  await register.import(fixture, { ...create, updateExisting: true }, admin);
  await register.save({ previous: first.cells, cells: { ...first.cells, [field('RAM')]: '32 GB' } }, admin, first.id);
  await assert.rejects(register.save({ previous: first.cells, cells: first.cells }, admin, first.id));
  assert.equal((await register.list({}, admin)).total, 2);
  // A write failure on the second record rolls back the first asset, register row and audit events.
  await pg.exec("ALTER TABLE assets ADD CONSTRAINT fixture_failure CHECK (code <> 'FAIL-B')");
  await assert.rejects(
    register.import([fixture[0], ['PC', 'Máy', 'A', 'NEW-A'], ['PC', 'Máy', 'B', 'FAIL-B']], create, admin),
  );
  assert.equal((await db.select().from(schema.assets).where(eq(schema.assets.code, 'NEW-A'))).length, 0);
});
