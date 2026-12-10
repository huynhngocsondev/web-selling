import mongoose, { Types, type ClientSession } from 'mongoose';
import Category from '../models/Category.js';
import CatalogLifecycleEvent from '../models/CatalogLifecycleEvent.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import {
  catalogNotFound,
  catalogUnavailable,
  catalogWriteConflict,
  CatalogError,
  invalidCatalogInput,
  requireObjectId,
} from './errors.js';
import { assertNoCategoryCycle, assertConcurrentGuard, type CategoryNode } from './category-tree.js';
import {
  categoryBranchArchiveBlocker,
  isCatalogRecordArchived,
  validateLifecyclePageQuery,
  type CatalogIdentifierField,
} from './catalog-lifecycle-policy.js';
import { catalogWriteUnavailable, getCatalogReadiness } from './readiness.js';
import { clampPage, diacriticInsensitiveRegex } from '../search-query.js';
import { normalizeStoredVariantAttributes } from './variant-attributes.js';

const DEFAULT_PAGE_SIZE = 12;
const ALLOWED_ADMIN_PAGE_SIZES = new Set([10, 20, 50]);
const MAX_SEARCH_LENGTH = 100;

function lifecycleVersionCondition(version: number): number | { $in: Array<number | null> } {
  return version === 0 ? { $in: [0, null] } : version;
}

export type CatalogLifecycleTarget = 'PRODUCT' | 'VARIANT' | 'CATEGORY';
export type CatalogLifecycleAction = 'ARCHIVE' | 'RESTORE';

export interface CatalogLifecycleTestHooks {
  beforeEventInsert?: (input: {
    targetType: CatalogLifecycleTarget;
    targetId: string;
    action: CatalogLifecycleAction;
  }) => void | Promise<void>;
}

let lifecycleTestHooks: CatalogLifecycleTestHooks = {};

export function setCatalogLifecycleTestHooks(hooks: CatalogLifecycleTestHooks): () => void {
  const previous = lifecycleTestHooks;
  lifecycleTestHooks = hooks;
  return () => {
    lifecycleTestHooks = previous;
  };
}

function id(value: Types.ObjectId | string): string {
  return String(value);
}

function parsePageSize(value: unknown): number {
  if (value === undefined) return DEFAULT_PAGE_SIZE;
  if (typeof value !== 'string' || !/^\d+$/.test(value))
    throw invalidCatalogInput('Số dòng mỗi trang không hợp lệ.');
  const size = Number(value);
  if (!ALLOWED_ADMIN_PAGE_SIZES.has(size)) throw invalidCatalogInput('Số dòng mỗi trang không hợp lệ.');
  return size;
}

function parseSearch(value: unknown): RegExp | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length > MAX_SEARCH_LENGTH) {
    throw invalidCatalogInput(`Từ khóa tìm kiếm tối đa ${MAX_SEARCH_LENGTH} ký tự.`);
  }
  return diacriticInsensitiveRegex(value.trim());
}

function validateView(value: unknown): 'active' | 'archived' {
  if (value === undefined || value === 'active') return 'active';
  if (value === 'archived') return 'archived';
  throw invalidCatalogInput('Danh sách catalog không hợp lệ.');
}

function requireLifecycleReadiness(): void {
  if (!getCatalogReadiness().indexesReady) throw catalogUnavailable();
}

function requireLifecycleWriteReadiness(): void {
  if (catalogWriteUnavailable(true)) {
    throw catalogUnavailable(
      'Lưu trữ và khôi phục yêu cầu MongoDB replica set/sharded cluster cùng các chỉ mục catalog sẵn sàng.',
    );
  }
}

async function readCategoryPath(
  categoryId: Types.ObjectId,
  session: ClientSession,
): Promise<Array<InstanceType<typeof Category>>> {
  const all = await Category.find().session(session).exec();
  const byId = new Map(all.map((category) => [id(category._id), category]));
  const leaf = byId.get(id(categoryId));
  if (!leaf) throw catalogNotFound();
  const result = [leaf];
  if (leaf.parentId) {
    const root = byId.get(id(leaf.parentId));
    if (!root || root.parentId) throw catalogWriteConflict('Cây danh mục đã thay đổi. Tải lại rồi thử lại.');
    result.push(root);
  }
  return result;
}

