import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import {
  checkoutApiRequest,
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import {
  seedTestOnlyOrder,
  seedTestOnlyShippingFixture,
  type CheckoutTestShippingFixture,
} from '../helpers/checkout-fixtures.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import RefundCase from '../../src/models/RefundCase.js';
import ReturnRefundObligation from '../../src/models/ReturnRefundObligation.js';
import CustomerReturnRequest from '../../src/models/CustomerReturnRequest.js';
import RefundAttempt from '../../src/models/RefundAttempt.js';

let customerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminSession: CheckoutTestSession;
let adminId = '';
let unpaidOrderId = '';
let paidOrderId = '';
let emptyOrderId = '';
let returnOrderId = '';
let overlapOrderId = '';
let missingHistoryOrderId = '';
let shippingFixture: CheckoutTestShippingFixture;

async function createFixtureOrder(input: {
  orderCode: string;
  status?: 'PENDING_PAYMENT' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPING' | 'COMPLETED' | 'CANCELLED';
  paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
  collectedVnd?: bigint;
}) {
  const customer = await createCheckoutUser('CUSTOMER');
  assert.ok(shippingFixture, 'the test must initialize one active TEST_ONLY locality before seeding orders');
  const now = new Date(Date.now() - 30_000);
  const fixture = await seedTestOnlyOrder({
    customerId: String(customer._id),
    orderCode: input.orderCode,
    idempotencyKey: input.orderCode,
    status: input.status ?? 'CONFIRMED',
    now,
    items: [
      {
        variantId: new Types.ObjectId().toString(),
        sku: `${input.orderCode}-SKU`,
        productName: 'TEST_ONLY chair',
        unitPriceVnd: 1_000n,
        quantity: 1n,
      },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY recipient',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY address',
      localityId: shippingFixture.localityId,
      catalogVersionId: shippingFixture.catalogVersionId,
    },
    subtotalVnd: 1_000n,
    baseFeeVnd: 100n,
    groupSurchargeVnd: 0n,
  });
  const order = await Order.findById(fixture.orderId).exec();
  assert.ok(order);
  await Order.collection.updateOne(
    { _id: order._id },
    { $set: { deadlinePolicyVersion: 'COD_V1' }, $unset: { paymentExpiresAt: 1 } },
  );
  const collectedVnd = input.collectedVnd ?? 0n;
  const payment = await Payment.create({
    orderId: order._id,
    customerId: customer._id,
    deadlinePolicyVersion: 'COD_V1',
    method: 'COD',
    status: input.paymentStatus ?? 'UNPAID',
    amountDueVnd: order.totalVnd,
    verifiedReceivedAmountVnd: collectedVnd,
    codCollectedAt: collectedVnd > 0n ? now : null,
    codCollectedBy: collectedVnd > 0n ? new Types.ObjectId(adminId) : null,
    version: 0,
  });
  return { customer, order, payment, itemId: String(order.items[0]!._id), createdAt: now };
}

async function createReturnRequest(input: {
  orderId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  paymentId: mongoose.Types.ObjectId;
  orderItemId: mongoose.Types.ObjectId;
  sku: string;
  amountVnd: bigint;
}) {
  return CustomerReturnRequest.create({
    orderId: input.orderId,
    customerId: input.customerId,
    paymentId: input.paymentId,
    type: 'RETURN_DELIVERED',
    idempotencyKey: `TEST_ONLY_RETURN_REQUEST_${input.orderId}`,
    requestFingerprint: 'a'.repeat(64),
    status: 'REFUND_PENDING',
    lines: [
      {
        orderItemId: input.orderItemId,
        sku: input.sku,
        orderedQty: 1n,
        requestedQty: 1n,
        approvedQty: 1n,
        receivedQty: 1n,
        acceptedQty: 1n,
        unitPaidVnd: input.amountVnd,
        linePaidVnd: input.amountVnd,
        reason: 'DEFECTIVE_PRODUCT',
        description: 'TEST_ONLY return fixture',
        explanation: '',
        visibleDefect: false,
        evidenceIds: [],
      },
    ],
    history: [],
    version: 0,
  });
}

test('Admin order financial read distinguishes COD collection, both refund sources, empty history and permission gates', async () => {
  await startCheckoutApiTest();
  try {
    const [customer, staff, admin] = await Promise.all([
      createCheckoutUser('CUSTOMER'),
      createCheckoutUser('STAFF'),
      createCheckoutUser('ADMIN'),
    ]);
    adminId = String(admin._id);
    shippingFixture = await seedTestOnlyShippingFixture({ actorId: adminId });
    [customerSession, staffSession, adminSession] = await Promise.all([
      loginCheckoutUser(customer.email),
      loginCheckoutUser(staff.email),
      loginCheckoutUser(admin.email),
    ]);

    const unpaid = await createFixtureOrder({ orderCode: 'FINANCE-COD-UNPAID' });
    const paid = await createFixtureOrder({
      orderCode: 'FINANCE-COD-PAID',
      status: 'COMPLETED',
      paymentStatus: 'PAID',
      collectedVnd: 1_100n,
    });
    const empty = await createFixtureOrder({ orderCode: 'FINANCE-REFUND-EMPTY' });
    const returned = await createFixtureOrder({
      orderCode: 'FINANCE-RETURN-REFUND',
      status: 'COMPLETED',
      paymentStatus: 'PAID',
      collectedVnd: 1_100n,
    });
    returned.customer.displayName = 'TEST_ONLY Return Customer Search';
    await returned.customer.save();
    const overlap = await createFixtureOrder({
      orderCode: 'FINANCE-REFUND-OVERLAP',
      status: 'CANCELLED',
      paymentStatus: 'PAID',
      collectedVnd: 1_100n,
    });
    const missingHistory = await createFixtureOrder({ orderCode: 'FINANCE-HISTORY-MISSING' });
    unpaidOrderId = String(unpaid.order._id);
    paidOrderId = String(paid.order._id);
    emptyOrderId = String(empty.order._id);
    returnOrderId = String(returned.order._id);
    overlapOrderId = String(overlap.order._id);
    missingHistoryOrderId = String(missingHistory.order._id);

    const receiptEvent = await PaymentEvent.create({
      eventKind: 'VERIFIED_RECEIPT',
      provider: 'TEST_ONLY_PROVIDER',
      providerAccountScope: 'TEST_ONLY_SCOPE',
      providerTransactionId: 'TEST_ONLY-COD-COLLECTED-001',
      source: 'TEST_ONLY',
      paymentId: paid.payment._id,
      orderId: paid.order._id,
      amountVnd: 1_100n,
      currency: 'VND',
      receivedAt: paid.createdAt,
      verifiedAt: paid.createdAt,
      processingStatus: 'PROCESSED',
      claimState: 'CLAIMED',
      claimedOrderId: paid.order._id,
    });

    const caseTransferId = new Types.ObjectId();
    const partialCase = await RefundCase.create({
      orderId: paid.order._id,
      paymentId: paid.payment._id,
      receiptEventIds: [receiptEvent._id],
      targetAmountVnd: 500n,
      amountRefundedVnd: 200n,
      reason: 'PD05_SURPLUS',
      status: 'PARTIALLY_REFUNDED',
      createdBy: admin._id,
      eventIds: [caseTransferId],
      version: 1,
    });
    await PaymentEvent.create({
      _id: caseTransferId,
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      provider: 'ADMIN_MANUAL',
      providerAccountScope: 'TEST_ONLY_REFUND_SCOPE',
      providerEventId: 'TEST_ONLY-REFUND-EVENT-001',
      source: 'TEST_ONLY',
      paymentId: paid.payment._id,
      orderId: paid.order._id,
      refundCaseId: partialCase._id,
      bankReference: 'TEST_ONLY-REFUND-REFERENCE-001',
      amountVnd: 200n,
      currency: 'VND',
      verifiedAt: paid.createdAt,
      processingStatus: 'PROCESSED',
      claimState: 'UNCLAIMED',
    });
    await RefundAttempt.create({
      paymentId: paid.payment._id,
      orderId: paid.order._id,
      targetKind: 'CASE',
      targetId: partialCase._id,
      amountVnd: 300n,
      requestId: 'TEST_ONLY-PENDING-REFUND-ATTEMPT',
      idempotencyKey: 'TEST_ONLY-PENDING-REFUND-KEY',
      actorId: admin._id,
      tmnCode: 'TEST_ONLY',
      txnRef: 'TEST_ONLY',
      transactionNo: 'TEST_ONLY',
      transactionDate: '20261115120000',
      transactionType: '02',
      orderInfo: 'TEST_ONLY refund attempt',
      status: 'UNKNOWN',
    });

    const returnRequest = await createReturnRequest({
      orderId: returned.order._id,
      customerId: returned.customer._id,
      paymentId: returned.payment._id,
      orderItemId: returned.order.items[0]!._id,
      sku: returned.order.items[0]!.sku,
      amountVnd: 300n,
    });
    const returnTransferId = new Types.ObjectId();
    const returnObligation = await ReturnRefundObligation.create({
      requestId: returnRequest._id,
      orderId: returned.order._id,
      paymentId: returned.payment._id,
      targetAmountVnd: 300n,
      amountRefundedVnd: 300n,
      lines: [{ orderItemId: returned.order.items[0]!._id, quantity: 1n, amountVnd: 300n }],
      shippingAmountVnd: 0n,
      status: 'REFUNDED',
      refundEventIds: [returnTransferId],
      refundConfirmedBy: admin._id,
      refundedAt: returned.createdAt,
      version: 1,
    });
    await PaymentEvent.create({
      _id: returnTransferId,
      eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED',
      provider: 'ADMIN_MANUAL',
      providerAccountScope: 'TEST_ONLY_REFUND_SCOPE',
      providerEventId: 'TEST_ONLY-RETURN-REFUND-EVENT-001',
      source: 'TEST_ONLY',
      paymentId: returned.payment._id,
      orderId: returned.order._id,
      returnRefundObligationId: returnObligation._id,
      bankReference: 'TEST_ONLY-RETURN-REFERENCE-001',
      amountVnd: 300n,
      currency: 'VND',
      verifiedAt: returned.createdAt,
      processingStatus: 'PROCESSED',
      claimState: 'UNCLAIMED',
    });

    const sharedTransferId = new Types.ObjectId();
    const overlapCase = await RefundCase.create({
      orderId: overlap.order._id,
      paymentId: overlap.payment._id,
      receiptEventIds: [],
      targetAmountVnd: 400n,
      amountRefundedVnd: 100n,
      reason: 'PAYMENT_AFTER_CANCELLATION',
      status: 'PARTIALLY_REFUNDED',
      createdBy: admin._id,
      eventIds: [sharedTransferId],
      version: 1,
    });
    const overlapRequest = await createReturnRequest({
      orderId: overlap.order._id,
      customerId: overlap.customer._id,
      paymentId: overlap.payment._id,
      orderItemId: overlap.order.items[0]!._id,
      sku: overlap.order.items[0]!.sku,
      amountVnd: 400n,
    });
    await ReturnRefundObligation.create({
      requestId: overlapRequest._id,
      orderId: overlap.order._id,
      paymentId: overlap.payment._id,
      targetAmountVnd: 400n,
      amountRefundedVnd: 100n,
      lines: [{ orderItemId: overlap.order.items[0]!._id, quantity: 1n, amountVnd: 400n }],
      shippingAmountVnd: 0n,
      status: 'PARTIALLY_REFUNDED',
      refundEventIds: [sharedTransferId],
      version: 1,
    });
    const orphanOrder = await createFixtureOrder({ orderCode: 'FINANCE-ORPHAN-OBLIGATION' });
    const orphanObligation = await ReturnRefundObligation.create({
      requestId: new Types.ObjectId(),
      orderId: orphanOrder.order._id,
      paymentId: orphanOrder.payment._id,
      targetAmountVnd: 400n,
      amountRefundedVnd: 0n,
      lines: [{ orderItemId: orphanOrder.order.items[0]!._id, quantity: 1n, amountVnd: 400n }],
      shippingAmountVnd: 0n,
      status: 'PENDING',
      refundEventIds: [],
      version: 0,
    });
    await PaymentEvent.create({
      _id: sharedTransferId,
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      provider: 'ADMIN_MANUAL',
      providerAccountScope: 'TEST_ONLY_REFUND_SCOPE',
      providerEventId: 'TEST_ONLY-OVERLAP-REFUND-EVENT-001',
      source: 'TEST_ONLY',
      paymentId: overlap.payment._id,
      orderId: overlap.order._id,
      refundCaseId: overlapCase._id,
      bankReference: 'TEST_ONLY-OVERLAP-REFERENCE-001',
      amountVnd: 100n,
      currency: 'VND',
      verifiedAt: overlap.createdAt,
      processingStatus: 'PROCESSED',
      claimState: 'UNCLAIMED',
    });
    const missingRefund = await RefundCase.create({
      orderId: missingHistory.order._id,
      paymentId: missingHistory.payment._id,
      receiptEventIds: [],
      targetAmountVnd: 500n,
      amountRefundedVnd: 0n,
      reason: 'PAYMENT_AFTER_EXPIRY',
      status: 'PENDING_REVIEW',
      createdBy: admin._id,
      eventIds: [],
      version: 0,
    });
    await Order.collection.updateOne({ _id: missingHistory.order._id }, { $unset: { subtotalVnd: 1 } });
    await RefundCase.collection.updateOne({ _id: missingRefund._id }, { $unset: { targetAmountVnd: 1 } });

    const sourceSnapshot = {
      order: await Order.findById(paid.order._id).lean().exec(),
      payment: await Payment.findById(paid.payment._id).lean().exec(),
      refund: await RefundCase.findById(partialCase._id).lean().exec(),
      eventCount: await PaymentEvent.countDocuments({ orderId: paid.order._id }),
    };
    assert.equal((await checkoutApiRequest(`/api/admin/orders/${unpaidOrderId}`, 'GET')).status, 401);
    assert.equal(
      (await checkoutApiRequest(`/api/admin/orders/${unpaidOrderId}`, 'GET', undefined, customerSession))
        .status,
      403,
    );
    assert.equal(
      (await checkoutApiRequest(`/api/admin/orders/${unpaidOrderId}`, 'GET', undefined, staffSession)).status,
      403,
    );

    const unpaidResponse = await checkoutApiRequest(
      `/api/admin/orders/${unpaidOrderId}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(unpaidResponse.status, 200);
    const unpaidBody = (await unpaidResponse.json()) as { order: AdminOrder };
    assert.equal(unpaidBody.order.financialSummary.collection.method, 'COD');
    assert.equal(unpaidBody.order.financialSummary.collection.status, 'UNPAID');
    assert.equal(unpaidBody.order.financialSummary.collection.receivedAmountVnd, '0');

    const paidResponse = await checkoutApiRequest(
      `/api/admin/orders/${paidOrderId}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(paidResponse.status, 200);
    const paidBody = (await paidResponse.json()) as { order: AdminOrder };
    assert.equal(paidBody.order.financialSummary.receivable.subtotalVnd, '1000');
    assert.equal(paidBody.order.financialSummary.receivable.shippingFeeVnd, '100');
    assert.equal(paidBody.order.financialSummary.receivable.totalVnd, '1100');
    assert.equal(
      paidBody.order.financialSummary.collection.receivedAmountVnd,
      '1100',
      JSON.stringify(paidBody.order.financialSummary.collection),
    );
    assert.equal(paidBody.order.financialSummary.refund.targetAmountVnd, '500');
    assert.equal(paidBody.order.financialSummary.refund.refundedAmountVnd, '200');
    assert.equal(paidBody.order.financialSummary.refund.remainingAmountVnd, '300');
    assert.equal(paidBody.order.financialSummary.refund.records[0].kind, 'CASE');

    const returnResponse = await checkoutApiRequest(
      `/api/admin/orders/${returnOrderId}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(returnResponse.status, 200);
    const returnBody = (await returnResponse.json()) as { order: AdminOrder };
    assert.equal(returnBody.order.financialSummary.refund.targetAmountVnd, '300');
    assert.equal(returnBody.order.financialSummary.refund.refundedAmountVnd, '300');
    assert.equal(returnBody.order.financialSummary.refund.remainingAmountVnd, '0');
    assert.equal(returnBody.order.financialSummary.refund.records[0].kind, 'RETURN');
    assert.equal(returnBody.order.financialSummary.refund.records[0].requestId, String(returnRequest._id));

    const overlapResponse = await checkoutApiRequest(
      `/api/admin/orders/${overlapOrderId}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(overlapResponse.status, 200);
    const overlapBody = (await overlapResponse.json()) as { order: AdminOrder };
    assert.equal(overlapBody.order.financialSummary.refund.targetAmountVnd, '400');
    assert.equal(overlapBody.order.financialSummary.refund.refundedAmountVnd, '100');
    assert.equal(overlapBody.order.financialSummary.refund.records.length, 2);

    const refundRecordsResponse = await checkoutApiRequest(
      '/api/admin/refunds/records?page=1&limit=10',
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(refundRecordsResponse.status, 200);
    const refundRecordsBody = (await refundRecordsResponse.json()) as {
      refunds: RefundRecords;
      page: number;
      totalItems: number;
    };
    assert.equal(
      refundRecordsBody.totalItems,
      6,
      'CASE and RETURN obligations remain distinct records, including an orphan legacy obligation',
    );
    assert.equal(refundRecordsBody.refunds.filter((record) => record.kind === 'CASE').length, 3);
    assert.equal(refundRecordsBody.refunds.filter((record) => record.kind === 'RETURN').length, 3);
    assert.equal(refundRecordsBody.refunds.filter((record) => record.order?.id === overlapOrderId).length, 2);
    const listedReturnObligation = refundRecordsBody.refunds.find(
      (record) => record.kind === 'RETURN' && record.requestId === String(returnRequest._id),
    );
    assert.ok(listedReturnObligation?.order);
    assert.equal(listedReturnObligation.order.orderCode, 'TEST_ONLY-FINANCE-RETURN-REFUND');
    assert.equal(listedReturnObligation.customerName, returned.customer.displayName);
    const incompleteCase = refundRecordsBody.refunds.find(
      (record) => record.kind === 'CASE' && record.id === String(missingRefund._id),
    );
    assert.ok(incompleteCase);
    assert.equal(incompleteCase.targetAmountVnd, null);
    assert.equal(incompleteCase.remainingAmountVnd, null);
    assert.equal((await checkoutApiRequest('/api/admin/refunds/records?page=1&limit=10', 'GET')).status, 401);
    assert.equal(
      (
        await checkoutApiRequest(
          '/api/admin/refunds/records?page=1&limit=10',
          'GET',
          undefined,
          customerSession,
        )
      ).status,
      403,
    );
    assert.equal(
      (await checkoutApiRequest('/api/admin/refunds/records?page=1&limit=10', 'GET', undefined, staffSession))
        .status,
      403,
    );

    const onlyReturns = await checkoutApiRequest(
      '/api/admin/refunds/records?page=1&limit=10&kind=RETURN',
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(onlyReturns.status, 200);
    const onlyReturnsBody = (await onlyReturns.json()) as {
      refunds: Array<Record<string, unknown>>;
      totalItems: number;
    };
    assert.equal(onlyReturnsBody.totalItems, 3);
    assert.ok(onlyReturnsBody.refunds.every((record) => record.kind === 'RETURN'));
    const byCustomerName = await checkoutApiRequest(
      `/api/admin/refunds/records?page=1&limit=10&q=${encodeURIComponent('Return Customer')}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(byCustomerName.status, 200);
    const byCustomerBody = (await byCustomerName.json()) as {
      refunds: RefundRecords;
      totalItems: number;
    };
    assert.equal(byCustomerBody.totalItems, 1);
    assert.equal(byCustomerBody.refunds[0]?.customerName, returned.customer.displayName);

    const pageOne = await checkoutApiRequest(
      '/api/admin/refunds/records?page=1&limit=2',
      'GET',
      undefined,
      adminSession,
    );
    const pageTwo = await checkoutApiRequest(
      '/api/admin/refunds/records?page=2&limit=2',
      'GET',
      undefined,
      adminSession,
    );
    const pageOneBody = (await pageOne.json()) as { refunds: Array<Record<string, unknown>> };
    const pageTwoBody = (await pageTwo.json()) as { refunds: Array<Record<string, unknown>> };
    assert.equal(pageOneBody.refunds.length, 2);
    assert.equal(pageTwoBody.refunds.length, 2);
    assert.equal(
      new Set([...pageOneBody.refunds, ...pageTwoBody.refunds].map((record) => `${record.kind}:${record.id}`))
        .size,
      4,
    );

    const workspaceResponse = await checkoutApiRequest(
      '/api/admin/refunds/workspace?page=1&limit=50',
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(workspaceResponse.status, 200);
    const workspaceBody = (await workspaceResponse.json()) as {
      records: WorkspaceRecords;
      totalItems: number;
    };
    const unifiedReturn = workspaceBody.records.filter(
      (record) => record.kind === 'RETURN' && record.requestId === String(returnRequest._id),
    );
    assert.equal(
      unifiedReturn.length,
      1,
      'a return request and obligation with a verified requestId form one workspace record',
    );
    assert.ok(unifiedReturn[0].obligationId);
    assert.equal(
      workspaceBody.records.filter((record) => record.kind === 'CASE' && record.order?.id === overlapOrderId)
        .length,
      1,
      'CASE remains independent even when the order also has a return workflow',
    );
    const orphanRecord = workspaceBody.records.find(
      (record) => record.kind === 'UNLINKED_RETURN_OBLIGATION' && record.id === String(orphanObligation._id),
    );
    assert.ok(orphanRecord, 'a broken historical requestId remains visible as an incomplete row');
    assert.equal(orphanRecord.requestId, null);
    const orphanDetailResponse = await checkoutApiRequest(
      `/api/admin/refunds/orphan-obligations/${orphanObligation._id}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(orphanDetailResponse.status, 200);
    const orphanDetail = (await orphanDetailResponse.json()) as {
      obligation: Awaited<
        ReturnType<
          typeof import('../../src/payments/refund-workspace-query.js').getAdminUnlinkedRefundObligation
        >
      >;
    };
    assert.deepEqual(
      orphanDetail.obligation.workflowStages.slice(0, 3).map((step) => step.state),
      ['missing', 'missing', 'missing'],
    );
    assert.equal(
      (await checkoutApiRequest('/api/admin/refunds/workspace?page=1&limit=10', 'GET')).status,
      401,
    );
    assert.equal(
      (
        await checkoutApiRequest(
          '/api/admin/refunds/workspace?page=1&limit=10',
          'GET',
          undefined,
          customerSession,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await checkoutApiRequest(
          '/api/admin/refunds/workspace?page=1&limit=10',
          'GET',
          undefined,
          staffSession,
        )
      ).status,
      403,
    );
    const workspaceReturnsResponse = await checkoutApiRequest(
      '/api/admin/refunds/workspace?page=1&limit=10&kind=RETURN',
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(workspaceReturnsResponse.status, 200);
    const workspaceReturns = (await workspaceReturnsResponse.json()) as {
      records: WorkspaceRecords;
    };
    assert.ok(workspaceReturns.records.every((record) => record.kind !== 'CASE'));
    const workspaceSearchResponse = await checkoutApiRequest(
      `/api/admin/refunds/workspace?page=1&limit=10&kind=RETURN&q=${encodeURIComponent('Return Customer Search')}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(workspaceSearchResponse.status, 200);
    const workspaceSearch = (await workspaceSearchResponse.json()) as {
      totalItems: number;
      records: WorkspaceRecords;
    };
    assert.equal(workspaceSearch.totalItems, 1);
    assert.equal(workspaceSearch.records[0]?.requestId, String(returnRequest._id));
    for (const [recordId, expectedKind] of [
      [String(partialCase._id), 'CASE'],
      [String(orphanObligation._id), 'UNLINKED_RETURN_OBLIGATION'],
    ] as const) {
      const byRecordId = await checkoutApiRequest(
        `/api/admin/refunds/workspace?page=1&limit=10&q=${encodeURIComponent(recordId)}`,
        'GET',
        undefined,
        adminSession,
      );
      assert.equal(byRecordId.status, 200);
      const byRecordIdBody = (await byRecordId.json()) as {
        totalItems: number;
        records: WorkspaceRecords;
      };
      assert.equal(byRecordIdBody.totalItems, 1, `search by record ID finds ${expectedKind}`);
      assert.equal(byRecordIdBody.records[0]?.kind, expectedKind);
    }
    const unifiedPage1 = await checkoutApiRequest(
      '/api/admin/refunds/workspace?page=1&limit=10',
      'GET',
      undefined,
      adminSession,
    );
    const unifiedPage1Body = (await unifiedPage1.json()) as { records: WorkspaceRecords };
    assert.equal(
      new Set(unifiedPage1Body.records.map((record) => `${record.kind}:${record.id}`)).size,
      unifiedPage1Body.records.length,
    );

    await RefundCase.create(
      Array.from({ length: 11 }, (_, index) => ({
        orderId: paid.order._id,
        paymentId: paid.payment._id,
        receiptEventIds: [],
        targetAmountVnd: 100n,
        amountRefundedVnd: 0n,
        reason: 'PD05_SURPLUS' as const,
        status: 'PENDING_REVIEW' as const,
        createdBy: admin._id,
        eventIds: [],
        version: 0,
        notes: `TEST_ONLY unified pagination ${index}`,
      })),
    );
    const unifiedPageOneResponse = await checkoutApiRequest(
      '/api/admin/refunds/workspace?page=1&limit=10',
      'GET',
      undefined,
      adminSession,
    );
    const unifiedPageTwoResponse = await checkoutApiRequest(
      '/api/admin/refunds/workspace?page=2&limit=10',
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(unifiedPageOneResponse.status, 200);
    assert.equal(unifiedPageTwoResponse.status, 200);
    const unifiedPageOne = (await unifiedPageOneResponse.json()) as {
      records: WorkspaceRecords;
      totalItems: number;
    };
    const unifiedPageTwo = (await unifiedPageTwoResponse.json()) as {
      records: WorkspaceRecords;
      totalItems: number;
    };
    assert.equal(unifiedPageOne.totalItems, unifiedPageTwo.totalItems);
    assert.equal(unifiedPageOne.records.length, 10);
    assert.ok(unifiedPageTwo.records.length > 0);
    assert.equal(
      new Set(
        [...unifiedPageOne.records, ...unifiedPageTwo.records].map((record) => `${record.kind}:${record.id}`),
      ).size,
      unifiedPageOne.records.length + unifiedPageTwo.records.length,
      'server-side merge pagination must not duplicate a record across pages',
    );

    const emptyResponse = await checkoutApiRequest(
      `/api/admin/orders/${emptyOrderId}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(emptyResponse.status, 200);
    const emptyBody = (await emptyResponse.json()) as { order: AdminOrder };
    assert.deepEqual(emptyBody.order.financialSummary.refund, {
      dataState: 'NONE',
      targetAmountVnd: '0',
      refundedAmountVnd: '0',
      remainingAmountVnd: '0',
      records: [],
    });

    const missingHistoryResponse = await checkoutApiRequest(
      `/api/admin/orders/${missingHistoryOrderId}`,
      'GET',
      undefined,
      adminSession,
    );
    assert.equal(missingHistoryResponse.status, 200);
    const missingHistoryBody = (await missingHistoryResponse.json()) as { order: AdminOrder };
    assert.equal(missingHistoryBody.order.financialSummary.receivable.subtotalVnd, null);
    assert.equal(missingHistoryBody.order.financialSummary.receivable.shippingFeeVnd, '100');
    assert.equal(missingHistoryBody.order.financialSummary.refund.targetAmountVnd, null);
    assert.equal(missingHistoryBody.order.financialSummary.refund.refundedAmountVnd, '0');
    assert.equal(missingHistoryBody.order.financialSummary.refund.remainingAmountVnd, null);

    assert.deepEqual(
      {
        order: await Order.findById(paid.order._id).lean().exec(),
        payment: await Payment.findById(paid.payment._id).lean().exec(),
        refund: await RefundCase.findById(partialCase._id).lean().exec(),
        eventCount: await PaymentEvent.countDocuments({ orderId: paid.order._id }),
      },
      sourceSnapshot,
      'Admin detail GET must not mutate source financial or order records',
    );
  } finally {
    await stopCheckoutApiTest();
  }
});

test('a required refund-source query failure is an API error, never a successful empty summary', async () => {
  await startCheckoutApiTest();
  try {
    const admin = await createCheckoutUser('ADMIN');
    adminId = String(admin._id);
    shippingFixture = await seedTestOnlyShippingFixture({ actorId: adminId });
    adminSession = await loginCheckoutUser(admin.email);
    const orderFixture = await createFixtureOrder({ orderCode: 'FINANCE-QUERY-FAIL' });
    const obligationModel: { find: unknown } = ReturnRefundObligation;
    const originalFind = obligationModel.find;
    obligationModel.find = () => {
      throw new Error('List projection must not query ReturnRefundObligation.');
    };
    try {
      const listResponse = await checkoutApiRequest(
        '/api/admin/orders?page=1&limit=100',
        'GET',
        undefined,
        adminSession,
      );
      assert.equal(listResponse.status, 200);
      const listBody = (await listResponse.json()) as { orders: Array<Record<string, unknown>> };
      assert.equal(listBody.orders.length, 1);
      assert.equal('financialSummary' in listBody.orders[0]!, false);
    } finally {
      obligationModel.find = originalFind;
    }
    obligationModel.find = () => ({
      sort() {
        return this;
      },
      lean() {
        return this;
      },
      exec() {
        return Promise.reject(new Error('TEST_ONLY query failure'));
      },
    });
    try {
      const response = await checkoutApiRequest(
        `/api/admin/orders/${String(orderFixture.order._id)}`,
        'GET',
        undefined,
        adminSession,
      );
      assert.equal(response.status, 503);
      const body = (await response.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'ORDERING_UNAVAILABLE');
    } finally {
      obligationModel.find = originalFind;
    }
  } finally {
    await stopCheckoutApiTest();
  }
});

type AdminOrder = Awaited<ReturnType<typeof import('../../src/orders/order-query-service.js').getAdminOrder>>;
type RefundRecords = Awaited<
  ReturnType<typeof import('../../src/payments/payment-admin-service.js').listAdminRefundRecords>
>['refunds'];
type WorkspaceRecords = Awaited<
  ReturnType<typeof import('../../src/payments/refund-workspace-query.js').listAdminRefundWorkspace>
>['records'];
