import { Types } from 'mongoose';
import CustomerReturnRequest, { ACTIVE_RETURN_REQUEST_STATUSES } from '../models/CustomerReturnRequest.js';
import ReturnInventoryHandling from '../models/ReturnInventoryHandling.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import Order from '../models/Order.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import Payment from '../models/Payment.js';
import PaymentEvent from '../models/PaymentEvent.js';
import User from '../models/User.js';
import { getReturnEligibility } from './return-eligibility.js';
import { orderInvalid, orderNotFound } from './order-errors.js';
import { clampPage, diacriticInsensitiveRegex, parseDateRange } from '../search-query.js';

async function dto(
  request: import('mongoose').Require_id<
    import('mongoose').InferSchemaType<typeof CustomerReturnRequest.schema>
  >,
  includeInventoryHandling = false,
) {
  const [order, payment, obligation, stockReceipt, handling, customer] = await Promise.all([
    Order.findById(request.orderId).lean().exec(),
    Payment.findById(request.paymentId).lean().exec(),
    ReturnRefundObligation.findOne({ requestId: request._id }).lean().exec(),
    InventoryReceipt.findOne({ returnRequestId: request._id, status: 'POSTED' }).lean().exec(),
    includeInventoryHandling
      ? ReturnInventoryHandling.findOne({ requestId: request._id }).lean().exec()
      : Promise.resolve(null),
    User.findById(request.customerId).select('_id displayName').lean().exec(),
  ]);
  if (!order) throw orderNotFound();
  const transfers = obligation
    ? await PaymentEvent.find({
        _id: { $in: obligation.refundEventIds },
        eventKind: { $in: ['RETURN_REFUND_TRANSFER_CONFIRMED', 'PROVIDER_REFUND_CONFIRMED'] },
      })
        .sort({ verifiedAt: 1, _id: 1 })
        .lean()
        .exec()
    : [];
  const rejected = request.status === 'REJECTED';
  const cancellation = request.type === 'CANCEL_PAID_BEFORE_SHIPPING';
  const inspected = ['REFUND_PENDING', 'COMPLETED'].includes(request.status);
  const workflowStages = [
    { state: rejected ? 'rejected' : request.status === 'SUBMITTED' ? 'pending' : 'complete' },
    { state: cancellation ? 'not-applicable' : rejected ? 'rejected' : inspected ? 'complete' : 'pending' },
    { state: obligation ? 'complete' : rejected ? 'not-applicable' : 'pending' },
    {
      state: !obligation
        ? rejected
          ? 'not-applicable'
          : 'pending'
        : obligation.status === 'REFUNDED'
          ? 'complete'
          : 'pending',
    },
  ];
  return {
    id: String(request._id),
    orderId: String(request.orderId),
    orderCode: order.orderCode,
    customerId: String(request.customerId),
    customerName: customer?.displayName ?? null,
    type: request.type,
    demoOnly: order.demoOnly === true || payment?.demoOnly === true,
    paymentMethod: payment?.method ?? null,
    status: request.status,
    version: request.version,
    reason: request.reason ?? null,
    createdAt: request.createdAt.toISOString(),
    workflowStages,
    lines: request.lines.map((line) => ({
      orderItemId: String(line.orderItemId),
      sku: line.sku,
      orderedQty: String(line.orderedQty),
      requestedQty: String(line.requestedQty),
      approvedQty: String(line.approvedQty),
      receivedQty: String(line.receivedQty),
      acceptedQty: String(line.acceptedQty),
      unitPaidVnd: String(line.unitPaidVnd),
      reason: line.reason,
      description: line.description,
      explanation: line.explanation,
      visibleDefect: line.visibleDefect,
      evidenceIds: line.evidenceIds.map(String),
      decisionReason: line.decisionReason,
      inspectionReason: line.inspectionReason,
      storeFault: line.storeFault,
    })),
    history: request.history.map((entry) => ({
      status: entry.status,
      at: entry.at.toISOString(),
      actorId: String(entry.actorId),
      reason: entry.reason,
    })),
    stockReceipt: stockReceipt
      ? {
          id: String(stockReceipt._id),
          receiptCode: stockReceipt.receiptCode,
          postedAt: stockReceipt.postedAt?.toISOString() ?? null,
          lines: stockReceipt.lines.map((line) => ({
            orderItemId: String(line.returnOrderItemId),
            quantity: String(line.quantity),
          })),
        }
      : null,
    inventoryHandling: handling
      ? {
          id: String(handling._id),
          handledAt: handling.handledAt.toISOString(),
          receiptId: handling.receiptId ? String(handling.receiptId) : null,
          lines: handling.lines.map((line) => ({
            orderItemId: String(line.orderItemId),
            receivedQty: String(line.receivedQty),
            sellableQty: String(line.sellableQty),
            unsellableQty: String(line.unsellableQty),
            note: line.note ?? '',
          })),
        }
      : null,
    refund: obligation
      ? {
          id: String(obligation._id),
          status: obligation.status,
          version: obligation.version,
          targetAmountVnd: String(obligation.targetAmountVnd),
          shippingAmountVnd: String(obligation.shippingAmountVnd),
          shippingAdjustmentReason: obligation.shippingAdjustmentReason ?? null,
          shippingAdjustmentBy: obligation.shippingAdjustmentBy
            ? String(obligation.shippingAdjustmentBy)
            : null,
          shippingAdjustmentAt: obligation.shippingAdjustmentAt?.toISOString() ?? null,
          amountRefundedVnd: String(obligation.amountRefundedVnd),
          refundedAt: obligation.refundedAt?.toISOString() ?? null,
          lines: obligation.lines.map((line) => ({
            orderItemId: String(line.orderItemId),
            quantity: String(line.quantity),
            amountVnd: String(line.amountVnd),
          })),
          transfers: transfers.map((event) => ({
            id: String(event._id),
            amountVnd: event.amountVnd == null ? null : String(event.amountVnd),
            reference: event.bankReference ?? event.providerTransactionId ?? null,
            provider: event.provider ?? null,
            source: event.source ?? null,
            demoOnly: event.demoOnly === true,
            successEvidence: event.refundSuccessEvidence ?? null,
            refundMethod: event.refundMethod ?? null,
            cashVoucherCode: event.cashVoucherCode ?? null,
            evidenceIds: (event.refundEvidenceIds ?? []).map(String),
            note: event.refundNote ?? null,
            actorId: event.actorId ? String(event.actorId) : null,
            confirmedAt: event.verifiedAt?.toISOString() ?? null,
          })),
        }
      : null,
  };
}

