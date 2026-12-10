import mongoose, { type Connection } from 'mongoose';

const checkoutTestDatabasePattern = /^webselling_auth_checkout_[a-z0-9_-]+_test$/;
const requiredReplicaSetName = 'rs0';

export interface CheckoutMongoHello {
  setName?: string;
  isWritablePrimary?: boolean;
}

export interface CheckoutMongoConnection {
  name: string;
  db?: {
    admin(): {
      command(command: { hello: 1 }): Promise<CheckoutMongoHello>;
    };
    dropDatabase(): Promise<unknown>;
  } | null;
}

export interface CheckoutMongoTarget {
  uri: string;
  databaseName: string;
  replicaSetName: typeof requiredReplicaSetName;
}

export type CheckoutMongoConnector = (uri: string) => Promise<CheckoutMongoConnection>;

export class CheckoutMongoGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CheckoutMongoGuardError';
  }
}

export function resolveCheckoutMongoTarget(env: NodeJS.ProcessEnv = process.env): CheckoutMongoTarget {
  const uriValue = env.MONGODB_TEST_URI?.trim();
  const databaseName = env.AUTH_TEST_DATABASE?.trim();

  if (!uriValue) throw new CheckoutMongoGuardError('Checkout tests require MONGODB_TEST_URI.');
  if (!databaseName || !checkoutTestDatabasePattern.test(databaseName)) {
    throw new CheckoutMongoGuardError(
      'AUTH_TEST_DATABASE must be a dedicated webselling_auth_checkout_*_test database.',
    );
  }
  if (Buffer.byteLength(databaseName, 'utf8') > 63) {
    throw new CheckoutMongoGuardError(
      'AUTH_TEST_DATABASE must not exceed MongoDB’s 63-byte database-name limit.',
    );
  }

  let uri: URL;
  try {
    uri = new URL(uriValue);
  } catch {
    throw new CheckoutMongoGuardError('Checkout test MongoDB URI is invalid.');
  }

  if ((uri.protocol !== 'mongodb:' && uri.protocol !== 'mongodb+srv:') || !uri.hostname) {
    throw new CheckoutMongoGuardError('Checkout test URI must use mongodb:// or mongodb+srv:// with a host.');
  }

  let uriDatabaseName: string;
  try {
    uriDatabaseName = decodeURIComponent(uri.pathname.replace(/^\//, ''));
  } catch {
    throw new CheckoutMongoGuardError('Checkout test URI database path is invalid.');
  }

  if (
    uriDatabaseName !== databaseName ||
    !checkoutTestDatabasePattern.test(uriDatabaseName) ||
    Buffer.byteLength(uriDatabaseName, 'utf8') > 63
  ) {
    throw new CheckoutMongoGuardError('Checkout test URI must target AUTH_TEST_DATABASE exactly.');
  }

  return { uri: uriValue, databaseName, replicaSetName: requiredReplicaSetName };
}

export async function assertCheckoutMongoConnection(
  connection: CheckoutMongoConnection,
  target: CheckoutMongoTarget,
): Promise<void> {
  if (connection.name !== target.databaseName || !checkoutTestDatabasePattern.test(connection.name)) {
    throw new CheckoutMongoGuardError('Connected checkout test database does not match AUTH_TEST_DATABASE.');
  }

  const database = connection.db;
  if (!database) throw new CheckoutMongoGuardError('Checkout test database connection is unavailable.');

  let hello: CheckoutMongoHello;
  try {
    hello = await database.admin().command({ hello: 1 });
  } catch {
    throw new CheckoutMongoGuardError('Cannot verify checkout test replica-set topology.');
  }

  if (hello.setName !== target.replicaSetName) {
    throw new CheckoutMongoGuardError('Checkout tests require the configured rs0 replica set.');
  }
  if (hello.isWritablePrimary !== true) {
    throw new CheckoutMongoGuardError('Checkout tests require a writable rs0 primary.');
  }
}

const mongooseConnector: CheckoutMongoConnector = async (uri) => {
  const expectedDatabaseName = resolveCheckoutMongoTarget({
    MONGODB_TEST_URI: uri,
    AUTH_TEST_DATABASE: decodeURIComponent(new URL(uri).pathname.replace(/^\//, '')),
  }).databaseName;

  if (mongoose.connection.readyState !== 1) {
    await mongoose.connect(uri);
  } else if (mongoose.connection.name !== expectedDatabaseName) {
    throw new CheckoutMongoGuardError(
      'Existing MongoDB connection is not the requested checkout _test database.',
    );
  }
  return mongoose.connection as Connection;
};

export async function withCheckoutTestMongo<T>(
  operation: (connection: CheckoutMongoConnection, target: CheckoutMongoTarget) => Promise<T>,
  options: {
    env?: NodeJS.ProcessEnv;
    connect?: CheckoutMongoConnector;
  } = {},
): Promise<T> {
  const target = resolveCheckoutMongoTarget(options.env);
  const usesMongoose = options.connect === undefined;
  const connection = await (options.connect ?? mongooseConnector)(target.uri);
  try {
    await assertCheckoutMongoConnection(connection, target);
  } catch (error) {
    if (usesMongoose) await mongoose.disconnect();
    throw error;
  }
  return operation(connection, target);
}

export async function connectCheckoutTestMongo(env: NodeJS.ProcessEnv = process.env): Promise<Connection> {
  let connected: CheckoutMongoConnection | undefined;
  await withCheckoutTestMongo(
    async (connection) => {
      connected = connection;
    },
    { env },
  );
  if (!connected) throw new CheckoutMongoGuardError('Checkout test MongoDB connection was not established.');
  return connected as Connection;
}

export async function dropCheckoutTestDatabase(
  connection: CheckoutMongoConnection,
  target: CheckoutMongoTarget = resolveCheckoutMongoTarget(),
): Promise<void> {
  await assertCheckoutMongoConnection(connection, target);
  const database = connection.db;
  if (!database) throw new CheckoutMongoGuardError('Checkout test database connection is unavailable.');
  await database.dropDatabase();
}

export async function clearCheckoutTestMongo(): Promise<void> {
  const target = resolveCheckoutMongoTarget();
  const connection = await mongooseConnector(target.uri);
  try {
    await dropCheckoutTestDatabase(connection, target);
  } finally {
    await mongoose.disconnect();
  }
}
