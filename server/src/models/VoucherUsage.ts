import mongoose, { Schema, type Types } from 'mongoose';

export interface VoucherUsageDocument extends mongoose.Document {
  voucherId: Types.ObjectId;
  orderId: Types.ObjectId;
  customerId: Types.ObjectId;
  discountVnd: bigint;
  appliedLines: Array<{
    orderItemId: Types.ObjectId;
    productId: Types.ObjectId | null;
    quantity: bigint;
    eligibleSubtotalVnd: bigint;
    discountAllocationVnd: bigint;
  }>;
  createdAt: Date;
}

const VoucherUsageSchema = new Schema<VoucherUsageDocument>(
  {
    voucherId: { type: Schema.Types.ObjectId, ref: 'Voucher', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    discountVnd: {
      type: Schema.Types.BigInt,
      required: true,
      validate: (v: unknown) => typeof v === 'bigint' && v >= 0n,
    },
    appliedLines: {
      type: [
        new Schema(
          {
            orderItemId: { type: Schema.Types.ObjectId, required: true },
            productId: { type: Schema.Types.ObjectId, default: null },
            quantity: { type: Schema.Types.BigInt, required: true },
            eligibleSubtotalVnd: { type: Schema.Types.BigInt, required: true },
            discountAllocationVnd: { type: Schema.Types.BigInt, required: true },
          },
          { _id: false },
        ),
      ],
      required: true,
      default: [],
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

VoucherUsageSchema.index({ orderId: 1 }, { unique: true });
VoucherUsageSchema.index({ voucherId: 1, customerId: 1 });

export const VoucherUsage = mongoose.model<VoucherUsageDocument>('VoucherUsage', VoucherUsageSchema);
export default VoucherUsage;
