import { Schema, model } from 'mongoose';
import { MAX_INT64, nonnegativeInt64 } from './cost-model-validation.js';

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
  // Absent on legacy vouchers and warehouse returns. Only ADMIN-approved purchase drafts use these fields.
  costOrigin: { type: String, enum: ['PURCHASE'], default: null },
  unitCostVnd: {
    type: Schema.Types.BigInt,
    default: null,
    validate: {
      validator: (value: bigint | null) => value === null || nonnegativeInt64(value),
      message: 'Giá nhập phải là VND int64 không âm.',
    },
  },
  zeroCostReason: { type: String, default: null, trim: true, maxlength: 300 },
  zeroCostSource: { type: String, default: null, trim: true, maxlength: 300 },
  priceApproval: { type: String, enum: ['MISSING', 'STALE', 'APPROVED'], default: null },
  approvedQuantity: { type: Schema.Types.BigInt, default: null },
});

const inventoryReceiptSchema = new Schema(
  {
    receiptCode: { type: String, required: true, trim: true },
    returnRequestId: {
      type: Schema.Types.ObjectId,
      ref: 'CustomerReturnRequest',
      default: null,
      immutable: true,
    },
    returnHandlingId: {
      type: Schema.Types.ObjectId,
      ref: 'ReturnInventoryHandling',
      default: null,
      immutable: true,
    },
    deliveryReturnBatchId: {
      type: Schema.Types.ObjectId,
      ref: 'FailedDeliveryReturn',
      default: null,
      immutable: true,
    },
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
  },
  { timestamps: true },
);

inventoryReceiptSchema.index({ receiptCode: 1 }, { unique: true, name: 'uniq_inventory_receipt_code' });
inventoryReceiptSchema.index(
  { returnRequestId: 1 },
  {
    unique: true,
    name: 'uniq_inventory_return_request',
    partialFilterExpression: { returnRequestId: { $type: 'objectId' } },
  },
);
inventoryReceiptSchema.index(
  { returnHandlingId: 1 },
  {
    unique: true,
    name: 'uniq_inventory_return_handling',
    partialFilterExpression: { returnHandlingId: { $type: 'objectId' } },
  },
);
inventoryReceiptSchema.index(
  { deliveryReturnBatchId: 1 },
  {
    unique: true,
    name: 'uniq_failed_delivery_receipt',
    partialFilterExpression: { deliveryReturnBatchId: { $type: 'objectId' } },
  },
);
inventoryReceiptSchema.index({ status: 1, receivedAt: -1 }, { name: 'inventory_receipt_status_date' });
inventoryReceiptSchema.index(
  { createdBy: 1, status: 1, updatedAt: -1 },
  { name: 'inventory_receipt_owner_status' },
);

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
    if (
      this.kind === 'OPENING_BALANCE' &&
      !line.countSource.trim() &&
      !line.note.trim() &&
      !this.note.trim()
    ) {
      this.invalidate(`lines.${index}.countSource`, 'Cần ghi nguồn kiểm kê tồn đầu kỳ.');
    }
    const priced = line.costOrigin === 'PURCHASE';
    if (
      (this.kind === 'OPENING_BALANCE' ||
        this.returnRequestId ||
        this.returnHandlingId ||
        this.deliveryReturnBatchId ||
        line.returnOrderItemId) &&
      (priced || line.unitCostVnd != null || line.priceApproval != null)
    ) {
      this.invalidate(
        `lines.${index}.costOrigin`,
        'Giá nhập chỉ thuộc dòng mua, không thuộc tồn đầu kỳ hoặc hàng trả.',
      );
    }
    if (
      !priced &&
      (line.unitCostVnd != null ||
        line.priceApproval != null ||
        line.approvedQuantity != null ||
        line.zeroCostReason != null ||
        line.zeroCostSource != null)
    ) {
      this.invalidate(`lines.${index}.costOrigin`, 'Dòng có giá nhập phải ghi rõ nguồn PURCHASE.');
    }
    if (priced) {
      if (line.priceApproval == null)
        this.invalidate(`lines.${index}.priceApproval`, 'Cần trạng thái duyệt giá.');
      if (
        line.approvedQuantity != null &&
        (line.approvedQuantity <= 0n || line.approvedQuantity > MAX_INT64)
      ) {
        this.invalidate(`lines.${index}.approvedQuantity`, 'Số lượng được duyệt phải là int64 dương.');
      }
      if (
        line.unitCostVnd != null &&
        (!nonnegativeInt64(line.unitCostVnd) || line.unitCostVnd * line.quantity > MAX_INT64)
      ) {
        this.invalidate(`lines.${index}.unitCostVnd`, 'Thành tiền dòng vượt int64.');
      }
      if (
        line.priceApproval === 'APPROVED' &&
        (line.unitCostVnd == null || line.approvedQuantity !== line.quantity || line.quantity <= 0n)
      ) {
        this.invalidate(`lines.${index}.priceApproval`, 'Giá duyệt phải khớp số lượng hiện tại.');
      }
      if (line.priceApproval === 'STALE' && (line.unitCostVnd == null || line.approvedQuantity == null)) {
        this.invalidate(`lines.${index}.priceApproval`, 'Giá cũ chỉ được giữ khi số lượng đã thay đổi.');
      }
      if (line.priceApproval === 'MISSING' && (line.unitCostVnd != null || line.approvedQuantity != null)) {
        this.invalidate(`lines.${index}.priceApproval`, 'Dòng thiếu giá không được có giá đã duyệt.');
      }
      if (line.unitCostVnd === 0n && (!line.zeroCostReason?.trim() || !line.zeroCostSource?.trim())) {
        this.invalidate(`lines.${index}.zeroCostReason`, 'Giá nhập 0 phải có lý do và nguồn.');
      }
      if (line.unitCostVnd !== 0n && (line.zeroCostReason != null || line.zeroCostSource != null)) {
        this.invalidate(`lines.${index}.zeroCostReason`, 'Căn cứ giá 0 chỉ áp dụng cho giá nhập 0.');
      }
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
