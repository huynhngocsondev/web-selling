export type AdminFinancialSeedMode = 'LOCAL_DEV' | 'TEST_ONLY';

export interface AdminFinancialSeedTargetInput {
  mongoUri?: string;
  nodeEnv: string;
  args: string[];
  authTestDatabase?: string;
  localSimulatorEnabled?: string;
}

export interface AdminFinancialSeedTarget {
  uri: string;
  databaseName: string;
  mode: AdminFinancialSeedMode;
  apply: boolean;
}

/** Resolve a strictly local destination; never emit the URI to output. */
export function resolveAdminFinancialSeedTarget(
  input: AdminFinancialSeedTargetInput,
): AdminFinancialSeedTarget {
  if (input.args.length !== 1 || !['--dry-run', '--apply'].includes(input.args[0] ?? '')) {
    throw new Error('Usage: admin-financial-demo:seed -- --dry-run | --apply');
  }
  if (input.nodeEnv === 'production')
    throw new Error('Admin financial sample seed is forbidden in production.');
  if (input.localSimulatorEnabled?.trim() === 'true') {
    throw new Error(
      'Disable LOCAL_PAYMENT_SIMULATOR_ENABLED before running the Admin financial sample seed.',
    );
  }
  const value = input.mongoUri?.trim();
  if (!value) throw new Error('MONGODB_URI is required for the Admin financial sample seed.');

  let uri: URL;
  try {
    uri = new URL(value);
  } catch {
    throw new Error('MONGODB_URI is invalid.');
  }
  const hostname = uri.hostname.replace(/^\[|\]$/gu, '').toLowerCase();
  if (
    uri.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '::1'].includes(hostname) ||
    uri.searchParams.get('replicaSet') !== 'rs0'
  ) {
    throw new Error('Admin financial sample seed requires a loopback MongoDB rs0 target.');
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(uri.pathname.replace(/^\//u, ''));
  } catch {
    throw new Error('MONGODB_URI database path is invalid.');
  }

  const apply = input.args[0] === '--apply';
  if (input.nodeEnv === 'development' && databaseName === 'furniture_dev') {
    return { uri: value, databaseName, mode: 'LOCAL_DEV', apply };
  }
  if (
    input.nodeEnv === 'test' &&
    /^webselling_auth_checkout_[a-z0-9_-]+_test$/u.test(databaseName) &&
    input.authTestDatabase === databaseName
  ) {
    return { uri: value, databaseName, mode: 'TEST_ONLY', apply };
  }
  throw new Error(
    'Admin financial sample seed may target only furniture_dev or its exact guarded checkout _test database.',
  );
}
