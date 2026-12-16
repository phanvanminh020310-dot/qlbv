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
  for (const key of ['SYS_NGHI_TRUC_NGAY_THUONG', 'SYS_NGHI_TANG_CUONG_NGAY_THUONG', 'SYS_NGHI_TANG_CUONG_NGAY_NGHI', 'SYS_NGHI_TANG_CUONG_NGAY_LE', 'SYS_CON_DUOC_BU', 'SYS_LAM_THEO_NGAY_LE']) {
    assert.equal(shown.includes(key), false, `${key} không còn hiển thị`);
    assert.ok(ATTENDANCE_SYSTEM_METRIC_KEYS.has(key), `${key} vẫn được nhận trong công thức cũ`);
  }
  assert.equal(ATTENDANCE_SYSTEM_METRICS.find((m) => m.key === 'SYS_NGHI_BU_TRUC_NGAY_LE')?.label, 'Nghỉ bù trực ngày lễ');
  assert.equal(ATTENDANCE_SYSTEM_METRICS.find((m) => m.key === 'SYS_LAM_THEM_NGAY_LE')?.label, 'Làm thêm ngày lễ');
});

test('chỉ Trực đơn độc cấp nghỉ bù; Trực ghép vẫn vào tổng Trực nhưng bị loại khỏi biến làm thêm', () => {
  const entries = [
    { date: '2026-08-03', code: 'T' },
    { date: '2026-08-04', code: 'T' },
    { date: '2026-08-04', code: 'P' },
    { date: '2026-08-05', code: 'NB' },
  ];
  const result = calculateAttendanceMetrics({ monthDates: ['2026-08-03', '2026-08-04', '2026-08-05'], holidayDates: [], codes, entries, restExpiry: 'NONE' });
  assert.equal(result.values.SYS_TRUC_NGAY_THUONG, 2, 'tổng Trực cũ không đổi');
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_LAM_THEM_NGAY_THUONG, 0, 'một T đơn trừ một NB; T+P không cấp tín dụng');
  const credits = allocateAttendanceRest({ codes, entries, expiry: 'NONE' });
  assert.equal(credits.dutyByDate.get('2026-08-04'), undefined, 'T ghép không phải nguồn nghỉ bù');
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

const BRIDGE_LABEL = 'ca Trực chỉ được bù trong tháng; ca Trực cuối cùng của tháng được bù vào lần nhập đầu tiên của tháng sau (nếu lần đó là ca Trực thì ca tháng cũ hết hạn, không cộng dồn)';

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
  assert.deepEqual(result.warnings, [`Ngày 11/08/2026: nghỉ bù 1 vượt số ca Trực còn chưa bù (0) — ${BRIDGE_LABEL}`]);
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
  assert.deepEqual(none.warnings, [`Ngày 04/08/2026: nghỉ bù nhưng trước đó không có ca Trực nào còn trong hạn — ${BRIDGE_LABEL}`]);
  assert.equal(none.values.SYS_TRUC_CHUA_NGHI_BU, 1, 'ca Trực 05/08 chưa nghỉ bù');
});

