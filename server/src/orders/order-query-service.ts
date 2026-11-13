import { Types } from 'mongoose';
import Order from '../models/Order.js';
import InventoryReservation from '../models/InventoryReservation.js';
import InventoryIssue from '../models/InventoryIssue.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import PaymentReconciliation from '../models/PaymentReconciliation.js';
import RefundCase from '../models/RefundCase.js';
import CustomerReturnRequest, { ACTIVE_RETURN_REQUEST_STATUSES } from '../models/CustomerReturnRequest.js';
import { ORDER_STATUSES, type OrderStatus } from './order-validation.js';
import { orderInvalid, orderNotFound } from './order-errors.js';
import { expireDueOrdersForOwner, expirePendingOrder } from './order-expiry-service.js';
import { clampPage, diacriticInsensitiveRegex, parseDateRange } from '../search-query.js';

interface OrderListQuery {
  page?: unknown;
  limit?: unknown;
  status?: unknown;
  search?: unknown;
  q?: unknown;
  from?: unknown;
  to?: unknown;
}

function parsePositiveQuery(value: unknown, fallback: number, maximum: number, label: string): number {
  if (value === undefined) return fallback;
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) throw orderInvalid(`${label} không hợp lệ.`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) throw orderInvalid(`${label} vượt giới hạn cho phép.`);
  return parsed;
}

function parseStatus(value: unknown): OrderStatus | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !ORDER_STATUSES.includes(value as OrderStatus)) throw orderInvalid('Trạng thái đơn hàng không hợp lệ.');
  return value as OrderStatus;
}

function parseSearch(value: unknown): RegExp | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length > 80) throw orderInvalid('Từ khóa tìm kiếm không hợp lệ.');
  return diacriticInsensitiveRegex(value.trim());
}

