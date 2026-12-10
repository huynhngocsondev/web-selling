import mongoose, { Schema, type Types } from 'mongoose';

export interface VoucherCodeRegistryDocument extends mongoose.Document {
  code: string;
  voucherId: Types.ObjectId;
  status: 'CURRENT' | 'HISTORICAL';
  createdAt: Date;
}

const VoucherCodeRegistrySchema = new Schema<VoucherCodeRegistryDocument>(
  {
    code: { type: String, required: true, uppercase: true, trim: true },
    voucherId: { type: Schema.Types.ObjectId, ref: 'Voucher', required: true },
    status: { type: String, enum: ['CURRENT', 'HISTORICAL'], required: true, default: 'CURRENT' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

VoucherCodeRegistrySchema.index({ code: 1 }, { unique: true });
VoucherCodeRegistrySchema.index({ voucherId: 1, status: 1 });

export const VoucherCodeRegistry = mongoose.model<VoucherCodeRegistryDocument>(
  'VoucherCodeRegistry',
  VoucherCodeRegistrySchema,
);
export default VoucherCodeRegistry;
