import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import mongoose from 'mongoose';
import { closeDatabaseConnection } from '../../src/database.js';
import {
  InventoryMongoGuardError,
  withInventoryTestMongo,
  type InventoryMongoConnection,
} from '../helpers/inventory-mongo.js';

const expectedDatabase = 'webselling_auth_inventory_guard_test';
const validEnv = (): NodeJS.ProcessEnv => ({
  MONGODB_TEST_URI: `mongodb://127.0.0.1:27017/${expectedDatabase}?replicaSet=rs0`,
  AUTH_TEST_DATABASE: expectedDatabase,
});

function fakeConnection(
  name = expectedDatabase,
  hello: { setName?: string; isWritablePrimary?: boolean } = { setName: 'rs0', isWritablePrimary: true },
  onDrop: () => void = () => undefined,
): InventoryMongoConnection {
  return {
    name,
    db: {
      admin: () => ({ command: async () => hello }),
      dropDatabase: async () => {
        onDrop();
        return undefined;
      },
    },
  };
}

async function assertRejectedBeforeOperations(input: {
  env?: NodeJS.ProcessEnv;
  connectionName?: string;
  hello?: { setName?: string; isWritablePrimary?: boolean };
  expectConnect?: boolean;
}) {
  const calls = { connect: 0, seed: 0, write: 0, drop: 0, cleanup: 0 };

  await assert.rejects(
    withInventoryTestMongo(
      async (connection) => {
        calls.seed += 1;
        calls.write += 1;
        await connection.db?.dropDatabase();
        calls.drop += 1;
        calls.cleanup += 1;
      },
      {
        env: input.env ?? validEnv(),
        connect: async () => {
          calls.connect += 1;
          return fakeConnection(input.connectionName, input.hello, () => {
            calls.drop += 1;
          });
        },
      },
    ),
    InventoryMongoGuardError,
  );

  assert.equal(calls.seed, 0);
  assert.equal(calls.write, 0);
  assert.equal(calls.drop, 0);
  assert.equal(calls.cleanup, 0);
  if (input.expectConnect === false) assert.equal(calls.connect, 0);
  else assert.equal(calls.connect, 1);
}

test('inventory guard rejects a URI whose database differs from AUTH_TEST_DATABASE before connecting or operating', async () => {
  await assertRejectedBeforeOperations({
    env: {
      MONGODB_TEST_URI: 'mongodb://127.0.0.1:27017/webselling_auth_inventory_other_test?replicaSet=rs0',
      AUTH_TEST_DATABASE: expectedDatabase,
    },
    expectConnect: false,
  });
});

test('inventory guard rejects a connected database name mismatch before operations', async () => {
  await assertRejectedBeforeOperations({ connectionName: 'webselling_auth_inventory_other_test' });
});

test('inventory guard rejects standalone topology before operations', async () => {
  await assertRejectedBeforeOperations({ hello: { isWritablePrimary: true } });
});

test('inventory guard rejects a replica set other than rs0 before operations', async () => {
  await assertRejectedBeforeOperations({ hello: { setName: 'other', isWritablePrimary: true } });
});

test('inventory guard rejects a non-writable rs0 member before operations', async () => {
  await assertRejectedBeforeOperations({ hello: { setName: 'rs0', isWritablePrimary: false } });
});

test('inventory guard permits the exact test database on a writable rs0 primary', async () => {
  const calls = { connect: 0, seed: 0 };
  await withInventoryTestMongo(
    async () => {
      calls.seed += 1;
      return undefined;
    },
    {
      env: validEnv(),
      connect: async () => {
        calls.connect += 1;
        return fakeConnection();
      },
    },
  );
  assert.deepEqual(calls, { connect: 1, seed: 1 });
});

test('application database shutdown disconnects but never drops a database', async () => {
  const disconnect = mock.method(mongoose, 'disconnect', async () => mongoose);
  const dropDatabase = mock.method(mongoose.connection, 'dropDatabase', async () => undefined);
  try {
    await closeDatabaseConnection();
    assert.equal(disconnect.mock.callCount(), 1);
    assert.equal(dropDatabase.mock.callCount(), 0);
  } finally {
    mock.restoreAll();
  }
});
