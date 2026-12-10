import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import Payment from '../../src/models/Payment.js';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import PaymentReconciliation from '../../src/models/PaymentReconciliation.js';
import RefundCase from '../../src/models/RefundCase.js';
import CustomerReturnRequest from '../../src/models/CustomerReturnRequest.js';
import ReturnEvidence from '../../src/models/ReturnEvidence.js';
import ReturnRefundObligation from '../../src/models/ReturnRefundObligation.js';
import {
  getOrderReadiness,
  initializeOrderReadiness,
  resetOrderReadinessForTests,
} from '../../src/orders/readiness.js';
import { dropCheckoutTestDatabase, withCheckoutTestMongo } from '../helpers/checkout-mongo.js';

test('payment model indexes enforce order, attempt, source receipt and manual-event uniqueness without TTL', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      await Promise.all([
        Payment.init(),
        PaymentAttempt.init(),
        PaymentEvent.init(),
        PaymentReconciliation.init(),
        RefundCase.init(),
      ]);
      const [payment, attempt, event, reconciliation, refund] = await Promise.all([
        Payment.collection.listIndexes().toArray(),
        PaymentAttempt.collection.listIndexes().toArray(),
        PaymentEvent.collection.listIndexes().toArray(),
        PaymentReconciliation.collection.listIndexes().toArray(),
        RefundCase.collection.listIndexes().toArray(),
      ]);
      assert.ok(payment.some((index) => index.unique && index.key.orderId === 1));
      assert.ok(
        attempt.some((index) => index.unique && index.key.paymentId === 1 && index.key.idempotencyKey === 1),
      );
      assert.ok(
        attempt.some(
          (index) => index.unique && index.key.vnpTxnRef === 1 && index.name === 'uniq_vnpay_txn_ref',
        ),
      );
      assert.ok(
        event.some(
          (index) =>
            index.unique &&
            index.key.provider === 1 &&
            index.key.providerAccountScope === 1 &&
            index.key.providerTransactionId === 1,
        ),
      );
      assert.ok(
        event.some((index) => index.unique && index.key.refundCaseId === 1 && index.key.idempotencyKey === 1),
      );
      assert.ok(
        event.some((index) => index.unique && index.key.refundCaseId === 1 && index.key.bankReference === 1),
      );
      assert.ok(
        refund.some(
          (index) =>
            index.unique &&
            index.key.paymentId === 1 &&
            index.key.sourceIdempotencyKey === 1 &&
            index.name === 'uniq_refund_source_idempotency',
        ),
      );
      assert.ok(
        [...payment, ...attempt, ...event, ...reconciliation, ...refund].every(
          (index) => !('expireAfterSeconds' in index),
        ),
      );
      const now = new Date();
      const vnp = {
        paymentId: new mongoose.Types.ObjectId(),
        orderId: new mongoose.Types.ObjectId(),
        method: 'VNPAY',
        providerId: 'VNPAY',
        vnpTxnRef: 'TESTVNPAYUNIQUEREF',
        requestFingerprint: 'a'.repeat(64),
        status: 'READY_TO_SUBMIT',
        createdAt: now,
        expiresAt: new Date(now.getTime() + 60_000),
      };
      await PaymentAttempt.create({
        ...vnp,
        attemptId: 'TEST_VNP_UNIQUE_A',
        idempotencyKey: 'TEST_VNP_KEY_A',
      });
      await assert.rejects(
        PaymentAttempt.create({ ...vnp, attemptId: 'TEST_VNP_UNIQUE_B', idempotencyKey: 'TEST_VNP_KEY_B' }),
        (error: unknown) =>
          typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
      );
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('an unindexed/unready payment model fails shared order-write readiness closed', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    const paymentModel = Payment as unknown as { init: () => Promise<unknown> };
    const originalInit = paymentModel.init;
    try {
      resetOrderReadinessForTests();
      paymentModel.init = async () => {
        throw new Error('TEST_ONLY payment index creation failure');
      };
      await initializeOrderReadiness();
      assert.equal(getOrderReadiness().indexesReady, false);
    } finally {
      paymentModel.init = originalInit;
      resetOrderReadinessForTests();
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('only one active customer request per order and failed index readiness are enforced', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    const requestModel = CustomerReturnRequest as unknown as { init: () => Promise<unknown> };
    const originalInit = requestModel.init;
    try {
      await Promise.all([CustomerReturnRequest.init(), ReturnEvidence.init(), ReturnRefundObligation.init()]);
      const indexes = await CustomerReturnRequest.collection.listIndexes().toArray();
      const evidenceIndexes = await ReturnEvidence.collection.listIndexes().toArray();
      const obligationIndexes = await ReturnRefundObligation.collection.listIndexes().toArray();
      assert.ok(
        indexes.some((index) => index.name === 'uniq_active_customer_return_order' && index.unique === true),
        'active request order index must exist',
      );
      assert.ok(
        evidenceIndexes.some(
          (index) => index.name === 'uniq_return_evidence_storage_key' && index.unique === true,
        ),
      );
      assert.ok(
        obligationIndexes.some(
          (index) => index.name === 'uniq_return_refund_request' && index.unique === true,
        ),
      );
      assert.ok(
        [...indexes, ...evidenceIndexes, ...obligationIndexes].every(
          (index) => !('expireAfterSeconds' in index),
        ),
        'request and financial history must not expire',
      );
      const orderId = new mongoose.Types.ObjectId();
      const customerId = new mongoose.Types.ObjectId();
      const paymentId = new mongoose.Types.ObjectId();
      const line = {
        orderItemId: new mongoose.Types.ObjectId(),
        sku: 'TEST_ONLY-SKU',
        orderedQty: 1n,
        requestedQty: 1n,
        approvedQty: 0n,
        receivedQty: 0n,
        acceptedQty: 0n,
        unitPaidVnd: 100n,
        linePaidVnd: 100n,
        reason: 'DEFECTIVE_PRODUCT',
        description: 'TEST_ONLY',
      };
      const base = {
        orderId,
        customerId,
        paymentId,
        type: 'RETURN_DELIVERED',
        idempotencyKey: 'request-one',
        requestFingerprint: 'a'.repeat(64),
        lines: [line],
        status: 'SUBMITTED',
      };
      const first = await CustomerReturnRequest.create(base);
      await assert.rejects(
        CustomerReturnRequest.create({ ...base, idempotencyKey: 'request-two' }),
        (error: unknown) =>
          typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
      );
      await CustomerReturnRequest.updateOne({ _id: first._id }, { $set: { status: 'REJECTED' } });
      await CustomerReturnRequest.create({ ...base, idempotencyKey: 'request-two' });
      await assert.rejects(
        CustomerReturnRequest.create({ ...base, idempotencyKey: 'request-one', status: 'REJECTED' }),
        (error: unknown) =>
          typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
      );
      for (const status of ['SUBMITTED', 'REVIEWING', 'WAITING_RETURN', 'INSPECTING', 'REFUND_PENDING']) {
        const separateOrder = new mongoose.Types.ObjectId();
        await CustomerReturnRequest.create({
          ...base,
          orderId: separateOrder,
          status,
          idempotencyKey: `active-${status}`,
        });
        await assert.rejects(
          CustomerReturnRequest.create({
            ...base,
            orderId: separateOrder,
            status: 'SUBMITTED',
            idempotencyKey: `second-${status}`,
          }),
          (error: unknown) =>
            typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
        );
      }
      const raceOrderId = new mongoose.Types.ObjectId();
      const race = await Promise.allSettled(
        ['race-request-one', 'race-request-two'].map((idempotencyKey) =>
          CustomerReturnRequest.create({ ...base, orderId: raceOrderId, idempotencyKey }),
        ),
      );
      assert.equal(race.filter((result) => result.status === 'fulfilled').length, 1);
      assert.equal(
        await CustomerReturnRequest.countDocuments({ orderId: raceOrderId, status: 'SUBMITTED' }),
        1,
      );

      // Simulate pre-existing duplicate active rows in the guarded test DB only.
      await CustomerReturnRequest.collection.dropIndex('uniq_active_customer_return_order');
      const duplicateOrderId = new mongoose.Types.ObjectId();
      await CustomerReturnRequest.collection.insertMany([
        { orderId: duplicateOrderId, customerId, idempotencyKey: 'duplicate-one', status: 'SUBMITTED' },
        { orderId: duplicateOrderId, customerId, idempotencyKey: 'duplicate-two', status: 'REVIEWING' },
      ]);
      await assert.rejects(
        CustomerReturnRequest.createIndexes(),
        (error: unknown) =>
          typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
      );
      assert.equal(
        await CustomerReturnRequest.collection.countDocuments({ orderId: duplicateOrderId }),
        2,
        'readiness must not delete conflicting data',
      );
      resetOrderReadinessForTests();
      requestModel.init = () => CustomerReturnRequest.createIndexes();
      await initializeOrderReadiness();
      assert.equal(getOrderReadiness().indexesReady, false);
    } finally {
      requestModel.init = originalInit;
      resetOrderReadinessForTests();
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});
