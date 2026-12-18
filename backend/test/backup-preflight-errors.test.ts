import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preflightSchemaCompatibility } from '../src/modules/backups/backup-validator';
import { AllExceptionsFilter, unwrapPgError } from '../src/common/filters/all-exceptions.filter';

test('preflight chặn ràng buộc cũ còn sót dù lịch sử migration ghi đã gỡ', () => {
  const report = preflightSchemaCompatibility({
    existingConstraints: ['assets_deleted_not_active', 'assets_pkey'],
    appliedMigrations: ['0054_bo_rang_buoc_xoa_mem_tai_san.sql', '0065_tong_hop_quan_so_hang_ngay.sql'],
    backupMigrations: ['0054_bo_rang_buoc_xoa_mem_tai_san.sql', '0065_tong_hop_quan_so_hang_ngay.sql'],
  });
  assert.equal(report.ok, false);
  assert.match(report.errors[0], /assets_deleted_not_active/);
  assert.match(report.errors[0], /lệch lịch sử migration/);
});

test('preflight chặn bản sao lưu mới hơn máy đích, cảnh báo khi máy đích mới hơn', () => {
  const newer = preflightSchemaCompatibility({
    existingConstraints: [],
    appliedMigrations: ['0065_a.sql'],
    backupMigrations: ['0065_a.sql', '0066_b.sql'],
  });
  assert.equal(newer.ok, false);
  assert.match(newer.errors[0], /0066_b\.sql/);

  const older = preflightSchemaCompatibility({
    existingConstraints: [],
    appliedMigrations: ['0065_a.sql', '0066_b.sql'],
    backupMigrations: ['0065_a.sql'],
  });
  assert.equal(older.ok, true);
  assert.equal(older.warnings.length, 1);
});

test('bộ lọc lỗi gỡ mã PostgreSQL trong cause và không lộ SQL/tham số', () => {
  const pgErr = Object.assign(new Error('new row violates check constraint'), {
    code: '23514',
    constraint: 'assets_deleted_not_active',
  });
  const wrapped = new Error('Failed query: insert into assets ... params: [{"name":"du lieu nhay cam"}]', {
    cause: pgErr,
  });
  assert.equal(unwrapPgError(wrapped)?.code, '23514');

  let status = 0;
  let body: { message?: string } = {};
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({
        status: (s: number) => {
          status = s;
          return { json: (b: { message?: string }) => { body = b; } };
        },
      }),
      getRequest: () => ({ method: 'POST', originalUrl: '/backups/x/restore' }),
    }),
  };
  new AllExceptionsFilter().catch(wrapped, host as never);
  assert.equal(status, 400);
  assert.match(body.message ?? '', /assets_deleted_not_active/);
  assert.doesNotMatch(body.message ?? '', /insert into|du lieu nhay cam|params/);
});
