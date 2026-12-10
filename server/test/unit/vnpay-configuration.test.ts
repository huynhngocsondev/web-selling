import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveVnpaySandboxConfiguration } from '../../src/payments/providers/vnpay-configuration.js';

const valid = {
  enabled: 'true',
  nodeEnv: 'test',
  tmnCode: 'TEST1234',
  hashSecret: 'TEST_ONLY_SECRET',
  returnUrl: 'https://merchant.example.test/return',
  ipnUrl: 'https://merchant.example.test/api/payments/vnpay/ipn',
  serverIp: '127.0.0.1',
};

test('VNPAY sandbox configuration defaults off and rejects production without disclosing the secret', () => {
  const disabled = resolveVnpaySandboxConfiguration({ ...valid, enabled: undefined });
  assert.equal(disabled.status, 'UNAVAILABLE');
  if (disabled.status === 'UNAVAILABLE') assert.ok(disabled.missing.includes('VNPAY_SANDBOX_DISABLED'));

  const production = resolveVnpaySandboxConfiguration({ ...valid, nodeEnv: 'production' });
  assert.equal(production.status, 'UNAVAILABLE');
  if (production.status === 'UNAVAILABLE')
    assert.ok(production.missing.includes('VNPAY_ENVIRONMENT_UNSUPPORTED'));

  const missing = resolveVnpaySandboxConfiguration({
    ...valid,
    hashSecret: '',
    ipnUrl: 'http://merchant.example.test/ipn',
  });
  assert.equal(missing.status, 'UNAVAILABLE');
  assert.ok(!JSON.stringify(missing).includes('TEST_ONLY_SECRET'));
});

test('VNPAY sandbox configuration validates merchant code, HTTPS callbacks and server IP', () => {
  assert.equal(resolveVnpaySandboxConfiguration(valid).status, 'CONFIGURED');
  for (const bad of [
    { ...valid, tmnCode: 'invalid' },
    { ...valid, tmnCode: '1234567' },
    { ...valid, returnUrl: 'http://merchant.example.test/return' },
    { ...valid, returnUrl: 'https://secret@merchant.example.test/return' },
    { ...valid, ipnUrl: '' },
    { ...valid, serverIp: 'not-an-ip' },
  ])
    assert.equal(resolveVnpaySandboxConfiguration(bad).status, 'UNAVAILABLE');
});
