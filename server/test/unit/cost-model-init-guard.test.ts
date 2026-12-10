import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Schema } from 'mongoose';
import { guardCostModelInitialization } from '../../src/models/cost-model-validation.js';

test('012 cost models cannot auto-create collections or indexes on dev/prod by import alone', () => {
  const priorEnv = process.env.NODE_ENV;
  const priorDatabase = process.env.AUTH_TEST_DATABASE;
  try {
    for (const nodeEnv of ['development', 'production', 'test']) {
      process.env.NODE_ENV = nodeEnv;
      process.env.AUTH_TEST_DATABASE = 'furniture_dev';
      const schema = new Schema({ sourceKey: String });
      guardCostModelInitialization(schema);
      assert.equal(schema.options.autoIndex, false);
      assert.equal(schema.options.autoCreate, false);
    }
    process.env.NODE_ENV = 'test';
    process.env.AUTH_TEST_DATABASE = 'webselling_auth_inventory_cost_model_test';
    const guarded = new Schema({ sourceKey: String });
    guardCostModelInitialization(guarded);
    assert.equal(guarded.options.autoIndex, true);
    assert.equal(guarded.options.autoCreate, true);
  } finally {
    if (priorEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = priorEnv;
    if (priorDatabase === undefined) delete process.env.AUTH_TEST_DATABASE;
    else process.env.AUTH_TEST_DATABASE = priorDatabase;
  }
});
