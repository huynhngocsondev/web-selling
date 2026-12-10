import mongoose, { Schema, type Types } from 'mongoose';

export interface VoucherCustomerUsageDocument extends mongoose.Document {
  voucherId: Types.ObjectId;
  customerId: Types.ObjectId;
  count: number;
  version: number;
}

const VoucherCustomerUsageSchema = new Schema<VoucherCustomerUsageDocument>(
  {
    voucherId: { type: Schema.Types.ObjectId, ref: 'Voucher', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    count: { type: Number, required: true, default: 0, min: 0 },
    version: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, versionKey: false },
);

VoucherCustomerUsageSchema.index({ voucherId: 1, customerId: 1 }, { unique: true });

export const VoucherCustomerUsage = mongoose.model<VoucherCustomerUsageDocument>(
  'VoucherCustomerUsage',
  VoucherCustomerUsageSchema,
);
export default VoucherCustomerUsage;
