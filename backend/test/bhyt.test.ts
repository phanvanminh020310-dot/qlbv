import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as ExcelJS from 'exceljs';
import * as JSZip from 'jszip';
import {
  canDoAction,
  detectMapping,
  isDoctorScoped,
  transitionTarget,
} from '../src/modules/bhyt/bhyt.logic';
import { BhytService } from '../src/modules/bhyt/bhyt.service';

const HEADERS = ['STT', 'ROW_EXCEL', 'MA_LK', 'MA_THUOC', 'TEN_HOAT_CHAT', 'TEN_THUOC', 'MÃ BỆNH HIS', 'MÃ BỆNH YÊU CẦU', 'MÃ LỖI'];

test('BHYT máy trạng thái: tiến đúng thứ tự, hoàn lùi từng bước, chặn nhảy bước', () => {
  assert.equal(transitionTarget('DANG_XU_LY', 'confirm-error'), 'DA_XAC_NHAN_LOI');
  assert.equal(transitionTarget('DA_XAC_NHAN_LOI', 'fix-done'), 'CHO_DOI_CHIEU');
  assert.equal(transitionTarget('CHO_DOI_CHIEU', 'reconcile'), 'DA_KET_THUC');
  assert.equal(transitionTarget('DANG_XU_LY', 'fix-done'), null);
  assert.equal(transitionTarget('DANG_XU_LY', 'reconcile'), null);
  assert.equal(transitionTarget('DA_KET_THUC', 'confirm-error'), null);
  assert.equal(transitionTarget('DA_KET_THUC', 'revert'), 'CHO_DOI_CHIEU');
  assert.equal(transitionTarget('CHO_DOI_CHIEU', 'revert'), 'DA_XAC_NHAN_LOI');
  assert.equal(transitionTarget('DA_XAC_NHAN_LOI', 'revert'), 'DANG_XU_LY');
  assert.equal(transitionTarget('DANG_XU_LY', 'revert'), null);
});

test('BHYT phạm vi bác sĩ + quyền từng bước', () => {
  const doctor = { id: 7, permissions: ['bhyt.view', 'bhyt.doctor'] };
  const manager = { id: 1, permissions: ['bhyt.view', 'bhyt.manage', 'bhyt.assign', 'bhyt.reconcile'] };
  const viewer = { id: 9, permissions: ['bhyt.view'] };
  assert.equal(isDoctorScoped(doctor), true);
  assert.equal(isDoctorScoped(manager), false);
  assert.equal(isDoctorScoped(viewer), false);
  const mine = { status: 'DANG_XU_LY', assigneeId: 7 };
  const other = { status: 'DANG_XU_LY', assigneeId: 8 };
  assert.equal(canDoAction(doctor, 'confirm-error', mine), true);
  assert.equal(canDoAction(doctor, 'confirm-error', other), false);
  assert.equal(canDoAction(doctor, 'revert', { status: 'DA_XAC_NHAN_LOI', assigneeId: 7 }), false);
  assert.equal(canDoAction(doctor, 'reconcile', { status: 'CHO_DOI_CHIEU', assigneeId: 7 }), false);
  assert.equal(canDoAction(manager, 'revert', { status: 'DA_KET_THUC', assigneeId: 7 }), true);
  assert.equal(canDoAction(viewer, 'confirm-error', mine), false);
});

test('BHYT tự nhận diện ánh xạ cột WARN_DM07 + ưu tiên cấu hình đã lưu', () => {
  const m = detectMapping(HEADERS);
  assert.deepEqual(m, {
    maLk: 'MA_LK', maThuoc: 'MA_THUOC', tenHoatChat: 'TEN_HOAT_CHAT', tenThuoc: 'TEN_THUOC',
    maBenhHis: 'MÃ BỆNH HIS', maBenhYeuCau: 'MÃ BỆNH YÊU CẦU', maLoi: 'MÃ LỖI', moTa: '',
  });
  const saved = detectMapping(['Mã KCB', 'Thuốc'], { maLk: 'Mã KCB', maThuoc: 'Thuốc' });
  assert.equal(saved.maLk, 'Mã KCB');
  assert.equal(saved.maThuoc, 'Thuốc');
});

