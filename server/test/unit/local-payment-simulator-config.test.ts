import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveLocalPaymentSimulatorConfiguration } from '../../src/payments/local-payment-simulator-configuration.js';

const demoUri = 'mongodb://127.0.0.1:27017/furniture_payment_demo?replicaSet=rs0';
const devUri = 'mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0';
const testDatabase = 'webselling_auth_checkout_simulator_123_test';
const testUri = `mongodb://localhost:27017/${testDatabase}?replicaSet=rs0`;

test('simulator remains disabled by default regardless of a local development server', () => {
  for (const mongoUri of [demoUri, devUri]) {
    for (const enabledFlag of [undefined, 'false'])
      assert.deepEqual(
        resolveLocalPaymentSimulatorConfiguration({ nodeEnv: 'development', mongoUri, enabledFlag }),
        {
          enabled: false,
          mode: 'DISABLED',
        },
      );
  }
});

test('explicit simulator enable accepts approved local development databases', () => {
  for (const mongoUri of [demoUri, devUri])
    assert.deepEqual(
      resolveLocalPaymentSimulatorConfiguration({
        enabledFlag: 'true',
        nodeEnv: 'development',
        mongoUri,
      }),
      { enabled: true, mode: 'LOCAL_DEMO' },
    );
});

test('explicit simulator enable accepts an exact guarded checkout _test database in test mode', () => {
  assert.deepEqual(
    resolveLocalPaymentSimulatorConfiguration({
      enabledFlag: 'true',
      nodeEnv: 'test',
      mongoUri: testUri,
      authTestDatabase: testDatabase,
    }),
    { enabled: true, mode: 'TEST_ONLY' },
  );
});

test('simulator enable refuses production, unapproved databases, remote hosts, wrong test DB and non-rs0 targets', () => {
  const invalidTargets = [
    { enabledFlag: 'true', nodeEnv: 'production', mongoUri: demoUri },
    { enabledFlag: 'true', nodeEnv: 'production', mongoUri: devUri },
    { enabledFlag: 'true', nodeEnv: 'test', mongoUri: devUri },
    {
      enabledFlag: 'true',
      nodeEnv: 'development',
      mongoUri: 'mongodb://127.0.0.1:27017/furniture_dev_other?replicaSet=rs0',
    },
    {
      enabledFlag: 'true',
      nodeEnv: 'development',
      mongoUri: 'mongodb://remote.example.test:27017/furniture_dev?replicaSet=rs0',
    },
    { enabledFlag: 'true', nodeEnv: 'development', mongoUri: 'mongodb://127.0.0.1:27017/furniture_dev' },
    {
      enabledFlag: 'true',
      nodeEnv: 'development',
      mongoUri: 'mongodb://demo.example.test:27017/furniture_payment_demo?replicaSet=rs0',
    },
    {
      enabledFlag: 'true',
      nodeEnv: 'development',
      mongoUri: 'mongodb://127.0.0.1:27017/furniture_payment_demo',
    },
    {
      enabledFlag: 'true',
      nodeEnv: 'test',
      mongoUri: testUri,
      authTestDatabase: 'webselling_auth_checkout_other_test',
    },
  ];
  for (const target of invalidTargets) assert.throws(() => resolveLocalPaymentSimulatorConfiguration(target));
});

test('simulator enable rejects ambiguous values rather than treating them as true', () => {
  assert.throws(() =>
    resolveLocalPaymentSimulatorConfiguration({
      enabledFlag: '1',
      nodeEnv: 'development',
      mongoUri: demoUri,
    }),
  );
});
