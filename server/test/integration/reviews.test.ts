import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Types } from 'mongoose';
import sharp from 'sharp';
import {
  createCategory,
  createProduct,
  createVariant,
  getAdminProduct,
  getPublicProduct,
} from '../../src/catalog/catalog-service.js';
import CustomerReturnRequest from '../../src/models/CustomerReturnRequest.js';
import Order from '../../src/models/Order.js';
import ProductImageAsset from '../../src/models/ProductImageAsset.js';
import ProductReview from '../../src/models/ProductReview.js';
import SalesDeductionDecision from '../../src/models/SalesDeductionDecision.js';
import {
  catalogApiRequest,
  catalogImageUploadRequest,
  createCatalogUser,
  loginCatalogUser,
  startCatalogApiTest,
  stopCatalogApiTest,
  type CatalogTestSession,
} from '../helpers/catalog-api.js';

let adminSession: CatalogTestSession;
let customerSession: CatalogTestSession;
let staffSession: CatalogTestSession;
let customerId: string;
let adminUserId: string;
let mainProductId: string;
let mainProductName: string;
let mainSlug: string;
let mainVariantId: string;
let mainSku: string;
let relatedProductId: string;
let bundleProductId: string;
let completedOrderId: string;
let completedOrderItemId: string;

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function seedCompletedOrder(input: {
  customerId: string;
  variantId: string;
  sku: string;
  productName: string;
  quantity: bigint;
  orderCode: string;
  status?: 'COMPLETED' | 'SHIPPING';
  demoOnly?: boolean;
  simulationProviderId?: 'LOCAL_SIMULATOR' | null;
}) {
  const now = new Date();
  const itemId = new Types.ObjectId();
  const localityId = new Types.ObjectId();
  const catalogVersionId = new Types.ObjectId();
  const subtotal = 1_000n * input.quantity;
  const order = await Order.create({
    orderCode: `TEST_ONLY-${input.orderCode}`,
    customerId: new Types.ObjectId(input.customerId),
    idempotencyKey: `test-only-${input.orderCode}`,
    requestFingerprint: 'a'.repeat(64),
    items: [
      {
        _id: itemId,
        variantId: new Types.ObjectId(input.variantId),
        productName: input.productName,
        sku: input.sku,
        attributes: { color: 'TEST_ONLY' },
        unitPriceVnd: 1_000n,
        quantity: input.quantity,
        lineTotalVnd: subtotal,
        shippingGroupSnapshot: {
          groupCode: 'TEST_ONLY',
          groupName: 'TEST_ONLY group',
          perUnitSurchargeVnd: 0n,
          quantityCharged: input.quantity,
          surchargeTotalVnd: 0n,
        },
      },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY',
      phone: '0900000000',
      streetAddress: 'TEST_ONLY address',
      localityId,
      localityCode: 'TEST_ONLY-CODE',
      localityName: 'TEST_ONLY locality',
      catalogVersionId,
    },
    subtotalVnd: subtotal,
    shippingFeeVnd: 0n,
    totalVnd: subtotal,
    shippingRateSnapshot: {
      localityId,
      localityCode: 'TEST_ONLY-CODE',
      localityName: 'TEST_ONLY locality',
      catalogVersionId,
      baseFeeVnd: 0n,
      groupSurchargeVnd: 0n,
      totalShippingFeeVnd: 0n,
      rateRevision: 0,
      groupRevisions: [],
      assignmentRevisions: [],
    },
    status: input.status ?? 'COMPLETED',
    demoOnly: input.demoOnly ?? false,
    simulationProviderId: input.simulationProviderId ?? null,
    deadlinePolicyVersion: input.simulationProviderId ? '008_V1' : 'COD_V1',
    ...(input.simulationProviderId
      ? {
          paymentDueAt: new Date(now.getTime() + 15 * 60 * 1000),
          verificationEndsAt: new Date(now.getTime() + 20 * 60 * 1000),
        }
      : {}),
    deliveredAt: input.status === 'SHIPPING' ? null : now,
    statusHistory: [
      {
        status: input.status ?? 'COMPLETED',
        at: now,
        actorId: new Types.ObjectId(input.customerId),
        reason: 'TEST_ONLY',
      },
    ],
    version: 0,
    createdAt: now,
  });
  return { orderId: String(order._id), orderItemId: String(itemId) };
}

