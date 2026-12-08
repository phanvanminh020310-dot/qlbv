import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertCanGrant } from '../src/modules/roles/roles.service';
const actor = { isSuperAdmin: false, permissions: ['role.update'], dataScope: 'DEPT' } as never;
test('non-super cannot grant excess permission or scope', () => {
  assert.throws(() => assertCanGrant(actor, ['backup.restore']));
  assert.throws(() => assertCanGrant(actor, ['role.update'], 'ALL'));
  assert.doesNotThrow(() => assertCanGrant(actor, ['role.update'], 'DEPT'));
});
