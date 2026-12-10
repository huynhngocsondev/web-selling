import assert from 'node:assert/strict';
import test from 'node:test';
import {
  beginGuestHistorySync,
  getPendingGuestHistoryForCustomer,
  getActiveGuestHistory,
  recordGuestView,
} from '../src/recently-viewed/guest-history.ts';
import { acknowledgeGuestHistoryIfCurrent } from '../src/recently-viewed/recent-history-sync.ts';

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

const customerA = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const customerB = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const productA = '000000000000000000000001';
const productB = '000000000000000000000002';
const now = new Date('2026-11-13T12:00:00.000Z');

function success(snapshot: NonNullable<ReturnType<typeof beginGuestHistorySync>>) {
  return {
    items: [],
    version: 1,
    syncAttemptId: snapshot.syncAttemptId,
    targetCustomerId: snapshot.targetCustomerId,
  };
}

test('only matching attempt, server target, and original login generation acknowledge a snapshot', () => {
  const storage = new MemoryStorage();
  recordGuestView(storage, productA, now, now);
  const snapshot = beginGuestHistorySync(storage, customerA, now)!;
  const captured = { status: 'signed-in' as const, customerId: customerA, generation: 4 };

  assert.equal(
    acknowledgeGuestHistoryIfCurrent(
      storage,
      snapshot,
      { ...success(snapshot), syncAttemptId: 'other-attempt-0001' },
      captured,
      captured,
    ),
    false,
  );
  assert.equal(
    acknowledgeGuestHistoryIfCurrent(
      storage,
      snapshot,
      { ...success(snapshot), targetCustomerId: customerB },
      captured,
      captured,
    ),
    false,
  );
  assert.equal(getPendingGuestHistoryForCustomer(storage, customerA)?.syncAttemptId, snapshot.syncAttemptId);

  const switchedToB = { status: 'signed-in' as const, customerId: customerB, generation: 5 };
  assert.equal(
    acknowledgeGuestHistoryIfCurrent(storage, snapshot, success(snapshot), captured, switchedToB),
    false,
  );
  const switchedBackToA = { status: 'signed-in' as const, customerId: customerA, generation: 6 };
  assert.equal(
    acknowledgeGuestHistoryIfCurrent(storage, snapshot, success(snapshot), captured, switchedBackToA),
    false,
  );
  assert.equal(getPendingGuestHistoryForCustomer(storage, customerA)?.syncAttemptId, snapshot.syncAttemptId);
});

test('acknowledging old snapshot preserves new guest views and allows a separate follow-up attempt', () => {
  const storage = new MemoryStorage();
  recordGuestView(storage, productA, now, now);
  const oldSnapshot = beginGuestHistorySync(storage, customerA, now)!;
  recordGuestView(storage, productB, new Date(now.getTime() + 1_000), new Date(now.getTime() + 1_000));
  const captured = { status: 'signed-in' as const, customerId: customerA, generation: 9 };

  assert.equal(
    acknowledgeGuestHistoryIfCurrent(storage, oldSnapshot, success(oldSnapshot), captured, captured),
    true,
  );
  assert.deepEqual(
    getActiveGuestHistory(storage, new Date(now.getTime() + 1_000)).map((item) => item.productId),
    [productB],
  );
  const followUp = beginGuestHistorySync(storage, customerA, new Date(now.getTime() + 1_000));
  assert.ok(followUp);
  assert.notEqual(followUp?.syncAttemptId, oldSnapshot.syncAttemptId);
  assert.deepEqual(
    followUp?.entries.map((item) => item.productId),
    [productB],
  );
});
