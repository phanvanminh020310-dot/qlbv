import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { eq, sql } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AccessContext } from '../src/common/types/access-context';
import type { DbService } from '../src/db/db.service';
import * as schema from '../src/db/schema';
import { AssetBooksService } from '../src/modules/assets/asset-books.service';
import { AssetIoService } from '../src/modules/assets/asset-io.service';
import { AssetTransactionsService } from '../src/modules/assets/asset-transactions.service';
import { AssetsService } from '../src/modules/assets/assets.service';

const MIGRATIONS = ['0000_init_khoi_tao.sql', '0006_phan_he_tai_san.sql', '0049_so_thiet_bi_cntt.sql', '0050_so_thiet_bi_lien_ket.sql'];
const admin = { id: 1, fullName: 'Quản trị', permissions: [], departmentIds: [], isSuperAdmin: true } as unknown as AccessContext;

async function setup(t: { after(fn: () => unknown): void }, beforeBooks?: (pg: PGlite) => Promise<void>) {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  const run = async (file: string) => {
    for (const part of readFileSync(resolve(__dirname, '../drizzle', file), 'utf8').split('--> statement-breakpoint')) await pg.exec(part);
  };
  for (const m of MIGRATIONS) await run(m);
  if (beforeBooks) await beforeBooks(pg);
  await run('0051_so_quan_ly_tai_san.sql');
  await run('0051_so_quan_ly_tai_san.sql'); // chạy lại không lỗi, không nhân đôi dữ liệu
  // 0053 thêm search_text/row_version + ràng buộc mà schema đang dùng — chạy 2 lần để chắc lặp lại an toàn
  await run('0053_tang_cuong_toan_ven_tai_san.sql');
  await run('0053_tang_cuong_toan_ven_tai_san.sql');
  await run('0054_bo_rang_buoc_xoa_mem_tai_san.sql');
  // Schema assets có cột enterprise kho/cơ sở; nạp các migration tương ứng cho SELECT * của Drizzle.
  for (const file of ['0055_asset_enterprise.sql','0056_asset_enterprise_complete.sql','0057_asset_partial_receipts.sql','0058_asset_receipt_serials.sql','0059_asset_receipt_warehouse.sql','0060_asset_purchase_order_lines.sql','0061_asset_purchase_technical_inspection.sql','0062_asset_receipt_classification.sql']) await run(file);
  // Bảng kiểm kê: mọi đường ghi tài sản đồng bộ đợt đang chạy nên cần đủ bảng + cột đồng bộ
  for (const file of ['0007_kiem_ke_tai_san.sql','0074_dong_bo_kiem_ke_tai_san.sql','0075_kiem_ke_dong_hieu_luc.sql']) await run(file);
  const db = drizzle(pg, { schema });
  const dbs = { db } as unknown as DbService;
  const realtime = { publish() {} } as never;
  const books = new AssetBooksService(dbs);
  const assets = new AssetsService(dbs, realtime, books);
  return { pg, db, books, assets, io: new AssetIoService(dbs, assets), txs: new AssetTransactionsService(dbs, assets, realtime) };
}

