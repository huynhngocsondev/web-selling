import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createCategory, createProduct } from '../../src/catalog/catalog-service.js';
import ShippingGroup from '../../src/models/ShippingGroup.js';
import ShippingConfigFence from '../../src/models/ShippingConfigFence.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';

after(stopCheckoutApiTest);

let adminSession: CheckoutTestSession;
let productId = '';
let productSlug = '';
let groupId = '';
let variantId = '';
let assignedVariantId = '';
let unassignedVariantId = '';

before(async () => {
  await startCheckoutApiTest();
  const admin = await createCheckoutUser('ADMIN');
  adminSession = await loginCheckoutUser(admin.email);
  const suffix = Math.random().toString(16).slice(2, 10);
  const category = await createCategory({ name: `Shipping-group test ${suffix}` });
  const product = await createProduct({
    name: `Shipping-group product ${suffix}`,
    productCode: `SHIP-GROUP-${suffix}`,
    slug: `shipping-group-${suffix}`,
    categoryId: category.id,
  });
  productId = product.id;
  productSlug = product.slug;
  const group = await ShippingGroup.create({
    code: `test-only-${suffix}`,
    name: 'TEST_ONLY shipping group',
    perUnitSurchargeVnd: 0n,
    isActive: true,
    revision: 0,
    createdBy: admin._id,
    updatedBy: admin._id,
  });
  groupId = String(group._id);
});

test('ADMIN variant create persists and returns explicit shipping group assignment', async () => {
  const response = await checkoutApiRequest(
    `/api/admin/catalog/products/${productId}/variants`,
    'POST',
    {
      sku: `SHIP-ASSIGNED-${groupId.slice(-6)}`,
      priceVnd: '12500000',
      attributes: { material: 'TEST_ONLY' },
      shippingGroupId: groupId,
    },
    adminSession,
  );
  assert.equal(response.status, 201);
  const body = (await response.json()) as { variant: { id: string; shippingGroupId: string | null } };
  variantId = body.variant.id;
  assignedVariantId = variantId;
  assert.equal(body.variant.shippingGroupId, groupId);
  assert.equal(
    await ShippingConfigFence.findById(`variant-group:${variantId}`).then((fence) => fence?.revision),
    1,
  );

  const unassignedResponse = await checkoutApiRequest(
    `/api/admin/catalog/products/${productId}/variants`,
    'POST',
    {
      sku: `SHIP-UNASSIGNED-${groupId.slice(-6)}`,
      priceVnd: '0',
      attributes: { material: 'TEST_ONLY_UNASSIGNED' },
    },
    adminSession,
  );
  assert.equal(unassignedResponse.status, 201);
  const unassignedBody = (await unassignedResponse.json()) as {
    variant: { id: string; shippingGroupId: string | null };
  };
  unassignedVariantId = unassignedBody.variant.id;
  assert.equal(unassignedBody.variant.shippingGroupId, null);
  assert.equal(await ShippingConfigFence.findById(`variant-group:${unassignedVariantId}`), null);
});

test('ADMIN may unassign a variant group explicitly and public product DTO does not leak it', async () => {
  const updateResponse = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variantId}`,
    'PATCH',
    {
      shippingGroupId: null,
    },
    adminSession,
  );
  assert.equal(updateResponse.status, 200);
  const updateBody = (await updateResponse.json()) as { variant: { shippingGroupId: string | null } };
  assert.equal(updateBody.variant.shippingGroupId, null);
  assert.equal(
    await ShippingConfigFence.findById(`variant-group:${assignedVariantId}`).then((fence) => fence?.revision),
    2,
  );

  const publicResponse = await checkoutApiRequest(`/api/catalog/products/${productSlug}`);
  assert.equal(publicResponse.status, 200);
  const publicBody = (await publicResponse.json()) as {
    product: { variants: Array<Record<string, unknown>> };
  };
  assert.ok(publicBody.product.variants.length > 0);
  assert.ok(publicBody.product.variants.every((variant) => !('shippingGroupId' in variant)));

  await ShippingGroup.updateOne({ _id: groupId }, { $set: { isActive: false } });
  const inactiveAssignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${unassignedVariantId}`,
    'PATCH',
    {
      shippingGroupId: groupId,
    },
    adminSession,
  );
  assert.equal(inactiveAssignment.status, 200);
  assert.equal(
    ((await inactiveAssignment.json()) as { variant: { shippingGroupId: string | null } }).variant
      .shippingGroupId,
    groupId,
  );
  assert.equal(
    await ShippingConfigFence.findById(`variant-group:${unassignedVariantId}`).then(
      (fence) => fence?.revision,
    ),
    1,
  );
});
