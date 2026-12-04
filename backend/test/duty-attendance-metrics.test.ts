import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ATTENDANCE_SYSTEM_METRICS,
  ATTENDANCE_SYSTEM_METRIC_KEYS,
  attendanceDayClass,
  calculateAttendanceMetrics,
  allocateAttendanceRest,
  attendanceRestCredits,
  nextDate,
  pairAttendanceRest,
  nextRestDate,
  restCreditValid,
  restDutyWindow,
  restExpiryOf,
  previousDate,
} from '../src/modules/duty-attendance/attendance-metrics';

const codes = [
  { code: 'T', countValue: '1', calculationRole: 'DUTY' as const, deductsWorkday: false, restSource: 'ANY_DUTY' as const },
  { code: 'TC', countValue: '1', calculationRole: 'REINFORCEMENT' as const, deductsWorkday: false, restSource: 'ANY_DUTY' as const },
  { code: 'NB', countValue: '1', calculationRole: 'REST' as const, deductsWorkday: true, restSource: 'ANY_DUTY' as const },
  { code: 'NB2', countValue: '0.5', calculationRole: 'REST' as const, deductsWorkday: true, restSource: 'ANY_DUTY' as const },
  { code: 'P', countValue: '1', calculationRole: 'NONE' as const, deductsWorkday: true, restSource: 'ANY_DUTY' as const },
  { code: 'H2', countValue: '0.5', calculationRole: 'NONE' as const, deductsWorkday: true, restSource: 'ANY_DUTY' as const },
];

/** Các ngày của tháng (YYYY-MM) */
const monthDates = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};

const weekdayWeek = ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08', '2026-08-09', '2026-08-10', '2026-08-11'];

test('danh sách biến: đổi tên nghỉ bù trực, bỏ nghỉ tăng cường; mã cũ vẫn được nhận để công thức cũ không lỗi', () => {
  const shown = ATTENDANCE_SYSTEM_METRICS.map((metric) => metric.key as string);
  for (const key of ['SYS_NGHI_BU_TRUC_NGAY_THUONG', 'SYS_NGHI_BU_TRUC_NGAY_NGHI', 'SYS_NGHI_BU_TRUC_NGAY_LE', 'SYS_TANG_CUONG_NGAY_THUONG', 'SYS_TANG_CUONG_NGAY_NGHI', 'SYS_TANG_CUONG_NGAY_LE']) assert.ok(shown.includes(key), key);
  for (const key of ['SYS_NGHI_TRUC_NGAY_THUONG', 'SYS_NGHI_TANG_CUONG_NGAY_THUONG', 'SYS_NGHI_TANG_CUONG_NGAY_NGHI', 'SYS_NGHI_TANG_CUONG_NGAY_LE', 'SYS_CON_DUOC_BU']) {
    assert.equal(shown.includes(key), false, `${key} không còn hiển thị`);
    assert.ok(ATTENDANCE_SYSTEM_METRIC_KEYS.has(key), `${key} vẫn được nhận trong công thức cũ`);
  }
  assert.equal(ATTENDANCE_SYSTEM_METRICS.find((m) => m.key === 'SYS_NGHI_BU_TRUC_NGAY_LE')?.label, 'Nghỉ bù trực ngày lễ');
});

test('ngày liền trước/liền sau qua ranh giới tháng và năm', () => {
  assert.equal(previousDate('2026-12-01'), '2026-11-30');
  assert.equal(previousDate('2027-01-01'), '2026-12-31');
  assert.equal(previousDate('2028-03-01'), '2028-02-29');
  assert.equal(nextDate('2026-11-30'), '2026-12-01');
});

test('biến nghiệp vụ tính Ngày công theo ngày làm việc, lễ ưu tiên hơn cuối tuần và trừ ký hiệu theo countValue', () => {
  const result = calculateAttendanceMetrics({
    monthDates: weekdayWeek,
    // 08/08 là Thứ Bảy nhưng vẫn phải là ngày lễ, không phải ngày nghỉ thường.
    holidayDates: ['2026-08-08'],
    codes,
    entries: [
      { date: '2026-08-03', code: 'P' },
      { date: '2026-08-04', code: 'H2' },
      { date: '2026-08-05', code: 'T' },
      { date: '2026-08-08', code: 'T' },
      { date: '2026-08-09', code: 'TC' },
    ],
  });
  // 7 ngày Thứ Hai–Sáu trong dữ liệu (03–07,10–11), trừ P 1 và H2 0.5.
  assert.equal(result.values.SYS_NGAY_CONG, 5.5);
  assert.equal(result.values.SYS_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_TRUC_NGAY_LE, 1, 'ngày lễ trùng Thứ Bảy phải tính trực ngày lễ');
  assert.equal(result.values.SYS_TRUC_NGAY_NGHI, 0);
  assert.equal(result.values.SYS_TANG_CUONG_NGAY_NGHI, 1);
});

