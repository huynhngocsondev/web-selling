import { randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import { normalizeStoredVariantAttributes } from '../catalog/variant-attributes.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import InventoryIssue from '../models/InventoryIssue.js';
import InventoryAdjustment from '../models/InventoryAdjustment.js';
import IssuedLineCostSnapshot from '../models/IssuedLineCostSnapshot.js';
import InventoryCostEvent from '../models/InventoryCostEvent.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import type { UserRole } from '../models/User.js';
import {
  InventoryError,
  inventoryConflict,
  inventoryForbidden,
  inventoryInvalid,
  inventoryNotFound,
  inventoryUnavailable,
} from './inventory-errors.js';
import {
  assertBalanceInvariant,
  assertOrdinaryMovementInitialized,
  parseInventoryQuantity,
} from './inventory-validation.js';
import { initializeInventoryReadiness, inventoryWriteUnavailable } from './readiness.js';
import { clampPage, diacriticInsensitiveRegex, parseDateRange } from '../search-query.js';
import { costStockTransitionStaged, recordCostForStockChange } from './cost-stock-transition.js';
import {
  approvePurchaseLine,
  reconcileStaffPurchaseDraft,
  validatePricedPurchaseLines,
  type PurchaseDraftLine,
} from './receipt-cost-approval.js';

const PAGE_SIZE = 12;
const MAX_PAGE = 1_000_000;
const MAX_LINES = 500;

interface InventoryActor {
  id: Types.ObjectId;
  role: UserRole;
}

interface BalanceQuery {
  q?: unknown;
  openingStatus?: unknown;
  variantActive?: unknown;
  page?: unknown;
  limit?: unknown;
}

interface MovementQuery {
  sku?: unknown;
  kind?: unknown;
  from?: unknown;
  to?: unknown;
  page?: unknown;
  limit?: unknown;
}

async function requireInventoryIndexes(): Promise<void> {
  // A cold instance can receive the first read before background initialization completes.
  if (inventoryWriteUnavailable(false) && !(await initializeInventoryReadiness()).indexesReady)
    throw inventoryUnavailable('Chỉ mục kho chưa sẵn sàng. Vui lòng thử lại sau.');
}

function requireInventoryTransactions(): void {
  if (inventoryWriteUnavailable(true))
    throw inventoryUnavailable('Ghi sổ kho cần MongoDB replica set sẵn sàng.');
}

function readPage(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))
    throw inventoryInvalid('Trang phải là số nguyên dương.');
  const page = Number(value);
  if (!Number.isSafeInteger(page) || page > MAX_PAGE) throw inventoryInvalid('Trang được yêu cầu quá lớn.');
  return page;
}

function readLimit(value: unknown): number {
  if (value === undefined) return PAGE_SIZE;
  if (typeof value !== 'string' || !['10', '20', '50'].includes(value))
    throw inventoryInvalid('Số dòng mỗi trang không hợp lệ.');
  return Number(value);
}

function readDraftVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw inventoryInvalid('Phiên bản phiếu không hợp lệ. Tải lại phiếu rồi thử lại.');
  }
  return value;
}

function readSearch(value: unknown, field = 'Từ khóa'): RegExp | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length > 100)
    throw inventoryInvalid(`${field} tối đa 100 ký tự.`);
  return diacriticInsensitiveRegex(value.trim());
}

function readOpeningStatus(value: unknown): 'OPENING_PENDING' | 'OPENING_RECORDED' | undefined {
  if (value === undefined || value === '') return undefined;
  if (value !== 'OPENING_PENDING' && value !== 'OPENING_RECORDED')
    throw inventoryInvalid('Trạng thái tồn đầu kỳ không hợp lệ.');
  return value;
}

function readVariantActive(value: unknown): boolean | undefined {
  if (value === undefined || value === '') return undefined;
  if (value !== 'true' && value !== 'false') throw inventoryInvalid('Trạng thái biến thể không hợp lệ.');
  return value === 'true';
}

function readMovementKind(value: unknown): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (
    ![
      'OPENING_BALANCE',
      'RECEIPT',
      'ISSUE',
      'ADJUSTMENT',
      'REVERSAL',
      'RESERVATION',
      'RESERVATION_RELEASE',
    ].includes(String(value))
  ) {
    throw inventoryInvalid('Loại biến động kho không hợp lệ.');
  }
  return String(value);
}

function pageResult<T>(items: T[], totalItems: number, page: number, pageSize: number) {
  return { items, page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

function normalizeAttributes(value: Map<string, string> | Record<string, string>): Record<string, string> {
  return value instanceof Map ? Object.fromEntries(value) : value;
}

export async function listInventoryBalances(query: BalanceQuery) {
  await requireInventoryIndexes();
  const requestedPage = readPage(query.page);
  const pageSize = readLimit(query.limit);
  const filters: Record<string, unknown>[] = [];
  const openingStatus = readOpeningStatus(query.openingStatus);
  const variantActive = readVariantActive(query.variantActive);
  if (variantActive !== undefined) filters.push({ isActive: variantActive });

  if (openingStatus) {
    const balanceIds = await InventoryBalance.distinct('variantId', { openingStatus });
    filters.push({ _id: { $in: balanceIds } });
  }

  const search = readSearch(query.q);
  if (search) {
    const matchingProducts = await Product.distinct('_id', {
      $or: [{ name: search }, { productCode: search }],
    });
    filters.push({ $or: [{ sku: search }, { productId: { $in: matchingProducts } }] });
  }

  const filter = filters.length ? { $and: filters } : {};
  const totalItems = await Variant.countDocuments(filter);
  const page = clampPage(requestedPage, totalItems, pageSize);
  const variants = await Variant.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .exec();
  const variantIds = variants.map((variant) => variant._id);
  const products = await Product.find({ _id: { $in: variants.map((variant) => variant.productId) } }).exec();
  const balances = await InventoryBalance.find({ variantId: { $in: variantIds } }).exec();
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const balanceByVariant = new Map(balances.map((balance) => [String(balance.variantId), balance]));

  const items = variants.map((variant) => {
    const balance = balanceByVariant.get(String(variant._id));
    const product = productById.get(String(variant.productId));
    if (!balance || !product) throw inventoryUnavailable('Số dư kho hoặc sản phẩm của SKU chưa sẵn sàng.');
    const pending = balance.openingStatus === 'OPENING_PENDING';
    const available = pending ? null : assertBalanceInvariant(balance.onHand, balance.reserved);
    return {
      variantId: String(variant._id),
      sku: variant.sku,
      productName: product.name,
      attributes: normalizeAttributes(variant.attributes as Map<string, string> | Record<string, string>),
      attributeLabels: normalizeStoredVariantAttributes(
        variant.attributes as Map<string, string> | Record<string, string>,
        variant.attributeLabels as Map<string, string> | Record<string, string>,
      ).attributeLabels,
      variantActive: variant.isActive,
      openingStatus: balance.openingStatus,
      onHand: pending ? null : balance.onHand.toString(),
      reserved: pending ? null : balance.reserved.toString(),
      available: available === null ? null : available.toString(),
    };
  });

  return pageResult(items, totalItems, page, pageSize);
}

export async function listInventoryMovements(query: MovementQuery) {
  await requireInventoryIndexes();
  const requestedPage = readPage(query.page);
  const pageSize = readLimit(query.limit);
  const filters: Record<string, unknown>[] = [];
  const skuSearch = readSearch(query.sku, 'SKU');
  if (skuSearch) {
    const [skuVariants, matchingProducts] = await Promise.all([
      Variant.find({ sku: skuSearch }).select('_id').exec(),
      Product.find({ $or: [{ name: skuSearch }, { productCode: skuSearch }] })
        .select('_id')
        .exec(),
    ]);
    const productVariants = matchingProducts.length
      ? await Variant.find({ productId: { $in: matchingProducts.map((product) => product._id) } })
          .select('_id')
          .exec()
      : [];
    filters.push({ variantId: { $in: [...skuVariants, ...productVariants].map((variant) => variant._id) } });
  }
  const kind = readMovementKind(query.kind);
  if (kind) filters.push({ kind });
  const createdAt = parseDateRange(query.from, query.to, inventoryInvalid);
  if (createdAt) filters.push({ createdAt });

  const filter = filters.length ? { $and: filters } : {};
  const totalItems = await InventoryMovement.countDocuments(filter);
  const page = clampPage(requestedPage, totalItems, pageSize);
  const movements = await InventoryMovement.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .exec();
  const [variants, actors] = await Promise.all([
    Variant.find({ _id: { $in: movements.map((movement) => movement.variantId) } })
      .select('sku')
      .exec(),
    User.find({
      _id: {
        $in: movements
          .map((movement) => movement.actorId)
          .filter((actorId): actorId is Types.ObjectId => Boolean(actorId)),
      },
    })
      .select('displayName')
      .exec(),
  ]);
  const skuById = new Map(variants.map((variant) => [String(variant._id), variant.sku]));
  const actorById = new Map(actors.map((actor) => [String(actor._id), actor.displayName]));
  const items = movements.map((movement) => ({
    id: String(movement._id),
    sku: movement.skuSnapshot || skuById.get(String(movement.variantId)) || '',
    kind: movement.kind,
    deltaOnHand: movement.deltaOnHand.toString(),
    deltaReserved: movement.deltaReserved.toString(),
    onHandAfter: movement.onHandAfter.toString(),
    reservedAfter: movement.reservedAfter.toString(),
    voucherId: String(movement.referenceId),
    voucherLineId: String(movement.referenceLineId),
    actor: movement.actorId
      ? {
          id: String(movement.actorId),
          displayName: actorById.get(String(movement.actorId)) ?? 'Người dùng đã xóa',
        }
      : { id: 'SYSTEM', displayName: 'Hệ thống' },
    createdAt: movement.createdAt.toISOString(),
    reason: movement.reason,
  }));
  return pageResult(items, totalItems, page, pageSize);
}

function assertActor(actor: InventoryActor): void {
  if (!(actor.id instanceof Types.ObjectId)) throw inventoryInvalid('Người thao tác không hợp lệ.');
}

async function assertActorCurrent(actor: InventoryActor, session: mongoose.ClientSession): Promise<void> {
  const current = await User.findById(actor.id).session(session).select('role isActive').exec();
  if (!current || !current.isActive || current.role !== actor.role)
    throw inventoryForbidden('Tài khoản không còn quyền ghi sổ kho.');
}

/** Reads that serialize cost fields must not trust the role cached at request start. */
async function assertActorRoleCurrent(actor: InventoryActor): Promise<void> {
  assertActor(actor);
  const current = await User.findById(actor.id).select('role isActive').exec();
  if (!current || !current.isActive || current.role !== actor.role)
    throw inventoryForbidden('Tài khoản không còn quyền xem thông tin giá.');
}

function assertDraftAccess(
  voucher: { status: string; createdBy: Types.ObjectId },
  actor: InventoryActor,
  mutate: boolean,
): void {
  if (actor.role === 'ADMIN') return;
  if (voucher.status === 'POSTED' && !mutate) return;
  if (voucher.createdBy.equals(actor.id) && voucher.status === 'DRAFT') return;
  throw inventoryForbidden('Bạn chỉ được xem và thao tác trên phiếu nháp do mình tạo.');
}

function readObjectId(value: unknown, field: string): Types.ObjectId {
  if (typeof value !== 'string' || !/^[0-9a-f]{24}$/i.test(value))
    throw inventoryInvalid(`${field} không hợp lệ.`);
  return new Types.ObjectId(value);
}

function readOptionalText(value: unknown, field: string, maxLength: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > maxLength) throw inventoryInvalid(`${field} không hợp lệ.`);
  return value.trim();
}

function readDate(value: unknown, field: string): Date {
  if (value === undefined || value === null || value === '') return new Date();
  if (typeof value !== 'string') throw inventoryInvalid(`${field} không hợp lệ.`);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw inventoryInvalid(`${field} không hợp lệ.`);
  return date;
}

function readOpeningLines(value: unknown) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LINES) {
    throw inventoryInvalid('Phiếu tồn đầu kỳ phải có từ 1 đến 500 dòng SKU.');
  }
  const lines = value.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line))
      throw inventoryInvalid(`Dòng ${index + 1} không hợp lệ.`);
    const input = line as Record<string, unknown>;
    const variantId = readObjectId(input.variantId, `SKU dòng ${index + 1}`);
    const quantity = parseInventoryQuantity(input.quantity, { allowZero: true });
    const countSource = readOptionalText(input.countSource, 'Nguồn kiểm kê', 300);
    const note = readOptionalText(input.note, 'Ghi chú', 1000);
    if (!countSource && !note)
      throw inventoryInvalid(`Dòng ${index + 1} cần ghi nguồn kiểm kê hoặc ghi chú.`);
    return { variantId, quantity, countSource, note };
  });
  if (new Set(lines.map((line) => String(line.variantId))).size !== lines.length) {
    throw inventoryInvalid('Mỗi SKU chỉ được xuất hiện một lần trong phiếu tồn đầu kỳ.');
  }
  return lines;
}

