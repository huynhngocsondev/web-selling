import { Schema, model } from 'mongoose';

const receiptLineSchema = new Schema({
  variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true },
  skuSnapshot: { type: String, required: true, trim: true },
  quantity: {
    type: Schema.Types.BigInt,
    required: true,
    validate: { validator: (value: bigint) => value >= 0n, message: 'Số lượng kiểm kê không được âm.' },
  },
  note: { type: String, trim: true, default: '' },
  countSource: { type: String, trim: true, default: '' },
  returnOrderItemId: { type: Schema.Types.ObjectId, default: null, immutable: true },
});

const inventoryReceiptSchema = new Schema({
  receiptCode: { type: String, required: true, trim: true },
  returnRequestId: { type: Schema.Types.ObjectId, ref: 'CustomerReturnRequest', default: null, immutable: true },
  returnHandlingId: { type: Schema.Types.ObjectId, ref: 'ReturnInventoryHandling', default: null, immutable: true },
  deliveryReturnBatchId: { type: Schema.Types.ObjectId, ref: 'FailedDeliveryReturn', default: null, immutable: true },
  returnFingerprint: { type: String, default: null, immutable: true },
  kind: { type: String, enum: ['RECEIPT', 'OPENING_BALANCE'], required: true, default: 'RECEIPT' },
  status: { type: String, enum: ['DRAFT', 'POSTED', 'CANCELLED'], required: true, default: 'DRAFT' },
  receivedAt: { type: Date, required: true, default: Date.now },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  postedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  postedAt: { type: Date, default: null },
  cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  cancelledAt: { type: Date, default: null },
  cancelReason: { type: String, trim: true, default: null },
  note: { type: String, trim: true, default: '' },
  lines: { type: [receiptLineSchema], required: true, default: [] },
}, { timestamps: true });

inventoryReceiptSchema.index({ receiptCode: 1 }, { unique: true, name: 'uniq_inventory_receipt_code' });
inventoryReceiptSchema.index({ returnRequestId: 1 }, { unique: true, name: 'uniq_inventory_return_request', partialFilterExpression: { returnRequestId: { $type: 'objectId' } } });
inventoryReceiptSchema.index({ returnHandlingId: 1 }, { unique: true, name: 'uniq_inventory_return_handling', partialFilterExpression: { returnHandlingId: { $type: 'objectId' } } });
inventoryReceiptSchema.index({ deliveryReturnBatchId: 1 }, { unique: true, name: 'uniq_failed_delivery_receipt', partialFilterExpression: { deliveryReturnBatchId: { $type: 'objectId' } } });
inventoryReceiptSchema.index({ status: 1, receivedAt: -1 }, { name: 'inventory_receipt_status_date' });
inventoryReceiptSchema.index({ createdBy: 1, status: 1, updatedAt: -1 }, { name: 'inventory_receipt_owner_status' });

inventoryReceiptSchema.pre('validate', function validateReceipt() {
  if (!this.lines.length) this.invalidate('lines', 'Phiếu phải có ít nhất một dòng SKU.');
  const variantIds = this.lines.map((line) => String(line.variantId));
  if (this.kind === 'OPENING_BALANCE' && new Set(variantIds).size !== variantIds.length) {
    this.invalidate('lines', 'Mỗi SKU chỉ được xuất hiện một lần trong phiếu tồn đầu kỳ.');
  }
  for (const [index, line] of this.lines.entries()) {
    if (this.kind === 'RECEIPT' && line.quantity <= 0n) {
      this.invalidate(`lines.${index}.quantity`, 'Số lượng nhập phải lớn hơn 0.');
    }
    if (this.kind === 'OPENING_BALANCE' && line.quantity < 0n) {
      this.invalidate(`lines.${index}.quantity`, 'Số lượng kiểm kê không được âm.');
    }
    if (this.kind === 'OPENING_BALANCE' && !line.countSource.trim() && !line.note.trim() && !this.note.trim()) {
      this.invalidate(`lines.${index}.countSource`, 'Cần ghi nguồn kiểm kê tồn đầu kỳ.');
    }
  }
  if (this.status === 'POSTED' && (!this.postedBy || !this.postedAt)) {
    this.invalidate('postedBy', 'Phiếu đã ghi sổ phải có người và thời điểm ghi sổ.');
  }
  if (this.status === 'CANCELLED' && (!this.cancelledBy || !this.cancelledAt)) {
    this.invalidate('cancelledBy', 'Phiếu đã hủy phải có người và thời điểm hủy.');
  }
});

const InventoryReceipt = model('InventoryReceipt', inventoryReceiptSchema);
export default InventoryReceipt;