async function orderDto(order: any) {
  const isV1DeadlinePolicy = order.deadlinePolicyVersion === '008_V1';
  const payment = await Payment.findOne({ orderId: order._id }).lean().exec();
  const paymentAttempts = payment
    ? await PaymentAttempt.find({ paymentId: payment._id }).sort({ createdAt: 1, _id: 1 }).lean().exec()
    : [];
  const refundCases = await RefundCase.find({ orderId: order._id }).sort({ createdAt: 1, _id: 1 }).lean().exec();
  const reconciliationCases = payment
    ? await PaymentReconciliation.find({ paymentId: payment._id }).sort({ createdAt: 1, _id: 1 }).lean().exec()
    : [];
  const paymentEvents = payment
    ? await PaymentEvent.find({
        $or: [
          { paymentId: payment._id },
          { orderId: order._id },
          { claimedOrderId: order._id },
          { refundCaseId: { $in: refundCases.map((refund) => refund._id) } },
          { reconciliationId: { $in: reconciliationCases.map((reconciliation) => reconciliation._id) } },
        ],
      }).sort({ createdAt: 1, _id: 1 }).lean().exec()
    : [];
  const receipts = paymentEvents.filter((event) => event.eventKind === 'VERIFIED_RECEIPT').map((event) => ({
    id: String(event._id),
    amountVnd: event.amountVnd === null || event.amountVnd === undefined ? null : String(event.amountVnd),
    currency: event.currency,
    receivedAt: event.receivedAt?.toISOString() ?? null,
    notificationReceivedAt: event.notificationReceivedAt?.toISOString() ?? null,
    verifiedAt: event.verifiedAt?.toISOString() ?? null,
    claimState: event.claimState,
    reasonCode: event.reasonCode,
    demoOnly: event.demoOnly === true,
  }));
  const paymentSummary = payment ? {
    id: String(payment._id),
    demoOnly: payment.demoOnly === true,
    method: payment.method,
    providerId: payment.providerId ?? null,
    status: payment.status,
    amountDueVnd: String(payment.amountDueVnd),
    verifiedReceivedAmountVnd: String(payment.verifiedReceivedAmountVnd),
    deadlinePolicyVersion: payment.deadlinePolicyVersion,
    paymentDueAt: payment.paymentDueAt?.toISOString() ?? null,
    verificationEndsAt: payment.verificationEndsAt?.toISOString() ?? null,
    settlementTiming: payment.settlementTiming ?? null,
    attempts: paymentAttempts.map((attempt) => ({
      id: String(attempt._id),
      attemptId: attempt.attemptId,
      method: attempt.method,
      providerId: attempt.providerId ?? null,
      status: attempt.status,
      demoOnly: attempt.demoOnly === true,
      createdAt: attempt.createdAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      lastCheckedAt: attempt.lastCheckedAt?.toISOString() ?? null,
      resolvedAt: attempt.resolvedAt?.toISOString() ?? null,
      failureCode: attempt.failureCode ?? null,
    })),
    receipts,
    reconciliations: reconciliationCases.map((reconciliation) => ({
      id: String(reconciliation._id),
      status: reconciliation.status,
      verifiedReceiptTotalVnd: String(reconciliation.verifiedReceiptTotalVnd),
      surplusVnd: String(reconciliation.surplusVnd),
      resolvedAt: reconciliation.resolvedAt?.toISOString() ?? null,
    })),
  } : null;
  const refundSummary = refundCases.length > 0 ? {
    cases: refundCases.map((refund) => {
      const target = BigInt(String(refund.targetAmountVnd));
      const refunded = BigInt(String(refund.amountRefundedVnd));
      return {
        id: String(refund._id),
        status: refund.status,
        reason: refund.reason,
        demoOnly: refund.demoOnly === true,
        targetAmountVnd: target.toString(),
        amountRefundedVnd: refunded.toString(),
        remainingAmountVnd: (target - refunded).toString(),
        refundedAt: refund.refundedAt?.toISOString() ?? null,
      };
    }),
    transfers: paymentEvents.filter((event) => event.eventKind === 'REFUND_TRANSFER_CONFIRMED').map((event) => ({
      id: String(event._id),
      refundCaseId: event.refundCaseId ? String(event.refundCaseId) : null,
      amountVnd: event.amountVnd === null || event.amountVnd === undefined ? null : String(event.amountVnd),
      reference: event.bankReference,
      confirmedAt: event.verifiedAt?.toISOString() ?? null,
      actorId: event.actorId ? String(event.actorId) : null,
      demoOnly: event.demoOnly === true,
    })),
  } : null;
  return {
    id: String(order._id),
    orderCode: order.orderCode,
    demoOnly: order.demoOnly === true,
    status: order.status,
    version: order.version,
    createdAt: order.createdAt.toISOString(),
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
    deliveryFailure: order.deliveryFailureAction ? { reason: order.deliveryFailureAction.reason, actorId: String(order.deliveryFailureAction.actorId), at: order.deliveryFailureAction.at.toISOString() } : null,
    deadlinePolicyVersion: isV1DeadlinePolicy ? '008_V1' : order.deadlinePolicyVersion === 'COD_V1' ? 'COD_V1' : null,
    simulationProviderId: order.simulationProviderId ?? null,
    paymentExpiresAt: isV1DeadlinePolicy ? null : order.paymentExpiresAt?.toISOString() ?? null,
    paymentDueAt: isV1DeadlinePolicy ? order.paymentDueAt.toISOString() : null,
    verificationEndsAt: isV1DeadlinePolicy ? order.verificationEndsAt.toISOString() : null,
    subtotalVnd: String(order.subtotalVnd),
    shippingFeeVnd: String(order.shippingFeeVnd),
    totalVnd: String(order.totalVnd),
    shippingAddress: {
      recipientName: order.shippingAddress.recipientName,
      phone: order.shippingAddress.phone,
      streetAddress: order.shippingAddress.streetAddress,
      ...(order.shippingAddress.wardCode ? { wardCode: order.shippingAddress.wardCode } : {}),
      ...(order.shippingAddress.wardName ? { wardName: order.shippingAddress.wardName } : {}),
      localityId: String(order.shippingAddress.localityId),
      localityCode: order.shippingAddress.localityCode,
      localityName: order.shippingAddress.localityName,
      catalogVersionId: String(order.shippingAddress.catalogVersionId),
    },
    shippingRateSnapshot: {
      localityId: String(order.shippingRateSnapshot.localityId),
      localityCode: order.shippingRateSnapshot.localityCode,
      localityName: order.shippingRateSnapshot.localityName,
      catalogVersionId: String(order.shippingRateSnapshot.catalogVersionId),
      baseFeeVnd: String(order.shippingRateSnapshot.baseFeeVnd),
      groupSurchargeVnd: String(order.shippingRateSnapshot.groupSurchargeVnd),
      totalShippingFeeVnd: String(order.shippingRateSnapshot.totalShippingFeeVnd),
      rateRevision: order.shippingRateSnapshot.rateRevision,
      groupRevisions: order.shippingRateSnapshot.groupRevisions,
      assignmentRevisions: order.shippingRateSnapshot.assignmentRevisions,
    },
    items: order.items.map((item: any) => ({
      id: String(item._id),
      variantId: String(item.variantId),
      productName: item.productName,
      sku: item.sku,
      attributes: item.attributes instanceof Map ? Object.fromEntries(item.attributes) : item.attributes,
      unitPriceVnd: String(item.unitPriceVnd),
      quantity: String(item.quantity),
      lineTotalVnd: String(item.lineTotalVnd),
      shippingGroup: {
        code: item.shippingGroupSnapshot.groupCode,
        name: item.shippingGroupSnapshot.groupName,
        perUnitSurchargeVnd: String(item.shippingGroupSnapshot.perUnitSurchargeVnd),
        quantityCharged: String(item.shippingGroupSnapshot.quantityCharged),
        surchargeTotalVnd: String(item.shippingGroupSnapshot.surchargeTotalVnd),
      },
    })),
    statusHistory: order.statusHistory.map((entry: any) => ({
      status: entry.status,
      at: entry.at.toISOString(),
      actorId: entry.actorId ? String(entry.actorId) : null,
      reason: entry.reason,
    })),
    paymentSummary,
    refundSummary,
  };
}

