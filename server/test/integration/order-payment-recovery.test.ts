import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import {
  claimPaymentEvent,
  finalizePaymentEvent,
  ingestVerifiedPaymentEvent,
} from '../../src/payments/payment-event-service.js';
import { runPaymentRecoveryBatch } from '../../src/payments/payment-recovery-worker.js';
import { dropCheckoutTestDatabase, withCheckoutTestMongo } from '../helpers/checkout-mongo.js';

test('concurrent receipt lease claims have one winner and a stale worker cannot finalize another claim', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const eventId = new mongoose.Types.ObjectId().toString();
      await PaymentEvent.collection.insertOne({
        _id: new mongoose.Types.ObjectId(eventId),
        eventKind: 'PROVIDER_STATUS',
        processingStatus: 'PENDING',
        processingLeaseOwner: null,
        processingLeaseUntil: null,
      });
      const now = new Date('2026-11-02T12:00:00.000Z');
      const claims = await Promise.all([
        claimPaymentEvent({
          eventId,
          workerId: 'worker-a',
          now,
          leaseUntil: new Date(now.getTime() + 30_000),
        }),
        claimPaymentEvent({
          eventId,
          workerId: 'worker-b',
          now,
          leaseUntil: new Date(now.getTime() + 30_000),
        }),
      ]);
      const winners = claims.filter((claim) => claim.status === 'CLAIMED');
      assert.equal(winners.length, 1, 'exactly one worker must obtain the unexpired lease');
      const winningWorker = winners[0]?.workerId;
      assert.ok(winningWorker === 'worker-a' || winningWorker === 'worker-b');
      const staleWorker = winningWorker === 'worker-a' ? 'worker-b' : 'worker-a';
      assert.deepEqual(await finalizePaymentEvent({ eventId, workerId: staleWorker, now }), {
        status: 'STALE_LEASE',
      });
      assert.deepEqual(await finalizePaymentEvent({ eventId, workerId: winningWorker!, now }), {
        status: 'FINALIZED',
      });
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('a stale lease owner cannot finalize an event after another worker claimed it', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const eventId = new mongoose.Types.ObjectId().toString();
      await PaymentEvent.collection.insertOne({
        _id: new mongoose.Types.ObjectId(eventId),
        eventKind: 'PROVIDER_STATUS',
        processingStatus: 'PROCESSING',
        processingLeaseOwner: 'worker-current',
        processingLeaseUntil: new Date('2026-11-02T12:01:00.000Z'),
      });
      const result = await finalizePaymentEvent({
        eventId,
        workerId: 'worker-stale',
        now: new Date('2026-11-02T12:00:30.000Z'),
      });
      assert.deepEqual(result, { status: 'STALE_LEASE' });
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('an event left PROCESSING by a stopped worker can be reclaimed after its lease expires', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const eventId = new mongoose.Types.ObjectId().toString();
      await PaymentEvent.collection.insertOne({
        _id: new mongoose.Types.ObjectId(eventId),
        eventKind: 'PROVIDER_STATUS',
        processingStatus: 'PROCESSING',
        processingLeaseOwner: 'stopped-worker',
        processingLeaseUntil: new Date('2026-11-02T11:59:00.000Z'),
        nextAttemptAt: null,
      });
      const now = new Date('2026-11-02T12:00:00.000Z');
      assert.deepEqual(
        await claimPaymentEvent({
          eventId,
          workerId: 'restarted-worker',
          now,
          leaseUntil: new Date(now.getTime() + 30_000),
        }),
        { status: 'CLAIMED', workerId: 'restarted-worker' },
      );
      assert.deepEqual(await finalizePaymentEvent({ eventId, workerId: 'stopped-worker', now }), {
        status: 'STALE_LEASE',
      });
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('authenticated provider event and actual receipt replays return the original durable event', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const event = {
        provider: 'TEST_ONLY_PROVIDER',
        providerAccountScope: 'TEST_ONLY_ACCOUNT',
        providerEventId: 'TEST_ONLY_DELIVERY_001',
        providerTransactionId: 'TEST_ONLY_TRANSACTION_001',
        eventKind: 'VERIFIED_RECEIPT',
        source: 'TEST_ONLY_FEED',
        amountVnd: 100n,
        currency: 'VND',
        receivedAt: new Date('2026-11-02T11:59:00.000Z'),
        notificationReceivedAt: new Date('2026-11-02T12:00:00.000Z'),
        verifiedAt: new Date('2026-11-02T12:00:01.000Z'),
        authenticated: true,
      } as const;
      const first = await ingestVerifiedPaymentEvent(event);
      assert.equal(first.status, 'CAPTURED');
      if (first.status !== 'CAPTURED') return;
      assert.equal(first.duplicate, false);

      const deliveryReplay = await ingestVerifiedPaymentEvent(event);
      assert.deepEqual(deliveryReplay, { status: 'CAPTURED', eventId: first.eventId, duplicate: true });
      await assert.rejects(ingestVerifiedPaymentEvent({ ...event, amountVnd: 101n }), {
        code: 'PAYMENT_EVENT_ID_REUSED',
      });

      const distinctDeliverySameReceipt = await ingestVerifiedPaymentEvent({
        ...event,
        providerEventId: 'TEST_ONLY_DELIVERY_002',
      });
      assert.deepEqual(distinctDeliverySameReceipt, {
        status: 'CAPTURED',
        eventId: first.eventId,
        duplicate: true,
      });
      assert.equal(await PaymentEvent.countDocuments({ eventKind: 'VERIFIED_RECEIPT' }), 1);
      await assert.rejects(
        ingestVerifiedPaymentEvent({
          ...event,
          providerEventId: 'TEST_ONLY_UNAUTHENTICATED_DELIVERY',
          providerTransactionId: 'TEST_ONLY_UNAUTHENTICATED_TRANSACTION',
          authenticated: false,
        }),
        { code: 'ORDER_INVALID_INPUT' },
      );
      assert.equal(await PaymentEvent.countDocuments({ eventKind: 'VERIFIED_RECEIPT' }), 1);
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('recovery batch runs its handler outside a transaction and finalizes the claimed event', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const [event] = await PaymentEvent.create([
        {
          eventKind: 'PROVIDER_STATUS',
          provider: 'TEST_ONLY_PROVIDER',
          providerAccountScope: 'TEST_ONLY_ACCOUNT',
          source: 'TEST_ONLY_RECOVERY',
        },
      ]);
      let processed = 0;
      const result = await runPaymentRecoveryBatch({
        workerId: 'TEST_ONLY_WORKER',
        now: new Date(),
        processor: async (claimedEvent) => {
          assert.equal(claimedEvent.$session(), null);
          assert.equal(String(claimedEvent._id), String(event._id));
          processed += 1;
          return { status: 'PROCESSED' };
        },
      });
      assert.deepEqual(result, { claimed: 1, processed: 1, retrying: 0, rejected: 0, lostLease: 0 });
      assert.equal(processed, 1);
      const persisted = await PaymentEvent.findById(event._id).lean().exec();
      assert.equal(persisted?.processingStatus, 'PROCESSED');
      assert.equal(persisted?.processingLeaseOwner, null);
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('two recovery batches racing for one event process it once through lease CAS', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const [event] = await PaymentEvent.create([
        {
          eventKind: 'PROVIDER_STATUS',
          provider: 'TEST_ONLY_PROVIDER',
          providerAccountScope: 'TEST_ONLY_ACCOUNT',
          source: 'TEST_ONLY_MULTI_WORKER',
          processingStatus: 'PENDING',
        },
      ]);
      let processed = 0;
      const processor = async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
        processed += 1;
        return { status: 'PROCESSED' as const };
      };
      const now = new Date();
      const results = await Promise.all([
        runPaymentRecoveryBatch({ workerId: 'TEST_ONLY_WORKER_A', now, processor }),
        runPaymentRecoveryBatch({ workerId: 'TEST_ONLY_WORKER_B', now, processor }),
      ]);
      assert.equal(
        results.reduce((sum, result) => sum + result.claimed, 0),
        1,
      );
      assert.equal(
        results.reduce((sum, result) => sum + result.processed, 0),
        1,
      );
      assert.equal(processed, 1);
      assert.equal((await PaymentEvent.findById(event._id).lean().exec())?.processingStatus, 'PROCESSED');
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('restarted recovery batch reclaims an expired PROCESSING event lease', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const now = new Date();
      const [event] = await PaymentEvent.create([
        {
          eventKind: 'PROVIDER_STATUS',
          provider: 'TEST_ONLY_PROVIDER',
          providerAccountScope: 'TEST_ONLY_ACCOUNT',
          source: 'TEST_ONLY_RESTART',
          processingStatus: 'PROCESSING',
          processingLeaseOwner: 'TEST_ONLY_STOPPED_WORKER',
          processingLeaseUntil: new Date(now.getTime() - 1),
          nextAttemptAt: null,
        },
      ]);
      let processed = 0;
      const result = await runPaymentRecoveryBatch({
        workerId: 'TEST_ONLY_RESTARTED_WORKER',
        now,
        processor: async () => {
          processed += 1;
          return { status: 'PROCESSED' };
        },
      });
      assert.deepEqual(result, { claimed: 1, processed: 1, retrying: 0, rejected: 0, lostLease: 0 });
      assert.equal(processed, 1);
      assert.equal((await PaymentEvent.findById(event._id).lean().exec())?.processingLeaseOwner, null);
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('temporary payment event handler failure is durably retried and later finalized once', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const now = new Date();
      const [event] = await PaymentEvent.create([
        {
          eventKind: 'PROVIDER_STATUS',
          provider: 'TEST_ONLY_PROVIDER',
          providerAccountScope: 'TEST_ONLY_ACCOUNT',
          source: 'TEST_ONLY_TRANSIENT_FAILURE',
          processingStatus: 'PENDING',
        },
      ]);
      let processed = 0;
      const failed = await runPaymentRecoveryBatch({
        workerId: 'TEST_ONLY_TRANSIENT_WORKER',
        now,
        processor: async () => {
          throw new Error('TEST_ONLY_TEMPORARY_HANDLER_FAILURE');
        },
      });
      assert.deepEqual(failed, { claimed: 1, processed: 0, retrying: 1, rejected: 0, lostLease: 0 });
      const retryRecord = await PaymentEvent.findById(event._id).lean().exec();
      assert.equal(retryRecord?.processingStatus, 'RETRY');
      assert.equal(retryRecord?.lastErrorCode, 'PAYMENT_EVENT_PROCESSING_FAILED');
      assert.ok(retryRecord?.nextAttemptAt instanceof Date);

      const recovered = await runPaymentRecoveryBatch({
        workerId: 'TEST_ONLY_TRANSIENT_WORKER_RESTARTED',
        now: new Date(retryRecord.nextAttemptAt.getTime() + 1),
        processor: async () => {
          processed += 1;
          return { status: 'PROCESSED' };
        },
      });
      assert.deepEqual(recovered, { claimed: 1, processed: 1, retrying: 0, rejected: 0, lostLease: 0 });
      assert.equal(processed, 1);
      assert.equal((await PaymentEvent.findById(event._id).lean().exec())?.processingStatus, 'PROCESSED');
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('server startup runs payment recovery after order readiness and drains it before database shutdown without querying UNKNOWN', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    let child: ReturnType<typeof spawn> | null = null;
    try {
      const [event] = await PaymentEvent.create([
        {
          eventKind: 'PROVIDER_STATUS',
          provider: 'TEST_ONLY_NO_ADAPTER',
          providerAccountScope: 'TEST_ONLY_ACCOUNT',
          source: 'TEST_ONLY_STARTUP_RECOVERY',
          processingStatus: 'PENDING',
        },
      ]);
      const now = new Date();
      const attempt = await PaymentAttempt.create({
        paymentId: new mongoose.Types.ObjectId(),
        orderId: new mongoose.Types.ObjectId(),
        attemptId: 'TEST_ONLY_STARTUP_UNKNOWN',
        method: 'VNPAY',
        idempotencyKey: 'TEST_ONLY_STARTUP_UNKNOWN_KEY',
        requestFingerprint: 'b'.repeat(64),
        status: 'UNKNOWN',
        createdAt: now,
        expiresAt: new Date(now.getTime() + 60_000),
        nextStatusCheckAt: new Date(now.getTime() - 1),
      });

      const listener = createServer();
      await new Promise<void>((resolveListen, reject) => {
        listener.once('error', reject);
        listener.listen(0, '127.0.0.1', resolveListen);
      });
      const address = listener.address();
      assert.ok(address && typeof address !== 'string');
      const port = address.port;
      await new Promise<void>((resolveClose, reject) =>
        listener.close((error) => (error ? reject(error) : resolveClose())),
      );

      const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
      const childScript = `
        import mongoose from 'mongoose';
        import PaymentEvent from './src/models/PaymentEvent.js';
        await import('./src/index.ts');
        const deadline = Date.now() + 15000;
        let recovered = false;
        while (Date.now() < deadline) {
          const event = await PaymentEvent.findById(${JSON.stringify(String(event._id))}).lean().exec();
          if (event?.processingStatus === 'RETRY' && event.lastErrorCode === 'PAYMENT_EVENT_RETRY') { recovered = true; break; }
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        if (!recovered) throw new Error('Payment recovery worker did not process the durable TEST_ONLY event after readiness.');
        const attempt = await mongoose.model('PaymentAttempt').findById(${JSON.stringify(String(attempt._id))}).lean().exec();
        if (attempt?.status !== 'UNKNOWN') throw new Error('UNKNOWN changed without a verified provider query contract.');
        process.send?.({ type: 'recovered', eventStatus: 'RETRY', attemptStatus: attempt.status });
        process.emit('SIGTERM');
        const closeDeadline = Date.now() + 10000;
        while (mongoose.connection.readyState !== 0 && Date.now() < closeDeadline) await new Promise((resolve) => setTimeout(resolve, 25));
        if (mongoose.connection.readyState !== 0) throw new Error('Database did not close after recovery worker drained on shutdown.');
        process.send?.({ type: 'closed' });
      `;
      const childEnvironment = {
        ...process.env,
        MONGODB_URI: target.uri,
        PORT: String(port),
        CLIENT_ORIGIN: 'http://localhost:5174',
        NODE_ENV: 'test',
        SESSION_SECRET: 'TEST_ONLY_SESSION_SECRET_0123456789abcdef',
        SESSION_STORE_ENCRYPTION_KEY: 'TEST_ONLY_SESSION_STORE_KEY_0123456789abcd',
      };
      child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', childScript], {
        cwd: serverDirectory,
        env: childEnvironment,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      });
      let output = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        output += chunk.toString();
      });
      const messages: unknown[] = [];
      child.on('message', (message) => messages.push(message));
      const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolveExit) => {
        child?.once('exit', (code, signal) => resolveExit({ code, signal }));
      });
      const result = await Promise.race([
        exit,
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error(`Payment recovery startup probe timed out: ${output}`)),
            25_000,
          ).unref(),
        ),
      ]);
      assert.equal(result.code, 0, `server startup probe exited unexpectedly: ${output}`);
      assert.ok(
        messages.some(
          (message) =>
            typeof message === 'object' &&
            message !== null &&
            'type' in message &&
            message.type === 'recovered',
        ),
      );
      assert.ok(
        messages.some(
          (message) =>
            typeof message === 'object' && message !== null && 'type' in message && message.type === 'closed',
        ),
      );
      assert.match(output, /Order readiness ready/);
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('unknown payment attempts stay pending when no verified provider query handler exists', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const now = new Date();
      const attempt = await PaymentAttempt.create({
        paymentId: new mongoose.Types.ObjectId(),
        orderId: new mongoose.Types.ObjectId(),
        attemptId: 'TEST_ONLY_UNKNOWN_ATTEMPT',
        method: 'VNPAY',
        idempotencyKey: 'TEST_ONLY_UNKNOWN_IDEMPOTENCY',
        requestFingerprint: 'a'.repeat(64),
        status: 'UNKNOWN',
        createdAt: now,
        expiresAt: new Date(now.getTime() + 60_000),
        nextStatusCheckAt: new Date(now.getTime() - 1),
      });
      const result = await runPaymentRecoveryBatch({
        workerId: 'TEST_ONLY_WORKER',
        now,
        processor: async () => {
          throw new Error('No event should be processed as a provider query.');
        },
      });
      assert.deepEqual(result, { claimed: 0, processed: 0, retrying: 0, rejected: 0, lostLease: 0 });
      const persisted = await PaymentAttempt.findById(attempt._id).lean().exec();
      assert.equal(persisted?.status, 'UNKNOWN');
      assert.equal(persisted?.nextStatusCheckAt?.getTime(), now.getTime() - 1);
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});
