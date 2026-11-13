import { Types } from 'mongoose';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import Order from '../models/Order.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import Payment from '../models/Payment.js';
import PaymentEvent from '../models/PaymentEvent.js';
import { orderInvalid, orderNotFound } from './order-errors.js';
import { clampPage, diacriticInsensitiveRegex } from '../search-query.js';

async function dto(request: any) {
  const [order, payment, obligation, stockReceipt] = await Promise.all([Order.findById(request.orderId).lean().exec(), Payment.findById(request.paymentId).lean().exec(), ReturnRefundObligation.findOne({ requestId: request._id }).lean().exec(), InventoryReceipt.findOne({ returnRequestId: request._id, status: 'POSTED' }).lean().exec()]);
  if (!order) throw orderNotFound();
  const transfers = obligation ? await PaymentEvent.find({ _id: { $in: obligation.refundEventIds }, eventKind: { $in: ['RETURN_REFUND_TRANSFER_CONFIRMED', 'PROVIDER_REFUND_CONFIRMED'] } }).sort({ verifiedAt: 1, _id: 1 }).lean().exec() : [];
  return {
    id: String(request._id), orderId: String(request.orderId), orderCode: order.orderCode, customerId: String(request.customerId), type: request.type,
    paymentMethod: payment?.method ?? null,
    status: request.status, version: request.version, reason: request.reason ?? null, createdAt: request.createdAt.toISOString(),
    lines: request.lines.map((line: any) => ({ orderItemId: String(line.orderItemId), sku: line.sku, orderedQty: String(line.orderedQty), requestedQty: String(line.requestedQty),
      approvedQty: String(line.approvedQty), receivedQty: String(line.receivedQty), acceptedQty: String(line.acceptedQty), unitPaidVnd: String(line.unitPaidVnd),
      reason: line.reason, description: line.description, explanation: line.explanation, visibleDefect: line.visibleDefect, evidenceIds: line.evidenceIds.map(String), decisionReason: line.decisionReason, inspectionReason: line.inspectionReason, storeFault: line.storeFault })),
    history: request.history.map((entry: any) => ({ status: entry.status, at: entry.at.toISOString(), actorId: String(entry.actorId), reason: entry.reason })),
    stockReceipt: stockReceipt ? { id: String(stockReceipt._id), receiptCode: stockReceipt.receiptCode, postedAt: stockReceipt.postedAt?.toISOString() ?? null,
      lines: stockReceipt.lines.map((line) => ({ orderItemId: String(line.returnOrderItemId), quantity: String(line.quantity) })) } : null,
    refund: obligation ? { id: String(obligation._id), status: obligation.status, version: obligation.version, targetAmountVnd: String(obligation.targetAmountVnd),
      shippingAmountVnd: String(obligation.shippingAmountVnd), shippingAdjustmentReason: obligation.shippingAdjustmentReason ?? null,
      shippingAdjustmentBy: obligation.shippingAdjustmentBy ? String(obligation.shippingAdjustmentBy) : null, shippingAdjustmentAt: obligation.shippingAdjustmentAt?.toISOString() ?? null,
      amountRefundedVnd: String(obligation.amountRefundedVnd), refundedAt: obligation.refundedAt?.toISOString() ?? null,
      transfers: transfers.map((event) => ({ id: String(event._id), amountVnd: event.amountVnd == null ? null : String(event.amountVnd), reference: event.bankReference ?? event.providerTransactionId ?? null,
        successEvidence: event.refundSuccessEvidence ?? null,
        actorId: event.actorId ? String(event.actorId) : null, confirmedAt: event.verifiedAt?.toISOString() ?? null })) } : null,
  };
}

export async function listCustomerReturnRequests(customerId: string, orderId: string) {
  if (!Types.ObjectId.isValid(customerId) || !Types.ObjectId.isValid(orderId) || !await Order.exists({ _id: orderId, customerId })) throw orderNotFound();
  return Promise.all((await CustomerReturnRequest.find({ orderId, customerId }).sort({ createdAt: -1 }).lean().exec()).map(dto));
}

export async function getAdminReturnRequest(id: string) {
  if (!Types.ObjectId.isValid(id)) throw orderNotFound();
  const request = await CustomerReturnRequest.findById(id).lean().exec(); if (!request) throw orderNotFound();
  return dto(request);
}

export async function listAdminReturnRequests(query: Record<string, unknown>) {
  const pageRaw = query.page ?? '1'; const limitRaw = query.limit ?? '10'; const search = query.q ?? ''; const status = query.status ?? '';
  if (typeof pageRaw !== 'string' || !/^[1-9]\d{0,5}$/.test(pageRaw) || typeof limitRaw !== 'string' || !['10', '20', '50'].includes(limitRaw) ||
      typeof search !== 'string' || search.trim().length > 80 || typeof status !== 'string' || (status && !['SUBMITTED', 'REVIEWING', 'WAITING_RETURN', 'INSPECTING', 'REFUND_PENDING', 'COMPLETED', 'REJECTED'].includes(status))) throw orderInvalid('Bộ lọc không hợp lệ.');
  const filter: Record<string, unknown> = {}; if (status) filter.status = status;
  if (search.trim()) { const orders = await Order.find({ orderCode: diacriticInsensitiveRegex(search.trim()) }).select('_id').lean().exec(); filter.orderId = { $in: orders.map((order) => order._id) }; }
  const totalItems = await CustomerReturnRequest.countDocuments(filter); const limit = Number(limitRaw); const page = clampPage(Number(pageRaw), totalItems, limit);
  const requests = await CustomerReturnRequest.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean().exec();
  return { requests: await Promise.all(requests.map(dto)), page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) };
}