test('NB2 (nghỉ bù nửa ngày) dùng hết cả ca Trực — không còn nửa ca để bù tiếp; mỗi ngày tối đa 1 (NB + NB2 cùng ngày là vượt)', () => {
  const allocation = allocateAttendanceRest({ codes, isWorkingDay: isAugustWorkingDay, entries: [
    { date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'NB2' }, { date: '2026-08-05', code: 'NB2' },
    { date: '2026-08-10', code: 'T' }, { date: '2026-08-11', code: 'T' }, { date: '2026-08-12', code: 'NB' }, { date: '2026-08-12', code: 'NB2' },
  ] });
  assert.deepEqual(allocation.days.map((d) => [d.date, d.paired, d.excess, d.reason]), [
    ['2026-08-04', 0.5, 0, null], ['2026-08-05', 0, 0.5, 'NO_CREDIT'],
    ['2026-08-12', 1, 0.5, 'DAY_LIMIT'],
  ]);
  assert.equal(allocation.remaining.get('2026-08-03'), 0, 'NB2 dùng hết ca 03/08');
  assert.equal(allocation.dayLimit, 1);
  assert.equal(allocation.remaining.get('2026-08-10'), 1, 'ca 10/08 còn chờ bù');
  assert.equal(allocation.remaining.get('2026-08-11'), 0);
  const result = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries: [
    { date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'NB2' }, { date: '2026-08-05', code: 'NB2' },
  ] });
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0.5, 'số ngày nghỉ bù vẫn tính theo giá trị đếm');
  assert.equal(result.values.SYS_NGHI_BU_CHUA_GAN, 0.5);
  assert.equal(result.values.SYS_TRUC_CHUA_NGHI_BU, 0, 'ca Trực đã bù xong bằng NB2');
});

