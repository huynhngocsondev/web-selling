export type PaymentDemoSeedMode = 'LOCAL_DEMO' | 'TEST_ONLY';

export interface PaymentDemoSeedTargetInput {
  explicitUri?: string;
  applicationMongoUri?: string;
  nodeEnv: string;
  args: string[];
  authTestDatabase?: string;
}

export interface PaymentDemoSeedTarget {
  uri: string;
  databaseName: string;
  mode: PaymentDemoSeedMode;
}

/** Importable seam for manual demo-seed target validation. */
export function resolvePaymentDemoSeedTarget(input: PaymentDemoSeedTargetInput): PaymentDemoSeedTarget {
  if (input.args.length !== 1 || input.args[0] !== '--apply') {
    throw new Error('Usage: payment-demo:seed -- --apply; an explicit apply flag is required.');
  }
  if (input.nodeEnv === 'production') throw new Error('Payment demo seed is forbidden in production.');
  const value = input.explicitUri?.trim();
  if (!value)
    throw new Error(
      'Set PAYMENT_DEMO_MONGODB_URI explicitly; no application database URI fallback is allowed.',
    );

  let uri: URL;
  try {
    uri = new URL(value);
  } catch {
    throw new Error('PAYMENT_DEMO_MONGODB_URI is invalid.');
  }
  const hostname = uri.hostname.replace(/^\[|\]$/gu, '').toLowerCase();
  if (
    uri.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '::1'].includes(hostname) ||
    uri.searchParams.get('replicaSet') !== 'rs0'
  ) {
    throw new Error('Payment demo seed requires a loopback MongoDB rs0 target.');
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(uri.pathname.replace(/^\//u, ''));
  } catch {
    throw new Error('PAYMENT_DEMO_MONGODB_URI database path is invalid.');
  }

  if (input.nodeEnv === 'development' && databaseName === 'furniture_payment_demo') {
    return { uri: value, databaseName, mode: 'LOCAL_DEMO' };
  }
  if (
    input.nodeEnv === 'test' &&
    /^webselling_auth_checkout_[a-z0-9_-]+_test$/u.test(databaseName) &&
    input.authTestDatabase === databaseName
  ) {
    return { uri: value, databaseName, mode: 'TEST_ONLY' };
  }
  throw new Error(
    'Payment demo seed may target only furniture_payment_demo or its exact guarded checkout _test database.',
  );
}

export type PaymentDemoSeedRecordAction = 'CREATE' | 'KEEP';

/** Importable seam for idempotent demo fixture verification. */
export function resolvePaymentDemoSeedRecordAction(
  existing: unknown,
  expected: unknown,
): PaymentDemoSeedRecordAction {
  if (existing === null || existing === undefined) return 'CREATE';
  if (stableSerialize(existing) === stableSerialize(expected)) return 'KEEP';
  throw new Error('Existing demo seed record conflicts with the expected demo fixture.');
}

function stableSerialize(value: unknown): string {
  const normalize = (item: unknown): unknown => {
    if (typeof item === 'bigint') return item.toString();
    if (item instanceof Date) return item.toISOString();
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === 'object') {
      return Object.fromEntries(
        Object.entries(item as Record<string, unknown>)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([key, child]) => [key, normalize(child)]),
      );
    }
    return item;
  };
  return JSON.stringify(normalize(value));
}
