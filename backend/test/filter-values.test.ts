/**
 * Giá trị phân biệt cho popup lọc Excel (GET <list>/filter-values) — hợp đồng thống nhất:
 * distinct + count, nhãn tiếng Việt, ô trống '' ở cuối, valueQ tìm không dấu (cả theo nhãn), q giữ nghĩa tìm của danh sách,
 * phân trang offset/limit (kẹp 200), bỏ lọc của chính cột nhưng giữ lọc cột khác +
 * bộ lọc cấp cao tương đương, scope quyền giống danh sách, cột lạ -> 400.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { splitFilterValuesQuery } from '../src/common/excel-column-filter';
import { AssetsService } from '../src/modules/assets/assets.service';
import { BhytService } from '../src/modules/bhyt/bhyt.service';
import { Icd10Service } from '../src/modules/icd10/icd10.service';
import { JobTitlesService } from '../src/modules/job-titles/job-titles.service';

test('filter-values: tách valueQ popup / q danh sách, kẹp limit 200 và offset >= 0', () => {
  const a = splitFilterValuesQuery({ column: 'status', valueQ: 'dang', q: 'LK001', limit: '500', offset: '-3' });
  assert.equal(a.valueQ, 'dang');
  assert.equal(a.listQuery.q, 'LK001');
  assert.equal(a.limit, 200);
  assert.equal(a.offset, 0);
  // q luôn là tìm của danh sách, valueQ là tìm trong popup.
  const b = splitFilterValuesQuery({ column: 'status', q: 'LK001', valueQ: 'dang' });
  assert.equal(b.valueQ, 'dang');
  assert.equal(b.listQuery.q, 'LK001');
  assert.equal(splitFilterValuesQuery({ column: 'x' }).limit, 100);
});

/* ------------------------------------------------------------------ BHYT */
async function makeBhyt() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE users (id serial PRIMARY KEY, full_name text);
    CREATE TABLE bhyt_sessions (
      id serial PRIMARY KEY, name text NOT NULL, note text DEFAULT '', file_name text DEFAULT '',
      sheet_name text DEFAULT '', sheet_names jsonb DEFAULT '[]', imported_at timestamptz,
      total_cases int DEFAULT 0, created_by int, created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now());
    CREATE TABLE bhyt_cases (
      id serial PRIMARY KEY, session_id int NOT NULL, ma_lk text NOT NULL, ma_thuoc text DEFAULT '',
      ten_hoat_chat text DEFAULT '', ten_thuoc text DEFAULT '', ma_benh_his text DEFAULT '',
      ma_benh_yeu_cau text DEFAULT '', ma_loi text DEFAULT '', mo_ta text DEFAULT '',
      source_sheet text DEFAULT '', status text DEFAULT 'DANG_XU_LY', assignee_id int,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    INSERT INTO users (id, full_name) VALUES (1,'Cán bộ BHYT'),(7,'Bác sĩ Bảy'),(8,'Bác sĩ Tám');
    INSERT INTO bhyt_sessions (id, name, file_name, created_by) VALUES
      (1,'Phiên tháng 1','thang1.xlsx',1),(2,'Phiên tháng 2','thang2.xlsx',1),(3,'Phiên trống','',1);
    INSERT INTO bhyt_cases (session_id, ma_lk, ten_thuoc, ma_loi, status, assignee_id) VALUES
      (1,'LK001','Thuốc giảm đau','DM07','DANG_XU_LY',7),
      (1,'LK002','Thuốc giảm đau','DM07','DA_KET_THUC',7),
      (1,'LK003','Kháng sinh','DM05','DANG_XU_LY',8),
      (2,'LK004','','DM07','CHO_DOI_CHIEU',NULL),
      (2,'LK005','Kháng sinh','','DANG_XU_LY',7);
  `);
  const db = drizzle(pg);
  const service = new BhytService({ db } as any, { notify: async () => {} } as any);
  return { pg, service };
}
const bhytManager: any = { id: 1, fullName: 'Cán bộ BHYT', permissions: ['bhyt.view', 'bhyt.manage'], isSuperAdmin: false };
const bhytDoctor7: any = { id: 7, fullName: 'Bác sĩ Bảy', permissions: ['bhyt.view', 'bhyt.doctor'], isSuperAdmin: false };

test('BHYT cases filter-values: distinct + count + nhãn, ô trống cuối, phân trang', async () => {
  const { pg, service } = await makeBhyt();
  const status = await service.caseFilterValues(bhytManager, { column: 'status' });
  assert.equal(status.total, 3);
  assert.deepEqual(status.items, [
    { value: 'CHO_DOI_CHIEU', label: 'Chờ đối chiếu', count: 1 },
    { value: 'DANG_XU_LY', label: 'Đang xử lý', count: 3 },
    { value: 'DA_KET_THUC', label: 'Đã kết thúc ca', count: 1 },
  ]);
  const drugs = await service.caseFilterValues(bhytManager, { column: 'tenThuoc' });
  assert.deepEqual(drugs.items.map((i) => [i.value, i.count]), [
    ['Kháng sinh', 2], ['Thuốc giảm đau', 2], ['', 1],
  ]);
  assert.equal(drugs.items[2].label, '(Trống)');
  const page = await service.caseFilterValues(bhytManager, { column: 'tenThuoc', offset: 1, limit: 1 });
  assert.equal(page.total, 3);
  assert.deepEqual(page.items.map((i) => i.value), ['Thuốc giảm đau']);
  await pg.close();
});

test('BHYT cases filter-values: valueQ không dấu trên giá trị và nhãn', async () => {
  const { pg, service } = await makeBhyt();
  const byValue = await service.caseFilterValues(bhytManager, { column: 'tenThuoc', valueQ: 'thuoc giam' });
  assert.deepEqual(byValue.items.map((i) => i.value), ['Thuốc giảm đau']);
  const byLabel = await service.caseFilterValues(bhytManager, { column: 'status', valueQ: 'dang xu ly' });
  assert.deepEqual(byLabel.items.map((i) => i.value), ['DANG_XU_LY']);
  const empty = await service.caseFilterValues(bhytManager, { column: 'assigneeName', valueQ: 'trong' });
  assert.deepEqual(empty.items, [{ value: '', label: '(Trống)', count: 1 }]);
  await pg.close();
});

test('BHYT cases filter-values: bỏ lọc chính cột, giữ lọc cột khác + tham số tương đương', async () => {
  const { pg, service } = await makeBhyt();
  // Đang lọc status=DANG_XU_LY (cả colFilters lẫn tham số cấp cao) và maLoi=DM07:
  // popup cột status phải thấy mọi trạng thái trong DM07 để đổi lựa chọn.
  const r = await service.caseFilterValues(bhytManager, {
    column: 'status', status: 'DANG_XU_LY',
    colFilters: JSON.stringify({
      status: { op: 'in', values: ['DANG_XU_LY'] },
      maLoi: { op: 'eq', value: 'DM07' },
    }),
  });
  assert.deepEqual(r.items.map((i) => [i.value, i.count]), [
    ['CHO_DOI_CHIEU', 1], ['DANG_XU_LY', 1], ['DA_KET_THUC', 1],
  ]);
  // q giữ nguyên nghĩa tìm kiếm của danh sách, valueQ tìm trong popup.
  const searched = await service.caseFilterValues(bhytManager, { column: 'status', q: 'LK003', valueQ: '' });
  assert.deepEqual(searched.items.map((i) => i.value), ['DANG_XU_LY']);
  await pg.close();
});

test('BHYT filter-values: scope bác sĩ chỉ ca/phiên của mình; cột lạ 400', async () => {
  const { pg, service } = await makeBhyt();
  const mine = await service.caseFilterValues(bhytDoctor7, { column: 'status' });
  assert.deepEqual(mine.items.map((i) => [i.value, i.count]), [['DANG_XU_LY', 2], ['DA_KET_THUC', 1]]);
  const sessions = await service.sessionFilterValues(bhytDoctor7, { column: 'name' });
  assert.deepEqual(sessions.items.map((i) => i.value), ['Phiên tháng 1', 'Phiên tháng 2']);
  const allSessions = await service.sessionFilterValues(bhytManager, {
    column: 'visibleTotal',
    colFilters: JSON.stringify({ visibleTotal: { op: 'in', values: ['3'] }, name: { op: 'contains', value: 'tháng' } }),
  });
  // Bỏ lọc visibleTotal của chính cột, giữ lọc name chứa "tháng" -> phiên 1 (3 ca) + phiên 2 (2 ca).
  assert.deepEqual(allSessions.items.map((i) => [i.value, i.count]), [['2', 1], ['3', 1]]);
  await assert.rejects(
    () => service.caseFilterValues(bhytManager, { column: 'khongCo' }),
    (e: any) => e.getStatus?.() === 400,
  );
  await assert.rejects(
    () => service.sessionFilterValues(bhytManager, {}),
    (e: any) => e.getStatus?.() === 400,
  );
  await pg.close();
});

/* ------------------------------------------------------------------ Tài sản */
async function makeAssets() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE departments (id serial PRIMARY KEY, name text, code text DEFAULT '');
    CREATE TABLE asset_books (id serial PRIMARY KEY, name text, short_name text, code text DEFAULT '');
    CREATE TABLE asset_categories (id serial PRIMARY KEY, name text, code text DEFAULT '', group_code text DEFAULT '', kind text DEFAULT '', path text DEFAULT '');
    CREATE TABLE asset_locations (id serial PRIMARY KEY, name text, code text DEFAULT '', path text DEFAULT '');
    CREATE TABLE asset_funding_sources (id serial PRIMARY KEY, name text, code text DEFAULT '');
    CREATE TABLE asset_suppliers (id serial PRIMARY KEY, name text);
    CREATE TABLE asset_models (id serial PRIMARY KEY, code text, name text DEFAULT '');
    CREATE TABLE asset_book_members (id serial PRIMARY KEY, book_id int, user_id int);
    CREATE TABLE assets (
      id serial PRIMARY KEY, code text, barcode text DEFAULT '', name text, book_id int,
      category_id int, kind text DEFAULT 'TSCD_HUU_HINH', model text DEFAULT '', serial_number text DEFAULT '',
      manufacturer_id int, supplier_id int, country_of_origin text DEFAULT '', year_of_manufacture int,
      specifications text DEFAULT '', unit text DEFAULT 'Cái', quantity int DEFAULT 1,
      original_cost numeric(18,2) DEFAULT 0, funding_source_id int, acquisition_date date, in_use_date date,
      invoice_no text DEFAULT '', contract_no text DEFAULT '', warranty_until date,
      depreciation_method text DEFAULT 'STRAIGHT_LINE_YEARLY', useful_life_months int DEFAULT 60,
      annual_rate numeric(7,3) DEFAULT 0, depreciation_start_date date, residual_value numeric(18,2) DEFAULT 0,
      opening_accumulated numeric(18,2) DEFAULT 0, opening_date date,
      accumulated_depreciation numeric(18,2) DEFAULT 0, last_depreciation_period text DEFAULT '',
      status text DEFAULT 'TRONG_KHO', condition text DEFAULT 'TOT', department_id int, location_id int,
      legal_entity_id int, site_id int, cost_center_id int, currency text DEFAULT 'VND',
      warehouse_id int, warehouse_bin_id int, custodian_id int, custodian_name text DEFAULT '',
      parent_id int, hostname text DEFAULT '', acquisition_method text DEFAULT '',
      managing_agency text DEFAULT '', quality_grade smallint, model_id int,
      risk_class text DEFAULT '', registration_no text DEFAULT '',
      requires_calibration boolean DEFAULT false, calibration_interval_months int DEFAULT 0,
      last_calibration_date date, next_calibration_date date, maintenance_interval_months int DEFAULT 0,
      last_maintenance_date date, next_maintenance_date date,
      attributes jsonb DEFAULT '{}', tags text[] DEFAULT '{}', image_url text DEFAULT '',
      note text DEFAULT '', search_text text DEFAULT '', last_inventory_at timestamptz,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), deleted_at timestamptz);
    INSERT INTO departments (id, name) VALUES (1,'Khoa Nội'),(2,'Khoa Ngoại');
    INSERT INTO asset_books (id, name, short_name) VALUES (1,'Sổ CNTT','CNTT');
    INSERT INTO assets (code, name, book_id, department_id, status, attributes) VALUES
      ('CNTT-1','Máy tính A',1,1,'DANG_SU_DUNG','{"ram":"16GB"}'),
      ('CNTT-2','Máy tính B',1,1,'TRONG_KHO','{"ram":"8GB"}'),
      ('CNTT-3','Máy in C',1,2,'DANG_SU_DUNG','{"ram":"16GB"}'),
      ('CNTT-4','Máy in D',1,NULL,'HONG','{}');
  `);
  const db = drizzle(pg);
  const service = new AssetsService({ db } as any, { publish: () => {} } as any);
  return { pg, service };
}
const assetAdmin: any = { id: 1, permissions: ['asset.view', 'asset.view-all'], isSuperAdmin: false, departmentIds: [], dataScope: 'ALL' };
const assetDept1: any = { id: 9, permissions: ['asset.view'], isSuperAdmin: false, departmentId: 1, departmentIds: [1], dataScope: 'DEPT' };

