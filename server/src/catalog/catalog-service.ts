import mongoose, { Types, type ClientSession } from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Variant from '../models/Variant.js';
import { compareDisplayedPrices, minimumDisplayedPrice } from './catalog-display.js';
import {
  assertCategoryCanReceiveChild,
  assertCategoryCanReceiveProduct,
  assertConcurrentGuard,
  assertNoCategoryCycle,
  eligibleLeafIds,
  isCategoryPathActive,
  type CategoryNode,
} from './category-tree.js';
import {
  CatalogError,
  catalogNotFound,
  catalogUnavailable,
  catalogWriteConflict,
  invalidCatalogInput,
  parseVnd,
  requireObjectId,
  serializeVnd,
} from './errors.js';
import { catalogWriteUnavailable, getCatalogReadiness } from './readiness.js';
import InventoryBalance from '../models/InventoryBalance.js';
import { inventoryWriteUnavailable } from '../inventory/readiness.js';
import ShippingGroup from '../models/ShippingGroup.js';
import { advanceShippingConfigFence } from '../shipping/shipping-fence.js';
import { clampPage, diacriticInsensitiveRegex } from '../search-query.js';
import { attachProductImageAssets, productImageAssetId } from './product-image-service.js';

const PAGE_SIZE = 12;
const MAX_QUERY_LENGTH = 100;
const MAX_PAGE = 1_000_000;

interface ImageInput { url: string; altText: string }
interface ProductInput {
  name: string;
  productCode: string;
  slug: string;
  categoryId: string;
  description?: string;
  businessStatus?: 'ACTIVE' | 'DISCONTINUED';
  images?: ImageInput[];
}
interface CategoryInput { name: string; parentId?: string | null; isActive?: boolean }
interface VariantInput {
  sku: string;
  attributes?: Record<string, string>;
  priceVnd: string;
  isActive?: boolean;
  shippingGroupId?: string | null;
}
interface CategoryDto {
  id: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
  canReceiveChild: boolean;
  children: CategoryDto[];
}

interface CategoryRecord extends CategoryNode {
  childCount: number;
  directProductCount: number;
  createdAt?: Date;
  updatedAt?: Date;
}
interface ProductRecord {
  _id: Types.ObjectId;
  productCode: string;
  slug: string;
  categoryId: Types.ObjectId;
  name: string;
  description: string;
  images: ImageInput[];
  businessStatus: 'ACTIVE' | 'DISCONTINUED';
  createdAt?: Date;
  updatedAt?: Date;
}
interface VariantRecord {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  attributes: Map<string, string> | Record<string, string>;
  priceVnd: bigint;
  isActive: boolean;
  shippingGroupId?: Types.ObjectId | null;
}

function readText(value: unknown, field: string, maxLength = 200): string {
  if (typeof value !== 'string') throw invalidCatalogInput(`${field} phải là văn bản.`);
  const text = value.trim();
  if (!text || text.length > maxLength) throw invalidCatalogInput(`${field} phải có từ 1 đến ${maxLength} ký tự.`);
  return text;
}

function readOptionalText(value: unknown, field: string, maxLength = 10_000): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > maxLength) throw invalidCatalogInput(`${field} không hợp lệ.`);
  return value;
}

function readBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw invalidCatalogInput(`${field} phải là true hoặc false.`);
  return value;
}

function readPage(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) throw invalidCatalogInput('Trang phải là số nguyên dương.');
  const page = Number(value);
  if (!Number.isSafeInteger(page) || page > MAX_PAGE) throw invalidCatalogInput('Trang được yêu cầu quá lớn.');
  return page;
}

function readSearch(value: unknown): RegExp | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length > MAX_QUERY_LENGTH) {
    throw invalidCatalogInput(`Từ khóa tìm kiếm tối đa ${MAX_QUERY_LENGTH} ký tự.`);
  }
  return diacriticInsensitiveRegex(value.trim());
}

function readImages(value: unknown): ImageInput[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) throw invalidCatalogInput('Danh sách ảnh không hợp lệ.');
  return value.map((item) => {
    if (!item || typeof item !== 'object') throw invalidCatalogInput('Thông tin ảnh không hợp lệ.');
    const image = item as Record<string, unknown>;
    return {
      url: readText(image.url, 'URL ảnh', 2_048),
      altText: readText(image.altText, 'Mô tả ảnh', 300),
    };
  });
}

