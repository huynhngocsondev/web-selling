import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { connectWithRetry } from '../../src/database-retry.js';
import { startDatabaseConnection } from '../../src/database.js';

test('database startup retries with capped exponential delay until MongoDB connects', async () => {
  let attempts = 0;
  const delays: number[] = [];
  const retryNotices: Array<[number, number]> = [];

  const connected = await connectWithRetry(
    async () => {
      attempts += 1;
      return attempts === 4;
    },
    {
      initialDelayMs: 100,
      maxDelayMs: 250,
      sleep: async (delayMs) => {
        delays.push(delayMs);
      },
      onRetry: (attempt, delayMs) => retryNotices.push([attempt, delayMs]),
    },
  );

  assert.equal(connected, true);
  assert.equal(attempts, 4);
  assert.deepEqual(delays, [100, 200, 250]);
  assert.deepEqual(retryNotices, [
    [1, 100],
    [2, 200],
    [3, 250],
  ]);
});

test('database startup retry stops when shutdown aborts the wait', async () => {
  const controller = new AbortController();
  let attempts = 0;
  const delays: number[] = [];

  const connected = await connectWithRetry(
    async () => {
      attempts += 1;
      return false;
    },
    {
      signal: controller.signal,
      initialDelayMs: 100,
      sleep: async (delayMs) => {
        delays.push(delayMs);
        controller.abort();
      },
    },
  );

  assert.equal(connected, false);
  assert.equal(attempts, 1);
  assert.deepEqual(delays, [100]);
});

test('database startup does not connect after shutdown has already begun', async () => {
  const controller = new AbortController();
  controller.abort();
  let attempts = 0;

  const connected = await connectWithRetry(
    async () => {
      attempts += 1;
      return true;
    },
    { signal: controller.signal },
  );

  assert.equal(connected, false);
  assert.equal(attempts, 0);
});

test('a failed initial Mongoose connection can be attempted again', async (context) => {
  const originalConnect = mongoose.connect;
  let attempts = 0;
  mongoose.connect = (async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('simulated MongoDB unavailable');
    return mongoose;
  }) as unknown as typeof mongoose.connect;
  context.after(() => {
    mongoose.connect = originalConnect;
  });

  assert.equal(await startDatabaseConnection(), false);
  assert.equal(await startDatabaseConnection(), true);
  assert.equal(attempts, 2);
});
