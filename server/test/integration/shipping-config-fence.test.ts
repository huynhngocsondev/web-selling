import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import Order from '../../src/models/Order.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import ShippingConfigFence from '../../src/models/ShippingConfigFence.js';
import AdministrativeLocality from '../../src/models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../../src/models/LocalityCatalogVersion.js';
import ShippingGroup from '../../src/models/ShippingGroup.js';
import ShippingRate from '../../src/models/ShippingRate.js';
import Variant from '../../src/models/Variant.js';
import { assignVariantShippingGroupInTransaction } from '../../src/catalog/catalog-service.js';
import {
  updateShippingGroupInTransaction,
  updateShippingRateInTransaction,
} from '../../src/shipping/shipping-config-mutations.js';
import { acquireCheckoutShippingFences } from '../../src/shipping/shipping-fence.js';
import { dropCheckoutTestDatabase, withCheckoutTestMongo } from '../helpers/checkout-mongo.js';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('configuration edits serialize with quote fences and stale quote cannot create order or hold', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const actorId = new mongoose.Types.ObjectId();
      const groupId = new mongoose.Types.ObjectId();
      const localityId = new mongoose.Types.ObjectId();
      const variantId = new mongoose.Types.ObjectId();
      const catalogVersion = await LocalityCatalogVersion.create({
        sourceUrl: 'TEST_ONLY',
        sourcePublisher: 'TEST_ONLY',
        sourceDocumentId: 'TEST_ONLY',
        sourceVersion: 'TEST_ONLY',
        effectiveDate: 'TEST_ONLY',
        format: 'TEST_ONLY',
        checksumSha256: '0'.repeat(64),
        status: 'CURRENT',
        downloadedAt: new Date(),
        importedAt: new Date(),
        importedBy: actorId,
      });
      await AdministrativeLocality.create({
        _id: localityId,
        catalogVersionId: catalogVersion._id,
        sourceLocalityCode: 'TEST_ONLY',
        name: 'TEST_ONLY',
        level: 'TEST_ONLY',
      });
      await ShippingRate.create({
        _id: new mongoose.Types.ObjectId(),
        localityId,
        baseFeeVnd: 100n,
        isServed: true,
        revision: 0,
        createdBy: actorId,
        updatedBy: actorId,
      });
      await ShippingGroup.create({
        _id: groupId,
        code: 'test-only-fence-group',
        name: 'TEST_ONLY',
        perUnitSurchargeVnd: 10n,
        isActive: true,
        revision: 0,
        createdBy: actorId,
        updatedBy: actorId,
      });
      await Variant.create({
        _id: variantId,
        productId: new mongoose.Types.ObjectId(),
        sku: 'TEST_ONLY-FENCE',
        attributes: {},
        priceVnd: 1000n,
        isActive: true,
        shippingGroupId: groupId,
      });
      const actualScopes = [
        `locality-rate:${localityId}`,
        `shipping-group:${groupId}`,
        `variant-group:${variantId}`,
      ];
      await ShippingConfigFence.insertMany(
        actualScopes.map((_id) => ({ _id, revision: 0, updatedAt: new Date() })),
      );
      const testScopes = actualScopes;
      const checkoutOrderId = new mongoose.Types.ObjectId();
      const quoteHasFence = deferred();
      const finishQuote = deferred();

      const quoteTransaction = mongoose.connection.transaction(async (session) => {
        await acquireCheckoutShippingFences(
          Object.fromEntries(testScopes.map((scope) => [scope, 0])),
          checkoutOrderId,
          session,
        );
        quoteHasFence.resolve();
        await finishQuote.promise;
      });
      await quoteHasFence.promise;

      const editTransaction = mongoose.connection.transaction(async (session) => {
        await updateShippingRateInTransaction(
          {
            rateId: String((await ShippingRate.findOne({ localityId }).session(session))!._id),
            expectedRevision: 0,
            baseFeeVnd: 200n,
            isServed: true,
            actorId,
          },
          session,
        );
        await updateShippingGroupInTransaction(
          {
            groupId: String(groupId),
            expectedRevision: 0,
            perUnitSurchargeVnd: 20n,
            isActive: true,
            actorId,
          },
          session,
        );
        await assignVariantShippingGroupInTransaction(variantId, null, session);
      });
      finishQuote.resolve();
      await Promise.all([quoteTransaction, editTransaction]);

      const currentFences = await ShippingConfigFence.find({ _id: { $in: testScopes } })
        .sort({ _id: 1 })
        .lean();
      assert.deepEqual(
        currentFences.map((fence) => fence.revision),
        [1, 1, 1],
      );
      assert.ok(
        currentFences.every((fence) => String(fence.lastCheckoutOrderId) === String(checkoutOrderId)),
      );
      assert.equal((await ShippingRate.findOne({ localityId }).lean())?.baseFeeVnd, 200);
      assert.equal((await ShippingGroup.findById(groupId).lean())?.perUnitSurchargeVnd, 20);
      assert.equal((await Variant.findById(variantId).lean())?.shippingGroupId, null);

      await assert.rejects(
        mongoose.connection.transaction(async (session) => {
          await acquireCheckoutShippingFences(
            Object.fromEntries(testScopes.map((scope) => [scope, 0])),
            new mongoose.Types.ObjectId(),
            session,
          );
        }),
      );
      assert.equal(await Order.countDocuments(), 0);
      assert.equal(await InventoryReservation.countDocuments(), 0);
      assert.deepEqual(
        (
          await ShippingConfigFence.find({ _id: { $in: testScopes } })
            .sort({ _id: 1 })
            .lean()
        ).map((fence) => fence.revision),
        [1, 1, 1],
      );

      await mongoose.connection.transaction(async (session) => {
        await acquireCheckoutShippingFences(
          Object.fromEntries(testScopes.map((scope) => [scope, 1])),
          checkoutOrderId,
          session,
        );
      });
      assert.equal(await ShippingConfigFence.countDocuments({ revision: 1 }), 3);
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});
