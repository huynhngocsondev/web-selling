import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAdminFinancialSeedTarget } from '../../src/cli/admin-financial-demo-seed-guard.js';

const devUri = 'mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0';

test('Admin financial seed accepts only explicit dry-run/apply against local furniture_dev or exact guarded _test', () => {
  assert.equal(
    resolveAdminFinancialSeedTarget({ mongoUri: devUri, nodeEnv: 'development', args: ['--dry-run'] })
      .databaseName,
    'furniture_dev',
  );
  assert.equal(
    resolveAdminFinancialSeedTarget({ mongoUri: devUri, nodeEnv: 'development', args: ['--apply'] }).mode,
    'LOCAL_DEV',
  );

  const testDb = 'webselling_auth_checkout_financial_seed_test';
  const testUri = `mongodb://127.0.0.1:27017/${testDb}?replicaSet=rs0`;
  assert.equal(
    resolveAdminFinancialSeedTarget({
      mongoUri: testUri,
      nodeEnv: 'test',
      args: ['--dry-run'],
      authTestDatabase: testDb,
    }).mode,
    'TEST_ONLY',
  );
});

test('Admin financial seed refuses wrong database, non-local topology, simulator enablement and ambiguous commands', () => {
  assert.throws(
    () =>
      resolveAdminFinancialSeedTarget({
        mongoUri: 'mongodb://127.0.0.1:27017/furniture_payment_demo?replicaSet=rs0',
        nodeEnv: 'development',
        args: ['--dry-run'],
      }),
    /only furniture_dev/,
  );
  assert.throws(
    () =>
      resolveAdminFinancialSeedTarget({
        mongoUri: 'mongodb://remote.example/furniture_dev?replicaSet=rs0',
        nodeEnv: 'development',
        args: ['--apply'],
      }),
    /loopback/,
  );
  assert.throws(
    () =>
      resolveAdminFinancialSeedTarget({
        mongoUri: devUri,
        nodeEnv: 'development',
        args: ['--apply'],
        localSimulatorEnabled: 'true',
      }),
    /LOCAL_PAYMENT_SIMULATOR_ENABLED/,
  );
  assert.throws(
    () =>
      resolveAdminFinancialSeedTarget({
        mongoUri: devUri,
        nodeEnv: 'production',
        args: ['--apply'],
      }),
    /production/,
  );
  assert.throws(
    () =>
      resolveAdminFinancialSeedTarget({
        mongoUri: devUri,
        nodeEnv: 'development',
        args: [],
      }),
    /Usage/,
  );
  assert.throws(
    () =>
      resolveAdminFinancialSeedTarget({
        mongoUri: devUri,
        nodeEnv: 'development',
        args: ['--apply', '--dry-run'],
      }),
    /Usage/,
  );
});
