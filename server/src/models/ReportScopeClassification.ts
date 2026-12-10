import { Schema, model } from 'mongoose';
import { evidence, guardCostModelInitialization } from './cost-model-validation.js';
import { REPORT_SCOPES } from '../reports/report-scope.js';

const schema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    scope: { type: String, enum: REPORT_SCOPES, required: true, immutable: true },
    originEvidence: { type: String, required: true, trim: true, maxlength: 1000, immutable: true },
    reason: { type: String, trim: true, default: '', maxlength: 1000, immutable: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    effectiveAt: { type: Date, required: true, default: Date.now, immutable: true },
    operationKey: { type: String, required: true, trim: true, immutable: true },
    requestFingerprint: { type: String, required: true, match: /^[a-f\d]{64}$/, immutable: true },
    supersedesId: {
      type: Schema.Types.ObjectId,
      ref: 'ReportScopeClassification',
      default: null,
      immutable: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

guardCostModelInitialization(schema);
schema.index({ operationKey: 1 }, { unique: true, name: 'uniq_report_scope_operation' });
schema.index({ orderId: 1 }, { unique: true, name: 'uniq_report_scope_order_initial' });
schema.pre('validate', function validateScopeEvidence() {
  if (!evidence(this.originEvidence)) this.invalidate('originEvidence', 'Phân loại cần căn cứ nguồn.');
});

export default model('ReportScopeClassification', schema);
