import { Types } from 'mongoose';
import BusinessEvent from '../models/BusinessEvent.js';
import DeliveryLossBatch from '../models/DeliveryLossBatch.js';
import FailedDeliveryReturn from '../models/FailedDeliveryReturn.js';
import InventoryIssue from '../models/InventoryIssue.js';
import IssuedLineCostSnapshot from '../models/IssuedLineCostSnapshot.js';
import Order from '../models/Order.js';
import VnpayDeliveryResolution from '../models/VnpayDeliveryResolution.js';
import User from '../models/User.js';
import {
  inventoryForbidden,
  inventoryInvalid,
  inventoryNotFound,
  inventoryUnavailable,
} from './inventory-errors.js';
import { costStockTransitionStaged } from './cost-stock-transition.js';
import { projectIssuedTransit } from './in-transit-projection.js';
import { diacriticInsensitiveRegex } from '../search-query.js';

/** Staged ADMIN read of issue + physically received batches; no shipment table or stock writes. */
export async function readOrderInTransit(adminValue: string, orderValue: string) {
  if (!costStockTransitionStaged()) throw inventoryUnavailable('Projection giá trị đang giao chưa được mở.');
  if (!Types.ObjectId.isValid(adminValue)) throw inventoryForbidden();
  if (!Types.ObjectId.isValid(orderValue)) throw inventoryInvalid('Mã đơn không hợp lệ.');
  const adminId = new Types.ObjectId(adminValue);
  if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }))) throw inventoryForbidden();
  const orderId = new Types.ObjectId(orderValue);
  const order = await Order.findById(orderId).exec();
  if (!order) throw inventoryNotFound('Không tìm thấy đơn.');
  const issue = await InventoryIssue.findOne({ orderId, status: 'POSTED' }).exec();
  if (!issue) return { orderId: orderValue, items: [] };
  if (!['SHIPPING', 'CANCELLED', 'COMPLETED'].includes(order.status)) {
    throw inventoryInvalid('Phiếu xuất không khớp trạng thái đơn hàng.');
  }
  if (order.status === 'CANCELLED' && order.cancelReason !== 'DELIVERY_FAILED') {
    throw inventoryInvalid('Chỉ đơn giao thất bại còn hàng cần đối chiếu.');
  }
  const [snapshots, batches, losses, compensations, lossEvents] = await Promise.all([
    IssuedLineCostSnapshot.find({ issueId: issue._id }).exec(),
    FailedDeliveryReturn.find({ orderId }).exec(),
    // A physical damaged receipt is also a DELIVERY_LOSS event, but has already
    // left transit as receivedQty. Only a separately evidenced unreceived loss
    // is counted here.
    DeliveryLossBatch.find({ orderId }).exec(),
    BusinessEvent.find({ orderId, kind: 'LOSS_COMPENSATION', sourceType: 'DELIVERY_LOSS_FOUND' }).exec(),
    BusinessEvent.find({ orderId, kind: 'DELIVERY_LOSS', sourceType: 'DELIVERY_LOSS_CONFIRM' }).exec(),
  ]);
  const resolution = await VnpayDeliveryResolution.findOne({ orderId }).exec();
  const costByIssueLine = new Map(snapshots.map((snapshot) => [String(snapshot.issueLineId), snapshot]));
  const items = issue.lines.map((line) => {
    if (!line.orderItemId) throw inventoryInvalid('Phiếu xuất thiếu liên kết dòng đơn.');
    const orderItemId = String(line.orderItemId);
    const snapshot = costByIssueLine.get(String(line._id));
    if (
      snapshot &&
      (snapshot.quantity !== line.quantity ||
        String(snapshot.variantId) !== String(line.variantId) ||
        String(snapshot.orderItemId) !== orderItemId)
    ) {
      throw inventoryInvalid('Snapshot giá vốn xuất không khớp phiếu xuất.');
    }
    if (snapshot?.costState === 'KNOWN' && snapshot.allocatedCostVnd == null) {
      throw inventoryInvalid('Snapshot giá vốn xuất thiếu số tiền đã xác nhận.');
    }
    const receivedQty = batches
      .flatMap((batch) => batch.lines)
      .filter((received) => String(received.orderItemId) === orderItemId)
      .reduce((total, received) => total + received.receivedQty, 0n);
    const ordinaryReceivedQty = batches
      .flatMap((batch) => batch.lines)
      .filter((received) => String(received.orderItemId) === orderItemId && !received.foundLossEventId)
      .reduce((total, received) => total + received.receivedQty, 0n);
    const originalLostQty = losses
      .flatMap((batch) => batch.lines)
      .filter((loss) => String(loss.orderItemId) === orderItemId)
      .reduce((total, loss) => total + loss.quantity, 0n);
    const foundQty = compensations
      .filter((entry) => String(entry.orderItemId) === orderItemId)
      .reduce((total, entry) => total + entry.quantity, 0n);
    const confirmedLostQty = originalLostQty - foundQty;
    const resolutionLine = resolution?.lines.find((entry) => String(entry.orderItemId) === orderItemId);
    const explicitDelivery =
      order.status === 'COMPLETED' && resolution ? (resolutionLine?.deliveredQty ?? 0n) : undefined;
    const projection = projectIssuedTransit({
      issuedQty: line.quantity,
      issuedCostVnd: snapshot?.costState === 'KNOWN' ? (snapshot.allocatedCostVnd ?? null) : null,
      orderStatus: order.status as 'SHIPPING' | 'CANCELLED' | 'COMPLETED',
      receivedQty: order.status === 'COMPLETED' && !resolution ? 0n : receivedQty,
      confirmedLostQty,
      ordinaryReceivedQty,
      originalLostQty,
      ...(explicitDelivery === undefined ? {} : { deliveredQty: explicitDelivery }),
    });
    return {
      orderItemId,
      variantId: String(line.variantId),
      sku: line.skuSnapshot,
      ...projection,
      losses: lossEvents
        .filter((event) => String(event.orderItemId) === orderItemId)
        .map((event) => {
          const batch = losses.find((entry) => String(entry._id) === String(event.sourceId));
          const source = batch?.lines.find((entry) => String(entry.orderItemId) === orderItemId);
          const recoveredQty = compensations
            .filter((entry) => String(entry.compensatesEventId) === String(event._id))
            .reduce((total, entry) => total + entry.quantity, 0n);
          return {
            id: String(event._id),
            quantity: event.quantity.toString(),
            remainingQty: (event.quantity - recoveredQty).toString(),
            reason: source?.reason ?? '',
            evidenceReference: source?.evidenceReference ?? '',
            confirmedAt: event.effectiveAt.toISOString(),
            amountVnd: event.amountVnd?.toString() ?? null,
          };
        }),
    };
  });
  return { orderId: String(order._id), items };
}

