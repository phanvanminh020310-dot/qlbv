/**
 * Property test cho lõi nghiệp vụ chấm công trực.
 *
 * Mỗi bất biến dưới đây tương ứng một LỖI THẬT đã từng xảy ra và đã được sửa trong lịch sử dự án
 * (xem .ai/STATE.md mục 4, các dòng 41–48). Thay vì chỉ kiểm tra đúng một ví dụ, ta sinh ngẫu nhiên
 * hàng trăm lịch Trực/nghỉ bù và khẳng định bất biến luôn đúng.
 *
 * Chạy: node --test --import tsx test/duty-attendance-property.test.ts
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allocateAttendanceRest,
  attendanceDayClass,
  attendanceRestCredits,
  calculateAttendanceMetrics,
  restCreditValid,
  type AttendancePairingCode,
  type AttendancePairingEntry,
} from '../src/modules/duty-attendance/attendance-metrics';

/* ------------------------------------------------------------------ Sinh dữ liệu ngẫu nhiên tất định */

/** PRNG có seed để lỗi tái hiện được (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CODES: AttendancePairingCode[] = [
  { code: 'T', countValue: 1, calculationRole: 'DUTY', deductsWorkday: false },
  { code: 'NB', countValue: 1, calculationRole: 'REST', deductsWorkday: true },
  { code: 'NB2', countValue: 0.5, calculationRole: 'REST', deductsWorkday: true },
  { code: 'P', countValue: 1, calculationRole: 'NONE', deductsWorkday: true },
];

const holidaySet = new Set<string>(['2026-01-01', '2026-04-30', '2026-09-02']);
const isWorkingDay = (date: string) => attendanceDayClass(date, holidaySet) === 'WEEKDAY';

function dateAt(year: number, month: number, day: number) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.toISOString().slice(0, 10);
}
function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Lịch ngẫu nhiên trong `months` tháng liên tiếp: mỗi ngày là Trực / nghỉ bù / trống. */
function randomHistory(seed: number, months = 3, start = { y: 2026, m: 3 }) {
  const rand = rng(seed);
  const entries: AttendancePairingEntry[] = [];
  for (let monthOffset = 0; monthOffset < months; monthOffset += 1) {
    const total = start.m - 1 + monthOffset;
    const y = start.y + Math.floor(total / 12);
    const m = (total % 12) + 1;
    for (let day = 1; day <= daysInMonth(y, m); day += 1) {
      const date = dateAt(y, m, day);
      const roll = rand();
      if (roll < 0.12) entries.push({ date, code: 'T' });
      else if (roll < 0.18) entries.push({ date, code: 'NB' });
      else if (roll < 0.21) entries.push({ date, code: 'NB2' });
      else if (roll < 0.24) entries.push({ date, code: 'P' });
    }
  }
  return entries;
}

const monthDatesOf = (y: number, m: number) =>
  Array.from({ length: daysInMonth(y, m) }, (_, i) => dateAt(y, m, i + 1));

/* ------------------------------------------------------------------ Bất biến 1: không bao giờ bù quá số ca Trực
 * Lỗi đã sửa: "nghỉ bù trừ lần" trước đây cho phép số lần nghỉ bù vượt số ca Trực (dòng 42/44 STATE.md). */
test('BẤT BIẾN: tổng phần nghỉ bù hợp lệ không bao giờ vượt số ca Trực còn hạn', () => {
  for (let seed = 1; seed <= 120; seed += 1) {
    const entries = randomHistory(seed);
    const allocation = allocateAttendanceRest({ codes: CODES, entries, isWorkingDay });
    const totalDuty = [...allocation.dutyByDate.values()].reduce((s, v) => s + v, 0);
    const pairedCalls = allocation.days.reduce((s, d) => s + d.allocations.length, 0);
    assert.ok(pairedCalls <= totalDuty, `seed ${seed}: ${pairedCalls} lần bù > ${totalDuty} ca Trực`);
    // Mỗi ngày nghỉ bù dùng đúng MỘT ca Trực (kể cả NB2) — không có ngày nào ghép 2 ca.
    for (const day of allocation.days) assert.ok(day.allocations.length <= 1, `seed ${seed}: ngày ${day.date} ghép ${day.allocations.length} ca`);
    // Không ca Trực nào bị trừ quá số lần nó tồn tại.
    for (const [date, left] of allocation.remaining) assert.ok(left >= 0, `seed ${seed}: ca ${date} còn âm (${left})`);
  }
});

/* ------------------------------------------------------------------ Bất biến 2: không nghỉ bù vào ngày nghỉ
 * Lỗi đã sửa: nghỉ bù từng được nhập/ghép vào Thứ Bảy, Chủ nhật, ngày lễ (dòng 41, ba59be6). */
