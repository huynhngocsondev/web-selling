import assert from 'node:assert/strict';
import mongoose, { Types } from 'mongoose';
import AdministrativeLocality from '../../src/models/AdministrativeLocality.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import LocalityCatalogVersion from '../../src/models/LocalityCatalogVersion.js';
import Order from '../../src/models/Order.js';
import ShippingGroup from '../../src/models/ShippingGroup.js';
import ShippingRate from '../../src/models/ShippingRate.js';
import ShippingConfigFence from '../../src/models/ShippingConfigFence.js';
import {
  withCheckoutTestMongo,
  type CheckoutMongoConnection,
  type CheckoutMongoTarget,
} from './checkout-mongo.js';

const TEST_ONLY = 'TEST_ONLY';

async function assertGuardedCheckoutTarget<T>(
  operation: (connection: CheckoutMongoConnection, target: CheckoutMongoTarget) => Promise<T>,
): Promise<T> {
  return withCheckoutTestMongo(async (connection, target) => {
    assert.match(target.databaseName, /^webselling_auth_checkout_[a-z0-9_-]+_test$/);
    assert.equal(connection.name, target.databaseName);
    return operation(connection, target);
  });
}

export interface CheckoutTestShippingFixture {
  catalogVersionId: string;
  localityId: string;
  shippingRateId: string;
  shippingGroupId: string;
}

/** Direct-seeds synthetic records only after the rs0 checkout _test guard passes. */
export async function seedTestOnlyShippingFixture(input: {
  actorId: string;
  localityCode?: string;
  baseFeeVnd?: bigint;
  groupSurchargeVnd?: bigint;
  isServed?: boolean;
  isGroupActive?: boolean;
}): Promise<CheckoutTestShippingFixture> {
  if (!Types.ObjectId.isValid(input.actorId))
    throw new Error('Checkout test fixture requires a valid test actor ObjectId.');
  return assertGuardedCheckoutTarget(async () =>
    mongoose.connection.transaction(async (session) => {
      const actorId = new Types.ObjectId(input.actorId);
      const catalogVersionId = new Types.ObjectId();
      const localityId = new Types.ObjectId();
      const shippingRateId = new Types.ObjectId();
      const shippingGroupId = new Types.ObjectId();
      await LocalityCatalogVersion.create(
        [
          {
            _id: catalogVersionId,
            sourceUrl: TEST_ONLY,
            sourcePublisher: TEST_ONLY,
            sourceDocumentId: `${TEST_ONLY}-fixture`,
            sourceVersion: TEST_ONLY,
            effectiveDate: TEST_ONLY,
            format: TEST_ONLY,
            checksumSha256: '0'.repeat(64),
            status: 'CURRENT',
            downloadedAt: new Date(),
            importedAt: new Date(),
            importedBy: actorId,
          },
        ],
        { session },
      );
      await AdministrativeLocality.create(
        [
          {
            _id: localityId,
            catalogVersionId,
            sourceLocalityCode: input.localityCode ?? '01',
            name: `${TEST_ONLY} locality fixture`,
            level: 'PROVINCE',
          },
        ],
        { session },
      );
      await ShippingRate.create(
        [
          {
            _id: shippingRateId,
            localityId,
            baseFeeVnd: input.baseFeeVnd ?? 100_000n,
            isServed: input.isServed ?? true,
            revision: 0,
            createdBy: actorId,
            updatedBy: actorId,
          },
        ],
        { session },
      );
      await ShippingGroup.create(
        [
          {
            _id: shippingGroupId,
            code: `${TEST_ONLY.toLowerCase()}-${shippingGroupId.toString().slice(-8)}`,
            name: `${TEST_ONLY} shipping group fixture`,
            perUnitSurchargeVnd: input.groupSurchargeVnd ?? 5_000n,
            isActive: input.isGroupActive ?? true,
            revision: 0,
            createdBy: actorId,
            updatedBy: actorId,
          },
        ],
        { session },
      );
      await ShippingConfigFence.create(
        [
          { _id: `locality-rate:${localityId}`, revision: 1, updatedAt: new Date() },
          { _id: `shipping-group:${shippingGroupId}`, revision: 1, updatedAt: new Date() },
        ],
        { session, ordered: true },
      );
      return {
        catalogVersionId: String(catalogVersionId),
        localityId: String(localityId),
        shippingRateId: String(shippingRateId),
        shippingGroupId: String(shippingGroupId),
      };
    }),
  );
}

export interface TestOnlyOrderInput {
  customerId: string;
  orderCode: string;
  idempotencyKey: string;
  requestFingerprint?: string;
  deadlinePolicyVersion?: '008_V1';
  paymentExpiresAt?: Date;
  paymentDueAt?: Date;
  verificationEndsAt?: Date;
  status?: 'PENDING_PAYMENT' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPING' | 'COMPLETED' | 'CANCELLED';
  items: Array<{
    variantId: string;
    sku: string;
    productName: string;
    unitPriceVnd: bigint;
    quantity: bigint;
    groupCode?: string;
    groupName?: string;
    perUnitSurchargeVnd?: bigint;
  }>;
  shippingAddress: {
    recipientName: string;
    phone: string;
    streetAddress: string;
    localityId: string;
    catalogVersionId: string;
  };
  subtotalVnd: bigint;
  baseFeeVnd: bigint;
  groupSurchargeVnd: bigint;
  now?: Date;
  reservationStatus?: 'HELD' | 'ALLOCATED' | 'RELEASED' | 'CONSUMED';
}