before(async () => {
  await startCatalogApiTest();
  const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
  const [adminUser, customerUser, staffUser] = await Promise.all([
    createCatalogUser('ADMIN', `review-admin-${suffix}@example.test`),
    createCatalogUser('CUSTOMER', `review-customer-${suffix}@example.test`),
    createCatalogUser('STAFF', `review-staff-${suffix}@example.test`),
  ]);
  adminUserId = String(adminUser._id);
  customerId = String(customerUser._id);
  [adminSession, customerSession, staffSession] = await Promise.all([
    loginCatalogUser(adminUser.email),
    loginCatalogUser(customerUser.email),
    loginCatalogUser(staffUser.email),
  ]);

  const root = await createCategory({ name: `Review root ${suffix}` });
  const leaf = await createCategory({ name: `Review leaf ${suffix}`, parentId: root.id });
  const related = await createProduct({
    name: `Ghế liên quan ${suffix}`,
    productCode: `REL-${suffix}`,
    slug: `ghe-lien-quan-${suffix}`,
    categoryId: leaf.id,
  });
  const bundle = await createProduct({
    name: `Bàn đi kèm ${suffix}`,
    productCode: `BND-${suffix}`,
    slug: `ban-di-kem-${suffix}`,
    categoryId: leaf.id,
  });
  relatedProductId = related.id;
  bundleProductId = bundle.id;
  await Promise.all([
    createVariant(relatedProductId, { sku: `REL-${suffix}-V001`, priceVnd: '1500000' }),
    createVariant(bundleProductId, { sku: `BND-${suffix}-V001`, priceVnd: '2500000' }),
  ]);

  const main = await createProduct({
    name: `Sofa chính ${suffix}`,
    productCode: `MAIN-${suffix}`,
    slug: `soa-chinh-${suffix}`,
    categoryId: leaf.id,
    shortDescription: 'Sofa kiểm tra đánh giá.',
    highlights: ['Giao nhanh', 'Bền'],
    specifications: [{ label: 'Chất liệu', value: 'Vải' }],
  });
  mainProductId = main.id;
  mainProductName = main.name;
  mainSlug = `soa-chinh-${suffix}`;
  const variant = await createVariant(mainProductId, { sku: `MAIN-${suffix}-V001`, priceVnd: '3500000' });
  mainVariantId = variant.id;
  mainSku = variant.sku;

  const mainOrder = await seedCompletedOrder({
    customerId,
    variantId: mainVariantId,
    sku: mainSku,
    productName: main.name,
    quantity: 1n,
    orderCode: `${suffix}-main`,
  });
  completedOrderId = mainOrder.orderId;
  completedOrderItemId = mainOrder.orderItemId;

  await Promise.all([
    seedCompletedOrder({
      customerId,
      variantId: mainVariantId,
      sku: mainSku,
      productName: main.name,
      quantity: 1n,
      orderCode: `${suffix}-demo`,
      demoOnly: true,
    }),
    seedCompletedOrder({
      customerId,
      variantId: mainVariantId,
      sku: mainSku,
      productName: main.name,
      quantity: 1n,
      orderCode: `${suffix}-simulated`,
      simulationProviderId: 'LOCAL_SIMULATOR',
    }),
  ]);

  const relatedVariant = await createVariant(relatedProductId, {
    sku: `REL-${suffix}-V002`,
    priceVnd: '1600000',
    attributes: { color: 'xám' },
  });
  const bundleVariant = await createVariant(bundleProductId, {
    sku: `BND-${suffix}-V002`,
    priceVnd: '2600000',
    attributes: { color: 'nâu' },
  });
  const relatedOrder = await seedCompletedOrder({
    customerId,
    variantId: relatedVariant.id,
    sku: relatedVariant.sku,
    productName: 'Ghế liên quan',
    quantity: 1n,
    orderCode: `${suffix}-related`,
  });
  const bundleOrder = await seedCompletedOrder({
    customerId,
    variantId: bundleVariant.id,
    sku: bundleVariant.sku,
    productName: 'Bàn đi kèm',
    quantity: 3n,
    orderCode: `${suffix}-bundle`,
  });
  await SalesDeductionDecision.create({
    orderId: new Types.ObjectId(relatedOrder.orderId),
    orderItemId: new Types.ObjectId(relatedOrder.orderItemId),
    currentAmountVnd: 1_000n,
    classification: 'SALES_DEDUCTION',
    version: 0,
    reason: 'TEST_ONLY deduction',
    evidenceReference: 'TEST_ONLY evidence',
    decidedBy: new Types.ObjectId(adminUserId),
    decidedAt: new Date(),
    operations: [],
  });
  await CustomerReturnRequest.create({
    orderId: new Types.ObjectId(bundleOrder.orderId),
    customerId: new Types.ObjectId(customerId),
    paymentId: new Types.ObjectId(),
    type: 'RETURN_DELIVERED',
    idempotencyKey: `test-only-return-${suffix}`,
    requestFingerprint: 'b'.repeat(64),
    status: 'SUBMITTED',
    lines: [
      {
        orderItemId: new Types.ObjectId(bundleOrder.orderItemId),
        sku: bundleVariant.sku,
        orderedQty: 3n,
        requestedQty: 1n,
        approvedQty: 1n,
        receivedQty: 1n,
        acceptedQty: 1n,
        unitPaidVnd: 1_000n,
        linePaidVnd: 3_000n,
        reason: 'DAMAGED_ON_DELIVERY',
        description: 'TEST_ONLY return line',
      },
    ],
    history: [
      { status: 'SUBMITTED', at: new Date(), actorId: new Types.ObjectId(customerId), reason: 'TEST_ONLY' },
    ],
    version: 0,
  });
});

