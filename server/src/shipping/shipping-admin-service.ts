import mongoose, { Types } from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import { orderConflict, orderInvalid } from '../orders/order-errors.js';
import { checkoutUnavailable } from '../checkout/checkout-errors.js';
import { advanceShippingConfigFence } from './shipping-fence.js';
import { clampPage, diacriticInsensitiveRegex } from '../search-query.js';
import {
  updateShippingGroupInTransaction,
  updateShippingRateInTransaction,
} from './shipping-config-mutations.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;

function parseCode(value: unknown): string {
  if (typeof value !== 'string') throw orderInvalid('Mã nhóm vận chuyển không hợp lệ.');
  const code = value.trim().toLowerCase().replace(/\s+/g, '-');
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(code) || code.length > 80) {
    throw orderInvalid('Mã nhóm chỉ gồm chữ thường, số, dấu gạch nối hoặc gạch dưới.');
  }
  return code;
}

function parseText(value: unknown, field: string, limit: number, optional = false): string | null {
  if (optional && (value === undefined || value === null)) return null;
  if (typeof value !== 'string') throw orderInvalid(`${field} không hợp lệ.`);
  const text = value.trim();
  if ((!optional && text.length === 0) || text.length > limit) throw orderInvalid(`${field} không hợp lệ.`);
  return text || null;
}

function parseMoney(value: unknown, field: string): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value))
    throw orderInvalid(`${field} phải là chuỗi VND nguyên không âm.`);
  const amount = BigInt(value);
  if (amount > MAX_INT64) throw orderInvalid(`${field} vượt giới hạn VND int64.`);
  return amount;
}

function parseActor(actorId: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(actorId)) throw orderInvalid('Tài khoản quản trị không hợp lệ.');
  return new Types.ObjectId(actorId);
}

function groupDto(group: InstanceType<typeof ShippingGroup>) {
  return {
    id: String(group._id),
    code: group.code,
    name: group.name,
    description: group.description,
    perUnitSurchargeVnd: String(group.perUnitSurchargeVnd),
    isActive: group.isActive,
    demoOnly: group.demoOnly ?? false,
    revision: group.revision,
    updatedAt: group.updatedAt,
  };
}