async function resolveSkuSnapshots(variantIds: Types.ObjectId[]) {
  const variants = await Variant.find({ _id: { $in: variantIds } })
    .select('_id sku')
    .exec();
  const byId = new Map(variants.map((variant) => [String(variant._id), variant]));
  if (byId.size !== new Set(variantIds.map((variantId) => String(variantId))).size) {
    throw inventoryNotFound('Không tìm thấy một hoặc nhiều SKU trong phiếu.');
  }
  return byId;
}

function openingVoucherDto(voucher: InstanceType<typeof InventoryReceipt>) {
  return {
    id: String(voucher._id),
    version: voucher.__v,
    receiptCode: voucher.receiptCode,
    kind: voucher.kind,
    status: voucher.status,
    receivedAt: voucher.receivedAt.toISOString(),
    createdBy: String(voucher.createdBy),
    postedBy: voucher.postedBy ? String(voucher.postedBy) : null,
    postedAt: voucher.postedAt?.toISOString() ?? null,
    cancelledBy: voucher.cancelledBy ? String(voucher.cancelledBy) : null,
    cancelledAt: voucher.cancelledAt?.toISOString() ?? null,
    cancelReason: voucher.cancelReason,
    note: voucher.note,
    lines: voucher.lines.map((line) => ({
      id: String(line._id),
      variantId: String(line.variantId),
      skuSnapshot: line.skuSnapshot,
      quantity: line.quantity.toString(),
      countSource: line.countSource,
      note: line.note,
    })),
    createdAt: voucher.createdAt.toISOString(),
    updatedAt: voucher.updatedAt.toISOString(),
  };
}

function receiptVoucherDto(voucher: InstanceType<typeof InventoryReceipt>, actor?: InventoryActor) {
  return {
    ...openingVoucherDto(voucher),
    kind: 'RECEIPT' as const,
    ...(actor?.role === 'STAFF'
      ? {
          lines: voucher.lines.map((line) => ({
            id: String(line._id),
            variantId: String(line.variantId),
            skuSnapshot: line.skuSnapshot,
            quantity: line.quantity.toString(),
            countSource: line.countSource,
            note: line.note,
            priceReviewState:
              line.costOrigin === 'PURCHASE'
                ? line.priceApproval === 'STALE'
                  ? 'STALE'
                  : line.priceApproval === 'APPROVED'
                    ? 'READY'
                    : 'MISSING'
                : null,
          })),
        }
      : {}),
    ...(actor?.role === 'ADMIN'
      ? {
          lines: voucher.lines.map((line) => ({
            id: String(line._id),
            variantId: String(line.variantId),
            skuSnapshot: line.skuSnapshot,
            quantity: line.quantity.toString(),
            countSource: line.countSource,
            note: line.note,
            costOrigin: line.costOrigin ?? null,
            unitCostVnd: line.unitCostVnd?.toString() ?? null,
            zeroCostReason: line.zeroCostReason ?? null,
            zeroCostSource: line.zeroCostSource ?? null,
            priceApproval: line.priceApproval ?? 'MISSING',
            approvedQuantity: line.approvedQuantity?.toString() ?? null,
          })),
        }
      : {}),
  };
}

function readReceiptLines(value: unknown) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LINES) {
    throw inventoryInvalid('Phiếu nhập phải có từ 1 đến 500 dòng SKU.');
  }
  const lines = value.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line))
      throw inventoryInvalid(`Dòng ${index + 1} không hợp lệ.`);
    const input = line as Record<string, unknown>;
    // The legacy API has no priced purchase transaction yet. Do not silently discard a
    // purported price/approval (or let STAFF believe it was saved) while the cost gate is closed.
    if (
      [
        'unitCostVnd',
        'costOrigin',
        'zeroCostReason',
        'zeroCostSource',
        'priceApproval',
        'approvedQuantity',
      ].some((field) => Object.hasOwn(input, field))
    ) {
      throw inventoryInvalid('Giá nhập chưa được hỗ trợ trên phiếu nhập này.');
    }
    return {
      lineId:
        input.lineId === undefined ? undefined : String(readObjectId(input.lineId, `Dòng ${index + 1}`)),
      variantId: readObjectId(input.variantId, `SKU dòng ${index + 1}`),
      quantity: parseInventoryQuantity(input.quantity, { allowZero: false }),
      note: readOptionalText(input.note, 'Ghi chú dòng', 1000),
    };
  });
  if (new Set(lines.map((line) => String(line.variantId))).size !== lines.length) {
    throw inventoryInvalid('Mỗi SKU chỉ được nhập một lần trong phiếu mua.');
  }
  return lines;
}

function purchaseLines(voucher: InstanceType<typeof InventoryReceipt>): PurchaseDraftLine[] {
  return voucher.lines.map((line) => ({
    lineId: String(line._id),
    variantId: String(line.variantId),
    quantity: line.quantity,
    note: line.note,
    unitCostVnd: line.unitCostVnd ?? null,
    zeroCostReason: line.zeroCostReason ?? null,
    zeroCostSource: line.zeroCostSource ?? null,
    priceApproval: (line.priceApproval ?? 'MISSING') as PurchaseDraftLine['priceApproval'],
    approvedQuantity: line.approvedQuantity ?? null,
  }));
}

function requireStagedPurchase(): void {
  if (!costStockTransitionStaged())
    throw inventoryUnavailable('Phiếu mua có giá chưa được mở trên dữ liệu ứng dụng.');
}

