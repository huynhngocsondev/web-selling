import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;

const inventoryReservationSchema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    orderItemId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true },
    quantity: {
      type: Schema.Types.BigInt,
      required: true,
      validate: {
        validator: (value: unknown) => typeof value === 'bigint' && value > 0n && value <= MAX_INT64,
        message: 'Số lượng giữ phải là số nguyên dương int64.',
      },
    },
    status: { type: String, enum: ['HELD', 'ALLOCATED', 'RELEASED', 'CONSUMED'], required: true },
    deadlinePolicyVersion: { type: String, enum: ['COD_V1'], required: false, immutable: true },
    expiresAt: {
      type: Date,
      required: function requireExpiry(this: { deadlinePolicyVersion?: string }) {
        return this.deadlinePolicyVersion !== 'COD_V1';
      },
      immutable: true,
    },
  },
  { timestamps: true },
);

inventoryReservationSchema.pre('validate', function validateCodReservation() {
  if (this.deadlinePolicyVersion === 'COD_V1') {
    if (this.expiresAt != null) this.invalidate('expiresAt', 'Giữ hàng COD không có hạn online.');
    if (this.status === 'HELD') this.invalidate('status', 'Giữ hàng COD được phân bổ khi đặt.');
  }
});

inventoryReservationSchema.index(
  { orderId: 1, orderItemId: 1 },
  { unique: true, name: 'uniq_reservation_order_line' },
);
inventoryReservationSchema.index({ status: 1, expiresAt: 1 }, { name: 'reservation_status_expiry' });

const InventoryReservation = model('InventoryReservation', inventoryReservationSchema);
export default InventoryReservation;