after(async () => {
  await stopCatalogApiTest();
});

test('review routes enforce authentication, role and CSRF before any write', async () => {
  const guest = await catalogApiRequest('/api/customer/reviews');
  assert.equal(guest.status, 401);
  const guestEligibility = await catalogApiRequest(
    `/api/customer/reviews/eligibility?productId=${mainProductId}`,
  );
  assert.equal(guestEligibility.status, 401);
  const staff = await catalogApiRequest('/api/customer/reviews', 'POST', {}, staffSession);
  assert.equal(staff.status, 403);
  const noCsrf = await catalogApiRequest(
    '/api/customer/reviews',
    'POST',
    {},
    { cookie: customerSession.cookie, csrfToken: '' },
  );
  assert.equal(noCsrf.status, 403);
  const guestAdmin = await catalogApiRequest('/api/admin/reviews');
  assert.equal(guestAdmin.status, 401);
  const customerAdmin = await catalogApiRequest('/api/admin/reviews', 'GET', undefined, customerSession);
  assert.equal(customerAdmin.status, 403);
});

test('eligibility uses the same fail-closed rules and customer create derives orderId from the line', async () => {
  interface EligibilityResponse {
    productId: string;
    items: Array<
      Record<string, unknown> & {
        orderId: string;
        orderItemId: string;
        productId: string;
        productName: string;
        sku: string;
        variantAttributes: Record<string, string>;
      }
    >;
  }
  const eligibilityUrl = `/api/customer/reviews/eligibility?productId=${mainProductId}`;
  const eligibleBefore = await catalogApiRequest(eligibilityUrl, 'GET', undefined, customerSession);
  assert.equal(eligibleBefore.status, 200);
  const eligibleBody = await json<EligibilityResponse>(eligibleBefore);
  assert.deepEqual(Object.keys(eligibleBody).sort(), ['items', 'productId']);
  assert.equal(eligibleBody.productId, mainProductId);
  assert.equal(eligibleBody.items.length, 1);
  assert.deepEqual(eligibleBody.items[0], {
    orderId: completedOrderId,
    orderItemId: completedOrderItemId,
    productId: mainProductId,
    productName: mainProductName,
    sku: mainSku,
    orderedQuantity: 1,
    reviewedQuantity: 0,
    remainingReviews: 1,
    variantAttributes: { color: 'TEST_ONLY' },
  });

  for (const blockedProductId of [relatedProductId, bundleProductId]) {
    const blocked = await catalogApiRequest(
      `/api/customer/reviews/eligibility?productId=${blockedProductId}`,
      'GET',
      undefined,
      customerSession,
    );
    assert.equal(blocked.status, 200);
    assert.deepEqual((await json<EligibilityResponse>(blocked)).items, []);
  }
  const invalidProductId = await catalogApiRequest(
    '/api/customer/reviews/eligibility?productId=not-an-id',
    'GET',
    undefined,
    customerSession,
  );
  assert.equal(invalidProductId.status, 400);

  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  const uploaded = await catalogImageUploadRequest(
    '/api/customer/reviews/images',
    png,
    'image/png',
    customerSession,
  );
  assert.equal(uploaded.status, 201);
  const image = await json<{ url: string }>(uploaded);
  const imageId = image.url.split('/').pop();
  assert.ok(await ProductImageAsset.exists({ _id: imageId, imageBytes: { $type: 'binData' } }));
  assert.equal((await catalogApiRequest(image.url)).status, 404);
  const payload = {
    orderItemId: completedOrderItemId,
    idempotencyKey: 'customer-review-key-001',
    rating: 5,
    title: 'Rất hài lòng',
    content: 'Sofa giao đúng mô tả, chất liệu tốt và đóng gói chắc chắn.',
    imageUrls: [image.url],
  };
  const created = await catalogApiRequest('/api/customer/reviews', 'POST', payload, customerSession);
  assert.equal(created.status, 201);
  assert.equal((await catalogApiRequest(image.url)).status, 200);
  const createdBody = await json<{
    id: string;
    orderId: string;
    status: string;
    version: number;
    rejectionReason: string | null;
    reviewedAt: string | null;
    productName: string | null;
    reviewerName: string;
    variantAttributes: Record<string, string>;
    idempotent: boolean;
  }>(created);
  assert.equal(createdBody.orderId, completedOrderId);
  assert.equal(createdBody.status, 'PENDING');
  assert.equal(createdBody.version, 0);
  assert.equal(createdBody.rejectionReason, null);
  assert.equal(createdBody.reviewedAt, null);
  assert.equal(createdBody.productName, mainProductName);
  assert.equal(createdBody.reviewerName, 'Catalog CUSTOMER');
  assert.deepEqual(createdBody.variantAttributes, { color: 'TEST_ONLY' });
  assert.equal(createdBody.idempotent, false);

  const replay = await catalogApiRequest(
    '/api/customer/reviews',
    'POST',
    { ...payload, orderId: completedOrderId },
    customerSession,
  );
  assert.equal(replay.status, 200);
  const replayBody = await json<{ id: string; idempotent: boolean }>(replay);
  assert.equal(replayBody.id, createdBody.id);
  assert.equal(replayBody.idempotent, true);

  const changed = await catalogApiRequest(
    '/api/customer/reviews',
    'POST',
    { ...payload, rating: 4 },
    customerSession,
  );
  assert.equal(changed.status, 409);
  const duplicate = await catalogApiRequest(
    '/api/customer/reviews',
    'POST',
    { ...payload, idempotencyKey: 'customer-review-key-002' },
    customerSession,
  );
  assert.equal(duplicate.status, 409);
  const mismatchedOrder = await catalogApiRequest(
    '/api/customer/reviews',
    'POST',
    {
      ...payload,
      idempotencyKey: 'customer-review-key-mismatch',
      orderId: new Types.ObjectId().toHexString(),
    },
    customerSession,
  );
  assert.equal(mismatchedOrder.status, 400);

  const eligibleAfter = await catalogApiRequest(eligibilityUrl, 'GET', undefined, customerSession);
  assert.equal(eligibleAfter.status, 200);
  assert.deepEqual((await json<EligibilityResponse>(eligibleAfter)).items, []);

  const shippingOrder = await seedCompletedOrder({
    customerId,
    variantId: mainVariantId,
    sku: mainSku,
    productName: mainProductName,
    quantity: 1n,
    orderCode: `${mainProductId.slice(-8)}-shipping`,
    status: 'SHIPPING',
  });
  const notEligible = await catalogApiRequest(
    '/api/customer/reviews',
    'POST',
    {
      orderItemId: shippingOrder.orderItemId,
      idempotencyKey: 'customer-review-key-003',
      rating: 5,
      content: payload.content,
    },
    customerSession,
  );
  assert.equal(notEligible.status, 409);
  const shippingEligibility = await catalogApiRequest(eligibilityUrl, 'GET', undefined, customerSession);
  assert.equal((await json<EligibilityResponse>(shippingEligibility)).items.length, 0);

  const ownList = await catalogApiRequest('/api/customer/reviews', 'GET', undefined, customerSession);
  assert.equal(ownList.status, 200);
  const ownBody = await json<{ totalItems: number; items: Array<Record<string, unknown>> }>(ownList);
  assert.equal(ownBody.totalItems, 1);
  assert.equal(ownBody.items[0]?.customerId, undefined);
  assert.equal(ownBody.items[0]?.productName, mainProductName);
  assert.equal(ownBody.items[0]?.reviewedAt, null);
  assert.equal(ownBody.items[0]?.rejectionReason, null);
  assert.deepEqual(ownBody.items[0]?.variantAttributes, { color: 'TEST_ONLY' });
});