test('nghỉ bù ngay ngày liền sau ca Trực được xếp theo loại ngày của ca Trực: thường / lễ / nghỉ', () => {
  const result = calculateAttendanceMetrics({
    monthDates: monthDates('2026-08'),
    holidayDates: ['2026-08-17'], // Thứ Hai là ngày lễ
    codes,
    entries: [
      { date: '2026-08-03', code: 'T' }, // Thứ Hai thường
      { date: '2026-08-04', code: 'NB' }, // → nghỉ bù trực ngày thường
      { date: '2026-08-17', code: 'T' }, // Thứ Hai ngày lễ
      { date: '2026-08-18', code: 'NB' }, // → nghỉ bù trực ngày lễ
      { date: '2026-08-23', code: 'T' }, // Chủ nhật
      { date: '2026-08-24', code: 'NB2' }, // → nghỉ bù trực ngày nghỉ (nửa ngày)
    ],
  });
  assert.equal(result.values.SYS_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_TRUC_NGAY_LE, 1);
  assert.equal(result.values.SYS_TRUC_NGAY_NGHI, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_LE, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_NGHI, 0.5);
  assert.equal(result.values.SYS_NGHI_BU_CHUA_GAN, 0);
  assert.deepEqual(result.warnings, []);
  // Tên cũ vẫn trả cùng giá trị cho công thức đã lưu trước khi đổi tên.
  assert.equal(result.values.SYS_NGHI_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_NGHI_TRUC_NGAY_LE, 1);
  assert.equal(result.values.SYS_NGHI_TRUC_NGAY_NGHI, 0.5);
  assert.equal(result.values.SYS_NGHI_TANG_CUONG_NGAY_THUONG, 0);
});