test('0051: sổ mặc định, chuyển dữ liệu DSMay cũ vào hồ sơ, chạy lại an toàn', async (t) => {
  const { db } = await setup(t, async (pg) => {
    await pg.exec(`
      INSERT INTO departments (id, code, name) VALUES (901, 'K1', 'Khoa Một');
      INSERT INTO asset_models (code, name, group_name, unit, unit_price) VALUES ('C001', 'Máy tính để bàn Dell', 'Máy tính', 'Bộ', 15000000);
      INSERT INTO assets (code, name, department_id) VALUES ('DS-ab12-1', 'A1_01', 901), ('TS-OLD-1', 'Bàn làm việc', 901);
      INSERT INTO asset_register_rows (asset_id, cells) SELECT id, '{"Nhận diện › Tên máy BV":"A1_01","Nhận diện › Mã Nhóm":"c001","Kỹ thuật › RAM":"8GB","Nguồn gốc › Nguồn cấp Máy móc trang thiết bị":"bqp cấp","Sử dụng › Cơ quan Quản lý":"Ban CNTT","Phân cấp chất lượng › 2":"1"}'::jsonb FROM assets WHERE code = 'DS-ab12-1';
    `);
  });
  const books = await db.select().from(schema.assetBooks);
  assert.deepEqual(books.map((b) => b.code).sort(), ['CHUNG', 'CNTT', 'DUOC_TB']);
  const byCode = new Map(books.map((b) => [b.code, b]));
  const [pc] = await db.select().from(schema.assets).where(eq(schema.assets.code, 'DS-ab12-1'));
  assert.equal(pc.bookId, byCode.get('CNTT')!.id);
  assert.equal(pc.hostname, 'A1_01');
  assert.equal(pc.name, 'Máy tính để bàn Dell', 'tên máy BV chuyển sang hostname, tên lấy theo mẫu máy');
  assert.equal(pc.acquisitionMethod, 'BQP cấp');
  assert.equal(pc.managingAgency, 'Ban CNTT');
  assert.equal(pc.qualityGrade, 2);
  assert.equal((pc.attributes as Record<string, unknown>).ram, '8GB');
  assert.ok(pc.modelId);
  const [desk] = await db.select().from(schema.assets).where(eq(schema.assets.code, 'TS-OLD-1'));
  assert.equal(desk.bookId, byCode.get('CHUNG')!.id);
  const events = await db.select().from(schema.assetEvents).where(eq(schema.assetEvents.assetId, pc.id));
  assert.equal(events.length, 1, 'chạy lại migration không ghi trùng lịch sử');
  // Bảng sổ cũ vẫn còn để đối chiếu
  assert.equal((await db.select().from(schema.assetRegisterRows)).length, 1);
});

test('mã tài sản theo sổ + loại, không đổi; chặn loại của sổ khác', async (t) => {
  const { db, assets } = await setup(t);
  const [cntt] = await db.select().from(schema.assetBooks).where(eq(schema.assetBooks.code, 'CNTT'));
  const [duoc] = await db.select().from(schema.assetBooks).where(eq(schema.assetBooks.code, 'DUOC_TB'));
  const [cat] = await db.insert(schema.assetCategories).values({ code: 'MAY_TINH', name: 'Máy tính', codePrefix: 'MT', bookId: cntt.id }).returning();
  const r = (await assets.create({ name: 'PC 1', categoryId: cat.id, copies: 2 }, admin)) as { ids: number[] };
  const codes = (await db.select({ code: schema.assets.code, bookId: schema.assets.bookId }).from(schema.assets)).map((a) => a.code).sort();
  assert.deepEqual(codes, ['CNTT-MT-000001', 'CNTT-MT-000002']);
  assert.equal(r.ids.length, 2);
  await assert.rejects(() => assets.create({ name: 'X', categoryId: cat.id, bookId: duoc.id }, admin), /thuộc sổ khác/);
  const one = (await assets.create({ name: 'Monitor', bookId: duoc.id }, admin)) as { code: string };
  assert.equal(one.code, 'DTB-000001');
});

test('thành viên sổ: chỉ người quản lý sổ lập được, chỉ người duyệt sổ duyệt được; niêm cất / mở niêm cất', async (t) => {
  const { db, assets, books, txs, pg } = await setup(t);
  await pg.exec(`INSERT INTO users (id, username, full_name, password_hash) VALUES (1, 'admin', 'Quản trị', 'x'), (501, 'ql', 'Người quản lý', 'x'), (502, 'duyet', 'Người duyệt', 'x')`);
  const [duoc] = await db.select().from(schema.assetBooks).where(eq(schema.assetBooks.code, 'DUOC_TB'));
  const created = (await assets.create({ name: 'Máy monitor', bookId: duoc.id, status: 'TRONG_KHO' }, admin)) as { id: number };
  await books.update(duoc.id, { members: [{ userId: 501, role: 'QUAN_LY' }, { userId: 502, role: 'DUYET' }] });
  const staff = (id: number) => ({ id, fullName: `U${id}`, permissions: ['asset.view', 'asset.view-all', 'asset.create', 'asset.update', 'asset.transaction.create', 'asset.transaction.approve'], departmentIds: [], isSuperAdmin: false }) as unknown as AccessContext;
  await assert.rejects(() => assets.create({ name: 'Khác', bookId: duoc.id }, staff(502)), /quản lý/i);
  const tx = (await txs.create({ type: 'NIEM_CAT', items: [{ assetId: created.id }] }, staff(501))) as { id: number };
  await assert.rejects(() => txs.approve(tx.id, staff(501)), /duyệt/i);
  await txs.approve(tx.id, staff(502));
  let [a] = await db.select().from(schema.assets).where(eq(schema.assets.id, created.id));
  assert.equal(a.status, 'NIEM_CAT');
  const open = (await txs.create({ type: 'MO_NIEM_CAT', items: [{ assetId: created.id }], approveNow: true }, admin)) as { id: number };
  assert.ok(open.id);
  [a] = await db.select().from(schema.assets).where(eq(schema.assets.id, created.id));
  assert.equal(a.status, 'TRONG_KHO');
  assert.equal((a.attributes as Record<string, unknown>)._statusBeforeStorage, undefined);
  // CNTT không dùng niêm cất
  const [cntt] = await db.select().from(schema.assetBooks).where(eq(schema.assetBooks.code, 'CNTT'));
  const pc = (await assets.create({ name: 'PC', bookId: cntt.id }, admin)) as { id: number };
  await assert.rejects(() => txs.create({ type: 'NIEM_CAT', items: [{ assetId: pc.id }] }, admin), /không dùng chứng từ/);
  await assert.rejects(() => txs.create({ type: 'BAO_HONG', items: [{ assetId: pc.id }, { assetId: created.id }] }, admin), /nhiều sổ/);
  assert.equal((await db.select({ n: sql<number>`count(*)::int` }).from(schema.assetTransactions))[0].n, 2);
});