test('hạn nghỉ bù mặc định: ca Trực cuối tháng được bù bởi lần NB/NB2 đầu tiên của tháng sau (ngày nào cũng được), sau đó hết hạn', () => {
  const holidays = new Set(['2026-09-01', '2026-09-02']);
  const working = (date: string) => attendanceDayClass(date, holidays) === 'WEEKDAY';
  // Trực Thứ Sáu 31/07: ngày làm việc kế tiếp (03/08) đã sang tháng 8 → ca cuối tháng.
  assert.equal(restCreditValid('2026-07-31', '2026-08-03', 'MONTH_BRIDGE', working), true);
  assert.equal(restCreditValid('2026-07-31', '2026-08-14', 'MONTH_BRIDGE', working), true, 'lần nghỉ bù đầu tiên của tháng sau, không bắt buộc ngày đầu');
  assert.equal(restCreditValid('2026-07-31', '2026-08-14', 'MONTH_BRIDGE', working, '2026-08-14'), true);
  assert.equal(restCreditValid('2026-07-31', '2026-08-20', 'MONTH_BRIDGE', working, '2026-08-14'), false, 'đã qua lần nghỉ bù đầu tiên');
  assert.equal(restCreditValid('2026-07-31', '2026-09-01', 'MONTH_BRIDGE', working), false, 'chỉ cầu sang đúng tháng sau');
  assert.equal(restCreditValid('2026-07-29', '2026-07-31', 'MONTH_BRIDGE', working), true, 'trong tháng nhập lúc nào cũng được');
  assert.equal(restCreditValid('2026-07-29', '2026-08-03', 'MONTH_BRIDGE', working), false, 'gọi trực tiếp không biết các ca Trực khác → chỉ xét điều kiện ngày làm việc kế tiếp sang tháng sau');
  assert.equal(restCreditValid('2026-08-31', '2026-09-10', 'MONTH_BRIDGE', working), true, 'Trực 31/08 → tháng 9');
  assert.equal(restCreditValid('2026-07-31', '2026-08-31', 'NEXT_MONTH', working), true);
  assert.equal(restCreditValid('2026-07-31', '2026-09-03', 'NEXT_MONTH', working), false);
  assert.equal(restCreditValid('2026-01-05', '2026-12-31', 'NONE', working), true);
  assert.equal(restCreditValid('2026-08-03', '2026-08-03', 'NONE', working), false, 'không bù trong chính ngày Trực');
  assert.equal(restExpiryOf('next_month'), 'NEXT_MONTH');
  assert.equal(restExpiryOf('bậy'), 'MONTH_BRIDGE');

  // Trực 31/07; tháng 8: lần nhập ghép ĐẦU TIÊN là ca Trực Thứ Hai 03/08 → ca 31/07 hết hạn ngay (không cộng dồn với
  // ca tháng mới). Nghỉ bù 07/08 trừ ca 03/08 (0,5), nghỉ bù 10/08 cũng trừ ca 03/08 nhưng ca đã bù xong bằng NB2 → vượt.
  const entries = [{ date: '2026-07-31', code: 'T' }, { date: '2026-08-03', code: 'T' }, { date: '2026-08-07', code: 'NB2' }, { date: '2026-08-10', code: 'NB' }, { date: '2026-08-11', code: 'NB' }];
  const allocation = allocateAttendanceRest({ codes, entries, isWorkingDay: working });
  assert.deepEqual(allocation.days.map((d) => [d.date, d.allocations.map((a) => a.dutyDate), d.reason]), [
    ['2026-08-07', ['2026-08-03'], null], ['2026-08-10', [], 'NO_CREDIT'], ['2026-08-11', [], 'NO_CREDIT'],
  ]);
  assert.equal(allocation.remaining.get('2026-07-31'), 1, 'ca tháng 7 đã hết hạn');
  const august = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries });
  assert.equal(august.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0.5);
  assert.equal(august.values.SYS_NGHI_BU_CHUA_GAN, 2);
  assert.equal(calculateAttendanceMetrics({ monthDates: monthDates('2026-07'), holidayDates: [], codes, entries }).values.SYS_TRUC_CHUA_NGHI_BU, 1, 'ca 31/07 hết hạn khi tháng 8 bắt đầu bằng ca Trực');
  // Khi tháng 8 KHÔNG có ca Trực trước lần nghỉ bù đầu tiên thì ca 31/07 vẫn được bù (cầu nối).
  const bridged = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [{ date: '2026-07-31', code: 'T' }, { date: '2026-08-07', code: 'NB2' }, { date: '2026-08-10', code: 'NB' }, { date: '2026-08-11', code: 'NB' }] });
  assert.deepEqual(bridged.days.map((d) => [d.date, d.allocations.map((a) => a.dutyDate), d.reason]), [
    ['2026-08-07', ['2026-07-31'], null], ['2026-08-10', [], 'NO_CREDIT'], ['2026-08-11', [], 'NO_CREDIT'],
  ]);
  // Không có NB nào trong tháng 8 dùng ca 31/07 khi lần đầu tiên rơi vào ngày không còn hạn khác: chỉ một lần.
  const once = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [{ date: '2026-07-31', code: 'T' }, { date: '2026-08-14', code: 'NB' }, { date: '2026-08-17', code: 'NB' }] });
  assert.deepEqual(once.days.map((d) => [d.date, d.paired, d.reason]), [['2026-08-14', 1, null], ['2026-08-17', 0, 'NO_CREDIT']]);
  // Ca cuối tháng chưa dùng ở lần đầu (lần đầu là ngày nghỉ → không tính) vẫn chờ lần nghỉ bù ngày làm việc đầu tiên.
  const skipWeekend = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [{ date: '2026-07-31', code: 'T' }, { date: '2026-08-08', code: 'NB' }, { date: '2026-08-12', code: 'NB' }] });
  assert.deepEqual(skipWeekend.days.map((d) => [d.date, d.paired, d.reason]), [['2026-08-08', 0, 'NON_WORKING_DAY'], ['2026-08-12', 1, null]]);
  // Trực Thứ Tư 29/07 là ca Trực cuối cùng của tháng 7 (không còn ca nào sau đó trong tháng) → được cầu sang lần
  // nghỉ bù đầu tiên tháng 8 dù không rơi vào ngày cuối tháng.
  const midweek = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries: [{ date: '2026-07-29', code: 'T' }, { date: '2026-08-03', code: 'NB' }] });
  assert.equal(midweek.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(midweek.values.SYS_NGHI_BU_CHUA_GAN, 0);
  const nextMonth = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries, restExpiry: 'NEXT_MONTH' });
  assert.equal(nextMonth.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1.5);
  assert.equal(nextMonth.values.SYS_NGHI_BU_CHUA_GAN, 1, 'NEXT_MONTH: trừ ca gần nhất — 07/08 lấy 03/08, 10/08 lấy 31/07, 11/08 hết');
  const unlimited = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, restExpiry: 'NONE', entries: [{ date: '2026-01-05', code: 'T' }, { date: '2026-08-03', code: 'NB' }] });
  assert.equal(unlimited.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
});

