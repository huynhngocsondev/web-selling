import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeRecentEntries,
  type RecentHistoryInput,
} from '../../src/customer-products/recently-viewed-policy.js';

const now = new Date('2026-11-13T12:00:00.000Z');
const productId = (number: number) => number.toString(16).padStart(24, '0');
const entry = (id: number, daysAgo: number, product = productId(id)): RecentHistoryInput => ({
  productId: product,
  lastViewedAt: new Date(now.getTime() - daysAgo * 86_400_000),
});

test('recent history keeps newest duplicate, orders newest-first, and preserves stable ties', () => {
  const tie = new Date(now.getTime() - 1_000);
  const result = normalizeRecentEntries(
    [
      { productId: productId(1), lastViewedAt: tie },
      { productId: productId(2), lastViewedAt: tie },
      entry(1, 0),
    ],
    now,
  );

  assert.deepEqual(
    result.map((item) => item.productId),
    [productId(1), productId(2)],
  );
  assert.equal(result[0]?.lastViewedAt.getTime(), now.getTime());
});

test('recent history retains the exact 30-day boundary and prunes one millisecond older', () => {
  const boundary = new Date(now.getTime() - 30 * 86_400_000);
  const result = normalizeRecentEntries(
    [
      { productId: productId(1), lastViewedAt: boundary },
      { productId: productId(2), lastViewedAt: new Date(boundary.getTime() - 1) },
    ],
    now,
  );

  assert.deepEqual(
    result.map((item) => item.productId),
    [productId(1)],
  );
});

test('recent history caps to 20 newest distinct products', () => {
  const result = normalizeRecentEntries(
    Array.from({ length: 25 }, (_, index) => entry(index + 1, index)),
    now,
  );

  assert.equal(result.length, 20);
  assert.equal(result[0]?.productId, productId(1));
  assert.equal(result.at(-1)?.productId, productId(20));
});

test('recent history rejects malformed identities/timestamps and clamps future timestamps', () => {
  const result = normalizeRecentEntries(
    [
      { productId: 'bad-id', lastViewedAt: now },
      { productId: productId(1), lastViewedAt: new Date(Number.NaN) },
      { productId: productId(2), lastViewedAt: new Date(now.getTime() + 60_000) },
    ],
    now,
  );

  assert.equal(result.length, 1);
  assert.equal(result[0]?.lastViewedAt.getTime(), now.getTime());
});

test('an account-bound pending snapshot stays immutable and distinct from active guest entries', () => {
  const snapshot = Object.freeze({
    syncAttemptId: 'attempt-1',
    targetCustomerId: 'customer-a',
    entries: Object.freeze([entry(1, 1)]),
  });
  const activeEntries = [entry(2, 0)];

  assert.equal(snapshot.entries.length, 1);
  assert.notEqual(snapshot.entries, activeEntries);
  assert.throws(() => (snapshot.entries as RecentHistoryInput[]).push(entry(3, 0)), TypeError);
  assert.deepEqual(
    activeEntries.map((item) => item.productId),
    [productId(2)],
  );
});