test('xoá tài sản đã phát sinh: chặn và nêu rõ chứng từ đã duyệt; huỷ chứng từ đã duyệt thì hoàn tác và xoá được', async (t) => {
  const { db, assets, books, txs, pg } = await setup(t);
  await pg.exec(`INSERT INTO users (id, username, full_name, password_hash) VALUES (1, 'admin', 'Quản trị', 'x'), (501, 'ql', 'Người quản lý', 'x'), (502, 'duyet', 'Người duyệt', 'x')`);
  const [duoc] = await db.select().from(schema.assetBooks).where(eq(schema.assetBooks.code, 'DUOC_TB'));
  await books.update(duoc.id, { members: [{ userId: 501, role: 'QUAN_LY' }, { userId: 502, role: 'DUYET' }] });
  const staff = (id: number) => ({ id, fullName: `U${id}`, permissions: ['asset.view', 'asset.view-all', 'asset.create', 'asset.update', 'asset.delete', 'asset.transaction.create', 'asset.transaction.approve'], departmentIds: [], isSuperAdmin: false }) as unknown as AccessContext;
  const created = (await assets.create({ name: 'Máy niêm cất', bookId: duoc.id, status: 'TRONG_KHO' }, admin)) as { id: number; code: string };

  // Chứng từ niêm cất được duyệt → tài sản bị khoá, xoá bị chặn kèm hướng dẫn.
  const tx = (await txs.create({ type: 'NIEM_CAT', items: [{ assetId: created.id }] }, staff(501))) as { id: number; code: string };
  await txs.approve(tx.id, staff(502));
  let [a] = await db.select().from(schema.assets).where(eq(schema.assets.id, created.id));
  assert.equal(a.status, 'NIEM_CAT');
  await assert.rejects(
    () => assets.remove(created.id, staff(502)),
    (e: Error) => new RegExp(`Không xoá được tài sản ${created.code}.*${tx.code}.*Huỷ chứng từ đã duyệt`).test(e.message),
    'thông báo phải nêu mã chứng từ và cách xử lý',
  );

  // Không có lý do → chặn; người không có quyền duyệt → chặn.
  await assert.rejects(() => txs.cancelApproved(tx.id, staff(502), '  '), /lý do/i);
  const onlyCreate = { ...staff(503), permissions: ['asset.transaction.create'] } as unknown as AccessContext;
  await assert.rejects(() => txs.cancelApproved(tx.id, onlyCreate, 'nhầm'), /quyền/i);
  // Ghi tăng không huỷ theo đường này.
  await assert.rejects(() => txs.cancelApproved(tx.id, admin, ''), /lý do/i);

  // Huỷ chứng từ đã duyệt → trạng thái tài sản trở lại như trước khi duyệt, chứng từ Đã huỷ.
  const after = (await txs.cancelApproved(tx.id, staff(502), 'Duyệt nhầm tài sản')) as { status: string };
  assert.equal(after.status, 'DA_HUY');
  [a] = await db.select().from(schema.assets).where(eq(schema.assets.id, created.id));
  assert.equal(a.status, 'TRONG_KHO', 'trả lại trạng thái trước khi duyệt');
  assert.equal((a.attributes as Record<string, unknown>)._statusBeforeStorage, undefined, 'bỏ cờ tạm do chứng từ sinh ra');
  const events = await db.select().from(schema.assetEvents).where(eq(schema.assetEvents.assetId, created.id));
  assert.ok(events.some((e) => e.eventType === 'TRANSACTION_CANCEL'), 'ghi dòng thời gian hoàn tác');
  // Đã huỷ rồi thì không huỷ lại và cũng không còn khoá xoá.
  await assert.rejects(() => txs.cancelApproved(tx.id, staff(502), 'lần 2'), /Đã huỷ|chỉ huỷ được/i);
  await assets.remove(created.id, staff(502));
  const [gone] = await db.select().from(schema.assets).where(eq(schema.assets.id, created.id));
  assert.ok(gone.deletedAt, 'xoá mềm thành công sau khi huỷ chứng từ');
});

