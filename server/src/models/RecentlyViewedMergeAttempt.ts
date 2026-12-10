import mongoose, { Schema } from 'mongoose';

export type RecentlyViewedMergeStatus = 'PENDING' | 'COMPLETED';

export interface RecentlyViewedMergeAttemptRecord {
  customerId: mongoose.Types.ObjectId;
  syncAttemptId: string;
  payloadFingerprint: string;
  status: RecentlyViewedMergeStatus;
  committedAt?: Date;
  resultVersion?: number;
  createdAt: Date;
  updatedAt: Date;
}

const recentlyViewedMergeAttemptSchema = new Schema<RecentlyViewedMergeAttemptRecord>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    syncAttemptId: {
      type: String,
      required: true,
      trim: true,
      minlength: 16,
      maxlength: 100,
      immutable: true,
    },
    payloadFingerprint: { type: String, required: true, match: /^[a-f\d]{64}$/, immutable: true },
    status: { type: String, enum: ['PENDING', 'COMPLETED'], required: true, default: 'PENDING' },
    committedAt: { type: Date, default: undefined },
    resultVersion: { type: Number, min: 0, default: undefined },
  },
  { timestamps: true, versionKey: false },
);

recentlyViewedMergeAttemptSchema.index(
  { syncAttemptId: 1 },
  { unique: true, name: 'uniq_recent_history_sync_attempt' },
);

recentlyViewedMergeAttemptSchema.pre('validate', function validateCompletion() {
  if (this.status === 'COMPLETED' && (!this.committedAt || !Number.isSafeInteger(this.resultVersion))) {
    this.invalidate('status', 'Attempt hoàn tất cần thời điểm commit và version kết quả.');
  }
  if (this.status === 'PENDING' && (this.committedAt || this.resultVersion !== undefined)) {
    this.invalidate('status', 'Attempt đang chờ không được có kết quả commit.');
  }
});

const RecentlyViewedMergeAttempt =
  mongoose.models.RecentlyViewedMergeAttempt ||
  mongoose.model<RecentlyViewedMergeAttemptRecord>(
    'RecentlyViewedMergeAttempt',
    recentlyViewedMergeAttemptSchema,
  );
export default RecentlyViewedMergeAttempt;