async function touchCategoryFences(categoryId: Types.ObjectId, session: ClientSession): Promise<void> {
  const path = await readCategoryPath(categoryId, session);
  for (const category of path) {
    assertConcurrentGuard(
      await Category.updateOne(
        { _id: category._id, lifecycleVersion: lifecycleVersionCondition(category.lifecycleVersion) },
        { $inc: { lifecycleVersion: 1 } },
        { session },
      ).exec(),
      'Danh mục vừa thay đổi. Tải lại rồi thử lại.',
    );
  }
}

async function touchProductFence(productId: Types.ObjectId, session: ClientSession): Promise<void> {
  const product = await Product.findById(productId).session(session).exec();
  if (!product) throw catalogNotFound();
  product.lifecycleVersion += 1;
  await product.save({ session });
}

export async function touchCategoryLifecycleFences(
  categoryId: Types.ObjectId,
  session: ClientSession,
): Promise<void> {
  await touchCategoryFences(categoryId, session);
}

export async function touchProductLifecycleFence(
  productId: Types.ObjectId,
  session: ClientSession,
): Promise<void> {
  await touchProductFence(productId, session);
}

async function appendEvent(
  input: {
    targetType: CatalogLifecycleTarget;
    targetId: Types.ObjectId;
    action: CatalogLifecycleAction;
    actorId: Types.ObjectId;
    occurredAt: Date;
  },
  session: ClientSession,
) {
  await lifecycleTestHooks.beforeEventInsert?.({
    targetType: input.targetType,
    targetId: id(input.targetId),
    action: input.action,
  });
  const [event] = await CatalogLifecycleEvent.create([input], { session, ordered: true });
  return event;
}

function serializeEvent(
  event: InstanceType<typeof CatalogLifecycleEvent>,
  actor?: { displayName?: string; email?: string } | null,
) {
  return {
    id: id(event._id),
    targetType: event.targetType,
    targetId: id(event.targetId),
    action: event.action,
    actorId: id(event.actorId),
    actorDisplayName: actor?.displayName ?? null,
    actorEmail: actor?.email ?? null,
    occurredAt: event.occurredAt.toISOString(),
  };
}

function serializeVariantRecord(variant: InstanceType<typeof Variant>): Record<string, unknown> {
  const attributes =
    variant.attributes instanceof Map ? Object.fromEntries(variant.attributes) : variant.attributes;
  const attributeLabels =
    variant.attributeLabels instanceof Map
      ? Object.fromEntries(variant.attributeLabels)
      : variant.attributeLabels;
  return {
    id: id(variant._id),
    productId: id(variant.productId),
    sku: variant.sku,
    attributes,
    attributeLabels: attributeLabels ?? {},
    priceVnd: String(variant.priceVnd),
    isActive: variant.isActive,
    isArchived: variant.isArchived === true,
    lastArchivedAt: variant.lastArchivedAt?.toISOString() ?? null,
    lastArchivedBy: variant.lastArchivedBy ? id(variant.lastArchivedBy) : null,
    lastRestoredAt: variant.lastRestoredAt?.toISOString() ?? null,
    lastRestoredBy: variant.lastRestoredBy ? id(variant.lastRestoredBy) : null,
    shippingGroupId: variant.shippingGroupId ? id(variant.shippingGroupId) : null,
  };
}

function identifierConflict(field: CatalogIdentifierField): CatalogError {
  const labels: Record<CatalogIdentifierField, string> = {
    sku: 'SKU',
    productCode: 'mã sản phẩm',
    slug: 'slug',
  };
  return new CatalogError(
    409,
    'CATALOG_IDENTIFIER_CONFLICT',
    `Không thể khôi phục vì ${labels[field]} đã được sử dụng.`,
    { field },
  );
}

async function assertProductIdentifiersAvailable(
  productId: Types.ObjectId,
  session?: ClientSession,
): Promise<void> {
  const target = await Product.findById(productId)
    .select('productCode slug')
    .session(session ?? null)
    .lean<{ productCode: string; slug: string }>()
    .exec();
  if (!target) throw catalogNotFound();
  const productCodeConflict = await Product.exists({
    _id: { $ne: productId },
    productCode: target.productCode,
  })
    .session(session ?? null)
    .exec();
  if (productCodeConflict) throw identifierConflict('productCode');
  const slugConflict = await Product.exists({ _id: { $ne: productId }, slug: target.slug })
    .session(session ?? null)
    .exec();
  if (slugConflict) throw identifierConflict('slug');
}

async function assertSkuAvailable(variantId: Types.ObjectId, session?: ClientSession): Promise<void> {
  const target = await Variant.findById(variantId)
    .select('sku')
    .session(session ?? null)
    .lean<{ sku: string }>()
    .exec();
  if (!target) throw catalogNotFound();
  const conflict = await Variant.exists({ _id: { $ne: variantId }, sku: target.sku })
    .session(session ?? null)
    .exec();
  if (conflict) throw identifierConflict('sku');
}

