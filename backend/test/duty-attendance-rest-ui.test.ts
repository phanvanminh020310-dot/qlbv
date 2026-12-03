/// <reference lib="dom" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  ATTENDANCE_BOARD_CLASS,
  attendanceHoverColumn,
  attendanceHoverCss,
  prevDay,
  restEntryState,
  setAttendanceHoverColumn,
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

test('giao diện: giao điểm nhân viên × ngày — dòng có vạch trái/phải, cột có vạch trên/dưới, ô đang nhập có khung', () => {
  const css = attendanceHoverCss(['2026-12-01', '2026-12-02', '2026-12-01', 'x"];bad']);
  const rules = css.split('\n');
  const rule = (selector: string) => rules.find((line) => line.startsWith(`${selector}{`)) ?? '';
  const row = `.${ATTENDANCE_BOARD_CLASS} tbody tr:is(:hover,:focus-within)`;
  // Dòng: chỉ phủ nền; vạch nhấn ở đầu (trái) và cuối (phải) dòng — không kẻ trên/dưới.
  assert.match(rule(`${row} > td`), /box-shadow:inset 0 0 0 9999px rgb\(14 165 233 \/ 0\.11\)}$/);
  assert.match(rule(`${row} > td:first-child`), /inset 4px 0 0 0 #0284c7/);
  assert.match(rule(`${row} > td:last-child`), /inset -4px 0 0 0 #0284c7/);
  for (const line of rules.filter((line) => line.startsWith(row))) assert.doesNotMatch(line, /inset 0 -?\d+px 0 0/, 'dòng không còn viền trên/dưới');
  // Cột: vạch trên ở tiêu đề ngày, vạch dưới ở dòng cuối — không kẻ trái/phải.
  const col = `.${ATTENDANCE_BOARD_CLASS}[data-hcol="2026-12-01"]`;
  assert.match(rule(`${col} [data-col="2026-12-01"]`), /box-shadow:inset 0 0 0 9999px/);
  assert.match(rule(`${col} thead [data-col="2026-12-01"][data-col-top]`), /inset 0 4px 0 0 #0284c7/);
  assert.match(rule(`${col} tbody tr:last-child > [data-col="2026-12-01"]`), /inset 0 -4px 0 0 #0284c7/);
  for (const line of rules.filter((line) => line.startsWith(col))) assert.doesNotMatch(line, /inset -?\d+px 0 0 0 #/, 'cột không có viền trái/phải');
  // Ô giao nhau: khung 2px + nền đậm hơn; đứng SAU các quy tắc khác cùng độ ưu tiên.
  const cross = `${col} tbody tr:is(:hover,:focus-within) > [data-col="2026-12-01"]`;
  assert.match(rule(cross), /inset 0 0 0 2px #0284c7,inset 0 0 0 9999px rgb\(14 165 233 \/ 0\.22\)/);
  assert.ok(rules.indexOf(`${cross}{${rule(cross).split('{')[1]}`) > rules.findIndex((line) => line.startsWith(`${col} tbody tr:last-child`)));
  assert.equal(rules.filter((line) => line.includes('[data-hcol="2026-12-01"]')).length, 4, 'ngày trùng chỉ sinh một bộ quy tắc');
  assert.doesNotMatch(css, /bad|opacity|blur|grayscale|filter/, 'bỏ ngày không hợp lệ; không làm mờ nội dung');
});

test('giao diện: xác định cột ngày dưới con trỏ và đánh dấu trên bảng mà không render lại', () => {
  const cellWithDate = { closest: () => ({ getAttribute: () => '2026-12-02' }) };
  const table = { contains: () => true, dataset: {} as Record<string, string | undefined> };
  assert.equal(attendanceHoverColumn(cellWithDate as unknown as EventTarget, table as unknown as Element), '2026-12-02');
  assert.equal(attendanceHoverColumn({ closest: () => null } as unknown as EventTarget, table as unknown as Element), null, 'cột hành chính/công thức không làm nổi bật cột');
  assert.equal(attendanceHoverColumn(cellWithDate as unknown as EventTarget, { contains: () => false } as unknown as Element), null, 'phần tử ngoài bảng');
  assert.equal(attendanceHoverColumn(null, table as unknown as Element), null);
  setAttendanceHoverColumn(table as unknown as HTMLElement, '2026-12-02');
  assert.equal(table.dataset.hcol, '2026-12-02');
  setAttendanceHoverColumn(table as unknown as HTMLElement, null);
  assert.equal('hcol' in table.dataset, false);
  setAttendanceHoverColumn(null, '2026-12-02');
});

test('giao diện: bảng chấm công gắn đủ thuộc tính để làm nổi bật dòng + cột, kể cả khi toàn màn hình', () => {
  const page = readFileSync(resolve(__dirname, '..', '..', 'frontend', 'src', 'app', '(app)', 'cham-cong-truc', 'page.tsx'), 'utf8');
  assert.match(page, /<style>\{hoverCss\}<\/style>/);
  assert.match(page, /<table ref=\{tableRef\} onMouseOver=\{trackColumn\} onFocus=\{trackColumn\} onMouseLeave=/);
  assert.match(page, /\$\{ATTENDANCE_BOARD_CLASS\} min-w-max/);
  assert.match(page, /data-col=\{column\.kind === 'DAY' \? column\.day!\.date : undefined\} data-col-top=/, 'tiêu đề ngày mang vạch trên');
  assert.match(page, /<td key=\{column\.key\} data-col=\{day\.date\}/, 'ô ngày mang data-col');
  assert.doesNotMatch(page, /group-hover|group\/row|ROW_HOVER/, 'bỏ cách làm cũ (viền trên/dưới của dòng)');
  // Bảng (và thẻ <style>) nằm trong phần tử toàn màn hình → hiệu ứng giữ nguyên khi bấm Toàn màn hình.
  assert.match(page, /ref=\{boardFullScreenRef\}/);
  assert.match(page, /restEntryState\(date, data\.dutyDates/);
  assert.match(page, /filter\(\(code\) => !restHidden\(code\)\)/, 'ngày nghỉ/lễ ẩn ký hiệu nghỉ bù');
});

test('giao diện: Trực T6/T7/CN mở nghỉ bù Thứ Hai, Thứ Ba thì không; chuỗi lễ dời sang ngày làm việc kế tiếp', () => {
  const monday = { date: '2026-12-07', isRest: false, restDutyDates: ['2026-12-04', '2026-12-05', '2026-12-06'] };
  for (const duty of ['2026-12-04', '2026-12-05', '2026-12-06']) assert.equal(restEntryState(monday, [duty]).allowed, true, `Trực ${duty} → Thứ Hai`);
  assert.match(restEntryState(monday, ['2026-12-04']).message, /Ngày 04\/12 có ca Trực/);
  assert.match(restEntryState(monday, ['2026-12-04', '2026-12-06']).message, /không cộng dồn: chỉ nhập nghỉ bù một lần \(NB hoặc NB2\)/);
  const none = restEntryState(monday, ['2026-12-03']);
  assert.equal(none.reason, 'NO_DUTY_BEFORE');
  assert.match(none.message, /từ 04\/12–06\/12 chưa có Trực/);
  assert.equal(restEntryState({ date: '2026-12-08', isRest: false, restDutyDates: ['2026-12-07'] }, ['2026-12-04']).allowed, false, 'Thứ Ba là quá hạn');
  const afterHolidays = { date: '2026-09-04', isRest: false, restDutyDates: ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03'] };
  assert.equal(restEntryState(afterHolidays, ['2026-08-31']).allowed, true);
  assert.match(restEntryState({ date: '2026-12-05', isRest: true, restDutyDates: [] }, ['2026-12-04']).message, /dời sang ngày làm việc đầu tiên/);
});