export async function listShippingGroups(queryValue?: unknown) {
  const query =
    queryValue && typeof queryValue === 'object' && !Array.isArray(queryValue)
      ? (queryValue as Record<string, unknown>)
      : {};
  if (Object.keys(query).some((key) => !['q', 'isActive', 'page', 'limit'].includes(key))) {
    throw orderInvalid('Bộ lọc nhóm vận chuyển không hợp lệ.');
  }
  const paginated = ['q', 'isActive', 'page', 'limit'].some((key) => query[key] !== undefined);
  const filter: Record<string, unknown> = {};
  if (query.q !== undefined && query.q !== '') {
    if (typeof query.q !== 'string' || query.q.trim().length > 100)
      throw orderInvalid('Từ khóa tìm kiếm tối đa 100 ký tự.');
    const search = diacriticInsensitiveRegex(query.q.trim());
    filter.$or = [{ code: search }, { name: search }];
  }
  if (query.isActive !== undefined && query.isActive !== '') {
    if (query.isActive !== 'true' && query.isActive !== 'false')
      throw orderInvalid('Trạng thái nhóm không hợp lệ.');
    filter.isActive = query.isActive === 'true';
  }

  if (!paginated) {
    return (await ShippingGroup.find().sort({ code: 1, _id: 1 }).exec()).map(groupDto);
  }
  const readPositive = (value: unknown, fallback: number, maximum: number, label: string) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) throw orderInvalid(`${label} không hợp lệ.`);
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed > maximum)
      throw orderInvalid(`${label} vượt giới hạn cho phép.`);
    return parsed;
  };
  const requestedPage = readPositive(query.page, 1, 1_000_000, 'Trang');
  const pageSize = readPositive(query.limit, 10, 50, 'Số dòng');
  if (![10, 20, 50].includes(pageSize)) throw orderInvalid('Số dòng mỗi trang phải là 10, 20 hoặc 50.');
  const totalItems = await ShippingGroup.countDocuments(filter).exec();
  const page = clampPage(requestedPage, totalItems, pageSize);
  const groups = await ShippingGroup.find(filter)
    .sort({ code: 1, _id: 1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .exec();
  return {
    groups: groups.map(groupDto),
    page,
    pageSize,
    totalItems,
    totalPages: Math.ceil(totalItems / pageSize),
  };
}

export async function createShippingGroup(value: unknown, actorId: string) {
  assertOrderTransactionReady();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw orderInvalid();
  const input = value as Record<string, unknown>;
  const code = parseCode(input.code);
  const name = parseText(input.name, 'Tên nhóm', 120)!;
  const description = parseText(input.description, 'Mô tả', 500, true);
  const perUnitSurchargeVnd = parseMoney(input.perUnitSurchargeVnd, 'Phụ phí mỗi đơn vị');
  if (typeof input.isActive !== 'boolean') throw orderInvalid('Trạng thái nhóm không hợp lệ.');
  const isActive = input.isActive;
  const actor = parseActor(actorId);

  let groupId = '';
  await mongoose.connection.transaction(async (session) => {
    const [group] = await ShippingGroup.create(
      [
        {
          code,
          name,
          description,
          perUnitSurchargeVnd,
          isActive,
          revision: 0,
          createdBy: actor,
          updatedBy: actor,
        },
      ],
      { session },
    );
    await advanceShippingConfigFence(`shipping-group:${group._id}`, session);
    groupId = String(group._id);
  });
  const created = await ShippingGroup.findById(groupId).exec();
  if (!created) throw orderConflict('SHIPPING_CONFIGURATION_CHANGED', 'Không thể tải nhóm vừa tạo.');
  return {
    id: String(created._id),
    code: created.code,
    name: created.name,
    description: created.description,
    demoOnly: created.demoOnly ?? false,
    perUnitSurchargeVnd: String(created.perUnitSurchargeVnd),
    isActive: created.isActive,
    revision: created.revision,
  };
}

export async function updateShippingGroup(groupId: string, value: unknown, actorId: string) {
  assertOrderTransactionReady();
  if (!Types.ObjectId.isValid(groupId) || !value || typeof value !== 'object' || Array.isArray(value))
    throw orderInvalid();
  const input = value as Record<string, unknown>;
  const expectedRevision = input.expectedRevision;
  if (!Number.isSafeInteger(expectedRevision) || (expectedRevision as number) < 0)
    throw orderInvalid('Phiên bản nhóm không hợp lệ.');
  const mutation: Parameters<typeof updateShippingGroupInTransaction>[0] = {
    groupId,
    expectedRevision: expectedRevision as number,
    actorId: parseActor(actorId),
  };
  if (input.code !== undefined) mutation.code = parseCode(input.code);
  if (input.name !== undefined) mutation.name = parseText(input.name, 'Tên nhóm', 120)!;
  if (input.description !== undefined)
    mutation.description = parseText(input.description, 'Mô tả', 500, true);
  if (input.perUnitSurchargeVnd !== undefined)
    mutation.perUnitSurchargeVnd = parseMoney(input.perUnitSurchargeVnd, 'Phụ phí mỗi đơn vị');
  if (input.isActive !== undefined) {
    if (typeof input.isActive !== 'boolean') throw orderInvalid('Trạng thái nhóm không hợp lệ.');
    mutation.isActive = input.isActive;
  }
  await mongoose.connection.transaction((session) => updateShippingGroupInTransaction(mutation, session));
  const group = await ShippingGroup.findById(groupId).exec();
  if (!group) throw orderConflict('SHIPPING_CONFIGURATION_CHANGED', 'Không thể tải nhóm đã cập nhật.');
  return {
    id: String(group._id),
    code: group.code,
    name: group.name,
    description: group.description,
    demoOnly: group.demoOnly ?? false,
    perUnitSurchargeVnd: String(group.perUnitSurchargeVnd),
    isActive: group.isActive,
    revision: group.revision,
  };
}

export async function listShippingLocalities() {
  const catalog = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).lean().exec();
  if (!catalog) return { available: false, code: 'LOCALITY_CATALOG_UNAVAILABLE', localities: [] };
  const localities = await AdministrativeLocality.find({ catalogVersionId: catalog._id })
    .sort({ name: 1 })
    .lean()
    .exec();
  const rates = await ShippingRate.find({
    localityId: { $in: localities.map((locality) => locality._id) },
  }).exec();
  const rateByLocality = new Map(rates.map((rate) => [String(rate.localityId), rate]));
  return {
    available: true,
    catalogVersion: {
      id: String(catalog._id),
      publisher: catalog.sourcePublisher,
      version: catalog.sourceVersion,
      effectiveDate: catalog.effectiveDate,
      checksumSha256: catalog.checksumSha256,
    },
    localities: localities.map((locality) => {
      const rate = rateByLocality.get(String(locality._id));
      return {
        id: String(locality._id),
        sourceLocalityCode: locality.sourceLocalityCode,
        name: locality.name,
        level: locality.level,
        rate: rate
          ? {
              id: String(rate._id),
              baseFeeVnd: String(rate.baseFeeVnd),
              isServed: rate.isServed,
              demoOnly: rate.demoOnly,
              revision: rate.revision,
            }
          : null,
      };
    }),
  };
}