function readAttributes(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput('Thuộc tính biến thể không hợp lệ.');
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 20) throw invalidCatalogInput('Biến thể có quá nhiều thuộc tính.');
  const attributes: Record<string, string> = {};
  for (const [key, item] of entries) {
    const normalizedKey = readText(key, 'Tên thuộc tính', 50);
    attributes[normalizedKey] = readText(item, normalizedKey, 100);
  }
  return attributes;
}

function parseProductInput(value: unknown): ProductInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput();
  const input = value as Record<string, unknown>;
  const businessStatus = input.businessStatus ?? 'ACTIVE';
  if (businessStatus !== 'ACTIVE' && businessStatus !== 'DISCONTINUED') throw invalidCatalogInput('Trạng thái kinh doanh không hợp lệ.');
  return {
    name: readText(input.name, 'Tên sản phẩm'),
    productCode: readText(input.productCode, 'Mã sản phẩm', 100),
    slug: readText(input.slug, 'Slug', 160).toLowerCase(),
    categoryId: requireObjectId(input.categoryId, 'Danh mục').toHexString(),
    description: readOptionalText(input.description, 'Mô tả'),
    businessStatus,
    images: readImages(input.images),
  };
}

function parseCategoryInput(value: unknown, partial = false): Partial<CategoryInput> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput();
  const input = value as Record<string, unknown>;
  const result: Partial<CategoryInput> = {};
  if (input.name !== undefined || !partial) result.name = readText(input.name, 'Tên danh mục');
  if (input.parentId !== undefined) {
    result.parentId = input.parentId === null ? null : requireObjectId(input.parentId, 'Danh mục cha').toHexString();
  }
  if (input.isActive !== undefined) result.isActive = readBoolean(input.isActive, 'Trạng thái danh mục');
  return result;
}

function parseVariantInput(value: unknown, partial = false): Partial<VariantInput> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput();
  const input = value as Record<string, unknown>;
  const result: Partial<VariantInput> = {};
  if (input.sku !== undefined || !partial) result.sku = readText(input.sku, 'SKU', 100);
  if (input.priceVnd !== undefined || !partial) result.priceVnd = String(parseVnd(input.priceVnd));
  if (input.attributes !== undefined) result.attributes = readAttributes(input.attributes);
  if (input.isActive !== undefined) result.isActive = readBoolean(input.isActive, 'Trạng thái biến thể');
  if (input.shippingGroupId !== undefined) {
    result.shippingGroupId = input.shippingGroupId === null
      ? null
      : requireObjectId(input.shippingGroupId, 'Nhóm vận chuyển').toHexString();
  }
  return result;
}

function asCategoryRecord(value: unknown): CategoryRecord {
  return value as CategoryRecord;
}

function categoryDto(category: CategoryRecord): CategoryDto {
  return {
    id: String(category._id),
    name: category.name,
    parentId: category.parentId ? String(category.parentId) : null,
    isActive: category.isActive,
    canReceiveChild: !category.parentId && category.directProductCount === 0,
    children: [],
  };
}

function variantAttributes(value: VariantRecord['attributes']): Record<string, string> {
  return value instanceof Map ? Object.fromEntries(value) : value;
}

function variantDto(variant: VariantRecord, includeShippingGroup = false) {
  return {
    id: String(variant._id),
    sku: variant.sku,
    attributes: variantAttributes(variant.attributes),
    priceVnd: serializeVnd(variant.priceVnd),
    isActive: variant.isActive,
    ...(includeShippingGroup ? { shippingGroupId: variant.shippingGroupId ? String(variant.shippingGroupId) : null } : {}),
  };
}

type PublicAvailability = 'AVAILABLE' | 'OUT_OF_STOCK' | 'STOCK_NOT_CONFIRMED';

async function publicAvailabilityByVariant(variants: VariantRecord[]): Promise<Map<string, PublicAvailability>> {
  const active = variants.filter((variant) => variant.isActive);
  if (!active.length) return new Map();
  const balances = await InventoryBalance.find({ variantId: { $in: active.map((variant) => variant._id) } })
    .select('variantId onHand reserved openingStatus')
    .lean<Array<{ variantId: Types.ObjectId; onHand: bigint; reserved: bigint; openingStatus: 'OPENING_PENDING' | 'OPENING_RECORDED' }>>()
    .exec();
  const byVariant = new Map(balances.map((balance) => [String(balance.variantId), balance]));
  return new Map(active.map((variant) => {
    const balance = byVariant.get(String(variant._id));
    if (!balance || balance.openingStatus !== 'OPENING_RECORDED') {
      return [String(variant._id), 'STOCK_NOT_CONFIRMED'];
    }
    return [String(variant._id), balance.onHand > balance.reserved ? 'AVAILABLE' : 'OUT_OF_STOCK'];
  }));
}

