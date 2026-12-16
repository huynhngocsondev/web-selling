import mongoose, { Types } from 'mongoose';
import Voucher from '../models/Voucher.js';
import VoucherUsage from '../models/VoucherUsage.js';
import VoucherCustomerUsage from '../models/VoucherCustomerUsage.js';
import CustomerFirstOrderVoucherBenefit from '../models/CustomerFirstOrderVoucherBenefit.js';
import Order from '../models/Order.js';
import { checkoutInvalid } from '../checkout/checkout-errors.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;

export interface VoucherLineInput {
  lineId: string;
  productId: string | null;
  categoryId: string | null;
  quantity: bigint;
  unitPriceVnd: bigint;
}

export interface VoucherAppliedLine {
  orderItemId: string;
  productId: string | null;
  quantity: string;
  eligibleSubtotalVnd: string;
  discountAllocationVnd: string;
}

export interface VoucherQuoteResult {
  voucherId: string;
  code: string;
  type: 'PERCENTAGE' | 'FIXED_AMOUNT';
  value: string;
  applicability: 'ALL' | 'CATEGORY' | 'PRODUCT' | 'MIXED';
  discountVnd: bigint;
  appliedLines: VoucherAppliedLine[];
}

function toBigInt(value: unknown): bigint | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value)) {
    const parsed = BigInt(value);
    return parsed <= MAX_INT64 ? parsed : null;
  }
  return null;
}

export function normalizeVoucherCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  if (!code || code.length > 40 || !/^[A-Z0-9][A-Z0-9_-]*$/.test(code)) return null;
  return code;
}

export interface VoucherEligibilityPolicy {
  applicability: 'ALL' | 'CATEGORY' | 'PRODUCT' | 'MIXED';
  categoryIds: Array<Types.ObjectId | string>;
  productIds: Array<Types.ObjectId | string>;
}

export function isVoucherLineEligible(voucher: VoucherEligibilityPolicy, line: VoucherLineInput): boolean {
  if (voucher.applicability === 'ALL') return true;
  const categoryMatch = voucher.categoryIds.some((id) => String(id) === line.categoryId);
  const productMatch = voucher.productIds.some((id) => String(id) === line.productId);
  if (voucher.applicability === 'CATEGORY') return categoryMatch;
  if (voucher.applicability === 'PRODUCT') return productMatch;
  return categoryMatch || productMatch;
}

export interface VoucherDiscountPolicy {
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: unknown;
  maxDiscountVnd?: unknown;
  minOrderVnd?: unknown;
}

export function calculateVoucherDiscount(
  voucher: VoucherDiscountPolicy,
  eligibleLines: VoucherLineInput[],
): { discountVnd: bigint; allocations: Map<string, bigint> } {
  const lineSubtotals = eligibleLines.map((line) => ({
    line,
    subtotal: line.unitPriceVnd * line.quantity,
  }));
  const eligibleSubtotal = lineSubtotals.reduce((sum, item) => sum + item.subtotal, 0n);
  if (eligibleSubtotal <= 0n) throw checkoutInvalid('Mã giảm giá không áp dụng cho sản phẩm trong giỏ.');

  const minOrder = toBigInt(voucher.minOrderVnd);
  if (minOrder !== null && eligibleSubtotal < minOrder) {
    throw checkoutInvalid('Đơn hàng chưa đạt giá trị tối thiểu để dùng mã giảm giá.');
  }

  let discount: bigint;
  const allocations = new Map<string, bigint>();
  if (voucher.discountType === 'PERCENTAGE') {
    const percent = toBigInt(voucher.discountValue);
    if (percent === null || percent <= 0n || percent > 100n)
      throw checkoutInvalid('Mã giảm giá không hợp lệ.');
    let total = 0n;
    for (const item of lineSubtotals) {
      const lineDiscount = (item.subtotal * percent) / 100n;
      allocations.set(item.line.lineId, lineDiscount);
      total += lineDiscount;
    }
    discount = total;
    const maxDiscount = toBigInt(voucher.maxDiscountVnd);
    if (maxDiscount !== null && discount > maxDiscount) {
      const diff = discount - maxDiscount;
      discount = maxDiscount;
      const last = lineSubtotals[lineSubtotals.length - 1];
      const current = allocations.get(last.line.lineId) ?? 0n;
      allocations.set(last.line.lineId, current - diff);
    }
  } else {
    const fixed = toBigInt(voucher.discountValue);
    if (fixed === null || fixed <= 0n) throw checkoutInvalid('Mã giảm giá không hợp lệ.');
    discount = fixed > eligibleSubtotal ? eligibleSubtotal : fixed;
    let allocated = 0n;
    for (let i = 0; i < lineSubtotals.length; i++) {
      const item = lineSubtotals[i];
      let lineDiscount: bigint;
      if (i === lineSubtotals.length - 1) {
        lineDiscount = discount - allocated;
      } else {
        lineDiscount = (discount * item.subtotal) / eligibleSubtotal;
        allocated += lineDiscount;
      }
      allocations.set(item.line.lineId, lineDiscount);
    }
  }

  if (discount <= 0n) throw checkoutInvalid('Mã giảm giá không tạo được mức giảm hợp lệ.');
  return { discountVnd: discount, allocations };
}