/** Admin approval is fenced by the voucher version and the exact line quantity. */
export async function approveReceiptPrice(voucherIdValue: string, value: unknown, actor: InventoryActor) {
  requireStagedPurchase();
  requireInventoryTransactions();
  if (actor.role !== 'ADMIN') throw inventoryForbidden();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const voucherId = readObjectId(voucherIdValue, 'Phiếu nhập');
  const lineId = readObjectId(input.lineId, 'Dòng phiếu');
  const version = readDraftVersion(input.version);
  const expectedQuantity = parseInventoryQuantity(input.expectedQuantity, { allowZero: false });
  let approved: InstanceType<typeof InventoryReceipt> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'RECEIPT' })
      .session(session)
      .exec();
    if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu mua.');
    if (voucher.status !== 'DRAFT' || voucher.__v !== version)
      throw inventoryConflict('Phiếu mua đã thay đổi. Hãy tải lại.');
    const line = voucher.lines.find((candidate) => candidate._id.equals(lineId));
    if (!line || line.costOrigin !== 'PURCHASE')
      throw inventoryConflict('Dòng phiếu không còn thuộc phiếu mua.');
    const next = approvePurchaseLine(
      purchaseLines(voucher).find((candidate) => candidate.lineId === String(lineId))!,
      {
        unitCostVnd: input.unitCostVnd,
        expectedQuantity,
        zeroCostReason: input.zeroCostReason,
        zeroCostSource: input.zeroCostSource,
      },
    );
    line.unitCostVnd = next.unitCostVnd;
    line.zeroCostReason = next.zeroCostReason;
    line.zeroCostSource = next.zeroCostSource;
    line.priceApproval = next.priceApproval;
    line.approvedQuantity = next.approvedQuantity;
    voucher.increment();
    await voucher.save({ session });
    approved = voucher;
  });
  await assertActorRoleCurrent(actor);
  return receiptVoucherDto(approved!, actor);
}

export async function listReceipts(query: Record<string, unknown>, actor: InventoryActor) {
  await requireInventoryIndexes();
  await assertActorRoleCurrent(actor);
  const requestedPage = readPage(query.page);
  const pageSize = readLimit(query.limit);
  const filter: Record<string, unknown> = {};
  if (query.status !== undefined && query.status !== '') {
    if (!['DRAFT', 'POSTED', 'CANCELLED'].includes(String(query.status)))
      throw inventoryInvalid('Trạng thái phiếu nhập không hợp lệ.');
    filter.status = query.status;
  }
  if (actor.role === 'STAFF') {
    filter.$or = [{ status: 'POSTED' }, { status: 'DRAFT', createdBy: actor.id }];
  }
  const codeSearch = readSearch(query.q);
  if (codeSearch) {
    const matchingVariants = await Variant.find({ sku: codeSearch }).select('_id').exec();
    const matchingVariantIds = matchingVariants.map((variant) => variant._id);
    const matchingDrafts = await InventoryReceipt.find({
      kind: 'RECEIPT',
      'lines.variantId': { $in: matchingVariantIds },
    })
      .select('_id')
      .exec();
    filter.$and = [
      ...(Array.isArray(filter.$and) ? (filter.$and as Record<string, unknown>[]) : []),
      {
        $or: [
          { receiptCode: codeSearch },
          { 'lines.skuSnapshot': codeSearch },
          { _id: { $in: matchingDrafts.map((voucher) => voucher._id) } },
        ],
      },
    ];
  }
  const receivedAt = parseDateRange(query.from, query.to, inventoryInvalid);
  if (receivedAt) filter.receivedAt = receivedAt;
  const totalItems = await InventoryReceipt.countDocuments({ kind: 'RECEIPT', ...filter });
  const page = clampPage(requestedPage, totalItems, pageSize);
  const vouchers = await InventoryReceipt.find({ kind: 'RECEIPT', ...filter })
    .sort({ receivedAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .exec();
  await assertActorRoleCurrent(actor);
  return pageResult(
    vouchers.map((voucher) => receiptVoucherDto(voucher, actor)),
    totalItems,
    page,
    pageSize,
  );
}

export async function getReceipt(voucherIdValue: string, actor: InventoryActor) {
  await requireInventoryIndexes();
  await assertActorRoleCurrent(actor);
  const voucherId = readObjectId(voucherIdValue, 'Phiếu nhập');
  const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'RECEIPT' }).exec();
  if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu nhập.');
  assertDraftAccess(voucher, actor, false);
  await assertActorRoleCurrent(actor);
  return receiptVoucherDto(voucher, actor);
}