function hasPaymentConfirmedProcessingHistory(order: any): boolean {
  let confirmedIndex = -1;
  for (let index = 0; index < order.statusHistory.length; index += 1) {
    if (order.statusHistory[index]?.status === 'CONFIRMED') confirmedIndex = index;
  }
  return confirmedIndex >= 0 && order.statusHistory.slice(confirmedIndex + 1).some((entry: any) => entry.status === 'PROCESSING');
}

async function adminOrderDto(order: any) {
  const reservations = await InventoryReservation.find({ orderId: order._id }).exec();
  const paidCancellationPending = Boolean(await CustomerReturnRequest.exists({ orderId: order._id, type: 'CANCEL_PAID_BEFORE_SHIPPING', status: { $in: ACTIVE_RETURN_REQUEST_STATUSES } }));
  const reservationsByLine = new Map(reservations.map((reservation) => [String(reservation.orderItemId), reservation]));
  const shippingEligible = !paidCancellationPending && order.status === 'PROCESSING' && hasPaymentConfirmedProcessingHistory(order) &&
    reservations.length === order.items.length && order.items.every((item: any) => {
      const reservation = reservationsByLine.get(String(item._id));
      return reservation?.status === 'ALLOCATED' && String(reservation.variantId) === String(item.variantId) &&
        String(reservation.quantity) === String(item.quantity);
    });
  const postedIssue = order.status === 'SHIPPING'
    ? await InventoryIssue.exists({ orderId: order._id, status: 'POSTED' }).exec()
    : null;
  const dto = await orderDto(order);
  return { ...dto, shippingEligible, paidCancellationPending, completionEligible: order.status === 'SHIPPING' && Boolean(postedIssue) };
}

async function listOrders(ownerId: string | undefined, query: OrderListQuery, admin = false) {
  const requestedPage = parsePositiveQuery(query.page, 1, 1_000_000, 'Trang');
  const limit = parsePositiveQuery(query.limit, 20, 100, 'Số dòng');
  const status = parseStatus(query.status);
  const search = parseSearch(query.q ?? query.search);
  const createdAt = parseDateRange(query.from, query.to, orderInvalid);
  await expireDueOrdersForOwner(ownerId);
  const filter: Record<string, unknown> = {};
  if (ownerId) filter.customerId = new Types.ObjectId(ownerId);
  if (status) filter.status = status;
  if (search) filter.orderCode = search;
  if (createdAt) filter.createdAt = createdAt;
  const totalItems = await Order.countDocuments(filter).exec();
  const page = clampPage(requestedPage, totalItems, limit);
  const orders = await Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).exec();
  return {
    orders: admin ? await Promise.all(orders.map(adminOrderDto)) : await Promise.all(orders.map(orderDto)),
    page,
    limit,
    totalItems,
    totalPages: Math.ceil(totalItems / limit),
  };
}

export function listCustomerOrders(customerId: string, query: OrderListQuery = {}) {
  if (!Types.ObjectId.isValid(customerId)) throw orderInvalid('Tài khoản hiện tại không hợp lệ.');
  return listOrders(customerId, query);
}

export function listAdminOrders(query: OrderListQuery = {}) {
  return listOrders(undefined, query, true);
}

export async function getCustomerOrder(customerId: string, orderId: string) {
  if (!Types.ObjectId.isValid(customerId) || !Types.ObjectId.isValid(orderId)) throw orderNotFound();
  const filter = { _id: new Types.ObjectId(orderId), customerId: new Types.ObjectId(customerId) };
  const exists = await Order.exists(filter).exec();
  if (!exists) throw orderNotFound();
  await expirePendingOrder(orderId);
  const order = await Order.findOne(filter).exec();
  if (!order) throw orderNotFound();
  return orderDto(order);
}

export async function getAdminOrder(orderId: string) {
  if (!Types.ObjectId.isValid(orderId)) throw orderNotFound();
  await expirePendingOrder(orderId);
  const order = await Order.findById(orderId).exec();
  if (!order) throw orderNotFound();
  return adminOrderDto(order);
}