test('huỷ chứng từ đã duyệt: chặn khi phía sau còn chứng từ đã duyệt khác', async (t) => {
  const { db, assets, books, txs, pg } = await setup(t);
  await pg.exec(`INSERT INTO users (id, username, full_name, password_hash) VALUES (1, 'admin', 'Quản trị', 'x')`);
  const [duoc] = await db.select().from(schema.assetBooks).where(eq(schema.assetBooks.code, 'DUOC_TB'));
  const created = (await assets.create({ name: 'Máy A', bookId: duoc.id, status: 'TRONG_KHO' }, admin)) as { id: number };
  const first = (await txs.create({ type: 'NIEM_CAT', items: [{ assetId: created.id }] }, admin)) as { id: number; code: string };
  await txs.approve(first.id, admin);
  const second = (await txs.create({ type: 'MO_NIEM_CAT', items: [{ assetId: created.id }] }, admin)) as { id: number; code: string };
  await txs.approve(second.id, admin);
  await assert.rejects(
    () => txs.cancelApproved(first.id, admin, 'huỷ chứng từ cũ'),
    new RegExp(`còn chứng từ đã duyệt sau đó \\(${second.code}\\)`),
    'phải yêu cầu huỷ chứng từ mới nhất trước',
  );
  // Huỷ chứng từ mới nhất thì được.
  const ok = (await txs.cancelApproved(second.id, admin, 'hoàn tác')) as { status: string };
  assert.equal(ok.status, 'DA_HUY');
});

