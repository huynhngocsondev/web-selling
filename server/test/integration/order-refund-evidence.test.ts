import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { config } from '../../src/config.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import RefundCase from '../../src/models/RefundCase.js';
import RefundEvidence from '../../src/models/RefundEvidence.js';
import { cleanupExpiredRefundEvidence } from '../../src/payments/refund-evidence-service.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  getCheckoutApiTestBaseUrl,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';

let admin: CheckoutTestSession;
let staff: CheckoutTestSession;
let customer: CheckoutTestSession;
let other: CheckoutTestSession;
let adminId = '';
let customerId = '';
let uploadDir = '';
let refundCaseId = '';
let orderId = '';
let evidenceId = '';

before(async () => {
  uploadDir = await mkdtemp(join(tmpdir(), 'webselling-refund-evidence-test-'));
  process.env.REFUND_EVIDENCE_UPLOAD_DIR = uploadDir;
  await startCheckoutApiTest();
  const [administrator, employee, buyer, stranger] = await Promise.all([
    createCheckoutUser('ADMIN'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
  ]);
  adminId = String(administrator._id);
  customerId = String(buyer._id);
  [admin, staff, customer, other] = await Promise.all([
    loginCheckoutUser(administrator.email),
    loginCheckoutUser(employee.email),
    loginCheckoutUser(buyer.email),
    loginCheckoutUser(stranger.email),
  ]);
  const shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
  const createdAt = new Date();
  const seeded = await seedTestOnlyOrder({
    customerId,
    orderCode: `REFUND-EVIDENCE-${new mongoose.Types.ObjectId()}`,
    idempotencyKey: `refund-evidence-${new mongoose.Types.ObjectId()}`,
    status: 'CANCELLED',
    reservationStatus: 'RELEASED',
    items: [
      {
        variantId: String(new mongoose.Types.ObjectId()),
        sku: 'TEST-REFUND-EVIDENCE',
        productName: 'TEST_ONLY',
        unitPriceVnd: 100n,
        quantity: 1n,
      },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY',
      localityId: shipping.localityId,
      catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 100n,
    baseFeeVnd: 0n,
    groupSurchargeVnd: 0n,
    now: createdAt,
  });
  orderId = seeded.orderId;
  const order = await Order.findById(orderId).lean().exec();
  assert.ok(order);
  const payment = await Payment.create({
    orderId,
    customerId,
    deadlinePolicyVersion: 'COD_V1',
    method: 'COD',
    status: 'PAID',
    amountDueVnd: 100n,
    verifiedReceivedAmountVnd: 100n,
    version: 0,
  });
  const refund = await RefundCase.create({
    orderId,
    paymentId: payment._id,
    receiptEventIds: [],
    targetAmountVnd: 100n,
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'PENDING_REVIEW',
    createdBy: administrator._id,
    eventIds: [],
    version: 0,
  });
  refundCaseId = String(refund._id);
});

after(async () => {
  await stopCheckoutApiTest();
  await rm(uploadDir, { recursive: true, force: true });
  delete process.env.REFUND_EVIDENCE_UPLOAD_DIR;
});

async function upload(path: string, session: CheckoutTestSession, image: Buffer, mime = 'image/png') {
  const form = new FormData();
  form.append('files', new Blob([image], { type: mime }), 'TEST_ONLY-receipt.png');
  return fetch(`${getCheckoutApiTestBaseUrl()}${path}`, {
    method: 'POST',
    headers: { Origin: config.clientOrigin, Cookie: session.cookie, 'X-CSRF-Token': session.csrfToken },
    body: form,
  });
}

test('ADMIN upload is private, attached atomically to refund ledger, and CUSTOMER owner alone can read committed evidence', async () => {
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fafafa' } })
    .png()
    .toBuffer();
  const path = `/api/admin/refunds/${refundCaseId}/evidence`;
  assert.equal((await upload(path, staff, png)).status, 403);
  assert.equal((await upload(path, { ...admin, csrfToken: '' }, png)).status, 403);
  const uploaded = await upload(path, admin, png);
  assert.equal(uploaded.status, 201, await uploaded.clone().text());
  const body = (await uploaded.json()) as { evidence: Array<{ id: string; contentType: string }> };
  assert.equal(body.evidence.length, 1);
  evidenceId = body.evidence[0]!.id;
  assert.equal(body.evidence[0]!.contentType, 'image/png');
  assert.ok(await RefundEvidence.exists({ _id: evidenceId, imageBytes: { $type: 'binData' } }));
  assert.equal(
    (await checkoutApiRequest(`/api/refund-evidence/${evidenceId}`, 'GET', undefined, customer)).status,
    404,
    'staged evidence is not public to its order customer',
  );
  assert.equal(
    (await checkoutApiRequest(`/api/refund-evidence/${evidenceId}`, 'GET', undefined, other)).status,
    404,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/refund-evidence/${evidenceId}`, 'GET', undefined, staff)).status,
    403,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/refund-evidence/${evidenceId}`, 'GET', undefined, admin)).status,
    200,
    'uploader ADMIN can preview staged evidence',
  );

  const refundPayload = {
    amountVnd: '100',
    refundMethod: 'CASH',
    evidenceIds: [evidenceId],
    refundNote: 'TEST_ONLY cash refund',
    actualTransferConfirmed: true,
    idempotencyKey: 'TEST-REFUND-CASH-EVIDENCE',
    expectedVersion: 0,
  };
  const result = await checkoutApiRequest(
    `/api/admin/refunds/${refundCaseId}/events`,
    'POST',
    refundPayload,
    admin,
  );
  assert.equal(result.status, 200, await result.clone().text());
  const resultBody = (await result.json()) as { refundCase: { cashVoucherCode: string } };
  assert.match(resultBody.refundCase.cashVoucherCode, /^PH-\d{8}-[A-F0-9]{12}$/);
  const replay = await checkoutApiRequest(
    `/api/admin/refunds/${refundCaseId}/events`,
    'POST',
    refundPayload,
    admin,
  );
  assert.equal(replay.status, 200, await replay.clone().text());
  const replayBody = (await replay.json()) as { refundCase: { cashVoucherCode: string } };
  assert.equal(
    replayBody.refundCase.cashVoucherCode,
    resultBody.refundCase.cashVoucherCode,
    'cash voucher stays stable on replay',
  );
  assert.equal(
    await PaymentEvent.countDocuments({ refundCaseId, eventKind: 'REFUND_TRANSFER_CONFIRMED' }),
    1,
  );
  const savedEvent = await RefundEvidence.findById(evidenceId).lean().exec();
  assert.equal(
    String(savedEvent?.paymentEventId),
    String((await RefundCase.findById(refundCaseId).lean().exec())?.eventIds[0]),
  );

  const downloaded = await fetch(
    `${getCheckoutApiTestBaseUrl()}/api/refund-evidence/${evidenceId}?download=1`,
    {
      headers: { Cookie: customer.cookie },
    },
  );
  assert.equal(downloaded.status, 200);
  assert.match(downloaded.headers.get('content-disposition') ?? '', /^attachment;/);
  assert.equal(downloaded.headers.get('cache-control'), 'private, no-store');
  assert.equal(
    (await checkoutApiRequest(`/api/refund-evidence/${evidenceId}`, 'GET', undefined, other)).status,
    404,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/refund-evidence/${evidenceId}`, 'GET', undefined, staff)).status,
    403,
  );
  assert.equal(String((await RefundCase.findById(refundCaseId).lean().exec())?.amountRefundedVnd), '100');
  assert.equal(await Order.countDocuments({ _id: orderId }), 1);
});

test('invalid refund image format and expired unattached evidence are rejected/cleaned without touching linked evidence', async () => {
  const path = `/api/admin/refunds/${refundCaseId}/evidence`;
  const invalid = await upload(path, admin, Buffer.from('not an image'));
  assert.equal(invalid.status, 400);
  const linkedBefore = await RefundEvidence.findById(evidenceId).lean().exec();
  assert.ok(linkedBefore?.paymentEventId);

  const staleKey = 'e'.repeat(64);
  const stale = await RefundEvidence.create({
    customerId,
    orderId,
    targetKind: 'CASE',
    targetId: refundCaseId,
    uploadedBy: adminId,
    storageKey: staleKey,
    storageState: 'READY',
    contentType: 'image/png',
    sizeBytes: 1,
    createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
    updatedAt: new Date(),
  });
  const { writeFile, stat } = await import('node:fs/promises');
  await writeFile(join(uploadDir, staleKey), Buffer.from([0]));
  await cleanupExpiredRefundEvidence(new Date());
  assert.equal(await RefundEvidence.exists({ _id: stale._id }), null);
  await assert.rejects(stat(join(uploadDir, staleKey)), { code: 'ENOENT' });
  assert.ok(await RefundEvidence.exists({ _id: evidenceId }), 'attached evidence is retained');
});