function publicVariantDto(variant: VariantRecord, availability: PublicAvailability | undefined) {
  return {
    ...variantDto(variant),
    ...(variant.isActive ? { availability: availability ?? 'STOCK_NOT_CONFIRMED' as const } : {}),
  };
}

function summarizeAvailability(variants: VariantRecord[], availability: Map<string, PublicAvailability>): PublicAvailability {
  const active = variants.filter((variant) => variant.isActive);
  if (!active.length) return 'STOCK_NOT_CONFIRMED';
  const states = active.map((variant) => availability.get(String(variant._id)) ?? 'STOCK_NOT_CONFIRMED');
  if (states.includes('AVAILABLE')) return 'AVAILABLE';
  if (states.includes('STOCK_NOT_CONFIRMED')) return 'STOCK_NOT_CONFIRMED';
  return 'OUT_OF_STOCK';
}

function publicProductDetail(product: ProductRecord, variants: VariantRecord[], availability: Map<string, PublicAvailability>) {
  const activeVariants = variants.filter((variant) => variant.isActive);
  return {
    ...productDto(product, activeVariants, false),
    availability: summarizeAvailability(activeVariants, availability),
    variants: variants.map((variant) => publicVariantDto(variant, availability.get(String(variant._id)))),
  };
}

function productDto(product: ProductRecord, variants: VariantRecord[] = [], includeShippingGroup = false) {
  const startingPrice = minimumDisplayedPrice(variants);
  const hasPriceRange = new Set(variants.map((variant) => variant.priceVnd.toString())).size > 1;
  return {
    id: String(product._id),
    name: product.name,
    productCode: product.productCode,
    slug: product.slug,
    categoryId: String(product.categoryId),
    businessStatus: product.businessStatus,
    description: product.description,
    images: product.images.map((image) => ({ url: image.url, altText: image.altText })),
    startingPriceVnd: serializeVnd(startingPrice),
    hasPriceRange,
    variants: variants.map((variant) => variantDto(variant, includeShippingGroup)),
  };
}

function publicProductSummary(product: ProductRecord, variants: VariantRecord[], availability: Map<string, PublicAvailability>) {
  const activeVariants = variants.filter((variant) => variant.isActive);
  const startingPrice = minimumDisplayedPrice(activeVariants);
  return {
    id: String(product._id),
    name: product.name,
    productCode: product.productCode,
    slug: product.slug,
    categoryId: String(product.categoryId),
    businessStatus: product.businessStatus,
    images: product.images.map((image) => ({ url: image.url, altText: image.altText })),
    startingPriceVnd: serializeVnd(startingPrice),
    hasPriceRange: new Set(activeVariants.map((variant) => variant.priceVnd.toString())).size > 1,
    availability: summarizeAvailability(activeVariants, availability),
  };
}

async function loadCategories(): Promise<CategoryRecord[]> {
  return Category.find().select('+childCount +directProductCount').lean<CategoryRecord[]>().exec();
}

async function requireIndexReadiness(): Promise<void> {
  if (!getCatalogReadiness().indexesReady) throw catalogUnavailable();
}

async function requireTransactionalWrite(): Promise<void> {
  if (catalogWriteUnavailable(true)) {
    throw catalogUnavailable('Thao tác này yêu cầu MongoDB replica set hoặc sharded cluster và các index catalog sẵn sàng.');
  }
}