interface CategoryBranchNode {
  _id: Types.ObjectId;
  name: string;
  parentId: Types.ObjectId | null;
  isArchived?: boolean;
  isActive: boolean;
  lifecycleVersion?: number;
}

interface CategoryBranchBlocker {
  productId: string;
  name: string;
  productCode: string;
  categoryId: string;
  categoryName: string;
}

async function readCategoryBranch(
  categoryId: Types.ObjectId,
  session?: ClientSession,
): Promise<CategoryBranchNode[]> {
  let query = Category.find().select('name parentId isArchived isActive lifecycleVersion');
  if (session) query = query.session(session);
  const categories = await query.lean<CategoryBranchNode[]>().exec();
  const root = categories.find((category) => id(category._id) === id(categoryId));
  if (!root) throw catalogNotFound();
  const childrenByParent = new Map<string, CategoryBranchNode[]>();
  for (const category of categories) {
    if (!category.parentId) continue;
    const key = id(category.parentId);
    childrenByParent.set(key, [...(childrenByParent.get(key) ?? []), category]);
  }
  const branch: CategoryBranchNode[] = [];
  const visited = new Set<string>();
  const visit = (category: CategoryBranchNode) => {
    const categoryId = id(category._id);
    if (visited.has(categoryId))
      throw catalogWriteConflict('Cây danh mục có vòng lặp. Hãy sửa cấu trúc cây trước khi lưu trữ.');
    visited.add(categoryId);
    branch.push(category);
    const children = [...(childrenByParent.get(categoryId) ?? [])].sort(
      (left, right) => left.name.localeCompare(right.name, 'vi') || id(left._id).localeCompare(id(right._id)),
    );
    for (const child of children) visit(child);
  };
  visit(root);
  return branch;
}

async function sellingProductsInCategoryBranch(
  branch: CategoryBranchNode[],
  session?: ClientSession,
): Promise<CategoryBranchBlocker[]> {
  const categoryById = new Map(branch.map((category) => [id(category._id), category]));
  const branchIds = branch.map((category) => category._id);
  const products = await Product.find({
    categoryId: { $in: branchIds },
    businessStatus: 'ACTIVE',
    isArchived: { $ne: true },
  })
    .select('_id name productCode categoryId')
    .session(session ?? null)
    .lean<Array<{ _id: Types.ObjectId; name: string; productCode: string; categoryId: Types.ObjectId }>>()
    .exec();
  if (products.length === 0) return [];
  const sellingProductIds = await Variant.distinct('productId', {
    productId: { $in: products.map((product) => product._id) },
    isActive: true,
    isArchived: { $ne: true },
  })
    .session(session ?? null)
    .exec();
  const sellingSet = new Set(sellingProductIds.map(id));
  return products
    .filter((product) => sellingSet.has(id(product._id)))
    .map((product) => {
      const category = categoryById.get(id(product.categoryId));
      return {
        productId: id(product._id),
        name: product.name,
        productCode: product.productCode,
        categoryId: id(product.categoryId),
        categoryName: category?.name ?? 'Danh mục không xác định',
      };
    });
}

function categoryBranchDto(category: CategoryBranchNode, targetId: Types.ObjectId) {
  return {
    id: id(category._id),
    name: category.name,
    parentId: category.parentId ? id(category.parentId) : null,
    isArchived: category.isArchived === true,
    isActive: category.isActive,
    willArchive: category.isArchived !== true,
    isTarget: id(category._id) === id(targetId),
  };
}

export async function previewCategoryBranchArchive(targetIdValue: string) {
  requireLifecycleReadiness();
  const targetId = requireObjectId(targetIdValue, 'Danh mục');
  const branch = await readCategoryBranch(targetId);
  if (branch[0]?.isArchived === true)
    throw catalogWriteConflict('Danh mục đã được lưu trữ. Tải lại danh sách.');
  const blockers = await sellingProductsInCategoryBranch(branch);
  return {
    root: { id: id(branch[0]!._id), name: branch[0]!.name },
    categories: branch.map((category) => categoryBranchDto(category, targetId)),
    blockers,
  };
}

