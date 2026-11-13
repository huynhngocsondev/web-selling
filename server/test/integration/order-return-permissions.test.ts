import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import CustomerReturnRequest from '../../src/models/CustomerReturnRequest.js';
import ReturnRefundObligation from '../../src/models/ReturnRefundObligation.js';
import ReturnEvidence from '../../src/models/ReturnEvidence.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import { addCheckoutCartLine, checkoutApiRequest, createCheckoutUser, createCheckoutVariant, loginCheckoutUser, startCheckoutApiTest, stopCheckoutApiTest, type CheckoutTestSession } from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

let admin: CheckoutTestSession; let staff: CheckoutTestSession; let customer: CheckoutTestSession; let other: CheckoutTestSession;
let customerId = ''; let orderId = ''; let lineId = ''; let version = 0; let evidenceId = '';
before(async () => {
  await startCheckoutApiTest();
  const [a, s, c, o] = await Promise.all([createCheckoutUser('ADMIN'), createCheckoutUser('STAFF'), createCheckoutUser('CUSTOMER'), createCheckoutUser('CUSTOMER')]);
  [admin, staff, customer, other] = await Promise.all([loginCheckoutUser(a.email), loginCheckoutUser(s.email), loginCheckoutUser(c.email), loginCheckoutUser(o.email)]);
  customerId = String(c._id); const shipping = await seedTestOnlyShippingFixture({ actorId: String(a._id) });
  const variant = await createCheckoutVariant(); assert.equal((await checkoutApiRequest(`/api/admin/catalog/variants/${variant.variantId}`, 'PATCH', { shippingGroupId: shipping.shippingGroupId }, admin)).status, 200);
  const cart = await addCheckoutCartLine(customerId, variant.variantId);
  const input = { expectedCartId: cart.cartId, expectedCartVersion: cart.version, recipientName: 'TEST_ONLY', phone: '0000000000', streetAddress: 'TEST_ONLY', localityId: shipping.localityId, wardCode: '00004' };
  const quote = await checkoutApiRequest('/api/checkout/quote', 'POST', input, customer); assert.equal(quote.status, 200);
  const { quoteFingerprint } = await quote.json() as { quoteFingerprint: string };
  const placed = await checkoutApiRequest('/api/orders', 'POST', { ...input, quoteFingerprint, method: 'COD', idempotencyKey: 'TEST-PERMISSION-ORDER' }, customer); assert.equal(placed.status, 201);
  orderId = ((await placed.json()) as { order: { id: string } }).order.id;
  for (const [expectedVersion, toStatus] of [[0, 'PROCESSING'], [1, 'SHIPPING'], [2, 'COMPLETED']] as const) assert.equal((await checkoutApiRequest(`/api/admin/orders/${orderId}/status`, 'PATCH', { expectedVersion, toStatus }, admin)).status, 200);
  const saved = await Order.findById(orderId).exec(); assert.ok(saved); version = saved.version; lineId = String(saved.items[0]!._id);
  const evidence = await ReturnEvidence.create({ customerId, storageKey: 'f'.repeat(64), contentType: 'image/png', sizeBytes: 1 }); evidenceId = String(evidence._id);
});
after(stopCheckoutApiTest);
async function counts() { return { requests: await CustomerReturnRequest.countDocuments(), obligations: await ReturnRefundObligation.countDocuments(), movements: await InventoryMovement.countDocuments(), order: await Order.findById(orderId).lean(), payment: await Payment.findOne({ orderId }).lean() }; }

