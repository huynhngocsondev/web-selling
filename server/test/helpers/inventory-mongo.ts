import assert from 'node:assert/strict';
import mongoose, { type Connection } from 'mongoose';

const inventoryTestDatabasePattern = /^webselling_auth_inventory_[a-z0-9_-]+_test$/;
const expectedReplicaSetName = 'rs0';

export interface InventoryMongoHello {
  setName?: string;
  isWritablePrimary?: boolean;
}

export interface InventoryMongoConnection {
  name: string;
  db?: {
    admin(): {
      command(command: { hello: 1 }): Promise<InventoryMongoHello>;
    };
    dropDatabase(): Promise<unknown>;
  } | null;
}

export interface InventoryMongoTarget {
  uri: string;
  databaseName: string;
  replicaSetName: typeof expectedReplicaSetName;
}

export type InventoryMongoConnector = (uri: string) => Promise<InventoryMongoConnection>;

export class InventoryMongoGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InventoryMongoGuardError';
  }
}

export function resolveInventoryMongoTarget(env: NodeJS.ProcessEnv = process.env): InventoryMongoTarget {
  const uriValue = env.MONGODB_TEST_URI?.trim();
  const databaseName = env.AUTH_TEST_DATABASE?.trim();

  if (!uriValue) throw new InventoryMongoGuardError('Inventory tests require MONGODB_TEST_URI.');
  if (!databaseName || !inventoryTestDatabasePattern.test(databaseName)) {
    throw new InventoryMongoGuardError(
      'AUTH_TEST_DATABASE must be a dedicated webselling_auth_inventory_*_test database.',
    );
  }

  let uri: URL;
  try {
    uri = new URL(uriValue);
  } catch {
    throw new InventoryMongoGuardError('Inventory test MongoDB URI is invalid.');
  }

  if ((uri.protocol !== 'mongodb:' && uri.protocol !== 'mongodb+srv:') || !uri.hostname) {
    throw new InventoryMongoGuardError(
      'Inventory test URI must use mongodb:// or mongodb+srv:// with a host.',
    );
  }

  let uriDatabaseName: string;
  try {
    uriDatabaseName = decodeURIComponent(uri.pathname.replace(/^\//, ''));
  } catch {
    throw new InventoryMongoGuardError('Inventory test URI database path is invalid.');
  }

  if (uriDatabaseName !== databaseName || !inventoryTestDatabasePattern.test(uriDatabaseName)) {
    throw new InventoryMongoGuardError('Inventory test URI must target AUTH_TEST_DATABASE exactly.');
  }

  return { uri: uriValue, databaseName, replicaSetName: expectedReplicaSetName };
}

export async function assertInventoryMongoConnection(
  connection: InventoryMongoConnection,
  target: InventoryMongoTarget,
): Promise<void> {
  if (connection.name !== target.databaseName || !inventoryTestDatabasePattern.test(connection.name)) {
    throw new InventoryMongoGuardError(
      'Connected inventory test database does not match AUTH_TEST_DATABASE.',
    );
  }

  const database = connection.db;
  if (!database) throw new InventoryMongoGuardError('Inventory test database connection is unavailable.');

  let hello: InventoryMongoHello;
  try {
    hello = await database.admin().command({ hello: 1 });
  } catch {
    throw new InventoryMongoGuardError('Cannot verify inventory test replica-set topology.');
  }

  if (hello.setName !== target.replicaSetName) {
    throw new InventoryMongoGuardError('Inventory tests require the configured rs0 replica set.');
  }
  if (hello.isWritablePrimary !== true) {
    throw new InventoryMongoGuardError('Inventory tests require a writable rs0 primary.');
  }
}

const mongooseConnector: InventoryMongoConnector = async (uri) => {
  if (mongoose.connection.readyState !== 1) await mongoose.connect(uri);
  return mongoose.connection as Connection;
};

export async function withInventoryTestMongo<T>(
  operation: (connection: InventoryMongoConnection) => Promise<T>,
  options: {
    env?: NodeJS.ProcessEnv;
    connect?: InventoryMongoConnector;
  } = {},
): Promise<T> {
  const target = resolveInventoryMongoTarget(options.env);
  const usesMongoose = options.connect === undefined;
  const connection = await (options.connect ?? mongooseConnector)(target.uri);
  try {
    await assertInventoryMongoConnection(connection, target);
  } catch (error) {
    if (usesMongoose) await mongoose.disconnect();
    throw error;
  }
  return operation(connection);
}

export async function connectInventoryTestMongo(env: NodeJS.ProcessEnv = process.env): Promise<Connection> {
  let connected: InventoryMongoConnection | undefined;
  await withInventoryTestMongo(
    async (connection) => {
      connected = connection;
    },
    { env },
  );
  if (!connected)
    throw new InventoryMongoGuardError('Inventory test MongoDB connection was not established.');
  return connected as Connection;
}

export async function dropInventoryTestDatabase(): Promise<void> {
  const target = resolveInventoryMongoTarget();
  const connection = mongoose.connection as Connection;
  await assertInventoryMongoConnection(connection, target);
  if (!connection.db)
    throw new InventoryMongoGuardError('Inventory test database connection is unavailable.');
  await connection.db.dropDatabase();
}

export async function clearInventoryTestMongo(): Promise<void> {
  const target = resolveInventoryMongoTarget();
  const connection = await mongooseConnector(target.uri);
  try {
    await assertInventoryMongoConnection(connection, target);
    if (!connection.db)
      throw new InventoryMongoGuardError('Inventory test database connection is unavailable.');
    await dropInventoryTestDatabase();
  } finally {
    await mongoose.disconnect();
  }
}