export async function createReceipt(value: unknown, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const lines = readReceiptLines(input.lines);
  const variants = await resolveSkuSnapshots(lines.map((line) => line.variantId));
  const receiptCode = `REC-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const [voucher] = await InventoryReceipt.create([
    {
      receiptCode,
      kind: 'RECEIPT',
      status: 'DRAFT',
      receivedAt: readDate(input.receivedAt, 'Ngày nhập'),
      createdBy: actor.id,
      note: readOptionalText(input.note, 'Ghi chú', 1000),
      lines: lines.map((line) => ({
        variantId: line.variantId,
        skuSnapshot: variants.get(String(line.variantId))!.sku,
        quantity: line.quantity,
        note: line.note,
        ...(costStockTransitionStaged() ? { costOrigin: 'PURCHASE', priceApproval: 'MISSING' } : {}),
      })),
    },
  ]);
  await assertActorRoleCurrent(actor);
  return receiptVoucherDto(voucher, actor);
}

export async function updateReceipt(voucherIdValue: string, value: unknown, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  const voucherId = readObjectId(voucherIdValue, 'Phiếu nhập');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const expectedVersion = readDraftVersion(input.version);
  const lines = readReceiptLines(input.lines);
  const variants = await resolveSkuSnapshots(lines.map((line) => line.variantId));
  let updated: InstanceType<typeof InventoryReceipt> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'RECEIPT' })
      .session(session)
      .exec();
    if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu nhập.');
    assertDraftAccess(voucher, actor, true);
    if (voucher.status !== 'DRAFT') throw inventoryConflict('Chỉ được sửa phiếu nhập còn là bản nháp.');
    if (voucher.__v !== expectedVersion)
      throw inventoryConflict('Phiếu nhập đã được cập nhật. Tải lại phiếu rồi thử lại.');
    if (voucher.lines.some((line) => line.costOrigin === 'PURCHASE') && !costStockTransitionStaged()) {
      throw inventoryUnavailable(
        'Chỉnh sửa phiếu mua có giá chưa sẵn sàng cho đến khi luồng duyệt giá được kết nối.',
      );
    }
    if (costStockTransitionStaged()) {
      const reconciled = reconcileStaffPurchaseDraft(
        purchaseLines(voucher),
        lines.map((line) => ({
          ...(line.lineId ? { lineId: line.lineId } : {}),
          variantId: String(line.variantId),
          quantity: line.quantity,
          note: line.note,
        })),
      );
      voucher.lines = reconciled.map((line) => ({
        _id: new Types.ObjectId(line.lineId),
        variantId: new Types.ObjectId(line.variantId),
        skuSnapshot: variants.get(line.variantId)!.sku,
        quantity: line.quantity,
        note: line.note,
        costOrigin: 'PURCHASE',
        unitCostVnd: line.unitCostVnd,
        zeroCostReason: line.zeroCostReason,
        zeroCostSource: line.zeroCostSource,
        priceApproval: line.priceApproval,
        approvedQuantity: line.approvedQuantity,
      })) as typeof voucher.lines;
    } else {
      voucher.lines = lines.map((line) => ({
        variantId: line.variantId,
        skuSnapshot: variants.get(String(line.variantId))!.sku,
        quantity: line.quantity,
        note: line.note,
      })) as typeof voucher.lines;
    }
    if (input.note !== undefined) voucher.note = readOptionalText(input.note, 'Ghi chú', 1000);
    if (input.receivedAt !== undefined) voucher.receivedAt = readDate(input.receivedAt, 'Ngày nhập');
    voucher.increment();
    await voucher.save({ session });
    updated = voucher;
  });
  if (!updated) throw inventoryUnavailable();
  await assertActorRoleCurrent(actor);
  return receiptVoucherDto(updated, actor);
}

export async function cancelReceipt(
  voucherIdValue: string,
  actor: InventoryActor,
  reasonValue?: unknown,
  versionValue?: unknown,
) {
  requireInventoryTransactions();
  assertActor(actor);
  const voucherId = readObjectId(voucherIdValue, 'Phiếu nhập');
  let cancelled: InstanceType<typeof InventoryReceipt> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'RECEIPT' })
      .session(session)
      .exec();
    if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu nhập.');
    assertDraftAccess(voucher, actor, true);
    if (voucher.status !== 'DRAFT') throw inventoryConflict('Chỉ được hủy phiếu nhập còn là bản nháp.');
    if (voucher.__v !== readDraftVersion(versionValue))
      throw inventoryConflict('Phiếu nhập đã được cập nhật. Tải lại phiếu rồi thử lại.');
    voucher.status = 'CANCELLED';
    voucher.cancelledBy = actor.id;
    voucher.cancelledAt = new Date();
    voucher.cancelReason = readOptionalText(reasonValue, 'Lý do hủy', 500) || null;
    voucher.increment();
    await voucher.save({ session });
    cancelled = voucher;
  });
  if (!cancelled) throw inventoryUnavailable();
  await assertActorRoleCurrent(actor);
  return receiptVoucherDto(cancelled, actor);
}

export async function postReceipt(voucherIdValue: string, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  const voucherId = readObjectId(voucherIdValue, 'Phiếu nhập');
  try {
    let posted: InstanceType<typeof InventoryReceipt> | undefined;
    await mongoose.connection.transaction(async (session) => {
      await assertActorCurrent(actor, session);
      const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'RECEIPT' })
        .session(session)
        .exec();
      if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu nhập.');
      assertDraftAccess(voucher, actor, false);
      if (costStockTransitionStaged() && actor.role !== 'ADMIN')
        throw inventoryForbidden('Chỉ ADMIN được ghi sổ phiếu mua có giá.');
      if (voucher.status === 'POSTED') {
        posted = voucher;
        return;
      }
      if (voucher.status !== 'DRAFT') throw inventoryConflict('Không thể ghi sổ phiếu nhập đã hủy.');
      const priced = voucher.lines.every((line) => line.costOrigin === 'PURCHASE');
      if (costStockTransitionStaged()) {
        if (!priced)
          throw inventoryConflict('Phiếu cũ thiếu duyệt giá; không thể ghi tăng tồn khi bật sổ giá vốn.');
        validatePricedPurchaseLines(purchaseLines(voucher));
      } else if (voucher.lines.some((line) => line.costOrigin === 'PURCHASE')) {
        throw inventoryUnavailable(
          'Ghi sổ phiếu mua có giá chưa sẵn sàng cho đến khi sổ giá vốn đồng bộ với tồn kho.',
        );
      }

      for (const line of voucher.lines) {
        const balance = await InventoryBalance.findOne({ variantId: line.variantId }).session(session).exec();
        if (!balance) throw inventoryConflict(`Chưa có số dư kho cho SKU ${line.skuSnapshot}.`);
        assertOrdinaryMovementInitialized(balance.openingStatus);
        assertBalanceInvariant(balance.onHand + line.quantity, balance.reserved);
        const updated = await InventoryBalance.updateOne(
          {
            _id: balance._id,
            onHand: balance.onHand,
            reserved: balance.reserved,
            openingStatus: 'OPENING_RECORDED',
          },
          { $inc: { onHand: line.quantity } },
          { session },
        ).exec();
        if (updated.modifiedCount !== 1)
          throw inventoryConflict(`Số dư SKU ${line.skuSnapshot} đã thay đổi. Tải lại rồi thử lại.`);
        if (costStockTransitionStaged()) {
          await recordCostForStockChange(
            {
              variantId: line.variantId,
              sourceKey: `receipt:${voucher._id}:${line._id}`,
              sourceType: 'RECEIPT',
              sourceId: voucher._id,
              sourceLineId: line._id,
              eventKind: 'RECEIPT',
              beforeOnHand: balance.onHand,
              afterOnHand: balance.onHand + line.quantity,
              change: priced ? 'PRICED_RECEIPT' : 'UNKNOWN_RECEIPT',
              ...(priced ? { incomingCostVnd: line.quantity * line.unitCostVnd! } : {}),
              actorId: actor.id,
              reason: line.note || voucher.note,
            },
            session,
          );
        }
        await InventoryMovement.create(
          [
            {
              operationKey: `${voucher._id}:${line._id}`,
              variantId: line.variantId,
              skuSnapshot: line.skuSnapshot,
              kind: 'RECEIPT',
              deltaOnHand: line.quantity,
              deltaReserved: 0n,
              onHandAfter: balance.onHand + line.quantity,
              reservedAfter: balance.reserved,
              referenceType: 'RECEIPT',
              referenceId: voucher._id,
              referenceLineId: line._id,
              actorId: actor.id,
              reason: line.note || voucher.note || null,
            },
          ],
          { session, ordered: true },
        );
      }

      voucher.status = 'POSTED';
      voucher.postedBy = actor.id;
      voucher.postedAt = new Date();
      voucher.increment();
      await voucher.save({ session });
      posted = voucher;
    });
    if (!posted) throw inventoryUnavailable();
    await assertActorRoleCurrent(actor);
    return receiptVoucherDto(posted, actor);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      const alreadyPosted = await InventoryReceipt.findOne({
        _id: voucherId,
        kind: 'RECEIPT',
        status: 'POSTED',
      }).exec();
      if (alreadyPosted) {
        await assertActorRoleCurrent(actor);
        return receiptVoucherDto(alreadyPosted, actor);
      }
    }
    throw error;
  }
}

function issueVoucherDto(voucher: InstanceType<typeof InventoryIssue>) {
  return {
    id: String(voucher._id),
    version: voucher.__v,
    issueCode: voucher.issueCode,
    status: voucher.status,
    issuedAt: voucher.issuedAt.toISOString(),
    createdBy: String(voucher.createdBy),
    postedBy: voucher.postedBy ? String(voucher.postedBy) : null,
    postedAt: voucher.postedAt?.toISOString() ?? null,
    cancelledBy: voucher.cancelledBy ? String(voucher.cancelledBy) : null,
    cancelledAt: voucher.cancelledAt?.toISOString() ?? null,
    cancelReason: voucher.cancelReason,
    note: voucher.note,
    lines: voucher.lines.map((line) => ({
      id: String(line._id),
      variantId: String(line.variantId),
      skuSnapshot: line.skuSnapshot,
      quantity: line.quantity.toString(),
      note: line.note,
    })),
    createdAt: voucher.createdAt.toISOString(),
    updatedAt: voucher.updatedAt.toISOString(),
  };
}

function readIssueLines(value: unknown) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LINES) {
    throw inventoryInvalid('Phiếu xuất phải có từ 1 đến 500 dòng SKU.');
  }
  return value.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line))
      throw inventoryInvalid(`Dòng ${index + 1} không hợp lệ.`);
    const input = line as Record<string, unknown>;
    return {
      variantId: readObjectId(input.variantId, `SKU dòng ${index + 1}`),
      quantity: parseInventoryQuantity(input.quantity, { allowZero: false }),
      note: readOptionalText(input.note, 'Ghi chú dòng', 1000),
    };
  });
}

export async function listIssues(query: Record<string, unknown>, actor: InventoryActor) {
  await requireInventoryIndexes();
  const requestedPage = readPage(query.page);
  const pageSize = readLimit(query.limit);
  const filter: Record<string, unknown> = {};
  const clauses: Record<string, unknown>[] = [];
  if (query.status !== undefined && query.status !== '') {
    if (!['DRAFT', 'POSTED', 'CANCELLED'].includes(String(query.status)))
      throw inventoryInvalid('Trạng thái phiếu xuất không hợp lệ.');
    filter.status = query.status;
  }
  if (actor.role === 'STAFF')
    clauses.push({ $or: [{ status: 'POSTED' }, { status: 'DRAFT', createdBy: actor.id }] });
  const search = readSearch(query.q);
  if (search) {
    const matchingVariants = await Variant.find({ sku: search }).select('_id').exec();
    const matchingIssues = await InventoryIssue.find({
      'lines.variantId': { $in: matchingVariants.map((variant) => variant._id) },
    })
      .select('_id')
      .exec();
    clauses.push({
      $or: [
        { issueCode: search },
        { 'lines.skuSnapshot': search },
        { _id: { $in: matchingIssues.map((issue) => issue._id) } },
      ],
    });
  }
  const issuedAt = parseDateRange(query.from, query.to, inventoryInvalid);
  if (issuedAt) filter.issuedAt = issuedAt;
  if (clauses.length) filter.$and = clauses;
  const totalItems = await InventoryIssue.countDocuments(filter);
  const page = clampPage(requestedPage, totalItems, pageSize);
  const issues = await InventoryIssue.find(filter)
    .sort({ issuedAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .exec();
  return pageResult(issues.map(issueVoucherDto), totalItems, page, pageSize);
}

export async function getIssue(issueIdValue: string, actor: InventoryActor) {
  await requireInventoryIndexes();
  const issueId = readObjectId(issueIdValue, 'Phiếu xuất');
  const issue = await InventoryIssue.findById(issueId).exec();
  if (!issue) throw inventoryNotFound('Không tìm thấy phiếu xuất.');
  if (
    actor.role === 'STAFF' &&
    !(issue.status === 'POSTED' || (issue.status === 'DRAFT' && issue.createdBy.equals(actor.id)))
  ) {
    throw inventoryForbidden('Bạn chỉ được xem phiếu nháp do mình tạo và các phiếu đã ghi sổ.');
  }
  return issueVoucherDto(issue);
}

export async function createIssue(value: unknown, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const lines = readIssueLines(input.lines);
  const variants = await resolveSkuSnapshots(lines.map((line) => line.variantId));
  const issueCode = `ISS-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const [issue] = await InventoryIssue.create([
    {
      issueCode,
      status: 'DRAFT',
      issuedAt: readDate(input.issuedAt, 'Ngày xuất'),
      createdBy: actor.id,
      note: readOptionalText(input.note, 'Ghi chú', 1000),
      lines: lines.map((line) => ({
        variantId: line.variantId,
        skuSnapshot: variants.get(String(line.variantId))!.sku,
        quantity: line.quantity,
        note: line.note,
      })),
    },
  ]);
  return issueVoucherDto(issue);
}

export async function updateIssue(issueIdValue: string, value: unknown, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  const issueId = readObjectId(issueIdValue, 'Phiếu xuất');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const expectedVersion = readDraftVersion(input.version);
  const lines = readIssueLines(input.lines);
  const variants = await resolveSkuSnapshots(lines.map((line) => line.variantId));
  let updated: InstanceType<typeof InventoryIssue> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const issue = await InventoryIssue.findById(issueId).session(session).exec();
    if (!issue) throw inventoryNotFound('Không tìm thấy phiếu xuất.');
    assertDraftAccess(issue, actor, true);
    if (issue.status !== 'DRAFT') throw inventoryConflict('Chỉ được sửa phiếu xuất còn là bản nháp.');
    if (issue.__v !== expectedVersion)
      throw inventoryConflict('Phiếu xuất đã được cập nhật. Tải lại phiếu rồi thử lại.');
    issue.lines = lines.map((line) => ({
      variantId: line.variantId,
      skuSnapshot: variants.get(String(line.variantId))!.sku,
      quantity: line.quantity,
      note: line.note,
    })) as typeof issue.lines;
    if (input.note !== undefined) issue.note = readOptionalText(input.note, 'Ghi chú', 1000);
    if (input.issuedAt !== undefined) issue.issuedAt = readDate(input.issuedAt, 'Ngày xuất');
    issue.increment();
    await issue.save({ session });
    updated = issue;
  });
  if (!updated) throw inventoryUnavailable();
  return issueVoucherDto(updated);
}

