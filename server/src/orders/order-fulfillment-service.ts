import mongoose, { Types } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import IssuedLineCostSnapshot from '../models/IssuedLineCostSnapshot.js';
import { costStockTransitionStaged, recordCostForStockChange } from '../inventory/cost-stock-transition.js';
import InventoryIssue from '../models/InventoryIssue.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import CustomerReturnRequest, { ACTIVE_RETURN_REQUEST_STATUSES } from '../models/CustomerReturnRequest.js';
import User from '../models/User.js';
import { orderConflict, orderInvalid } from './order-errors.js';
import { assertOrderTransactionReady } from './readiness.js';

interface FulfillmentResult {
  orderId: string;
  status: 'SHIPPING';
  version: number;
  issue: { id: string; issueCode: string; status: 'POSTED'; lineCount: number };
  idempotent: boolean;
}

function serializeFulfillment(
  orderId: Types.ObjectId,
  orderVersion: number,
  issue: InstanceType<typeof InventoryIssue>,
  idempotent: boolean,
): FulfillmentResult {
  return {
    orderId: String(orderId),
    status: 'SHIPPING',
    version: orderVersion,
    issue: {
      id: String(issue._id),
      issueCode: issue.issueCode,
      status: 'POSTED',
      lineCount: issue.lines.length,
    },
    idempotent,
  };
}

function hasTrustedConfirmationHistory(order: InstanceType<typeof Order>): boolean {
  let confirmedIndex = -1;
  for (let index = 0; index < order.statusHistory.length; index += 1) {
    if (order.statusHistory[index]?.status === 'CONFIRMED') confirmedIndex = index;
  }
  return (
    confirmedIndex >= 0 &&
    order.statusHistory.slice(confirmedIndex + 1).some((entry) => entry.status === 'PROCESSING')
  );
}

export function assertMatchingPostedIssue(
  order: InstanceType<typeof Order>,
  issue: InstanceType<typeof InventoryIssue> | null,
): asserts issue is InstanceType<typeof InventoryIssue> {
  if (
    !issue ||
    issue.status !== 'POSTED' ||
    String(issue.orderId) !== String(order._id) ||
    issue.lines.length !== order.items.length
  ) {
    throw orderConflict('ORDER_STATE_CHANGED', 'Đơn SHIPPING chưa có đúng một phiếu xuất đã ghi sổ.');
  }
  const issueLines = new Map(issue.lines.map((line) => [String(line.orderItemId), line]));
  for (const item of order.items) {
    const line = issueLines.get(String(item._id));
    if (!line || String(line.variantId) !== String(item.variantId) || line.quantity !== item.quantity) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Phiếu xuất không khớp các dòng của đơn đã giao.');
    }
  }
}

