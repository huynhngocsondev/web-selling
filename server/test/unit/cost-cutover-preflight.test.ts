import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveCostPreflightTarget } from '../../src/cli/cost-cutover-preflight.js';

const uri = 'mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0';
test('012 preflight is explicitly read-only, loopback and database scoped', () => {
  assert.equal(
    resolveCostPreflightTarget({ uri, nodeEnv: 'development', args: ['--dry-run'] }).databaseName,
    'furniture_dev',
  );
  assert.throws(() => resolveCostPreflightTarget({ uri, nodeEnv: 'development', args: ['--apply'] }));
  assert.throws(() => resolveCostPreflightTarget({ uri, nodeEnv: 'production', args: ['--dry-run'] }));
  assert.throws(() =>
    resolveCostPreflightTarget({
      uri: uri.replace('127.0.0.1', 'db.example.com'),
      nodeEnv: 'development',
      args: ['--dry-run'],
    }),
  );
  assert.throws(() =>
    resolveCostPreflightTarget({
      uri: uri.replace('furniture_dev', 'furniture_payment_demo'),
      nodeEnv: 'development',
      args: ['--dry-run'],
    }),
  );
  assert.throws(() =>
    resolveCostPreflightTarget({
      uri: uri.replace('furniture_dev', 'webselling_auth_inventory_dummy_test'),
      nodeEnv: 'development',
      args: ['--dry-run'],
    }),
  );
  assert.equal(
    resolveCostPreflightTarget({
      uri: uri.replace('furniture_dev', 'webselling_auth_inventory_dummy_test'),
      nodeEnv: 'test',
      args: ['--dry-run'],
    }).databaseName,
    'webselling_auth_inventory_dummy_test',
  );
});
