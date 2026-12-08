import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AUTHENTICATED_ONLY_KEY,
  IS_PUBLIC_KEY,
  PERMISSIONS_KEY,
} from '../src/common/decorators';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';

function context(metadata: Record<string, unknown>, user?: object) {
  const reflector = {
    getAllAndOverride: (key: string) => metadata[key],
  } as unknown as Reflector;
  const guard = new PermissionsGuard(reflector);
  const ctx = {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as never;
  return { guard, ctx };
}

const user = { id: 1, permissions: ['hsba.request.view'], isSuperAdmin: false };

test('permissions guard allows public endpoints', () => {
  const { guard, ctx } = context({ [IS_PUBLIC_KEY]: true });
  assert.equal(guard.canActivate(ctx), true);
});

test('permissions guard allows explicitly authenticated-only endpoints', () => {
  const { guard, ctx } = context({ [AUTHENTICATED_ONLY_KEY]: true }, user);
  assert.equal(guard.canActivate(ctx), true);
});

test('permissions guard denies endpoints without an access policy', () => {
  const { guard, ctx } = context({}, user);
  assert.throws(() => guard.canActivate(ctx), ForbiddenException);
});

test('permissions guard still enforces declared permissions', () => {
  const allowed = context({ [PERMISSIONS_KEY]: ['hsba.request.view'] }, user);
  assert.equal(allowed.guard.canActivate(allowed.ctx), true);

  const denied = context({ [PERMISSIONS_KEY]: ['hsba.request.approve'] }, user);
  assert.throws(() => denied.guard.canActivate(denied.ctx), ForbiddenException);
});
