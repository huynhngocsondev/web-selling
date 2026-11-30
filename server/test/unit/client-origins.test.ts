import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveClientOrigins } from '../../src/config.js';

test('CLIENT_ORIGIN accepts several explicit HTTPS origins and keeps the first as primary', () => {
  const result = resolveClientOrigins(
    'https://web-selling.vercel.app, https://web-selling-git-main.vercel.app',
    {},
  );

  assert.deepEqual(result, {
    primary: 'https://web-selling.vercel.app',
    allowed: ['https://web-selling.vercel.app', 'https://web-selling-git-main.vercel.app'],
    cookieSecure: true,
  });
});

test('local development keeps insecure cookies even when listing multiple localhost origins', () => {
  const result = resolveClientOrigins('http://localhost:5173, http://127.0.0.1:5173', {});

  assert.deepEqual(result.allowed, ['http://localhost:5173', 'http://127.0.0.1:5173']);
  assert.equal(result.cookieSecure, false);
});

test('Vercel deployment URLs are added and deduplicated only on Vercel', () => {
  const result = resolveClientOrigins('https://web-selling.vercel.app', {
    VERCEL: '1',
    VERCEL_URL: 'web-selling-git-abc.vercel.app',
    VERCEL_BRANCH_URL: 'https://web-selling-git-abc.vercel.app',
    VERCEL_PROJECT_PRODUCTION_URL: 'web-selling.vercel.app',
  });

  assert.deepEqual(result.allowed, [
    'https://web-selling.vercel.app',
    'https://web-selling-git-abc.vercel.app',
  ]);
  assert.equal(result.cookieSecure, true);
});

test('cookie security follows the primary configured origin, not merely any listed origin', () => {
  assert.equal(
    resolveClientOrigins('http://localhost:5173,https://web-selling.vercel.app', {}).cookieSecure,
    false,
  );
  assert.equal(
    resolveClientOrigins('https://web-selling.vercel.app,http://localhost:5173', {}).cookieSecure,
    true,
  );
  assert.equal(
    resolveClientOrigins(undefined, { VERCEL: '1', VERCEL_URL: 'preview.vercel.app' }).cookieSecure,
    true,
  );
});

test('Vercel-provided URLs are ignored outside Vercel and invalid entries never widen the allowlist', () => {
  assert.deepEqual(
    resolveClientOrigins('http://localhost:5173', { VERCEL_URL: 'preview.example.vercel.app' }).allowed,
    ['http://localhost:5173'],
  );
  assert.deepEqual(
    resolveClientOrigins(undefined, { VERCEL: '1', VERCEL_URL: 'http://preview.example.vercel.app' }).allowed,
    [],
  );
  assert.throws(
    () => resolveClientOrigins('http://localhost:5173,https://untrusted.example.com/path', {}),
    /CLIENT_ORIGIN/,
  );
});
