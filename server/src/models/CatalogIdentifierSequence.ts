import { Schema, model, type InferSchemaType } from 'mongoose';

const catalogIdentifierSequenceSchema = new Schema(
  {
    _id: { type: String, required: true },
    value: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  },
  { versionKey: false },
);

export type CatalogIdentifierSequenceDocument = InferSchemaType<typeof catalogIdentifierSequenceSchema>;
const CatalogIdentifierSequence = model('CatalogIdentifierSequence', catalogIdentifierSequenceSchema);
export default CatalogIdentifierSequence;