test('ca Trực cuối cùng của tháng (không phải ngày cuối tháng) được cầu sang lần nghỉ bù đầu tiên tháng sau; ca không cuối cùng thì không', () => {
  const holidays = new Set(['2026-09-01', '2026-09-02']);
  const working = (date: string) => attendanceDayClass(date, holidays) === 'WEEKDAY';
  // Trực Thứ Ba 28/07 là ca cuối cùng của tháng 7 (29–31/07 là ngày làm việc nhưng không có ca Trực) → cầu được.
  const lastMidMonth = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [
    { date: '2026-07-28', code: 'T' }, { date: '2026-08-03', code: 'NB' }, { date: '2026-08-04', code: 'NB' },
  ] });
  assert.deepEqual(lastMidMonth.days.map((d) => [d.date, d.allocations.map((a) => a.dutyDate), d.reason]), [
    ['2026-08-03', ['2026-07-28'], null], ['2026-08-04', [], 'NO_CREDIT'],
  ]);
  // Có ca Trực sau đó trong tháng (30/07) → 28/07 không phải ca cuối cùng, hết hạn khi sang tháng 8; chỉ 30/07 được cầu.
  const notLast = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [
    { date: '2026-07-28', code: 'T' }, { date: '2026-07-30', code: 'T' }, { date: '2026-08-03', code: 'NB' }, { date: '2026-08-04', code: 'NB' },
  ] });
  assert.deepEqual(notLast.days.map((d) => [d.date, d.allocations.map((a) => a.dutyDate), d.reason]), [
    ['2026-08-03', ['2026-07-30'], null], ['2026-08-04', [], 'NO_CREDIT'],
  ]);
  assert.equal(notLast.remaining.get('2026-07-28'), 1, 'ca 28/07 không được cầu → còn chưa bù nhưng đã hết hạn');
  // Giao diện: các ngày tháng 8 đều mở NB cho tới lần nghỉ bù đầu tiên, trừ vào ca cuối cùng của tháng 7.
  const credits = attendanceRestCredits({ codes, isWorkingDay: working, entries: [{ date: '2026-07-28', code: 'T' }], dates: ['2026-08-03', '2026-08-04', '2026-08-05'] });
  assert.equal(credits['2026-08-03']?.dutyDate, '2026-07-28');
  assert.equal(credits['2026-08-04']?.dutyDate, '2026-07-28', 'chưa có nghỉ bù nào → mọi ngày làm việc tới lần đầu đều mở');
  // restCreditValid trực tiếp với cờ ca cuối cùng của tháng.
  assert.equal(restCreditValid('2026-07-28', '2026-08-03', 'MONTH_BRIDGE', working, undefined, true), true);
  assert.equal(restCreditValid('2026-07-28', '2026-08-03', 'MONTH_BRIDGE', working, undefined, false), false);
});

