import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Order from '../../src/models/Order.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import { addCheckoutCartLine, checkoutApiRequest, createCheckoutUser, createCheckoutVariant, loginCheckoutUser, startCheckoutApiTest, stopCheckoutApiTest, type CheckoutTestSession } from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

let admin: CheckoutTestSession; let staff: CheckoutTestSession; let customer: CheckoutTestSession; let customerId = ''; let groupId = ''; let localityId = '';
before(async () => {
  await startCheckoutApiTest();
  const [a, s, c] = await Promise.all([createCheckoutUser('ADMIN'), createCheckoutUser('STAFF'), createCheckoutUser('CUSTOMER')]);
  [admin, staff, customer] = await Promise.all([loginCheckoutUser(a.email), loginCheckoutUser(s.email), loginCheckoutUser(c.email)]);
  customerId = String(c._id); const shipping = await seedTestOnlyShippingFixture({ actorId: String(a._id) }); groupId = shipping.shippingGroupId; localityId = shipping.localityId;
});
after(stopCheckoutApiTest);

test('receipt of inspected return never automatically adds stock; explicit sellable receipt is atomic and idempotent', async () => {
  const variant = await createCheckoutVariant();
  assert.equal((await checkoutApiRequest(`/api/admin/catalog/variants/${variant.variantId}`, 'PATCH', { shippingGroupId: groupId }, admin)).status, 200);
  const cart = await addCheckoutCartLine(customerId, variant.variantId);
  const quoteInput = { expectedCartId: cart.cartId, expectedCartVersion: cart.version, recipientName: 'TEST_ONLY', phone: '0000000000', streetAddress: 'TEST_ONLY', localityId, wardCode: '00004' };
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', quoteInput, customer); assert.equal(quoteResponse.status, 200);
  const quote = await quoteResponse.json() as { quoteFingerprint: string };
  const placement = await checkoutApiRequest('/api/orders', 'POST', { ...quoteInput, quoteFingerprint: quote.quoteFingerprint, method: 'COD', idempotencyKey: 'TEST-INVENTORY-RETURN-ORDER' }, customer);
  assert.equal(placement.status, 201); const placed = await placement.json() as { order: { id: string } }; const orderId = placed.order.id;
  for (const [expectedVersion, toStatus] of [[0, 'PROCESSING'], [1, 'SHIPPING'], [2, 'COMPLETED']] as const) {
    assert.equal((await checkoutApiRequest(`/api/admin/orders/${orderId}/status`, 'PATCH', { expectedVersion, toStatus }, admin)).status, 200);
  }
  const order = await Order.findById(orderId).exec(); assert.ok(order); const lineId = String(order.items[0]!._id);
  const created = await checkoutApiRequest(`/api/orders/${orderId}/return-requests`, 'POST', { type: 'RETURN_DELIVERED', expectedOrderVersion: order.version, idempotencyKey: 'TEST-INVENTORY-RETURN',
    lines: [{ orderItemId: lineId, requestedQty: '1', reason: 'DEFECTIVE_PRODUCT', description: 'TEST_ONLY', explanation: 'TEST_ONLY không thấy trong ảnh', visibleDefect: false, evidenceIds: [] }] }, customer);
  assert.equal(created.status, 201); const { id } = await created.json() as { id: string }; const base = `/api/admin/return-requests/${id}`;
  const stock = { lines: [{ orderItemId: lineId, sellableQty: '1' }] };
  assert.equal((await checkoutApiRequest(`${base}/stock-receipt`, 'POST', stock, staff)).status, 403);
  assert.equal((await checkoutApiRequest(`${base}/stock-receipt`, 'POST', stock, admin)).status, 409);
  assert.equal((await checkoutApiRequest(`${base}/review`, 'POST', { expectedVersion: 0, idempotencyKey: 'TEST-INVENTORY-REVIEW', lines: [{ orderItemId: lineId, approvedQty: '1', decisionReason: '' }] }, admin)).status, 200);
  const before = await InventoryBalance.findOne({ variantId: variant.variantId }).lean(); assert.ok(before);
  assert.equal((await checkoutApiRequest(`${base}/inspect`, 'POST', { expectedVersion: 1, idempotencyKey: 'TEST-INVENTORY-INSPECT',
    lines: [{ orderItemId: lineId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' }] }, admin)).status, 200);
  assert.deepEqual(await InventoryBalance.findOne({ variantId: variant.variantId }).lean(), before);
  assert.equal((await checkoutApiRequest(`${base}/stock-receipt`, 'POST', { lines: [{ orderItemId: lineId, sellableQty: '2' }] }, admin)).status, 400);
  const [a, b] = await Promise.all([checkoutApiRequest(`${base}/stock-receipt`, 'POST', stock, admin), checkoutApiRequest(`${base}/stock-receipt`, 'POST', stock, admin)]);
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  const [first, second] = await Promise.all([a.json(), b.json()]) as Array<{ receiptId: string }>;
  assert.equal(first!.receiptId, second!.receiptId);
  const afterBalance = await InventoryBalance.findOne({ variantId: variant.variantId }).lean(); assert.ok(afterBalance);
  assert.equal(BigInt(String(afterBalance.onHand)), BigInt(String(before.onHand)) + 1n); assert.equal(String(afterBalance.reserved), String(before.reserved));
  assert.equal(await InventoryReceipt.countDocuments({ returnRequestId: id, status: 'POSTED' }), 1);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: first!.receiptId, kind: 'RECEIPT' }), 1);
  assert.equal((await checkoutApiRequest(`${base}/stock-receipt`, 'POST', { lines: [{ orderItemId: lineId, sellableQty: '2' }] }, admin)).status, 409);
});