test('tệp mẫu chuẩn theo sổ → nhập: mẫu máy, loại mới, tách từng chiếc, vị trí mới, trường riêng, nguyên tử', async (t) => {
  const { db, io, pg } = await setup(t);
  await pg.exec(`INSERT INTO departments (id, code, name) VALUES (901, 'K1', 'Khoa Một');
    INSERT INTO asset_models (code, name, group_name, unit, unit_price) VALUES ('C001', 'Máy tính để bàn Dell', 'Máy tính', 'Bộ', 15000000);`);
  const tpl = await io.template('CNTT');
  assert.equal(tpl.fileName, 'mau-ghi-tang-dau-ky-cntt.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(tpl.buffer as unknown as ArrayBuffer);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Hướng dẫn', 'Thiết bị', 'Danh mục loại', 'Mẫu máy', 'Khoa', 'Vị trí', 'DS']);
  const data = wb.getWorksheet('Thiết bị')!;
  const headers = (data.getRow(1).values as unknown[]).slice(1).map((v) => String(v).replace(' *', ''));
  assert.ok(headers.includes('Tên máy BV (hostname)'));
  assert.ok(headers.includes('RAM'));
  assert.ok(!headers.includes('Số lưu hành'), 'sổ CNTT ẩn số lưu hành');
  assert.equal(wb.getWorksheet('Mẫu máy')!.getCell('A2').value, 'C001');
  assert.equal(wb.getWorksheet('Khoa')!.getCell('A2').value, 'K1');

  // Điền dữ liệu
  data.spliceRows(2, 1);
  const col = (h: string) => headers.indexOf(h) + 1;
  const put = (row: number, values: Record<string, string | number>) => {
    for (const [h, v] of Object.entries(values)) {
      assert.ok(col(h) > 0, `thiếu cột ${h}`);
      data.getCell(row, col(h)).value = v;
    }
  };
  put(2, { 'Mã mẫu máy': 'C001', 'Khoa/phòng sử dụng': 'K1', 'Vị trí': 'P. Hành chính', 'Tên máy BV (hostname)': 'A1_01', RAM: '8GB', 'Số serial': 'SN1', 'Nguồn cấp': 'bqp cấp', 'Trạng thái': 'Lắp mới' });
  // Số lượng > 1: cột nguyên giá là TỔNG cả dòng → giá một chiếc = tổng / số lượng
  put(3, { 'Tên tài sản': 'Switch 24 cổng', 'Loại tài sản': 'SWITCH', 'Số lượng': 3, 'Nguyên giá (1 chiếc)': '4.600.000', 'Khoa/phòng sử dụng': 'K1', 'Vị trí': 'p. hành chính' });
  put(4, { 'Tên tài sản': 'Cáp mạng Cat6', 'Đơn vị tính': 'mét', 'Số lượng': 305, 'Nguyên giá (1 chiếc)': 8000 });
  const cats = wb.getWorksheet('Danh mục loại')!;
  cats.addRow(['SWITCH', 'Thiết bị chuyển mạch', '', 'SW', 'CNTT']);
  const good = Buffer.from(await wb.xlsx.writeBuffer());

  const dry = await io.import(good, 'x.xlsx', { dryRun: true, updateExisting: false, book: 'CNTT' }, admin);
  assert.equal(dry.summary.error, 0, JSON.stringify(dry.rows!.filter((r) => r.errors.length)));
  assert.equal(dry.summary.assets, 5);
  assert.deepEqual(dry.summary.newCategories, ['SWITCH — Thiết bị chuyển mạch']);
  assert.equal(dry.summary.newLocations, 1);
  assert.equal((await db.select().from(schema.assets)).length, 0, 'chạy thử không ghi');

  const done = await io.import(good, 'x.xlsx', { dryRun: false, updateExisting: false, book: 'CNTT' }, admin);
  assert.equal((done.summary as { created?: number }).created, 5);
  const rows = await db.select().from(schema.assets).orderBy(schema.assets.id);
  const pc = rows.find((r) => r.serialNumber === 'SN1')!;
  assert.equal(pc.code, 'CNTT-000001');
  assert.equal(pc.name, 'Máy tính để bàn Dell');
  assert.equal(Number(pc.originalCost), 15000000);
  assert.equal(pc.hostname, 'A1_01');
  assert.equal(pc.acquisitionMethod, 'BQP cấp');
  assert.equal(pc.status, 'DANG_SU_DUNG');
  assert.equal((pc.attributes as Record<string, unknown>).ram, '8GB');
  const sw = rows.filter((r) => r.name === 'Switch 24 cổng');
  assert.deepEqual(sw.map((r) => r.code), ['CNTT-SW-000001', 'CNTT-SW-000002', 'CNTT-SW-000003']);
  assert.ok(sw.every((r) => r.locationId === pc.locationId), 'vị trí trùng tên (khác hoa thường) dùng chung một bản ghi');
  // 4.600.000 / 3: chiếc đầu nhận phần dư làm tròn, tổng khớp tuyệt đối tổng dòng
  assert.deepEqual(sw.map((r) => Number(r.originalCost)), [1533333.34, 1533333.33, 1533333.33]);
  assert.equal(Math.round(sw.reduce((s, r) => s + Number(r.originalCost), 0) * 100) / 100, 4600000);
  const cable = rows.find((r) => r.name === 'Cáp mạng Cat6')!;
  assert.equal(cable.quantity, 305);
  assert.equal(Number(cable.originalCost), 26.23, 'theo lô: nguyên giá một đơn vị = tổng dòng / số lượng');
  assert.equal((await db.select().from(schema.assetLocations)).length, 1);

  // Nhập lại: trùng serial → báo lỗi, không ghi gì
  const again = await io.import(good, 'x.xlsx', { dryRun: false, updateExisting: false, book: 'CNTT' }, admin);
  assert.equal(again.dryRun, true);
  assert.ok(again.summary.error > 0);
  assert.equal((await db.select().from(schema.assets)).length, 5);

  // Khoa không có → lỗi rõ ràng, không tạo khoa
  put(2, { 'Khoa/phòng sử dụng': 'KHONG_CO', 'Số serial': 'SN9' });
  const bad = await io.import(Buffer.from(await wb.xlsx.writeBuffer()), 'x.xlsx', { dryRun: true, updateExisting: false, book: 'CNTT' }, admin);
  assert.match(bad.rows![0].errors.join(' '), /không có trong hệ thống/);
  assert.equal((await db.select().from(schema.departments)).length, 1);
});

