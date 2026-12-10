import { model, Schema } from 'mongoose';

const refundEvidenceSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    targetKind: {
      type: String,
      enum: ['CASE', 'RETURN', 'NO_RETURN', 'VNPAY_DELIVERY'],
      required: true,
      immutable: true,
    },
    targetId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    paymentEventId: { type: Schema.Types.ObjectId, ref: 'PaymentEvent', default: null },
    storageKey: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
    imageBytes: { type: Buffer, select: false, immutable: true },
    storageState: { type: String, enum: ['WRITING', 'READY', 'DELETING'], required: true, default: 'READY' },
    contentType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
      required: true,
      immutable: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
      max: 5 * 1024 * 1024,
      validate: Number.isSafeInteger,
      immutable: true,
    },
  },
  { timestamps: true, versionKey: false },
);

refundEvidenceSchema.index({ storageKey: 1 }, { unique: true, name: 'uniq_refund_evidence_storage_key' });
refundEvidenceSchema.index({ paymentEventId: 1 }, { name: 'refund_evidence_event' });
refundEvidenceSchema.index(
  { targetKind: 1, targetId: 1, uploadedBy: 1, paymentEventId: 1 },
  { name: 'refund_evidence_staging_owner' },
);

const RefundEvidence = model('RefundEvidence', refundEvidenceSchema);
export default RefundEvidence;