test('a purchased line with quantity N allows N reviews and then fails closed', async () => {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
  const multiCustomer = await createCatalogUser('CUSTOMER', `review-multi-${suffix}@example.test`);
  const multiSession = await loginCatalogUser(multiCustomer.email);
  const line = await seedCompletedOrder({
    customerId: String(multiCustomer._id),
    variantId: mainVariantId,
    sku: mainSku,
    productName: mainProductName,
    quantity: 2n,
    orderCode: `${suffix}-multi`,
  });
  const eligibilityUrl = `/api/customer/reviews/eligibility?productId=${mainProductId}`;
  const before = await json<{ items: Array<Record<string, unknown>> }>(
    await catalogApiRequest(eligibilityUrl, 'GET', undefined, multiSession),
  );
  const beforeItem = before.items.find((item) => item.orderItemId === line.orderItemId);
  assert.ok(beforeItem);
  assert.equal(beforeItem?.orderedQuantity, 2);
  assert.equal(beforeItem?.reviewedQuantity, 0);
  assert.equal(beforeItem?.remainingReviews, 2);

  for (const index of [1, 2]) {
    const created = await catalogApiRequest(
      '/api/customer/reviews',
      'POST',
      {
        orderItemId: line.orderItemId,
        idempotencyKey: `multi-review-key-${suffix}-${index}`,
        rating: 5,
        content: `Sofa dùng tốt cho lần mua thứ ${index}, đóng gói chắc chắn và giao đúng hẹn.`,
      },
      multiSession,
    );
    assert.equal(created.status, 201);
  }
  const after = await json<{ items: Array<Record<string, unknown>> }>(
    await catalogApiRequest(eligibilityUrl, 'GET', undefined, multiSession),
  );
  assert.equal(
    after.items.some((item) => item.orderItemId === line.orderItemId),
    false,
  );
  const third = await catalogApiRequest(
    '/api/customer/reviews',
    'POST',
    {
      orderItemId: line.orderItemId,
      idempotencyKey: `multi-review-key-${suffix}-3`,
      rating: 5,
      content: 'Sofa dùng tốt cho lần mua thứ ba, nhưng dòng đơn này đã hết lượt đánh giá.',
    },
    multiSession,
  );
  assert.equal(third.status, 409);
  const ownList = await json<{ totalItems: number }>(
    await catalogApiRequest('/api/customer/reviews', 'GET', undefined, multiSession),
  );
  assert.equal(ownList.totalItems, 2);
});