test('chuẩn hoá mã DS-… cũ sang mã của sổ: chạy thử, giữ mã cũ ở mã vạch, bỏ qua tài sản đã có chứng từ', async (t) => {
  const { db, pg, books, assets } = await setup(t, async (p) => {
    await p.exec(`INSERT INTO departments (id, code, name) VALUES (901, 'K1', 'Khoa Một');
      INSERT INTO assets (code, name, department_id) VALUES ('DS-ab12cd-1', 'Máy A', 901), ('DS-ab12cd-2', 'Máy B', 901), ('DS-ab12cd-3', 'Máy C', 901);
      INSERT INTO asset_register_rows (asset_id, cells) SELECT id, '{}'::jsonb FROM assets;`);
  });
  const cntt = (await db.select().from(schema.assetBooks)).find((b) => b.code === 'CNTT')!;
  const [busy] = await db.select().from(schema.assets).where(eq(schema.assets.code, 'DS-ab12cd-3'));
  await pg.exec(`INSERT INTO asset_transactions (code, type, status, tx_date, approved_at) VALUES ('X-1', 'DIEU_CHUYEN', 'DA_DUYET', '2026-01-01', now());
    INSERT INTO asset_transaction_items (transaction_id, asset_id) SELECT id, ${busy.id} FROM asset_transactions WHERE code = 'X-1';`);
  const next = (tx: never, b: string, c: string, n: number) => assets.nextCode(tx, b, c, n);
  const dry = await books.recodeLegacy(cntt.id, true, admin, next);
  assert.deepEqual(dry, { dryRun: true, total: 3, recode: 2, skipped: 1, sample: ['DS-ab12cd-1', 'DS-ab12cd-2'] });
  assert.equal((await db.select().from(schema.assets).where(eq(schema.assets.code, 'DS-ab12cd-1'))).length, 1, 'chạy thử không đổi');
  const done = await books.recodeLegacy(cntt.id, false, admin, next);
  assert.equal((done as { recoded: number }).recoded, 2);
  const rows = await db.select().from(schema.assets).orderBy(schema.assets.id);
  assert.deepEqual(rows.map((r) => r.code), ['CNTT-000001', 'CNTT-000002', 'DS-ab12cd-3']);
  assert.deepEqual(rows.map((r) => r.barcode), ['DS-ab12cd-1', 'DS-ab12cd-2', '']);
  const again = await books.recodeLegacy(cntt.id, true, admin, next);
  assert.equal((again as { total: number }).total, 1, 'chạy lại chỉ còn tài sản bị bỏ qua');
});

test('nhập lại thiết bị không serial: nhận ra theo Tên máy BV duy nhất trong sổ, không tạo trùng', async (t) => {
  const { db, io, pg } = await setup(t);
  await pg.exec(`INSERT INTO departments (id, code, name) VALUES (901, 'K1', 'Khoa Một');`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await io.template('CNTT')).buffer as unknown as ArrayBuffer);
  const data = wb.getWorksheet('Thiết bị')!;
  const headers = (data.getRow(1).values as unknown[]).slice(1).map((v) => String(v).replace(' *', ''));
  data.spliceRows(2, 1);
  const put = (row: number, values: Record<string, string | number>) => {
    for (const [h, v] of Object.entries(values)) data.getCell(row, headers.indexOf(h) + 1).value = v;
  };
  put(2, { 'Tên tài sản': 'Máy tính', 'Khoa/phòng sử dụng': 'K1', 'Tên máy BV (hostname)': 'A1_02', RAM: '4GB', 'Nguyên giá (1 chiếc)': 9000000 });
  const first = Buffer.from(await wb.xlsx.writeBuffer());
  const r1 = await io.import(first, 'x.xlsx', { dryRun: false, updateExisting: false, book: 'CNTT' }, admin);
  assert.equal((r1.summary as { created?: number }).created, 1);

  const blocked = await io.import(first, 'x.xlsx', { dryRun: true, updateExisting: false, book: 'CNTT' }, admin);
  assert.match(blocked.rows![0].errors.join(' '), /Tên máy BV A1_02 đã có/);

  put(2, { RAM: '8GB' });
  const upd = await io.import(Buffer.from(await wb.xlsx.writeBuffer()), 'x.xlsx', { dryRun: false, updateExisting: true, book: 'CNTT' }, admin);
  assert.equal(upd.summary.update, 1);
  const rows = await db.select().from(schema.assets);
  assert.equal(rows.length, 1);
  assert.equal((rows[0].attributes as Record<string, unknown>).ram, '8GB');
});

