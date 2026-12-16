import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveClientOrigins } from '../../src/config.js';

test('only trusted deployment hostnames add HTTPS origins and cookies stay secure', () => {
  const env = {
    VERCEL_URL: 'preview.example.org',
    VERCEL_BRANCH_URL: 'shop.example.org',
    VERCEL_PROJECT_PRODUCTION_URL: 'untrusted.example.org/path',
  };
  assert.deepEqual(resolveClientOrigins(undefined, env).allowed, []);
  const result = resolveClientOrigins('https://shop.example.org', { ...env, VERCEL: '1' });
  assert.deepEqual(result.allowed, ['https://shop.example.org', 'https://preview.example.org']);
  assert.equal(result.cookieSecure, true);
  assert.equal(resolveClientOrigins(undefined, { VERCEL: '1' }).cookieSecure, true);
});

test('CLIENT_ORIGIN accepts several explicit HTTPS origins and keeps the first as primary', () => {
  const result = resolveClientOrigins('https://shop.example.com, https://preview.example.com');

  assert.deepEqual(result, {
    primary: 'https://shop.example.com',
    allowed: ['https://shop.example.com', 'https://preview.example.com'],
    cookieSecure: true,
  });
});

test('local development keeps insecure cookies even when listing multiple localhost origins', () => {
  const result = resolveClientOrigins('http://localhost:5173, http://127.0.0.1:5173');

  assert.deepEqual(result.allowed, ['http://localhost:5173', 'http://127.0.0.1:5173']);
  assert.equal(result.cookieSecure, false);
});

test('cookie security follows the primary configured origin, not merely any listed origin', () => {
  assert.equal(resolveClientOrigins('http://localhost:5173,https://shop.example.com').cookieSecure, false);
  assert.equal(resolveClientOrigins('https://shop.example.com,http://localhost:5173').cookieSecure, true);
  assert.equal(resolveClientOrigins(undefined).cookieSecure, false);
});

test('invalid entries never widen the allowlist', () => {
  assert.throws(
    () => resolveClientOrigins('http://localhost:5173,https://untrusted.example.com/path'),
    /CLIENT_ORIGIN/,
  );
});