async function checkCustomerEligibility(
  voucher: InstanceType<typeof Voucher>,
  customerId: string,
  session?: mongoose.ClientSession,
): Promise<void> {
  if (voucher.customerEligibility === 'ALL') return;
  if (voucher.customerEligibility === 'SPECIFIC_CUSTOMERS') {
    if (!voucher.customerIds.some((id) => String(id) === customerId)) {
      throw checkoutInvalid('Mã giảm giá không áp dụng cho tài khoản này.');
    }
    return;
  }
  const exists = await Order.exists({ customerId: new Types.ObjectId(customerId) }).session(session ?? null);
  if (exists) throw checkoutInvalid('Mã giảm giá chỉ áp dụng cho khách hàng mới.');
}

async function checkUsageLimits(
  voucher: InstanceType<typeof Voucher>,
  customerId: string,
  session?: mongoose.ClientSession,
): Promise<void> {
  if (voucher.usageLimit !== null && voucher.usedCount >= voucher.usageLimit) {
    throw checkoutInvalid('Mã giảm giá đã hết lượt sử dụng.');
  }
  if (voucher.perCustomerLimit !== null) {
    const usage = await VoucherCustomerUsage.findOne({
      voucherId: voucher._id,
      customerId: new Types.ObjectId(customerId),
    })
      .session(session ?? null)
      .lean();
    if (usage && usage.count >= voucher.perCustomerLimit) {
      throw checkoutInvalid('Bạn đã dùng hết lượt cho mã giảm giá này.');
    }
  }
}

export async function validateAndCalculateVoucher(input: {
  code: string;
  customerId: string;
  lines: VoucherLineInput[];
  session?: mongoose.ClientSession;
  now?: Date;
}): Promise<VoucherQuoteResult> {
  const now = input.now ?? new Date();
  const code = normalizeVoucherCode(input.code);
  if (!code) throw checkoutInvalid('Mã giảm giá không hợp lệ.');
  const voucher = await Voucher.findOne({ code })
    .session(input.session ?? null)
    .exec();
  if (!voucher) throw checkoutInvalid('Mã giảm giá không tồn tại.');
  if (voucher.status !== 'ACTIVE') throw checkoutInvalid('Mã giảm giá không còn hiệu lực.');
  if (now < voucher.startsAt || now > voucher.endsAt)
    throw checkoutInvalid('Mã giảm giá đã hết hạn hoặc chưa bắt đầu.');

  await checkCustomerEligibility(voucher, input.customerId, input.session);
  await checkUsageLimits(voucher, input.customerId, input.session);

  const eligibleLines = input.lines.filter((line) => isVoucherLineEligible(voucher, line));
  if (eligibleLines.length === 0) throw checkoutInvalid('Mã giảm giá không áp dụng cho sản phẩm trong giỏ.');

  const { discountVnd: discount, allocations } = calculateVoucherDiscount(voucher, eligibleLines);

  const appliedLines: VoucherAppliedLine[] = eligibleLines.map((line) => ({
    orderItemId: line.lineId,
    productId: line.productId,
    quantity: line.quantity.toString(),
    eligibleSubtotalVnd: (line.unitPriceVnd * line.quantity).toString(),
    discountAllocationVnd: (allocations.get(line.lineId) ?? 0n).toString(),
  }));

  return {
    voucherId: String(voucher._id),
    code: voucher.code,
    type: voucher.discountType,
    value: String(voucher.discountValue),
    applicability: voucher.applicability,
    discountVnd: discount,
    appliedLines,
  };
}

