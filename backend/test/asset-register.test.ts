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
  for (const migration of ['0000_init_khoi_tao.sql', '0006_phan_he_tai_san.sql', '0049_so_thiet_bi_cntt.sql', '0050_so_thiet_bi_lien_ket.sql']) {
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

async function registerDb(t: { after: (fn: () => unknown) => void }, before?: (pg: PGlite) => Promise<void>) {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  for (const migration of ['0000_init_khoi_tao.sql', '0006_phan_he_tai_san.sql', '0049_so_thiet_bi_cntt.sql']) {
    await pg.exec(readFileSync(resolve(__dirname, '../drizzle', migration), 'utf8'));
  }
  await before?.(pg);
  await pg.exec(readFileSync(resolve(__dirname, '../drizzle', '0050_so_thiet_bi_lien_ket.sql'), 'utf8'));
  const db = drizzle(pg, { schema });
  const svc = new AssetsService({ db } as unknown as DbService, { publish() {} } as never);
  const register = new AssetRegisterService({ db } as unknown as DbService, svc);
  const admin = { id: 1, fullName: 'Test', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;
  return { pg, db, register, admin };
}

const legacyHeader = [
  'STT', 'Mã Nhóm', 'Khoa', 'Vị trí cụ thể', 'Loại máy', 'Tên máy BV', 'Đơn Giá', 'Nguồn cấp Máy móc trang thiết bị',
  'Nguồn kinh phí', 'Ngày Lắp máy', 'Tình Trạng', 'Số lượng KK ngày 01.1.2024', 'Số lượng tăng giảm › Tăng',
  'Số lượng tăng giảm › Giảm', 'Số lượng KK 0h ngày 01.01.2025 › Thực tế kiểm kê › SL thực tế',
  'Số lượng KK 0h ngày 01.01.2025 › Thực tế kiểm kê › Thành tiền', 'Phân cấp chất lượng › 1', 'Phân cấp chất lượng › 3',
  'SL không thích hợp với n.vụ › Xin thanh lý', 'Ghi chú', '',
];

test('DSMay links existing departments via dskhoa, never creates departments, fills cost/status/location/funding', async (t) => {
  const { pg, db, register, admin } = await registerDb(t);
  await pg.exec(`insert into departments (code, name) values ('A1', 'Khoa Nội tổng hợp'), ('DTB', 'Khoa Dược - Trang bị');`);
  const grid = [
    legacyHeader,
    ['1', 'C063', 'A1', 'P. 05', 'máy tính', 'A1_01', '15.400.000', 'mua lẻ', 'Trên cấp', '20/11/2023', 'Sừa chữa', '1', '', '', '1', '15400000', '', '1', '0', 'Sai', ''],
    ['2', 'C063', 'DU', 'Kho', 'Máy Tính', 'DU_01', '', 'BQP cấp', 'BV tự cân đối', '', 'Di chuyển', '1', '', '1', '0', '0', '', '', '1', '', 'Thu hồi bàn giao'],
    ['3', 'P015', 'ZZ', 'P. 9', 'Máy in', 'ZZ_01', '8800000', '', '', '', '', '1', '', '', '1', '8800000', '1', '', '0', '', ''],
  ];
  const extras = {
    models: [{ code: 'C063', name: 'Core i3-13100', group: 'Máy tính', unit: 'Cái', unitPrice: 15000000, order: 1 }],
    khoa: [{ code: 'DU', fullName: 'KHOA DƯỢC TRANG BỊ', shortName: 'Khoa D-TB', admin: '', head: '' }],
  };
  const deptsBefore = (await db.select().from(schema.departments)).length;
  const dry = await register.import(grid, { dryRun: true, updateExisting: false }, admin, undefined, extras);
  assert.equal(dry.summary.error, 0);
  const deps = (dry.summary as { mapping: { departments: { value: string; target: { via: string } | null }[] } }).mapping.departments;
  assert.equal(deps.find((d) => d.value === 'DU')?.target?.via, 'dskhoa');
  assert.equal(deps.find((d) => d.value === 'ZZ')?.target, null);
  assert.equal((await db.select().from(schema.assets)).length, 0);
  await register.import(grid, { dryRun: false, updateExisting: false }, admin, undefined, extras);
  assert.equal((await db.select().from(schema.departments)).length, deptsBefore, 'không tạo khoa mới');
  const rows = await db.select().from(schema.assets).orderBy(schema.assets.id);
  const [a1, du, zz] = rows;
  const depts = await db.select().from(schema.departments);
  assert.equal(a1.departmentId, depts.find((d) => d.code === 'A1')!.id);
  assert.equal(du.departmentId, depts.find((d) => d.code === 'DTB')!.id);
  assert.equal(zz.departmentId, null);
  assert.equal(a1.status, 'DANG_SU_DUNG');
  assert.equal(du.status, 'CHO_THANH_LY');
  assert.equal(zz.status, 'TRONG_KHO');
  assert.equal(a1.originalCost, 15400000);
  assert.equal(du.originalCost, 15000000, 'Đơn giá trống lấy theo DMMay');
  assert.equal(a1.inUseDate, '2023-11-20');
  assert.equal(a1.acquisitionDate, '2023-11-20');
  assert.equal(a1.condition, 'TRUNG_BINH');
  const funds = await db.select().from(schema.assetFundingSources);
  assert.equal(a1.fundingSourceId, funds.find((f) => f.code === 'NSNN')!.id);
  assert.equal(du.fundingSourceId, funds.find((f) => f.code === 'QPTSN')!.id);
  const cats = await db.select().from(schema.assetCategories);
  assert.equal(a1.categoryId, cats.find((c) => c.code === 'CNTT-MT')!.id);
  assert.equal(zz.categoryId, cats.find((c) => c.code === 'VP-IN')!.id);
  const loc = (await db.select().from(schema.assetLocations)).find((l) => l.id === a1.locationId)!;
  assert.equal(loc.departmentId, a1.departmentId);
  assert.equal(loc.code, 'A1-P05');
  assert.equal(zz.locationId, null, 'không tạo vị trí khi chưa đối chiếu khoa');
  const sheet = await register.sheet({}, admin);
  const cellsA1 = sheet.rows[0].cells;
  assert.equal(cellsA1[field('Tình Trạng')], 'Sửa chữa');
  assert.equal(cellsA1[field('Nguồn cấp Máy móc trang thiết bị')], 'Mua lẻ');
  assert.equal(cellsA1[field('Loại máy')], 'Máy tính');
  assert.equal(cellsA1[field('Ghi chú')], undefined, '"Sai" là kết quả công thức');
  assert.equal(sheet.rows[1].cells[field('Tình Trạng')], 'Chuyển Khoa');
  assert.equal(sheet.rows[1].cells[field('Ghi chú')], 'Thu hồi bàn giao', 'cột không tiêu đề gộp vào Ghi chú');
  assert.ok(!sheet.columns.some((c) => c.path.startsWith('Mở rộng › Cột')));
  assert.equal((await db.select().from(schema.assetModels)).length, 1);
  const aliases = await db.select().from(schema.assetRegisterAliases);
  assert.deepEqual(aliases.map((a) => a.alias), ['DU']);

  // Đối chiếu thủ công ZZ → A1 rồi liên kết lại dữ liệu cũ: chỉ điền chỗ trống.
  await register.setAlias({ kind: 'DEPT', alias: 'ZZ', targetId: a1.departmentId }, admin);
  const mapping = await register.mapping(admin);
  assert.equal(mapping.departments.find((d) => d.value === 'ZZ')?.target?.via, 'alias');
  await register.relink(admin, false);
  const [, , zz2] = await db.select().from(schema.assets).orderBy(schema.assets.id);
  assert.equal(zz2.departmentId, a1.departmentId);
  assert.equal(zz2.status, 'DANG_SU_DUNG');
  assert.ok(zz2.locationId);
  assert.equal((await db.select().from(schema.departments)).length, deptsBefore);

  // KK_THTB
  const summary = await register.summary({}, admin);
  const it = summary.sections.flatMap((s) => s.items).find((i) => i.code === 'C063')!;
  assert.equal(it.totals.open, 2);
  assert.equal(it.totals.actual, 1);
  assert.equal(it.totals.dec, 1);
});

test('DSMay legacy rows: relink fills only blanks, locked assets keep controlled fields, formulas recompute on web edit', async (t) => {
  const { pg, db, register, admin } = await registerDb(t, async (pg) => {
    // Dữ liệu cũ nhập bằng bản 0049: chưa liên kết khoa, có cột rác "Mở rộng › Cột 38".
    await pg.exec(`insert into assets (code, name, status) values ('DS-OLD-1', 'A1_09', 'TRONG_KHO'), ('DS-OLD-2', 'A1_10', 'TRONG_KHO');
      insert into asset_register_columns (path) values ('Mở rộng › Cột 38');
      insert into asset_register_rows (asset_id, cells) select id, jsonb_build_object(
        'Nhận diện › Mã Nhóm', 'C007', 'Sử dụng › Khoa', 'A1', 'Nhận diện › Loại máy', 'Máy tính', 'Nhận diện › Tên máy BV', name,
        'Nguồn gốc › Đơn Giá', '9130000', 'Mở rộng › Cột 38', 'Thu hồi', 'Ghi chú › Ghi chú', 'Cũ',
        'Mở rộng › Số lượng KK ngày 01.1.2024', '1',
        'Số lượng KK 0h ngày 01.01.2025 › Thực tế kiểm kê › SL thực tế', '1') from assets;`);
  });
  const [old] = await db.select().from(schema.assetRegisterRows).limit(1);
  assert.equal(old.cells['Ghi chú › Ghi chú'], 'Cũ · Thu hồi', 'migration 0050 gộp cột rác vào Ghi chú');
  assert.equal(old.cells['Mở rộng › Cột 38'], undefined);
  await pg.exec(`insert into departments (code, name) values ('KNTH', 'Khoa Nội tổng hợp'), ('K2', 'Khoa khác');`);
  const [locked] = await db.select().from(schema.assets).where(eq(schema.assets.code, 'DS-OLD-2'));
  await pg.exec(`insert into asset_depreciation_runs (id, period, period_type) values (1, '2025', 'YEAR');
    insert into asset_depreciation_lines (run_id, asset_id, method) values (1, ${locked.id}, 'STRAIGHT_LINE_YEARLY');`);
  // A1 không trùng mã/tên khoa nào → khớp nhờ dskhoa mặc định (KHOA NỘI TỔNG HỢP).
  const dry = await register.relink(admin, true);
  assert.equal(dry.summary.error, 0);
  await register.relink(admin, false);
  const [a, b] = await db.select().from(schema.assets).orderBy(schema.assets.id);
  const knth = (await db.select().from(schema.departments)).find((d) => d.code === 'KNTH')!;
  assert.equal(a.departmentId, knth.id);
  assert.equal(a.status, 'DANG_SU_DUNG');
  assert.equal(a.originalCost, 9130000);
  assert.equal(b.departmentId, null, 'tài sản đã chốt khấu hao không bị đổi khoa');
  assert.equal(b.originalCost, 0);
  assert.equal(b.status, 'TRONG_KHO');
  // Người dùng sửa trên hồ sơ → liên kết lại không ghi đè.
  await db.update(schema.assets).set({ originalCost: 1 }).where(eq(schema.assets.id, a.id));
  await register.relink(admin, false);
  assert.equal((await db.select().from(schema.assets).where(eq(schema.assets.id, a.id)))[0].originalCost, 1);
  // Web: sửa KK đầu kỳ/Tăng → SL thực tế, Thành tiền tự tính như Excel.
  const row = (await register.sheet({}, admin)).rows[0];
  const open = 'Mở rộng › Số lượng KK ngày 01.1.2024';
  const inc = 'Số lượng tăng giảm › Tăng';
  const saved = await register.save({ previous: row.cells, cells: { ...row.cells, [open]: '2', [inc]: '1' } }, admin, row.id);
  assert.equal(saved.cells?.['Số lượng KK 0h ngày 01.01.2025 › Thực tế kiểm kê › SL thực tế'], '3');
  assert.equal(saved.cells?.['Số lượng KK 0h ngày 01.01.2025 › Thực tế kiểm kê › Thành tiền'], '27390000');
  // Tiêu chí mới có kiểu và danh sách chọn.
  const col = await register.saveColumn({ path: 'Bảo mật › Antivirus', dataType: 'select', options: ['Có', 'Không', 'Có'] });
  assert.deepEqual(col?.options, ['Có', 'Không']);
  await assert.rejects(register.saveColumn({ path: 'Antivirus' }));
});

test('DSMay export keeps the Excel layout and re-imports without changes', async (t) => {
  const { pg, register, admin } = await registerDb(t);
  await pg.exec(`insert into departments (code, name) values ('A1', 'Khoa Nội tổng hợp');`);
  const grid = [
    legacyHeader,
    ['1', 'C063', 'A1', 'P. 05', 'Máy tính', 'A1_01', '15400000', 'Mua lẻ', 'Trên cấp', '20/11/2023', 'Lắp mới', '1', '1', '', '2', '30800000', '2', '', '0', 'Ghi', ''],
  ];
  await register.import(grid, { dryRun: false, updateExisting: false }, admin);
  const file = await register.workbook({}, admin);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.buffer as unknown as ArrayBuffer);
  const ws = book.getWorksheet('DSMay')!;
  assert.equal(ws.getCell('A1').value, 'Phụ lục 1.18');
  assert.equal(ws.getCell('A7').value, 'STT');
  assert.equal(ws.getCell('B10').value, 'B');
  assert.equal(ws.getCell('A11').value, 1);
  const values = ws.getRow(11).values as ExcelJS.CellValue[];
  assert.ok(values.some((v) => typeof v === 'object' && v && 'formula' in v), 'giữ công thức SL thực tế / Thành tiền');
  for (const name of ['KK_THTB', 'DMMay', 'dskhoa', 'DS thanh ly', 'Hướng dẫn']) assert.ok(book.getWorksheet(name), name);
  const back = await register.import((await readTabularSheet(file.buffer, 'so.xlsx', 'DSMay')).grid, { dryRun: true, updateExisting: true }, admin);
  assert.equal(back.summary.error, 0);
  assert.equal(back.summary.update, 1);
  const original = parseDsMay(grid).rows[0].cells;
  const reparsed = parseDsMay((await readTabularSheet(file.buffer, 'so.xlsx', 'DSMay')).grid).rows[0].cells;
  assert.deepEqual(reparsed, original);
});
