import { type ClientSession, type Types } from 'mongoose';
import { allocateIssuedCost } from '../inventory/cost-calculation.js';
import BusinessEvent from '../models/BusinessEvent.js';
import InventoryIssue from '../models/InventoryIssue.js';
import IssuedLineCostSnapshot from '../models/IssuedLineCostSnapshot.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Variant from '../models/Variant.js';
import { orderConflict } from './order-errors.js';

/** Staged test-only ledger companion to COMPLETED; never infer sale from payment PAID. */
export async function recordCompletedSaleEvents(
  order: InstanceType<typeof Order>,
  issue: InstanceType<typeof InventoryIssue> | null,
  adminId: Types.ObjectId,
  deliveredAt: Date,
  session: ClientSession,
): Promise<void> {
  if (!issue || issue.status !== 'POSTED')
    throw orderConflict('ORDER_STATE_CHANGED', 'Thiếu phiếu xuất đã ghi sổ.');
  for (const item of order.items) {
    const issueLine = issue.lines.find((line) => String(line.orderItemId) === String(item._id));
    if (
      !issueLine ||
      String(issueLine.variantId) !== String(item.variantId) ||
      issueLine.quantity !== item.quantity
    ) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Dòng phiếu xuất không khớp đơn hàng.');
    }
    const snapshot = await IssuedLineCostSnapshot.findOne({ issueLineId: issueLine._id })
      .session(session)
      .exec();
    if (
      !snapshot ||
      String(snapshot.orderId) !== String(order._id) ||
      String(snapshot.orderItemId) !== String(item._id) ||
      snapshot.quantity !== item.quantity
    ) {
      throw orderConflict('COST_SNAPSHOT_MISSING', 'Chưa có snapshot giá vốn của phiếu xuất.');
    }
    const variant = await Variant.findById(item.variantId).select('productId').session(session).lean().exec();
    const product = variant
      ? await Product.findById(variant.productId)
          .select('categoryId productCode')
          .session(session)
          .lean()
          .exec()
      : null;
    const category = product?.categoryId
      ? await Category.findById(product.categoryId).select('name').session(session).lean().exec()
      : null;
    const costState = snapshot.costState;
    const common = {
      sourceType: 'ORDER_COMPLETED',
      sourceId: order._id,
      sourceLineId: item._id,
      orderId: order._id,
      orderItemId: item._id,
      variantId: item.variantId,
      productIdSnapshot: variant?.productId ?? null,
      categoryIdSnapshot: product?.categoryId ?? null,
      skuSnapshot: item.sku,
      productNameSnapshot: item.productName,
      productCodeSnapshot: product?.productCode ?? null,
      categoryNameSnapshot: category?.name ?? null,
      quantity: item.quantity,
      costState,
      costSource: (snapshot.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
      scope: 'UNCLASSIFIED',
      effectiveAt: deliveredAt,
      actorId: adminId,
    } as const;
    await BusinessEvent.create(
      [
        { ...common, sourceKey: `sale:${order._id}:${item._id}`, kind: 'SALE', amountVnd: item.lineTotalVnd },
        {
          ...common,
          sourceKey: `cogs:${order._id}:${item._id}`,
          kind: 'COGS',
          amountVnd: costState === 'KNOWN' ? snapshot.allocatedCostVnd : null,
        },
      ],
      { session, ordered: true },
    );
  }
}

/** Only the quantity actually handed to the customer is a sale; failed lines are not. */
export async function recordDeliveredSaleEvents(
  order: InstanceType<typeof Order>,
  issue: InstanceType<typeof InventoryIssue> | null,
  lines: ReadonlyArray<{ orderItemId: Types.ObjectId; quantity: bigint; salesAmountVnd: bigint }>,
  adminId: Types.ObjectId,
  deliveredAt: Date,
  session: ClientSession,
): Promise<void> {
  if (!issue || issue.status !== 'POSTED')
    throw orderConflict('ORDER_STATE_CHANGED', 'Thiếu phiếu xuất đã ghi sổ.');
  for (const delivered of lines) {
    if (delivered.quantity <= 0n) continue;
    const item = order.items.find((candidate) => String(candidate._id) === String(delivered.orderItemId));
    if (!item || delivered.quantity > item.quantity)
      throw orderConflict('ORDER_STATE_CHANGED', 'Dòng giao không khớp đơn hàng.');
    const issueLine = issue.lines.find((line) => String(line.orderItemId) === String(item._id));
    if (
      !issueLine ||
      String(issueLine.variantId) !== String(item.variantId) ||
      issueLine.quantity !== item.quantity
    ) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Dòng phiếu xuất không khớp đơn hàng.');
    }
    const snapshot = await IssuedLineCostSnapshot.findOne({ issueLineId: issueLine._id })
      .session(session)
      .exec();
    if (
      !snapshot ||
      String(snapshot.orderId) !== String(order._id) ||
      String(snapshot.orderItemId) !== String(item._id) ||
      snapshot.quantity !== item.quantity ||
      (snapshot.costState === 'KNOWN' && snapshot.allocatedCostVnd === null)
    ) {
      throw orderConflict('COST_SNAPSHOT_MISSING', 'Chưa có snapshot giá vốn của phiếu xuất.');
    }
    const variant = await Variant.findById(item.variantId).select('productId').session(session).lean().exec();
    const product = variant
      ? await Product.findById(variant.productId)
          .select('categoryId productCode')
          .session(session)
          .lean()
          .exec()
      : null;
    const category = product?.categoryId
      ? await Category.findById(product.categoryId).select('name').session(session).lean().exec()
      : null;
    const costState = snapshot.costState;
    const common = {
      sourceType: 'VNPAY_DELIVERY_RESOLUTION',
      sourceId: order._id,
      sourceLineId: item._id,
      orderId: order._id,
      orderItemId: item._id,
      variantId: item.variantId,
      productIdSnapshot: variant?.productId ?? null,
      categoryIdSnapshot: product?.categoryId ?? null,
      skuSnapshot: item.sku,
      productNameSnapshot: item.productName,
      productCodeSnapshot: product?.productCode ?? null,
      categoryNameSnapshot: category?.name ?? null,
      quantity: delivered.quantity,
      costState,
      costSource: (snapshot.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
      scope: 'UNCLASSIFIED',
      effectiveAt: deliveredAt,
      actorId: adminId,
    } as const;
    const cogsVnd =
      costState === 'KNOWN'
        ? allocateIssuedCost(snapshot.allocatedCostVnd!, snapshot.quantity, delivered.quantity)
        : null;
    await BusinessEvent.create(
      [
        {
          ...common,
          sourceKey: `sale:${order._id}:${item._id}`,
          kind: 'SALE',
          amountVnd: delivered.salesAmountVnd,
        },
        { ...common, sourceKey: `cogs:${order._id}:${item._id}`, kind: 'COGS', amountVnd: cogsVnd },
      ],
      { session, ordered: true },
    );
  }
}
