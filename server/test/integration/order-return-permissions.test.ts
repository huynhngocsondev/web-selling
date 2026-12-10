import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import CustomerReturnRequest from '../../src/models/CustomerReturnRequest.js';
import ReturnRefundObligation from '../../src/models/ReturnRefundObligation.js';
import ReturnEvidence from '../../src/models/ReturnEvidence.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import {
  addCheckoutCartLine,
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  getCheckoutApiTestBaseUrl,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

let admin: CheckoutTestSession;
let staff: CheckoutTestSession;
let customer: CheckoutTestSession;
let other: CheckoutTestSession;
let customerId = '';
let orderId = '';
let lineId = '';
let version = 0;
let evidenceId = '';
let uploadDir = '';
before(async () => {
  uploadDir = await mkdtemp(join(tmpdir(), 'webselling-return-permission-test-'));
  process.env.RETURN_UPLOAD_DIR = uploadDir;
  await startCheckoutApiTest();
  const [a, s, c, o] = await Promise.all([
    createCheckoutUser('ADMIN'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
  ]);
  [admin, staff, customer, other] = await Promise.all([
    loginCheckoutUser(a.email),
    loginCheckoutUser(s.email),
    loginCheckoutUser(c.email),
    loginCheckoutUser(o.email),
  ]);
  customerId = String(c._id);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(a._id) });
  const variant = await createCheckoutVariant();
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        { shippingGroupId: shipping.shippingGroupId },
        admin,
      )
    ).status,
    200,
  );
  const cart = await addCheckoutCartLine(customerId, variant.variantId);
  const input = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: shipping.localityId,
    wardCode: '00004',
  };
  const quote = await checkoutApiRequest('/api/checkout/quote', 'POST', input, customer);
  assert.equal(quote.status, 200);
  const { quoteFingerprint } = (await quote.json()) as { quoteFingerprint: string };
  const placed = await checkoutApiRequest(
    '/api/orders',
    'POST',
    { ...input, quoteFingerprint, method: 'COD', idempotencyKey: 'TEST-PERMISSION-ORDER' },
    customer,
  );
  assert.equal(placed.status, 201);
  orderId = ((await placed.json()) as { order: { id: string } }).order.id;
  for (const [expectedVersion, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
    [2, 'COMPLETED'],
  ] as const)
    assert.equal(
      (
        await checkoutApiRequest(
          `/api/admin/orders/${orderId}/status`,
          'PATCH',
          { expectedVersion, toStatus },
          admin,
        )
      ).status,
      200,
    );
  const saved = await Order.findById(orderId).exec();
  assert.ok(saved);
  version = saved.version;
  lineId = String(saved.items[0]!._id);
  const evidence = await ReturnEvidence.create({
    customerId,
    storageKey: 'f'.repeat(64),
    contentType: 'image/png',
    sizeBytes: 1,
  });
  evidenceId = String(evidence._id);
});
after(async () => {
  await stopCheckoutApiTest();
  await rm(uploadDir, { recursive: true, force: true });
});
async function counts() {
  return {
    requests: await CustomerReturnRequest.countDocuments(),
    obligations: await ReturnRefundObligation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
    order: await Order.findById(orderId).lean(),
    payment: await Payment.findOne({ orderId }).lean(),
  };
}

