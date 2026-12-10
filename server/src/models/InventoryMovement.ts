import { Schema, model } from 'mongoose';

const inventoryMovementSchema = new Schema(
  {
    operationKey: { type: String, required: true, trim: true },
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true },
    skuSnapshot: { type: String, required: true, trim: true },
    kind: {
      type: String,
      enum: [
        'OPENING_BALANCE',
        'RECEIPT',
        'ISSUE',
        'ADJUSTMENT',
        'REVERSAL',
        'RESERVATION',
        'RESERVATION_RELEASE',
      ],
      required: true,
    },
    deltaOnHand: { type: Schema.Types.BigInt, required: true },
    deltaReserved: { type: Schema.Types.BigInt, required: true, default: 0n },
    onHandAfter: {
      type: Schema.Types.BigInt,
      required: true,
      validate: { validator: (value: bigint) => value >= 0n, message: 'Tồn sau biến động không được âm.' },
    },
    reservedAfter: {
      type: Schema.Types.BigInt,
      required: true,
      validate: {
        validator: (value: bigint) => value >= 0n,
        message: 'Lượng giữ sau biến động không được âm.',
      },
    },
    referenceType: {
      type: String,
      enum: [
        'OPENING_BALANCE',
        'RECEIPT',
        'ISSUE',
        'ADJUSTMENT',
        'REVERSAL',
        'ORDER_RESERVATION',
        'ORDER_RESERVATION_RELEASE',
        'ORDER_ISSUE',
      ],
      required: true,
    },
    referenceId: { type: Schema.Types.ObjectId, required: true },
    referenceLineId: { type: Schema.Types.ObjectId, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reason: { type: String, trim: true, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

inventoryMovementSchema.index({ operationKey: 1 }, { unique: true, name: 'uniq_inventory_operation_key' });
inventoryMovementSchema.index(
  { variantId: 1, kind: 1 },
  {
    unique: true,
    name: 'uniq_inventory_opening_per_variant',
    partialFilterExpression: { kind: 'OPENING_BALANCE' },
  },
);
inventoryMovementSchema.index(
  { variantId: 1, createdAt: -1 },
  { name: 'inventory_movement_variant_created' },
);
inventoryMovementSchema.index({ kind: 1, createdAt: -1 }, { name: 'inventory_movement_kind_created' });

const InventoryMovement = model('InventoryMovement', inventoryMovementSchema);
export default InventoryMovement;
