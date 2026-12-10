import type { Types } from 'mongoose';

export interface ReviewEligibilityOrderLine {
  _id?: Types.ObjectId | string;
  variantId: Types.ObjectId | string;
  quantity?: number | string | bigint;
}

export interface ReviewEligibilityOrder {
  status: string;
  deliveredAt?: Date | null;
  customerId: Types.ObjectId | string;
  demoOnly?: boolean;
  simulationProviderId?: string | null;
  items: ReviewEligibilityOrderLine[];
}

export interface ReviewEligibilityInput {
  order: ReviewEligibilityOrder | null;
  customerId: Types.ObjectId | string;
  orderItemId: Types.ObjectId | string;
  variantId: Types.ObjectId | string;
  orderedQuantity: number;
  existingReviewCount: number;
  hasBlockingReturn: boolean;
  hasDeduction: boolean;
}

export type ReviewEligibilityReason =
  | 'ORDER_NOT_FOUND'
  | 'SIMULATED_ORDER'
  | 'ORDER_NOT_COMPLETED'
  | 'NOT_DELIVERED'
  | 'NOT_ORDER_OWNER'
  | 'LINE_NOT_FOUND'
  | 'VARIANT_MISMATCH'
  | 'ALREADY_REVIEWED'
  | 'RETURN_IN_PROGRESS'
  | 'SALE_DEDUCTED';

export type ReviewEligibilityResult =
  { eligible: true } | { eligible: false; reason: ReviewEligibilityReason };

/** Pure gate: payment PAID is deliberately not treated as evidence of a delivered sale. */
export function evaluateReviewEligibility(input: ReviewEligibilityInput): ReviewEligibilityResult {
  const fail = (reason: ReviewEligibilityReason): ReviewEligibilityResult => ({ eligible: false, reason });
  const order = input.order;
  if (!order) return fail('ORDER_NOT_FOUND');
  if (order.demoOnly === true || order.simulationProviderId === 'LOCAL_SIMULATOR')
    return fail('SIMULATED_ORDER');
  if (order.status !== 'COMPLETED') return fail('ORDER_NOT_COMPLETED');
  if (!(order.deliveredAt instanceof Date) || !Number.isFinite(order.deliveredAt.getTime()))
    return fail('NOT_DELIVERED');
  if (String(order.customerId) !== String(input.customerId)) return fail('NOT_ORDER_OWNER');
  const line = order.items.find(
    (item) => item._id !== undefined && String(item._id) === String(input.orderItemId),
  );
  if (!line) return fail('LINE_NOT_FOUND');
  if (String(line.variantId) !== String(input.variantId)) return fail('VARIANT_MISMATCH');
  if (!Number.isFinite(input.orderedQuantity) || input.orderedQuantity < 1) return fail('LINE_NOT_FOUND');
  if (input.existingReviewCount >= input.orderedQuantity) return fail('ALREADY_REVIEWED');
  if (input.hasBlockingReturn) return fail('RETURN_IN_PROGRESS');
  if (input.hasDeduction) return fail('SALE_DEDUCTED');
  return { eligible: true };
}