test('cầu nối tháng: lần nhập đầu tiên của tháng mới là nghỉ bù → bù cho ca Trực cuối tháng cũ; là Trực → ca tháng cũ hết hạn, không cộng dồn', () => {
  const holidays = new Set<string>();
  const working = (date: string) => attendanceDayClass(date, holidays) === 'WEEKDAY';
  // (a) Ca Trực cuối cùng tháng 7 (Thứ Sáu 31/07) → lần nhập đầu tiên của tháng 8 là nghỉ bù 03/08 → bù ca 31/07.
  const bridgeRest = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [
    { date: '2026-07-31', code: 'T' }, { date: '2026-08-03', code: 'NB' },
    { date: '2026-08-04', code: 'NB' }, // không còn ca Trực nào chưa bù → vượt
  ] });
  assert.deepEqual(bridgeRest.days.map((d) => [d.date, d.allocations.map((a) => a.dutyDate), d.reason]), [
    ['2026-08-03', ['2026-07-31'], null], ['2026-08-04', [], 'NO_CREDIT'],
  ]);

  // (b) Lần nhập ĐẦU TIÊN của tháng 8 là ca TRỰC 03/08 → ca 31/07 hết hạn ngay, chỉ tính 1 ca tháng 8 (không cộng dồn
  // 1 ca tháng 7 + 1 ca tháng 8): nghỉ bù 04/08 trừ ca 03/08, nghỉ bù 05/08 là vượt.
  const newMonthDutyFirst = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [
    { date: '2026-07-31', code: 'T' }, { date: '2026-08-03', code: 'T' },
    { date: '2026-08-04', code: 'NB' }, { date: '2026-08-05', code: 'NB' },
  ] });
  assert.deepEqual(newMonthDutyFirst.days.map((d) => [d.date, d.allocations.map((a) => a.dutyDate), d.reason, d.creditTotal]), [
    ['2026-08-04', ['2026-08-03'], null, 1],
    ['2026-08-05', [], 'NO_CREDIT', 1],
  ]);
  assert.equal(newMonthDutyFirst.remaining.get('2026-07-31'), 1, 'ca tháng cũ không được dùng nữa');
  assert.equal(newMonthDutyFirst.remaining.get('2026-08-03'), 0);
  const august = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries: [
    { date: '2026-07-31', code: 'T' }, { date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'NB' }, { date: '2026-08-05', code: 'NB' },
  ] });
  assert.equal(august.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(august.values.SYS_NGHI_BU_CHUA_GAN, 1);
  assert.equal(calculateAttendanceMetrics({ monthDates: monthDates('2026-07'), holidayDates: [], codes, entries: [{ date: '2026-07-31', code: 'T' }] }).values.SYS_TRUC_CHUA_NGHI_BU, 1);

  // (c) Sau ca Trực đầu tháng mới, các nghỉ bù tiếp theo trừ ca tháng mới; ca tháng cũ đã hết hạn.
  const later = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [
    { date: '2026-07-31', code: 'T' }, { date: '2026-08-03', code: 'T' },
    { date: '2026-08-06', code: 'NB' }, { date: '2026-08-10', code: 'T' }, { date: '2026-08-11', code: 'NB' },
  ] });
  assert.deepEqual(later.days.map((d) => [d.date, d.allocations.map((a) => a.dutyDate)]), [
    ['2026-08-06', ['2026-08-03']], ['2026-08-11', ['2026-08-10']],
  ]);

  // (d) Ngày làm việc đầu tháng mới nhưng KHÔNG nhập gì, nghỉ bù rơi vào giữa tháng → vẫn còn hạn cầu (lần nhập đầu tiên).
  const stillOpen = allocateAttendanceRest({ codes, isWorkingDay: working, entries: [
    { date: '2026-07-31', code: 'T' }, { date: '2026-08-12', code: 'NB' },
  ] });
  assert.deepEqual(stillOpen.days.map((d) => [d.date, d.allocations.map((a) => a.dutyDate)]), [['2026-08-12', ['2026-07-31']]]);

  // (e) Giao diện: khi lần nhập đầu tiên của tháng 8 đã là ca Trực 03/08 thì ngày 04/08 chỉ mở cho ca 03/08.
  const credits = attendanceRestCredits({ codes, isWorkingDay: working, entries: [
    { date: '2026-07-31', code: 'T' }, { date: '2026-08-03', code: 'T' },
  ], dates: ['2026-08-04', '2026-08-05'] });
  assert.equal(credits['2026-08-04']?.dutyDate, '2026-08-03');
  assert.equal(credits['2026-08-05']?.dutyDate, '2026-08-03', 'chưa nghỉ bù ngày nào → ca 03/08 còn 1 lượt');
});

