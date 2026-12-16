import { Types } from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import PaymentReconciliation from '../models/PaymentReconciliation.js';
import RefundCase from '../models/RefundCase.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import User from '../models/User.js';
import { orderNotFound } from '../orders/order-errors.js';
import {
  clampAdminPaymentPage,
  parseAdminPaymentSearch,
  parseAdminRefundRecordSearch,
  parseAdminRefundSearch,
} from './payment-search.js';

function eventDto(
  event: import('mongoose').Require_id<import('mongoose').InferSchemaType<typeof PaymentEvent.schema>>,
) {
  return {
    id: String(event._id),
    eventKind: event.eventKind,
    source: event.source,
    provider: event.provider,
    providerAccountScope: event.providerAccountScope ?? null,
    providerEventId: event.providerEventId ?? null,
    providerTransactionId: event.providerTransactionId ?? null,
    receivingAccountScope: event.receivingAccountScope ?? null,
    orderMemo: event.orderMemo ?? null,
    bankReference:
      event.bankReference ??
      (event.eventKind === 'PROVIDER_REFUND_CONFIRMED' ? event.providerTransactionId : null) ??
      null,
    refundSuccessEvidence: event.refundSuccessEvidence ?? null,
    refundMethod: event.refundMethod ?? null,
    cashVoucherCode: event.cashVoucherCode ?? null,
    refundEvidenceIds: (event.refundEvidenceIds ?? []).map(String),
    refundNote: event.refundNote ?? null,
    amountVnd: event.amountVnd === null || event.amountVnd === undefined ? null : String(event.amountVnd),
    currency: event.currency,
    receivedAt: event.receivedAt?.toISOString() ?? null,
    notificationReceivedAt: event.notificationReceivedAt?.toISOString() ?? null,
    verifiedAt: event.verifiedAt?.toISOString() ?? null,
    rawProviderPaidAt: event.rawProviderPaidAt ?? null,
    paidTimeProvenance: event.paidTimeProvenance ?? null,
    refundCaseId: event.refundCaseId ? String(event.refundCaseId) : null,
    claimState: event.claimState,
    reasonCode: event.reasonCode ?? null,
    actorId: event.actorId ? String(event.actorId) : null,
    demoOnly: event.demoOnly === true,
  };
}