export async function listInTransitOrders(adminValue: string, query: Record<string, unknown>) {
  if (!costStockTransitionStaged()) throw inventoryUnavailable('Projection hàng đang giao chưa được mở.');
  if (
    !Types.ObjectId.isValid(adminValue) ||
    !(await User.exists({ _id: new Types.ObjectId(adminValue), role: 'ADMIN', isActive: true }))
  )
    throw inventoryForbidden();
  if (
    (query.q !== undefined && (typeof query.q !== 'string' || query.q.length > 100)) ||
    (query.state !== undefined && !['UNRESOLVED', 'RESOLVED', ''].includes(String(query.state)))
  ) {
    throw inventoryInvalid('Bộ lọc hàng đang giao không hợp lệ.');
  }
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.limit === undefined ? 10 : Number(query.limit);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000 || ![10, 20, 50].includes(pageSize)) {
    throw inventoryInvalid('Trang hoặc số dòng không hợp lệ.');
  }
  const issueOrderIds = await InventoryIssue.distinct('orderId', {
    status: 'POSTED',
    orderId: { $ne: null },
  });
  const orders = await Order.find({
    _id: { $in: issueOrderIds },
    status: { $in: ['SHIPPING', 'COMPLETED', 'CANCELLED'] },
    ...(query.q ? { orderCode: diacriticInsensitiveRegex(String(query.q).trim()) } : {}),
  })
    .select('_id orderCode status cancelReason')
    .sort({ _id: -1 })
    .exec();
  const projected = (
    await Promise.all(
      orders
        .filter((order) => order.status !== 'CANCELLED' || order.cancelReason === 'DELIVERY_FAILED')
        .map(async (order) => ({
          id: String(order._id),
          orderCode: order.orderCode,
          status: order.status,
          ...(await readOrderInTransit(adminValue, String(order._id))),
        })),
    )
  ).filter(
    (entry) =>
      entry.items.length > 0 &&
      (!query.state ||
        (query.state === 'UNRESOLVED'
          ? entry.items.some((item) => item.unresolvedQty !== '0' || item.lostQty !== '0')
          : entry.items.every((item) => item.unresolvedQty === '0' && item.lostQty === '0'))),
  );
  const current = Math.max(1, Math.min(page, Math.ceil(projected.length / pageSize) || 1));
  return {
    items: projected.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    pageSize,
    totalItems: projected.length,
    totalPages: Math.ceil(projected.length / pageSize),
  };
}
