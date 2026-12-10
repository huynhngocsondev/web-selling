import { model, Schema } from 'mongoose';

const returnEvidenceSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    requestId: { type: Schema.Types.ObjectId, ref: 'CustomerReturnRequest', default: null },
    orderItemId: { type: Schema.Types.ObjectId, default: null },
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

returnEvidenceSchema.index({ storageKey: 1 }, { unique: true, name: 'uniq_return_evidence_storage_key' });
returnEvidenceSchema.index({ customerId: 1, requestId: 1 }, { name: 'return_evidence_owner_request' });

const ReturnEvidence = model('ReturnEvidence', returnEvidenceSchema);
export default ReturnEvidence;