async function archiveCategoryBranch(
  targetId: Types.ObjectId,
  actorId: Types.ObjectId,
  occurredAt: Date,
  session: ClientSession,
) {
  const branch = await readCategoryBranch(targetId, session);
  const root = branch[0]!;
  if (root.isArchived === true) throw catalogWriteConflict('Danh mục đã được lưu trữ. Tải lại danh sách.');
  const lockIds = new Map(branch.map((category) => [id(category._id), category]));
  const rootCategory = branch[0]!;
  if (rootCategory.parentId) {
    const parent = await Category.findById(rootCategory.parentId)
      .select('name parentId isArchived isActive lifecycleVersion')
      .session(session)
      .lean<CategoryBranchNode>()
      .exec();
    if (!parent || parent.parentId)
      throw catalogWriteConflict('Cây danh mục vừa thay đổi. Tải lại rồi thử lại.');
    lockIds.set(id(parent._id), parent);
  }

  const versions = new Map<string, number>();
  for (const category of [...lockIds.values()].sort((left, right) =>
    id(left._id).localeCompare(id(right._id)),
  )) {
    const version = category.lifecycleVersion ?? 0;
    versions.set(id(category._id), version);
    assertConcurrentGuard(
      await Category.updateOne(
        { _id: category._id, lifecycleVersion: lifecycleVersionCondition(version) },
        { $inc: { lifecycleVersion: 1 } },
        { session },
      ).exec(),
      'Cây danh mục vừa thay đổi. Tải lại rồi thử lại.',
    );
  }

  const blockers = await sellingProductsInCategoryBranch(branch, session);
  if (categoryBranchArchiveBlocker({ sellableProductCount: blockers.length })) {
    throw new CatalogError(
      409,
      'CATEGORY_HAS_SELLABLE_PRODUCTS',
      'Chuyển các sản phẩm đang bán dưới đây sang danh mục hợp lệ khác trước khi lưu trữ nhánh.',
      { blockers },
    );
  }

  const changed: CategoryBranchNode[] = [];
  const events: ReturnType<typeof serializeEvent>[] = [];
  for (const category of branch) {
    if (category.isArchived === true) continue;
    const priorVersion = versions.get(id(category._id));
    if (priorVersion === undefined)
      throw catalogWriteConflict('Cây danh mục vừa thay đổi. Tải lại rồi thử lại.');
    assertConcurrentGuard(
      await Category.updateOne(
        { _id: category._id, isArchived: { $ne: true }, lifecycleVersion: priorVersion + 1 },
        {
          $set: { isArchived: true, lastArchivedAt: occurredAt, lastArchivedBy: actorId },
          $inc: { lifecycleVersion: 1 },
        },
        { session },
      ).exec(),
      'Danh mục trong nhánh vừa thay đổi. Tải lại rồi thử lại.',
    );
    const event = await appendEvent(
      { targetType: 'CATEGORY', targetId: category._id, action: 'ARCHIVE', actorId, occurredAt },
      session,
    );
    changed.push(category);
    events.push(serializeEvent(event));
  }

  return {
    categories: changed.map((category) => ({ ...categoryBranchDto(category, targetId), isArchived: true })),
    lifecycleEvents: events,
  };
}

