import { Schema, model } from 'mongoose';
import {
  COST_SOURCES,
  guardCostModelInitialization,
  nonnegativeInt64,
  positiveInt64,
  signedInt64,
} from './cost-model-validation.js';
import { REPORT_SCOPES } from '../reports/report-scope.js';

const kinds = [
  'SALE',
  'SALES_DEDUCTION',
  'DEDUCTION_COMPENSATION',
  'COGS',
  'COGS_REVERSAL',
  'DAMAGE_LOSS',
  'DELIVERY_LOSS',
  'LOSS_COMPENSATION',
  'NON_SALE_ISSUE',
] as const;

const schema = new Schema(
  {
    sourceKey: { type: String, required: true, trim: true, immutable: true },
    sourceType: { type: String, required: true, trim: true, immutable: true },
    sourceId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    sourceLineId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    kind: { type: String, enum: kinds, required: true, immutable: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null, immutable: true },
    orderItemId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', default: null, immutable: true },
    productIdSnapshot: { type: Schema.Types.ObjectId, default: null, immutable: true },
    categoryIdSnapshot: { type: Schema.Types.ObjectId, default: null, immutable: true },
    skuSnapshot: { type: String, default: null, trim: true, maxlength: 500, immutable: true },
    productNameSnapshot: { type: String, default: null, trim: true, maxlength: 500, immutable: true },
    productCodeSnapshot: { type: String, default: null, trim: true, maxlength: 500, immutable: true },
    categoryNameSnapshot: { type: String, default: null, trim: true, maxlength: 500, immutable: true },
    quantity: { type: Schema.Types.BigInt, required: true, validate: nonnegativeInt64, immutable: true },
    amountVnd: { type: Schema.Types.BigInt, default: null, immutable: true },
    costState: {
      type: String,
      enum: ['KNOWN', 'INCOMPLETE', 'NOT_APPLICABLE'],
      required: true,
      immutable: true,
    },
    /** Cost provenance; independent of the order/report `scope`. */
    costSource: { type: String, enum: COST_SOURCES, default: 'GROUNDED', immutable: true },
    scope: { type: String, enum: REPORT_SCOPES, required: true, immutable: true },
    effectiveAt: { type: Date, required: true, immutable: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
    compensatesEventId: { type: Schema.Types.ObjectId, ref: 'BusinessEvent', default: null, immutable: true },
    decisionId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    decisionVersion: {
      type: Number,
      min: 0,
      default: null,
      validate: (value: number | null) => value === null || Number.isSafeInteger(value),
      immutable: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

guardCostModelInitialization(schema);
schema.index({ sourceKey: 1 }, { unique: true, name: 'uniq_business_event_source' });
schema.index({ scope: 1, effectiveAt: -1, kind: 1 }, { name: 'business_event_scope_date_kind' });
// Report scope may be assigned after the sale; filtering by the event's original
// scope would omit reclassified orders. Bound the date scan before resolving scope.
schema.index({ effectiveAt: 1, _id: 1, kind: 1 }, { name: 'business_event_report_date_id_kind' });
schema.index({ orderId: 1, orderItemId: 1, kind: 1 }, { name: 'business_event_order_item_kind' });
schema.pre('validate', function validateBusinessEvent() {
  if (
    this.kind !== 'DEDUCTION_COMPENSATION' &&
    this.kind !== 'LOSS_COMPENSATION' &&
    this.amountVnd !== null &&
    !nonnegativeInt64(this.amountVnd as bigint)
  ) {
    this.invalidate('amountVnd', 'Số tiền phải là VND int64 không âm.');
  }
  if (
    (this.kind === 'DEDUCTION_COMPENSATION' || this.kind === 'LOSS_COMPENSATION') &&
    ((this.amountVnd !== null && !signedInt64(this.amountVnd as bigint)) ||
      (this.kind === 'DEDUCTION_COMPENSATION' && this.amountVnd === null) ||
      (this.kind === 'LOSS_COMPENSATION' && this.amountVnd === null && this.costState !== 'INCOMPLETE') ||
      !this.compensatesEventId)
  ) {
    this.invalidate('amountVnd', 'Bù trừ cần số tiền có dấu và sự kiện gốc.');
  }
  const costAmount = !['SALE', 'SALES_DEDUCTION', 'DEDUCTION_COMPENSATION'].includes(this.kind);
  if (costAmount && this.costState === 'INCOMPLETE' && this.amountVnd !== null) {
    this.invalidate('amountVnd', 'Thiếu cost phải là null.');
  }
  if (this.costState === 'KNOWN' && this.amountVnd === null)
    this.invalidate('amountVnd', 'Cost đã biết phải có số tiền.');
  if (!costAmount && this.amountVnd === null)
    this.invalidate('amountVnd', 'Doanh thu/giảm trừ phải có số tiền.');
  if (
    (this.kind === 'SALE' || this.kind === 'COGS') &&
    (!this.orderId || !this.orderItemId || !positiveInt64(this.quantity as bigint))
  ) {
    this.invalidate('orderItemId', 'Ghi nhận bán hàng cần dòng đơn và lượng dương.');
  }
});

export default model('BusinessEvent', schema);