test('admin moderates with version CAS and replay protection; public reviews show approved only', async () => {
  const reviewId = (
    await json<{ id: string }>(
      await catalogApiRequest('/api/customer/reviews', 'GET', undefined, customerSession),
    )
  ).items[0]!.id;
  const moderatePath = `/api/admin/reviews/${reviewId}/review`;
  const publicBefore = await catalogApiRequest(`/api/catalog/products/${mainSlug}/reviews`);
  assert.equal(publicBefore.status, 200);
  assert.equal((await json<{ summary: { count: number } }>(publicBefore)).summary.count, 0);

  const removedPath = await catalogApiRequest(
    `/api/admin/reviews/${reviewId}/moderate`,
    'PATCH',
    {
      decision: 'APPROVE',
      expectedVersion: 0,
      idempotencyKey: 'moderate-key-removed',
    },
    adminSession,
  );
  assert.equal(removedPath.status, 404);

  const rejectWithoutReason = await catalogApiRequest(
    moderatePath,
    'PATCH',
    {
      decision: 'REJECT',
      expectedVersion: 0,
      idempotencyKey: 'moderate-key-invalid',
    },
    adminSession,
  );
  assert.equal(rejectWithoutReason.status, 400);

  const approve = await catalogApiRequest(
    moderatePath,
    'PATCH',
    {
      decision: 'APPROVE',
      expectedVersion: 0,
      idempotencyKey: 'moderate-key-001',
    },
    adminSession,
  );
  assert.equal(approve.status, 201);
  const approved = await json<{
    status: string;
    version: number;
    submittedAt: string;
    reviewedBy: string;
    reviewedAt: string;
    rejectionReason: string | null;
    productName: string;
    sku: string;
    reviewerLabel: string;
    reviewerName: string;
    idempotent: boolean;
  }>(approve);
  assert.equal(approved.status, 'APPROVED');
  assert.equal(approved.version, 1);
  assert.ok(approved.submittedAt);
  assert.equal(approved.reviewedBy, adminUserId);
  assert.ok(approved.reviewedAt);
  assert.equal(approved.rejectionReason, null);
  assert.equal(approved.productName, mainProductName);
  assert.equal(approved.sku, mainSku);
  assert.equal(approved.reviewerLabel, 'Khách hàng đã mua');
  assert.equal(approved.reviewerName, 'Catalog CUSTOMER');

  const replay = await catalogApiRequest(
    moderatePath,
    'PATCH',
    {
      decision: 'APPROVE',
      expectedVersion: 0,
      idempotencyKey: 'moderate-key-001',
    },
    adminSession,
  );
  assert.equal(replay.status, 200);
  assert.equal((await json<{ idempotent: boolean }>(replay)).idempotent, true);
  const stale = await catalogApiRequest(
    moderatePath,
    'PATCH',
    {
      decision: 'REJECT',
      reason: 'Lý do',
      expectedVersion: 0,
      idempotencyKey: 'moderate-key-002',
    },
    adminSession,
  );
  assert.equal(stale.status, 409);

  const adminList = await catalogApiRequest(
    '/api/admin/reviews?status=APPROVED',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(adminList.status, 200);
  const adminListBody = await json<{ totalItems: number; items: Array<Record<string, unknown>> }>(adminList);
  assert.equal(adminListBody.totalItems, 1);
  assert.equal(adminListBody.items[0]?.productName, mainProductName);
  assert.equal(adminListBody.items[0]?.sku, mainSku);
  assert.equal(adminListBody.items[0]?.submittedAt, approved.submittedAt);
  assert.equal(adminListBody.items[0]?.reviewedAt, approved.reviewedAt);

  const publicReviews = await catalogApiRequest(`/api/catalog/products/${mainSlug}/reviews`);
  assert.equal(publicReviews.status, 200);
  const publicBody = await json<{
    summary: { count: number; average: number | null };
    items: Array<Record<string, unknown>>;
  }>(publicReviews);
  assert.equal(publicBody.summary.count, 1);
  assert.equal(publicBody.summary.average, 5);
  assert.equal(publicBody.items.length, 1);
  assert.equal(publicBody.items[0]?.customerId, undefined);
  assert.equal(publicBody.items[0]?.orderId, undefined);
  assert.equal(publicBody.items[0]?.email, undefined);
  assert.equal(publicBody.items[0]?.reviewerLabel, 'Khách hàng đã mua');
  assert.equal(publicBody.items[0]?.reviewerName, 'Catalog CUSTOMER');
});

test('presentation-only reviews never appear as verified or in public review counts outside local presentation', async () => {
  const fixture = await ProductReview.create({
    productId: new Types.ObjectId(mainProductId),
    variantId: new Types.ObjectId(mainVariantId),
    orderId: new Types.ObjectId(),
    orderItemId: new Types.ObjectId(),
    customerId: new Types.ObjectId(customerId),
    reviewSlot: 1,
    origin: 'LOCAL_PRESENTATION',
    reviewerLabel: 'Ý kiến về thiết kế',
    rating: 4,
    content: 'Nhận xét về các đường nét trên ảnh catalog, không xác nhận đã mua hàng.',
    status: 'APPROVED',
    idempotencyKey: 'test-local-presentation-origin',
    requestFingerprint: 'a'.repeat(64),
  });
  try {
    const response = await catalogApiRequest(`/api/catalog/products/${mainSlug}/reviews`);
    assert.equal(response.status, 200);
    const body = await json<{ totalItems: number; summary: { count: number }; items: unknown[] }>(response);
    assert.equal(body.totalItems, 1);
    assert.equal(body.summary.count, 1);
    assert.equal(body.items.length, 1);
    const customerList = await catalogApiRequest(
      '/api/customer/reviews',
      'GET',
      undefined,
      customerSession,
    );
    assert.equal(customerList.status, 200);
    const customerBody = await json<{ items: Array<{ id: string }> }>(customerList);
    assert.equal(customerBody.items.some((item) => item.id === String(fixture._id)), false);
    const admin = await catalogApiRequest(
      '/api/admin/reviews?status=APPROVED',
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(admin.status, 200);
    const adminBody = await json<{ items: Array<{ id: string; reviewerLabel: string }> }>(admin);
    assert.equal(
      adminBody.items.find((item) => item.id === String(fixture._id))?.reviewerLabel,
      'Ý kiến về thiết kế',
    );
  } finally {
    await ProductReview.deleteOne({ _id: fixture._id });
  }
});

test('public detail and reviews expose enrichment and real-data sections only', async () => {
  const main = await getAdminProduct(mainProductId);
  assert.equal(main.product.shortDescription, 'Sofa kiểm tra đánh giá.');
  assert.deepEqual(main.product.highlights, ['Giao nhanh', 'Bền']);
  assert.deepEqual(main.product.specifications, [{ label: 'Chất liệu', value: 'Vải' }]);

  const list = await catalogApiRequest('/api/catalog/products');
  assert.equal(list.status, 200);
  const listed = await json<{ items: Array<{ id: string; shortDescription?: string }> }>(list);
  const listedMain = listed.items.find((item) => item.id === mainProductId);
  assert.ok(listedMain);
  assert.equal(listedMain?.shortDescription, undefined);

  const detail = await getPublicProduct(mainSlug);
  assert.equal(detail.product.shortDescription, 'Sofa kiểm tra đánh giá.');
  assert.equal(detail.reviewSummary.count, 1);
  assert.equal(detail.reviewSummary.average, 5);
  // Same-category fallback: both other products share the leaf category.
  assert.deepEqual(
    detail.relatedProducts.map((item) => item.id).sort(),
    [relatedProductId, bundleProductId].sort(),
  );
  assert.deepEqual(
    detail.bestSellers.map((item) => [item.productId, item.soldQuantity]),
    [[bundleProductId, '2']],
  );
});
