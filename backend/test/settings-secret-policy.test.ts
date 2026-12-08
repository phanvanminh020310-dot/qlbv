import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSecretSettingKey, maskSecretSetting } from '../src/modules/settings/settings.service';

test('secret settings are masked and never public', () => {
  assert.equal(isSecretSettingKey('telegram.botToken'), true);
  assert.equal(isSecretSettingKey('kiosk.itMasterPin'), true);
  assert.equal(isSecretSettingKey('hospital.name'), false);
  assert.deepEqual(maskSecretSetting({ key: 'telegram.botToken', value: 'raw', isPublic: true }), {
    key: 'telegram.botToken', value: '********', isPublic: false,
  });
});
