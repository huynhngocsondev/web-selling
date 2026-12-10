import { Schema, model, type InferSchemaType } from 'mongoose';

const catalogLifecycleEventSchema = new Schema(
  {
    targetType: { type: String, enum: ['PRODUCT', 'VARIANT', 'CATEGORY'], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    action: { type: String, enum: ['ARCHIVE', 'RESTORE'], required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    occurredAt: { type: Date, required: true },
  },
  { versionKey: false },
);

catalogLifecycleEventSchema.index({ targetType: 1, targetId: 1, occurredAt: -1 });
catalogLifecycleEventSchema.index({ actorId: 1, occurredAt: -1 });

export type CatalogLifecycleEventDocument = InferSchemaType<typeof catalogLifecycleEventSchema>;
const CatalogLifecycleEvent = model('CatalogLifecycleEvent', catalogLifecycleEventSchema);
export default CatalogLifecycleEvent;
