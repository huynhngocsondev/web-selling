import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCartMongoConnection,
  CartMongoGuardError,
  resolveCartMongoTarget,
  dropCartTestDatabase,
  withCartTestMongo,
  type CartMongoConnection,
  type CartMongoTarget,
} from '../helpers/cart-mongo.js';

const databaseName = 'webselling_auth_cart_unit_test';

function env(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    MONGODB_TEST_URI: `mongodb://localhost:27017/${databaseName}?replicaSet=rs0`,
    AUTH_TEST_DATABASE: databaseName,
    ...overrides,
  };
}

function connection(
  options: {
    name?: string;
    setName?: string;
    isWritablePrimary?: boolean;
    dropDatabase?: () => Promise<void>;
  } = {},
): CartMongoConnection {
  return {
    name: options.name ?? databaseName,
    db: {
      admin: () => ({
        command: async () => ({
          setName: options.setName ?? 'rs0',
          isWritablePrimary: options.isWritablePrimary ?? true,
        }),
      }),
      dropDatabase: options.dropDatabase ?? (async () => undefined),
    },
  };
}

test('cart test target requires a test URI and exact cart-specific database name', () => {
  assert.throws(() => resolveCartMongoTarget(env({ MONGODB_TEST_URI: undefined })), CartMongoGuardError);
  assert.throws(() => resolveCartMongoTarget(env({ AUTH_TEST_DATABASE: undefined })), CartMongoGuardError);
  assert.throws(
    () => resolveCartMongoTarget(env({ AUTH_TEST_DATABASE: 'webselling_auth_inventory_test' })),
    CartMongoGuardError,
  );
  assert.throws(
    () => resolveCartMongoTarget(env({ AUTH_TEST_DATABASE: 'webselling_auth_cart_other_test' })),
    /URI must target AUTH_TEST_DATABASE exactly/,
  );
});

test('cart test target rejects invalid URI and unsafe scheme/host', () => {
  assert.throws(() => resolveCartMongoTarget(env({ MONGODB_TEST_URI: 'not-a-uri' })), CartMongoGuardError);
  assert.throws(
    () => resolveCartMongoTarget(env({ MONGODB_TEST_URI: 'http://localhost/test' })),
    CartMongoGuardError,
  );
  assert.throws(
    () => resolveCartMongoTarget(env({ MONGODB_TEST_URI: 'mongodb:///cart_test' })),
    CartMongoGuardError,
  );
});

test('invalid cart test target fails before connector, fixture or cleanup callbacks', async () => {
  let connects = 0;
  let fixtureWrites = 0;
  await assert.rejects(
    withCartTestMongo(
      async () => {
        fixtureWrites += 1;
      },
      {
        env: env({ AUTH_TEST_DATABASE: 'furniture_dev' }),
        connect: async () => {
          connects += 1;
          return connection();
        },
      },
    ),
    CartMongoGuardError,
  );
  assert.equal(connects, 0);
  assert.equal(fixtureWrites, 0);
});

test('connected database name must equal the validated cart test target', async () => {
  const target = resolveCartMongoTarget(env());
  await assert.rejects(
    assertCartMongoConnection(connection({ name: 'furniture_dev' }), target),
    CartMongoGuardError,
  );
});

test('cart integration callback is not invoked for a wrong replica set or non-primary', async (context) => {
  const target = resolveCartMongoTarget(env());
  for (const badConnection of [
    connection({ setName: 'other-rs' }),
    connection({ isWritablePrimary: false }),
  ]) {
    let callbackInvoked = false;
    await assert.rejects(
      withCartTestMongo(
        async () => {
          callbackInvoked = true;
        },
        {
          env: env(),
          connect: async () => badConnection,
        },
      ),
      CartMongoGuardError,
    );
    assert.equal(callbackInvoked, false);
  }
  await context.test('the target itself is cart-specific and replica-set scoped', () => {
    assert.equal(target.databaseName, databaseName);
    assert.equal(target.replicaSetName, 'rs0');
  });
});

test('guarded cleanup never drops a mismatched or non-primary database', async () => {
  const target = resolveCartMongoTarget(env());
  let drops = 0;
  const drop = async () => {
    drops += 1;
  };

  await assert.rejects(
    dropCartTestDatabase(connection({ name: 'furniture_dev', dropDatabase: drop }), target),
    CartMongoGuardError,
  );
  await assert.rejects(
    dropCartTestDatabase(connection({ isWritablePrimary: false, dropDatabase: drop }), target),
    CartMongoGuardError,
  );
  assert.equal(drops, 0);

  await dropCartTestDatabase(connection({ dropDatabase: drop }), target);
  assert.equal(drops, 1);
});