test('nhập file CNTT thực tế: tự tạo loại từ DS/Danh mục/Mẫu máy, nguồn vốn nhãn cũ, phân cấp suy tình trạng, serial trùng là cảnh báo', async (t) => {
  const { db, io, pg } = await setup(t);
  await pg.exec(`INSERT INTO departments (id, code, name) VALUES (901, '43', 'Ban KHTH');`);
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet('Thiết bị');
  data.addRow(['Sổ quản lý','Mã tài sản','Mã mẫu máy','Tên tài sản *','Loại tài sản','Tên máy BV (hostname)','RAM','Ổ cứng','Màn hình','Model','Số serial','Số lượng','Nguyên giá (1 chiếc)','Nguồn vốn','Ngày ghi tăng','Ngày đưa vào sử dụng','Khoa/phòng sử dụng','Vị trí','Trạng thái','Tình trạng','Thông số kỹ thuật','Nguồn cấp','Cơ quan quản lý','Phân cấp chất lượng','Ghi chú']);
  data.addRow(['CNTT','','','Máy tính','CNTT-MAY TINH','KHTH_01','8GB','SSD 256','24 inch','OptiPlex','SN-DUP',1,10000000,'BV tự cân đối','','','Ban KHTH','P. CNTT','','','Core i5','','',5,'DSMay dòng 2']);
  data.addRow(['CNTT','','','Máy tính','CNTT-MAY TINH','KHTH_02','8GB','','','OptiPlex','SN-DUP',1,10000000,'Trên cấp','','','Ban KHTH','P. CNTT','Đang sử dụng','','','','',2,'']);
  data.addRow(['CNTT','','','Quét vân tay','CNTT-QUET VAN TAY','','','','','','SN-QTY',2,3000000,'Tài trợ','','','Ban KHTH','','Đang sử dụng','','','','',1,'']);
  const cats = wb.addWorksheet('Danh mục loại');
  cats.addRow(['Mã loại *','Tên loại *','Mã loại cha','Tiền tố mã','Sổ quản lý','Ghi chú']);
  cats.addRow(['CNTT-CAMERA','Camera, hệ thống camera giám sát','CNTT','CAM','CNTT','LOẠI MỚI']);
  const models = wb.addWorksheet('Mẫu máy');
  models.addRow(['Mã mẫu máy *','Tên mẫu máy *','Mã loại tài sản','Nhóm','Đơn vị tính','Đơn giá','Sổ quản lý']);
  models.addRow(['C001','Máy tính để bàn','CNTT-MT','Máy tính bàn','Cái',15000000,'CNTT']);
  const ds = wb.addWorksheet('DS');
  ds.addRow(['khoa','loai','trangthai','tinhtrang','nguonvon','nguoncap','coquan','phancap']);
  ds.addRow(['Ban KHTH','CNTT-MAY TINH','Đang sử dụng','Tốt','NSNN','Đấu thầu','Ban CNTT','1']);
  ds.addRow(['','CNTT-QUET VAN TAY','Trong kho','Khá','QPTSN','Mua lẻ','Máy QS','2']);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());

  const dry = await io.import(buf, 'qlbv-import-CNTT-2026.xlsx', { dryRun: true, updateExisting: false, book: 'CNTT' }, admin);
  assert.equal(dry.summary.error, 0, JSON.stringify(dry.rows!.filter((r) => r.errors.length)));
  assert.equal(dry.summary.assets, 4);
  assert.ok(dry.rows!.some((r) => r.warnings.some((w) => /serial/i.test(w))), 'serial trùng phải là cảnh báo');

  const done = await io.import(buf, 'qlbv-import-CNTT-2026.xlsx', { dryRun: false, updateExisting: false, book: 'CNTT' }, admin);
  assert.equal((done.summary as { created?: number }).created, 4);
  const catRows = await db.select().from(schema.assetCategories);
  const codes = catRows.map((c) => c.code).sort();
  for (const c of ['CNTT', 'CNTT-CAMERA', 'CNTT-MT', 'CNTT-MAY TINH', 'CNTT-QUET VAN TAY']) assert.ok(codes.includes(c), `thiếu loại ${c}`);
  const parent = catRows.find((c) => c.code === 'CNTT')!;
  assert.ok(catRows.filter((c) => ['CNTT-CAMERA','CNTT-MT','CNTT-MAY TINH','CNTT-QUET VAN TAY'].includes(c.code)).every((c) => c.parentId === parent.id), 'loại CNTT nằm dưới loại cha CNTT');
  const rows = await db.select().from(schema.assets).orderBy(schema.assets.id);
  assert.equal(rows.length, 4);
  const funds = await db.select().from(schema.assetFundingSources);
  const fundCode = new Map(funds.map((f) => [f.id, f.code]));
  assert.equal(fundCode.get(rows[0].fundingSourceId!), 'QPTSN');
  assert.equal(fundCode.get(rows[1].fundingSourceId!), 'NSNN');
  assert.equal(rows[0].condition, 'HONG', 'phân cấp 5 suy tình trạng Hỏng');
  assert.equal(rows[0].status, 'HONG', 'phân cấp 5 + trống trạng thái suy Hỏng');
  assert.equal(rows[1].condition, 'KHA', 'phân cấp 2 suy tình trạng Khá');
  assert.equal(rows[0].serialNumber, 'SN-DUP');
  assert.equal(rows[1].serialNumber, 'SN-DUP', 'serial trùng trong sổ cũ vẫn giữ nguyên dữ liệu');
  assert.equal((await db.select().from(schema.assetModels)).length, 1);
});