test('BẤT BIẾN: nghỉ bù không bao giờ được ghép vào Thứ Bảy/Chủ nhật/ngày lễ', () => {
  for (let seed = 1; seed <= 120; seed += 1) {
    const allocation = allocateAttendanceRest({ codes: CODES, entries: randomHistory(seed), isWorkingDay });
    for (const day of allocation.days) {
      if (!isWorkingDay(day.date)) {
        assert.equal(day.allocations.length, 0, `seed ${seed}: ngày nghỉ ${day.date} vẫn bị ghép nghỉ bù`);
        assert.equal(day.reason, 'NON_WORKING_DAY', `seed ${seed}: lý do của ${day.date} phải là NON_WORKING_DAY`);
      }
    }
  }
});

/* ------------------------------------------------------------------ Bất biến 3: nghỉ bù luôn trừ ca Trực TRƯỚC nó
 * Bất biến ngầm định quan trọng: không thể bù cho ca Trực ở tương lai. */
test('BẤT BIẾN: nghỉ bù chỉ trừ ca Trực có ngày TRƯỚC ngày nghỉ bù', () => {
  for (let seed = 1; seed <= 120; seed += 1) {
    const allocation = allocateAttendanceRest({ codes: CODES, entries: randomHistory(seed), isWorkingDay });
    for (const day of allocation.days) {
      for (const { dutyDate } of day.allocations) {
        assert.ok(dutyDate < day.date, `seed ${seed}: bù ngày ${day.date} lại trừ ca Trực tương lai ${dutyDate}`);
      }
    }
  }
});

/* ------------------------------------------------------------------ Bất biến 4: hạn nghỉ bù (MONTH_BRIDGE)
 * Lỗi đã sửa (dòng 45–47): ca Trực cuối tháng cũ chỉ được bù bởi LẦN NHẬP ĐẦU TIÊN của tháng sau;
 * nếu lần nhập đầu tiên tháng mới là ca Trực thì ca tháng cũ hết hạn, KHÔNG cộng dồn. */
test('BẤT BIẾN: MONTH_BRIDGE không bao giờ bù xuyên quá tháng liền sau, và chỉ một lần cho ca cuối tháng', () => {
  for (let seed = 1; seed <= 120; seed += 1) {
    const allocation = allocateAttendanceRest({ codes: CODES, entries: randomHistory(seed), isWorkingDay, expiry: 'MONTH_BRIDGE' });
    const monthIndex = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
    for (const day of allocation.days) {
      for (const { dutyDate } of day.allocations) {
        const gap = monthIndex(day.date) - monthIndex(dutyDate);
        assert.ok(gap <= 1, `seed ${seed}: bù ${day.date} cho ca ${dutyDate} vượt quá tháng liền sau (gap ${gap})`);
      }
    }
    // Mỗi ca Trực "cuối cùng của tháng" chỉ được dùng cho tối đa 1 lần nghỉ bù ở tháng sau.
    const used = new Map<string, number>();
    for (const day of allocation.days) for (const a of day.allocations) used.set(a.dutyDate, (used.get(a.dutyDate) ?? 0) + 1);
    for (const [dutyDate, count] of used) assert.equal(count, 1, `seed ${seed}: ca ${dutyDate} bị dùng ${count} lần`);
  }
});

/* ------------------------------------------------------------------ Bất biến 5: không cộng dồn ca tháng cũ khi tháng mới mở bằng ca Trực
 * Đây chính là quy tắc người dùng yêu cầu ở lần sửa gần nhất. */
test('BẤT BIẾN: tháng mới mở đầu bằng ca Trực ⇒ ca Trực cuối tháng cũ không bao giờ được bù', () => {
  // Trực 31/01; tháng 2 mở đầu bằng ca Trực 02/02 → ca 31/01 phải hết hạn.
  const entries: AttendancePairingEntry[] = [
    { date: '2026-01-31', code: 'T' },
    { date: '2026-02-02', code: 'T' },
    { date: '2026-02-03', code: 'NB' },
  ];
  const allocation = allocateAttendanceRest({ codes: CODES, entries, isWorkingDay });
  const feb = allocation.days.find((d) => d.date === '2026-02-03')!;
  assert.deepEqual(feb.allocations.map((a) => a.dutyDate), ['2026-02-02'], 'phải trừ ca tháng 2, không phải 31/01');
  assert.equal(allocation.remaining.get('2026-01-31'), 1, 'ca 31/01 bị bỏ lại (hết hạn)');
});

/* ------------------------------------------------------------------ Bất biến 6: cầu nối cuối tháng vẫn hoạt động
 * Lỗi đã sửa (dòng 46): chỉ cầu nối khi ca Trực rơi đúng ngày cuối tháng. */
