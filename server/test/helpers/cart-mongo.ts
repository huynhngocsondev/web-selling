import mongoose, { type Connection } from 'mongoose';

const cartTestDatabasePattern = /^webselling_auth_cart_[a-z0-9_-]+_test$/;
const requiredReplicaSetName = 'rs0';

export interface CartMongoHello {
  setName?: string;
  isWritablePrimary?: boolean;
}

export interface CartMongoConnection {
  name: string;
  db?: {
    admin(): {
      command(command: { hello: 1 }): Promise<CartMongoHello>;
    };
    dropDatabase(): Promise<unknown>;
  } | null;
}

export interface CartMongoTarget {
  uri: string;
  databaseName: string;
  replicaSetName: typeof requiredReplicaSetName;
}

export type CartMongoConnector = (uri: string) => Promise<CartMongoConnection>;

export class CartMongoGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CartMongoGuardError';
  }
}

export function resolveCartMongoTarget(env: NodeJS.ProcessEnv = process.env): CartMongoTarget {
  const uriValue = env.MONGODB_TEST_URI?.trim();
  const databaseName = env.AUTH_TEST_DATABASE?.trim();

  if (!uriValue) throw new CartMongoGuardError('Cart tests require MONGODB_TEST_URI.');
  if (!databaseName || !cartTestDatabasePattern.test(databaseName)) {
    throw new CartMongoGuardError(
      'AUTH_TEST_DATABASE must be a dedicated webselling_auth_cart_*_test database.',
    );
  }

  let uri: URL;
  try {
    uri = new URL(uriValue);
  } catch {
    throw new CartMongoGuardError('Cart test MongoDB URI is invalid.');
  }

  if ((uri.protocol !== 'mongodb:' && uri.protocol !== 'mongodb+srv:') || !uri.hostname) {
    throw new CartMongoGuardError('Cart test URI must use mongodb:// or mongodb+srv:// with a host.');
  }

  let uriDatabaseName: string;
  try {
    uriDatabaseName = decodeURIComponent(uri.pathname.replace(/^\//, ''));
  } catch {
    throw new CartMongoGuardError('Cart test URI database path is invalid.');
  }

  if (uriDatabaseName !== databaseName || !cartTestDatabasePattern.test(uriDatabaseName)) {
    throw new CartMongoGuardError('Cart test URI must target AUTH_TEST_DATABASE exactly.');
  }

  return { uri: uriValue, databaseName, replicaSetName: requiredReplicaSetName };
}

export async function assertCartMongoConnection(
  connection: CartMongoConnection,
  target: CartMongoTarget,
): Promise<void> {
  if (connection.name !== target.databaseName || !cartTestDatabasePattern.test(connection.name)) {
    throw new CartMongoGuardError('Connected cart test database does not match AUTH_TEST_DATABASE.');
  }

  const database = connection.db;
  if (!database) throw new CartMongoGuardError('Cart test database connection is unavailable.');

  let hello: CartMongoHello;
  try {
    hello = await database.admin().command({ hello: 1 });
  } catch {
    throw new CartMongoGuardError('Cannot verify cart test replica-set topology.');
  }

  if (hello.setName !== target.replicaSetName) {
    throw new CartMongoGuardError('Cart tests require the configured rs0 replica set.');
  }
  if (hello.isWritablePrimary !== true) {
    throw new CartMongoGuardError('Cart tests require a writable rs0 primary.');
  }
}

const mongooseConnector: CartMongoConnector = async (uri) => {
  let expectedDatabaseName: string;
  try {
    expectedDatabaseName = decodeURIComponent(new URL(uri).pathname.replace(/^\//, ''));
  } catch {
    throw new CartMongoGuardError('Cart test MongoDB URI is invalid.');
  }

  if (mongoose.connection.readyState !== 1) {
    await mongoose.connect(uri);
  } else if (mongoose.connection.name !== expectedDatabaseName) {
    throw new CartMongoGuardError('Existing MongoDB connection is not the requested cart _test database.');
  }
  return mongoose.connection as Connection;
};

export async function withCartTestMongo<T>(
  operation: (connection: CartMongoConnection, target: CartMongoTarget) => Promise<T>,
  options: {
    env?: NodeJS.ProcessEnv;
    connect?: CartMongoConnector;
  } = {},
): Promise<T> {
  const target = resolveCartMongoTarget(options.env);
  const usesMongoose = options.connect === undefined;
  const connection = await (options.connect ?? mongooseConnector)(target.uri);
  try {
    await assertCartMongoConnection(connection, target);
  } catch (error) {
    if (usesMongoose) await mongoose.disconnect();
    throw error;
  }
  return operation(connection, target);
}

export async function connectCartTestMongo(env: NodeJS.ProcessEnv = process.env): Promise<Connection> {
  let connected: CartMongoConnection | undefined;
  await withCartTestMongo(
    async (connection) => {
      connected = connection;
    },
    { env },
  );
  if (!connected) throw new CartMongoGuardError('Cart test MongoDB connection was not established.');
  return connected as Connection;
}

export async function dropCartTestDatabase(
  connection: CartMongoConnection,
  target: CartMongoTarget = resolveCartMongoTarget(),
): Promise<void> {
  await assertCartMongoConnection(connection, target);
  const database = connection.db;
  if (!database) throw new CartMongoGuardError('Cart test database connection is unavailable.');
  await database.dropDatabase();
}

export async function clearCartTestMongo(): Promise<void> {
  const target = resolveCartMongoTarget();
  const connection = await mongooseConnector(target.uri);
  try {
    await dropCartTestDatabase(connection, target);
  } finally {
    await mongoose.disconnect();
  }
}