export async function cancelIssue(
  issueIdValue: string,
  actor: InventoryActor,
  reasonValue?: unknown,
  versionValue?: unknown,
) {
  requireInventoryTransactions();
  assertActor(actor);
  const issueId = readObjectId(issueIdValue, 'Phiếu xuất');
  let cancelled: InstanceType<typeof InventoryIssue> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const issue = await InventoryIssue.findById(issueId).session(session).exec();
    if (!issue) throw inventoryNotFound('Không tìm thấy phiếu xuất.');
    assertDraftAccess(issue, actor, true);
    if (issue.status !== 'DRAFT') throw inventoryConflict('Chỉ được hủy phiếu xuất còn là bản nháp.');
    if (issue.__v !== readDraftVersion(versionValue))
      throw inventoryConflict('Phiếu xuất đã được cập nhật. Tải lại phiếu rồi thử lại.');
    issue.status = 'CANCELLED';
    issue.cancelledBy = actor.id;
    issue.cancelledAt = new Date();
    issue.cancelReason = readOptionalText(reasonValue, 'Lý do hủy', 500) || null;
    issue.increment();
    await issue.save({ session });
    cancelled = issue;
  });
  if (!cancelled) throw inventoryUnavailable();
  return issueVoucherDto(cancelled);
}

export async function postIssue(issueIdValue: string, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  const issueId = readObjectId(issueIdValue, 'Phiếu xuất');
  try {
    let posted: InstanceType<typeof InventoryIssue> | undefined;
    await mongoose.connection.transaction(async (session) => {
      await assertActorCurrent(actor, session);
      const issue = await InventoryIssue.findById(issueId).session(session).exec();
      if (!issue) throw inventoryNotFound('Không tìm thấy phiếu xuất.');
      assertDraftAccess(issue, actor, false);
      if (issue.status === 'POSTED') {
        posted = issue;
        return;
      }
      if (issue.status !== 'DRAFT') throw inventoryConflict('Không thể ghi sổ phiếu xuất đã hủy.');

      for (const line of issue.lines) {
        const balance = await InventoryBalance.findOne({ variantId: line.variantId }).session(session).exec();
        if (!balance) throw inventoryConflict(`Chưa có số dư kho cho SKU ${line.skuSnapshot}.`);
        assertOrdinaryMovementInitialized(balance.openingStatus);
        const available = assertBalanceInvariant(balance.onHand, balance.reserved);
        if (available < line.quantity)
          throw inventoryConflict(`SKU ${line.skuSnapshot} không còn đủ lượng có thể xuất.`);
        const onHandAfter = balance.onHand - line.quantity;
        assertBalanceInvariant(onHandAfter, balance.reserved);
        const updated = await InventoryBalance.updateOne(
          {
            _id: balance._id,
            openingStatus: 'OPENING_RECORDED',
            onHand: balance.onHand,
            reserved: balance.reserved,
          },
          { $inc: { onHand: -line.quantity } },
          { session },
        ).exec();
        if (updated.modifiedCount !== 1)
          throw inventoryConflict(
            `Lượng có thể xuất của SKU ${line.skuSnapshot} đã thay đổi. Tải lại rồi thử lại.`,
          );
        if (costStockTransitionStaged()) {
          const allocated = await recordCostForStockChange(
            {
              variantId: line.variantId,
              sourceKey: `issue:${issue._id}:${line._id}`,
              sourceType: 'ISSUE',
              sourceId: issue._id,
              sourceLineId: line._id,
              eventKind: 'ISSUE',
              beforeOnHand: balance.onHand,
              afterOnHand: onHandAfter,
              change: 'ISSUE',
              actorId: actor.id,
              reason: line.note || issue.note,
            },
            session,
          );
          await IssuedLineCostSnapshot.create(
            [
              {
                issueId: issue._id,
                issueLineId: line._id,
                variantId: line.variantId,
                quantity: line.quantity,
                allocatedCostVnd: allocated.issuedCostVnd,
                costState: allocated.issuedCostVnd === null ? 'INCOMPLETE' : 'KNOWN',
                costSource: allocated.costSource,
              },
            ],
            { session },
          );
        }
        await InventoryMovement.create(
          [
            {
              operationKey: `${issue._id}:${line._id}`,
              variantId: line.variantId,
              skuSnapshot: line.skuSnapshot,
              kind: 'ISSUE',
              deltaOnHand: -line.quantity,
              deltaReserved: 0n,
              onHandAfter,
              reservedAfter: balance.reserved,
              referenceType: 'ISSUE',
              referenceId: issue._id,
              referenceLineId: line._id,
              actorId: actor.id,
              reason: line.note || issue.note || null,
            },
          ],
          { session, ordered: true },
        );
      }

      issue.status = 'POSTED';
      issue.postedBy = actor.id;
      issue.postedAt = new Date();
      issue.increment();
      await issue.save({ session });
      posted = issue;
    });
    if (!posted) throw inventoryUnavailable();
    return issueVoucherDto(posted);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      const alreadyPosted = await InventoryIssue.findOne({ _id: issueId, status: 'POSTED' }).exec();
      if (alreadyPosted) return issueVoucherDto(alreadyPosted);
    }
    throw error;
  }
}

function adjustmentDto(adjustment: InstanceType<typeof InventoryAdjustment>) {
  return {
    id: String(adjustment._id),
    version: adjustment.__v,
    adjustmentCode: adjustment.adjustmentCode,
    kind: adjustment.kind,
    status: adjustment.status,
    reason: adjustment.reason,
    sourceVoucherId: adjustment.sourceVoucherId ? String(adjustment.sourceVoucherId) : null,
    sourceLineId: adjustment.sourceLineId ? String(adjustment.sourceLineId) : null,
    createdBy: String(adjustment.createdBy),
    postedBy: adjustment.postedBy ? String(adjustment.postedBy) : null,
    postedAt: adjustment.postedAt?.toISOString() ?? null,
    cancelledBy: adjustment.cancelledBy ? String(adjustment.cancelledBy) : null,
    cancelledAt: adjustment.cancelledAt?.toISOString() ?? null,
    cancelReason: adjustment.cancelReason,
    lines: adjustment.lines.map((line) => ({
      id: String(line._id),
      variantId: String(line.variantId),
      skuSnapshot: line.skuSnapshot,
      quantity: line.quantity.toString(),
      direction: line.direction,
      physicalGoodsConfirmed: line.physicalGoodsConfirmed,
    })),
    createdAt: adjustment.createdAt.toISOString(),
    updatedAt: adjustment.updatedAt.toISOString(),
  };
}

interface AdjustmentLineInput {
  variantId: Types.ObjectId;
  quantity: bigint;
  direction: 'INCREASE' | 'DECREASE';
  physicalGoodsConfirmed: boolean;
}

function readAdjustmentLines(value: unknown): AdjustmentLineInput[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LINES) {
    throw inventoryInvalid('Phiếu điều chỉnh phải có từ 1 đến 500 dòng SKU.');
  }
  return value.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line))
      throw inventoryInvalid(`Dòng ${index + 1} không hợp lệ.`);
    const input = line as Record<string, unknown>;
    if (input.direction !== 'INCREASE' && input.direction !== 'DECREASE')
      throw inventoryInvalid(`Hướng điều chỉnh dòng ${index + 1} không hợp lệ.`);
    if (input.physicalGoodsConfirmed !== undefined && typeof input.physicalGoodsConfirmed !== 'boolean') {
      throw inventoryInvalid('Xác nhận hàng vật lý phải là true hoặc false.');
    }
    return {
      variantId: readObjectId(input.variantId, `SKU dòng ${index + 1}`),
      quantity: parseInventoryQuantity(input.quantity, { allowZero: false }),
      direction: input.direction,
      physicalGoodsConfirmed: input.physicalGoodsConfirmed === true,
    };
  });
}

function readAdjustmentKind(value: unknown): 'COUNT_ADJUSTMENT' | 'REVERSAL' {
  if (value !== 'COUNT_ADJUSTMENT' && value !== 'REVERSAL')
    throw inventoryInvalid('Loại phiếu điều chỉnh không hợp lệ.');
  return value;
}

async function resolveAdjustmentLineSnapshots(lines: AdjustmentLineInput[]) {
  const variants = await resolveSkuSnapshots(lines.map((line) => line.variantId));
  return lines.map((line) => ({
    variantId: line.variantId,
    skuSnapshot: variants.get(String(line.variantId))!.sku,
    quantity: line.quantity,
    direction: line.direction,
    physicalGoodsConfirmed: line.physicalGoodsConfirmed,
  }));
}

interface ReversalCostPlan {
  change: 'ISSUE' | 'UNKNOWN_RECEIPT' | 'ORIGINAL_COST_RETURN';
  incomingCostVnd?: bigint | null;
  reversesSourceType: string;
  reversesSourceId: Types.ObjectId;
  reversesSourceLineId: Types.ObjectId;
}

function costEventIsAfter(
  event: { effectiveAt: Date; _id: unknown },
  source: { effectiveAt: Date; _id: unknown },
): boolean {
  const byTime = event.effectiveAt.getTime() - source.effectiveAt.getTime();
  return byTime > 0 || (byTime === 0 && String(event._id) > String(source._id));
}

