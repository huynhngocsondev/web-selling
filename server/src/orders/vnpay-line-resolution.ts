import { OrderValidationError, orderInvalid } from './order-errors.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;

export interface VnpayMinuteLine {
  orderItemId: string;
  orderedQty: bigint;
  deliveredQty: bigint;
  failedQty: bigint;
  storeFault: boolean;
  unitPaidVnd: bigint;
  evidenceReference: string;
}

export interface VnpayMinuteInput {
  shippingFeeVnd: bigint;
  lines: VnpayMinuteLine[];
  /** Required only when a partial delivery changes the shipping refund from the default. */
  shippingRefundVnd?: bigint;
  shippingAdjustmentReason?: string;
}

function nonnegative(value: bigint): boolean {
  return typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;
}

/**
 * Pure arithmetic for the owner's 2026-11-28 VNPAY found-goods minute. It does
 * not write stock, cost, order, payment or refund records; the guarded service
 * must apply the result atomically.
 */
export function resolveVnpayDeliveryLines(input: VnpayMinuteInput) {
  if (
    !input ||
    !Array.isArray(input.lines) ||
    input.lines.length === 0 ||
    !nonnegative(input.shippingFeeVnd) ||
    input.lines.length > 100
  ) {
    throw orderInvalid('Biên bản giao hàng không hợp lệ.');
  }
  const ids = new Set<string>();
  let deliveredQty = 0n;
  let failedQty = 0n;
  let deliveredSalesVnd = 0n;
  let goodsRefundVnd = 0n;
  let storeFault = false;
  const lines = input.lines.map((line) => {
    if (
      !line ||
      typeof line.orderItemId !== 'string' ||
      !/^[a-f\d]{24}$/i.test(line.orderItemId) ||
      ids.has(line.orderItemId.toLowerCase()) ||
      !nonnegative(line.orderedQty) ||
      line.orderedQty === 0n ||
      !nonnegative(line.deliveredQty) ||
      !nonnegative(line.failedQty) ||
      line.deliveredQty + line.failedQty !== line.orderedQty ||
      !nonnegative(line.unitPaidVnd) ||
      typeof line.storeFault !== 'boolean' ||
      typeof line.evidenceReference !== 'string' ||
      !line.evidenceReference.trim()
    ) {
      throw orderInvalid('Mỗi dòng biên bản cần số lượng đã giao/không giao và căn cứ đối chiếu.');
    }
    ids.add(line.orderItemId.toLowerCase());
    deliveredQty += line.deliveredQty;
    failedQty += line.failedQty;
    if (line.storeFault) storeFault = true;
    const lineSales = line.deliveredQty * line.unitPaidVnd;
    const lineRefund = line.failedQty * line.unitPaidVnd;
    if (lineSales > MAX_INT64 || lineRefund > MAX_INT64)
      throw orderInvalid('Số tiền biên bản vượt giới hạn.');
    deliveredSalesVnd += lineSales;
    goodsRefundVnd += lineRefund;
    return { ...line, deliveredSalesVnd: lineSales, goodsRefundVnd: lineRefund };
  });
  if (deliveredSalesVnd > MAX_INT64 || goodsRefundVnd > MAX_INT64)
    throw orderInvalid('Số tiền biên bản vượt giới hạn.');
  const mode = (deliveredQty > 0n ? 'PARTIAL' : 'ALL_FAILED') as 'PARTIAL' | 'ALL_FAILED';
  let shippingRefundVnd: bigint;
  if (mode === 'ALL_FAILED') {
    if (input.shippingRefundVnd !== undefined && input.shippingRefundVnd !== input.shippingFeeVnd) {
      throw orderInvalid('Giao thất bại toàn bộ phải hoàn đúng phí giao đã thu.');
    }
    shippingRefundVnd = input.shippingFeeVnd;
  } else if (input.shippingRefundVnd === undefined) {
    shippingRefundVnd = storeFault ? input.shippingFeeVnd : 0n;
  } else {
    if (
      !nonnegative(input.shippingRefundVnd) ||
      input.shippingRefundVnd > input.shippingFeeVnd ||
      typeof input.shippingAdjustmentReason !== 'string' ||
      !input.shippingAdjustmentReason.trim()
    ) {
      throw new OrderValidationError(
        'Điều chỉnh phí giao cần lý do và không vượt phí đã thu.',
        'VNPAY_SHIPPING_REASON_REQUIRED',
      );
    }
    shippingRefundVnd = input.shippingRefundVnd;
  }
  const totalRefundVnd = goodsRefundVnd + shippingRefundVnd;
  if (totalRefundVnd > MAX_INT64) throw orderInvalid('Số tiền hoàn vượt giới hạn.');
  return {
    mode,
    lines,
    deliveredQty,
    failedQty,
    deliveredSalesVnd,
    goodsRefundVnd,
    shippingRefundVnd,
    totalRefundVnd,
    storeFault,
    shippingAdjustmentReason: input.shippingAdjustmentReason?.trim() ?? null,
  };
}