test('qua tháng: Trực thứ Hai 30/11/2026 → nghỉ bù thứ Ba 01/12/2026 được tính ở tháng 12 là nghỉ bù trực ngày thường', () => {
  const entries = [
    { date: '2026-11-30', code: 'T' },
    { date: '2026-12-01', code: 'NB' },
  ];
  const december = calculateAttendanceMetrics({ monthDates: monthDates('2026-12'), holidayDates: [], codes, entries });
  assert.equal(december.values.SYS_TRUC_NGAY_THUONG, 0, 'ca Trực thuộc tháng 11 không cộng vào tháng 12');
  assert.equal(december.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.deepEqual(december.warnings, []);
  const november = calculateAttendanceMetrics({ monthDates: monthDates('2026-11'), holidayDates: [], codes, entries });
  assert.equal(november.values.SYS_TRUC_NGAY_THUONG, 1);
  assert.equal(november.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0);
});

test('chuyển khoa: ca Trực ở khoa cũ vẫn là căn cứ cho nghỉ bù ở khoa mới; nghỉ bù khoa khác không cộng vào khoa này', () => {
  const result = calculateAttendanceMetrics({
    monthDates: ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06'],
    holidayDates: [],
    codes,
    entries: [
      { date: '2026-08-03', code: 'T', current: false }, // Trực ở khoa cũ
      { date: '2026-08-04', code: 'NB' }, // nghỉ bù ở khoa này
      { date: '2026-08-05', code: 'T' },
      { date: '2026-08-06', code: 'NB', current: false }, // nghỉ bù ghi ở khoa khác
    ],
  });
  assert.equal(result.values.SYS_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_NGHI_BU_CHUA_GAN, 0);
});

test('Ngày công chỉ tính những ngày nhân viên thuộc khoa: chuyển khoa 16/11 → khoa cũ 10 ngày, khoa mới 11 ngày', () => {
  const dates = monthDates('2026-11');
  const firstHalf = dates.filter((date) => date <= '2026-11-15');
  const secondHalf = dates.filter((date) => date > '2026-11-15');
  const oldDept = calculateAttendanceMetrics({ monthDates: dates, holidayDates: [], memberDates: firstHalf, codes, entries: [{ date: '2026-11-02', code: 'P' }] });
  const newDept = calculateAttendanceMetrics({ monthDates: dates, holidayDates: [], memberDates: secondHalf, codes, entries: [] });
  const wholeMonth = calculateAttendanceMetrics({ monthDates: dates, holidayDates: [], codes, entries: [] });
  assert.equal(oldDept.values.SYS_NGAY_CONG, 9, '10 ngày làm việc 01–15/11 trừ 1 ngày phép');
  assert.equal(newDept.values.SYS_NGAY_CONG, 11, '11 ngày làm việc 16–30/11');
  assert.equal(wholeMonth.values.SYS_NGAY_CONG, 21, 'không có lịch sử chuyển khoa → cả tháng như trước');
});

test('ngày làm bù cuối tuần được tính như ngày thường nhưng ngày lễ vẫn ưu tiên để không sai phân loại', () => {
  const result = calculateAttendanceMetrics({
    monthDates: ['2026-08-08', '2026-08-09'],
    holidayDates: ['2026-08-09'],
    workdayDates: ['2026-08-08', '2026-08-09'],
    codes,
    entries: [{ date: '2026-08-08', code: 'T' }, { date: '2026-08-09', code: 'TC' }],
  });
  assert.equal(result.values.SYS_NGAY_CONG, 1, 'Thứ Bảy làm bù tăng một Ngày công');
  assert.equal(result.values.SYS_TRUC_NGAY_THUONG, 1, 'Trực ngày làm bù là trực ngày thường');
  assert.equal(result.values.SYS_TANG_CUONG_NGAY_LE, 1, 'Ngày lễ trùng ngày làm bù vẫn ưu tiên là ngày lễ');
});

test('nghỉ bù rơi vào ngày nghỉ (Chủ nhật, Thứ Bảy) hoặc ngày lễ không được tính, đưa vào cột không đúng quy tắc; ngày làm bù vẫn hợp lệ', () => {
  const result = calculateAttendanceMetrics({
    monthDates: monthDates('2026-08'),
    holidayDates: ['2026-08-18'], // Thứ Ba là ngày lễ
    workdayDates: ['2026-08-29'], // Thứ Bảy làm bù
    codes,
    entries: [
      { date: '2026-08-01', code: 'T' }, // Thứ Bảy
      { date: '2026-08-02', code: 'NB' }, // Chủ nhật — ngày nghỉ
      { date: '2026-08-07', code: 'T' }, // Thứ Sáu
      { date: '2026-08-08', code: 'NB2' }, // Thứ Bảy — ngày nghỉ
      { date: '2026-08-17', code: 'T' }, // Thứ Hai
      { date: '2026-08-18', code: 'NB' }, // Thứ Ba ngày lễ
      { date: '2026-08-28', code: 'T' }, // Thứ Sáu
      { date: '2026-08-29', code: 'NB' }, // Thứ Bảy làm bù → hợp lệ, nghỉ bù trực ngày thường
    ],
  });
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_NGHI, 0);
  assert.equal(result.values.SYS_NGHI_BU_CHUA_GAN, 2.5);
  assert.deepEqual(result.warnings, [
    'Ngày 02/08/2026: nghỉ bù vào ngày nghỉ cuối tuần — nghỉ bù trực chỉ nhập vào ngày làm việc',
    'Ngày 08/08/2026: nghỉ bù vào ngày nghỉ cuối tuần — nghỉ bù trực chỉ nhập vào ngày làm việc',
    'Ngày 18/08/2026: nghỉ bù vào ngày lễ — nghỉ bù trực chỉ nhập vào ngày làm việc',
  ]);
  const days = pairAttendanceRest({ codes, entries: [{ date: '2026-08-01', code: 'T' }, { date: '2026-08-02', code: 'NB' }], isWorkingDay: (date) => date !== '2026-08-02' });
  assert.deepEqual(days.map((day) => [day.paired, day.excess, day.nonWorkingDay]), [[0, 1, true]]);
  const legacyCall = pairAttendanceRest({ codes, entries: [{ date: '2026-08-01', code: 'T' }, { date: '2026-08-02', code: 'NB' }] });
  assert.equal(legacyCall[0]?.nonWorkingDay, false, 'không truyền lịch ngày làm việc → giữ hành vi cũ');
});

