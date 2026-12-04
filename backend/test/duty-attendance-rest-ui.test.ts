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

test('giao diện: nghỉ bù trực ẩn ở ngày nghỉ/lễ, mờ khi hết ca Trực chưa bù, mở khi còn — báo ca Trực sẽ bị trừ', () => {
  const credit = { amount: 1, dutyDate: '2026-12-02', available: 2 };
  const sunday = restEntryState(day('2026-12-06', { isRest: true }), credit);
  assert.equal(sunday.allowed, false);
  assert.equal(sunday.reason, 'NON_WORKING_DAY');
  assert.match(sunday.message, /06\/12 là Chủ nhật — ngày nghỉ nên không nhập nghỉ bù trực/);
  assert.match(restEntryState(day('2026-12-05', { isRest: true }), credit).message, /Thứ Bảy — ngày nghỉ/);
  const holiday = restEntryState(day('2026-09-02', { isRest: true, holidayName: 'Quốc khánh' }), credit);
  assert.equal(holiday.reason, 'NON_WORKING_DAY');
  assert.match(holiday.message, /ngày lễ \(Quốc khánh\)/);
  // Ngày làm việc nhưng không còn ca Trực chưa bù (hoặc đã hết hạn).
  const noCredit = restEntryState(day('2026-12-08'), undefined);
  assert.equal(noCredit.reason, 'NO_CREDIT');
  assert.match(noCredit.message, /Không còn ca Trực nào chưa được nghỉ bù trước ngày 08\/12 \(ca Trực chỉ được bù trong tháng/);
  assert.match(restEntryState(day('2026-12-08'), undefined, 'NEXT_MONTH').message, /bù đến hết tháng sau/);
  assert.equal(restEntryState(day('2026-12-08'), { amount: 0, dutyDate: '', available: 0 }).allowed, false);
  // Hợp lệ: Trực Thứ Tư 02/12 → nghỉ bù Thứ Sáu 04/12 (không cần liền sau), báo trừ ca gần nhất.
  const ok = restEntryState(day('2026-12-04'), credit);
  assert.equal(ok.allowed, true);
  assert.match(ok.message, /Còn 2 ca Trực chưa nghỉ bù\. Nghỉ bù ngày này sẽ trừ vào ca Trực gần nhất: Thứ Tư 02\/12\./);
  const whole = restEntryState(day('2026-12-04'), { amount: 1, dutyDate: '2026-11-30', available: 1 }).message;
  assert.match(whole, /Thứ Hai 30\/11\. NB và NB2 đều dùng hết trọn 1 ca Trực/);
  assert.doesNotMatch(whole, /chỉ còn 0,5|chọn NB2/, 'không còn kiểu "nửa ca chờ bù sau"');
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
  assert.match(page, /restEntryState\(date, data\.restCredits\?\.\[person\.key\]\?\.\[date\.date\], data\.restExpiry\)/, 'mở nghỉ bù theo ca Trực chưa bù do máy chủ tính');
  assert.match(page, /filter\(\(code\) => !restHidden\(code\)\)/, 'ngày nghỉ/lễ ẩn ký hiệu nghỉ bù');
});