test('lọc theo cột kiểu Excel + sắp xếp mọi thuộc tính ở máy chủ', async (t) => {
  const { db, assets } = await setup(t);
  await db.insert(schema.assets).values([
    { code: 'CNTT-MT-900001', name: 'Máy tính A', specifications: 'Core i5 8GB', qualityGrade: 1, originalCost: 10000000, acquisitionDate: '2024-01-15', status: 'DANG_SU_DUNG', attributes: { ram: '8GB' } },
    { code: 'CNTT-MT-900002', name: 'Máy tính B', specifications: 'Core i7 16GB', qualityGrade: 2, originalCost: 20000000, acquisitionDate: '2025-06-01', status: 'DANG_SU_DUNG', attributes: { ram: '16GB' } },
    { code: 'CNTT-CAM-900003', name: 'Camera', specifications: '3MP', qualityGrade: 2, originalCost: 3000000, acquisitionDate: '2025-01-01', status: 'DANG_SU_DUNG', attributes: {} },
  ]);
  const byGrade = await assets.list({ colFilters: JSON.stringify({ qualityGrade: { op: 'in', values: ['2'] } }), sortBy: 'originalCost', sortDir: 'desc' }, admin);
  assert.equal(byGrade.total, 2);
  assert.deepEqual(byGrade.items.map((x: { code: string }) => x.code), ['CNTT-MT-900002', 'CNTT-CAM-900003']);
  assert.equal((byGrade.items[0] as { specifications?: string }).specifications, 'Core i7 16GB');
  const bySpec = await assets.list({ colFilters: JSON.stringify({ specifications: { op: 'contains', value: 'i5' } }) }, admin);
  assert.deepEqual(bySpec.items.map((x: { code: string }) => x.code), ['CNTT-MT-900001']);
  const byRange = await assets.list({ colFilters: JSON.stringify({ acquisitionDate: { op: 'range', min: '2025-01-01', max: '2025-12-31' }, originalCost: { op: 'range', min: 5000000 } }), sortBy: 'specifications', sortDir: 'asc' }, admin);
  assert.deepEqual(byRange.items.map((x: { code: string }) => x.code), ['CNTT-MT-900002']);
  const byAttr = await assets.list({ colFilters: JSON.stringify({ 'attr:ram': { op: 'contains', value: '16' } }) }, admin);
  assert.deepEqual(byAttr.items.map((x: { code: string }) => x.code), ['CNTT-MT-900002']);
  const empty = await assets.list({ colFilters: JSON.stringify({ 'attr:ram': { op: 'empty' } }) }, admin);
  assert.deepEqual(empty.items.map((x: { code: string }) => x.code), ['CNTT-CAM-900003']);
});
