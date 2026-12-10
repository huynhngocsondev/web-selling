export type LocalPaymentSimulatorMode = 'DISABLED' | 'LOCAL_DEMO' | 'TEST_ONLY';

export interface LocalPaymentSimulatorConfigurationInput {
  enabledFlag?: string;
  nodeEnv: string;
  mongoUri?: string;
  authTestDatabase?: string;
}

export interface LocalPaymentSimulatorConfiguration {
  enabled: boolean;
  mode: LocalPaymentSimulatorMode;
}

export function resolveLocalPaymentSimulatorConfiguration(
  input: LocalPaymentSimulatorConfigurationInput,
): LocalPaymentSimulatorConfiguration {
  const flag = input.enabledFlag?.trim();
  if (!flag || flag === 'false') return { enabled: false, mode: 'DISABLED' };
  if (flag !== 'true') throw new Error('LOCAL_PAYMENT_SIMULATOR_ENABLED must be exactly true or false.');
  if (input.nodeEnv === 'production') {
    throw new Error('LOCAL_PAYMENT_SIMULATOR_ENABLED is forbidden in production.');
  }

  let uri: URL;
  try {
    uri = new URL(input.mongoUri ?? '');
  } catch {
    throw new Error('Local payment simulator requires an explicit local MongoDB URI.');
  }
  if (
    uri.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '::1'].includes(uri.hostname.replace(/^\[|\]$/gu, '')) ||
    uri.searchParams.get('replicaSet') !== 'rs0'
  ) {
    throw new Error('Local payment simulator requires a loopback writable rs0 MongoDB target.');
  }
  let databaseName: string;
  try {
    databaseName = decodeURIComponent(uri.pathname.replace(/^\//u, ''));
  } catch {
    throw new Error('Local payment simulator database name is invalid.');
  }

  if (input.nodeEnv === 'development' && ['furniture_payment_demo', 'furniture_dev'].includes(databaseName)) {
    return { enabled: true, mode: 'LOCAL_DEMO' };
  }
  if (
    input.nodeEnv === 'test' &&
    /^webselling_auth_checkout_[a-z0-9_-]+_test$/u.test(databaseName) &&
    input.authTestDatabase === databaseName
  ) {
    return { enabled: true, mode: 'TEST_ONLY' };
  }
  throw new Error(
    'Local payment simulator may use only local furniture_dev, furniture_payment_demo or its exact guarded checkout _test database.',
  );
}
