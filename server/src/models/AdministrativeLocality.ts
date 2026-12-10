import { model, Schema } from 'mongoose';

const administrativeLocalitySchema = new Schema(
  {
    catalogVersionId: { type: Schema.Types.ObjectId, ref: 'LocalityCatalogVersion', required: true },
    sourceLocalityCode: { type: String, required: true },
    name: { type: String, required: true },
    level: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

administrativeLocalitySchema.index(
  { catalogVersionId: 1, sourceLocalityCode: 1 },
  { unique: true, name: 'uniq_locality_catalog_code' },
);

const AdministrativeLocality = model('AdministrativeLocality', administrativeLocalitySchema);
export default AdministrativeLocality;