export async function archiveCatalogRecord(
  targetType: CatalogLifecycleTarget,
  targetIdValue: string,
  actorIdValue: string,
) {
  requireLifecycleWriteReadiness();
  const targetId = requireObjectId(targetIdValue, 'Bản ghi catalog');
  const actorId = requireObjectId(actorIdValue, 'Người thao tác');
  const occurredAt = new Date();
  let payload:
    | {
        record: Record<string, unknown>;
        event: ReturnType<typeof serializeEvent>;
        categories?: Array<Record<string, unknown>>;
        lifecycleEvents?: Array<ReturnType<typeof serializeEvent>>;
      }
    | undefined;

  await mongoose.connection.transaction(async (session) => {
    const actorExists = await User.exists({ _id: actorId, role: 'ADMIN', isActive: true })
      .session(session)
      .exec();
    if (!actorExists) throw new CatalogError(403, 'FORBIDDEN', 'Chỉ ADMIN được lưu trữ catalog.');
    if (targetType === 'PRODUCT') {
      const product = await Product.findById(targetId).session(session).exec();
      if (!product) throw catalogNotFound();
      if (isCatalogRecordArchived(product))
        throw catalogWriteConflict('Sản phẩm đã được lưu trữ. Tải lại danh sách.');
      await touchCategoryFences(product.categoryId, session);
      product.isArchived = true;
      product.lastArchivedAt = occurredAt;
      product.lastArchivedBy = actorId;
      product.lifecycleVersion += 1;
      await product.save({ session });
      const event = await appendEvent(
        { targetType, targetId, action: 'ARCHIVE', actorId, occurredAt },
        session,
      );
      payload = { record: product.toObject() as Record<string, unknown>, event: serializeEvent(event) };
      return;
    }

    if (targetType === 'VARIANT') {
      const variant = await Variant.findById(targetId).session(session).exec();
      if (!variant) throw catalogNotFound();
      if (isCatalogRecordArchived(variant))
        throw catalogWriteConflict('SKU đã được lưu trữ. Tải lại danh sách.');
      const product = await Product.findById(variant.productId).session(session).exec();
      if (!product) throw catalogNotFound();
      await touchCategoryFences(product.categoryId, session);
      product.lifecycleVersion += 1;
      await product.save({ session });
      variant.isArchived = true;
      variant.lastArchivedAt = occurredAt;
      variant.lastArchivedBy = actorId;
      variant.lifecycleVersion += 1;
      await variant.save({ session });
      const event = await appendEvent(
        { targetType, targetId, action: 'ARCHIVE', actorId, occurredAt },
        session,
      );
      payload = { record: serializeVariantRecord(variant), event: serializeEvent(event) };
      return;
    }

    const root = await Category.findById(targetId).session(session).lean().exec();
    if (!root) throw catalogNotFound();
    const branchResult = await archiveCategoryBranch(targetId, actorId, occurredAt, session);
    const archivedRoot = await Category.findById(targetId).session(session).lean().exec();
    if (!archivedRoot || branchResult.lifecycleEvents.length === 0)
      throw catalogWriteConflict('Danh mục vừa thay đổi. Tải lại rồi thử lại.');
    payload = {
      record: archivedRoot as Record<string, unknown>,
      event: branchResult.lifecycleEvents[0]!,
      categories: branchResult.categories,
      lifecycleEvents: branchResult.lifecycleEvents,
    };
  });

  if (!payload) throw catalogUnavailable();
  return {
    record: payload.record,
    lifecycleEvent: payload.event,
    ...(payload.categories
      ? { categories: payload.categories, lifecycleEvents: payload.lifecycleEvents }
      : {}),
  };
}

async function resolveCategoryRestoreParent(input: {
  category: InstanceType<typeof Category>;
  targetParentId?: Types.ObjectId;
  session: ClientSession;
}) {
  const { category, targetParentId, session } = input;
  const nextParentId = targetParentId ?? category.parentId ?? null;
  if (!nextParentId) return null;
  const parent = await Category.findById(nextParentId)
    .select('+childCount +directProductCount')
    .session(session)
    .exec();
  if (!parent || isCatalogRecordArchived(parent) || parent.parentId || parent.directProductCount > 0) {
    throw new CatalogError(
      409,
      'CATEGORY_PARENT_INVALID',
      'Khôi phục danh mục cha trước hoặc chuyển danh mục con sang một danh mục gốc hợp lệ.',
    );
  }
  return parent;
}

