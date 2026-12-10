import assert from 'node:assert/strict';
import test from 'node:test';
import {
  beginGuestHistorySync,
  clearGuestHistory,
  getActiveGuestHistory,
  getPendingGuestHistorySyncs,
  recordGuestView,
  removeGuestHistoryItem,
} from '../src/recently-viewed/guest-history.ts';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, String(value));
  }
}

const now = new Date('2026-11-13T12:00:00.000Z');
const productId = (number: number) => number.toString(16).padStart(24, '0');
const customerA = productId(100);
const customerB = productId(200);

test('guest history deduplicates, orders newest-first and prunes exact expiry boundary', () => {
  const storage = new MemoryStorage();
  assert.equal(recordGuestView(storage, productId(1), new Date(now.getTime() - 30 * 86_400_000), now), true);
  assert.equal(
    recordGuestView(storage, productId(2), new Date(now.getTime() - 30 * 86_400_000 - 1), now),
    true,
  );
  assert.equal(recordGuestView(storage, productId(1), now, now), true);
  assert.deepEqual(
    getActiveGuestHistory(storage, now).map((entry) => entry.productId),
    [productId(1)],
  );
});

test('guest history caps at 20 distinct products and moves revisited items to the front', () => {
  const storage = new MemoryStorage();
  for (let index = 0; index < 21; index += 1) {
    recordGuestView(storage, productId(index + 1), new Date(now.getTime() - index * 1_000), now);
  }
  recordGuestView(storage, productId(1), now, now);
  const result = getActiveGuestHistory(storage, now);
  assert.equal(result.length, 20);
  assert.equal(result[0]?.productId, productId(1));
  assert.equal(
    result.some((item) => item.productId === productId(21)),
    false,
  );
});

test('clear and remove affect active guest history but retain account-bound pending snapshots', () => {
  const storage = new MemoryStorage();
  recordGuestView(storage, productId(1), now, now);
  const pending = beginGuestHistorySync(storage, customerA, now);
  assert.ok(pending);
  recordGuestView(storage, productId(2), now, now);
  removeGuestHistoryItem(storage, productId(2), now);
  clearGuestHistory(storage, now);
  assert.equal(getActiveGuestHistory(storage, now).length, 0);
  assert.equal(getPendingGuestHistorySyncs(storage).length, 1);
  assert.equal(getPendingGuestHistorySyncs(storage)[0]?.syncAttemptId, pending?.syncAttemptId);
});

test('new guest views remain separate and account pending snapshots are private', () => {
  const storage = new MemoryStorage();
  recordGuestView(storage, productId(1), now, now);
  const snapshotA = beginGuestHistorySync(storage, customerA, now);
  assert.ok(snapshotA);
  recordGuestView(storage, productId(2), now, now);
  const snapshotB = beginGuestHistorySync(storage, customerB, now);
  assert.ok(snapshotB);
  assert.notEqual(snapshotA?.syncAttemptId, snapshotB?.syncAttemptId);
  assert.deepEqual(getActiveGuestHistory(storage, now), []);
  assert.deepEqual(
    getPendingGuestHistorySyncs(storage).map((item) => item.targetCustomerId),
    [customerA, customerB],
  );
});

test('storage failures are not reported as durable guest-history writes', () => {
  const failingStorage = new Proxy(new MemoryStorage(), {
    get(target, property, receiver) {
      if (property === 'setItem')
        return () => {
          throw new Error('quota');
        };
      return Reflect.get(target, property, receiver);
    },
  });
  assert.equal(recordGuestView(failingStorage, productId(1), now, now), false);
});
