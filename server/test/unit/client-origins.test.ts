import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveClientOrigins } from '../../src/config.js';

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