export async function fulfillOrderToShipping(
  adminIdValue: string,
  orderIdValue: string,
  expectedVersion: number,
  now = new Date(),
): Promise<FulfillmentResult> {
  if (
    !Types.ObjectId.isValid(adminIdValue) ||
    !Types.ObjectId.isValid(orderIdValue) ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    !Number.isFinite(now.getTime())
  ) {
    throw orderInvalid('Thông tin xử lý giao hàng không hợp lệ.');
  }
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(adminIdValue);
  const orderId = new Types.ObjectId(orderIdValue);

  return mongoose.connection.transaction(async (session) => {
    const admin = await User.findById(adminId).select('role isActive').session(session).lean().exec();
    if (!admin || !admin.isActive || admin.role !== 'ADMIN') {
      throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được xác nhận xuất đơn giao hàng.');
    }
    const order = await Order.findById(orderId).session(session).exec();
    if (!order) throw orderConflict('ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    if (order.demoOnly)
      throw orderConflict('ORDER_DEMO_ONLY', 'Đơn dữ liệu mẫu không được xuất kho hoặc xác nhận giao hàng.');

    if (order.status === 'SHIPPING') {
      const existingIssue = await InventoryIssue.findOne({ orderId: order._id }).session(session).exec();
      assertMatchingPostedIssue(order, existingIssue);
      return serializeFulfillment(order._id, order.version, existingIssue, true);
    }
    if (order.version !== expectedVersion) {
      throw orderConflict(
        'ORDER_STATE_CHANGED',
        'Đơn hàng đã thay đổi. Hãy tải lại trước khi xác nhận xuất kho.',
      );
    }
    if (order.status !== 'PROCESSING' || !hasTrustedConfirmationHistory(order)) {
      throw orderConflict(
        'ORDER_STATE_CHANGED',
        'Chỉ đơn PROCESSING đã được xác nhận thanh toán mới đủ điều kiện xuất.',
      );
    }
    if (
      await CustomerReturnRequest.exists({
        orderId,
        type: 'CANCEL_PAID_BEFORE_SHIPPING',
        status: { $in: ACTIVE_RETURN_REQUEST_STATUSES },
      }).session(session)
    ) {
      throw orderConflict('RETURN_REQUEST_ACTIVE', 'Đơn đang có yêu cầu hủy chờ xử lý.');
    }
    if (order.deadlinePolicyVersion === 'COD_V1') {
      const payment = await Payment.findOne({
        orderId,
        method: 'COD',
        status: 'UNPAID',
        verifiedReceivedAmountVnd: 0n,
      })
        .session(session)
        .lean()
        .exec();
      if (!payment)
        throw orderConflict('ORDER_STATE_CHANGED', 'Thanh toán COD không còn hợp lệ để giao hàng.');
    } else {
      const payment = await Payment.findOne({ orderId }).session(session).lean().exec();
      if (
        payment &&
        payment.method === 'VNPAY' &&
        (payment.providerId !== payment.method ||
          payment.status !== 'PAID' ||
          String(payment.amountDueVnd) !== String(order.totalVnd) ||
          String(payment.verifiedReceivedAmountVnd) !== String(order.totalVnd))
      ) {
        throw orderConflict('ORDER_STATE_CHANGED', 'Thanh toán trực tuyến không còn hợp lệ để giao hàng.');
      }
    }

    const reservations = await InventoryReservation.find({ orderId: order._id }).session(session).exec();
    if (reservations.length !== order.items.length) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng chưa có đủ lượng giữ được phân bổ.');
    }
    const reservationByLine = new Map(
      reservations.map((reservation) => [String(reservation.orderItemId), reservation]),
    );
    for (const item of order.items) {
      const reservation = reservationByLine.get(String(item._id));
      if (
        !reservation ||
        reservation.status !== 'ALLOCATED' ||
        String(reservation.variantId) !== String(item.variantId) ||
        reservation.quantity !== item.quantity
      ) {
        throw orderConflict('ORDER_STATE_CHANGED', 'Một dòng chưa có reservation ALLOCATED khớp với đơn.');
      }
    }

    const issueId = new Types.ObjectId();
    const issueCode = `ORD-${order.orderCode}`;
    const [issue] = await InventoryIssue.create(
      [
        {
          _id: issueId,
          orderId: order._id,
          issueCode,
          status: 'POSTED',
          issuedAt: now,
          createdBy: adminId,
          postedBy: adminId,
          postedAt: now,
          note: `Phiếu xuất cho đơn ${order.orderCode}`,
          lines: order.items.map((item) => ({
            orderItemId: item._id,
            variantId: item.variantId,
            skuSnapshot: item.sku,
            quantity: item.quantity,
            note: '',
          })),
        },
      ],
      { session },
    );

    for (const item of order.items) {
      const reservation = reservationByLine.get(String(item._id))!;
      const quantity = item.quantity;
      const stagedCost = costStockTransitionStaged();
      const beforeBalance = stagedCost
        ? await InventoryBalance.findOne({ variantId: item.variantId }).session(session).exec()
        : null;
      const balanceUpdate = await InventoryBalance.updateOne(
        {
          variantId: item.variantId,
          openingStatus: 'OPENING_RECORDED',
          $expr: {
            $and: [
              { $gte: ['$onHand', quantity] },
              { $gte: ['$reserved', quantity] },
              { $lte: ['$reserved', '$onHand'] },
            ],
          },
        },
        { $inc: { onHand: -quantity, reserved: -quantity } },
        { session },
      ).exec();
      if (balanceUpdate.modifiedCount !== 1) {
        throw orderConflict('INVENTORY_CHANGED', `Không đủ tồn hợp lệ để xuất SKU ${item.sku}.`);
      }
      const reservationUpdate = await InventoryReservation.updateOne(
        {
          _id: reservation._id,
          orderId: order._id,
          orderItemId: item._id,
          variantId: item.variantId,
          quantity,
          status: 'ALLOCATED',
        },
        { $set: { status: 'CONSUMED', updatedAt: now } },
        { session, runValidators: true },
      ).exec();
      if (reservationUpdate.modifiedCount !== 1) {
        throw orderConflict('ORDER_STATE_CHANGED', `Reservation của SKU ${item.sku} đã thay đổi.`);
      }
      const balance = await InventoryBalance.findOne({ variantId: item.variantId }).session(session).exec();
      if (!balance) throw orderConflict('INVENTORY_CHANGED', `Không tìm thấy số dư của SKU ${item.sku}.`);
      if (stagedCost) {
        if (!beforeBalance || beforeBalance.onHand - quantity !== balance.onHand) {
          throw orderConflict('INVENTORY_CHANGED', 'Stock không khớp snapshot giá vốn.');
        }
        const issueLine = issue.lines.find((line) => String(line.orderItemId) === String(item._id));
        if (!issueLine) throw orderConflict('ORDER_STATE_CHANGED', 'Phiếu xuất không đủ dòng đơn hàng.');
        const allocated = await recordCostForStockChange(
          {
            variantId: item.variantId,
            sourceKey: `order-issue:${order._id}:${item._id}`,
            sourceType: 'ORDER_ISSUE',
            sourceId: issue._id,
            sourceLineId: issueLine._id,
            eventKind: 'ISSUE',
            beforeOnHand: beforeBalance.onHand,
            afterOnHand: balance.onHand,
            change: 'ISSUE',
            actorId: adminId,
            effectiveAt: now,
          },
          session,
        );
        await IssuedLineCostSnapshot.create(
          [
            {
              issueId: issue._id,
              issueLineId: issueLine._id,
              orderId: order._id,
              orderItemId: item._id,
              variantId: item.variantId,
              quantity,
              allocatedCostVnd: allocated.issuedCostVnd,
              costState: allocated.issuedCostVnd === null ? 'INCOMPLETE' : 'KNOWN',
              costSource: allocated.costSource,
            },
          ],
          { session },
        );
      }
      await InventoryMovement.create(
        [
          {
            operationKey: `issue:${order._id}:${item._id}`,
            variantId: item.variantId,
            skuSnapshot: item.sku,
            kind: 'ISSUE',
            deltaOnHand: -quantity,
            deltaReserved: -quantity,
            onHandAfter: balance.onHand,
            reservedAfter: balance.reserved,
            referenceType: 'ORDER_ISSUE',
            referenceId: order._id,
            referenceLineId: item._id,
            actorId: adminId,
            reason: null,
          },
        ],
        { session },
      );
    }

    const orderUpdate = await Order.updateOne(
      {
        _id: order._id,
        status: 'PROCESSING',
        version: expectedVersion,
      },
      {
        $set: { status: 'SHIPPING', updatedAt: now },
        $push: {
          statusHistory: { status: 'SHIPPING', at: now, actorId: adminId, reason: 'ORDER_ISSUE_POSTED' },
        },
        $inc: { version: 1 },
      },
      { session, runValidators: true },
    ).exec();
    if (orderUpdate.modifiedCount !== 1) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi trong lúc ghi phiếu xuất.');
    }
    return serializeFulfillment(order._id, order.version + 1, issue, false);
  });
}
