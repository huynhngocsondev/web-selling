import mongoose from 'mongoose';

export type CostRuntimeMode = 'DISABLED' | 'TEST_ONLY' | 'DEVELOPMENT';

const TEST_DATABASE = /^webselling_auth_(?:inventory|checkout)_[a-z0-9_-]+_test$/;
const DEVELOPMENT_DATABASE = 'furniture_dev';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export interface CostRuntimeInput {
  nodeEnv?: string;
  devFlag?: string;
  testFlag?: string;
  databaseName?: string;
  host?: string;
  port?: number | string;
  authTestDatabase?: string;
}

/**
 * Feature 012 COD runtime gate. Development is a separate explicit opt-in:
 * NODE_ENV=test may never be faked to open furniture_dev, and the test flag may
 * never open the development database. VNPAY delivery resolution stays deferred.
 */
export function resolveCostRuntimeMode(input: CostRuntimeInput): CostRuntimeMode {
  const host = input.host?.trim().toLowerCase() ?? '';
  const loopback = LOOPBACK_HOSTS.has(host) && String(input.port ?? '') === '27017';
  const databaseName = input.databaseName?.trim() ?? '';

  if (
    input.nodeEnv === 'test' &&
    input.testFlag === 'YES' &&
    TEST_DATABASE.test(databaseName) &&
    databaseName === input.authTestDatabase?.trim()
  ) {
    return 'TEST_ONLY';
  }
  if (
    input.nodeEnv === 'development' &&
    input.devFlag === 'YES' &&
    input.testFlag !== 'YES' &&
    databaseName === DEVELOPMENT_DATABASE &&
    loopback
  ) {
    return 'DEVELOPMENT';
  }
  return 'DISABLED';
}

function currentCostInput() {
  return {
    nodeEnv: process.env.NODE_ENV,
    deployment: process.env.VERCEL_ENV,
    devFlag: process.env.FEATURE_012_COST_STOCK_DEV,
    testFlag: process.env.FEATURE_012_COST_STOCK_TEST,
    databaseName: mongoose.connection.name,
    host: mongoose.connection.host,
    port: mongoose.connection.port,
    authTestDatabase: process.env.AUTH_TEST_DATABASE,
  };
}

export function currentCostRuntimeMode(): CostRuntimeMode {
  return resolveCostRuntimeMode(currentCostInput());
}

/** Only for ADMIN balance, valuation history and business report reads. */
export function costReadEnabled(
  input: CostRuntimeInput & { deployment?: string } = currentCostInput(),
): boolean {
  if (input.deployment === 'preview') return false;
  if (resolveCostRuntimeMode(input) !== 'DISABLED') return true;
  return (
    input.deployment === 'production' &&
    input.nodeEnv === 'production' &&
    input.databaseName === DEVELOPMENT_DATABASE &&
    input.host?.toLowerCase().endsWith('.mongodb.net') === true
  );
}

export function costRuntimeEnabled(): boolean {
  return currentCostRuntimeMode() !== 'DISABLED';
}
