import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBackupForRestore, type BackupPayload } from '../src/modules/backups/backup-validator';

const schema = new Map([
  ['users', [{ column_name: 'id' }, { column_name: 'username' }, { column_name: 'note' }]],
  ['roles', [{ column_name: 'id' }, { column_name: 'code' }]],
  ['_qlbs_migrations', [{ column_name: 'id' }, { column_name: 'name' }]],
]);

function payload(tables: BackupPayload['tables'], counts?: Record<string, number>): BackupPayload {
  return {
    format: 'qlbs-backup',
    version: 3,
    createdAt: '2026-12-08T00:00:00.000Z',
    tables,
    counts:
      counts ??
      Object.fromEntries(Object.entries(tables).map(([table, rows]) => [table, rows.length])),
  };
}

test('backup validator accepts a complete backup and scans sparse columns beyond 200 rows', () => {
  const users = Array.from({ length: 205 }, (_, index) => ({
    id: index + 1,
    username: `user-${index + 1}`,
    ...(index === 204 ? { note: 'sparse value must not be lost' } : {}),
  }));
  const report = validateBackupForRestore(
    payload({ users, roles: [{ id: 1, code: 'ADMIN' }] }),
    schema,
    { neverRestore: new Set(['_qlbs_migrations']) },
  );

  assert.equal(report.ok, true, report.errors.join('; '));
  assert.equal(report.totalRows, 206);
  assert.deepEqual(report.presentColumns.users, ['id', 'note', 'username']);
});

test('backup validator fails closed on unknown tables and columns', () => {
  const report = validateBackupForRestore(
    payload({
      users: [{ id: 1, username: 'doctor', future_secret_column: 'x' }],
      roles: [{ id: 1, code: 'ADMIN' }],
      future_module_data: [{ id: 1 }],
    }),
    schema,
    { neverRestore: new Set(['_qlbs_migrations']) },
  );

  assert.equal(report.ok, false);
  assert.deepEqual(report.unknownTables, ['future_module_data']);
  assert.deepEqual(report.unknownColumns, ['users.future_secret_column']);
});

test('backup validator blocks missing populated tables but allows missing new empty tables', () => {
  const data = payload({ users: [{ id: 1, username: 'doctor' }] });

  const populated = validateBackupForRestore(data, schema, {
    neverRestore: new Set(['_qlbs_migrations']),
    currentRowCounts: { roles: 2 },
  });
  assert.equal(populated.ok, false);
  assert.match(populated.errors.join('; '), /thiếu bảng roles/);

  const empty = validateBackupForRestore(data, schema, {
    neverRestore: new Set(['_qlbs_migrations']),
    currentRowCounts: { roles: 0 },
  });
  assert.equal(empty.ok, true, empty.errors.join('; '));
  assert.deepEqual(empty.missingTables, ['roles']);
});

test('backup validator rejects declared counts that do not reconcile', () => {
  const report = validateBackupForRestore(
    payload(
      {
        users: [{ id: 1, username: 'doctor' }],
        roles: [{ id: 1, code: 'ADMIN' }],
      },
      { users: 2, roles: 1 },
    ),
    schema,
    { neverRestore: new Set(['_qlbs_migrations']) },
  );

  assert.equal(report.ok, false);
  assert.match(report.errors.join('; '), /Số dòng khai báo của bảng users/);
});