test('ownership, session, CSRF and forbidden fields deny writes and evidence reads without side effects', async () => {
  const beforeCounts = await counts();
  const payload = { type: 'RETURN_DELIVERED', expectedOrderVersion: version, idempotencyKey: 'TEST-PERMISSION-REQUEST',
    lines: [{ orderItemId: lineId, requestedQty: '1', reason: 'DEFECTIVE_PRODUCT', description: 'TEST_ONLY', explanation: 'TEST_ONLY', visibleDefect: false, evidenceIds: [] }] };
  const path = `/api/orders/${orderId}/return-requests`;
  assert.equal((await checkoutApiRequest(path, 'GET')).status, 401);
  assert.equal((await checkoutApiRequest(path, 'GET', undefined, other)).status, 404);
  assert.equal((await checkoutApiRequest(path, 'POST', payload)).status, 401);
  assert.equal((await checkoutApiRequest(path, 'POST', payload, staff)).status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', payload, { ...customer, csrfToken: '' })).status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', payload, other)).status, 404);
  assert.equal((await checkoutApiRequest(path, 'POST', { ...payload, amountVnd: '1' }, customer)).status, 400);
  assert.equal((await checkoutApiRequest(`/api/return-evidence/${evidenceId}`, 'GET', undefined, other)).status, 404);
  assert.equal((await checkoutApiRequest(`/api/return-evidence/${evidenceId}`, 'GET', undefined, staff)).status, 403);
  assert.deepEqual(await counts(), beforeCounts);
});
test('ADMIN endpoints reject CUSTOMER, STAFF, guest, missing CSRF and stale version without financial or stock writes', async () => {
  const path = `/api/orders/${orderId}/return-requests`;
  const created = await checkoutApiRequest(path, 'POST', { type: 'RETURN_DELIVERED', expectedOrderVersion: version, idempotencyKey: 'TEST-PERMISSION-REQUEST',
    lines: [{ orderItemId: lineId, requestedQty: '1', reason: 'DEFECTIVE_PRODUCT', description: 'TEST_ONLY', explanation: 'TEST_ONLY', visibleDefect: false, evidenceIds: [] }] }, customer);
  assert.equal(created.status, 201); const { id } = await created.json() as { id: string }; const beforeCounts = await counts();
  const base = `/api/admin/return-requests/${id}`; const input = { expectedVersion: 0, idempotencyKey: 'TEST-PERMISSION-REVIEW', lines: [{ orderItemId: lineId, approvedQty: '1', decisionReason: '' }] };
  assert.equal((await checkoutApiRequest(base, 'GET')).status, 401);
  for (const session of [customer, staff]) { assert.equal((await checkoutApiRequest(base, 'GET', undefined, session)).status, 403); assert.equal((await checkoutApiRequest(`${base}/review`, 'POST', input, session)).status, 403); }
  assert.equal((await checkoutApiRequest(`${base}/review`, 'POST', input, { ...admin, csrfToken: '' })).status, 403);
  assert.equal((await checkoutApiRequest(`${base}/review`, 'POST', { ...input, expectedVersion: 99 }, admin)).status, 409);
  assert.equal((await checkoutApiRequest(`${base}/inspect`, 'POST', { ...input, expectedVersion: 0 }, admin)).status, 400);
  const inspection = { expectedVersion: 0, idempotencyKey: 'TEST-PERMISSION-INSPECT', lines: [{ orderItemId: lineId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' }] };
  const refund = { obligationId: '000000000000000000000001', expectedVersion: 0, amountVnd: '1', transferReference: 'TEST_ONLY_DENIED', idempotencyKey: 'TEST-PERMISSION-REFUND', actualTransferConfirmed: true, successEvidence: 'TEST_ONLY evidence' };
  for (const session of [customer, staff]) {
    assert.equal((await checkoutApiRequest(`${base}/inspect`, 'POST', inspection, session)).status, 403);
    assert.equal((await checkoutApiRequest(`${base}/stock-receipt`, 'POST', { lines: [{ orderItemId: lineId, sellableQty: '1' }] }, session)).status, 403);
    assert.equal((await checkoutApiRequest(`${base}/refund-transfers`, 'POST', refund, session)).status, 403);
  }
  assert.equal((await checkoutApiRequest(`${base}/inspect`, 'POST', inspection, { ...admin, csrfToken: '' })).status, 403);
  assert.equal((await checkoutApiRequest(`${base}/refund-transfers`, 'POST', refund, { ...admin, csrfToken: '' })).status, 403);
  assert.equal((await checkoutApiRequest(`${base}/inspect`, 'POST', inspection, admin)).status, 409);
  assert.deepEqual(await counts(), beforeCounts);
  assert.equal((await CustomerReturnRequest.findById(id))?.status, 'SUBMITTED');
});
