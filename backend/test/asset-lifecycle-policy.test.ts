import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { assertAssetCanReceiveLifecycleTransaction } from '../src/modules/assets/asset-lifecycle-policy';

test('cổng vòng đời: tài sản đang quản lý vẫn nhận chứng từ', () => {
  for (const status of ['TRONG_KHO', 'DANG_SU_DUNG', 'DANG_SUA_CHUA', 'HONG', 'CHO_THANH_LY', 'NIEM_CAT']) {
    assert.doesNotThrow(() => assertAssetCanReceiveLifecycleTransaction({ code: 'TS-001', status }, 'CT-001'));
  }
});

test('cổng vòng đời: chặn chứng từ thường trên tài sản đã thanh lý', () => {
  assert.throws(
    () => assertAssetCanReceiveLifecycleTransaction({ code: 'TS-002', status: 'DA_THANH_LY' }, 'CT-002'),
    (error: unknown) => error instanceof ConflictException && /TS-002/.test(error.message) && /kết thúc vòng đời/.test(error.message),
  );
});

test('cổng vòng đời: tài sản báo mất chưa kết thúc hồ sơ, vẫn cho phép nghiệp vụ xử lý tiếp', () => {
  assert.doesNotThrow(() => assertAssetCanReceiveLifecycleTransaction({ code: 'TS-003', status: 'MAT' }, 'TL-003'));
});
