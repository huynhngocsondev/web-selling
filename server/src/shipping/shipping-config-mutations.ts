import { Types, type ClientSession } from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import { orderConflict, orderInvalid } from '../orders/order-errors.js';
import { advanceShippingConfigFence } from './shipping-fence.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;

export async function updateShippingRateInTransaction(
  input: {
    rateId: string;
    expectedRevision: number;
    baseFeeVnd: bigint;
    isServed: boolean;
    actorId: Types.ObjectId;
  },
  session: ClientSession,
): Promise<number> {
  if (
    !Types.ObjectId.isValid(input.rateId) ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0 ||
    typeof input.baseFeeVnd !== 'bigint' ||
    input.baseFeeVnd < 0n ||
    input.baseFeeVnd > MAX_INT64 ||
    typeof input.isServed !== 'boolean'
  ) {
    throw orderInvalid('Cấu hình phí giao hàng không hợp lệ.');
  }
  const rate = await ShippingRate.findById(input.rateId).session(session).exec();
  if (!rate || rate.revision !== input.expectedRevision) {
    throw orderConflict(
      'SHIPPING_CONFIGURATION_CHANGED',
      'Phí giao hàng đã thay đổi. Hãy tải lại trước khi lưu.',
    );
  }
  rate.baseFeeVnd = input.baseFeeVnd;
  rate.isServed = input.isServed;
  rate.revision += 1;
  rate.updatedBy = input.actorId;
  await rate.save({ session });
  await advanceShippingConfigFence(`locality-rate:${rate.localityId}`, session);
  return rate.revision;
}

export async function updateShippingGroupInTransaction(
  input: {
    groupId: string;
    expectedRevision: number;
    code?: string;
    name?: string;
    description?: string | null;
    perUnitSurchargeVnd?: bigint;
    isActive?: boolean;
    actorId: Types.ObjectId;
  },
  session: ClientSession,
): Promise<number> {
  if (
    !Types.ObjectId.isValid(input.groupId) ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0 ||
    (input.code !== undefined && !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(input.code)) ||
    (input.name !== undefined &&
      (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.length > 120)) ||
    (input.description !== undefined &&
      input.description !== null &&
      (typeof input.description !== 'string' || input.description.length > 500)) ||
    (input.perUnitSurchargeVnd !== undefined &&
      (typeof input.perUnitSurchargeVnd !== 'bigint' ||
        input.perUnitSurchargeVnd < 0n ||
        input.perUnitSurchargeVnd > MAX_INT64)) ||
    (input.isActive !== undefined && typeof input.isActive !== 'boolean') ||
    (input.code === undefined &&
      input.name === undefined &&
      input.description === undefined &&
      input.perUnitSurchargeVnd === undefined &&
      input.isActive === undefined)
  ) {
    throw orderInvalid('Nhóm vận chuyển không hợp lệ.');
  }
  const group = await ShippingGroup.findById(input.groupId).session(session).exec();
  if (!group || group.revision !== input.expectedRevision) {
    throw orderConflict(
      'SHIPPING_CONFIGURATION_CHANGED',
      'Nhóm vận chuyển đã thay đổi. Hãy tải lại trước khi lưu.',
    );
  }
  if (input.code !== undefined) group.code = input.code;
  if (input.name !== undefined) group.name = input.name.trim();
  if (input.description !== undefined) group.description = input.description?.trim() || null;
  if (input.perUnitSurchargeVnd !== undefined) group.perUnitSurchargeVnd = input.perUnitSurchargeVnd;
  if (input.isActive !== undefined) group.isActive = input.isActive;
  group.revision += 1;
  group.updatedBy = input.actorId;
  await group.save({ session });
  await advanceShippingConfigFence(`shipping-group:${group._id}`, session);
  return group.revision;
}

export async function findCurrentLocalityInTransaction(localityId: string, session: ClientSession) {
  if (!Types.ObjectId.isValid(localityId)) return null;
  const version = await LocalityCatalogVersion.findOne({ status: 'CURRENT' })
    .select('_id')
    .session(session)
    .lean()
    .exec();
  if (!version) return null;
  return AdministrativeLocality.findOne({
    _id: new Types.ObjectId(localityId),
    catalogVersionId: version._id,
  })
    .session(session)
    .lean()
    .exec();
}
