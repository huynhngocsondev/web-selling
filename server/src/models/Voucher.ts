import mongoose, { Schema, type Types } from 'mongoose';

export type VoucherDiscountType = 'PERCENTAGE' | 'FIXED_AMOUNT';
export type VoucherApplicability = 'ALL' | 'CATEGORY' | 'PRODUCT' | 'MIXED';
export type VoucherCustomerEligibility = 'ALL' | 'NEW_CUSTOMER' | 'SPECIFIC_CUSTOMERS';
export type VoucherStatus = 'ACTIVE' | 'INACTIVE' | 'EXPIRED';

export interface VoucherDocument extends mongoose.Document {
  code: string;
  name: string;
  discountType: VoucherDiscountType;
  discountValue: bigint;
  maxDiscountVnd: bigint | null;
  applicability: VoucherApplicability;
  categoryIds: Types.ObjectId[];
  productIds: Types.ObjectId[];
  customerEligibility: VoucherCustomerEligibility;
  customerIds: Types.ObjectId[];
  minOrderVnd: bigint | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  usedCount: number;
  status: VoucherStatus;
  startsAt: Date;
  endsAt: Date;
  previousCodes: string[];
  version: number;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const VoucherSchema = new Schema<VoucherDocument>(
  {
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    discountType: { type: String, enum: ['PERCENTAGE', 'FIXED_AMOUNT'], required: true },
    discountValue: { type: Schema.Types.Mixed, required: true },
    maxDiscountVnd: { type: Schema.Types.Mixed, default: null },
    applicability: {
      type: String,
      enum: ['ALL', 'CATEGORY', 'PRODUCT', 'MIXED'],
      required: true,
      default: 'ALL',
    },
    categoryIds: { type: [Schema.Types.ObjectId], default: [] },
    productIds: { type: [Schema.Types.ObjectId], default: [] },
    customerEligibility: {
      type: String,
      enum: ['ALL', 'NEW_CUSTOMER', 'SPECIFIC_CUSTOMERS'],
      required: true,
      default: 'ALL',
    },
    customerIds: { type: [Schema.Types.ObjectId], default: [] },
    minOrderVnd: { type: Schema.Types.Mixed, default: null },
    usageLimit: { type: Number, default: null, min: 1 },
    perCustomerLimit: { type: Number, default: null, min: 1 },
    usedCount: { type: Number, required: true, default: 0, min: 0 },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE', 'EXPIRED'], required: true, default: 'ACTIVE' },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    previousCodes: { type: [String], default: [] },
    version: { type: Number, required: true, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

VoucherSchema.index({ code: 1 }, { unique: true });
VoucherSchema.index({ status: 1, startsAt: 1, endsAt: 1 });

export const Voucher = mongoose.model<VoucherDocument>('Voucher', VoucherSchema);
export default Voucher;
