import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolvePaymentDemoSeedRecordAction,
  resolvePaymentDemoSeedTarget,
} from '../../src/cli/payment-demo-seed-guard.js';

const demoUri = 'mongodb://127.0.0.1:27017/furniture_payment_demo?replicaSet=rs0';

test('manual seed requires an explicit apply flag and exact local demo database URI', () => {
  assert.deepEqual(
    resolvePaymentDemoSeedTarget({ explicitUri: demoUri, nodeEnv: 'development', args: ['--apply'] }),
    {
      uri: demoUri,
      databaseName: 'furniture_payment_demo',
      mode: 'LOCAL_DEMO',
    },
  );
  assert.throws(
    () => resolvePaymentDemoSeedTarget({ explicitUri: demoUri, nodeEnv: 'development', args: ['--dry-run'] }),
    /--apply/i,
  );
  assert.throws(
    () =>
      resolvePaymentDemoSeedTarget({
        nodeEnv: 'development',
        applicationMongoUri: 'mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0',
        args: ['--apply'],
      }),
    /explicit/i,
  );
});

test('manual seed refuses development, production, remote, malformed, furniture_dev and wrong-database targets', () => {
  for (const input of [
    { explicitUri: 'mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0', nodeEnv: 'development' },
    { explicitUri: 'mongodb://127.0.0.1:27017/furniture_other?replicaSet=rs0', nodeEnv: 'development' },
    {
      explicitUri: 'mongodb://example.invalid:27017/furniture_payment_demo?replicaSet=rs0',
      nodeEnv: 'development',
    },
    { explicitUri: 'mongodb://127.0.0.1:27017/furniture_payment_demo', nodeEnv: 'development' },
    { explicitUri: demoUri, nodeEnv: 'production' },
  ]) {
    assert.throws(() => resolvePaymentDemoSeedTarget({ ...input, args: ['--apply'] }));
  }
});

test('seed may target only the exact guarded checkout _test database under NODE_ENV=test', () => {
  const uri = 'mongodb://127.0.0.1:27017/webselling_auth_checkout_payment_seed_test?replicaSet=rs0';
  assert.deepEqual(
    resolvePaymentDemoSeedTarget({
      explicitUri: uri,
      nodeEnv: 'test',
      authTestDatabase: 'webselling_auth_checkout_payment_seed_test',
      args: ['--apply'],
    }),
    { uri, databaseName: 'webselling_auth_checkout_payment_seed_test', mode: 'TEST_ONLY' },
  );
  assert.throws(() =>
    resolvePaymentDemoSeedTarget({
      explicitUri: uri,
      nodeEnv: 'test',
      authTestDatabase: 'webselling_auth_checkout_other_test',
      args: ['--apply'],
    }),
  );
});

test('demo bundle keeps an identical marked record on rerun and refuses a conflicting record', () => {
  const expected = { key: 'shipping:demo-base', kind: 'RATE', demoOnly: true, amountVnd: '100000' };
  assert.equal(resolvePaymentDemoSeedRecordAction(null, expected), 'CREATE');
  assert.equal(
    resolvePaymentDemoSeedRecordAction(
      { amountVnd: '100000', demoOnly: true, key: 'shipping:demo-base', kind: 'RATE' },
      expected,
    ),
    'KEEP',
  );
  assert.throws(
    () => resolvePaymentDemoSeedRecordAction({ ...expected, demoOnly: false }, expected),
    /conflict/i,
  );
  assert.throws(
    () => resolvePaymentDemoSeedRecordAction({ ...expected, amountVnd: '250000' }, expected),
    /conflict/i,
  );
});
