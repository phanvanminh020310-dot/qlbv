import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ATTENDANCE_SYSTEM_METRICS,
  ATTENDANCE_SYSTEM_METRIC_KEYS,
  attendanceDayClass,
  calculateAttendanceMetrics,
  nextDate,
  pairAttendanceRest,
  nextRestDate,
  restDutyWindow,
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

test('nghỉ bù không liền sau ca Trực (dữ liệu cũ) không được tính vào nghỉ bù trực, đưa vào cột không đúng quy tắc và cảnh báo', () => {
  const result = calculateAttendanceMetrics({
    monthDates: monthDates('2026-08'),
    holidayDates: [],
    codes,
    entries: [
      { date: '2026-08-03', code: 'T' }, // Thứ Hai
      { date: '2026-08-05', code: 'NB' }, // Thứ Tư — cách 2 ngày: sai quy tắc
      { date: '2026-08-10', code: 'TC' }, // Tăng cường không phát sinh nghỉ bù
      { date: '2026-08-11', code: 'NB' },
      { date: '2026-08-12', code: 'T' },
      { date: '2026-08-13', code: 'NB' }, // đúng
      { date: '2026-08-13', code: 'NB2' }, // vượt 0,5 so với 1 ca Trực
    ],
  });
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 1);
  assert.equal(result.values.SYS_NGHI_BU_CHUA_GAN, 2.5);
  assert.equal(result.warnings.length, 3);
  assert.match(result.warnings[0] ?? '', /05\/08\/2026.*ngày liền trước \(04\/08\/2026\) không có ca Trực/);
  assert.match(result.warnings[2] ?? '', /13\/08\/2026: nghỉ bù 1,5 vượt số ca Trực ngày 12\/08\/2026 \(1\)/);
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

test('ghép nghỉ bù: cộng nhiều ký hiệu trong ngày, phần vượt số ca Trực ngày trước là excess', () => {
  const days = pairAttendanceRest({ codes, entries: [
    { date: '2026-08-03', code: 'T' }, { date: '2026-08-04', code: 'NB2' },
    { date: '2026-08-06', code: 'NB' },
  ] });
  assert.deepEqual(days.map((d) => [d.date, d.dutyDate, d.paired, d.excess]), [
    ['2026-08-04', '2026-08-03', 0.5, 0],
    ['2026-08-06', '2026-08-05', 0, 1],
  ]);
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

test('nghỉ bù dời qua ngày nghỉ/lễ: Trực T6, T7, CN → Thứ Hai; lễ liên tiếp → ngày làm việc kế tiếp; nhiều ca Trực không cộng dồn, phân loại theo ca gần nhất', () => {
  const holidays = new Set(['2026-09-01', '2026-09-02', '2026-09-03']); // T3–T5 là lễ
  const isWorkingDay = (date: string) => attendanceDayClass(date, holidays) === 'WEEKDAY';
  assert.deepEqual(restDutyWindow('2026-12-07', isWorkingDay), ['2026-12-06', '2026-12-05', '2026-12-04'], 'Thứ Hai ← CN, T7, T6');
  assert.deepEqual(restDutyWindow('2026-12-08', isWorkingDay), ['2026-12-07'], 'Thứ Ba chỉ nhận Thứ Hai');
  assert.deepEqual(restDutyWindow('2026-12-07'), ['2026-12-06'], 'không truyền lịch → như cũ');
  assert.equal(nextRestDate('2026-12-04', isWorkingDay), '2026-12-07');
  assert.equal(nextRestDate('2026-12-05', isWorkingDay), '2026-12-07');
  assert.equal(nextRestDate('2026-08-31', isWorkingDay), '2026-09-04', 'Trực Thứ Hai, T3–T5 lễ → Thứ Sáu');
  assert.equal(nextRestDate('2026-12-07', isWorkingDay), '2026-12-08');
  const days = pairAttendanceRest({ codes, isWorkingDay, entries: [
    { date: '2026-12-04', code: 'T' }, { date: '2026-12-06', code: 'T' }, { date: '2026-12-07', code: 'NB' }, { date: '2026-12-07', code: 'NB2' },
    { date: '2026-12-11', code: 'T' }, { date: '2026-12-15', code: 'NB' }, // Trực T6 → Thứ Ba tuần sau: quá hạn
    { date: '2026-08-31', code: 'T' }, { date: '2026-09-04', code: 'NB' },
  ] });
  assert.deepEqual(days.map((d) => [d.date, d.paired, d.excess, d.allocations]), [
    ['2026-09-04', 1, 0, [{ dutyDate: '2026-08-31', paired: 1 }]],
    ['2026-12-07', 1, 0.5, [{ dutyDate: '2026-12-06', paired: 1 }]],
    ['2026-12-15', 0, 1, []],
  ]);
  const result = calculateAttendanceMetrics({ monthDates: monthDates('2026-12'), holidayDates: [], codes, entries: [
    { date: '2026-12-04', code: 'T' }, { date: '2026-12-06', code: 'T' }, { date: '2026-12-07', code: 'NB' }, { date: '2026-12-07', code: 'NB2' },
    { date: '2026-12-11', code: 'T' }, { date: '2026-12-15', code: 'NB' },
  ] });
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_NGHI, 1, 'NB bù Trực Chủ nhật');
  assert.equal(result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG, 0, 'Trực T6 + CN không cộng dồn: NB2 thêm vào Thứ Hai là vượt');
  assert.equal(result.values.SYS_NGHI_BU_CHUA_GAN, 1.5);
  assert.deepEqual(result.warnings, [
    'Ngày 07/12/2026: nghỉ bù 1,5 vượt mức được bù (1) cho ca Trực ngày 04/12/2026, 06/12/2026 — nhiều ca Trực chỉ bù một lần',
    'Ngày 15/12/2026: nghỉ bù nhưng ngày liền trước (14/12/2026) không có ca Trực',
  ]);
  const single = pairAttendanceRest({ codes, isWorkingDay, entries: [{ date: '2026-12-04', code: 'T' }, { date: '2026-12-06', code: 'T' }, { date: '2026-12-07', code: 'NB2' }] });
  assert.deepEqual(single.map((d) => [d.duty, d.paired, d.excess]), [[1, 0.5, 0]], 'người dùng tự chọn NB2 → hợp lệ');
});
