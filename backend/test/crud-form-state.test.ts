import assert from 'node:assert/strict';
import test from 'node:test';
import { hasUnsavedCrudChanges, snapshotCrudForm } from '../../frontend/src/lib/crud-form-state';

test('CRUD form is clean when values match the opening snapshot, including nested arrays', () => {
  const initial = { name: 'Khoa A', active: true, roles: ['view', 'edit'] };
  assert.equal(hasUnsavedCrudChanges({ ...initial, roles: [...initial.roles] }, snapshotCrudForm(initial)), false);
});

test('CRUD form detects edits and treats restoring the original value as clean', () => {
  const initial = { name: 'Khoa A', settings: { color: '#123456' } };
  const baseline = snapshotCrudForm(initial);
  assert.equal(hasUnsavedCrudChanges({ ...initial, name: 'Khoa B' }, baseline), true);
  assert.equal(hasUnsavedCrudChanges({ name: 'Khoa A', settings: { color: '#123456' } }, baseline), false);
});

test('CRUD form detects changed collection order and membership', () => {
  const initial = { permissions: ['read', 'write'] };
  const baseline = snapshotCrudForm(initial);
  assert.equal(hasUnsavedCrudChanges({ permissions: ['write', 'read'] }, baseline), true);
  assert.equal(hasUnsavedCrudChanges({ permissions: ['read'] }, baseline), true);
});