async function makeService() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE users (id serial PRIMARY KEY, username text, full_name text, title text DEFAULT '',
      department_id integer, active boolean DEFAULT true, deleted_at timestamptz);
    CREATE TABLE departments (id serial PRIMARY KEY, name text);
    CREATE TABLE roles (id serial PRIMARY KEY, code text UNIQUE, name text, description text DEFAULT '',
      data_scope text DEFAULT 'OWN', priority int DEFAULT 100, color text DEFAULT '#000',
      is_system boolean DEFAULT false, sort_order int DEFAULT 0, active boolean DEFAULT true,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    CREATE TABLE permissions (id serial PRIMARY KEY, code text UNIQUE, name text, module text,
      action text, description text DEFAULT '', is_system boolean DEFAULT true,
      sort_order int DEFAULT 0, created_at timestamptz DEFAULT now());
    CREATE TABLE role_permissions (role_id int, permission_id int, created_at timestamptz DEFAULT now(),
      PRIMARY KEY (role_id, permission_id));
    CREATE TABLE user_roles (user_id int, role_id int, granted_by int,
      created_at timestamptz DEFAULT now(), PRIMARY KEY (user_id, role_id));
    INSERT INTO users (id, username, full_name, title) VALUES
      (1,'bhyt1','Cán bộ BHYT',''), (7,'bs7','Bác sĩ Bảy','Bác sĩ'), (8,'bs8','Bác sĩ Tám','Bác sĩ');
    INSERT INTO roles (code, name) VALUES ('ADMIN','Quản trị'), ('BAO_HIEM','Bảo hiểm');
  `);
  for (const file of ['0069_phan_he_bhyt.sql', '0070_bhyt_nhap_nhieu_sheet.sql']) {
    const migration = readFileSync(resolve(__dirname, '..', 'drizzle', file), 'utf8')
      .replace(/--> statement-breakpoint/g, '');
    await pg.exec(migration);
    await pg.exec(migration); // chạy lại không lỗi
  }
  const db = drizzle(pg);
  const notified: { userIds: number[]; title: string }[] = [];
  const service = new BhytService({ db } as any, {
    notify: async (userIds: number[], input: any) => { notified.push({ userIds, title: input.title }); },
  } as any);
  return { pg, service, notified };
}

const manager: any = { id: 1, fullName: 'Cán bộ BHYT', permissions: ['bhyt.view', 'bhyt.manage', 'bhyt.assign', 'bhyt.reconcile'], isSuperAdmin: false };
const doctor7: any = { id: 7, fullName: 'Bác sĩ Bảy', permissions: ['bhyt.view', 'bhyt.doctor'], isSuperAdmin: false };
const doctor8: any = { id: 8, fullName: 'Bác sĩ Tám', permissions: ['bhyt.view', 'bhyt.doctor'], isSuperAdmin: false };

async function sampleExcelBase64(): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const tong = wb.addWorksheet('TONG_HOP');
  tong.addRow(['Tổng hợp']);
  const ws = wb.addWorksheet('WARN_DM07');
  ws.addRow(HEADERS);
  ws.addRow([1, 10, 'LK001', 'T01', 'Hoạt chất A', 'Thuốc A', 'J18.9;E11.9', 'J18.9', 'DM07']);
  ws.addRow([2, 11, 'LK002', 'T02', 'Hoạt chất B', 'Thuốc B', 'A00.0', 'A00.0', 'DM07']);
  ws.addRow([3, 12, 'LK001', 'T01', 'Hoạt chất A', 'Thuốc A', 'J18.9;E11.9', 'J18.9', 'DM07']); // trùng hệt dòng 1
  ws.addRow([4, 13, '', 'T03', '', 'Thuốc C', '', '', 'DM07']); // thiếu MA_LK
  const dm05 = wb.addWorksheet('WARN_DM05');
  dm05.addRow(['STT', 'ROW_EXCEL', 'MA_LK', 'MA_THUOC', 'MO_TA']);
  dm05.addRow([1, 20, 'LK001', 'T01', 'HAM_LUONG không khớp danh mục']);
  dm05.addRow([2, 21, 'LK003', 'T04', 'HAM_LUONG không khớp danh mục']);
  dm05.addRow([3, 22, 'LK003', 'T04', 'HAM_LUONG không khớp danh mục']); // trùng trong sheet
  dm05.addRow([4, 23, '', 'T05', 'Thiếu mã hồ sơ']); // lỗi
  const dm06 = wb.addWorksheet('WARN_DM06');
  dm06.addRow(HEADERS);
  dm06.addRow([1, 30, 'LK001', 'T01', 'Hoạt chất A', 'Thuốc A', 'J18.9;E11.9', 'J18.9', 'DM07']); // trùng hệt ca DM07
  dm06.addRow([2, 31, 'LK004', 'T06', 'Hoạt chất D', 'Thuốc D', 'K52.9', 'K52.9', 'DM06']);
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as any).toString('base64');
}

test('BHYT migration 0069 + nhập Excel theo sheet/ánh xạ, trùng/lỗi, cấu hình lưu', async () => {
  const { pg, service } = await makeService();
  const roles = await pg.query<{ code: string }>(`SELECT code FROM roles ORDER BY code`);
  assert.deepEqual(roles.rows.map((r) => r.code), ['ADMIN', 'BAO_HIEM', 'BHYT', 'BHYT_BS']);
  const perms = await pg.query<{ code: string }>(
    `SELECT p.code FROM permissions p JOIN role_permissions rp ON rp.permission_id=p.id
     JOIN roles r ON r.id=rp.role_id WHERE r.code='BHYT_BS' ORDER BY p.code`);
  assert.deepEqual(perms.rows.map((r) => r.code), ['bhyt.doctor', 'bhyt.view']);

  const contentBase64 = await sampleExcelBase64();
  const inspected = await service.inspectExcel(manager, { fileName: '15-12-2026-danhmuc.xlsx', contentBase64 });
  assert.equal(inspected.preferredSheet, 'WARN_DM07');
  const sheet = inspected.sheets.find((s: any) => s.name === 'WARN_DM07');
  assert.equal(sheet!.rowCount, 4);
  assert.equal(sheet!.suggestedMapping.maLk, 'MA_LK');
  assert.equal(sheet!.suggestedMapping.maBenhHis, 'MÃ BỆNH HIS');

  const preview = await service.previewImport(manager, {
    contentBase64, sheetName: 'WARN_DM07', columnMapping: sheet!.suggestedMapping,
  });
  assert.equal(preview.importable, 2);
  assert.equal(preview.duplicates, 1);
  assert.equal(preview.invalid, 1);

  const imported = await service.importExcel(manager, {
    fileName: '15-12-2026-danhmuc.xlsx', contentBase64, sheetName: 'WARN_DM07',
    columnMapping: sheet!.suggestedMapping, saveConfig: 'mine',
  });
  assert.equal(imported.imported, 2);
  assert.equal(imported.duplicates, 1);
  assert.equal(imported.invalid, 1);
  assert.ok(imported.sessionId > 0);
  assert.ok(imported.importedAt);

  const sessions = await service.listSessions(manager);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].name, '15-12-2026-danhmuc'); // tên phiên theo tên file
  assert.equal(sessions[0].totalCases, 2);
  assert.equal(sessions[0].statusCounts.DANG_XU_LY, 2);

  const config = await service.getImportConfig(manager);
  assert.equal(config.source, 'mine');
  assert.equal(config.sheetName, 'WARN_DM07');
  assert.equal(config.columnMapping.maLoi, 'MÃ LỖI');

  // Nhập lại cùng file vào cùng phiên: toàn bộ trùng, không nhân đôi ca
  const again = await service.importExcel(manager, {
    sessionId: imported.sessionId, fileName: '15-12-2026-danhmuc.xlsx', contentBase64,
    sheetName: 'WARN_DM07', columnMapping: sheet!.suggestedMapping,
  });
  assert.equal(again.imported, 0);
  assert.equal(again.duplicates, 3);
  await pg.close();
});

test('BHYT đọc được Excel xuất từ HIS dùng tiền tố namespace x:', async () => {
  const { pg, service } = await makeService();
  const zip = await JSZip.loadAsync(Buffer.from(await sampleExcelBase64(), 'base64'));
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith('xl/') || !name.endsWith('.xml')) continue;
    const xml = await zip.file(name)!.async('string');
    zip.file(name, xml.replace(/<(\/?)([A-Za-z][A-Za-z0-9]*)(?=[\s>])/g, '<$1x:$2'));
  }
  const prefixed = (await zip.generateAsync({ type: 'nodebuffer' })).toString('base64');
  const inspected = await service.inspectExcel(manager, { fileName: 'his.xlsx', contentBase64: prefixed });
  assert.equal(inspected.preferredSheet, 'WARN_DM07');
  assert.equal(inspected.sheets.find((sh: any) => sh.name === 'WARN_DM07')!.rowCount, 4);
  await pg.close();
});

test('BHYT gán ca, bác sĩ chỉ thấy ca của mình, chuyển trạng thái + hoàn lùi + thông báo', async () => {
  const { pg, service, notified } = await makeService();
  // Cán bộ BHYT có vai trò BHYT để nhận thông báo sửa hoàn tất
  await pg.exec(`
    INSERT INTO user_roles (user_id, role_id) SELECT 1, id FROM roles WHERE code='BHYT';
    INSERT INTO user_roles (user_id, role_id) SELECT 7, id FROM roles WHERE code='BHYT_BS';
  `);
  const contentBase64 = await sampleExcelBase64();
  const inspected = await service.inspectExcel(manager, { fileName: 'f.xlsx', contentBase64 });
  const mapping = inspected.sheets.find((s: any) => s.name === 'WARN_DM07')!.suggestedMapping;
  const imported = await service.importExcel(manager, {
    fileName: 'f.xlsx', contentBase64, sheetName: 'WARN_DM07', columnMapping: mapping,
  });

  const all = await service.listCases(manager, { sessionId: imported.sessionId });
  assert.equal(all.total, 2);
  const caseId = all.items[0]!.id;

  // Bác sĩ chưa được gán: không thấy ca nào, mở chi tiết bị chặn
  assert.equal((await service.listCases(doctor7, {})).total, 0);
  await assert.rejects(() => service.caseDetail(doctor7, caseId), /không được gán/);

  const assigned = await service.assignCase(manager, caseId, { assigneeId: 7 });
  assert.equal(assigned.assigneeId, 7);
  assert.ok(notified.some((n) => n.userIds.includes(7) && n.title.includes('được gán')));

  // Bác sĩ 7 thấy đúng 1 ca; bác sĩ 8 vẫn không thấy
  assert.equal((await service.listCases(doctor7, {})).total, 1);
  assert.equal((await service.listCases(doctor8, {})).total, 0);
  assert.equal((await service.listSessions(doctor7)).length, 1);
  assert.equal((await service.listSessions(doctor8)).length, 0);

  // Nhảy bước bị chặn; đi đúng thứ tự
  await assert.rejects(() => service.transition(doctor7, caseId, { action: 'fix-done' }), /Không thể/);
  let detail = await service.transition(doctor7, caseId, { action: 'confirm-error' });
  assert.equal(detail.status, 'DA_XAC_NHAN_LOI');
  assert.ok(detail.confirmedErrorAt);
  detail = await service.transition(doctor7, caseId, { action: 'fix-done' });
  assert.equal(detail.status, 'CHO_DOI_CHIEU');
  assert.ok(notified.some((n) => n.userIds.includes(1) && n.title.includes('sửa hoàn tất')));
  // Bác sĩ không tự đối chiếu/hoàn lùi
  await assert.rejects(() => service.transition(doctor7, caseId, { action: 'reconcile' }), /đối chiếu/);
  await assert.rejects(() => service.transition(doctor7, caseId, { action: 'revert' }), /hoàn lùi/);
  detail = await service.transition(manager, caseId, { action: 'reconcile' });
  assert.equal(detail.status, 'DA_KET_THUC');
  // BHYT hoàn lùi mọi bước
  detail = await service.transition(manager, caseId, { action: 'revert' });
  assert.equal(detail.status, 'CHO_DOI_CHIEU');
  assert.equal(detail.reconciledAt, null);
  detail = await service.transition(manager, caseId, { action: 'revert' });
  assert.equal(detail.status, 'DA_XAC_NHAN_LOI');
  assert.equal(detail.fixedAt, null);
  assert.ok(detail.events.length >= 6);
  assert.ok(detail.events.some((e: any) => e.eventType === 'REVERT'));
  await pg.close();
});

test('BHYT nhập nhiều sheet một phiên: ánh xạ riêng, chống trùng giữa sheet, nguồn sheet, cấu hình danh sách', async () => {
  const { pg, service } = await makeService();
  const contentBase64 = await sampleExcelBase64();
  const inspected = await service.inspectExcel(manager, { fileName: 'danhmuc.xlsx', contentBase64 });
  const byName = Object.fromEntries(inspected.sheets.map((s: any) => [s.name, s]));
  assert.equal(byName.WARN_DM05.suggestedMapping.maLk, 'MA_LK');
  assert.equal(byName.WARN_DM05.suggestedMapping.moTa, 'MO_TA');
  const selections = ['WARN_DM07', 'WARN_DM05', 'WARN_DM06'].map((sheetName) => ({
    sheetName, columnMapping: byName[sheetName].suggestedMapping,
  }));

  const preview = await service.previewImport(manager, { contentBase64, sheets: selections });
  assert.deepEqual(preview.sheets.map((s: any) => [s.sheetName, s.totalRows, s.importable, s.duplicates, s.invalid]), [
    ['WARN_DM07', 4, 2, 1, 1],
    ['WARN_DM05', 4, 2, 1, 1],
    ['WARN_DM06', 2, 1, 1, 0],
  ]);
  assert.equal(preview.importable, 5);
  assert.equal(preview.duplicates, 3);
  assert.equal(preview.invalid, 2);
  assert.ok(preview.invalidRows.every((r: any) => r.sheetName));

  const imported = await service.importExcel(manager, {
    fileName: 'danhmuc.xlsx', contentBase64, sheets: selections, saveConfig: 'global',
    sessionName: 'Phiên thử nhiều sheet',
  });
  assert.equal(imported.imported, 5);
  assert.deepEqual(imported.sheets.map((s: any) => [s.sheetName, s.imported, s.duplicates, s.invalid]), [
    ['WARN_DM07', 2, 1, 1],
    ['WARN_DM05', 2, 1, 1],
    ['WARN_DM06', 1, 1, 0],
  ]);
  const sessions = await service.listSessions(manager);
  assert.deepEqual(sessions[0].sheetNames, ['WARN_DM07', 'WARN_DM05', 'WARN_DM06']);
  assert.equal(sessions[0].totalCases, 5);

  const cases = await service.listCases(manager, { sessionId: imported.sessionId, pageSize: 50 });
  const dm05Case = cases.items.find((c: any) => c.sourceSheet === 'WARN_DM05' && c.maLk === 'LK003');
  assert.ok(dm05Case);
  const detail = await service.caseDetail(manager, dm05Case!.id);
  assert.equal(detail.sourceSheet, 'WARN_DM05');
  assert.match(detail.moTa, /HAM_LUONG/);

  // Cấu hình mặc định lưu cả danh sách sheet + ánh xạ riêng; inspect lần sau chọn sẵn các sheet đó
  const config = await service.getImportConfig(manager);
  assert.equal(config.source, 'global');
  assert.deepEqual(config.sheets.map((s: any) => s.sheetName), ['WARN_DM07', 'WARN_DM05', 'WARN_DM06']);
  assert.equal(config.sheets[1].columnMapping.moTa, 'MO_TA');
  const again = await service.inspectExcel(manager, { fileName: 'danhmuc.xlsx', contentBase64 });
  assert.deepEqual(again.preferredSheets, ['WARN_DM07', 'WARN_DM05', 'WARN_DM06']);

  // Nhập lại cùng các sheet vào cùng phiên: không nhân đôi
  const reimport = await service.importExcel(manager, {
    sessionId: imported.sessionId, fileName: 'danhmuc.xlsx', contentBase64, sheets: selections,
  });
  assert.equal(reimport.imported, 0);
  assert.equal(reimport.duplicates, 8);
  await pg.close();
});

test('BHYT cấu hình cũ một sheet vẫn đọc/lưu tương thích', async () => {
  const { pg, service } = await makeService();
  await pg.query(
    `INSERT INTO bhyt_import_configs (user_id, sheet_name, column_mapping, sheets)
     VALUES (NULL, 'WARN_DM07', $1::jsonb, '[]'::jsonb)`,
    [JSON.stringify({ maLk: 'MA_LK', maLoi: 'MÃ LỖI' })],
  );
  const config = await service.getImportConfig(manager);
  assert.equal(config.sheetName, 'WARN_DM07');
  assert.deepEqual(config.sheets.map((s: any) => s.sheetName), ['WARN_DM07']);
  assert.equal(config.sheets[0].columnMapping.maLk, 'MA_LK');
  const saved = await service.saveImportConfig(manager, {
    scope: 'mine', sheetName: 'WARN_DM05', columnMapping: { maLk: 'MA_LK', moTa: 'MO_TA' },
  });
  assert.deepEqual(saved.sheets.map((s: any) => s.sheetName), ['WARN_DM05']);
  await pg.close();
});

test('BHYT xoá phiên: chỉ khi mọi ca đang xử lý, chặn kèm số ca trạng thái khác; lọc cột Excel', async () => {
  const { pg, service } = await makeService();
  const contentBase64 = await sampleExcelBase64();
  const inspected = await service.inspectExcel(manager, { fileName: 'f.xlsx', contentBase64 });
  const mapping = inspected.sheets.find((s: any) => s.name === 'WARN_DM07')!.suggestedMapping;
  const imported = await service.importExcel(manager, {
    fileName: 'f.xlsx', contentBase64, sheetName: 'WARN_DM07', columnMapping: mapping,
  });
  // Lọc cột kiểu Excel phía máy chủ
  const filtered = await service.listCases(manager, {
    sessionId: imported.sessionId,
    colFilters: JSON.stringify({ status: { op: 'in', values: ['DANG_XU_LY'] }, maLk: { op: 'startsWith', value: 'LK' } }),
    sortBy: 'maLk', sortDir: 'asc',
  });
  assert.equal(filtered.total, 2);
  const none = await service.listCases(manager, {
    sessionId: imported.sessionId,
    colFilters: JSON.stringify({ status: { op: 'eq', value: 'DA_KET_THUC' } }),
  });
  assert.equal(none.total, 0);
  // Phân trang phiên
  const paged = await service.listSessions(manager, { page: 1, pageSize: 1 });
  assert.equal(paged.total, 1);
  assert.equal(paged.items.length, 1);
  // Một ca chuyển trạng thái -> chặn xoá, báo số ca
  const caseId = filtered.items[0]!.id;
  await service.assignCase(manager, caseId, { assigneeId: 7 });
  await service.transition(doctor7, caseId, { action: 'confirm-error' });
  await assert.rejects(() => service.deleteSession(manager, imported.sessionId), /1 ca không ở trạng thái Đang xử lý/);
  assert.equal((await service.listSessions(manager)).length, 1);
  // Hoàn lùi về Đang xử lý -> xoá được cả phiên + ca
  await service.transition(manager, caseId, { action: 'revert' });
  const deleted = await service.deleteSession(manager, imported.sessionId);
  assert.equal(deleted.deletedCases, 2);
  assert.equal((await service.listSessions(manager)).length, 0);
  assert.equal((await service.listCases(manager, {})).total, 0);
  await assert.rejects(() => service.deleteSession(manager, imported.sessionId), /Không tìm thấy/);
  await pg.close();
});
