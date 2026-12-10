import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import CustomerReturnRequest from '../../src/models/CustomerReturnRequest.js';
import ReturnEvidence from '../../src/models/ReturnEvidence.js';
import ReturnRefundObligation from '../../src/models/ReturnRefundObligation.js';

function requestInput() {
  return {
    orderId: new Types.ObjectId(),
    customerId: new Types.ObjectId(),
    paymentId: new Types.ObjectId(),
    type: 'RETURN_DELIVERED',
    status: 'SUBMITTED',
    idempotencyKey: 'request-test-001',
    requestFingerprint: 'a'.repeat(64),
    lines: [
      {
        orderItemId: new Types.ObjectId(),
        sku: 'TEST_ONLY-SKU',
        orderedQty: 3n,
        requestedQty: 3n,
        approvedQty: 2n,
        receivedQty: 2n,
        acceptedQty: 1n,
        unitPaidVnd: 100n,
        linePaidVnd: 299n,
        reason: 'DEFECTIVE_PRODUCT',
        description: 'Lỗi mẫu',
      },
    ],
  };
}

test('return request validates type, unique lines, quantities and required cancellation reason', async () => {
  const input = requestInput();
  await new CustomerReturnRequest(input).validate();
  await assert.rejects(new CustomerReturnRequest({ ...input, lines: [] }).validate());
  await assert.rejects(
    new CustomerReturnRequest({ ...input, lines: [input.lines[0], input.lines[0]] }).validate(),
  );
  await assert.rejects(
    new CustomerReturnRequest({ ...input, lines: [{ ...input.lines[0], acceptedQty: 3n }] }).validate(),
  );
  await assert.rejects(
    new CustomerReturnRequest({ ...input, lines: [{ ...input.lines[0], requestedQty: 0n }] }).validate(),
  );
  await assert.rejects(
    new CustomerReturnRequest({ ...input, lines: [{ ...input.lines[0], requestedQty: 4n }] }).validate(),
  );
  await assert.rejects(
    new CustomerReturnRequest({
      ...input,
      lines: [{ ...input.lines[0], reason: 'CHANGED_MIND' }],
    }).validate(),
  );
  await assert.rejects(
    new CustomerReturnRequest({
      ...input,
      type: 'CANCEL_PAID_BEFORE_SHIPPING',
      reason: '',
      lines: [],
    }).validate(),
  );
  await new CustomerReturnRequest({
    ...input,
    type: 'CANCEL_PAID_BEFORE_SHIPPING',
    reason: 'Không tiếp tục',
    lines: [],
  }).validate();
});

test('return evidence metadata rejects non-image type, invalid storage key and over-limit size', async () => {
  const input = {
    customerId: new Types.ObjectId(),
    storageKey: 'a'.repeat(64),
    contentType: 'image/png',
    sizeBytes: 1024,
  };
  await new ReturnEvidence(input).validate();
  await assert.rejects(new ReturnEvidence({ ...input, storageKey: '../photo' }).validate());
  await assert.rejects(new ReturnEvidence({ ...input, contentType: 'text/html' }).validate());
  await assert.rejects(new ReturnEvidence({ ...input, sizeBytes: 5 * 1024 * 1024 + 1 }).validate());
});

test('return refund obligation requires matching allocation and evidence before completion', async () => {
  const input = {
    requestId: new Types.ObjectId(),
    orderId: new Types.ObjectId(),
    paymentId: new Types.ObjectId(),
    targetAmountVnd: 250n,
    shippingAmountVnd: 50n,
    amountRefundedVnd: 0n,
    lines: [{ orderItemId: new Types.ObjectId(), quantity: 2n, amountVnd: 200n }],
  };
  await new ReturnRefundObligation(input).validate();
  await assert.rejects(new ReturnRefundObligation({ ...input, targetAmountVnd: 251n }).validate());
  await assert.rejects(
    new ReturnRefundObligation({ ...input, lines: [...input.lines, input.lines[0]] }).validate(),
  );
  await assert.rejects(
    new ReturnRefundObligation({ ...input, status: 'REFUNDED', amountRefundedVnd: 250n }).validate(),
  );
  await assert.rejects(
    new ReturnRefundObligation({
      ...input,
      status: 'PARTIALLY_REFUNDED',
      amountRefundedVnd: 100n,
    }).validate(),
  );
  await new ReturnRefundObligation({
    ...input,
    status: 'REFUNDED',
    amountRefundedVnd: 250n,
    refundEventIds: [new Types.ObjectId()],
    refundConfirmedBy: new Types.ObjectId(),
    refundedAt: new Date(),
  }).validate();
});