test('ownership, session, CSRF and forbidden fields deny writes and evidence reads without side effects', async () => {
  const beforeCounts = await counts();
  const payload = {
    type: 'RETURN_DELIVERED',
    expectedOrderVersion: version,
    idempotencyKey: 'TEST-PERMISSION-REQUEST',
    lines: [
      {
        orderItemId: lineId,
        requestedQty: '1',
        reason: 'DEFECTIVE_PRODUCT',
        description: 'TEST_ONLY',
        explanation: 'TEST_ONLY',
        visibleDefect: false,
        evidenceIds: [],
      },
    ],
  };
  const path = `/api/orders/${orderId}/return-requests`;
  assert.equal((await checkoutApiRequest(path, 'GET')).status, 401);
  assert.equal((await checkoutApiRequest(path, 'GET', undefined, other)).status, 404);
  assert.equal((await checkoutApiRequest(path, 'POST', payload)).status, 401);
  assert.equal((await checkoutApiRequest(path, 'POST', payload, staff)).status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', payload, { ...customer, csrfToken: '' })).status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', payload, other)).status, 404);
  assert.equal(
    (await checkoutApiRequest(path, 'POST', { ...payload, amountVnd: '1' }, customer)).status,
    400,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/return-evidence/${evidenceId}`, 'GET', undefined, other)).status,
    404,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/return-evidence/${evidenceId}`, 'GET', undefined, staff)).status,
    403,
  );
  assert.deepEqual(await counts(), beforeCounts);
});
test('ADMIN financial actions stay ADMIN-only while return inventory is ADMIN/STAFF-only with CSRF', async () => {
  const path = `/api/orders/${orderId}/return-requests`;
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ffffff' } })
    .png()
    .toBuffer();
  const form = new FormData();
  form.append('file', new Blob([image], { type: 'image/png' }), 'TEST_ONLY.png');
  const upload = await fetch(`${getCheckoutApiTestBaseUrl()}/api/return-evidence`, {
    method: 'POST',
    headers: { Origin: 'http://localhost:5173', Cookie: customer.cookie, 'X-CSRF-Token': customer.csrfToken },
    body: form,
  });
  assert.equal(upload.status, 201);
  const { id: uploadedEvidenceId } = (await upload.json()) as { id: string };
  const payload = {
    type: 'RETURN_DELIVERED',
    expectedOrderVersion: version,
    idempotencyKey: 'TEST-PERMISSION-REQUEST',
    lines: [
      {
        orderItemId: lineId,
        requestedQty: '1',
        reason: 'DEFECTIVE_PRODUCT',
        description: 'TEST_ONLY',
        explanation: '',
        visibleDefect: true,
        evidenceIds: [uploadedEvidenceId],
      },
    ],
  };
  const created = await checkoutApiRequest(path, 'POST', payload, customer);
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: string };
  const replay = await checkoutApiRequest(path, 'POST', payload, customer);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { id, idempotent: true });
  const activeDuplicate = await checkoutApiRequest(
    path,
    'POST',
    { ...payload, idempotencyKey: 'TEST-PERMISSION-REQUEST-SECOND' },
    customer,
  );
  assert.equal(activeDuplicate.status, 409);
  const customerRead = await checkoutApiRequest(path, 'GET', undefined, customer);
  const customerText = await customerRead.text();
  assert.equal(customerRead.status, 200, customerText);
  const customerBody = JSON.parse(customerText) as {
    requests: Array<{ id: string; lines: Array<{ evidenceIds: string[] }> }>;
    eligibility: { eligible: boolean; reason: string; lines: Array<{ availableQty: string }> };
  };
  const customerRequests = customerBody.requests;
  assert.equal(customerRequests[0]?.id, id);
  assert.deepEqual(customerRequests[0]?.lines[0]?.evidenceIds, [uploadedEvidenceId]);
  assert.equal(customerBody.eligibility.eligible, false);
  assert.equal(customerBody.eligibility.reason, 'ACTIVE_REQUEST');
  assert.equal(customerBody.eligibility.lines[0]?.availableQty, '1');
  const adminRead = await checkoutApiRequest(
    '/api/admin/return-requests?page=1&limit=10',
    'GET',
    undefined,
    admin,
  );
  assert.equal(adminRead.status, 200);
  const adminRequests = ((await adminRead.json()) as { requests: Array<{ id: string }> }).requests;
  assert.ok(adminRequests.some((request) => request.id === id));
  assert.equal(
    await ReturnRefundObligation.countDocuments({ requestId: id }),
    0,
    'customer submission must not trigger an automatic refund',
  );
  const beforeCounts = await counts();
  const base = `/api/admin/return-requests/${id}`;
  const input = {
    expectedVersion: 0,
    idempotencyKey: 'TEST-PERMISSION-REVIEW',
    lines: [{ orderItemId: lineId, approvedQty: '1', decisionReason: '' }],
  };
  assert.equal((await checkoutApiRequest(base, 'GET')).status, 401);
  for (const session of [customer, staff]) {
    assert.equal((await checkoutApiRequest(base, 'GET', undefined, session)).status, 403);
    assert.equal((await checkoutApiRequest(`${base}/review`, 'POST', input, session)).status, 403);
  }
  assert.equal(
    (await checkoutApiRequest(`${base}/review`, 'POST', input, { ...admin, csrfToken: '' })).status,
    403,
  );
  assert.equal(
    (await checkoutApiRequest(`${base}/review`, 'POST', { ...input, expectedVersion: 99 }, admin)).status,
    409,
  );
  assert.equal(
    (await checkoutApiRequest(`${base}/inspect`, 'POST', { ...input, expectedVersion: 0 }, admin)).status,
    400,
  );
  const inspection = {
    expectedVersion: 0,
    idempotencyKey: 'TEST-PERMISSION-INSPECT',
    lines: [
      { orderItemId: lineId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  };
  const refund = {
    obligationId: '000000000000000000000001',
    expectedVersion: 0,
    amountVnd: '1',
    transferReference: 'TEST_ONLY_DENIED',
    idempotencyKey: 'TEST-PERMISSION-REFUND',
    actualTransferConfirmed: true,
    successEvidence: 'TEST_ONLY evidence',
  };
  for (const session of [customer, staff]) {
    assert.equal((await checkoutApiRequest(`${base}/inspect`, 'POST', inspection, session)).status, 403);
    assert.equal(
      (
        await checkoutApiRequest(
          `${base}/stock-receipt`,
          'POST',
          { lines: [{ orderItemId: lineId, sellableQty: '1' }] },
          session,
        )
      ).status,
      403,
    );
    assert.equal((await checkoutApiRequest(`${base}/refund-transfers`, 'POST', refund, session)).status, 403);
  }
  assert.equal(
    (await checkoutApiRequest(`${base}/inspect`, 'POST', inspection, { ...admin, csrfToken: '' })).status,
    403,
  );
  assert.equal(
    (await checkoutApiRequest(`${base}/refund-transfers`, 'POST', refund, { ...admin, csrfToken: '' }))
      .status,
    403,
  );
  assert.equal((await checkoutApiRequest(`${base}/inspect`, 'POST', inspection, admin)).status, 409);
  assert.deepEqual(await counts(), beforeCounts);
  assert.equal((await CustomerReturnRequest.findById(id))?.status, 'SUBMITTED');
  assert.equal(
    (
      await checkoutApiRequest(
        `${base}/review`,
        'POST',
        {
          expectedVersion: 0,
          idempotencyKey: 'TEST-ROLE-REVIEW',
          lines: [{ orderItemId: lineId, approvedQty: '1', decisionReason: '' }],
        },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `${base}/inspect`,
        'POST',
        {
          expectedVersion: 1,
          idempotencyKey: 'TEST-ROLE-INSPECT',
          lines: [
            {
              orderItemId: lineId,
              receivedQty: '1',
              acceptedQty: '1',
              storeFault: true,
              inspectionReason: '',
            },
          ],
        },
        admin,
      )
    ).status,
    200,
  );
  const queuePath = '/api/staff/inventory/return-handling';
  assert.equal((await checkoutApiRequest('/api/admin/inventory/return-handling', 'GET')).status, 401);
  assert.equal((await checkoutApiRequest(queuePath, 'GET', undefined, customer)).status, 403);
  const queue = await checkoutApiRequest(queuePath, 'GET', undefined, staff);
  assert.equal(queue.status, 200);
  const queueBody = (await queue.json()) as { requests: Array<Record<string, unknown>> };
  const queuedRequest = queueBody.requests.find((entry) => entry.requestId === id);
  assert.ok(queuedRequest);
  assert.equal('paymentMethod' in queuedRequest, false);
  assert.equal('refund' in queuedRequest, false);
  const adminQueue = '/api/admin/inventory/return-handling';
  assert.equal((await checkoutApiRequest(adminQueue, 'GET', undefined, admin)).status, 200);
  const handlingPath = `${queuePath}/${id}`;
  const handlingBody = {
    lines: [
      {
        orderItemId: lineId,
        receivedQty: '1',
        sellableQty: '0',
        unsellableQty: '1',
        note: 'TEST_ONLY unsellable',
      },
    ],
  };
  assert.equal((await checkoutApiRequest(handlingPath, 'POST', handlingBody)).status, 401);
  assert.equal((await checkoutApiRequest(handlingPath, 'POST', handlingBody, customer)).status, 403);
  assert.equal(
    (await checkoutApiRequest(handlingPath, 'POST', handlingBody, { ...admin, csrfToken: '' })).status,
    403,
  );
  const handled = await checkoutApiRequest(handlingPath, 'POST', handlingBody, staff);
  assert.equal(handled.status, 200, await handled.clone().text());
  const handlingResult = ((await handled.json()) as { handling: Record<string, unknown> }).handling;
  assert.equal(handlingResult.receiptId, null);
  assert.equal('refund' in handlingResult, false);
});

test('evidence upload persists binary data without RETURN_UPLOAD_DIR', async () => {
  const previousDirectory = process.env.RETURN_UPLOAD_DIR;
  delete process.env.RETURN_UPLOAD_DIR;
  try {
    const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ffffff' } })
      .png()
      .toBuffer();
    const form = new FormData();
    form.append('file', new Blob([image], { type: 'image/png' }), 'TEST_ONLY.png');
    const beforeCount = await ReturnEvidence.countDocuments();
    const response = await fetch(`${getCheckoutApiTestBaseUrl()}/api/return-evidence`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: customer.cookie,
        'X-CSRF-Token': customer.csrfToken,
      },
      body: form,
    });
    assert.equal(response.status, 201, await response.clone().text());
    const { id } = (await response.json()) as { id: string };
    assert.equal(await ReturnEvidence.countDocuments(), beforeCount + 1);
    assert.ok(await ReturnEvidence.exists({ _id: id, imageBytes: { $type: 'binData' } }));
  } finally {
    if (previousDirectory === undefined) delete process.env.RETURN_UPLOAD_DIR;
    else process.env.RETURN_UPLOAD_DIR = previousDirectory;
  }
});
