import { Schema, model } from 'mongoose';

const issueLineSchema = new Schema({
  variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true },
  skuSnapshot: { type: String, required: true, trim: true },
  quantity: {
    type: Schema.Types.BigInt,
    required: true,
    validate: { validator: (value: bigint) => value > 0n, message: 'Số lượng xuất phải lớn hơn 0.' },
  },
  orderItemId: { type: Schema.Types.ObjectId, default: undefined },
  note: { type: String, trim: true, default: '' },
});

const inventoryIssueSchema = new Schema(
  {
    issueCode: { type: String, required: true, trim: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: undefined },
    status: { type: String, enum: ['DRAFT', 'POSTED', 'CANCELLED'], required: true, default: 'DRAFT' },
    issuedAt: { type: Date, required: true, default: Date.now },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    postedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    postedAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, default: null },
    note: { type: String, trim: true, default: '' },
    lines: { type: [issueLineSchema], required: true, default: [] },
  },
  { timestamps: true },
);

inventoryIssueSchema.index({ issueCode: 1 }, { unique: true, name: 'uniq_inventory_issue_code' });
inventoryIssueSchema.index({ status: 1, issuedAt: -1 }, { name: 'inventory_issue_status_date' });
inventoryIssueSchema.index(
  { createdBy: 1, status: 1, updatedAt: -1 },
  { name: 'inventory_issue_owner_status' },
);
inventoryIssueSchema.index({ orderId: 1 }, { unique: true, sparse: true, name: 'uniq_order_linked_issue' });

inventoryIssueSchema.pre('validate', function validateIssue() {
  if (!this.lines.length) this.invalidate('lines', 'Phiếu phải có ít nhất một dòng SKU.');
  if (this.status === 'POSTED' && (!this.postedBy || !this.postedAt)) {
    this.invalidate('postedBy', 'Phiếu đã ghi sổ phải có người và thời điểm ghi sổ.');
  }
  if (this.status === 'CANCELLED' && (!this.cancelledBy || !this.cancelledAt)) {
    this.invalidate('cancelledBy', 'Phiếu đã hủy phải có người và thời điểm hủy.');
  }
});

const InventoryIssue = model('InventoryIssue', inventoryIssueSchema);
export default InventoryIssue;
