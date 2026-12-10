import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import User from '../../src/models/User.js';
import { bootstrapInitialAdmin } from '../../src/auth/bootstrap-service.js';
import { clearTestMongo, connectTestMongo } from '../helpers/mongo.js';

test.before(async () => {
  await connectTestMongo();
  assert.equal(await initializeAuthIndexes(), true);
});

test.after(async () => {
  await clearTestMongo();
});

test('concurrent bootstrap creates one initial ADMIN and rerun never mutates credentials', async () => {
  const passwords = ['Bootstrap-secret-one-42', 'Bootstrap-secret-two-43'];
  const capturedOutput: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...values: unknown[]) => capturedOutput.push(values.map(String).join(' '));
  console.error = (...values: unknown[]) => capturedOutput.push(values.map(String).join(' '));

  let outcomes: string[];
  try {
    outcomes = await Promise.all([
      bootstrapInitialAdmin({
        email: 'first-admin@example.test',
        displayName: 'First Administrator',
        password: passwords[0],
      }),
      bootstrapInitialAdmin({
        email: 'second-admin@example.test',
        displayName: 'Second Administrator',
        password: passwords[1],
      }),
    ]);
    const firstAdmin = await User.findOne({ isInitialAdmin: true }).select('+passwordHash +authVersion');
    assert.ok(firstAdmin);
    const original = {
      id: String(firstAdmin._id),
      email: firstAdmin.email,
      displayName: firstAdmin.displayName,
      role: firstAdmin.role,
      passwordHash: firstAdmin.passwordHash,
    };
    assert.equal(
      await bootstrapInitialAdmin({
        email: 'replacement@example.test',
        displayName: 'Replacement Administrator',
        password: 'Never-replace-this-password',
      }),
      'already_bootstrapped',
    );
    const afterRerun = await User.findById(firstAdmin._id).select('+passwordHash +authVersion');
    assert.ok(afterRerun);
    assert.deepEqual(
      {
        id: String(afterRerun._id),
        email: afterRerun.email,
        displayName: afterRerun.displayName,
        role: afterRerun.role,
        passwordHash: afterRerun.passwordHash,
      },
      original,
    );
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }

  assert.deepEqual(outcomes!.sort(), ['already_bootstrapped', 'created']);
  assert.equal(await User.countDocuments({ isInitialAdmin: true }), 1);
  assert.equal(
    passwords.some((password) => capturedOutput.join('\n').includes(password)),
    false,
  );
  assert.equal(
    capturedOutput.some((line) => line.includes('passwordHash')),
    false,
  );
});
