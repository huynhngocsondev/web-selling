import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('cart route initializes readiness inside the request before checking state', () => {
  const source = readFileSync(new URL('../../src/routes/cart.ts', import.meta.url), 'utf8');
  const start = source.indexOf('const requireCartReady');
  const end = source.indexOf('function sendGuestCartFailure');
  assert.ok(start >= 0 && end > start, 'cart route guard not found');

  const guard = source.slice(start, end);
  assert.match(guard, /ensureCartReadiness\(\)/);
  assert.ok(
    guard.indexOf('ensureCartReadiness()') < guard.indexOf('cartWriteUnavailable(true)'),
    'readiness must be initialized before the synchronous state check',
  );
});