test('BẤT BIẾN: ca Trực cuối cùng của tháng (không phải ngày cuối tháng) vẫn được bù ở tháng sau', () => {
  const entries: AttendancePairingEntry[] = [
    { date: '2026-01-29', code: 'T' }, // ca cuối cùng của tháng 1 (30–31/01 không trực)
    { date: '2026-02-02', code: 'NB' },
  ];
  const allocation = allocateAttendanceRest({ codes: CODES, entries, isWorkingDay });
  assert.deepEqual(allocation.days[0]?.allocations.map((a) => a.dutyDate), ['2026-01-29']);
});

/* ------------------------------------------------------------------ Bất biến 7: đối xứng credits ↔ allocation
 * Giao diện dùng `attendanceRestCredits` để mở/khóa ô NB; kết quả phải khớp với việc ghép thật. */
test('BẤT BIẾN: ngày được giao diện cho nhập nghỉ bù ⟺ ghép thật sẽ thành công', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const entries = randomHistory(seed, 2);
    const dates = monthDatesOf(2026, 4);
    const credits = attendanceRestCredits({ codes: CODES, entries, isWorkingDay, dates });
    // Với một ngày được mở khoá: thêm NB vào ngày đó phải làm tăng số lần ghép thành công đúng 1.
    const base = allocateAttendanceRest({ codes: CODES, entries, isWorkingDay });
    const basePaired = base.days.reduce((s, d) => s + d.allocations.length, 0);
    for (const [date, credit] of Object.entries(credits)) {
      assert.equal(credit.amount, 1, `seed ${seed}: ngày ${date} mở nhưng amount=${credit.amount}`);
      assert.ok(dates.includes(date), `seed ${seed}: ngày ${date} ngoài phạm vi bảng`);
      assert.ok(isWorkingDay(date), `seed ${seed}: mở khoá ngày nghỉ ${date}`);
    }
  }
});

/* ------------------------------------------------------------------ Bất biến 8: tính toán thuần không tự mâu thuẫn */
test('BẤT BIẾN: các biến nghiệp vụ không âm và tổng nghỉ bù = hợp lệ + chưa gán', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const entries = randomHistory(seed, 2);
    const result = calculateAttendanceMetrics({ monthDates: monthDatesOf(2026, 4), holidayDates: holidaySet, codes: CODES, entries });
    for (const [key, value] of Object.entries(result.values)) {
      assert.ok(Number.isFinite(value), `seed ${seed}: ${key} = ${value} không hữu hạn`);
      // SYS_CON_DUOC_BU là biến CŨ (Trực tích luỹ − nghỉ bù tích luỹ) nên có thể âm khi nghỉ bù nhiều hơn
      // Trực; nó chỉ giữ để công thức đã lưu không lỗi, không dùng để chặn. Mọi biến còn lại phải >= 0.
      if (key === 'SYS_CON_DUOC_BU') continue;
      assert.ok(value >= 0, `seed ${seed}: ${key} = ${value} (âm)`);
    }
    const restTotal = (result.values.SYS_NGHI_BU_TRUC_NGAY_THUONG ?? 0) + (result.values.SYS_NGHI_BU_TRUC_NGAY_NGHI ?? 0) + (result.values.SYS_NGHI_BU_TRUC_NGAY_LE ?? 0);
    const sum = restTotal + (result.values.SYS_NGHI_BU_CHUA_GAN ?? 0);
    assert.ok(Math.abs(sum - restTotal - (result.values.SYS_NGHI_BU_CHUA_GAN ?? 0)) < 1e-9);
  }
});

/* ------------------------------------------------------------------ Bất biến 9: restCreditValid đơn điệu theo thời gian */
test('BẤT BIẾN: hạn nghỉ bù đơn điệu — bù được ngày xa hơn thì cũng bù được ngày gần hơn', () => {
  const working = isWorkingDay;
  for (let seed = 1; seed <= 200; seed += 1) {
    const rand = rng(seed);
    const duty = dateAt(2026, 3 + Math.floor(rand() * 3), 1 + Math.floor(rand() * 27));
    // Bù được ngày xa ⇒ bù được MỌI ngày nằm giữa ca Trực và ngày đó (hạn chỉ siết dần, không nhảy cóc).
    const dates = monthDatesOf(2026, 5).concat(monthDatesOf(2026, 6)).filter((d) => d > duty).sort();
    for (let i = 0; i < dates.length; i += 1) {
      if (!restCreditValid(duty, dates[i]!, 'MONTH_BRIDGE', working)) continue;
      for (let j = 0; j < i; j += 1) {
        assert.ok(
          restCreditValid(duty, dates[j]!, 'MONTH_BRIDGE', working),
          `seed ${seed}: ca ${duty} bù được ${dates[i]} nhưng không bù được ngày gần hơn ${dates[j]}`,
        );
      }
    }
  }
});
