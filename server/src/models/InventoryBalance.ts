import { Schema, model } from 'mongoose';

const inventoryBalanceSchema = new Schema(
  {
    variantId: {
      type: Schema.Types.ObjectId,
      ref: 'Variant',
      required: true,
    },
    onHand: {
      type: Schema.Types.BigInt,
      required: true,
      default: 0n,
      validate: { validator: (value: bigint) => value >= 0n, message: 'Tồn thực tế không được âm.' },
    },
    reserved: {
      type: Schema.Types.BigInt,
      required: true,
      default: 0n,
      validate: { validator: (value: bigint) => value >= 0n, message: 'Lượng giữ không được âm.' },
    },
    openingStatus: {
      type: String,
      enum: ['OPENING_PENDING', 'OPENING_RECORDED'],
      required: true,
      default: 'OPENING_PENDING',
    },
  },
  { timestamps: true },
);

inventoryBalanceSchema.index({ variantId: 1 }, { unique: true, name: 'uniq_inventory_balance_variant' });

inventoryBalanceSchema.pre('validate', function validateInventoryBalance() {
  if (this.onHand < 0n) this.invalidate('onHand', 'Tồn thực tế không được âm.');
  if (this.reserved < 0n) this.invalidate('reserved', 'Lượng giữ không được âm.');
  if (this.reserved > this.onHand) this.invalidate('reserved', 'Lượng giữ không thể lớn hơn tồn thực tế.');
});

const InventoryBalance = model('InventoryBalance', inventoryBalanceSchema);
export default InventoryBalance;
