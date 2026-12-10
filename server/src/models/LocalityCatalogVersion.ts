import { model, Schema } from 'mongoose';

const localityCatalogVersionSchema = new Schema(
  {
    sourceUrl: { type: String, required: true },
    sourcePublisher: { type: String, required: true },
    sourceDocumentId: { type: String, required: true },
    sourceVersion: { type: String, required: true },
    effectiveDate: { type: Schema.Types.Mixed, required: true },
    format: { type: String, required: true },
    checksumSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/i },
    status: { type: String, enum: ['STAGED', 'CURRENT', 'RETIRED'], required: true },
    migrationReview: {
      fromCatalogVersionId: { type: Schema.Types.ObjectId, ref: 'LocalityCatalogVersion' },
      reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      reviewedAt: { type: Date },
      evidenceUrl: { type: String },
      evidenceDocumentId: { type: String },
      evidenceEffectiveDate: { type: String },
      decisions: [
        {
          fromCode: { type: String },
          toCode: { type: String, default: null },
          reason: { type: String },
          rateDisposition: { type: String, enum: ['RECONFIGURE', 'KEEP_RETIRED'] },
        },
      ],
    },
    downloadedAt: { type: Date, required: true },
    importedAt: { type: Date, required: true },
    importedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

localityCatalogVersionSchema.index(
  { status: 1 },
  { unique: true, name: 'uniq_current_locality_catalog', partialFilterExpression: { status: 'CURRENT' } },
);
localityCatalogVersionSchema.index(
  { sourcePublisher: 1, sourceDocumentId: 1, sourceVersion: 1 },
  { unique: true, name: 'uniq_locality_catalog_source_version' },
);

const LocalityCatalogVersion = model('LocalityCatalogVersion', localityCatalogVersionSchema);
export default LocalityCatalogVersion;