// ---------------------------------------------------------------------------------------------------------------
// Nghỉ bù trực "trừ lần": nhập tự do vào ngày làm việc, trừ ca Trực gần nhất còn chưa bù, không vượt số ca Trực.
// Tháng 8/2026: 01 Thứ Bảy, 03 Thứ Hai, 05 Thứ Tư, 07 Thứ Sáu, 10 Thứ Hai, 31 Thứ Hai; 31/07/2026 Thứ Sáu.
// ---------------------------------------------------------------------------------------------------------------
const augustHolidays = new Set<string>();
const isAugustWorkingDay = (date: string) => attendanceDayClass(date, augustHolidays) === 'WEEKDAY';

test('trừ lần: Trực T2 + T4 → nghỉ bù T6 trừ ca T4, nghỉ bù T2 tuần sau trừ ca T2 tuần trước, nghỉ bù thêm bị vượt', () => {
  const entries = [
    { date: '2026-08-03', code: 'T' }, { date: '2026-08-05', code: 'T' },
    { date: '2026-08-07', code: 'NB' }, { date: '2026-08-10', code: 'NB' }, { date: '2026-08-11', code: 'NB' },
  ];
  const allocation = allocateAttendanceRest({ codes, entries, isWorkingDay: isAugustWorkingDay });
  assert.deepEqual(allocation.days.map((d) => [d.date, d.allocations, d.excess, d.reason, d.available]), [
    ['2026-08-07', [{ dutyDate: '2026-08-05', paired: 1 }], 0, null, 2],
    ['2026-08-10', [{ dutyDate: '2026-08-03', paired: 1 }], 0, null, 1],
    ['2026-08-11', [], 1, 'NO_CREDIT', 0],
  ]);
  assert.equal(allocation.days[2]?.creditTotal, 2, 'đã nghỉ bù hết 2 ca Trực');
  const result = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries });
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 2);
  assert.equal(result.values.SYS_NGHI_BU_CHUA_GAN, 1);
  assert.equal(result.values.SYS_TRUC_CHUA_NGHI_BU, 0);
  assert.deepEqual(result.warnings, ['Ngày 11/08/2026: nghỉ bù 1 vượt số ca Trực còn chưa bù (0) — ca Trực chỉ được bù trong tháng; ca Trực cuối tháng được bù vào ngày làm việc đầu tiên của tháng sau']);
  // Nghỉ bù không cần liền sau: Trực T2 → nghỉ bù T5 vẫn hợp lệ.
  const late = pairAttendanceRest({ codes, isWorkingDay: isAugustWorkingDay, entries: [{ date: '2026-08-03', code: 'T' }, { date: '2026-08-06', code: 'NB' }] });
  assert.deepEqual(late.map((d) => [d.paired, d.excess]), [[1, 0]]);
});

test('trừ lần: phân loại theo ca Trực được trừ (gần nhất trước); Tăng cường không phát sinh nghỉ bù; nghỉ bù trước mọi ca Trực là vượt', () => {
  const result = calculateAttendanceMetrics({
    monthDates: monthDates('2026-08'), holidayDates: ['2026-08-17'], codes,
    entries: [
      { date: '2026-08-01', code: 'T' }, // Thứ Bảy
      { date: '2026-08-04', code: 'T' }, // Thứ Ba
      { date: '2026-08-06', code: 'NB' }, // → ca 04/08: ngày thường
      { date: '2026-08-07', code: 'NB' }, // → ca 01/08: ngày nghỉ
      { date: '2026-08-12', code: 'TC' },
      { date: '2026-08-13', code: 'NB2' }, // tăng cường không phải căn cứ → vượt
      { date: '2026-08-17', code: 'T' }, // ngày lễ
      { date: '2026-08-24', code: 'NB' }, // → ca lễ 17/08 (một tuần sau vẫn được)
    ],
  });
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_NGHI, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_LE, 1);
  assert.equal(result.values.SYS_NGHI_BU_CHUA_GAN, 0.5);
  assert.match(result.warnings[0] ?? '', /13\/08\/2026: nghỉ bù 0,5 vượt số ca Trực còn chưa bù \(0\)/);
  const none = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries: [{ date: '2026-08-04', code: 'NB' }, { date: '2026-08-05', code: 'T' }] });
  assert.deepEqual(none.warnings, ['Ngày 04/08/2026: nghỉ bù nhưng trước đó không có ca Trực nào còn trong hạn — ca Trực chỉ được bù trong tháng; ca Trực cuối tháng được bù vào ngày làm việc đầu tiên của tháng sau']);
  assert.equal(none.values.SYS_TRUC_CHUA_NGHI_BU, 1, 'ca Trực 05/08 chưa nghỉ bù');
});