test('Tài sản filter-values: scope khoa/sổ, nhãn trạng thái, cột nối + attr động, q không dấu', async () => {
  const { pg, service } = await makeAssets();
  const all = await service.filterValues({ column: 'status' }, assetAdmin);
  assert.deepEqual(all.items, [
    { value: 'DANG_SU_DUNG', label: 'Đang sử dụng', count: 2 },
    { value: 'HONG', label: 'Hỏng', count: 1 },
    { value: 'TRONG_KHO', label: 'Trong kho', count: 1 },
  ]);
  // Người chỉ thuộc Khoa Nội: không thấy giá trị của Khoa Ngoại / chưa gán khoa.
  const mine = await service.filterValues({ column: 'departmentName' }, assetDept1);
  assert.deepEqual(mine.items, [{ value: 'Khoa Nội', count: 2 }]);
  const ram = await service.filterValues({ column: 'attr:ram', valueQ: '16' }, assetAdmin);
  assert.deepEqual(ram.items, [{ value: '16GB', count: 2 }]);
  const dept = await service.filterValues({ column: 'departmentName', valueQ: 'khoa noi' }, assetAdmin);
  assert.deepEqual(dept.items, [{ value: 'Khoa Nội', count: 2 }]);
  // Bỏ lọc status của chính cột (cả tham số cấp cao), giữ lọc khoa.
  const changeable = await service.filterValues(
    { column: 'status', status: 'DANG_SU_DUNG', departmentId: '1' }, assetAdmin);
  assert.deepEqual(changeable.items.map((i) => i.value), ['DANG_SU_DUNG', 'TRONG_KHO']);
  await assert.rejects(
    () => service.filterValues({ column: 'attr:bad key!' }, assetAdmin),
    (e: any) => e.getStatus?.() === 400,
  );
  await pg.close();
});