test('Trực chưa nghỉ bù: tính số ca Trực trong tháng của khoa này còn chưa bù, kể cả bù ở tháng sau', () => {
  const entries = [
    { date: '2026-08-03', code: 'T' }, { date: '2026-08-05', code: 'T' }, { date: '2026-08-07', code: 'NB' },
    { date: '2026-08-12', code: 'T' }, { date: '2026-08-14', code: 'NB2' },
    { date: '2026-08-19', code: 'T', current: false }, // ca ở khoa khác
    { date: '2026-08-31', code: 'T' }, { date: '2026-09-04', code: 'NB' }, // bù bởi lần nghỉ bù đầu tiên tháng 9
  ];
  const result = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries });
  assert.equal(result.values.SYS_TRUC_CHUA_NGHI_BU, 1, 'chỉ còn ca 03/08 (ca 12/08 đã bù xong bằng NB2)');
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
  const full = attendanceRestCredits({ codes, entries: [...base, { date: '2026-08-10', code: 'NB2' }], isWorkingDay: isAugustWorkingDay, dates });
  assert.equal(full['2026-08-11'], undefined, 'hết ca Trực chưa bù (NB2 cũng dùng hết một ca)');
  assert.equal(full['2026-08-04'], undefined, 'thêm NB 04/08 sẽ làm nghỉ bù 10/08 mất căn cứ');
  assert.ok(full['2026-08-10'], 'ngày 10/08 vẫn đổi NB ↔ NB2 được');
  // Ca cuối tháng trước: mở cho ngày làm việc trước/bằng lần nghỉ bù đầu tiên của tháng.
  const bridge = attendanceRestCredits({ codes, isWorkingDay: isAugustWorkingDay, entries: [{ date: '2026-07-31', code: 'T' }], dates });
  assert.deepEqual(Object.keys(bridge), ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-10', '2026-08-11', '2026-08-12'], 'chưa nghỉ bù lần nào trong tháng 8 → ngày làm việc nào cũng được');
  const used = attendanceRestCredits({ codes, isWorkingDay: isAugustWorkingDay, entries: [{ date: '2026-07-31', code: 'T' }, { date: '2026-08-06', code: 'NB' }], dates });
  assert.deepEqual(Object.keys(used), ['2026-08-06'], 'đã dùng ở 06/08: chỉ còn đổi NB ↔ NB2 ngày đó; ngày trước đó cũng không mở vì sẽ làm 06/08 mất căn cứ');
  assert.deepEqual(attendanceRestCredits({ codes, entries: [], dates }), {});
});

test('làm thêm ngày thường trừ cả NB2 nghỉ bù cho ca Trực tháng trước: (1 − 0,5 − 0,5) ÷ 2 = 0', () => {
  // Tháng cũ: ca Trực cuối cùng Thứ Hai 30/11/2026 (đã chốt tháng 11). Tháng 12: Thứ Ba 01/12 NB2 (bù ca tháng cũ),
  // Thứ Tư 02/12 T, Thứ Năm 03/12 NB2 (bù ca 02/12).
  const result = calculateAttendanceMetrics({
    monthDates: monthDates('2026-12'), holidayDates: [], codes,
    entries: [
      { date: '2026-11-30', code: 'T' },
      { date: '2026-12-01', code: 'NB2' },
      { date: '2026-12-02', code: 'T' },
      { date: '2026-12-03', code: 'NB2' },
    ],
  });
  assert.equal(result.values.SYS_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1, 'hai lần NB2 = 1');
  assert.equal(result.values.SYS_LAM_THEM_NGAY_THUONG, 0, 'không ghép/loại NB2 bù tháng cũ như cách cũ (0,25)');
  assert.deepEqual(result.warnings, []);
});

