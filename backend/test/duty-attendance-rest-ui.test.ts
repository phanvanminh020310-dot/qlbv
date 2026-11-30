import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  ATTENDANCE_ROW_HOVER_CELL,
  ATTENDANCE_ROW_HOVER_FIRST_CELL,
  ATTENDANCE_ROW_HOVER_NAME,
  prevDay,
  restEntryState,
} from '../../frontend/src/lib/duty-attendance-rest';

const day = (date: string, extra: { isRest?: boolean; holidayName?: string } = {}) => ({ date, isRest: false, ...extra });

test('giao diện: nghỉ bù trực ẩn ở ngày nghỉ/lễ, mờ khi hôm trước chưa Trực, mở khi hôm trước có Trực', () => {
  // Trực Thứ Bảy 05/12/2026 → Chủ nhật 06/12 là ngày nghỉ.
  const sunday = restEntryState(day('2026-12-06', { isRest: true }), ['2026-12-05']);
  assert.equal(sunday.allowed, false);
  assert.equal(sunday.reason, 'NON_WORKING_DAY');
  assert.match(sunday.message, /06\/12 là Chủ nhật — ngày nghỉ nên không nhập nghỉ bù trực/);
  // Trực Thứ Sáu → Thứ Bảy cũng là ngày nghỉ.
  assert.match(restEntryState(day('2026-12-05', { isRest: true }), ['2026-12-04']).message, /Thứ Bảy — ngày nghỉ/);
  // Trực Thứ Hai → Thứ Ba ngày lễ.
  const holiday = restEntryState(day('2026-09-02', { isRest: true, holidayName: 'Quốc khánh' }), ['2026-09-01']);
  assert.equal(holiday.reason, 'NON_WORKING_DAY');
  assert.match(holiday.message, /ngày lễ \(Quốc khánh\)/);
  // Ngày làm việc nhưng hôm trước không có Trực.
  const noDuty = restEntryState(day('2026-12-08'), ['2026-12-05']);
  assert.equal(noDuty.reason, 'NO_DUTY_BEFORE');
  assert.match(noDuty.message, /ngày 07\/12 chưa có Trực/);
  // Hợp lệ, kể cả qua tháng.
  const ok = restEntryState(day('2026-12-01'), ['2026-11-30']);
  assert.equal(ok.allowed, true);
  assert.equal(ok.dutyBefore, '2026-11-30');
  assert.equal(restEntryState(day('2026-12-01'), undefined).allowed, false);
  assert.equal(prevDay('2027-01-01'), '2026-12-31');
});

test('giao diện: làm nổi bật dòng nhân viên khi rê chuột / thao tác, không làm mờ nội dung, áp cho cả cột dính', () => {
  for (const cls of [ATTENDANCE_ROW_HOVER_CELL, ATTENDANCE_ROW_HOVER_FIRST_CELL]) {
    assert.match(cls, /group-hover\/row:shadow-\[inset/);
    assert.match(cls, /group-focus-within\/row:shadow-\[inset/, 'cả khi thao tác bằng bàn phím');
    assert.doesNotMatch(cls, /opacity|blur|grayscale|brightness|text-transparent/, 'không làm chìm nội dung');
  }
  assert.match(ATTENDANCE_ROW_HOVER_FIRST_CELL, /inset_4px_0_0_0/, 'vạch nhấn bên trái ở ô đầu dòng');
  assert.match(ATTENDANCE_ROW_HOVER_NAME, /group-hover\/row:text-sky-900/);
  const page = readFileSync(resolve(__dirname, '..', '..', 'frontend', 'src', 'app', '(app)', 'cham-cong-truc', 'page.tsx'), 'utf8');
  const tbody = page.slice(page.indexOf('<tbody>'), page.indexOf('</tbody>'));
  assert.match(tbody, /className=\{`group\/row /, 'dòng là nhóm hover có tên — không bị ảnh hưởng bởi phần tử .group bên ngoài');
  const cells = tbody.match(/<td key=/g) ?? [];
  const hovered = tbody.match(/\$\{rowHover\}/g) ?? [];
  assert.equal(hovered.length, cells.length, 'mọi loại ô của dòng (hành chính, ngày, nhập tay, công thức) đều được làm nổi bật');
  assert.match(page, /restEntryState\(date, data\.dutyDates/);
  assert.match(page, /filter\(\(code\) => !restHidden\(code\)\)/, 'ngày nghỉ/lễ ẩn ký hiệu nghỉ bù');
});
