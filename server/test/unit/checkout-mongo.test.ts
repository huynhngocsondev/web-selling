import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCheckoutMongoConnection,
  CheckoutMongoGuardError,
  dropCheckoutTestDatabase,
  resolveCheckoutMongoTarget,
  withCheckoutTestMongo,
  type CheckoutMongoConnection,
} from '../helpers/checkout-mongo.js';

const databaseName = 'webselling_auth_checkout_unit_test';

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
    hello?: () => Promise<{ setName?: string; isWritablePrimary?: boolean }>;
    dropDatabase?: () => Promise<void>;
  } = {},
): CheckoutMongoConnection {
  return {
    name: options.name ?? databaseName,
    db: {
      admin: () => ({
        command:
          options.hello ??
          (async () => ({
            setName: options.setName ?? 'rs0',
            isWritablePrimary: options.isWritablePrimary ?? true,
          })),
      }),
      dropDatabase: options.dropDatabase ?? (async () => undefined),
    },
  };
}

test('checkout test target requires an exact disposable URI and checkout database name', () => {
  assert.throws(
    () => resolveCheckoutMongoTarget(env({ MONGODB_TEST_URI: undefined })),
    CheckoutMongoGuardError,
  );
  assert.throws(
    () => resolveCheckoutMongoTarget(env({ AUTH_TEST_DATABASE: undefined })),
    CheckoutMongoGuardError,
  );
  assert.throws(
    () => resolveCheckoutMongoTarget(env({ AUTH_TEST_DATABASE: 'webselling_auth_inventory_unit_test' })),
    CheckoutMongoGuardError,
  );
  assert.throws(
    () => resolveCheckoutMongoTarget(env({ AUTH_TEST_DATABASE: 'webselling_auth_checkout_other_test' })),
    /URI must target AUTH_TEST_DATABASE exactly/,
  );
  assert.throws(
    () => resolveCheckoutMongoTarget(env({ AUTH_TEST_DATABASE: 'furniture_dev' })),
    CheckoutMongoGuardError,
  );
  const tooLongName = `webselling_auth_checkout_${'x'.repeat(50)}_test`;
  assert.throws(
    () =>
      resolveCheckoutMongoTarget(
        env({
          AUTH_TEST_DATABASE: tooLongName,
          MONGODB_TEST_URI: `mongodb://localhost:27017/${tooLongName}?replicaSet=rs0`,
        }),
      ),
    CheckoutMongoGuardError,
  );
});

test('invalid checkout test target fails before connection or fixture callback', async () => {
  let connects = 0;
  let fixtureWrites = 0;
  await assert.rejects(
    withCheckoutTestMongo(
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
    CheckoutMongoGuardError,
  );
  assert.equal(connects, 0);
  assert.equal(fixtureWrites, 0);
});

test('connected database name must match the validated checkout test target', async () => {
  const target = resolveCheckoutMongoTarget(env());
  await assert.rejects(
    assertCheckoutMongoConnection(connection({ name: 'furniture_dev' }), target),
    CheckoutMongoGuardError,
  );
});

test('failed hello, standalone topology, wrong replica set, and non-primary reject before callback', async () => {
  const badConnections = [
    connection({
      hello: async () => {
        throw new Error('unavailable');
      },
    }),
    connection({ hello: async () => ({ isWritablePrimary: true }) }),
    connection({ setName: 'other-rs' }),
    connection({ isWritablePrimary: false }),
  ];

  for (const badConnection of badConnections) {
    let callbackInvoked = false;
    await assert.rejects(
      withCheckoutTestMongo(
        async () => {
          callbackInvoked = true;
        },
        {
          env: env(),
          connect: async () => badConnection,
        },
      ),
      CheckoutMongoGuardError,
    );
    assert.equal(callbackInvoked, false);
  }
});

test('guarded cleanup rejects wrong database and topology before drop', async () => {
  const target = resolveCheckoutMongoTarget(env());
  let drops = 0;
  const drop = async () => {
    drops += 1;
  };

  await assert.rejects(
    dropCheckoutTestDatabase(connection({ name: 'furniture_dev', dropDatabase: drop }), target),
    CheckoutMongoGuardError,
  );
  await assert.rejects(
    dropCheckoutTestDatabase(connection({ isWritablePrimary: false, dropDatabase: drop }), target),
    CheckoutMongoGuardError,
  );
  assert.equal(drops, 0);

  await dropCheckoutTestDatabase(connection({ dropDatabase: drop }), target);
  assert.equal(drops, 1);
});
