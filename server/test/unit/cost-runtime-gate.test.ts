import assert from 'node:assert/strict';
import test from 'node:test';
import { assertLegacyUnpricedReceiptSeedAllowed } from '../../src/cli/legacy-inventory-seed-guard.js';
import { costReadEnabled, resolveCostRuntimeMode } from '../../src/inventory/cost-runtime-gate.js';

const testDatabase = 'webselling_auth_inventory_gate_unit_test';

function baseInput() {
  return {
    nodeEnv: 'test',
    devFlag: undefined,
    testFlag: 'YES',
    databaseName: testDatabase,
    host: '127.0.0.1',
    port: 27017,
    authTestDatabase: testDatabase,
  };
}

test('guarded _test mode still requires the explicit test flag and exact database guard', () => {
  assert.equal(resolveCostRuntimeMode(baseInput()), 'TEST_ONLY');
  assert.equal(resolveCostRuntimeMode({ ...baseInput(), testFlag: undefined }), 'DISABLED');
  assert.equal(
    resolveCostRuntimeMode({ ...baseInput(), authTestDatabase: 'webselling_auth_inventory_other_test' }),
    'DISABLED',
  );
  assert.equal(resolveCostRuntimeMode({ ...baseInput(), databaseName: 'furniture_dev' }), 'DISABLED');
});

test('development furniture_dev requires its own explicit flag and cannot pretend to be test mode', () => {
  const development = {
    ...baseInput(),
    nodeEnv: 'development',
    devFlag: 'YES',
    testFlag: undefined,
    databaseName: 'furniture_dev',
    authTestDatabase: undefined,
  };
  assert.equal(resolveCostRuntimeMode(development), 'DEVELOPMENT');
  assert.equal(resolveCostRuntimeMode({ ...development, devFlag: undefined }), 'DISABLED');
  assert.equal(resolveCostRuntimeMode({ ...development, testFlag: 'YES' }), 'DISABLED');
  assert.equal(resolveCostRuntimeMode({ ...development, databaseName: testDatabase }), 'DISABLED');
  assert.equal(resolveCostRuntimeMode({ ...development, host: 'db.internal' }), 'DISABLED');
  assert.equal(resolveCostRuntimeMode({ ...development, port: 27018 }), 'DISABLED');
});

test('production and unknown environments never open the cost runtime', () => {
  for (const nodeEnv of ['production', 'PRODUCTION', 'staging', '', undefined]) {
    const result = resolveCostRuntimeMode({
      ...baseInput(),
      nodeEnv,
      devFlag: 'YES',
      testFlag: 'YES',
      databaseName: 'furniture_dev',
      authTestDatabase: undefined,
    });
    assert.equal(result, 'DISABLED', `nodeEnv=${String(nodeEnv)}`);
  }
});

test('production Atlas permits report reads without enabling stock writes or preview access', () => {
  const production = {
    nodeEnv: 'production',
    deployment: 'production',
    databaseName: 'furniture_dev',
    host: 'cluster.example.mongodb.net',
  };
  assert.equal(costReadEnabled(production), true);
  assert.equal(resolveCostRuntimeMode(production), 'DISABLED');
  assert.equal(costReadEnabled({ ...production, deployment: 'preview' }), false);
  assert.equal(costReadEnabled({ ...production, deployment: undefined }), false);
  assert.equal(costReadEnabled({ ...production, databaseName: 'other' }), false);
  assert.equal(costReadEnabled({ ...production, host: '127.0.0.1' }), false);
  assert.equal(costReadEnabled(baseInput()), true);
});

test('legacy unpriced purchase seeds fail closed on both open runtime modes', () => {
  const keys = [
    'NODE_ENV',
    'FEATURE_012_COST_STOCK_DEV',
    'FEATURE_012_COST_STOCK_TEST',
    'AUTH_TEST_DATABASE',
  ] as const;
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]])) as Record<
    string,
    string | undefined
  >;
  try {
    process.env.NODE_ENV = 'development';
    process.env.FEATURE_012_COST_STOCK_DEV = 'YES';
    delete process.env.FEATURE_012_COST_STOCK_TEST;
    delete process.env.AUTH_TEST_DATABASE;
    assert.throws(
      () => assertLegacyUnpricedReceiptSeedAllowed('mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0'),
      /blocked while the Feature 012 cost runtime is enabled/,
    );

    process.env.NODE_ENV = 'test';
    delete process.env.FEATURE_012_COST_STOCK_DEV;
    process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
    process.env.AUTH_TEST_DATABASE = testDatabase;
    assert.throws(
      () =>
        assertLegacyUnpricedReceiptSeedAllowed(`mongodb://127.0.0.1:27017/${testDatabase}?replicaSet=rs0`),
      /blocked while the Feature 012 cost runtime is enabled/,
    );

    process.env.NODE_ENV = 'development';
    delete process.env.FEATURE_012_COST_STOCK_DEV;
    delete process.env.FEATURE_012_COST_STOCK_TEST;
    delete process.env.AUTH_TEST_DATABASE;
    assert.doesNotThrow(() =>
      assertLegacyUnpricedReceiptSeedAllowed('mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0'),
    );
  } finally {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
});