function normalizeImageUrls(images: ImageInput[]): ImageInput[] {
  return images.map((image) => {
    if (productImageAssetId(image.url)) return { url: image.url, altText: image.altText };
    let parsed: URL;
    try { parsed = new URL(image.url); } catch { throw invalidCatalogInput('URL ảnh không hợp lệ.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) throw invalidCatalogInput('URL ảnh phải dùng HTTP(S).');
    return { url: parsed.toString(), altText: image.altText };
  });
}

export async function listPublicCategories() {
  const categories = await loadCategories();
  const byParent = new Map<string, CategoryRecord[]>();
  for (const category of categories) {
    const parent = category.parentId ? String(category.parentId) : 'root';
    byParent.set(parent, [...(byParent.get(parent) ?? []), category]);
  }
  const build = (category: CategoryRecord) => ({
    id: String(category._id),
    name: category.name,
    children: (byParent.get(String(category._id)) ?? [])
      .filter((child) => child.isActive)
      .map((child) => ({ id: String(child._id), name: child.name, children: [] as unknown[] })),
  });
  return categories
    .filter((category) => !category.parentId && category.isActive)
    .map(build);
}

async function queryVariantsForProducts(productIds: Types.ObjectId[]): Promise<Map<string, VariantRecord[]>> {
  if (productIds.length === 0) return new Map();
  const variants = await Variant.find({ productId: { $in: productIds } }).sort({ sku: 1 }).lean<VariantRecord[]>().exec();
  const byProduct = new Map<string, VariantRecord[]>();
  for (const variant of variants) {
    const key = String(variant.productId);
    byProduct.set(key, [...(byProduct.get(key) ?? []), variant]);
  }
  return byProduct;
}

function comparePrice(a: ProductRecord, b: ProductRecord, variants: Map<string, VariantRecord[]>, direction: 'asc' | 'desc'): number {
  const aPrice = minimumDisplayedPrice(variants.get(String(a._id)) ?? []);
  const bPrice = minimumDisplayedPrice(variants.get(String(b._id)) ?? []);
  const priceComparison = compareDisplayedPrices(aPrice, bPrice, direction);
  if (priceComparison !== 0) return priceComparison;
  return a.name.localeCompare(b.name, 'vi') || String(a._id).localeCompare(String(b._id));
}

async function searchProductIdsBySku(regex: RegExp): Promise<Types.ObjectId[]> {
  return Variant.distinct('productId', { sku: regex }).exec() as Promise<Types.ObjectId[]>;
}

export async function listPublicProducts(query: Record<string, unknown>) {
  const requestedPage = readPage(query.page);
  const direction = query.direction === undefined || query.direction === 'asc' ? 'asc' : query.direction === 'desc' ? 'desc' : null;
  if (!direction) throw invalidCatalogInput('Chiều sắp xếp không hợp lệ.');
  const sort = query.sort === undefined ? 'name' : query.sort;
  if (sort !== 'name' && sort !== 'price') throw invalidCatalogInput('Cách sắp xếp không hợp lệ.');
  if (query.status !== undefined || query.businessStatus !== undefined || query.variantActive !== undefined) {
    throw invalidCatalogInput('Bộ lọc trạng thái chỉ dành cho quản trị.');
  }

  const categories = await loadCategories();
  let categoryIds: string[] | undefined;
  if (query.categoryId !== undefined) {
    const categoryId = requireObjectId(query.categoryId, 'Danh mục').toHexString();
    categoryIds = eligibleLeafIds(categoryId, categories);
    if (!categoryIds.length) {
      return { items: [], page: 1, pageSize: PAGE_SIZE, totalItems: 0, totalPages: 0 };
    }
  }

  const regex = readSearch(query.q);
  const filters: Record<string, unknown>[] = [{ businessStatus: 'ACTIVE' }];
  if (categoryIds) filters.push({ categoryId: { $in: categoryIds.map((id) => new Types.ObjectId(id)) } });
  if (regex) {
    const skuProductIds = await searchProductIdsBySku(regex);
    filters.push({ $or: [{ name: regex }, { productCode: regex }, { _id: { $in: skuProductIds } }] });
  }

  const products = await Product.find({ $and: filters }).lean<ProductRecord[]>().exec();
  const eligibleProducts = products.filter((product) => isCategoryPathActive(product.categoryId, categories));
  const variants = await queryVariantsForProducts(eligibleProducts.map((product) => product._id));
  eligibleProducts.sort((a, b) => sort === 'name'
    ? (direction === 'asc' ? 1 : -1) * (a.name.localeCompare(b.name, 'vi') || String(a._id).localeCompare(String(b._id)))
    : comparePrice(a, b, variants, direction));

  const totalItems = eligibleProducts.length;
  const page = clampPage(requestedPage, totalItems, PAGE_SIZE);
  const start = (page - 1) * PAGE_SIZE;
  const pageProducts = eligibleProducts.slice(start, start + PAGE_SIZE);
  const pageVariants = pageProducts.flatMap((product) => variants.get(String(product._id)) ?? []);
  const availability = await publicAvailabilityByVariant(pageVariants);
  const items = pageProducts
    .map((product) => publicProductSummary(product, variants.get(String(product._id)) ?? [], availability));
  return { items, page, pageSize: PAGE_SIZE, totalItems, totalPages: Math.ceil(totalItems / PAGE_SIZE) };
}

export async function getPublicProduct(slug: string) {
  const normalizedSlug = readText(slug, 'Slug', 160).toLowerCase();
  const product = await Product.findOne({ slug: normalizedSlug }).lean<ProductRecord>().exec();
  if (!product) throw catalogNotFound();
  const categories = await loadCategories();
  if (!isCategoryPathActive(product.categoryId, categories)) throw catalogNotFound();
  const variantsByProduct = await queryVariantsForProducts([product._id]);
  const variants = variantsByProduct.get(String(product._id)) ?? [];
  const availability = await publicAvailabilityByVariant(variants);
  return { product: publicProductDetail(product, variants, availability) };
}

export async function getPublicProductById(productIdValue: string) {
  const productId = requireObjectId(productIdValue, 'Sản phẩm');
  const product = await Product.findById(productId).lean<ProductRecord>().exec();
  if (!product) throw catalogNotFound();
  const categories = await loadCategories();
  if (!isCategoryPathActive(product.categoryId, categories)) throw catalogNotFound();
  const variantsByProduct = await queryVariantsForProducts([product._id]);
  const variants = variantsByProduct.get(String(product._id)) ?? [];
  const availability = await publicAvailabilityByVariant(variants);
  return { product: publicProductDetail(product, variants, availability) };
}

export async function listAdminCategories() {
  const categories = await loadCategories();
  const byParent = new Map<string, CategoryRecord[]>();
  for (const category of categories) {
    const parent = category.parentId ? String(category.parentId) : 'root';
    byParent.set(parent, [...(byParent.get(parent) ?? []), category]);
  }
  const build = (category: CategoryRecord): CategoryDto => ({
    ...categoryDto(category),
    children: (byParent.get(String(category._id)) ?? []).map((child) => ({ ...categoryDto(child), children: [] })),
  });
  return categories.filter((category) => !category.parentId).map(build);
}

export async function createCategory(value: unknown) {
  await requireIndexReadiness();
  const input = parseCategoryInput(value);
  if (!input.name) throw invalidCatalogInput('Tên danh mục là bắt buộc.');
  const parentId = input.parentId ? requireObjectId(input.parentId, 'Danh mục cha') : null;
  if (!parentId) {
    const category = await Category.create({ name: input.name, parentId: null, isActive: true });
    return categoryDto(asCategoryRecord(category.toObject()));
  }

  await requireTransactionalWrite();
  let created: CategoryRecord | undefined;
  await mongoose.connection.transaction(async (session: ClientSession) => {
    const parent = await Category.findById(parentId).select('+childCount +directProductCount').session(session).lean<CategoryRecord>().exec();
    assertCategoryCanReceiveChild(parent);
    assertConcurrentGuard(await Category.updateOne(
      { _id: parentId, parentId: null, directProductCount: 0 },
      { $inc: { childCount: 1 } },
      { session },
    ));
    const [category] = await Category.create([{ name: input.name, parentId, isActive: true }], { session });
    created = asCategoryRecord(category.toObject());
  });
  if (!created) throw catalogUnavailable();
  return categoryDto(created);
}

export async function updateCategory(categoryIdValue: string, value: unknown) {
  await requireIndexReadiness();
  const categoryId = requireObjectId(categoryIdValue, 'Danh mục');
  const input = parseCategoryInput(value, true);
  const parentProvided = Object.prototype.hasOwnProperty.call(input, 'parentId');
  const targetParentId = parentProvided
    ? input.parentId ? requireObjectId(input.parentId, 'Danh mục cha') : null
    : undefined;
  const existingCategory = parentProvided
    ? await Category.findById(categoryId).select('parentId').lean<{ parentId: Types.ObjectId | null }>().exec()
    : null;
  if (parentProvided && !existingCategory) throw catalogNotFound();
  const parentChanged = parentProvided &&
    String(targetParentId ?? '') !== String(existingCategory?.parentId ?? '');
  if (parentChanged) await requireTransactionalWrite();
  let updated: CategoryRecord | undefined;

  const applySimpleUpdate = async (session?: ClientSession) => {
    const category = await Category.findById(categoryId).select('+childCount +directProductCount').session(session ?? null).exec();
    if (!category) throw catalogNotFound();
    if (input.name !== undefined) category.name = input.name;
    if (input.isActive !== undefined) category.isActive = input.isActive;
    await category.save(session ? { session } : undefined);
    updated = asCategoryRecord(category.toObject());
  };

  if (!parentChanged) {
    await applySimpleUpdate();
    return categoryDto(updated!);
  }

  await mongoose.connection.transaction(async (session) => {
    const category = await Category.findById(categoryId).select('+childCount +directProductCount').session(session).exec();
    if (!category) throw catalogNotFound();
    const allCategories = (await Category.find().select('+childCount +directProductCount').session(session).lean<CategoryRecord[]>().exec()) as CategoryNode[];
    assertNoCategoryCycle(categoryId.toHexString(), targetParentId?.toHexString() ?? null, allCategories);

    const oldParentId = category.parentId ? String(category.parentId) : null;
    const newParentId = targetParentId?.toHexString() ?? null;
    if (oldParentId !== newParentId && category.childCount > 0) {
      throw invalidCatalogInput('Danh mục đang có danh mục con và không thể chuyển thành danh mục con.');
    }
    if (targetParentId) {
      const target = await Category.findById(targetParentId).select('+childCount +directProductCount').session(session).lean<CategoryRecord>().exec();
      assertCategoryCanReceiveChild(target);
    }

    if (oldParentId !== newParentId) {
      if (oldParentId) {
        assertConcurrentGuard(await Category.updateOne(
          { _id: oldParentId, childCount: { $gt: 0 } },
          { $inc: { childCount: -1 } },
          { session },
        ));
      } else if (category.directProductCount > 0) {
        throw invalidCatalogInput('Hãy chuyển sản phẩm sang danh mục lá khác trước khi chuyển danh mục gốc xuống cấp con.');
      }

      if (newParentId) {
        assertConcurrentGuard(await Category.updateOne(
          { _id: newParentId, parentId: null, directProductCount: 0 },
          { $inc: { childCount: 1 } },
          { session },
        ));
      }
      category.parentId = targetParentId;
    }
    if (input.name !== undefined) category.name = input.name;
    if (input.isActive !== undefined) category.isActive = input.isActive;
    await category.save({ session });
    updated = asCategoryRecord(category.toObject());
  });

  if (!updated) throw catalogUnavailable();
  return categoryDto(updated);
}

export async function listAdminProducts(query: Record<string, unknown>) {
  const requestedPage = readPage(query.page);
  if (query.limit !== undefined && (typeof query.limit !== 'string' || !['10', '20', '50'].includes(query.limit))) throw invalidCatalogInput('Số dòng mỗi trang không hợp lệ.');
  const pageSize = query.limit === undefined ? PAGE_SIZE : Number(query.limit);
  const filters: Record<string, unknown>[] = [];
  if (query.businessStatus !== undefined) {
    if (query.businessStatus !== 'ACTIVE' && query.businessStatus !== 'DISCONTINUED') throw invalidCatalogInput('Trạng thái sản phẩm không hợp lệ.');
    filters.push({ businessStatus: query.businessStatus });
  }
  if (query.variantActive !== undefined) {
    if (query.variantActive !== 'true' && query.variantActive !== 'false') throw invalidCatalogInput('Trạng thái biến thể không hợp lệ.');
    const matching = await Variant.distinct('productId', { isActive: query.variantActive === 'true' }).exec();
    filters.push({ _id: { $in: matching } });
  }
  if (query.categoryId !== undefined) {
    const id = requireObjectId(query.categoryId, 'Danh mục');
    const categories = await loadCategories();
    const matching = categories
      .filter((category) => String(category._id) === id.toHexString() || String(category.parentId ?? '') === id.toHexString())
      .map((category) => category._id);
    filters.push({ categoryId: { $in: matching } });
  }
  const regex = readSearch(query.q);
  if (regex) {
    const skuProductIds = await searchProductIdsBySku(regex);
    filters.push({ $or: [{ name: regex }, { productCode: regex }, { _id: { $in: skuProductIds } }] });
  }
  const filter = filters.length ? { $and: filters } : {};
  const totalItems = await Product.countDocuments(filter).exec();
  const page = clampPage(requestedPage, totalItems, pageSize);
  const products = await Product.find(filter)
    .sort({ name: 1, _id: 1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .lean<ProductRecord[]>()
    .exec();
  const variants = await queryVariantsForProducts(products.map((product) => product._id));
  const items = products.map((product) => productDto(product, variants.get(String(product._id)) ?? [], true));
  return { items, page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

export async function getAdminProduct(productIdValue: string) {
  const productId = requireObjectId(productIdValue, 'Sản phẩm');
  const product = await Product.findById(productId).lean<ProductRecord>().exec();
  if (!product) throw catalogNotFound();
  const variants = await queryVariantsForProducts([product._id]);
  return { product: productDto(product, variants.get(String(product._id)) ?? [], true) };
}

export async function createProduct(value: unknown) {
  await requireIndexReadiness();
  await requireTransactionalWrite();
  const input = parseProductInput(value);
  const categoryId = requireObjectId(input.categoryId, 'Danh mục');
  let created: ProductRecord | undefined;
  await mongoose.connection.transaction(async (session) => {
    const category = await Category.findById(categoryId).select('+childCount +directProductCount').session(session).lean<CategoryRecord>().exec();
    assertCategoryCanReceiveProduct(category);
    await attachProductImageAssets(input.images?.map((image) => image.url) ?? [], session);
    assertConcurrentGuard(await Category.updateOne(
      { _id: categoryId, childCount: 0 },
      { $inc: { directProductCount: 1 } },
      { session },
    ));
    const [product] = await Product.create([{
      ...input,
      images: normalizeImageUrls(input.images ?? []),
      categoryId,
    }], { session });
    created = product.toObject() as ProductRecord;
  });
  if (!created) throw catalogUnavailable();
  return productDto(created);
}

export async function updateProduct(productIdValue: string, value: unknown) {
  await requireIndexReadiness();
  const productId = requireObjectId(productIdValue, 'Sản phẩm');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput();
  const input = value as Record<string, unknown>;
  const existingProduct = await Product.findById(productId).select('categoryId').lean<{ categoryId: Types.ObjectId }>().exec();
  if (!existingProduct) throw catalogNotFound();
  const targetCategoryId = input.categoryId === undefined ? null : requireObjectId(input.categoryId, 'Danh mục');
  const categoryChanged = targetCategoryId !== null && !targetCategoryId.equals(existingProduct.categoryId);
  const normalizedImages = input.images === undefined ? undefined : normalizeImageUrls(readImages(input.images));
  const hasLocalImages = normalizedImages?.some((image) => productImageAssetId(image.url) !== null) ?? false;
  if (categoryChanged || hasLocalImages) await requireTransactionalWrite();
  let updated: ProductRecord | undefined;

  const apply = async (session?: ClientSession) => {
    const product = await Product.findById(productId).session(session ?? null).exec();
    if (!product) throw catalogNotFound();
    if (input.name !== undefined) product.name = readText(input.name, 'Tên sản phẩm');
    if (input.productCode !== undefined) product.productCode = readText(input.productCode, 'Mã sản phẩm', 100);
    if (input.slug !== undefined) product.slug = readText(input.slug, 'Slug', 160).toLowerCase();
    if (input.description !== undefined) product.description = readOptionalText(input.description, 'Mô tả');
    if (input.businessStatus !== undefined) {
      if (input.businessStatus !== 'ACTIVE' && input.businessStatus !== 'DISCONTINUED') throw invalidCatalogInput('Trạng thái kinh doanh không hợp lệ.');
      product.businessStatus = input.businessStatus;
    }
    if (normalizedImages !== undefined) {
      if (session) await attachProductImageAssets(normalizedImages.map((image) => image.url), session);
      product.set('images', normalizedImages);
    }

    if (session && categoryChanged && targetCategoryId) {
      const targetId = targetCategoryId;
      const sourceId = String(product.categoryId);
      if (sourceId !== targetId.toHexString()) {
        const target = await Category.findById(targetId).select('+childCount +directProductCount').session(session).lean<CategoryRecord>().exec();
        assertCategoryCanReceiveProduct(target);
        assertConcurrentGuard(await Category.updateOne(
          { _id: product.categoryId, directProductCount: { $gt: 0 } },
          { $inc: { directProductCount: -1 } },
          { session },
        ));
        assertConcurrentGuard(await Category.updateOne(
          { _id: targetId, childCount: 0 },
          { $inc: { directProductCount: 1 } },
          { session },
        ));
        product.categoryId = targetId;
      }
    }
    await product.save(session ? { session } : undefined);
    updated = product.toObject() as ProductRecord;
  };

  if (categoryChanged || hasLocalImages) await mongoose.connection.transaction((session) => apply(session));
  else await apply();
  if (!updated) throw catalogUnavailable();
  const variants = await queryVariantsForProducts([updated._id]);
  return productDto(updated, variants.get(String(updated._id)) ?? []);
}

export async function createVariant(productIdValue: string, value: unknown) {
  await requireIndexReadiness();
  if (inventoryWriteUnavailable(true)) throw catalogUnavailable('Chức năng kho chưa sẵn sàng để tạo biến thể mới.');
  const productId = requireObjectId(productIdValue, 'Sản phẩm');
  const input = parseVariantInput(value);
  let created: VariantRecord | undefined;
  await mongoose.connection.transaction(async (session) => {
    const product = await Product.findById(productId).select('_id').session(session).lean().exec();
    if (!product) throw catalogNotFound();
    if (input.shippingGroupId) {
      const groupExists = await ShippingGroup.exists({ _id: input.shippingGroupId }).session(session).exec();
      if (!groupExists) throw catalogNotFound();
    }
    const [variant] = await Variant.create([{
      productId,
      sku: input.sku,
      attributes: input.attributes,
      priceVnd: parseVnd(input.priceVnd),
      isActive: input.isActive ?? true,
      shippingGroupId: input.shippingGroupId ?? null,
    }], { session });
    if (input.shippingGroupId) await advanceShippingConfigFence(`variant-group:${variant._id}`, session);
    await InventoryBalance.create([{
      variantId: variant._id,
      onHand: 0n,
      reserved: 0n,
      openingStatus: 'OPENING_PENDING',
    }], { session });
    created = variant.toObject() as VariantRecord;
  });
  if (!created) throw catalogUnavailable();
  return variantDto(created, true);
}

export async function updateVariant(variantIdValue: string, value: unknown) {
  await requireIndexReadiness();
  const variantId = requireObjectId(variantIdValue, 'Biến thể');
  const input = parseVariantInput(value, true);
  if (input.shippingGroupId !== undefined) {
    await requireTransactionalWrite();
    let updated: VariantRecord | undefined;
    await mongoose.connection.transaction(async (session) => {
      const variant = await Variant.findById(variantId).session(session).exec();
      if (!variant) throw catalogNotFound();
      const nextGroupId = input.shippingGroupId;
      if (input.sku !== undefined) variant.sku = input.sku;
      if (input.attributes !== undefined) variant.attributes = new Map(Object.entries(input.attributes));
      if (input.priceVnd !== undefined) variant.priceVnd = parseVnd(input.priceVnd);
      if (input.isActive !== undefined) variant.isActive = input.isActive;
      await assignVariantShippingGroupInTransaction(variant._id, nextGroupId ?? null, session, variant);
      updated = variant.toObject() as VariantRecord;
    });
    if (!updated) throw catalogUnavailable();
    return variantDto(updated, true);
  }
  const variant = await Variant.findById(variantId).exec();
  if (!variant) throw catalogNotFound();
  if (input.sku !== undefined) variant.sku = input.sku;
  if (input.attributes !== undefined) variant.attributes = new Map(Object.entries(input.attributes));
  if (input.priceVnd !== undefined) variant.priceVnd = parseVnd(input.priceVnd);
  if (input.isActive !== undefined) variant.isActive = input.isActive;
  await variant.save();
  return variantDto(variant.toObject() as VariantRecord, true);
}

export async function assignVariantShippingGroupInTransaction(
  variantId: Types.ObjectId,
  shippingGroupId: string | null,
  session: mongoose.ClientSession,
  existingVariant?: InstanceType<typeof Variant>,
): Promise<void> {
  const variant = existingVariant ?? await Variant.findById(variantId).session(session).exec();
  if (!variant) throw catalogNotFound();
  const normalizedGroupId = shippingGroupId ? requireObjectId(shippingGroupId, 'Nhóm vận chuyển').toHexString() : null;
  if (normalizedGroupId) {
    const groupExists = await ShippingGroup.exists({ _id: normalizedGroupId }).session(session).exec();
    if (!groupExists) throw catalogNotFound();
  }
  const priorGroupId = variant.shippingGroupId ? String(variant.shippingGroupId) : null;
  variant.shippingGroupId = normalizedGroupId ? new Types.ObjectId(normalizedGroupId) : null;
  if (priorGroupId !== normalizedGroupId) {
    await advanceShippingConfigFence(`variant-group:${variant._id}`, session);
  }
  await variant.save({ session });
}

export function isCatalogReadyForTransactionTests(): boolean {
  return !catalogWriteUnavailable(true);
}

export function catalogReadinessForTests() {
  return getCatalogReadiness();
}

export function isCatalogError(error: unknown): error is CatalogError {
  return error instanceof CatalogError;
}
