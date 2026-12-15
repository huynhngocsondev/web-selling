import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import Category from '../models/Category.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import Product from '../models/Product.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import Variant from '../models/Variant.js';
import { DECISION_19_PROVINCE_CATALOGUE } from '../shipping/locality-import.js';
import { planLocalDemoRates } from '../shipping/local-demo-rate-plan.js';

dotenv.config({ path: join(resolve(fileURLToPath(new URL('../../..', import.meta.url))), 'server', '.env') });
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Local only.');
const url = new URL(uri);
if (
  url.protocol !== 'mongodb:' ||
  !['localhost', '127.0.0.1'].includes(url.hostname) ||
  url.port !== '27017' ||
  url.pathname !== '/furniture_dev' ||
  url.searchParams.get('replicaSet') !== 'rs0' ||
  url.username ||
  url.password
)
  throw new Error('Wrong target.');

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db!;
  const [
    catalogs,
    localities,
    rates,
    groups,
    categories,
    products,
    variants,
    users,
    orders,
    payments,
    reviews,
  ] = await Promise.all([
    LocalityCatalogVersion.find().lean().exec(),
    AdministrativeLocality.find().lean().exec(),
    ShippingRate.find().lean().exec(),
    ShippingGroup.find().lean().exec(),
    Category.find().lean().exec(),
    Product.find().lean().exec(),
    Variant.find().lean().exec(),
    db.collection('users').countDocuments(),
    db.collection('orders').countDocuments(),
    db.collection('payments').countDocuments(),
    db.collection('productreviews').countDocuments(),
  ]);
  if (
    catalogs.length !== 1 ||
    catalogs[0]?.status !== 'CURRENT' ||
    catalogs[0]?.sourceVersion !== DECISION_19_PROVINCE_CATALOGUE.sourceVersion ||
    catalogs[0]?.checksumSha256 !== 'e3f35e068dfe69b22ea0b305c2c665a23a7a32cce35f7c9b478fd838b013d1a9' ||
    localities.length !== 34 ||
    rates.length !== 34 ||
    groups.length !== 3 ||
    products.length !== 100 ||
    variants.length !== 234 ||
    users !== 8 ||
    orders ||
    payments ||
    reviews
  )
    throw new Error('Shipping totals/source differ from reviewed plan.');
  const plan = planLocalDemoRates(localities);
  const localityByCode = new Map(localities.map((row) => [row.sourceLocalityCode, row]));
  const rateByLocality = new Map(rates.map((rate) => [String(rate.localityId), rate]));
  for (const row of plan) {
    const locality = localityByCode.get(row.sourceLocalityCode)!;
    const rate = rateByLocality.get(String(locality._id));
    if (
      String(locality.catalogVersionId) !== String(catalogs[0]!._id) ||
      !rate ||
      !rate.isServed ||
      !rate.demoOnly ||
      rate.baseFeeVnd.toString() !== row.baseFeeVnd.toString()
    )
      throw new Error(`Incorrect rate for ${row.sourceLocalityCode}.`);
  }
  const expectedGroups = new Map([
    ['compact', 5_000n],
    ['standard', 15_000n],
    ['bulky', 30_000n],
  ]);
  const groupById = new Map(groups.map((group) => [String(group._id), group]));
  if (
    groups.some(
      (group) =>
        !group.isActive ||
        !group.demoOnly ||
        expectedGroups.get(group.code)?.toString() !== group.perUnitSurchargeVnd.toString() ||
        /demo|minh họa/iu.test(`${group.name} ${group.description ?? ''}`),
    )
  )
    throw new Error('Unexpected shipping group.');
  const categoryById = new Map(categories.map((category) => [String(category._id), category.name]));
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const standard = new Set(['Armchair', 'Bàn nước', 'Tủ đầu giường']);
  for (const variant of variants) {
    const product = productById.get(String(variant.productId));
    const category = product && categoryById.get(String(product.categoryId));
    const expected =
      category === 'Ghế ăn' ? 'compact' : category && standard.has(category) ? 'standard' : 'bulky';
    const group = groupById.get(String(variant.shippingGroupId));
    if (!product || !category || !group || group.code !== expected) {
      throw new Error(`Wrong or missing shipping group for ${variant.sku}.`);
    }
  }
  console.log(
    JSON.stringify({
      verified: true,
      localities: 34,
      rates: 34,
      groups: 3,
      assignments: 234,
      users,
      orders,
      payments,
      reviews,
      sourceSha256: catalogs[0]?.checksumSha256,
    }),
  );
}
main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
