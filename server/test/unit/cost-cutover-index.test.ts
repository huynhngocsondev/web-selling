import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { backupDirectoryForNow, resolveCostIndexTarget } from '../../src/cli/cost-index-target.js';

const uri = 'mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0';
const base = { uri, nodeEnv: 'development', args: ['--dry-run'] };

test('index cutover dry-run is the default and only accepts loopback rs0 furniture_dev', () => {
  assert.deepEqual(resolveCostIndexTarget(base), { mode: 'DRY_RUN', uri, databaseName: 'furniture_dev' });
  assert.throws(() => resolveCostIndexTarget({ ...base, args: [] }), /--dry-run|--apply|--rollback/);
  assert.throws(
    () =>
      resolveCostIndexTarget({ ...base, uri: 'mongodb://192.168.1.5:27017/furniture_dev?replicaSet=rs0' }),
    /loopback/,
  );
  assert.throws(
    () => resolveCostIndexTarget({ ...base, uri: 'mongodb://127.0.0.1:27017/furniture_dev' }),
    /rs0/,
  );
  assert.throws(
    () => resolveCostIndexTarget({ ...base, uri: 'mongodb://127.0.0.1:27017/furniture_test?replicaSet=rs0' }),
    /furniture_dev/,
  );
  assert.throws(() => resolveCostIndexTarget({ ...base, nodeEnv: 'production' }), /development/);
});

test('apply and rollback require explicit confirmation and a local backup manifest', () => {
  const apply = { ...base, args: ['--apply'] };
  assert.equal(resolveCostIndexTarget(apply).mode, 'DISABLED');
  assert.equal(resolveCostIndexTarget({ ...apply, applyFlag: 'YES' }).mode, 'APPLY');
  const rollbackPath = join(backupDirectoryForNow(), 'apply-manifest.json');
  assert.equal(resolveCostIndexTarget({ ...base, args: ['--rollback', rollbackPath] }).mode, 'DISABLED');
  assert.equal(
    resolveCostIndexTarget({ ...base, args: ['--rollback', rollbackPath], rollbackFlag: 'YES' }).mode,
    'ROLLBACK',
  );
  assert.throws(
    () =>
      resolveCostIndexTarget({
        ...base,
        args: ['--rollback', join(backupDirectoryForNow(), '..', '..', 'apply-manifest.json')],
        rollbackFlag: 'YES',
      }),
    /backup/,
  );
});