export async function consumeVoucherUsage(input: {
  voucherId: string;
  orderId: string;
  customerId: string;
  discountVnd: bigint;
  appliedLines: VoucherAppliedLine[];
  isNewCustomer: boolean;
  session: mongoose.ClientSession;
}): Promise<void> {
  if (
    !Types.ObjectId.isValid(input.voucherId) ||
    !Types.ObjectId.isValid(input.orderId) ||
    !Types.ObjectId.isValid(input.customerId)
  ) {
    throw checkoutInvalid('Mã giảm giá không hợp lệ.');
  }
  const voucher = await Voucher.findById(input.voucherId).session(input.session).exec();
  if (!voucher || voucher.status !== 'ACTIVE') throw checkoutInvalid('Mã giảm giá không còn hiệu lực.');

  // total usage
  const totalResult = await Voucher.updateOne(
    {
      _id: new Types.ObjectId(input.voucherId),
      $or: [{ usageLimit: null }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }],
    },
    { $inc: { usedCount: 1, version: 1 } },
    { session: input.session },
  ).exec();
  if (totalResult.modifiedCount !== 1) throw checkoutInvalid('Mã giảm giá đã hết lượt sử dụng.');

  // per-customer usage
  if (voucher.perCustomerLimit !== null) {
    const existing = await VoucherCustomerUsage.findOne({
      voucherId: voucher._id,
      customerId: new Types.ObjectId(input.customerId),
    })
      .session(input.session)
      .exec();
    if (existing && existing.count >= voucher.perCustomerLimit) {
      throw checkoutInvalid('Bạn đã dùng hết lượt cho mã giảm giá này.');
    }
    await VoucherCustomerUsage.updateOne(
      { voucherId: voucher._id, customerId: new Types.ObjectId(input.customerId) },
      {
        $inc: { count: 1, version: 1 },
        $setOnInsert: { voucherId: voucher._id, customerId: new Types.ObjectId(input.customerId) },
      },
      { upsert: true, session: input.session },
    ).exec();
  }

  // NEW_CUSTOMER benefit
  if (voucher.customerEligibility === 'NEW_CUSTOMER') {
    try {
      await CustomerFirstOrderVoucherBenefit.create(
        [
          {
            _id: new Types.ObjectId(input.customerId),
            customerId: new Types.ObjectId(input.customerId),
            voucherId: voucher._id,
            orderId: new Types.ObjectId(input.orderId),
          },
        ],
        { session: input.session },
      );
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code: number }).code === 11000
      ) {
        throw checkoutInvalid('Mã giảm giá chỉ áp dụng cho khách hàng mới.');
      }
      throw error;
    }
  }

  await VoucherUsage.create(
    [
      {
        voucherId: voucher._id,
        orderId: new Types.ObjectId(input.orderId),
        customerId: new Types.ObjectId(input.customerId),
        discountVnd: input.discountVnd,
        appliedLines: input.appliedLines.map((line) => ({
          orderItemId: new Types.ObjectId(line.orderItemId),
          productId: line.productId ? new Types.ObjectId(line.productId) : null,
          quantity: BigInt(line.quantity),
          eligibleSubtotalVnd: BigInt(line.eligibleSubtotalVnd),
          discountAllocationVnd: BigInt(line.discountAllocationVnd),
        })),
      },
    ],
    { session: input.session },
  );
}

export async function createVoucherCode(
  voucherId: string,
  code: string,
  session: mongoose.ClientSession,
): Promise<void> {
  const VoucherCodeRegistry = (await import('../models/VoucherCodeRegistry.js')).default;
  await VoucherCodeRegistry.create([{ code, voucherId: new Types.ObjectId(voucherId), status: 'CURRENT' }], {
    session,
  });
}

export async function changeVoucherCode(
  voucherId: string,
  newCode: string,
  session: mongoose.ClientSession,
  actorId?: string,
  existingVoucher?: InstanceType<typeof Voucher>,
): Promise<void> {
  const VoucherCodeRegistry = (await import('../models/VoucherCodeRegistry.js')).default;
  const voucher = existingVoucher ?? (await Voucher.findById(voucherId).session(session).exec());
  if (!voucher) throw checkoutInvalid('Voucher không tồn tại.');
  const normalized = normalizeVoucherCode(newCode);
  if (!normalized) throw checkoutInvalid('Mã voucher không hợp lệ.');
  const existing = await VoucherCodeRegistry.findOne({ code: normalized }).session(session).lean().exec();
  if (existing) throw checkoutInvalid('Mã voucher đã tồn tại.');
  const oldCode = voucher.code;
  await VoucherCodeRegistry.create([{ code: normalized, voucherId: voucher._id, status: 'CURRENT' }], {
    session,
  });
  await VoucherCodeRegistry.updateOne(
    { code: oldCode, voucherId: voucher._id },
    { $set: { status: 'HISTORICAL' } },
    { session },
  ).exec();
  voucher.previousCodes = [...voucher.previousCodes, oldCode];
  voucher.code = normalized;
  voucher.version += 1;
  if (actorId && Types.ObjectId.isValid(actorId)) voucher.updatedBy = new Types.ObjectId(actorId);
  await voucher.save({ session });
}