export async function createShippingRate(value: unknown, actorId: string) {
  assertOrderTransactionReady();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw orderInvalid();
  const input = value as Record<string, unknown>;
  if (
    typeof input.localityId !== 'string' ||
    !Types.ObjectId.isValid(input.localityId) ||
    typeof input.isServed !== 'boolean'
  ) {
    throw orderInvalid('Tỉnh/thành và trạng thái phục vụ không hợp lệ.');
  }
  const localityId = input.localityId;
  const isServed = input.isServed;
  const baseFeeVnd = parseMoney(input.baseFeeVnd, 'Phí nền');
  const actor = parseActor(actorId);
  let rateId = '';
  await mongoose.connection.transaction(async (session) => {
    const current = await LocalityCatalogVersion.findOne({ status: 'CURRENT' })
      .select('_id')
      .session(session)
      .lean()
      .exec();
    if (!current)
      throw checkoutUnavailable('LOCALITY_CATALOG_UNAVAILABLE', 'Chưa có danh sách tỉnh/thành đã xác minh.');
    const locality = await AdministrativeLocality.findOne({
      _id: new Types.ObjectId(localityId),
      catalogVersionId: current._id,
    })
      .session(session)
      .exec();
    if (!locality)
      throw checkoutUnavailable(
        'SHIPPING_CONFIGURATION_UNAVAILABLE',
        'Tỉnh/thành không thuộc danh sách hiện hành.',
      );
    const [rate] = await ShippingRate.create(
      [
        {
          localityId: locality._id,
          baseFeeVnd,
          isServed,
          revision: 0,
          createdBy: actor,
          updatedBy: actor,
        },
      ],
      { session },
    );
    await advanceShippingConfigFence(`locality-rate:${locality._id}`, session);
    rateId = String(rate._id);
  });
  const rate = await ShippingRate.findById(rateId).exec();
  if (!rate) throw orderConflict('SHIPPING_CONFIGURATION_CHANGED', 'Không thể tải cấu hình phí vừa tạo.');
  return {
    id: String(rate._id),
    localityId: String(rate.localityId),
    baseFeeVnd: String(rate.baseFeeVnd),
    isServed: rate.isServed,
    demoOnly: rate.demoOnly,
    revision: rate.revision,
  };
}

export async function updateShippingRate(rateId: string, value: unknown, actorId: string) {
  assertOrderTransactionReady();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw orderInvalid();
  const input = value as Record<string, unknown>;
  if (
    !Number.isSafeInteger(input.expectedRevision) ||
    (input.expectedRevision as number) < 0 ||
    typeof input.isServed !== 'boolean'
  ) {
    throw orderInvalid('Phiên bản hoặc trạng thái phí không hợp lệ.');
  }
  const baseFeeVnd = parseMoney(input.baseFeeVnd, 'Phí nền');
  await mongoose.connection.transaction((session) =>
    updateShippingRateInTransaction(
      {
        rateId,
        expectedRevision: input.expectedRevision as number,
        baseFeeVnd,
        isServed: input.isServed as boolean,
        actorId: parseActor(actorId),
      },
      session,
    ),
  );
  const rate = await ShippingRate.findById(rateId).exec();
  if (!rate) throw orderConflict('SHIPPING_CONFIGURATION_CHANGED', 'Không thể tải cấu hình phí đã cập nhật.');
  return {
    id: String(rate._id),
    localityId: String(rate.localityId),
    baseFeeVnd: String(rate.baseFeeVnd),
    isServed: rate.isServed,
    demoOnly: rate.demoOnly,
    revision: rate.revision,
  };
}