/** Seeds TEST_ONLY order snapshots/reservations only inside the guarded checkout _test DB. */
export async function seedTestOnlyOrder(
  input: TestOnlyOrderInput,
): Promise<{ orderId: string; orderItemIds: string[] }> {
  if (
    !Types.ObjectId.isValid(input.customerId) ||
    !Types.ObjectId.isValid(input.shippingAddress.localityId) ||
    !Types.ObjectId.isValid(input.shippingAddress.catalogVersionId) ||
    input.items.length === 0
  ) {
    throw new Error('Invalid TEST_ONLY checkout order fixture input.');
  }
  return assertGuardedCheckoutTarget(async (connection, target) => {
    const orderId = new Types.ObjectId();
    try {
      const createdAt = input.now ?? new Date();
      const status = input.status ?? 'PENDING_PAYMENT';
      if (
        input.deadlinePolicyVersion === '008_V1' &&
        (!(input.paymentDueAt instanceof Date) || !(input.verificationEndsAt instanceof Date))
      ) {
        throw new Error('008_V1 TEST_ONLY order fixture requires both fixed deadline timestamps.');
      }
      const items = input.items.map((item) => ({
        _id: new Types.ObjectId(),
        variantId: new Types.ObjectId(item.variantId),
        productName: `${TEST_ONLY} ${item.productName}`,
        sku: `${TEST_ONLY}-${item.sku}`,
        attributes: { fixture: TEST_ONLY },
        unitPriceVnd: item.unitPriceVnd,
        quantity: item.quantity,
        lineTotalVnd: item.unitPriceVnd * item.quantity,
        shippingGroupSnapshot: {
          groupCode: item.groupCode ?? TEST_ONLY,
          groupName: item.groupName ?? `${TEST_ONLY} group`,
          perUnitSurchargeVnd: item.perUnitSurchargeVnd ?? 0n,
          quantityCharged: item.quantity,
          surchargeTotalVnd: (item.perUnitSurchargeVnd ?? 0n) * item.quantity,
        },
      }));
      const totalShippingFeeVnd = input.baseFeeVnd + input.groupSurchargeVnd;
      const order = new Order({
        _id: orderId,
        orderCode: `${TEST_ONLY}-${input.orderCode}`,
        customerId: new Types.ObjectId(input.customerId),
        idempotencyKey: `${TEST_ONLY}-${input.idempotencyKey}`,
        requestFingerprint: input.requestFingerprint ?? 'a'.repeat(64),
        items,
        shippingAddress: {
          ...input.shippingAddress,
          localityCode: `${TEST_ONLY}-CODE`,
          localityName: `${TEST_ONLY} locality`,
          catalogVersionId: new Types.ObjectId(input.shippingAddress.catalogVersionId),
          localityId: new Types.ObjectId(input.shippingAddress.localityId),
          recipientName: `${TEST_ONLY} ${input.shippingAddress.recipientName}`,
          streetAddress: `${TEST_ONLY} ${input.shippingAddress.streetAddress}`,
        },
        subtotalVnd: input.subtotalVnd,
        shippingFeeVnd: totalShippingFeeVnd,
        totalVnd: input.subtotalVnd + totalShippingFeeVnd,
        shippingRateSnapshot: {
          localityId: new Types.ObjectId(input.shippingAddress.localityId),
          localityCode: `${TEST_ONLY}-CODE`,
          localityName: `${TEST_ONLY} locality`,
          catalogVersionId: new Types.ObjectId(input.shippingAddress.catalogVersionId),
          baseFeeVnd: input.baseFeeVnd,
          groupSurchargeVnd: input.groupSurchargeVnd,
          totalShippingFeeVnd,
          rateRevision: 0,
          groupRevisions: [],
          assignmentRevisions: [],
        },
        status,
        createdAt,
        ...(input.deadlinePolicyVersion === '008_V1'
          ? {
              deadlinePolicyVersion: input.deadlinePolicyVersion,
              paymentDueAt: input.paymentDueAt,
              verificationEndsAt: input.verificationEndsAt,
            }
          : {
              paymentExpiresAt: input.paymentExpiresAt ?? new Date(createdAt.getTime() + 5 * 60 * 1000),
            }),
        statusHistory: [
          { status, at: createdAt, actorId: new Types.ObjectId(input.customerId), reason: TEST_ONLY },
        ],
        version: 0,
      });
      await mongoose.connection.transaction(async (session) => {
        await order.save({ session });
        await InventoryReservation.create(
          items.map((item) => ({
            orderId,
            orderItemId: item._id,
            variantId: item.variantId,
            quantity: item.quantity,
            status: input.reservationStatus ?? 'HELD',
            expiresAt:
              input.deadlinePolicyVersion === '008_V1' ? input.verificationEndsAt! : order.paymentExpiresAt,
          })),
          { session, ordered: true },
        );
      });
      return { orderId: String(orderId), orderItemIds: items.map((item) => String(item._id)) };
    } catch (error) {
      assert.equal(
        connection.name,
        target.databaseName,
        'Checkout fixture still targets only the guarded _test database.',
      );
      throw error;
    }
  });
}