export async function listCustomerReturnRequests(customerId: string, orderId: string) {
  if (!Types.ObjectId.isValid(customerId) || !Types.ObjectId.isValid(orderId)) throw orderNotFound();
  const order = await Order.findOne({ _id: orderId, customerId }).exec();
  if (!order) throw orderNotFound();
  const [requests, payment, prior] = await Promise.all([
    CustomerReturnRequest.find({ orderId, customerId }).sort({ createdAt: -1 }).lean().exec(),
    Payment.findOne({ orderId, customerId, status: 'PAID' }).select('_id').lean().exec(),
    CustomerReturnRequest.find({ orderId, type: 'RETURN_DELIVERED' })
      .select('status lines.orderItemId lines.requestedQty lines.acceptedQty')
      .exec(),
  ]);
  const accepted = new Map<string, bigint>();
  const active = new Map<string, bigint>();
  for (const request of prior)
    for (const line of request.lines) {
      const key = String(line.orderItemId);
      if (request.status === 'COMPLETED')
        accepted.set(key, (accepted.get(key) ?? 0n) + BigInt(line.acceptedQty));
      else if (
        ACTIVE_RETURN_REQUEST_STATUSES.includes(
          request.status as (typeof ACTIVE_RETURN_REQUEST_STATUSES)[number],
        )
      ) {
        active.set(key, (active.get(key) ?? 0n) + BigInt(line.requestedQty));
      }
    }
  const eligibility = getReturnEligibility({
    orderStatus: order.status,
    deliveredAt: order.deliveredAt ?? null,
    now: new Date(),
    paymentPaid: !!payment,
    activeRequest: requests.some((request) =>
      ACTIVE_RETURN_REQUEST_STATUSES.includes(
        request.status as (typeof ACTIVE_RETURN_REQUEST_STATUSES)[number],
      ),
    ),
    lines: order.items.map((item) => ({
      orderItemId: String(item._id),
      deliveredQty: item.quantity,
      acceptedQty: accepted.get(String(item._id)) ?? 0n,
      activeQty: active.get(String(item._id)) ?? 0n,
      requestedQty: 0n,
    })),
  });
  return { requests: await Promise.all(requests.map((request) => dto(request))), eligibility };
}

export async function getAdminReturnRequest(id: string) {
  if (!Types.ObjectId.isValid(id)) throw orderNotFound();
  const request = await CustomerReturnRequest.findById(id).lean().exec();
  if (!request) throw orderNotFound();
  return dto(request, true);
}

export async function listAdminReturnRequests(query: Record<string, unknown>) {
  const pageRaw = query.page ?? '1';
  const limitRaw = query.limit ?? '10';
  const search = query.q ?? '';
  const status = query.status ?? '';
  const from = query.from;
  const to = query.to;
  if (
    typeof pageRaw !== 'string' ||
    !/^[1-9]\d{0,5}$/.test(pageRaw) ||
    typeof limitRaw !== 'string' ||
    !['10', '20', '50'].includes(limitRaw) ||
    typeof search !== 'string' ||
    search.trim().length > 80 ||
    typeof status !== 'string' ||
    (status &&
      ![
        'SUBMITTED',
        'REVIEWING',
        'WAITING_RETURN',
        'INSPECTING',
        'REFUND_PENDING',
        'COMPLETED',
        'REJECTED',
      ].includes(status)) ||
    (from !== undefined && (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from))) ||
    (to !== undefined && (typeof to !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(to)))
  )
    throw orderInvalid('Bộ lọc không hợp lệ.');
  const dateRange = parseDateRange(from, to, orderInvalid);
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  if (search.trim()) {
    const regex = diacriticInsensitiveRegex(search.trim());
    const [orders, customers] = await Promise.all([
      Order.find({ orderCode: regex }).select('_id').lean().exec(),
      User.find({ role: 'CUSTOMER', displayName: regex }).select('_id').lean().exec(),
    ]);
    const customerOrders = customers.length
      ? await Order.find({ customerId: { $in: customers.map((user) => user._id) } })
          .select('_id')
          .lean()
          .exec()
      : [];
    const alternatives: Record<string, unknown>[] = [
      { orderId: { $in: [...orders, ...customerOrders].map((order) => order._id) } },
    ];
    if (Types.ObjectId.isValid(search.trim())) alternatives.push({ _id: search.trim() });
    filter.$or = alternatives;
  }
  if (dateRange) filter.createdAt = dateRange;
  const totalItems = await CustomerReturnRequest.countDocuments(filter);
  const limit = Number(limitRaw);
  const page = clampPage(Number(pageRaw), totalItems, limit);
  const requests = await CustomerReturnRequest.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .lean()
    .exec();
  return {
    requests: await Promise.all(requests.map((request) => dto(request, true))),
    page,
    limit,
    totalItems,
    totalPages: Math.ceil(totalItems / limit),
  };
}
