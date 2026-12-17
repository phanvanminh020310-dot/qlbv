import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import {
  isLockedDate,
  presentStrength,
  signHash,
  totalStrength,
  validateEntryInput,
} from '../src/modules/daily-strength/daily-strength.logic';

const migrationPath = (...parts: string[]) => resolve(__dirname, '..', 'drizzle', ...parts);

test('quân số: tổng tự tính, có mặt trừ vắng cả ngày và nửa buổi nghỉ bù', () => {
  const types = [{ quantity: 5 }, { quantity: 20 }, { quantity: 3 }];
  assert.equal(totalStrength(types), 28);
  assert.equal(
    presentStrength(28, [
      { category: 'PHEP' },
      { category: 'CONG_TAC' },
      { category: 'NGHI_BU_SANG' },
      { category: 'NGHI_BU_CHIEU' },
    ]),
    25,
  );
});

test('quân số: qua ngày tự khóa kể cả cuối tuần/lễ, hôm nay còn mở', () => {
  assert.equal(isLockedDate('2026-12-16', '2026-12-17'), true);
  assert.equal(isLockedDate('2026-12-17', '2026-12-17'), false);
});

test('quân số: ràng buộc nhập — một người một lý do, lý do chi tiết bắt buộc, vắng không vượt tổng', () => {
  assert.deepEqual(
    validateEntryInput(
      [{ employeeTypeId: 1, quantity: 10 }],
      [{ category: 'CONG_TAC', userId: 7, detailReason: 'Bệnh viện Quân y 175' }],
    ),
    [],
  );
  assert.ok(
    validateEntryInput(
      [{ employeeTypeId: 1, quantity: 10 }],
      [
        { category: 'PHEP', userId: 7 },
        { category: 'OM' as never, userId: 7 },
      ],
    ).length >= 2,
  );
  assert.ok(
    validateEntryInput([{ employeeTypeId: 1, quantity: 10 }], [{ category: 'DI_HOC', userId: 8 }]).some((e) =>
      e.includes('bắt buộc'),
    ),
  );
  assert.ok(
    validateEntryInput(
      [{ employeeTypeId: 1, quantity: 1 }],
      [
        { category: 'PHEP', userId: 8 },
        { category: 'THAI_SAN', userId: 9 },
      ],
    ).some((e) => e.includes('vượt')),
  );
  assert.ok(validateEntryInput([{ employeeTypeId: 1, quantity: -1 }], []).length > 0);
});

test('quân số: băm ký đổi khi sửa số sau ký, ổn định khi không đổi', () => {
  const base = {
    reportDate: '2026-12-17',
    departmentId: 3,
    types: [{ typeCode: 'SQ', quantity: 5 }],
    absences: [{ category: 'PHEP', userId: 9, detailReason: '' }],
  };
  assert.equal(signHash(base), signHash({ ...base }));
  assert.notEqual(signHash(base), signHash({ ...base, types: [{ typeCode: 'SQ', quantity: 6 }] }));
});

test('migration 0065: tạo bảng quân số, chạy lại an toàn, khởi tạo cột từ khoa, ràng buộc duy nhất', async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  await pg.exec(readFileSync(migrationPath('0000_init_khoi_tao.sql'), 'utf8'));
  await pg.exec(readFileSync(migrationPath('0052_danh_muc_loai_nhan_vien.sql'), 'utf8'));
  await pg.exec(
    `INSERT INTO departments (code, name, short_name, report_enabled, active) VALUES
     ('A1','Khoa Nội','A1',true,true), ('KHTB','Kế hoạch tổng hợp','KHTH',false,true)`,
  );
  const migration = readFileSync(migrationPath('0065_tong_hop_quan_so_hang_ngay.sql'), 'utf8');
  await pg.exec(migration);
  await pg.exec(migration); // chạy lại không lỗi, không nhân bản cột
  const cols = await pg.query<{ label: string }>('SELECT label FROM daily_strength_columns ORDER BY label');
  assert.deepEqual(cols.rows, [{ label: 'A1' }], 'chỉ khoa có nhập báo cáo mới thành cột mặc định');

  await pg.exec(`INSERT INTO daily_strength_days (report_date) VALUES ('2026-12-17')`);
  const dept = await pg.query<{ id: number }>(`SELECT id FROM departments WHERE code='A1'`);
  const day = await pg.query<{ id: number }>('SELECT id FROM daily_strength_days');
  await pg.exec(
    `INSERT INTO daily_strength_entries (day_id, department_id, total_strength) VALUES (${day.rows[0].id}, ${dept.rows[0].id}, 28)`,
  );
  await assert.rejects(
    pg.exec(
      `INSERT INTO daily_strength_entries (day_id, department_id, total_strength) VALUES (${day.rows[0].id}, ${dept.rows[0].id}, 1)`,
    ),
    'một khoa một bản ghi mỗi ngày',
  );
  await assert.rejects(
    pg.exec(
      `INSERT INTO daily_strength_entries (day_id, department_id, total_strength) VALUES (${day.rows[0].id}, ${dept.rows[0].id}, -5)`,
    ),
  );
});