async function findPostedSourceMovement(
  voucherId: Types.ObjectId,
  lineId: Types.ObjectId,
  session?: mongoose.ClientSession,
) {
  let movementQuery = InventoryMovement.findOne({ referenceId: voucherId, referenceLineId: lineId });
  if (session) movementQuery = movementQuery.session(session);
  const movement = await movementQuery.exec();
  if (!movement) throw inventoryConflict('Phiếu đảo phải tham chiếu đúng một dòng đã ghi sổ.');
  if (movement.referenceType === 'ORDER_ISSUE') {
    throw new InventoryError(
      409,
      'COST_DEPENDENCY_CONFLICT',
      'Dòng xuất đã gắn đơn hàng; cần chứng từ bù được duyệt trước khi đảo.',
    );
  }
  let posted: boolean;
  if (movement.referenceType === 'OPENING_BALANCE' || movement.referenceType === 'RECEIPT') {
    let query = InventoryReceipt.exists({ _id: voucherId, status: 'POSTED' });
    if (session) query = query.session(session);
    posted = (await query) !== null;
  } else if (movement.referenceType === 'ISSUE') {
    let query = InventoryIssue.exists({ _id: voucherId, status: 'POSTED' });
    if (session) query = query.session(session);
    posted = (await query) !== null;
  } else {
    let query = InventoryAdjustment.exists({ _id: voucherId, status: 'POSTED' });
    if (session) query = query.session(session);
    posted = (await query) !== null;
  }
  if (!posted) throw inventoryConflict('Chứng từ nguồn chưa được ghi sổ.');
  return movement;
}

/**
 * A reversal is safe only when its own source cost event exists and no later
 * event consumed that line. Reversing an uncatalogued source while the SKU has
 * a cost ledger would invent a cost direction, so it fails closed.
 */
async function planReversalCost(
  sourceVoucherId: Types.ObjectId,
  sourceLineId: Types.ObjectId,
  sourceType: string,
  line: AdjustmentLineInput,
  session?: mongoose.ClientSession,
): Promise<ReversalCostPlan> {
  const identity = {
    reversesSourceType: sourceType,
    reversesSourceId: sourceVoucherId,
    reversesSourceLineId: sourceLineId,
  };
  const sourceEventQuery = InventoryCostEvent.findOne({ sourceId: sourceVoucherId, sourceLineId });
  const sourceEvent = await (session ? sourceEventQuery.session(session) : sourceEventQuery).exec();
  const variantEvents = await (
    session
      ? InventoryCostEvent.find({ variantId: line.variantId }).session(session)
      : InventoryCostEvent.find({ variantId: line.variantId })
  ).exec();
  if (!sourceEvent) {
    if (variantEvents.length > 0) {
      throw new InventoryError(
        409,
        'COST_DEPENDENCY_CONFLICT',
        'Chứng từ nguồn không có sự kiện giá vốn riêng; không thể đảo an toàn khi SKU đã có phát sinh giá vốn.',
      );
    }
    return { change: line.direction === 'INCREASE' ? 'UNKNOWN_RECEIPT' : 'ISSUE', ...identity };
  }
  const downstream = variantEvents.some(
    (event) =>
      !event._id.equals(sourceEvent._id) &&
      (costEventIsAfter(event, sourceEvent) ||
        (event.reversesSourceId?.equals(sourceVoucherId) === true &&
          event.reversesSourceLineId?.equals(sourceLineId) === true)),
  );
  if (downstream) {
    throw new InventoryError(
      409,
      'COST_DEPENDENCY_CONFLICT',
      'Dòng nguồn đã có giao dịch phụ thuộc; cần chứng từ bù được duyệt trước khi đảo.',
    );
  }
  if (sourceEvent.sourceType === 'ISSUE' && line.direction === 'INCREASE') {
    const snapshotQuery = IssuedLineCostSnapshot.findOne({
      issueId: sourceVoucherId,
      issueLineId: sourceLineId,
    });
    const snapshot = await (session ? snapshotQuery.session(session) : snapshotQuery).exec();
    if (snapshot?.costState === 'KNOWN' && typeof snapshot.allocatedCostVnd === 'bigint') {
      return { change: 'ORIGINAL_COST_RETURN', incomingCostVnd: snapshot.allocatedCostVnd, ...identity };
    }
    return { change: 'UNKNOWN_RECEIPT', ...identity };
  }
  return { change: line.direction === 'INCREASE' ? 'UNKNOWN_RECEIPT' : 'ISSUE', ...identity };
}

async function assertNotOrderBoundIssue(
  sourceVoucherId: Types.ObjectId,
  sourceLineId: Types.ObjectId,
  session?: mongoose.ClientSession,
) {
  const issueQuery = InventoryIssue.findOne({ _id: sourceVoucherId }).select('orderId lines');
  const issue = await (session ? issueQuery.session(session) : issueQuery).exec();
  if (!issue?.orderId) return;
  const line = issue.lines.find((item) => item._id.equals(sourceLineId));
  if (!line?.orderItemId) return;
  throw new InventoryError(
    409,
    'COST_DEPENDENCY_CONFLICT',
    'Dòng xuất đã gắn đơn hàng; cần chứng từ bù được duyệt trước khi đảo.',
  );
}

async function validateReversalDraft(
  input: {
    sourceVoucherId: Types.ObjectId | null;
    sourceLineId: Types.ObjectId | null;
    lines: AdjustmentLineInput[];
  },
  session?: mongoose.ClientSession,
): Promise<ReversalCostPlan> {
  if (!input.sourceVoucherId || !input.sourceLineId || input.lines.length !== 1) {
    throw inventoryInvalid('Phiếu đảo phải tham chiếu đúng một dòng nguồn.');
  }
  await assertNotOrderBoundIssue(input.sourceVoucherId, input.sourceLineId, session);
  const source = await findPostedSourceMovement(input.sourceVoucherId, input.sourceLineId, session);
  const line = input.lines[0]!;
  if (!source.deltaOnHand) throw inventoryInvalid('Không thể đảo một dòng nguồn không làm thay đổi tồn.');
  const quantity = source.deltaOnHand < 0n ? -source.deltaOnHand : source.deltaOnHand;
  const direction = source.deltaOnHand > 0n ? 'DECREASE' : 'INCREASE';
  if (
    !line.variantId.equals(source.variantId) ||
    line.quantity !== quantity ||
    line.direction !== direction
  ) {
    throw inventoryInvalid('Dòng đảo phải là nghịch đảo đầy đủ của đúng SKU và dòng nguồn.');
  }
  if (source.kind === 'ISSUE' && line.physicalGoodsConfirmed !== true) {
    throw inventoryConflict('ADMIN phải xác nhận hàng xuất đã thực sự có lại trong kho trước khi đảo.');
  }
  return planReversalCost(input.sourceVoucherId, input.sourceLineId, source.referenceType, line, session);
}

export async function listAdjustments(query: Record<string, unknown> = {}) {
  await requireInventoryIndexes();
  const requestedPage = readPage(query.page);
  const pageSize = readLimit(query.limit);
  const filter: Record<string, unknown> = {};
  if (query.status !== undefined && query.status !== '') {
    if (!['DRAFT', 'POSTED', 'CANCELLED'].includes(String(query.status)))
      throw inventoryInvalid('Trạng thái điều chỉnh không hợp lệ.');
    filter.status = query.status;
  }
  if (query.kind !== undefined && query.kind !== '') filter.kind = readAdjustmentKind(query.kind);
  const search = readSearch(query.q, 'Từ khóa');
  if (search) {
    const variants = await Variant.find({ sku: search }).select('_id').exec();
    filter.$or = [
      { adjustmentCode: search },
      { 'lines.skuSnapshot': search },
      { 'lines.variantId': { $in: variants.map((variant) => variant._id) } },
    ];
  }
  const createdAt = parseDateRange(query.from, query.to, inventoryInvalid);
  if (createdAt) filter.createdAt = createdAt;
  const totalItems = await InventoryAdjustment.countDocuments(filter);
  const page = clampPage(requestedPage, totalItems, pageSize);
  const adjustments = await InventoryAdjustment.find(filter)
    .sort({ updatedAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .exec();
  return pageResult(adjustments.map(adjustmentDto), totalItems, page, pageSize);
}

export async function getAdjustment(adjustmentIdValue: string) {
  await requireInventoryIndexes();
  const adjustmentId = readObjectId(adjustmentIdValue, 'Phiếu điều chỉnh');
  const adjustment = await InventoryAdjustment.findById(adjustmentId).exec();
  if (!adjustment) throw inventoryNotFound('Không tìm thấy phiếu điều chỉnh.');
  return adjustmentDto(adjustment);
}

export async function createAdjustment(value: unknown, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  if (actor.role !== 'ADMIN') throw inventoryForbidden();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const kind = readAdjustmentKind(input.kind);
  const reason = readOptionalText(input.reason, 'Lý do điều chỉnh', 1000);
  if (!reason) throw inventoryInvalid('Cần nêu lý do điều chỉnh.');
  const lines = readAdjustmentLines(input.lines);
  const sourceVoucherId =
    input.sourceVoucherId === undefined || input.sourceVoucherId === null
      ? null
      : readObjectId(input.sourceVoucherId, 'Phiếu nguồn');
  const sourceLineId =
    input.sourceLineId === undefined || input.sourceLineId === null
      ? null
      : readObjectId(input.sourceLineId, 'Dòng nguồn');
  if (kind === 'REVERSAL') await validateReversalDraft({ sourceVoucherId, sourceLineId, lines });
  else if (sourceVoucherId || sourceLineId)
    throw inventoryInvalid('Phiếu kiểm kê không nhận tham chiếu phiếu đảo.');
  const lineSnapshots = await resolveAdjustmentLineSnapshots(lines);
  const [adjustment] = await InventoryAdjustment.create([
    {
      adjustmentCode: `ADJ-${Date.now()}-${randomBytes(4).toString('hex')}`,
      kind,
      status: 'DRAFT',
      reason,
      sourceVoucherId,
      sourceLineId,
      createdBy: actor.id,
      lines: lineSnapshots,
    },
  ]);
  return adjustmentDto(adjustment);
}

export async function updateAdjustment(adjustmentIdValue: string, value: unknown, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  if (actor.role !== 'ADMIN') throw inventoryForbidden();
  const adjustmentId = readObjectId(adjustmentIdValue, 'Phiếu điều chỉnh');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const requestedLines = input.lines === undefined ? undefined : readAdjustmentLines(input.lines);
  const requestedSnapshots = requestedLines
    ? await resolveAdjustmentLineSnapshots(requestedLines)
    : undefined;
  let updated: InstanceType<typeof InventoryAdjustment> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const adjustment = await InventoryAdjustment.findById(adjustmentId).session(session).exec();
    if (!adjustment) throw inventoryNotFound('Không tìm thấy phiếu điều chỉnh.');
    if (adjustment.status !== 'DRAFT')
      throw inventoryConflict('Chỉ được sửa phiếu điều chỉnh còn là bản nháp.');
    if (adjustment.__v !== readDraftVersion(input.version))
      throw inventoryConflict('Phiếu điều chỉnh đã được cập nhật. Tải lại phiếu rồi thử lại.');
    const kind = input.kind === undefined ? adjustment.kind : readAdjustmentKind(input.kind);
    const reason =
      input.reason === undefined
        ? adjustment.reason
        : readOptionalText(input.reason, 'Lý do điều chỉnh', 1000);
    if (!reason) throw inventoryInvalid('Cần nêu lý do điều chỉnh.');
    const lines =
      requestedLines ??
      adjustment.lines.map((line) => ({
        variantId: line.variantId,
        quantity: line.quantity,
        direction: line.direction,
        physicalGoodsConfirmed: line.physicalGoodsConfirmed,
      }));
    const sourceVoucherId =
      input.sourceVoucherId === undefined
        ? (adjustment.sourceVoucherId ?? null)
        : input.sourceVoucherId
          ? readObjectId(input.sourceVoucherId, 'Phiếu nguồn')
          : null;
    const sourceLineId =
      input.sourceLineId === undefined
        ? (adjustment.sourceLineId ?? null)
        : input.sourceLineId
          ? readObjectId(input.sourceLineId, 'Dòng nguồn')
          : null;
    if (kind === 'REVERSAL') await validateReversalDraft({ sourceVoucherId, sourceLineId, lines }, session);
    else if (sourceVoucherId || sourceLineId)
      throw inventoryInvalid('Phiếu kiểm kê không nhận tham chiếu phiếu đảo.');
    adjustment.kind = kind;
    adjustment.reason = reason;
    adjustment.sourceVoucherId = sourceVoucherId;
    adjustment.sourceLineId = sourceLineId;
    if (requestedSnapshots) adjustment.lines = requestedSnapshots as typeof adjustment.lines;
    adjustment.increment();
    await adjustment.save({ session });
    updated = adjustment;
  });
  if (!updated) throw inventoryUnavailable();
  return adjustmentDto(updated);
}

