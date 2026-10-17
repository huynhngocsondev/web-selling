import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, verifyPassword } from '../../src/auth/password.js';

test('hashPassword creates an Argon2id PHC hash and verifies Unicode passwords', async () => {
  const password = 'Mật khẩu thử nghiệm 🔐';
  const hash = await hashPassword(password);

  assert.match(hash, /^\$argon2id\$v=19\$/);
  assert.notEqual(hash, password);
  assert.equal(await verifyPassword(hash, password), true);
  assert.equal(await verifyPassword(hash, 'wrong password'), false);
});

test('hashPassword rejects oversized input instead of truncating it', async () => {
  await assert.rejects(hashPassword('x'.repeat(2049)), /password/i);
});