test('trừ lần: NB2 trừ nửa ca, nửa còn lại bù sau; mỗi ngày tối đa 1 (NB + NB2 cùng ngày là vượt)', () => {
  const allocation = allocateAttendanceRest({ codes, isWorkingDay: isAugustWorkingDay, entries: [
    { date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'NB2' }, { date: '2026-08-05', code: 'NB2' }, { date: '2026-08-06', code: 'NB2' },
    { date: '2026-08-10', code: 'T' }, { date: '2026-08-11', code: 'T' }, { date: '2026-08-12', code: 'NB' }, { date: '2026-08-12', code: 'NB2' },
  ] });
  assert.deepEqual(allocation.days.map((d) => [d.date, d.paired, d.excess, d.reason]), [
    ['2026-08-04', 0.5, 0, null], ['2026-08-05', 0.5, 0, null], ['2026-08-06', 0, 0.5, 'NO_CREDIT'],
    ['2026-08-12', 1, 0.5, 'DAY_LIMIT'],
  ]);
  assert.equal(allocation.dayLimit, 1);
  assert.equal(allocation.remaining.get('2026-08-10'), 1, 'ca 10/08 còn chờ bù');
  assert.equal(allocation.remaining.get('2026-08-11'), 0);
});

test('hạn nghỉ bù: trong tháng + cầu sang ngày làm việc đầu tiên tháng sau (mặc định), đến hết tháng sau, không giới hạn', () => {
  const holidays = new Set(['2026-09-01', '2026-09-02']);
  const working = (date: string) => attendanceDayClass(date, holidays) === 'WEEKDAY';
  // Trực Thứ Sáu 31/07 → Thứ Hai 03/08 là ngày làm việc đầu tiên tháng sau.
  assert.equal(restCreditValid('2026-07-31', '2026-08-03', 'MONTH_BRIDGE', working), true);
  assert.equal(restCreditValid('2026-07-31', '2026-08-04', 'MONTH_BRIDGE', working), false);
  assert.equal(restCreditValid('2026-07-29', '2026-07-31', 'MONTH_BRIDGE', working), true, 'trong tháng nhập lúc nào cũng được');
  assert.equal(restCreditValid('2026-07-29', '2026-08-03', 'MONTH_BRIDGE', working), false, 'Trực Thứ Tư cuối tháng không cầu sang tháng sau');
  assert.equal(restCreditValid('2026-08-31', '2026-09-03', 'MONTH_BRIDGE', working), true, 'Trực 31/08, lễ 01–02/09 → Thứ Năm 03/09');
  assert.equal(restCreditValid('2026-07-31', '2026-08-31', 'NEXT_MONTH', working), true);
  assert.equal(restCreditValid('2026-07-31', '2026-09-03', 'NEXT_MONTH', working), false);
  assert.equal(restCreditValid('2026-01-05', '2026-12-31', 'NONE', working), true);
  assert.equal(restCreditValid('2026-08-03', '2026-08-03', 'NONE', working), false, 'không bù trong chính ngày Trực');
  assert.equal(restExpiryOf('next_month'), 'NEXT_MONTH');
  assert.equal(restExpiryOf('bậy'), 'MONTH_BRIDGE');
  const entries = [{ date: '2026-07-31', code: 'T' }, { date: '2026-08-03', code: 'NB2' }, { date: '2026-08-04', code: 'NB2' }];
  const bridge = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries });
  assert.equal(bridge.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0.5, 'nghỉ bù 03/08 trừ ca Trực 31/07');
  assert.equal(bridge.values.SYS_NGHI_BU_CHUA_GAN, 0.5, 'nửa ca còn lại hết hạn sau 03/08');
  assert.match(bridge.warnings[0] ?? '', /04\/08\/2026: nghỉ bù nhưng trước đó không có ca Trực nào còn trong hạn/);
  const july = calculateAttendanceMetrics({ monthDates: monthDates('2026-07'), holidayDates: [], codes, entries });
  assert.equal(july.values.SYS_TRUC_CHUA_NGHI_BU, 0.5, 'tháng 7: ca Trực 31/07 còn nửa ca chưa nghỉ bù');
  const nextMonth = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries, restExpiry: 'NEXT_MONTH' });
  assert.equal(nextMonth.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(nextMonth.values.SYS_NGHI_BU_CHUA_GAN, 0);
  assert.equal(calculateAttendanceMetrics({ monthDates: monthDates('2026-07'), holidayDates: [], codes, entries, restExpiry: 'NONE' }).values.SYS_TRUC_CHUA_NGHI_BU, 0);
});

