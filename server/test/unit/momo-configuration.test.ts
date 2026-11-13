import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveMomoSandboxConfiguration } from '../../src/payments/providers/momo-configuration.js';

const valid = { enabled: 'true', contractVerified: 'true', nodeEnv: 'development', partnerCode: 'TESTPARTNER', accessKey: 'TEST_ONLY_ACCESS',
  secretKey: 'TEST_ONLY_SECRET', returnUrl: 'https://merchant.example.test/payments/momo/return', ipnUrl: 'https://merchant.example.test/api/payments/momo/ipn' };

test('MoMo sandbox capability is default-off and requires official-contract verification plus complete HTTPS config', () => {
  const disabled = resolveMomoSandboxConfiguration({ ...valid, enabled: 'false' });
  assert.equal(disabled.status, 'UNAVAILABLE');
  if (disabled.status === 'UNAVAILABLE') assert.ok(disabled.missing.includes('MOMO_SANDBOX_DISABLED'));

  const unverified = resolveMomoSandboxConfiguration({ ...valid, contractVerified: 'false' });
  assert.equal(unverified.status, 'UNAVAILABLE');
  if (unverified.status === 'UNAVAILABLE') assert.ok(unverified.missing.includes('MOMO_OFFICIAL_CONTRACT_UNVERIFIED'));

  assert.equal(resolveMomoSandboxConfiguration(valid).status, 'CONFIGURED');
  for (const bad of [
    { ...valid, partnerCode: '' }, { ...valid, accessKey: '' }, { ...valid, secretKey: '' },
    { ...valid, returnUrl: 'http://merchant.example.test/return' }, { ...valid, ipnUrl: 'http://localhost/ipn' },
    { ...valid, nodeEnv: 'production' },
  ]) assert.equal(resolveMomoSandboxConfiguration(bad).status, 'UNAVAILABLE');
});