export async function restoreCatalogRecord(
  targetType: CatalogLifecycleTarget,
  targetIdValue: string,
  actorIdValue: string,
  options: { targetParentId?: string } = {},
) {
  requireLifecycleWriteReadiness();
  const targetId = requireObjectId(targetIdValue, 'Bản ghi catalog');
  const actorId = requireObjectId(actorIdValue, 'Người thao tác');
  const targetParentId =
    options.targetParentId === undefined
      ? undefined
      : requireObjectId(options.targetParentId, 'Danh mục cha');
  const occurredAt = new Date();
  let payload: { record: Record<string, unknown>; event: ReturnType<typeof serializeEvent> } | undefined;

  if (targetType === 'PRODUCT') await assertProductIdentifiersAvailable(targetId);
  if (targetType === 'VARIANT') await assertSkuAvailable(targetId);

  await mongoose.connection.transaction(async (session) => {
    const actorExists = await User.exists({ _id: actorId, role: 'ADMIN', isActive: true })
      .session(session)
      .exec();
    if (!actorExists) throw new CatalogError(403, 'FORBIDDEN', 'Chỉ ADMIN được khôi phục catalog.');
    if (targetType === 'PRODUCT') {
      const product = await Product.findById(targetId).session(session).exec();
      if (!product) throw catalogNotFound();
      if (!isCatalogRecordArchived(product))
        throw catalogWriteConflict('Sản phẩm không còn ở danh sách đã lưu trữ. Tải lại danh sách.');
      await assertProductIdentifiersAvailable(targetId, session);
      await touchCategoryFences(product.categoryId, session);
      product.isArchived = false;
      product.businessStatus = 'DISCONTINUED';
      product.lastRestoredAt = occurredAt;
      product.lastRestoredBy = actorId;
      product.lifecycleVersion += 1;
      await product.save({ session });
      const event = await appendEvent(
        { targetType, targetId, action: 'RESTORE', actorId, occurredAt },
        session,
      );
      payload = { record: product.toObject() as Record<string, unknown>, event: serializeEvent(event) };
      return;
    }

    if (targetType === 'VARIANT') {
      const variant = await Variant.findById(targetId).session(session).exec();
      if (!variant) throw catalogNotFound();
      if (!isCatalogRecordArchived(variant))
        throw catalogWriteConflict('SKU không còn ở danh sách đã lưu trữ. Tải lại danh sách.');
      await assertSkuAvailable(targetId, session);
      const product = await Product.findById(variant.productId).session(session).exec();
      if (!product) throw catalogNotFound();
      const targetAttributeIdentity = normalizeStoredVariantAttributes(
        variant.attributes,
        variant.attributeLabels,
      ).identity;
      const activeSiblingVariants = await Variant.find({
        productId: variant.productId,
        _id: { $ne: variant._id },
        isArchived: { $ne: true },
      })
        .select('sku attributes attributeLabels')
        .session(session)
        .lean<
          Array<{
            _id: Types.ObjectId;
            sku: string;
            attributes: Map<string, string> | Record<string, string>;
            attributeLabels?: Map<string, string> | Record<string, string>;
          }>
        >()
        .exec();
      const duplicateBundle = activeSiblingVariants.find(
        (sibling) =>
          normalizeStoredVariantAttributes(sibling.attributes, sibling.attributeLabels).identity ===
          targetAttributeIdentity,
      );
      if (duplicateBundle) {
        throw new CatalogError(
          409,
          'VARIANT_ATTRIBUTES_DUPLICATE',
          `Không thể khôi phục SKU ${variant.sku} vì bộ thuộc tính đang được dùng bởi SKU ${duplicateBundle.sku}.`,
        );
      }
      await touchCategoryFences(product.categoryId, session);
      product.lifecycleVersion += 1;
      await product.save({ session });
      variant.isArchived = false;
      variant.isActive = false;
      variant.lastRestoredAt = occurredAt;
      variant.lastRestoredBy = actorId;
      variant.lifecycleVersion += 1;
      await variant.save({ session });
      const event = await appendEvent(
        { targetType, targetId, action: 'RESTORE', actorId, occurredAt },
        session,
      );
      payload = { record: serializeVariantRecord(variant), event: serializeEvent(event) };
      return;
    }

    const category = await Category.findById(targetId)
      .select('+childCount +directProductCount')
      .session(session)
      .exec();
    if (!category) throw catalogNotFound();
    if (!isCatalogRecordArchived(category))
      throw catalogWriteConflict('Danh mục không còn ở danh sách đã lưu trữ. Tải lại danh sách.');
    const currentParentId = category.parentId ? id(category.parentId) : null;
    const requestedParentId = targetParentId ? id(targetParentId) : currentParentId;
    if (requestedParentId !== currentParentId && category.childCount > 0) {
      throw invalidCatalogInput('Không thể chuyển danh mục đang có danh mục con.');
    }
    const targetParent = await resolveCategoryRestoreParent({ category, targetParentId, session });
    const allCategories = await Category.find()
      .select('+childCount +directProductCount')
      .session(session)
      .lean<CategoryNode[]>()
      .exec();
    assertNoCategoryCycle(id(category._id), targetParent ? id(targetParent._id) : null, allCategories);

    if (requestedParentId !== currentParentId) {
      if (!currentParentId && targetParent && category.directProductCount > 0) {
        throw invalidCatalogInput('Hãy chuyển sản phẩm sang danh mục lá khác trước khi chuyển danh mục con.');
      }
      const oldParentId = category.parentId ? id(category.parentId) : null;
      if (oldParentId) {
        assertConcurrentGuard(
          await Category.updateOne(
            { _id: category.parentId, childCount: { $gt: 0 } },
            { $inc: { childCount: -1, lifecycleVersion: 1 } },
            { session },
          ).exec(),
        );
      }
      if (targetParent) {
        assertConcurrentGuard(
          await Category.updateOne(
            { _id: targetParent._id, parentId: null, isArchived: { $ne: true } },
            { $inc: { childCount: 1, lifecycleVersion: 1 } },
            { session },
          ).exec(),
        );
      }
      category.parentId = targetParent?._id ?? null;
    }
    if (targetParent) await touchCategoryFences(targetParent._id, session);
    category.isArchived = false;
    category.lastRestoredAt = occurredAt;
    category.lastRestoredBy = actorId;
    category.lifecycleVersion += 1;
    await category.save({ session });
    const event = await appendEvent(
      { targetType, targetId, action: 'RESTORE', actorId, occurredAt },
      session,
    );
    payload = { record: category.toObject() as Record<string, unknown>, event: serializeEvent(event) };
  });

  if (!payload) throw catalogUnavailable();
  return { record: payload.record, lifecycleEvent: payload.event };
}