test('Trực chưa nghỉ bù: tính ca Trực trong tháng của khoa này còn chưa bù, kể cả bù ở tháng sau', () => {
  const entries = [
    { date: '2026-08-03', code: 'T' }, { date: '2026-08-05', code: 'T' }, { date: '2026-08-07', code: 'NB' },
    { date: '2026-08-12', code: 'T' }, { date: '2026-08-14', code: 'NB2' },
    { date: '2026-08-19', code: 'T', current: false }, // ca ở khoa khác
    { date: '2026-08-31', code: 'T' }, { date: '2026-09-01', code: 'NB' }, // bù ở tháng 9
  ];
  const result = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries });
  assert.equal(result.values.SYS_TRUC_CHUA_NGHI_BU, 1.5, 'ca 03/08 + nửa ca 12/08');
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1.5);
  assert.ok(ATTENDANCE_SYSTEM_METRIC_KEYS.has('SYS_TRUC_CHUA_NGHI_BU'));
});

test('ngày còn nhập được nghỉ bù (cho giao diện): báo ca Trực sẽ bị trừ; không mở ngày làm "lấy" ca Trực của nghỉ bù khác', () => {
  const dates = monthDates('2026-08').slice(0, 12);
  const base = [{ date: '2026-08-03', code: 'T' }, { date: '2026-08-05', code: 'T' }, { date: '2026-08-07', code: 'NB' }];
  const credits = attendanceRestCredits({ codes, entries: base, isWorkingDay: isAugustWorkingDay, dates });
  assert.equal(credits['2026-08-03'], undefined, 'chưa có ca Trực trước');
  assert.deepEqual(credits['2026-08-04'], { amount: 1, dutyDate: '2026-08-03', available: 1 });
  assert.deepEqual(credits['2026-08-06'], { amount: 1, dutyDate: '2026-08-05', available: 2 });
  assert.deepEqual(credits['2026-08-07'], { amount: 1, dutyDate: '2026-08-05', available: 2 }, 'ngày đã có NB vẫn đổi được');
  assert.equal(credits['2026-08-08'], undefined, 'Thứ Bảy');
  assert.deepEqual(credits['2026-08-10'], { amount: 1, dutyDate: '2026-08-03', available: 1 });
  const full = attendanceRestCredits({ codes, entries: [...base, { date: '2026-08-10', code: 'NB' }], isWorkingDay: isAugustWorkingDay, dates });
  assert.equal(full['2026-08-11'], undefined, 'hết ca Trực chưa bù');
  assert.equal(full['2026-08-04'], undefined, 'thêm NB 04/08 sẽ làm NB 10/08 mất căn cứ');
  assert.ok(full['2026-08-10'], 'ngày 10/08 vẫn đổi NB ↔ NB2 được');
  const half = attendanceRestCredits({ codes, entries: [{ date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'NB2' }], isWorkingDay: isAugustWorkingDay, dates });
  assert.equal(half['2026-08-05']?.amount, 0.5, 'còn nửa ca → chỉ NB2');
  assert.equal(half['2026-08-04']?.amount, 1);
  assert.deepEqual(attendanceRestCredits({ codes, entries: [], dates }), {});
});
