import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import Payment from '../../src/models/Payment.js';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import PaymentReconciliation from '../../src/models/PaymentReconciliation.js';
import RefundCase from '../../src/models/RefundCase.js';
import {
  getOrderReadiness,
  initializeOrderReadiness,
  resetOrderReadinessForTests,
} from '../../src/orders/readiness.js';
import { dropCheckoutTestDatabase, withCheckoutTestMongo } from '../helpers/checkout-mongo.js';

test('payment model indexes enforce order, attempt, source receipt and manual-event uniqueness without TTL', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      await Promise.all([Payment.init(), PaymentAttempt.init(), PaymentEvent.init(), PaymentReconciliation.init(), RefundCase.init()]);
      const [payment, attempt, event, reconciliation, refund] = await Promise.all([
        Payment.collection.listIndexes().toArray(),
        PaymentAttempt.collection.listIndexes().toArray(),
        PaymentEvent.collection.listIndexes().toArray(),
        PaymentReconciliation.collection.listIndexes().toArray(),
        RefundCase.collection.listIndexes().toArray(),
      ]);
      assert.ok(payment.some((index) => index.unique && index.key.orderId === 1));
      assert.ok(attempt.some((index) => index.unique && index.key.paymentId === 1 && index.key.idempotencyKey === 1));
      assert.ok(event.some((index) => index.unique && index.key.provider === 1 && index.key.providerAccountScope === 1 && index.key.providerTransactionId === 1));
      assert.ok(event.some((index) => index.unique && index.key.refundCaseId === 1 && index.key.idempotencyKey === 1));
      assert.ok(event.some((index) => index.unique && index.key.refundCaseId === 1 && index.key.bankReference === 1));
      assert.ok([...payment, ...attempt, ...event, ...reconciliation, ...refund].every((index) => !('expireAfterSeconds' in index)));
    } finally {
      try { await dropCheckoutTestDatabase(connection, target); } finally { await mongoose.disconnect(); }
    }
  });
});

test('an unindexed/unready payment model fails shared order-write readiness closed', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    const paymentModel = Payment as unknown as { init: () => Promise<unknown> };
    const originalInit = paymentModel.init;
    try {
      resetOrderReadinessForTests();
      paymentModel.init = async () => { throw new Error('TEST_ONLY payment index creation failure'); };
      await initializeOrderReadiness();
      assert.equal(getOrderReadiness().indexesReady, false);
    } finally {
      paymentModel.init = originalInit;
      resetOrderReadinessForTests();
      try { await dropCheckoutTestDatabase(connection, target); } finally { await mongoose.disconnect(); }
    }
  });
});
