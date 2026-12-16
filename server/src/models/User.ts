import mongoose, { type HydratedDocument, Schema } from 'mongoose';

export const USER_ROLES = ['CUSTOMER', 'STAFF', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface UserRecord {
  email: string;
  passwordHash: string;
  displayName: string;
  defaultShippingAddress?: {
    recipientName: string;
    phone: string;
    streetAddress: string;
    localityId: string;
    wardCode?: string;
  };
  role: UserRole;
  isActive: boolean;
  isInitialAdmin: boolean;
  authVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<UserRecord>;

const safeSerialization = {
  transform: (_document: unknown, value: Record<string, unknown>) => {
    if (value._id !== undefined) {
      value.id = String(value._id);
      delete value._id;
    }

    delete value.__v;
    delete value.passwordHash;
    delete value.authVersion;
    delete value.isInitialAdmin;
    return value;
  },
};

const defaultShippingAddressSchema = new Schema(
  {
    recipientName: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 40 },
    streetAddress: { type: String, required: true, trim: true, maxlength: 300 },
    localityId: { type: String, required: true, match: /^[a-f\d]{24}$/i },
    wardCode: { type: String, required: false, match: /^\d{5}$/ },
  },
  { _id: false },
);

const userSchema = new Schema<UserRecord>(
  {
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
      match: /^[\u0020-\u007e\u0080-\uffff]+$/,
    },
    defaultShippingAddress: {
      type: defaultShippingAddressSchema,
      required: false,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    isInitialAdmin: {
      type: Boolean,
      required: true,
      default: false,
      select: false,
    },
    authVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'authVersion must be an integer.',
      },
      select: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: safeSerialization,
    toObject: safeSerialization,
  },
);

userSchema.index({ email: 1 }, { unique: true, name: 'uniq_user_email' });
userSchema.index(
  { isInitialAdmin: 1 },
  {
    unique: true,
    partialFilterExpression: { isInitialAdmin: true },
    name: 'uniq_initial_admin',
  },
);
userSchema.index({ role: 1, isActive: 1, createdAt: -1 }, { name: 'users_by_role_active_created' });

const User = mongoose.models.User || mongoose.model<UserRecord>('User', userSchema);

export default User;
