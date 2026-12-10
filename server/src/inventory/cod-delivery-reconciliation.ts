import { Types } from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { costStockTransitionStaged } from './cost-stock-transition.js';
import { confirmDeliveryLoss } from './delivery-loss-service.js';
import { listFailedDeliveryReturns, recordFailedDeliveryReturn } from './failed-delivery-return-service.js';
import { readOrderInTransit } from './in-transit-read-service.js';

/**
 * COD-only entry point for the staged delivery-loss/found workflow.
 * It reuses the existing services and does not expose the VNPAY found path.
 */
async function assertCodDeliveryReconciliation(orderValue: string) {
  if (!costStockTransitionStaged()) {
    throw orderConflict('DELIVERY_LOSS_NOT_AVAILABLE', 'Đối chiếu thất lạc COD chưa được mở.');
  }
  if (!Types.ObjectId.isValid(orderValue)) throw orderNotFound();
  const order = await Order.findById(orderValue).exec();
  if (!order) throw orderNotFound();
  const payment = await Payment.findOne({ orderId: order._id, method: 'COD' }).lean().exec();
  if (!payment) throw orderConflict('DELIVERY_LOSS_NOT_AVAILABLE', 'Đối chiếu này chỉ áp dụng cho đơn COD.');
  if (
    order.demoOnly ||
    order.deadlinePolicyVersion !== 'COD_V1' ||
    order.status !== 'CANCELLED' ||
    order.cancelReason !== 'DELIVERY_FAILED'
  ) {
    throw orderConflict('ORDER_STATE_CHANGED', 'Đơn COD không ở trạng thái đối chiếu hàng giao thất bại.');
  }
  return order;
}

export async function readCodDeliveryReconciliation(adminValue: string, orderValue: string) {
  const order = await assertCodDeliveryReconciliation(orderValue);
  const [transit, found] = await Promise.all([
    readOrderInTransit(adminValue, orderValue),
    listFailedDeliveryReturns(orderValue),
  ]);
  return {
    available: true,
    orderId: String(order._id),
    paymentMethod: 'COD',
    orderStatus: order.status,
    items: transit.items,
    foundBatches: found,
  };
}

export async function confirmCodDeliveryLoss(adminValue: string, orderValue: string, raw: unknown) {
  await assertCodDeliveryReconciliation(orderValue);
  return confirmDeliveryLoss(adminValue, orderValue, raw);
}

export async function recordCodFoundDeliveryReturn(adminValue: string, orderValue: string, raw: unknown) {
  await assertCodDeliveryReconciliation(orderValue);
  const input =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  const lines = input?.lines;
  if (
    !Array.isArray(lines) ||
    lines.length === 0 ||
    lines.some((line) => {
      if (!line || typeof line !== 'object' || Array.isArray(line)) return true;
      const eventId = (line as Record<string, unknown>).foundLossEventId;
      return typeof eventId !== 'string' || !eventId.trim();
    })
  ) {
    throw orderInvalid('Hàng tìm lại COD cần biên bản thất lạc của từng dòng.');
  }
  return recordFailedDeliveryReturn(adminValue, orderValue, raw);
}
