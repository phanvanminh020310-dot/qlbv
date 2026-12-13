import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isKioskFaceAuthExemptOnDuty } from '../src/modules/kiosk/kiosk-duty-policy';

test('kiosk face auth exemption matches the scheduled weekday (Sunday=0, Saturday=6)', () => {
  assert.equal(isKioskFaceAuthExemptOnDuty([{ dutyDate: '2026-10-17', kioskFaceAuthExemptWeekdays: [6, 0] }]), true);
  assert.equal(isKioskFaceAuthExemptOnDuty([{ dutyDate: '2026-10-18', kioskFaceAuthExemptWeekdays: [6, 0] }]), true);
  assert.equal(isKioskFaceAuthExemptOnDuty([{ dutyDate: '2026-10-14', kioskFaceAuthExemptWeekdays: [6, 0] }]), false);
});

test('legacy or malformed configuration fails closed; mixed assignments still require kiosk', () => {
  assert.equal(isKioskFaceAuthExemptOnDuty([{ dutyDate: '2026-10-17' }]), false);
  assert.equal(isKioskFaceAuthExemptOnDuty([{ dutyDate: '2026-10-17', kioskFaceAuthExemptWeekdays: [] }]), false);
  assert.equal(isKioskFaceAuthExemptOnDuty([{ dutyDate: 'invalid', kioskFaceAuthExemptWeekdays: [6] }]), false);
  assert.equal(isKioskFaceAuthExemptOnDuty([
    { dutyDate: '2026-10-17', kioskFaceAuthExemptWeekdays: [6] },
    { dutyDate: '2026-10-17', kioskFaceAuthExemptWeekdays: [] },
  ]), false);
  assert.equal(isKioskFaceAuthExemptOnDuty([]), false);
});
