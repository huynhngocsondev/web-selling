import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { config } from '../../src/config.ts';
import { initializeAuthIndexes } from '../../src/auth/readiness.ts';
import { bootstrapInitialAdmin } from '../../src/auth/bootstrap-service.ts';

const email = process.env.AUTH_SMOKE_ADMIN_EMAIL;
const password = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
if (!email || !password) {
  throw new Error('Set AUTH_SMOKE_ADMIN_EMAIL and AUTH_SMOKE_ADMIN_PASSWORD for the isolated test fixture.');
}

await mongoose.connect(config.mongoUri);
try {
  assert.ok(mongoose.connection.name.startsWith('webselling_auth_'));
  assert.ok(mongoose.connection.name.endsWith('_test'));
  assert.equal(await initializeAuthIndexes(), true);
  assert.equal(
    await bootstrapInitialAdmin({
      email,
      displayName: 'ADMIN kiểm thử giao diện',
      password,
    }),
    'created',
  );
  console.log('Isolated ADMIN fixture created.');
} finally {
  await mongoose.disconnect();
}
