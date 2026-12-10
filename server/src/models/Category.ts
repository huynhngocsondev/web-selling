import { Schema, model, type InferSchemaType } from 'mongoose';

const categorySchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },
    parentId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isArchived: { type: Boolean, default: false, required: true },
    lastArchivedAt: { type: Date, default: null },
    lastArchivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lastRestoredAt: { type: Date, default: null },
    lastRestoredBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lifecycleVersion: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger, required: true },
    childCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
      select: false,
    },
    directProductCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
      select: false,
    },
  },
  { timestamps: true },
);

categorySchema.index({ parentId: 1, isActive: 1 });
categorySchema.index({ isArchived: 1, parentId: 1, name: 1, _id: 1 });

export type CategoryDocument = InferSchemaType<typeof categorySchema>;
const Category = model('Category', categorySchema);
export default Category;