export async function listAdminVariants(query: Record<string, unknown>) {
  requireLifecycleReadiness();
  const view = validateView(query.view);
  const requestedPage = validateLifecyclePageQuery(query.page, 'Trang');
  const pageSize = parsePageSize(query.limit);
  const filters: Record<string, unknown>[] = [
    view === 'archived' ? { isArchived: true } : { isArchived: { $ne: true } },
  ];
  if (query.productId !== undefined)
    filters.push({ productId: requireObjectId(query.productId, 'Sản phẩm') });
  const regex = parseSearch(query.q);
  if (regex) {
    const matchingProducts = await Product.find({
      $or: [{ name: regex }, { productCode: regex }],
    })
      .distinct('_id')
      .exec();
    filters.push({ $or: [{ sku: regex }, { productId: { $in: matchingProducts } }] });
  }
  const filter = { $and: filters };
  const totalItems = await Variant.countDocuments(filter).exec();
  const page = clampPage(requestedPage, totalItems, pageSize);
  const variants = await Variant.find(filter)
    .sort({ sku: 1, _id: 1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .lean()
    .exec();
  const productIds = [...new Set(variants.map((variant) => id(variant.productId)))].map(
    (value) => new Types.ObjectId(value),
  );
  const products = await Product.find({ _id: { $in: productIds } })
    .select('name productCode businessStatus isArchived')
    .lean()
    .exec();
  const productById = new Map(products.map((product) => [id(product._id), product]));
  const items = await Promise.all(
    variants.map(async (variant) => {
      const product = productById.get(id(variant.productId));
      const events = await CatalogLifecycleEvent.find({ targetType: 'VARIANT', targetId: variant._id })
        .sort({ occurredAt: -1, _id: -1 })
        .limit(2)
        .lean()
        .exec();
      const actors = await User.find({ _id: { $in: events.map((event) => event.actorId) } })
        .select('displayName email')
        .lean()
        .exec();
      const actorById = new Map(actors.map((actor) => [id(actor._id), actor]));
      return {
        id: id(variant._id),
        sku: variant.sku,
        attributes:
          variant.attributes instanceof Map ? Object.fromEntries(variant.attributes) : variant.attributes,
        attributeLabels:
          variant.attributeLabels instanceof Map
            ? Object.fromEntries(variant.attributeLabels)
            : (variant.attributeLabels ?? {}),
        priceVnd: String(variant.priceVnd),
        isActive: variant.isActive,
        isArchived: variant.isArchived === true,
        productId: id(variant.productId),
        productName: product?.name ?? null,
        productCode: product?.productCode ?? null,
        productBusinessStatus: product?.businessStatus ?? null,
        productIsArchived: product?.isArchived === true,
        lifecycleEvents: events.map((event) => ({
          id: id(event._id),
          action: event.action,
          actorId: id(event.actorId),
          actorDisplayName: actorById.get(id(event.actorId))?.displayName ?? null,
          occurredAt: event.occurredAt.toISOString(),
        })),
      };
    }),
  );
  return { items, page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

export async function listAdminArchivedCategories(query: Record<string, unknown>) {
  requireLifecycleReadiness();
  const requestedPage = validateLifecyclePageQuery(query.page, 'Trang');
  const pageSize = parsePageSize(query.limit);
  const regex = parseSearch(query.q);
  const filter: Record<string, unknown> = { isArchived: true, ...(regex ? { name: regex } : {}) };
  const totalItems = await Category.countDocuments(filter).exec();
  const page = clampPage(requestedPage, totalItems, pageSize);
  const categories = await Category.find(filter)
    .sort({ name: 1, _id: 1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .lean()
    .exec();
  const parents = await Category.find({
    _id: { $in: categories.map((category) => category.parentId).filter(Boolean) },
  })
    .select('name')
    .lean()
    .exec();
  const parentById = new Map(parents.map((parent) => [id(parent._id), parent.name]));
  const items = await Promise.all(
    categories.map(async (category) => {
      const events = await CatalogLifecycleEvent.find({ targetType: 'CATEGORY', targetId: category._id })
        .sort({ occurredAt: -1, _id: -1 })
        .limit(2)
        .lean()
        .exec();
      const actors = await User.find({ _id: { $in: events.map((event) => event.actorId) } })
        .select('displayName email')
        .lean()
        .exec();
      const actorById = new Map(actors.map((actor) => [id(actor._id), actor]));
      return {
        id: id(category._id),
        name: category.name,
        parentId: category.parentId ? id(category.parentId) : null,
        children: [],
        parentName: category.parentId ? (parentById.get(id(category.parentId)) ?? null) : null,
        isActive: category.isActive,
        isArchived: category.isArchived === true,
        lifecycleEvents: events.map((event) => ({
          id: id(event._id),
          action: event.action,
          actorId: id(event.actorId),
          actorDisplayName: actorById.get(id(event.actorId))?.displayName ?? null,
          occurredAt: event.occurredAt.toISOString(),
        })),
      };
    }),
  );
  return { items, page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

export async function listAdminLifecycleEvents(query: Record<string, unknown>) {
  requireLifecycleReadiness();
  const requestedPage = validateLifecyclePageQuery(query.page, 'Trang');
  const pageSize = parsePageSize(query.limit);
  const filter: Record<string, unknown> = {};
  if (query.targetType !== undefined) {
    if (!['PRODUCT', 'VARIANT', 'CATEGORY'].includes(String(query.targetType)))
      throw invalidCatalogInput('Loại bản ghi catalog không hợp lệ.');
    filter.targetType = query.targetType;
  }
  if (query.targetId !== undefined) filter.targetId = requireObjectId(query.targetId, 'Bản ghi catalog');
  const totalItems = await CatalogLifecycleEvent.countDocuments(filter).exec();
  const page = clampPage(requestedPage, totalItems, pageSize);
  const events = await CatalogLifecycleEvent.find(filter)
    .sort({ occurredAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .lean()
    .exec();
  const actors = await User.find({ _id: { $in: events.map((event) => event.actorId) } })
    .select('displayName email')
    .lean()
    .exec();
  const actorById = new Map(actors.map((actor) => [id(actor._id), actor]));
  const items = events.map((event) => {
    const actor = actorById.get(id(event.actorId));
    return {
      id: id(event._id),
      targetType: event.targetType,
      targetId: id(event.targetId),
      action: event.action,
      actorId: id(event.actorId),
      actorDisplayName: actor?.displayName ?? null,
      actorEmail: actor?.email ?? null,
      occurredAt: event.occurredAt.toISOString(),
    };
  });
  return { items, page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

export async function acquireCatalogLifecycleFences(
  expectedVersions: Record<string, number>,
  session: ClientSession,
): Promise<void> {
  for (const [key, expected] of Object.entries(expectedVersions).sort(([a], [b]) => a.localeCompare(b))) {
    const [type, value, extra] = key.split(':');
    if (
      !value ||
      extra !== undefined ||
      !Types.ObjectId.isValid(value) ||
      !Number.isSafeInteger(expected) ||
      expected < 0
    ) {
      throw catalogWriteConflict('Danh mục hoặc sản phẩm vừa thay đổi. Hãy xem lại báo giá.');
    }
    const stateFilter: Record<string, unknown> = { isArchived: { $ne: true } };
    if (type === 'PRODUCT') stateFilter.businessStatus = 'ACTIVE';
    else if (type === 'VARIANT') stateFilter.isActive = true;
    else if (type === 'CATEGORY') stateFilter.isActive = true;
    else throw catalogWriteConflict('Báo giá chứa một đối tượng catalog không hợp lệ.');
    const filter = {
      _id: new Types.ObjectId(value),
      lifecycleVersion: lifecycleVersionCondition(expected),
      ...stateFilter,
    };
    const update = { $inc: { lifecycleVersion: 1 } };
    const result =
      type === 'PRODUCT'
        ? await Product.updateOne(filter, update, { session }).exec()
        : type === 'VARIANT'
          ? await Variant.updateOne(filter, update, { session }).exec()
          : await Category.updateOne(filter, update, { session }).exec();
    assertConcurrentGuard(result, 'Danh mục hoặc sản phẩm vừa thay đổi. Hãy xem lại báo giá.');
  }
}

export function isLifecycleWriteUnavailableForTests(): boolean {
  return catalogWriteUnavailable(true);
}