async function paymentAdminDto(
  payment: import('mongoose').Require_id<import('mongoose').InferSchemaType<typeof Payment.schema>>,
) {
  const order = await Order.findById(payment.orderId).lean().exec();
  if (!order) throw orderNotFound();
  const [attempts, reconciliations, refunds, events] = await Promise.all([
    PaymentAttempt.find({ paymentId: payment._id }).sort({ createdAt: 1, _id: 1 }).lean().exec(),
    PaymentReconciliation.find({ paymentId: payment._id }).sort({ createdAt: 1, _id: 1 }).lean().exec(),
    RefundCase.find({ paymentId: payment._id }).sort({ createdAt: 1, _id: 1 }).lean().exec(),
    PaymentEvent.find({
      $or: [
        { paymentId: payment._id },
        { orderId: order._id },
        { claimedOrderId: order._id },
        {
          refundCaseId: {
            $in: (await RefundCase.find({ paymentId: payment._id }).select('_id').lean().exec()).map(
              (entry) => entry._id,
            ),
          },
        },
        {
          reconciliationId: {
            $in: (
              await PaymentReconciliation.find({ paymentId: payment._id }).select('_id').lean().exec()
            ).map((entry) => entry._id),
          },
        },
      ],
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec(),
  ]);
  return {
    id: String(payment._id),
    demoOnly: payment.demoOnly === true,
    order: {
      id: String(order._id),
      orderCode: order.orderCode,
      demoOnly: order.demoOnly === true,
      status: order.status,
      version: order.version,
      customerId: String(order.customerId),
      totalVnd: String(order.totalVnd),
      createdAt: order.createdAt.toISOString(),
      paymentDueAt: order.paymentDueAt?.toISOString() ?? order.paymentExpiresAt?.toISOString() ?? null,
      verificationEndsAt: order.verificationEndsAt?.toISOString() ?? null,
    },
    customerId: String(payment.customerId),
    method: payment.method,
    providerId: payment.providerId ?? null,
    status: payment.status,
    amountDueVnd: String(payment.amountDueVnd),
    verifiedReceivedAmountVnd: String(payment.verifiedReceivedAmountVnd),
    deadlinePolicyVersion: payment.deadlinePolicyVersion,
    paymentDueAt: payment.paymentDueAt?.toISOString() ?? null,
    verificationEndsAt: payment.verificationEndsAt?.toISOString() ?? null,
    settlementTiming: payment.settlementTiming ?? null,
    version: payment.version,
    attempts: attempts.map((attempt) => ({
      id: String(attempt._id),
      attemptId: attempt.attemptId,
      method: attempt.method,
      providerId: attempt.providerId ?? null,
      status: attempt.status,
      demoOnly: attempt.demoOnly === true,
      providerRequestReference: attempt.providerRequestReference ?? null,
      providerTransactionId: attempt.providerTransactionId ?? null,
      createdAt: attempt.createdAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      lastCheckedAt: attempt.lastCheckedAt?.toISOString() ?? null,
      resolvedAt: attempt.resolvedAt?.toISOString() ?? null,
      nextStatusCheckAt: attempt.nextStatusCheckAt?.toISOString() ?? null,
      failureCode: attempt.failureCode ?? null,
    })),
    receipts: events.filter((event) => event.eventKind === 'VERIFIED_RECEIPT').map(eventDto),
    reconciliations: reconciliations.map((entry) => ({
      id: String(entry._id),
      status: entry.status,
      receiptEventIds: entry.receiptEventIds.map(String),
      amountDueVnd: String(entry.amountDueVnd),
      verifiedReceiptTotalVnd: String(entry.verifiedReceiptTotalVnd),
      surplusVnd: String(entry.surplusVnd),
      expectedOrderVersion: entry.expectedOrderVersion,
      createdAt: entry.createdAt.toISOString(),
      resolvedAt: entry.resolvedAt?.toISOString() ?? null,
      reason: entry.reason,
      resolution: entry.resolution,
      version: entry.version,
    })),
    refunds: refunds.map((refund) => ({
      id: String(refund._id),
      status: refund.status,
      reason: refund.reason,
      demoOnly: refund.demoOnly === true,
      targetAmountVnd: String(refund.targetAmountVnd),
      amountRefundedVnd: String(refund.amountRefundedVnd),
      remainingAmountVnd: (refund.targetAmountVnd - refund.amountRefundedVnd).toString(),
      receiptEventIds: refund.receiptEventIds.map(String),
      createdAt: refund.createdAt.toISOString(),
      refundedAt: refund.refundedAt?.toISOString() ?? null,
    })),
    refundTransfers: events
      .filter((event) => ['REFUND_TRANSFER_CONFIRMED', 'PROVIDER_REFUND_CONFIRMED'].includes(event.eventKind))
      .map(eventDto),
  };
}

export async function listAdminPayments(query: Record<string, unknown> = {}) {
  const parsed = parseAdminPaymentSearch(query);
  const filter: Record<string, unknown> = {};
  if (parsed.status) filter.status = parsed.status;
  if (parsed.method) filter.method = parsed.method;
  if (parsed.createdAt) filter.createdAt = parsed.createdAt;
  if (parsed.orderCodePattern) {
    const matchingOrders = await Order.find({ orderCode: parsed.orderCodePattern })
      .select('_id')
      .lean()
      .exec();
    const orderIds = matchingOrders.map((order) => order._id);
    if (orderIds.length === 0) filter.orderId = { $in: [] };
    else filter.orderId = { $in: orderIds };
  }
  const totalItems = await Payment.countDocuments(filter).exec();
  const page = clampAdminPaymentPage(parsed.page, totalItems, parsed.limit);
  const records = await Payment.find(filter)
    .sort({ updatedAt: -1, _id: -1 })
    .skip((page - 1) * parsed.limit)
    .limit(parsed.limit)
    .lean()
    .exec();
  return {
    payments: await Promise.all(records.map(paymentAdminDto)),
    page,
    limit: parsed.limit,
    totalItems,
    totalPages: Math.ceil(totalItems / parsed.limit),
  };
}

export async function getAdminPayment(paymentId: string) {
  if (!Types.ObjectId.isValid(paymentId)) throw orderNotFound();
  const payment = await Payment.findById(paymentId).lean().exec();
  if (!payment) throw orderNotFound();
  return paymentAdminDto(payment);
}

async function refundAdminDto(
  refundCase: import('mongoose').Require_id<import('mongoose').InferSchemaType<typeof RefundCase.schema>>,
) {
  const [order, payment, transfers] = await Promise.all([
    Order.findById(refundCase.orderId).lean().exec(),
    Payment.findById(refundCase.paymentId).lean().exec(),
    PaymentEvent.find({
      refundCaseId: refundCase._id,
      eventKind: { $in: ['REFUND_TRANSFER_CONFIRMED', 'PROVIDER_REFUND_CONFIRMED'] },
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec(),
  ]);
  if (!order || !payment) throw orderNotFound();
  const targetAmountVnd = BigInt(String(refundCase.targetAmountVnd));
  const amountRefundedVnd = BigInt(String(refundCase.amountRefundedVnd));
  const workflowStages = [
    { state: 'not-applicable' },
    { state: 'not-applicable' },
    { state: 'complete' },
    { state: refundCase.status === 'REFUNDED' ? 'complete' : 'pending' },
  ];
  return {
    id: String(refundCase._id),
    status: refundCase.status,
    reason: refundCase.reason,
    demoOnly: refundCase.demoOnly === true,
    targetAmountVnd: targetAmountVnd.toString(),
    amountRefundedVnd: amountRefundedVnd.toString(),
    remainingAmountVnd: (targetAmountVnd - amountRefundedVnd).toString(),
    version: refundCase.version,
    createdAt: refundCase.createdAt.toISOString(),
    refundedAt: refundCase.refundedAt?.toISOString() ?? null,
    workflowStages,
    order: {
      id: String(order._id),
      orderCode: order.orderCode,
      status: order.status,
      version: order.version,
    },
    customerName:
      (await User.findById(order.customerId).select('_id displayName').lean().exec())?.displayName ?? null,
    payment: {
      id: String(payment._id),
      method: payment.method,
      providerId: payment.providerId ?? null,
      demoOnly: payment.demoOnly === true,
      status: payment.status,
    },
    receiptEventIds: refundCase.receiptEventIds.map(String),
    transfers: transfers.map(eventDto),
  };
}

export async function listAdminRefunds(query: Record<string, unknown> = {}) {
  const parsed = parseAdminRefundSearch(query);
  const filter: Record<string, unknown> = {};
  if (parsed.status) filter.status = parsed.status;
  if (parsed.reason) filter.reason = parsed.reason;
  if (parsed.createdAt) filter.createdAt = parsed.createdAt;
  if (parsed.orderCodePattern) {
    const matches = await Order.find({ orderCode: parsed.orderCodePattern }).select('_id').lean().exec();
    const orderIds = matches.map((order) => order._id);
    filter.orderId = { $in: orderIds };
  }
  const totalItems = await RefundCase.countDocuments(filter).exec();
  const page = clampAdminPaymentPage(parsed.page, totalItems, parsed.limit);
  const records = await RefundCase.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * parsed.limit)
    .limit(parsed.limit)
    .lean()
    .exec();
  return {
    refunds: await Promise.all(records.map(refundAdminDto)),
    page,
    limit: parsed.limit,
    totalItems,
    totalPages: Math.ceil(totalItems / parsed.limit),
  };
}

export async function getAdminRefund(refundCaseId: string) {
  if (!Types.ObjectId.isValid(refundCaseId)) throw orderNotFound();
  const refundCase = await RefundCase.findById(refundCaseId).lean().exec();
  if (!refundCase) throw orderNotFound();
  return refundAdminDto(refundCase);
}

export async function listAdminRefundRecords(query: Record<string, unknown> = {}) {
  const parsed = parseAdminRefundRecordSearch(query);
  const orderFilter: Record<string, unknown> = {};
  if (parsed.orderCodePattern) orderFilter.orderCode = parsed.orderCodePattern;
  const orders = parsed.orderCodePattern
    ? await Order.find(orderFilter).select('_id customerId').lean().exec()
    : [];
  const nameMatches = parsed.orderCodePattern
    ? await User.find({ role: 'CUSTOMER', displayName: parsed.orderCodePattern }).select('_id').lean().exec()
    : [];
  const customerIds = nameMatches.map((user) => user._id);
  const matchedOrders = customerIds.length
    ? await Order.find({ customerId: { $in: customerIds } })
        .select('_id')
        .lean()
        .exec()
    : [];
  const orderIds = [...orders, ...matchedOrders].map((order) => order._id);
  const noMatches = Boolean(parsed.orderCodePattern) && orderIds.length === 0;
  const caseFilter: Record<string, unknown> = {};
  const obligationFilter: Record<string, unknown> = {};
  if (parsed.status === 'PENDING_REVIEW') caseFilter.status = 'PENDING_REVIEW';
  else if (parsed.status === 'PENDING') obligationFilter.status = 'PENDING';
  else if (parsed.status) {
    caseFilter.status = parsed.status;
    obligationFilter.status = parsed.status;
  }
  if (parsed.createdAt) {
    caseFilter.createdAt = parsed.createdAt;
    obligationFilter.createdAt = parsed.createdAt;
  }
  if (noMatches) {
    caseFilter.orderId = { $in: [] };
    obligationFilter.orderId = { $in: [] };
  } else if (parsed.orderCodePattern) {
    caseFilter.orderId = { $in: orderIds };
    obligationFilter.orderId = { $in: orderIds };
  }
  if (parsed.kind === 'CASE') obligationFilter._id = { $in: [] };
  if (parsed.kind === 'RETURN') caseFilter._id = { $in: [] };

  const [caseCount, obligationCount] = await Promise.all([
    RefundCase.countDocuments(caseFilter).exec(),
    ReturnRefundObligation.countDocuments(obligationFilter).exec(),
  ]);
  const totalItems = caseCount + obligationCount;
  const totalPages = Math.ceil(totalItems / parsed.limit);
  const page = Math.min(parsed.page, Math.max(totalPages, 1));
  const offset = (page - 1) * parsed.limit;
  const candidateCount = offset + parsed.limit;
  const [cases, obligations] = await Promise.all([
    RefundCase.find(caseFilter).sort({ createdAt: -1, _id: -1 }).limit(candidateCount).lean().exec(),
    ReturnRefundObligation.find(obligationFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(candidateCount)
      .lean()
      .exec(),
  ]);
  const merged = [
    ...cases.map((entry) => ({
      kind: 'CASE' as const,
      id: entry._id,
      createdAt: entry.createdAt,
      source: entry,
    })),
    ...obligations.map((entry) => ({
      kind: 'RETURN' as const,
      id: entry._id,
      createdAt: entry.createdAt,
      source: entry,
    })),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || String(b.id).localeCompare(String(a.id)))
    .slice(offset, offset + parsed.limit);

  const orderIdsForPage = merged.map((entry) => entry.source.orderId);
  const [pageOrders, pageRequests] = await Promise.all([
    Order.find({ _id: { $in: orderIdsForPage } })
      .select('_id orderCode status customerId demoOnly')
      .lean()
      .exec(),
    CustomerReturnRequest.find({
      _id: {
        $in: merged.filter((entry) => entry.kind === 'RETURN').map((entry) => entry.source.requestId),
      },
    })
      .select('_id type reason lines')
      .lean()
      .exec(),
  ]);
  const pageCustomers = await User.find({
    _id: { $in: pageOrders.map((order) => order.customerId) },
    role: 'CUSTOMER',
  })
    .select('_id displayName')
    .lean()
    .exec();
  const orderById = new Map(pageOrders.map((order) => [String(order._id), order]));
  const customerById = new Map(pageCustomers.map((user) => [String(user._id), user.displayName]));
  const requestById = new Map(pageRequests.map((request) => [String(request._id), request]));
  const refunds = merged.map((entry) => {
    const source = entry.source;
    const order = orderById.get(String(source.orderId));
    const targetAmount =
      typeof source.targetAmountVnd === 'bigint' && source.targetAmountVnd >= 0n
        ? source.targetAmountVnd
        : null;
    const amountRefunded =
      typeof source.amountRefundedVnd === 'bigint' && source.amountRefundedVnd >= 0n
        ? source.amountRefundedVnd
        : null;
    const request = entry.kind === 'RETURN' ? requestById.get(String(entry.source.requestId)) : null;
    const reason =
      entry.kind === 'CASE'
        ? entry.source.reason
        : request?.type === 'CANCEL_PAID_BEFORE_SHIPPING'
          ? `Hủy đơn đã thanh toán${request.reason ? `: ${request.reason}` : ''}`
          : request?.type === 'RETURN_DELIVERED'
            ? [...new Set((request.lines ?? []).map((line) => line.reason))].join(', ')
            : 'Chưa có dữ liệu';
    return {
      kind: entry.kind,
      id: String(source._id),
      status: source.status,
      reason,
      demoOnly: ('demoOnly' in source && source.demoOnly === true) || order?.demoOnly === true,
      targetAmountVnd: targetAmount?.toString() ?? null,
      amountRefundedVnd: amountRefunded?.toString() ?? null,
      remainingAmountVnd:
        targetAmount !== null && amountRefunded !== null && amountRefunded <= targetAmount
          ? (targetAmount - amountRefunded).toString()
          : null,
      createdAt: source.createdAt?.toISOString?.() ?? null,
      order: order ? { id: String(order._id), orderCode: order.orderCode, status: order.status } : null,
      customerName: order ? (customerById.get(String(order.customerId)) ?? null) : null,
      requestId: entry.kind === 'RETURN' ? String(entry.source.requestId) : null,
    };
  });
  return { refunds, page, limit: parsed.limit, totalItems, totalPages };
}