/* ------------------------------------------------------------------ ICD10 + CrudTable */
test('ICD10 + danh mục CrudTable (chức danh): nhãn, bỏ lọc chính cột, list áp colFilters', async () => {
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE icd10_codes (
      id serial PRIMARY KEY, code text, code_normalized text, name text, name_normalized text DEFAULT '',
      chapter_code text DEFAULT '', chapter_name text DEFAULT '', block_code text DEFAULT '',
      level int DEFAULT 1, is_leaf boolean DEFAULT true, active boolean DEFAULT true,
      parent_code text, source text DEFAULT '', version text DEFAULT '',
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    INSERT INTO icd10_codes (code, code_normalized, name, chapter_code, active) VALUES
      ('A00','A00','Bệnh tả','I',true),('A01','A01','Thương hàn','I',false),('B00','B00','Herpes','I',true);
    CREATE TABLE users (id serial PRIMARY KEY, title text DEFAULT '', deleted_at timestamptz);
    CREATE TABLE job_titles (
      id serial PRIMARY KEY, code text, name text, sort_order int DEFAULT 0,
      active boolean DEFAULT true, note text DEFAULT '',
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    INSERT INTO job_titles (code, name, active) VALUES
      ('BS','Bác sĩ',true),('DD','Điều dưỡng',true),('KT','Kỹ thuật viên, hạng III',false);
    INSERT INTO users (title) VALUES ('Bác sĩ'),('Bác sĩ'),('Điều dưỡng');
  `);
  const db = drizzle(pg);
  const icd = new Icd10Service({ db } as any);
  // Đang lọc active=true ở tham số cấp cao: popup cột active vẫn thấy cả hai.
  const active = await icd.filterValues({ column: 'active', active: 'true', chapter: 'I' });
  assert.deepEqual(active.items, [
    { value: 'false', label: 'Ngừng dùng', count: 1 },
    { value: 'true', label: 'Đang dùng', count: 2 },
  ]);

  const titles = new JobTitlesService({ db } as any);
  const names = await titles.filterValues({ column: 'name', valueQ: 'dieu duong' });
  assert.deepEqual(names.items, [{ value: 'Điều dưỡng', count: 1 }]);
  const counts = await titles.filterValues({ column: 'userCount' });
  assert.deepEqual(counts.items.map((i) => [i.value, i.count]), [['0', 1], ['1', 1], ['2', 1]]);
  // List áp colFilters; bản filters chuyển đổi trùng cột (giá trị chứa dấu phẩy bị méo) bị bỏ.
  const listed = await titles.list({
    page: 1, pageSize: 20,
    colFilters: JSON.stringify({ name: { op: 'in', values: ['Kỹ thuật viên, hạng III'] } }),
    filters: 'name:in:Kỹ thuật viên  hạng III',
  } as any);
  assert.equal(listed.total, 1);
  assert.equal((listed.items[0] as any).code, 'KT');
  await pg.close();
});

test('colFilters in/notIn: trần 2000 giá trị, không cắt ở 200', async () => {
  const { pg, service } = await makeBhyt();
  const many = Array.from({ length: 500 }, (_, i) => `LK${String(i).padStart(3, '0')}`);
  const listed = await service.listCases(bhytManager, {
    colFilters: JSON.stringify({ maLk: { op: 'in', values: [...many, 'LK001', 'LK002', 'LK003', 'LK004', 'LK005'] } }),
  });
  assert.equal(listed.total, 5);
  const excluded = await service.listCases(bhytManager, {
    colFilters: JSON.stringify({ maLk: { op: 'notIn', values: many } }),
  });
  assert.equal(excluded.total, 0);
  await pg.close();
});
