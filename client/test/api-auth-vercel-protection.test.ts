import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthApiError, getCurrentAccount } from '../src/api.ts';
import { VERCEL_PROTECTION_MESSAGE } from '../src/api-response.ts';

test('auth API reports Vercel Deployment Protection instead of a generic backend error', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('<!doctype html><title>Login – Vercel</title><p>Vercel Authentication</p>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })) as typeof fetch;

  try {
    await assert.rejects(
      getCurrentAccount(),
      (error: unknown) =>
        error instanceof AuthApiError &&
        error.code === 'VERCEL_PROTECTION' &&
        error.message === VERCEL_PROTECTION_MESSAGE,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
