import mongoose, { Types } from 'mongoose';
import Voucher from '../models/Voucher.js';
import VoucherCodeRegistry from '../models/VoucherCodeRegistry.js';
import { checkoutInvalid } from '../checkout/checkout-errors.js';
import { normalizeVoucherCode } from './voucher-service.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;

function toBigInt(value: unknown, field: string, required = false): bigint | null {
  if (value === null || value === undefined || value === '') {
    if (required) throw checkoutInvalid(`${field} là bắt buộc.`);
    return null;
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value)) {
    const parsed = BigInt(value);
    if (parsed > MAX_INT64) throw checkoutInvalid(`${field} vượt giới hạn.`);
    return parsed;
  }
  throw checkoutInvalid(`${field} không hợp lệ.`);
}

function toDate(value: unknown, field: string): Date {
  if (typeof value !== 'string' || !value.trim()) throw checkoutInvalid(`${field} là bắt buộc.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw checkoutInvalid(`${field} không hợp lệ.`);
  return date;
}

function toOptionalNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
  }
  throw checkoutInvalid(`${field} không hợp lệ.`);
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && Types.ObjectId.isValid(item));
}

function toIdArray(value: unknown, field: string): Types.ObjectId[] {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string' || !Types.ObjectId.isValid(item))
  ) {
    throw checkoutInvalid(`${field} không hợp lệ.`);
  }
  return (value as string[]).map((id) => new Types.ObjectId(id));
}

function toVoucherDto(
  voucher: import('mongoose').Require_id<import('mongoose').InferSchemaType<typeof Voucher.schema>>,
) {
  return {
    id: String(voucher._id),
    code: voucher.code,
    name: voucher.name,
    discountType: voucher.discountType,
    discountValue: String(voucher.discountValue),
    maxDiscountVnd:
      voucher.maxDiscountVnd === null || voucher.maxDiscountVnd === undefined
        ? null
        : String(voucher.maxDiscountVnd),
    applicability: voucher.applicability,
    categoryIds: (voucher.categoryIds ?? []).map(String),
    productIds: (voucher.productIds ?? []).map(String),
    customerEligibility: voucher.customerEligibility,
    customerIds: (voucher.customerIds ?? []).map(String),
    minOrderVnd:
      voucher.minOrderVnd === null || voucher.minOrderVnd === undefined ? null : String(voucher.minOrderVnd),
    usageLimit: voucher.usageLimit,
    perCustomerLimit: voucher.perCustomerLimit,
    usedCount: voucher.usedCount,
    status: voucher.status,
    startsAt: voucher.startsAt.toISOString(),
    endsAt: voucher.endsAt.toISOString(),
    previousCodes: (voucher.previousCodes ?? []).map(String),
    version: voucher.version,
    createdBy: voucher.createdBy ? String(voucher.createdBy) : null,
    updatedBy: voucher.updatedBy ? String(voucher.updatedBy) : null,
    createdAt: voucher.createdAt instanceof Date ? voucher.createdAt.toISOString() : null,
    updatedAt: voucher.updatedAt instanceof Date ? voucher.updatedAt.toISOString() : null,
  };
}

export async function listVouchers(query: Record<string, unknown> = {}) {
  const q = typeof query.q === 'string' ? query.q.trim() : '';
  const status = typeof query.status === 'string' ? query.status : 'all';
  const type = typeof query.type === 'string' ? query.type : 'all';
  const page = Math.max(1, Number(query.page) || 1);
  const limit = [10, 20, 50].includes(Number(query.limit)) ? Number(query.limit) : 10;

  const filter: Record<string, unknown> = {};
  if (status !== 'all') filter.status = status;
  if (type !== 'all') filter.discountType = type;
  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ code: regex }, { name: regex }];
  }

  const totalItems = await Voucher.countDocuments(filter).exec();
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));
  const safePage = Math.min(page, totalPages);
  const vouchers = await Voucher.find(filter)
    .sort({ createdAt: -1 })
    .skip((safePage - 1) * limit)
    .limit(limit)
    .lean()
    .exec();

  return {
    items: vouchers.map((voucher) => toVoucherDto(voucher)),
    page: safePage,
    pageSize: limit,
    totalItems,
    totalPages,
  };
}

export async function createVoucher(body: unknown, actorId: string) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw checkoutInvalid('Dữ liệu voucher không hợp lệ.');
  const input = body as Record<string, unknown>;
  const code = normalizeVoucherCode(input.code);
  if (!code) throw checkoutInvalid('Mã voucher không hợp lệ.');
  if (typeof input.name !== 'string' || !input.name.trim()) throw checkoutInvalid('Tên voucher là bắt buộc.');
  const discountType = input.discountType;
  if (discountType !== 'PERCENTAGE' && discountType !== 'FIXED_AMOUNT')
    throw checkoutInvalid('Loại giảm giá không hợp lệ.');
  const applicability = input.applicability ?? 'ALL';
  if (!['ALL', 'CATEGORY', 'PRODUCT', 'MIXED'].includes(String(applicability)))
    throw checkoutInvalid('Phạm vi áp dụng không hợp lệ.');
  const customerEligibility = input.customerEligibility ?? 'ALL';
  if (!['ALL', 'NEW_CUSTOMER', 'SPECIFIC_CUSTOMERS'].includes(String(customerEligibility)))
    throw checkoutInvalid('Điều kiện khách hàng không hợp lệ.');

  const discountValue = toBigInt(input.discountValue, 'Giá trị giảm', true);
  if (discountValue === null || discountValue <= 0n) throw checkoutInvalid('Giá trị giảm không hợp lệ.');
  if (discountType === 'PERCENTAGE' && discountValue > 100n)
    throw checkoutInvalid('Phần trăm giảm phải từ 1 đến 100.');

  const maxDiscountVnd = discountType === 'PERCENTAGE' ? toBigInt(input.maxDiscountVnd, 'Giảm tối đa') : null;
  const minOrderVnd = toBigInt(input.minOrderVnd, 'Đơn tối thiểu');
  const startsAt = toDate(input.startsAt, 'Ngày bắt đầu');
  const endsAt = toDate(input.endsAt, 'Ngày kết thúc');
  if (endsAt <= startsAt) throw checkoutInvalid('Ngày kết thúc phải sau ngày bắt đầu.');
  const usageLimit = toOptionalNumber(input.usageLimit, 'Giới hạn lượt dùng');
  const perCustomerLimit = toOptionalNumber(input.perCustomerLimit, 'Giới hạn mỗi khách');
  if (!Types.ObjectId.isValid(actorId)) throw checkoutInvalid('Tài khoản không hợp lệ.');

  const categoryIds = toStringArray(input.categoryIds).map((id) => new Types.ObjectId(id));
  const productIds = toStringArray(input.productIds).map((id) => new Types.ObjectId(id));
  const customerIds = toStringArray(input.customerIds).map((id) => new Types.ObjectId(id));

  if (customerEligibility === 'SPECIFIC_CUSTOMERS' && customerIds.length === 0) {
    throw checkoutInvalid('Cần chọn ít nhất một khách hàng.');
  }
  if (
    (applicability === 'CATEGORY' || applicability === 'MIXED') &&
    categoryIds.length === 0 &&
    applicability === 'CATEGORY'
  ) {
    throw checkoutInvalid('Cần chọn ít nhất một danh mục.');
  }
  if (
    (applicability === 'PRODUCT' || applicability === 'MIXED') &&
    productIds.length === 0 &&
    applicability === 'PRODUCT'
  ) {
    throw checkoutInvalid('Cần chọn ít nhất một sản phẩm.');
  }

  const session = await mongoose.startSession();
  try {
    let voucherId = '';
    await session.withTransaction(async () => {
      const existingCode = await VoucherCodeRegistry.findOne({ code }).session(session).lean().exec();
      if (existingCode) throw checkoutInvalid('Mã voucher đã tồn tại.');
      const existingVoucher = await Voucher.findOne({ code }).session(session).lean().exec();
      if (existingVoucher) throw checkoutInvalid('Mã voucher đã tồn tại.');

      const voucher = await Voucher.create(
        [
          {
            code,
            name: String(input.name).trim(),
            discountType,
            discountValue,
            maxDiscountVnd,
            applicability: String(applicability) as import('../models/Voucher.js').VoucherApplicability,
            categoryIds,
            productIds,
            customerEligibility: String(
              customerEligibility,
            ) as import('../models/Voucher.js').VoucherCustomerEligibility,
            customerIds,
            minOrderVnd,
            usageLimit,
            perCustomerLimit,
            status: input.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
            startsAt,
            endsAt,
            createdBy: new Types.ObjectId(actorId),
            version: 0,
          },
        ],
        { session },
      );
      voucherId = String(voucher[0]._id);
      await VoucherCodeRegistry.create([{ code, voucherId: voucher[0]._id, status: 'CURRENT' }], { session });
    });
    const created = await Voucher.findById(voucherId).lean().exec();
    if (!created) throw checkoutInvalid('Không tìm thấy voucher.');
    // Route owns the outer { voucher } envelope; services return the DTO itself.
    return toVoucherDto(created);
  } finally {
    await session.endSession();
  }
}

export async function updateVoucher(voucherId: string, body: unknown, actorId: string) {
  if (!Types.ObjectId.isValid(voucherId)) throw checkoutInvalid('Voucher không hợp lệ.');
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw checkoutInvalid('Dữ liệu voucher không hợp lệ.');
  const input = body as Record<string, unknown>;
  if (!Types.ObjectId.isValid(actorId)) throw checkoutInvalid('Tài khoản không hợp lệ.');
  const actor = new Types.ObjectId(actorId);

  const session = await mongoose.startSession();
  try {
    let resultId = '';
    await session.withTransaction(async () => {
      const voucher = await Voucher.findById(voucherId).session(session).exec();
      if (!voucher) throw checkoutInvalid('Không tìm thấy voucher.');

      if (input.name !== undefined) {
        if (typeof input.name !== 'string' || !input.name.trim())
          throw checkoutInvalid('Tên voucher là bắt buộc.');
        voucher.name = input.name.trim();
      }
      if (input.code !== undefined && (typeof input.code !== 'string' || !input.code.trim())) {
        throw checkoutInvalid('Mã voucher không hợp lệ.');
      }
      if (input.discountType !== undefined) {
        if (input.discountType !== 'PERCENTAGE' && input.discountType !== 'FIXED_AMOUNT') {
          throw checkoutInvalid('Loại giảm giá không hợp lệ.');
        }
        voucher.discountType = input.discountType;
      }
      if (input.discountValue !== undefined) {
        const value = toBigInt(input.discountValue, 'Giá trị giảm', true);
        if (value === null || value <= 0n) throw checkoutInvalid('Giá trị giảm không hợp lệ.');
        if (voucher.discountType === 'PERCENTAGE' && value > 100n)
          throw checkoutInvalid('Phần trăm giảm phải từ 1 đến 100.');
        voucher.discountValue = value;
      }
      if (input.maxDiscountVnd !== undefined)
        voucher.maxDiscountVnd = toBigInt(input.maxDiscountVnd, 'Giảm tối đa');
      if (voucher.discountType === 'FIXED_AMOUNT') voucher.maxDiscountVnd = null;
      if (input.minOrderVnd !== undefined) voucher.minOrderVnd = toBigInt(input.minOrderVnd, 'Đơn tối thiểu');
      if (input.applicability !== undefined) {
        if (!['ALL', 'CATEGORY', 'PRODUCT', 'MIXED'].includes(String(input.applicability))) {
          throw checkoutInvalid('Phạm vi áp dụng không hợp lệ.');
        }
        voucher.applicability = String(input.applicability) as 'ALL' | 'CATEGORY' | 'PRODUCT' | 'MIXED';
      }
      if (input.categoryIds !== undefined)
        voucher.categoryIds = toIdArray(input.categoryIds, 'Danh mục áp dụng');
      if (input.productIds !== undefined)
        voucher.productIds = toIdArray(input.productIds, 'Sản phẩm áp dụng');
      if (input.customerEligibility !== undefined) {
        if (!['ALL', 'NEW_CUSTOMER', 'SPECIFIC_CUSTOMERS'].includes(String(input.customerEligibility))) {
          throw checkoutInvalid('Điều kiện khách hàng không hợp lệ.');
        }
        voucher.customerEligibility = String(input.customerEligibility) as
          'ALL' | 'NEW_CUSTOMER' | 'SPECIFIC_CUSTOMERS';
      }
      if (input.customerIds !== undefined)
        voucher.customerIds = toIdArray(input.customerIds, 'Khách hàng áp dụng');
      if (input.usageLimit !== undefined)
        voucher.usageLimit = toOptionalNumber(input.usageLimit, 'Giới hạn lượt dùng');
      if (input.perCustomerLimit !== undefined)
        voucher.perCustomerLimit = toOptionalNumber(input.perCustomerLimit, 'Giới hạn mỗi khách');
      if (input.startsAt !== undefined) voucher.startsAt = toDate(input.startsAt, 'Ngày bắt đầu');
      if (input.endsAt !== undefined) voucher.endsAt = toDate(input.endsAt, 'Ngày kết thúc');
      if (voucher.endsAt <= voucher.startsAt) throw checkoutInvalid('Ngày kết thúc phải sau ngày bắt đầu.');
      if (input.status !== undefined) {
        if (input.status !== 'ACTIVE' && input.status !== 'INACTIVE')
          throw checkoutInvalid('Trạng thái voucher không hợp lệ.');
        voucher.status = input.status;
      }
      if (voucher.customerEligibility === 'SPECIFIC_CUSTOMERS' && voucher.customerIds.length === 0) {
        throw checkoutInvalid('Cần chọn ít nhất một khách hàng.');
      }
      if (voucher.applicability === 'CATEGORY' && voucher.categoryIds.length === 0) {
        throw checkoutInvalid('Cần chọn ít nhất một danh mục.');
      }
      if (voucher.applicability === 'PRODUCT' && voucher.productIds.length === 0) {
        throw checkoutInvalid('Cần chọn ít nhất một sản phẩm.');
      }
      if (voucher.usageLimit !== null && voucher.usedCount > voucher.usageLimit) {
        throw checkoutInvalid('Giới hạn lượt dùng không được nhỏ hơn số lượt đã dùng.');
      }
      voucher.updatedBy = actor;

      if (typeof input.code === 'string' && input.code.trim().toUpperCase() !== voucher.code) {
        const { changeVoucherCode } = await import('./voucher-service.js');
        await changeVoucherCode(String(voucher._id), input.code, session, actorId, voucher);
      } else {
        voucher.version += 1;
        await voucher.save({ session });
      }
      resultId = String(voucher._id);
    });
    const updated = await Voucher.findById(resultId).lean().exec();
    if (!updated) throw checkoutInvalid('Không tìm thấy voucher.');
    return toVoucherDto(updated);
  } finally {
    await session.endSession();
  }
}

export async function updateVoucherStatus(voucherId: string, status: string, actorId?: string) {
  if (!Types.ObjectId.isValid(voucherId)) throw checkoutInvalid('Voucher không hợp lệ.');
  if (status !== 'ACTIVE' && status !== 'INACTIVE') throw checkoutInvalid('Trạng thái voucher không hợp lệ.');
  if (actorId !== undefined && !Types.ObjectId.isValid(actorId))
    throw checkoutInvalid('Tài khoản không hợp lệ.');
  const set: Record<string, unknown> = { status };
  if (actorId) set.updatedBy = new Types.ObjectId(actorId);
  const voucher = await Voucher.findByIdAndUpdate(
    voucherId,
    { $set: set, $inc: { version: 1 } },
    { new: true },
  ).exec();
  if (!voucher) throw checkoutInvalid('Không tìm thấy voucher.');
  return toVoucherDto(voucher);
}
