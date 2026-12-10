import mongoose, { Schema, type Types } from 'mongoose';

export interface CustomerFirstOrderVoucherBenefitDocument extends mongoose.Document {
  _id: Types.ObjectId;
  customerId: Types.ObjectId;
  voucherId: Types.ObjectId;
  orderId: Types.ObjectId;
  createdAt: Date;
}

const CustomerFirstOrderVoucherBenefitSchema = new Schema<CustomerFirstOrderVoucherBenefitDocument>(
  {
    _id: { type: Schema.Types.ObjectId, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    voucherId: { type: Schema.Types.ObjectId, ref: 'Voucher', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

CustomerFirstOrderVoucherBenefitSchema.index({ customerId: 1 }, { unique: true });

export const CustomerFirstOrderVoucherBenefit = mongoose.model<CustomerFirstOrderVoucherBenefitDocument>(
  'CustomerFirstOrderVoucherBenefit',
  CustomerFirstOrderVoucherBenefitSchema,
);
export default CustomerFirstOrderVoucherBenefit;