export async function cancelAdjustment(
  adjustmentIdValue: string,
  actor: InventoryActor,
  reasonValue?: unknown,
  versionValue?: unknown,
) {
  requireInventoryTransactions();
  assertActor(actor);
  if (actor.role !== 'ADMIN') throw inventoryForbidden();
  const adjustmentId = readObjectId(adjustmentIdValue, 'Phiếu điều chỉnh');
  let cancelled: InstanceType<typeof InventoryAdjustment> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const adjustment = await InventoryAdjustment.findById(adjustmentId).session(session).exec();
    if (!adjustment) throw inventoryNotFound('Không tìm thấy phiếu điều chỉnh.');
    if (adjustment.status !== 'DRAFT')
      throw inventoryConflict('Chỉ được hủy phiếu điều chỉnh còn là bản nháp.');
    if (adjustment.__v !== readDraftVersion(versionValue))
      throw inventoryConflict('Phiếu điều chỉnh đã được cập nhật. Tải lại phiếu rồi thử lại.');
    adjustment.status = 'CANCELLED';
    adjustment.cancelledBy = actor.id;
    adjustment.cancelledAt = new Date();
    adjustment.cancelReason = readOptionalText(reasonValue, 'Lý do hủy', 500) || null;
    adjustment.increment();
    await adjustment.save({ session });
    cancelled = adjustment;
  });
  if (!cancelled) throw inventoryUnavailable();
  return adjustmentDto(cancelled);
}

export async function postAdjustment(adjustmentIdValue: string, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  if (actor.role !== 'ADMIN') throw inventoryForbidden();
  const adjustmentId = readObjectId(adjustmentIdValue, 'Phiếu điều chỉnh');
  try {
    let posted: InstanceType<typeof InventoryAdjustment> | undefined;
    await mongoose.connection.transaction(async (session) => {
      await assertActorCurrent(actor, session);
      const adjustment = await InventoryAdjustment.findById(adjustmentId).session(session).exec();
      if (!adjustment) throw inventoryNotFound('Không tìm thấy phiếu điều chỉnh.');
      if (adjustment.status === 'POSTED') {
        posted = adjustment;
        return;
      }
      if (adjustment.status !== 'DRAFT') throw inventoryConflict('Không thể ghi sổ phiếu điều chỉnh đã hủy.');
      let reversalPlan: ReversalCostPlan | null = null;
      if (adjustment.kind === 'REVERSAL') {
        if (!adjustment.sourceVoucherId || !adjustment.sourceLineId || adjustment.lines.length !== 1)
          throw inventoryInvalid('Phiếu đảo phải tham chiếu đúng một dòng nguồn.');
        const duplicate = await InventoryAdjustment.exists({
          _id: { $ne: adjustment._id },
          kind: 'REVERSAL',
          status: 'POSTED',
          sourceVoucherId: adjustment.sourceVoucherId,
          sourceLineId: adjustment.sourceLineId,
        }).session(session);
        if (duplicate) throw inventoryConflict('Dòng nguồn này đã được đảo.');
        reversalPlan = await validateReversalDraft(
          {
            sourceVoucherId: adjustment.sourceVoucherId,
            sourceLineId: adjustment.sourceLineId,
            lines: adjustment.lines.map((line) => ({
              variantId: line.variantId,
              quantity: line.quantity,
              direction: line.direction,
              physicalGoodsConfirmed: line.physicalGoodsConfirmed,
            })),
          },
          session,
        );
      } else if (
        adjustment.lines.some((line) => line.physicalGoodsConfirmed !== true) &&
        costStockTransitionStaged()
      ) {
        throw inventoryConflict('Phiếu kiểm kê cần xác nhận đã kiểm đếm hàng thực tế từng dòng.');
      }

      for (const line of adjustment.lines) {
        const balance = await InventoryBalance.findOne({ variantId: line.variantId }).session(session).exec();
        if (!balance) throw inventoryConflict(`Chưa có số dư kho cho SKU ${line.skuSnapshot}.`);
        assertOrdinaryMovementInitialized(balance.openingStatus);
        const deltaOnHand = line.direction === 'INCREASE' ? line.quantity : -line.quantity;
        if (deltaOnHand < 0n && assertBalanceInvariant(balance.onHand, balance.reserved) < line.quantity) {
          throw inventoryConflict(`Không đủ lượng có thể bán để giảm tồn SKU ${line.skuSnapshot}.`);
        }
        const onHandAfter = balance.onHand + deltaOnHand;
        assertBalanceInvariant(onHandAfter, balance.reserved);
        const updated = await InventoryBalance.updateOne(
          {
            _id: balance._id,
            openingStatus: 'OPENING_RECORDED',
            onHand: balance.onHand,
            reserved: balance.reserved,
          },
          { $inc: { onHand: deltaOnHand } },
          { session },
        ).exec();
        if (updated.modifiedCount !== 1)
          throw inventoryConflict(`Số dư SKU ${line.skuSnapshot} đã thay đổi. Tải lại rồi thử lại.`);
        if (costStockTransitionStaged()) {
          await recordCostForStockChange(
            {
              variantId: line.variantId,
              sourceKey: `adjustment:${adjustment._id}:${line._id}`,
              sourceType: adjustment.kind,
              sourceId: adjustment._id,
              sourceLineId: line._id,
              eventKind: adjustment.kind,
              beforeOnHand: balance.onHand,
              afterOnHand: onHandAfter,
              change: reversalPlan?.change ?? (deltaOnHand < 0n ? 'ISSUE' : 'UNKNOWN_RECEIPT'),
              incomingCostVnd: reversalPlan?.incomingCostVnd,
              reversesSourceType: reversalPlan?.reversesSourceType ?? null,
              reversesSourceId: reversalPlan?.reversesSourceId ?? null,
              reversesSourceLineId: reversalPlan?.reversesSourceLineId ?? null,
              actorId: actor.id,
              reason: adjustment.reason,
            },
            session,
          );
        }
        await InventoryMovement.create(
          [
            {
              operationKey: `${adjustment._id}:${line._id}`,
              variantId: line.variantId,
              skuSnapshot: line.skuSnapshot,
              kind: adjustment.kind === 'REVERSAL' ? 'REVERSAL' : 'ADJUSTMENT',
              deltaOnHand,
              deltaReserved: 0n,
              onHandAfter,
              reservedAfter: balance.reserved,
              referenceType: adjustment.kind === 'REVERSAL' ? 'REVERSAL' : 'ADJUSTMENT',
              referenceId: adjustment._id,
              referenceLineId: line._id,
              actorId: actor.id,
              reason: adjustment.reason,
            },
          ],
          { session, ordered: true },
        );
      }

      adjustment.status = 'POSTED';
      adjustment.postedBy = actor.id;
      adjustment.postedAt = new Date();
      adjustment.increment();
      await adjustment.save({ session });
      posted = adjustment;
    });
    if (!posted) throw inventoryUnavailable();
    return adjustmentDto(posted);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      const alreadyPosted = await InventoryAdjustment.findOne({ _id: adjustmentId, status: 'POSTED' }).exec();
      if (alreadyPosted) return adjustmentDto(alreadyPosted);
    }
    throw error;
  }
}

