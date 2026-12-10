import mongoose, { Schema, type HydratedDocument } from 'mongoose';

export type CartOwnerType = 'GUEST' | 'CUSTOMER';
export type GuestCartState = 'ACTIVE' | 'MERGED' | 'EXPIRED';

export interface CartItemRecord {
  variantId: mongoose.Types.ObjectId;
  quantity: bigint;
  skuSnapshot: string;
  productNameSnapshot: string;
  productSlugSnapshot: string;
  variantAttributesSnapshot: Map<string, string>;
  variantAttributeLabelsSnapshot?: Map<string, string>;
  priceAtAddVnd: bigint;
  addedAt: Date;
  updatedAt: Date;
}

export interface CartRecord {
  ownerType: CartOwnerType;
  userId?: mongoose.Types.ObjectId;
  guestTokenHash?: string;
  state: GuestCartState;
  items: CartItemRecord[];
  version: number;
  expiresAt?: Date;
  mergedToUserId?: mongoose.Types.ObjectId;
  mergedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type CartDocument = HydratedDocument<CartRecord>;

const MAX_INT64 = 9_223_372_036_854_775_807n;

const cartItemSchema = new Schema<CartItemRecord>(
  {
    variantId: {
      type: Schema.Types.ObjectId,
      ref: 'Variant',
      required: true,
    },
    quantity: {
      type: Schema.Types.BigInt,
      required: true,
      validate: {
        validator: (value: bigint) => value > 0n && value <= MAX_INT64,
        message: 'Số lượng trong giỏ phải là số nguyên dương được hỗ trợ.',
      },
    },
    skuSnapshot: { type: String, required: true, trim: true, minlength: 1 },
    productNameSnapshot: { type: String, required: true, trim: true, minlength: 1 },
    productSlugSnapshot: { type: String, required: true, trim: true, minlength: 1 },
    variantAttributesSnapshot: {
      type: Map,
      of: { type: String, trim: true },
      required: true,
      default: {},
    },
    variantAttributeLabelsSnapshot: {
      type: Map,
      of: { type: String, trim: true },
      default: {},
    },
    priceAtAddVnd: {
      type: Schema.Types.BigInt,
      required: true,
      validate: {
        validator: (value: bigint) => value >= 0n && value <= MAX_INT64,
        message: 'Giá lúc thêm vào giỏ phải là số VND nguyên không âm.',
      },
    },
  },
  {
    _id: false,
    timestamps: { createdAt: 'addedAt', updatedAt: 'updatedAt' },
  },
);

const cartSchema = new Schema<CartRecord>(
  {
    ownerType: {
      type: String,
      enum: ['GUEST', 'CUSTOMER'],
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: undefined,
    },
    guestTokenHash: {
      type: String,
      trim: true,
      default: undefined,
    },
    state: {
      type: String,
      enum: ['ACTIVE', 'MERGED', 'EXPIRED'],
      required: true,
      default: 'ACTIVE',
    },
    items: {
      type: [cartItemSchema],
      required: true,
      default: [],
      validate: {
        validator: (items: CartItemRecord[]) =>
          items.length <= 100 && new Set(items.map((item) => String(item.variantId))).size === items.length,
        message: 'Giỏ hàng tối đa 100 biến thể khác nhau và không có dòng trùng.',
      },
    },
    version: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'Phiên bản giỏ hàng phải là số nguyên an toàn không âm.',
      },
    },
    expiresAt: { type: Date, default: undefined },
    mergedToUserId: { type: Schema.Types.ObjectId, ref: 'User', default: undefined },
    mergedAt: { type: Date, default: undefined },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

cartSchema.pre('validate', function validateCartOwnership() {
  if (this.ownerType === 'GUEST') {
    if (!this.guestTokenHash)
      this.invalidate('guestTokenHash', 'Guest cart requires an opaque token digest.');
    if (this.userId) this.invalidate('userId', 'Guest cart cannot be owned by a user account.');
    if (!this.expiresAt) this.invalidate('expiresAt', 'Guest cart requires an inactivity deadline.');
    if (this.state === 'MERGED' && (!this.mergedToUserId || !this.mergedAt)) {
      this.invalidate('mergedToUserId', 'Merged guest cart requires a merge owner and timestamp.');
    }
    if (this.state !== 'MERGED' && (this.mergedToUserId || this.mergedAt)) {
      this.invalidate('state', 'Only a merged guest cart may have merge metadata.');
    }
    return;
  }

  if (!this.userId) this.invalidate('userId', 'Customer cart requires an authenticated account owner.');
  if (this.guestTokenHash) this.invalidate('guestTokenHash', 'Customer cart cannot have a guest token.');
  if (this.state !== 'ACTIVE') this.invalidate('state', 'Customer cart must remain active.');
  if (this.expiresAt) this.invalidate('expiresAt', 'Customer carts do not have guest expiry.');
  if (this.mergedToUserId || this.mergedAt)
    this.invalidate('mergedToUserId', 'Customer cart cannot have merge tombstone data.');
});

cartSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { ownerType: 'CUSTOMER', state: 'ACTIVE' },
    name: 'uniq_customer_cart_owner',
  },
);
cartSchema.index(
  { guestTokenHash: 1 },
  {
    unique: true,
    partialFilterExpression: { ownerType: 'GUEST' },
    name: 'uniq_guest_cart_token_hash',
  },
);
cartSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'cart_guest_expiry_ttl' });

const Cart = mongoose.models.Cart || mongoose.model<CartRecord>('Cart', cartSchema);
export default Cart;
