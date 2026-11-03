import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Types } from 'mongoose';

const checkoutApi = await import('../helpers/checkout-api.js');
const AdministrativeLocality = (await import('../../src/models/AdministrativeLocality.js')).default;
const Category = (await import('../../src/models/Category.js')).default;
const InventoryBalance = (await import('../../src/models/InventoryBalance.js')).default;
const InventoryMovement = (await import('../../src/models/InventoryMovement.js')).default;
const InventoryReceipt = (await import('../../src/models/InventoryReceipt.js')).default;
const LocalityCatalogVersion = (await import('../../src/models/LocalityCatalogVersion.js')).default;
const Product = (await import('../../src/models/Product.js')).default;
const ShippingGroup = (await import('../../src/models/ShippingGroup.js')).default;
const ShippingRate = (await import('../../src/models/ShippingRate.js')).default;
const Variant = (await import('../../src/models/Variant.js')).default;
const { DECISION_19_PROVINCE_CATALOGUE } = await import('../../src/shipping/locality-import.js');

test('manual payment demo seed targets guarded _test, labels fixtures and is idempotent', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const admin = await checkoutApi.createCheckoutUser('ADMIN');
    const catalogVersionId = new Types.ObjectId();
    await LocalityCatalogVersion.create({
      _id: catalogVersionId,
      sourceUrl: DECISION_19_PROVINCE_CATALOGUE.sourceUrl,
      sourcePublisher: DECISION_19_PROVINCE_CATALOGUE.sourcePublisher,
      sourceDocumentId: DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId,
      sourceVersion: DECISION_19_PROVINCE_CATALOGUE.sourceVersion,
      effectiveDate: DECISION_19_PROVINCE_CATALOGUE.effectiveDate,
      format: DECISION_19_PROVINCE_CATALOGUE.format,
      checksumSha256: 'a'.repeat(64),
      status: 'CURRENT',
      downloadedAt: new Date(),
      importedAt: new Date(),
      importedBy: admin._id,
    });
    await AdministrativeLocality.insertMany(Array.from({ length: DECISION_19_PROVINCE_CATALOGUE.expectedProvinceCount }, (_, index) => ({
      catalogVersionId,
      sourceLocalityCode: `TEST_ONLY_${String(index + 1).padStart(2, '0')}`,
      name: `TEST_ONLY demo locality ${String(index + 1).padStart(2, '0')}`,
      level: 'TEST_ONLY',
    })));

    const targetUri = process.env.MONGODB_TEST_URI!;
    const serverDirectory = resolve(process.cwd());
    const childEnvironment = {
      ...process.env,
      NODE_ENV: 'test',
      PAYMENT_DEMO_MONGODB_URI: targetUri,
      PAYMENT_DEMO_ADMIN_ID: String(admin._id),
      AUTH_TEST_DATABASE: process.env.AUTH_TEST_DATABASE!,
    };
    const runSeed = () => spawnSync(process.execPath, [
      '--import', 'tsx', 'src/cli/payment-demo-seed.ts', '--apply',
    ], { cwd: serverDirectory, env: childEnvironment, encoding: 'utf8', timeout: 60_000 });

    const first = runSeed();
    assert.equal(first.status, 0, `first guarded seed failed: ${first.stderr || first.stdout}`);
    assert.match(first.stdout, /"mode":"TEST_ONLY"/);
    assert.match(first.stdout, /"demoOnly":true/);
    assert.doesNotMatch(first.stdout, /mongodb(?:\+srv)?:\/\//i);

    const demoVariantBeforeReplay = await Variant.findOne({ sku: 'DEMO-PAYMENT-SIM-001-V1' }).lean().exec();
    assert.ok(demoVariantBeforeReplay);
    await InventoryBalance.updateOne({ variantId: demoVariantBeforeReplay._id }, { $set: { reserved: 1n } });

    const second = runSeed();
    assert.equal(second.status, 0, `idempotent guarded seed failed: ${second.stderr || second.stdout}`);
    assert.equal(await Category.countDocuments({ name: 'Nội thất thanh toán mô phỏng (Demo)' }), 1);
    assert.equal(await Product.countDocuments({ productCode: 'DEMO-PAYMENT-SIM-001' }), 1);
    assert.equal(await Variant.countDocuments({ sku: 'DEMO-PAYMENT-SIM-001-V1' }), 1);
    assert.equal(await ShippingGroup.countDocuments({ code: 'demo-payment-simulator', demoOnly: true }), 1);
    assert.equal(await ShippingRate.countDocuments({ demoOnly: true, baseFeeVnd: 35_000n }), 1);
    assert.equal(await InventoryReceipt.countDocuments({ kind: 'OPENING_BALANCE', note: { $regex: /\[payment-demo:payment-simulator-v1\]/ } }), 1);
    assert.equal(await InventoryMovement.countDocuments({ kind: 'OPENING_BALANCE' }), 1);
    const variant = await Variant.findOne({ sku: 'DEMO-PAYMENT-SIM-001-V1' }).lean().exec();
    assert.ok(variant);
    const balance = await InventoryBalance.findOne({ variantId: variant._id }).lean().exec();
    assert.equal(balance?.openingStatus, 'OPENING_RECORDED');
    assert.equal(String(balance?.onHand), '10');
    assert.equal(String(balance?.reserved), '1');
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});