export async function listOpeningBalances(query: Record<string, unknown> = {}) {
  await requireInventoryIndexes();
  const requestedPage = readPage(query.page);
  const pageSize = readLimit(query.limit);
  const filter: Record<string, unknown> = { kind: 'OPENING_BALANCE' };
  if (query.status !== undefined) {
    if (!['DRAFT', 'POSTED', 'CANCELLED'].includes(String(query.status)))
      throw inventoryInvalid('Trạng thái phiếu không hợp lệ.');
    filter.status = query.status;
  }
  const search = readSearch(query.q);
  if (search) filter.$or = [{ receiptCode: search }, { 'lines.skuSnapshot': search }];
  const receivedAt = parseDateRange(query.from, query.to, inventoryInvalid);
  if (receivedAt) filter.receivedAt = receivedAt;
  const totalItems = await InventoryReceipt.countDocuments(filter);
  const page = clampPage(requestedPage, totalItems, pageSize);
  const vouchers = await InventoryReceipt.find(filter)
    .sort({ receivedAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .exec();
  return pageResult(vouchers.map(openingVoucherDto), totalItems, page, pageSize);
}

export async function getOpeningBalance(voucherIdValue: string) {
  await requireInventoryIndexes();
  const voucherId = readObjectId(voucherIdValue, 'Phiếu tồn đầu kỳ');
  const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'OPENING_BALANCE' }).exec();
  if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu tồn đầu kỳ.');
  return openingVoucherDto(voucher);
}

export async function createOpeningBalance(value: unknown, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const lines = readOpeningLines(input.lines);
  const variants = await resolveSkuSnapshots(lines.map((line) => line.variantId));
  const note = readOptionalText(input.note, 'Ghi chú', 1000);
  const receivedAt = readDate(input.receivedAt, 'Ngày kiểm kê');
  const receiptCode = `OPEN-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const [voucher] = await InventoryReceipt.create([
    {
      receiptCode,
      kind: 'OPENING_BALANCE',
      status: 'DRAFT',
      receivedAt,
      createdBy: actor.id,
      note,
      lines: lines.map((line) => ({
        variantId: line.variantId,
        skuSnapshot: variants.get(String(line.variantId))!.sku,
        quantity: line.quantity,
        countSource: line.countSource,
        note: line.note,
      })),
    },
  ]);
  return openingVoucherDto(voucher);
}

export async function updateOpeningBalance(voucherIdValue: string, value: unknown, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  if (actor.role !== 'ADMIN') throw inventoryForbidden();
  const voucherId = readObjectId(voucherIdValue, 'Phiếu tồn đầu kỳ');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inventoryInvalid();
  const input = value as Record<string, unknown>;
  const expectedVersion = readDraftVersion(input.version);
  const lines = readOpeningLines(input.lines);
  const variants = await resolveSkuSnapshots(lines.map((line) => line.variantId));
  let updated: InstanceType<typeof InventoryReceipt> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'OPENING_BALANCE' })
      .session(session)
      .exec();
    if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu tồn đầu kỳ.');
    if (voucher.status !== 'DRAFT') throw inventoryConflict('Chỉ được sửa phiếu tồn đầu kỳ còn là bản nháp.');
    if (voucher.__v !== expectedVersion)
      throw inventoryConflict('Phiếu tồn đầu kỳ đã được cập nhật. Tải lại phiếu rồi thử lại.');
    voucher.lines = lines.map((line) => ({
      variantId: line.variantId,
      skuSnapshot: variants.get(String(line.variantId))!.sku,
      quantity: line.quantity,
      countSource: line.countSource,
      note: line.note,
    })) as typeof voucher.lines;
    if (input.note !== undefined) voucher.note = readOptionalText(input.note, 'Ghi chú', 1000);
    if (input.receivedAt !== undefined) voucher.receivedAt = readDate(input.receivedAt, 'Ngày kiểm kê');
    voucher.increment();
    await voucher.save({ session });
    updated = voucher;
  });
  if (!updated) throw inventoryUnavailable();
  return openingVoucherDto(updated);
}

export async function cancelOpeningBalance(
  voucherIdValue: string,
  actor: InventoryActor,
  reasonValue?: unknown,
  versionValue?: unknown,
) {
  requireInventoryTransactions();
  assertActor(actor);
  if (actor.role !== 'ADMIN') throw inventoryForbidden();
  const voucherId = readObjectId(voucherIdValue, 'Phiếu tồn đầu kỳ');
  let cancelled: InstanceType<typeof InventoryReceipt> | undefined;
  await mongoose.connection.transaction(async (session) => {
    await assertActorCurrent(actor, session);
    const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'OPENING_BALANCE' })
      .session(session)
      .exec();
    if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu tồn đầu kỳ.');
    if (voucher.status !== 'DRAFT') throw inventoryConflict('Chỉ được hủy phiếu tồn đầu kỳ còn là bản nháp.');
    if (voucher.__v !== readDraftVersion(versionValue))
      throw inventoryConflict('Phiếu tồn đầu kỳ đã được cập nhật. Tải lại phiếu rồi thử lại.');
    voucher.status = 'CANCELLED';
    voucher.cancelledBy = actor.id;
    voucher.cancelledAt = new Date();
    voucher.cancelReason = readOptionalText(reasonValue, 'Lý do hủy', 500) || null;
    voucher.increment();
    await voucher.save({ session });
    cancelled = voucher;
  });
  if (!cancelled) throw inventoryUnavailable();
  return openingVoucherDto(cancelled);
}

export async function postOpeningBalance(voucherIdValue: string, actor: InventoryActor) {
  requireInventoryTransactions();
  assertActor(actor);
  if (actor.role !== 'ADMIN') throw inventoryForbidden();
  const voucherId = readObjectId(voucherIdValue, 'Phiếu tồn đầu kỳ');
  try {
    let posted: InstanceType<typeof InventoryReceipt> | undefined;
    await mongoose.connection.transaction(async (session) => {
      await assertActorCurrent(actor, session);
      const voucher = await InventoryReceipt.findOne({ _id: voucherId, kind: 'OPENING_BALANCE' })
        .session(session)
        .exec();
      if (!voucher) throw inventoryNotFound('Không tìm thấy phiếu tồn đầu kỳ.');
      if (voucher.status === 'POSTED') {
        posted = voucher;
        return;
      }
      if (voucher.status !== 'DRAFT') throw inventoryConflict('Không thể ghi sổ phiếu tồn đầu kỳ đã hủy.');

      const variantIds = voucher.lines.map((line) => line.variantId);
      const balances = await InventoryBalance.find({ variantId: { $in: variantIds } })
        .session(session)
        .exec();
      const balanceByVariant = new Map(balances.map((balance) => [String(balance.variantId), balance]));
      const priorMovements = await InventoryMovement.find({ variantId: { $in: variantIds } })
        .session(session)
        .select('variantId')
        .exec();
      const movedVariants = new Set(priorMovements.map((movement) => String(movement.variantId)));

      for (const line of voucher.lines) {
        const key = String(line.variantId);
        const balance = balanceByVariant.get(key);
        if (!balance || balance.openingStatus !== 'OPENING_PENDING' || movedVariants.has(key)) {
          throw inventoryConflict(
            `Không thể ghi tồn đầu kỳ cho SKU ${line.skuSnapshot}; SKU đã được khởi tạo hoặc có phát sinh.`,
          );
        }
        const updated = await InventoryBalance.updateOne(
          { _id: balance._id, openingStatus: 'OPENING_PENDING', onHand: 0n, reserved: 0n },
          { $set: { onHand: line.quantity, reserved: 0n, openingStatus: 'OPENING_RECORDED' } },
          { session },
        ).exec();
        if (updated.modifiedCount !== 1)
          throw inventoryConflict(`Số dư SKU ${line.skuSnapshot} đã thay đổi. Tải lại rồi thử lại.`);
        if (costStockTransitionStaged() && line.quantity > 0n) {
          await recordCostForStockChange(
            {
              variantId: line.variantId,
              sourceKey: `opening:${voucher._id}:${line._id}`,
              sourceType: 'OPENING_BALANCE',
              sourceId: voucher._id,
              sourceLineId: line._id,
              eventKind: 'OPENING_BALANCE',
              beforeOnHand: 0n,
              afterOnHand: line.quantity,
              change: 'UNKNOWN_RECEIPT',
              actorId: actor.id,
              reason: line.countSource || line.note || voucher.note,
            },
            session,
          );
        }
        assertBalanceInvariant(line.quantity, 0n);
      }

      const now = new Date();
      await InventoryMovement.create(
        voucher.lines.map((line) => ({
          operationKey: `opening:${line.variantId}`,
          variantId: line.variantId,
          skuSnapshot: line.skuSnapshot,
          kind: 'OPENING_BALANCE',
          deltaOnHand: line.quantity,
          deltaReserved: 0n,
          onHandAfter: line.quantity,
          reservedAfter: 0n,
          referenceType: 'OPENING_BALANCE',
          referenceId: voucher._id,
          referenceLineId: line._id,
          actorId: actor.id,
          reason: line.countSource || line.note || voucher.note || 'Tồn đầu kỳ',
          createdAt: now,
        })),
        { session, ordered: true },
      );
      voucher.status = 'POSTED';
      voucher.postedBy = actor.id;
      voucher.postedAt = now;
      voucher.increment();
      await voucher.save({ session });
      posted = voucher;
    });
    if (!posted) throw inventoryUnavailable();
    return openingVoucherDto(posted);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      const alreadyPosted = await InventoryReceipt.findOne({
        _id: voucherId,
        kind: 'OPENING_BALANCE',
        status: 'POSTED',
      }).exec();
      if (alreadyPosted) return openingVoucherDto(alreadyPosted);
    }
    throw error;
  }
}