test('làm thêm ngày nghỉ trừ cả nghỉ bù cho ca Trực cuối tuần tháng trước', () => {
  // Ca Trực cuối cùng tháng 8: Thứ Bảy 29/08/2026. Tháng 9: Thứ Ba 01/09 NB2 (bù ca 29/08),
  // Thứ Bảy 05/09 T, Thứ Hai 07/09 NB2 (bù ca 05/09).
  const result = calculateAttendanceMetrics({
    monthDates: monthDates('2026-09'), holidayDates: [], codes,
    entries: [
      { date: '2026-08-29', code: 'T' },
      { date: '2026-09-01', code: 'NB2' },
      { date: '2026-09-05', code: 'T' },
      { date: '2026-09-07', code: 'NB2' },
    ],
  });
  assert.equal(result.values.SYS_TRUC_NGAY_NGHI, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_NGHI, 1);
  assert.equal(result.values.SYS_LAM_THEM_NGAY_NGHI, 0);
  assert.deepEqual(result.warnings, []);
});

test('làm thêm ngày lễ (tên mới SYS_LAM_THEM_NGAY_LE) trừ cả nghỉ bù cho ca Trực lễ tháng trước; tên cũ đồng giá trị', () => {
  // Ca Trực lễ cuối cùng tháng 8: Thứ Hai 31/08/2026 là ngày lễ. Tháng 9: Thứ Ba 01/09 NB2 (bù ca lễ tháng cũ),
  // Thứ Bảy 05/09 là ngày lễ có T, Thứ Hai 07/09 NB2 (bù ca lễ 05/09).
  const result = calculateAttendanceMetrics({
    monthDates: monthDates('2026-09'), holidayDates: ['2026-08-31', '2026-09-05'], codes,
    entries: [
      { date: '2026-08-31', code: 'T' },
      { date: '2026-09-01', code: 'NB2' },
      { date: '2026-09-05', code: 'T' },
      { date: '2026-09-07', code: 'NB2' },
    ],
  });
  assert.equal(result.values.SYS_TRUC_NGAY_LE, 1);
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_LE, 1);
  assert.equal(result.values.SYS_LAM_THEM_NGAY_LE, 0);
  assert.equal(result.values.SYS_LAM_THEO_NGAY_LE, 0, 'công thức cũ tham chiếu tên cũ vẫn tính đúng');
  assert.deepEqual(result.warnings, []);
});

test('làm thêm trong tháng không có bù tháng cũ giữ nguyên như trước; chỉ có nghỉ bù bù tháng cũ thì bằng 0', () => {
  const half = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries: [{ date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'NB2' }] });
  assert.equal(half.values.SYS_LAM_THEM_NGAY_THUONG, 0.25, '(1 − 0,5) ÷ 2 như trước');
  const full = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries: [{ date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'NB' }] });
  assert.equal(full.values.SYS_LAM_THEM_NGAY_THUONG, 0);
  const noDuty = calculateAttendanceMetrics({ monthDates: monthDates('2026-08'), holidayDates: [], codes, entries: [{ date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'T' }] });
  assert.equal(noDuty.values.SYS_LAM_THEM_NGAY_THUONG, 1, '2 ca Trực không nghỉ bù → (2 − 0) ÷ 2');
  // Chỉ có NB bù ca Trực cuối tháng trước, tháng này không Trực: (0 − 1) ÷ 2 âm → kẹp tại 0.
  const onlyRest = calculateAttendanceMetrics({ monthDates: monthDates('2026-12'), holidayDates: [], codes, entries: [{ date: '2026-11-30', code: 'T' }, { date: '2026-12-01', code: 'NB' }] });
  assert.equal(onlyRest.values.SYS_TRUC_NGAY_THUONG, 0);
  assert.equal(onlyRest.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(onlyRest.values.SYS_LAM_THEM_NGAY_THUONG, 0, 'làm thêm không âm');
});
