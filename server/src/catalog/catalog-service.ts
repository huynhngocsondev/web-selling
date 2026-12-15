import mongoose, { Types, type ClientSession } from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import CatalogIdentifierSequence from '../models/CatalogIdentifierSequence.js';
import Variant from '../models/Variant.js';
import Order from '../models/Order.js';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import SalesDeductionDecision from '../models/SalesDeductionDecision.js';
import { compareDisplayedPrices, minimumDisplayedPrice } from './catalog-display.js';
import {
  assertCategoryCanReceiveChild,
  assertConcurrentGuard,
  assertNoCategoryCycle,
  eligibleLeafIds,
  isCategoryPathArchived,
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
import {
  formatProductCode,
  normalizeProductSlug,
  productSlugCandidate,
  slugifyProductName,
} from './product-identifiers.js';
import {
  normalizeStoredVariantAttributes,
  normalizeVariantAttributeMaps,
  normalizeVariantAttributeRows,
} from './variant-attributes.js';
import {
  listAdminArchivedCategories,
  listAdminLifecycleEvents,
  listAdminVariants,
  touchCategoryLifecycleFences,
} from './catalog-lifecycle-service.js';
import { getPublicProductReviewSummary } from '../reviews/review-service.js';
import { startStage } from '../observability/instrumentation.js';
import {
  parseProductDescription,
  descriptionImageUrls,
  descriptionPlainText,
  type ProductDescriptionDocument,
} from './product-description.js';

const PAGE_SIZE = 12;
const MAX_QUERY_LENGTH = 100;
const MAX_PAGE = 1_000_000;
/** Detail carousel shows more than one desktop page while keeping the payload bounded. */
const MAX_DETAIL_BEST_SELLERS = 12;

interface ImageInput {
  url: string;
  altText: string;
}
interface SpecificationInput {
  label: string;
  value: string;
}
interface ProductEnrichmentInput {
  shortDescription?: string;
  highlights?: string[];
  specifications?: SpecificationInput[];
}
interface ProductInput extends ProductEnrichmentInput {
  name: string;
  productCode?: string;
  slug: string;
  categoryId: string;
  description?: string;
  descriptionContent?: ProductDescriptionDocument | null;
  businessStatus?: 'ACTIVE' | 'DISCONTINUED';
  images?: ImageInput[];
}
interface CategoryInput {
  name: string;
  parentId?: string | null;
}
interface VariantInput {
  colorHex?: string | null;
  colorValue?: string;
  sku?: string;
  attributes?: Record<string, string>;
  attributeLabels?: Record<string, string>;
  attributeRows?: Array<{ key?: string; label: string; value: string }>;
  attributeIdentity?: string;
  priceVnd: string;
  isActive?: boolean;
  shippingGroupId?: string | null;
  image?: ImageInput | null;
}
interface CategoryDto {
  id: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
  isArchived: boolean;
  lastArchivedAt: string | null;
  lastArchivedBy: string | null;
  lastRestoredAt: string | null;
  lastRestoredBy: string | null;
  canReceiveChild: boolean;
  children: CategoryDto[];
}

interface CategoryRecord extends CategoryNode {
  childCount: number;
  directProductCount: number;
  lastArchivedAt?: Date | null;
  lastArchivedBy?: Types.ObjectId | null;
  lastRestoredAt?: Date | null;
  lastRestoredBy?: Types.ObjectId | null;
  lifecycleVersion?: number;
  createdAt?: Date;
  updatedAt?: Date;
}
interface ProductRecord {
  colorSamples?: Array<{ value: string; hex: string }>;
  _id: Types.ObjectId;
  productCode: string;
  slug: string;
  categoryId: Types.ObjectId;
  name: string;
  description: string;
  descriptionContent?: ProductDescriptionDocument | null;
  shortDescription?: string;
  highlights?: string[];
  specifications?: SpecificationInput[];
  images: ImageInput[];
  businessStatus: 'ACTIVE' | 'DISCONTINUED';
  isArchived: boolean;
  lastArchivedAt?: Date | null;
  lastArchivedBy?: Types.ObjectId | null;
  lastRestoredAt?: Date | null;
  lastRestoredBy?: Types.ObjectId | null;
  lifecycleVersion?: number;
  createdAt?: Date;
  updatedAt?: Date;
}
interface VariantRecord {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  attributes: Map<string, string> | Record<string, string>;
  attributeLabels?: Map<string, string> | Record<string, string>;
  priceVnd: bigint;
  isActive: boolean;
  isArchived: boolean;
  lastArchivedAt?: Date | null;
  lastArchivedBy?: Types.ObjectId | null;
  lastRestoredAt?: Date | null;
  lastRestoredBy?: Types.ObjectId | null;
  lifecycleVersion?: number;
  shippingGroupId?: Types.ObjectId | null;
  image?: ImageInput | null;
}

function readText(value: unknown, field: string, maxLength = 200): string {
  if (typeof value !== 'string') throw invalidCatalogInput(`${field} phải là văn bản.`);
  const text = value.trim();
  if (!text || text.length > maxLength)
    throw invalidCatalogInput(`${field} phải có từ 1 đến ${maxLength} ký tự.`);
  return text;
}

function readOptionalText(value: unknown, field: string, maxLength = 10_000): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > maxLength)
    throw invalidCatalogInput(`${field} không hợp lệ.`);
  return value;
}

function readBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw invalidCatalogInput(`${field} phải là true hoặc false.`);
  return value;
}

function readPage(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))
    throw invalidCatalogInput('Trang phải là số nguyên dương.');
  const page = Number(value);
  if (!Number.isSafeInteger(page) || page > MAX_PAGE)
    throw invalidCatalogInput('Trang được yêu cầu quá lớn.');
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
    const url = readText(image.url, 'URL ảnh', 2_048);
    if (!/^\/api\/catalog\/images\/[a-f\d]{24}$/i.test(url)) {
      try {
        const parsed = new URL(url);
        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname)
          throw new Error('Invalid image URL.');
      } catch {
        throw invalidCatalogInput('URL ảnh phải là địa chỉ HTTP(S) hợp lệ.');
      }
    }
    return {
      url,
      altText: readText(image.altText, 'Mô tả ảnh', 300),
    };
  });
}

function readShortDescription(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.trim().length > 500) {
    throw invalidCatalogInput('Mô tả ngắn tối đa 500 ký tự.');
  }
  return value.trim();
}

function readHighlights(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 6) throw invalidCatalogInput('Tối đa 6 điểm nổi bật.');
  const items = value.map((item) => {
    if (typeof item !== 'string') throw invalidCatalogInput('Điểm nổi bật không hợp lệ.');
    const text = item.trim();
    if (!text || text.length > 160) throw invalidCatalogInput('Mỗi điểm nổi bật phải có từ 1 đến 160 ký tự.');
    return text;
  });
  if (new Set(items).size !== items.length) throw invalidCatalogInput('Điểm nổi bật không được trùng nhau.');
  return items;
}

function readSpecifications(value: unknown): SpecificationInput[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) throw invalidCatalogInput('Tối đa 20 thông số kỹ thuật.');
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw invalidCatalogInput('Thông số kỹ thuật không hợp lệ.');
    const row = item as Record<string, unknown>;
    return {
      label: readText(row.label, 'Tên thông số', 120),
      value: readText(row.value, 'Giá trị thông số', 120),
    };
  });
}

export function parseProductEnrichmentInput(
  value: Record<string, unknown>,
  options: { partial?: boolean; excludeProductId?: string } = {},
): ProductEnrichmentInput {
  const result: ProductEnrichmentInput = {};
  if (!options.partial || Object.hasOwn(value, 'shortDescription')) {
    result.shortDescription = readShortDescription(value.shortDescription);
  }
  if (!options.partial || Object.hasOwn(value, 'highlights'))
    result.highlights = readHighlights(value.highlights);
  if (!options.partial || Object.hasOwn(value, 'specifications')) {
    result.specifications = readSpecifications(value.specifications);
  }
  return result;
}

function parseProductInput(value: unknown, excludeProductId?: string): ProductInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput();
  const input = value as Record<string, unknown>;
  const businessStatus = input.businessStatus ?? 'ACTIVE';
  if (businessStatus !== 'ACTIVE' && businessStatus !== 'DISCONTINUED')
    throw invalidCatalogInput('Trạng thái kinh doanh không hợp lệ.');
  const name = readText(input.name, 'Tên sản phẩm');
  const rawSlug = typeof input.slug === 'string' && input.slug.trim() ? input.slug : name;
  const descriptionContent = parseProductDescription(input.descriptionContent);
  return {
    name,
    ...(input.productCode === undefined
      ? {}
      : { productCode: readText(input.productCode, 'Mã sản phẩm', 100) }),
    slug: slugifyProductName(readText(rawSlug, 'Slug', 300)),
    categoryId: requireObjectId(input.categoryId, 'Danh mục').toHexString(),
    description: descriptionContent
      ? descriptionPlainText(descriptionContent)
      : readOptionalText(input.description, 'Mô tả'),
    descriptionContent,
    businessStatus,
    images: readImages(input.images),
    ...parseProductEnrichmentInput(input, { excludeProductId }),
  };
}

function parseCategoryInput(value: unknown, partial = false): Partial<CategoryInput> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput();
  const input = value as Record<string, unknown>;
  if (Object.hasOwn(input, 'isActive'))
    throw invalidCatalogInput('Trạng thái hiển thị danh mục chỉ thay đổi qua lưu trữ hoặc khôi phục.');
  const result: Partial<CategoryInput> = {};
  if (input.name !== undefined || !partial) result.name = readText(input.name, 'Tên danh mục');
  if (input.parentId !== undefined) {
    result.parentId =
      input.parentId === null ? null : requireObjectId(input.parentId, 'Danh mục cha').toHexString();
  }
  return result;
}

function parseVariantInput(
  value: unknown,
  partial = false,
  options: { autoAssignSku?: boolean } = {},
): Partial<VariantInput> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput();
  const input = value as Record<string, unknown>;
  const result: Partial<VariantInput> = {};
  if (input.colorHex !== undefined) {
    if (
      input.colorHex !== null &&
      (typeof input.colorHex !== 'string' || !/^#[\da-f]{6}$/i.test(input.colorHex))
    ) {
      throw invalidCatalogInput('Mã màu phải có dạng #RRGGBB.');
    }
    result.colorHex = input.colorHex?.toUpperCase() ?? null;
    if (input.colorValue !== undefined) result.colorValue = readText(input.colorValue, 'Tên màu', 100);
  }
  if (!options.autoAssignSku && (input.sku !== undefined || !partial))
    result.sku = readText(input.sku, 'SKU', 200);
  if (input.priceVnd !== undefined || !partial) result.priceVnd = String(parseVnd(input.priceVnd));
  if (input.attributeRows !== undefined) {
    const normalized = normalizeVariantAttributeRows(input.attributeRows);
    result.attributes = normalized.attributes;
    result.attributeLabels = normalized.attributeLabels;
    result.attributeIdentity = normalized.identity;
  } else if (input.attributes !== undefined || input.attributeLabels !== undefined) {
    const normalized = normalizeVariantAttributeMaps(input.attributes, input.attributeLabels);
    result.attributes = normalized.attributes;
    result.attributeLabels = normalized.attributeLabels;
    result.attributeIdentity = normalized.identity;
  }
  if (input.isActive !== undefined) result.isActive = readBoolean(input.isActive, 'Trạng thái biến thể');
  if (input.shippingGroupId !== undefined) {
    result.shippingGroupId =
      input.shippingGroupId === null
        ? null
        : requireObjectId(input.shippingGroupId, 'Nhóm vận chuyển').toHexString();
  }
  if (Object.hasOwn(input, 'image'))
    result.image = input.image === null ? null : readImages([input.image])[0]!;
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
    isArchived: category.isArchived === true,
    lastArchivedAt: category.lastArchivedAt?.toISOString() ?? null,
    lastArchivedBy: category.lastArchivedBy ? String(category.lastArchivedBy) : null,
    lastRestoredAt: category.lastRestoredAt?.toISOString() ?? null,
    lastRestoredBy: category.lastRestoredBy ? String(category.lastRestoredBy) : null,
    canReceiveChild: !category.parentId && category.directProductCount === 0,
    children: [],
  };
}

function variantAttributes(value: VariantRecord['attributes']): Record<string, string> {
  return value instanceof Map ? Object.fromEntries(value) : value;
}

function variantAttributeLabels(
  value: VariantRecord['attributeLabels'],
  attributes: Record<string, string>,
): Record<string, string> {
  const stored = value instanceof Map ? Object.fromEntries(value) : (value ?? {});
  return normalizeStoredVariantAttributes(attributes, stored).attributeLabels;
}

type ColorSamples = NonNullable<ProductRecord['colorSamples']>;

function changeColorSample(
  samples: ColorSamples,
  value: string | undefined,
  hex: string | null,
  expectedValue?: string,
) {
  if (expectedValue !== undefined && expectedValue !== value) {
    throw catalogWriteConflict('Tên màu của SKU đã thay đổi. Hãy tải lại sản phẩm.');
  }
  if (!value) throw invalidCatalogInput('Nhập tên màu trước khi lưu mã màu.');
  const next = samples.filter((sample) => sample.value !== value);
  if (hex) next.push({ value, hex });
  return next;
}

function variantDto(
  variant: VariantRecord,
  includeShippingGroup = false,
  includeLifecycle = includeShippingGroup,
  samples?: ColorSamples,
) {
  const attributes = variantAttributes(variant.attributes);
  const sample = samples?.find((item) => item.value === attributes.color);
  return {
    id: String(variant._id),
    sku: variant.sku,
    attributes,
    ...(sample ? { colorHex: sample.hex } : {}),
    attributeLabels: variantAttributeLabels(variant.attributeLabels, variantAttributes(variant.attributes)),
    priceVnd: serializeVnd(variant.priceVnd),
    image: variant.image ? { url: variant.image.url, altText: variant.image.altText } : null,
    isActive: variant.isActive,
    ...(includeLifecycle
      ? {
          isArchived: variant.isArchived === true,
          ...(variant.lastArchivedAt ? { lastArchivedAt: variant.lastArchivedAt.toISOString() } : {}),
          ...(variant.lastArchivedBy ? { lastArchivedBy: String(variant.lastArchivedBy) } : {}),
          ...(variant.lastRestoredAt ? { lastRestoredAt: variant.lastRestoredAt.toISOString() } : {}),
          ...(variant.lastRestoredBy ? { lastRestoredBy: String(variant.lastRestoredBy) } : {}),
        }
      : {}),
    ...(includeShippingGroup
      ? { shippingGroupId: variant.shippingGroupId ? String(variant.shippingGroupId) : null }
      : {}),
  };
}

type PublicAvailability = 'AVAILABLE' | 'OUT_OF_STOCK' | 'STOCK_NOT_CONFIRMED';

async function publicAvailabilityByVariant(
  variants: VariantRecord[],
): Promise<Map<string, PublicAvailability>> {
  const active = variants.filter((variant) => variant.isActive);
  if (!active.length) return new Map();
  const balances = await InventoryBalance.find({ variantId: { $in: active.map((variant) => variant._id) } })
    .select('variantId onHand reserved openingStatus')
    .lean<
      Array<{
        variantId: Types.ObjectId;
        onHand: bigint;
        reserved: bigint;
        openingStatus: 'OPENING_PENDING' | 'OPENING_RECORDED';
      }>
    >()
    .exec();
  const byVariant = new Map(balances.map((balance) => [String(balance.variantId), balance]));
  return new Map(
    active.map((variant) => {
      const balance = byVariant.get(String(variant._id));
      if (!balance || balance.openingStatus !== 'OPENING_RECORDED') {
        return [String(variant._id), 'STOCK_NOT_CONFIRMED'];
      }
      return [String(variant._id), balance.onHand > balance.reserved ? 'AVAILABLE' : 'OUT_OF_STOCK'];
    }),
  );
}

function publicVariantDto(
  variant: VariantRecord,
  availability: PublicAvailability | undefined,
  samples?: ColorSamples,
) {
  return {
    ...variantDto(variant, false, false, samples),
    ...(variant.isActive ? { availability: availability ?? ('STOCK_NOT_CONFIRMED' as const) } : {}),
  };
}

function summarizeAvailability(
  variants: VariantRecord[],
  availability: Map<string, PublicAvailability>,
): PublicAvailability {
  const active = variants.filter((variant) => variant.isActive);
  if (!active.length) return 'STOCK_NOT_CONFIRMED';
  const states = active.map((variant) => availability.get(String(variant._id)) ?? 'STOCK_NOT_CONFIRMED');
  if (states.includes('AVAILABLE')) return 'AVAILABLE';
  if (states.includes('STOCK_NOT_CONFIRMED')) return 'STOCK_NOT_CONFIRMED';
  return 'OUT_OF_STOCK';
}

function productEnrichmentDto(product: ProductRecord) {
  return {
    descriptionContent: product.descriptionContent ?? null,
    shortDescription: product.shortDescription ?? '',
    highlights: product.highlights ?? [],
    specifications: product.specifications ?? [],
  };
}

function publicProductDetail(
  product: ProductRecord,
  variants: VariantRecord[],
  availability: Map<string, PublicAvailability>,
) {
  const activeVariants = variants.filter((variant) => variant.isActive);
  return {
    ...productDto(product, activeVariants, false),
    ...productEnrichmentDto(product),
    availability: summarizeAvailability(activeVariants, availability),
    variants: variants.map((variant) =>
      publicVariantDto(variant, availability.get(String(variant._id)), product.colorSamples),
    ),
  };
}

function productDto(
  product: ProductRecord,
  variants: VariantRecord[] = [],
  includeShippingGroup = false,
  includeLifecycle = includeShippingGroup,
) {
  const startingPrice = minimumDisplayedPrice(variants);
  const hasPriceRange = new Set(variants.map((variant) => variant.priceVnd.toString())).size > 1;
  return {
    id: String(product._id),
    name: product.name,
    productCode: product.productCode,
    slug: product.slug,
    categoryId: String(product.categoryId),
    businessStatus: product.businessStatus,
    ...(includeLifecycle
      ? {
          isArchived: product.isArchived === true,
          ...(product.lastArchivedAt ? { lastArchivedAt: product.lastArchivedAt.toISOString() } : {}),
          ...(product.lastArchivedBy ? { lastArchivedBy: String(product.lastArchivedBy) } : {}),
          ...(product.lastRestoredAt ? { lastRestoredAt: product.lastRestoredAt.toISOString() } : {}),
          ...(product.lastRestoredBy ? { lastRestoredBy: String(product.lastRestoredBy) } : {}),
        }
      : {}),
    description: product.description,
    images: product.images.map((image) => ({ url: image.url, altText: image.altText })),
    startingPriceVnd: serializeVnd(startingPrice),
    hasPriceRange,
    variants: variants.map((variant) =>
      variantDto(variant, includeShippingGroup, includeLifecycle, product.colorSamples),
    ),
  };
}

function publicProductSummary(
  product: ProductRecord,
  variants: VariantRecord[],
  availability: Map<string, PublicAvailability>,
) {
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

async function loadCategories(session?: ClientSession): Promise<CategoryRecord[]> {
  let query = Category.find().select('+childCount +directProductCount');
  if (session) query = query.session(session);
  return query.lean<CategoryRecord[]>().exec();
}

async function requireIndexReadiness(): Promise<void> {
  if (!getCatalogReadiness().indexesReady) throw catalogUnavailable();
}

async function requireTransactionalWrite(): Promise<void> {
  if (catalogWriteUnavailable(true)) {
    throw catalogUnavailable(
      'Thao tác này yêu cầu MongoDB replica set hoặc sharded cluster và các index catalog sẵn sàng.',
    );
  }
}

function normalizeImageUrls(images: ImageInput[]): ImageInput[] {
  return images.map((image) => {
    if (productImageAssetId(image.url)) return { url: image.url, altText: image.altText };
    let parsed: URL;
    try {
      parsed = new URL(image.url);
    } catch {
      throw invalidCatalogInput('URL ảnh không hợp lệ.');
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname)
      throw invalidCatalogInput('URL ảnh phải dùng HTTP(S).');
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
      .filter((child) => child.isActive && child.isArchived !== true)
      .map((child) => ({ id: String(child._id), name: child.name, children: [] as unknown[] })),
  });
  return categories
    .filter((category) => !category.parentId && category.isActive && category.isArchived !== true)
    .map(build);
}

async function queryVariantsForProducts(
  productIds: Types.ObjectId[],
  options: { includeArchived?: boolean } = {},
): Promise<Map<string, VariantRecord[]>> {
  if (productIds.length === 0) return new Map();
  const variants = await Variant.find({
    productId: { $in: productIds },
    ...(options.includeArchived === false ? { isArchived: { $ne: true } } : {}),
  })
    .sort({ sku: 1 })
    .lean<VariantRecord[]>()
    .exec();
  const byProduct = new Map<string, VariantRecord[]>();
  for (const variant of variants) {
    const key = String(variant.productId);
    byProduct.set(key, [...(byProduct.get(key) ?? []), variant]);
  }
  return byProduct;
}

function comparePrice(
  a: ProductRecord,
  b: ProductRecord,
  variants: Map<string, VariantRecord[]>,
  direction: 'asc' | 'desc',
): number {
  const aPrice = minimumDisplayedPrice(variants.get(String(a._id)) ?? []);
  const bPrice = minimumDisplayedPrice(variants.get(String(b._id)) ?? []);
  const priceComparison = compareDisplayedPrices(aPrice, bPrice, direction);
  if (priceComparison !== 0) return priceComparison;
  return a.name.localeCompare(b.name, 'vi') || String(a._id).localeCompare(String(b._id));
}

async function searchProductIdsBySku(
  regex: RegExp,
  includeArchivedVariants = false,
): Promise<Types.ObjectId[]> {
  return Variant.distinct('productId', {
    sku: regex,
    ...(includeArchivedVariants ? {} : { isArchived: { $ne: true } }),
  }).exec() as Promise<Types.ObjectId[]>;
}

export async function listPublicProducts(query: Record<string, unknown>) {
  const requestedPage = readPage(query.page);
  const direction =
    query.direction === undefined || query.direction === 'asc'
      ? 'asc'
      : query.direction === 'desc'
        ? 'desc'
        : null;
  if (!direction) throw invalidCatalogInput('Chiều sắp xếp không hợp lệ.');
  const sort = query.sort === undefined ? 'name' : query.sort;
  if (sort !== 'name' && sort !== 'price') throw invalidCatalogInput('Cách sắp xếp không hợp lệ.');
  if (query.status !== undefined || query.businessStatus !== undefined || query.variantActive !== undefined) {
    throw invalidCatalogInput('Bộ lọc trạng thái chỉ dành cho quản trị.');
  }

  const endCategories = startStage('categories');
  const categories = await loadCategories();
  endCategories?.();
  let categoryIds: string[] | undefined;
  if (query.categoryId !== undefined) {
    const categoryId = requireObjectId(query.categoryId, 'Danh mục').toHexString();
    categoryIds = eligibleLeafIds(categoryId, categories);
    if (!categoryIds.length) {
      return { items: [], page: 1, pageSize: PAGE_SIZE, totalItems: 0, totalPages: 0 };
    }
  }

  const regex = readSearch(query.q);
  const filters: Record<string, unknown>[] = [{ businessStatus: 'ACTIVE' }, { isArchived: { $ne: true } }];
  if (categoryIds) filters.push({ categoryId: { $in: categoryIds.map((id) => new Types.ObjectId(id)) } });
  if (regex) {
    const endSearchBySku = startStage('searchBySku');
    const skuProductIds = await searchProductIdsBySku(regex);
    endSearchBySku?.();
    filters.push({ $or: [{ name: regex }, { productCode: regex }, { _id: { $in: skuProductIds } }] });
  }

  const endProductsQuery = startStage('productsQuery');
  const products = await Product.find({ $and: filters }).lean<ProductRecord[]>().exec();
  endProductsQuery?.();
  const eligibleProducts = products.filter(
    (product) => !product.isArchived && isCategoryPathActive(product.categoryId, categories),
  );
  const endVariantsQuery = startStage('variantsQuery');
  const variants = await queryVariantsForProducts(
    eligibleProducts.map((product) => product._id),
    { includeArchived: false },
  );
  endVariantsQuery?.();
  eligibleProducts.sort((a, b) =>
    sort === 'name'
      ? (direction === 'asc' ? 1 : -1) *
        (a.name.localeCompare(b.name, 'vi') || String(a._id).localeCompare(String(b._id)))
      : comparePrice(a, b, variants, direction),
  );

  const totalItems = eligibleProducts.length;
  const page = clampPage(requestedPage, totalItems, PAGE_SIZE);
  const start = (page - 1) * PAGE_SIZE;
  const pageProducts = eligibleProducts.slice(start, start + PAGE_SIZE);
  const pageVariants = pageProducts.flatMap((product) => variants.get(String(product._id)) ?? []);
  const endAvailability = startStage('availability');
  const availability = await publicAvailabilityByVariant(pageVariants);
  endAvailability?.();
  const endDtoBuild = startStage('dtoBuild');
  const items = pageProducts.map((product) =>
    publicProductSummary(product, variants.get(String(product._id)) ?? [], availability),
  );
  endDtoBuild?.();
  return { items, page, pageSize: PAGE_SIZE, totalItems, totalPages: Math.ceil(totalItems / PAGE_SIZE) };
}

export async function resolvePublicProductBySlug(
  slug: string,
): Promise<{ product: ProductRecord; categories: CategoryRecord[] }> {
  const normalizedSlug = readText(slug, 'Slug', 160).toLowerCase();
  const product = await Product.findOne({ slug: normalizedSlug }).lean<ProductRecord>().exec();
  if (!product || product.isArchived === true) throw catalogNotFound();
  const categories = await loadCategories();
  if (!isCategoryPathActive(product.categoryId, categories)) throw catalogNotFound();
  return { product, categories };
}

async function publicSummaries(
  products: ProductRecord[],
  categories: CategoryRecord[],
): Promise<ReturnType<typeof publicProductSummary>[]> {
  const eligible = products.filter(
    (product) =>
      !product.isArchived &&
      product.businessStatus === 'ACTIVE' &&
      isCategoryPathActive(product.categoryId, categories),
  );
  if (!eligible.length) return [];
  const variants = await queryVariantsForProducts(
    eligible.map((product) => product._id),
    { includeArchived: false },
  );
  const availability = await publicAvailabilityByVariant(
    eligible.flatMap((product) => variants.get(String(product._id)) ?? []),
  );
  return eligible.map((product) =>
    publicProductSummary(product, variants.get(String(product._id)) ?? [], availability),
  );
}

async function coPurchasedProductIds(productId: Types.ObjectId, limit: number): Promise<string[]> {
  const now = new Date();
  const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const orders = await Order.find({
    status: 'COMPLETED',
    deliveredAt: { $gte: from, $lte: now },
    demoOnly: { $ne: true },
    simulationProviderId: { $ne: 'LOCAL_SIMULATOR' },
  })
    .select('items')
    .lean<Array<{ items: Array<{ variantId: Types.ObjectId }> }>>()
    .exec();

  const currentVariants = await Variant.find({ productId })
    .select('_id')
    .lean<Array<{ _id: Types.ObjectId }>>()
    .exec();
  const currentVariantIds = new Set(currentVariants.map((variant) => String(variant._id)));
  const matchingOrders = orders.filter((order) =>
    (order.items ?? []).some((item) => currentVariantIds.has(String(item.variantId))),
  );
  if (!matchingOrders.length) return [];

  const allVariantIds = [
    ...new Set(matchingOrders.flatMap((order) => (order.items ?? []).map((item) => String(item.variantId)))),
  ];
  const variants = await Variant.find({ _id: { $in: allVariantIds.map((id) => new Types.ObjectId(id)) } })
    .select('_id productId')
    .lean<Array<{ _id: Types.ObjectId; productId: Types.ObjectId }>>()
    .exec();
  const variantToProduct = new Map(
    variants.map((variant) => [String(variant._id), String(variant.productId)]),
  );

  const counts = new Map<string, number>();
  for (const order of matchingOrders) {
    const productsInOrder = new Set<string>();
    for (const item of order.items ?? []) {
      const relatedProductId = variantToProduct.get(String(item.variantId));
      if (relatedProductId && relatedProductId !== String(productId)) productsInOrder.add(relatedProductId);
    }
    for (const relatedProductId of productsInOrder) {
      counts.set(relatedProductId, (counts.get(relatedProductId) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([id]) => id);
}

async function relatedProductsForDetail(product: ProductRecord, categories: CategoryRecord[]) {
  // Related products are generated automatically from completed-order
  // co-purchase data, with a same-category fallback. Manual ID selection is
  // no longer used.
  let selected: ProductRecord[] = [];
  const autoIds = await coPurchasedProductIds(product._id, 8);
  if (autoIds.length) {
    const found = await Product.find({ _id: { $in: autoIds.map((id) => new Types.ObjectId(id)) } })
      .lean<ProductRecord[]>()
      .exec();
    const byId = new Map(found.map((item) => [String(item._id), item]));
    selected = autoIds
      .map((id) => byId.get(id))
      .filter((item): item is ProductRecord => Boolean(item))
      .filter(
        (candidate) =>
          candidate.businessStatus === 'ACTIVE' &&
          candidate.isArchived !== true &&
          isCategoryPathActive(candidate.categoryId, categories),
      );
  }
  if (!selected.length) {
    const candidates = await Product.find({
      _id: { $ne: product._id },
      categoryId: product.categoryId,
      businessStatus: 'ACTIVE',
      isArchived: { $ne: true },
    })
      .sort({ name: 1, _id: 1 })
      .lean<ProductRecord[]>()
      .exec();
    selected = candidates
      .filter((candidate) => isCategoryPathActive(candidate.categoryId, categories))
      .slice(0, 4);
  }
  return publicSummaries(selected, categories);
}

interface BestSellerOrderRecord {
  items: Array<{ _id: Types.ObjectId; variantId: Types.ObjectId; quantity: bigint | number | string }>;
}
interface BestSellerReturnRecord {
  lines: Array<{
    orderItemId: Types.ObjectId;
    requestedQty: bigint | number | string;
    approvedQty: bigint | number | string;
  }>;
}

function quantityAsBigInt(value: bigint | number | string): bigint {
  return BigInt(value);
}

async function bestSellersForDetail(product: ProductRecord, categories: CategoryRecord[]) {
  const now = new Date();
  const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const orders = await Order.find({
    status: 'COMPLETED',
    deliveredAt: { $gte: from, $lte: now },
    demoOnly: { $ne: true },
    simulationProviderId: { $ne: 'LOCAL_SIMULATOR' },
  })
    .select('items deliveredAt')
    .lean<BestSellerOrderRecord[]>()
    .exec();
  if (!orders.length) return [];
  const orderItemIds = orders.flatMap((order) => order.items.map((item) => item._id));
  const [returnRequests, deductions] = await Promise.all([
    CustomerReturnRequest.find({ status: { $ne: 'REJECTED' }, 'lines.orderItemId': { $in: orderItemIds } })
      .select('lines')
      .lean<BestSellerReturnRecord[]>()
      .exec(),
    SalesDeductionDecision.find({ orderItemId: { $in: orderItemIds } })
      .select('orderItemId')
      .lean<Array<{ orderItemId: Types.ObjectId }>>()
      .exec(),
  ]);
  const deductedLines = new Set(deductions.map((decision) => String(decision.orderItemId)));
  const returnedByLine = new Map<string, bigint>();
  for (const request of returnRequests) {
    for (const line of request.lines) {
      const lineId = String(line.orderItemId);
      const approved = quantityAsBigInt(line.approvedQty);
      const returned = approved > 0n ? approved : quantityAsBigInt(line.requestedQty);
      returnedByLine.set(lineId, (returnedByLine.get(lineId) ?? 0n) + returned);
    }
  }
  const soldByVariant = new Map<string, bigint>();
  for (const order of orders) {
    for (const item of order.items) {
      const lineId = String(item._id);
      if (deductedLines.has(lineId)) continue;
      const quantity = quantityAsBigInt(item.quantity) - (returnedByLine.get(lineId) ?? 0n);
      if (quantity <= 0n) continue;
      const variantId = String(item.variantId);
      soldByVariant.set(variantId, (soldByVariant.get(variantId) ?? 0n) + quantity);
    }
  }
  if (!soldByVariant.size) return [];
  const variants = await Variant.find({
    _id: { $in: [...soldByVariant.keys()].map((id) => new Types.ObjectId(id)) },
  })
    .select('productId isActive isArchived')
    .lean<Array<{ _id: Types.ObjectId; productId: Types.ObjectId; isActive: boolean; isArchived: boolean }>>()
    .exec();
  const activeVariants = variants.filter((variant) => variant.isActive && variant.isArchived !== true);
  const productIds = [...new Set(activeVariants.map((variant) => String(variant.productId)))];
  if (!productIds.length) return [];
  const products = await Product.find({
    _id: { $in: productIds.map((id) => new Types.ObjectId(id)), $ne: product._id },
    businessStatus: 'ACTIVE',
    isArchived: { $ne: true },
  })
    .lean<ProductRecord[]>()
    .exec();
  const eligible = products.filter((candidate) => isCategoryPathActive(candidate.categoryId, categories));
  if (!eligible.length) return [];
  const eligibleIds = new Set(eligible.map((candidate) => String(candidate._id)));
  const variantRecords = await queryVariantsForProducts(
    eligible.map((candidate) => candidate._id),
    { includeArchived: false },
  );
  const soldByProduct = new Map<string, bigint>();
  for (const variant of activeVariants) {
    const productId = String(variant.productId);
    if (!eligibleIds.has(productId)) continue;
    soldByProduct.set(
      productId,
      (soldByProduct.get(productId) ?? 0n) + (soldByVariant.get(String(variant._id)) ?? 0n),
    );
  }
  return eligible
    .filter((candidate) => (soldByProduct.get(String(candidate._id)) ?? 0n) > 0n)
    .map((candidate) => {
      const variantsForPrice = (variantRecords.get(String(candidate._id)) ?? []).filter(
        (variant) => variant.isActive,
      );
      return {
        productId: String(candidate._id),
        name: candidate.name,
        slug: candidate.slug,
        startingPriceVnd: serializeVnd(minimumDisplayedPrice(variantsForPrice)),
        soldQuantity: String(soldByProduct.get(String(candidate._id)) ?? 0n),
        imageUrl: candidate.images[0]?.url ?? null,
      };
    })
    .sort((left, right) => {
      const quantityComparison =
        BigInt(right.soldQuantity) > BigInt(left.soldQuantity)
          ? 1
          : BigInt(right.soldQuantity) < BigInt(left.soldQuantity)
            ? -1
            : 0;
      return (
        quantityComparison ||
        left.name.localeCompare(right.name, 'vi') ||
        left.productId.localeCompare(right.productId)
      );
    })
    .slice(0, MAX_DETAIL_BEST_SELLERS);
}

export async function getPublicProduct(slug: string) {
  const { product, categories } = await resolvePublicProductBySlug(slug);
  const variantsByProduct = await queryVariantsForProducts([product._id], { includeArchived: false });
  const variants = variantsByProduct.get(String(product._id)) ?? [];
  const availability = await publicAvailabilityByVariant(variants);
  const [reviewSummary, relatedProducts, bestSellers] = await Promise.all([
    getPublicProductReviewSummary(product._id),
    relatedProductsForDetail(product, categories),
    bestSellersForDetail(product, categories),
  ]);
  return {
    product: publicProductDetail(product, variants, availability),
    reviewSummary,
    relatedProducts,
    bestSellers,
  };
}

export async function getPublicProductById(productIdValue: string) {
  const productId = requireObjectId(productIdValue, 'Sản phẩm');
  const product = await Product.findById(productId).lean<ProductRecord>().exec();
  if (!product || product.isArchived === true) throw catalogNotFound();
  const categories = await loadCategories();
  if (!isCategoryPathActive(product.categoryId, categories)) throw catalogNotFound();
  const variantsByProduct = await queryVariantsForProducts([product._id], { includeArchived: false });
  const variants = variantsByProduct.get(String(product._id)) ?? [];
  const availability = await publicAvailabilityByVariant(variants);
  return { product: publicProductDetail(product, variants, availability) };
}

export async function listAdminCategories() {
  // Keep the storefront taxonomy order independent from the management list.
  // Tie-break by id so categories created in the same millisecond stay newest first.
  const categories = (await loadCategories())
    .filter((category) => category.isArchived !== true)
    .sort(
      (left, right) =>
        (right.createdAt?.getTime() ?? 0) - (left.createdAt?.getTime() ?? 0) ||
        String(right._id).localeCompare(String(left._id)),
    );
  const byParent = new Map<string, CategoryRecord[]>();
  for (const category of categories) {
    const parent = category.parentId ? String(category.parentId) : 'root';
    byParent.set(parent, [...(byParent.get(parent) ?? []), category]);
  }
  const build = (category: CategoryRecord): CategoryDto => ({
    ...categoryDto(category),
    children: (byParent.get(String(category._id)) ?? [])
      .filter((child) => child.isArchived !== true)
      .map((child) => ({ ...categoryDto(child), children: [] })),
  });
  return categories.filter((category) => !category.parentId && category.isArchived !== true).map(build);
}

export async function listAdminSelectableProductCategories(query: Record<string, unknown>) {
  await requireIndexReadiness();
  const requestedPage = readPage(query.page);
  if (
    query.limit !== undefined &&
    (typeof query.limit !== 'string' || !['10', '20', '50'].includes(query.limit))
  ) {
    throw invalidCatalogInput('Số dòng mỗi trang không hợp lệ.');
  }
  const pageSize = query.limit === undefined ? 10 : Number(query.limit);
  const regex = readSearch(query.q);
  const categories = await loadCategories();
  const byId = new Map(categories.map((category) => [String(category._id), category]));
  const parentIds = new Set(
    categories.flatMap((category) => (category.parentId ? [String(category.parentId)] : [])),
  );
  const eligible = categories
    .flatMap((category) => {
      if (
        !category.parentId ||
        category.isArchived === true ||
        !category.isActive ||
        parentIds.has(String(category._id))
      )
        return [];
      const parent = byId.get(String(category.parentId));
      if (!parent || parent.parentId || parent.isArchived === true || !parent.isActive) return [];
      const path = `${parent.name} / ${category.name}`;
      if (regex && !regex.test(category.name) && !regex.test(path)) return [];
      return [
        {
          id: String(category._id),
          name: category.name,
          parentId: String(parent._id),
          parentName: parent.name,
          path,
        },
      ];
    })
    .sort((left, right) => left.path.localeCompare(right.path, 'vi') || left.id.localeCompare(right.id));
  const totalItems = eligible.length;
  const page = clampPage(requestedPage, totalItems, pageSize);
  const start = (page - 1) * pageSize;
  return {
    items: eligible.slice(start, start + pageSize),
    page,
    pageSize,
    totalItems,
    totalPages: Math.ceil(totalItems / pageSize),
  };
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
    const parent = await Category.findById(parentId)
      .select('+childCount +directProductCount')
      .session(session)
      .lean<CategoryRecord>()
      .exec();
    assertCategoryCanReceiveChild(parent);
    if (parent.isArchived === true)
      throw invalidCatalogInput('Không thể thêm danh mục con vào danh mục đã lưu trữ.');
    assertConcurrentGuard(
      await Category.updateOne(
        { _id: parentId, parentId: null, directProductCount: 0, isArchived: { $ne: true } },
        { $inc: { childCount: 1, lifecycleVersion: 1 } },
        { session },
      ),
    );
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
    ? input.parentId
      ? requireObjectId(input.parentId, 'Danh mục cha')
      : null
    : undefined;
  const existingCategory = parentProvided
    ? await Category.findById(categoryId)
        .select('parentId')
        .lean<{ parentId: Types.ObjectId | null }>()
        .exec()
    : null;
  if (parentProvided && !existingCategory) throw catalogNotFound();
  const parentChanged =
    parentProvided && String(targetParentId ?? '') !== String(existingCategory?.parentId ?? '');
  if (!parentChanged) {
    const category = await Category.findById(categoryId).select('+childCount +directProductCount').exec();
    if (!category) throw catalogNotFound();
    if (input.name !== undefined) category.name = input.name;
    await category.save();
    return categoryDto(asCategoryRecord(category.toObject()));
  }
  await requireTransactionalWrite();
  let updated: CategoryRecord | undefined;

  await mongoose.connection.transaction(async (session) => {
    const category = await Category.findById(categoryId)
      .select('+childCount +directProductCount')
      .session(session)
      .exec();
    if (!category) throw catalogNotFound();
    const allCategories = (await Category.find()
      .select('+childCount +directProductCount')
      .session(session)
      .lean<CategoryRecord[]>()
      .exec()) as CategoryNode[];

    const oldParentId = category.parentId ? String(category.parentId) : null;
    const newParentId = parentProvided ? (targetParentId?.toHexString() ?? null) : oldParentId;
    if (parentProvided && oldParentId !== String(existingCategory?.parentId ?? ''))
      throw catalogWriteConflict('Danh mục vừa được di chuyển. Tải lại rồi thử lại.');
    if (parentChanged) assertNoCategoryCycle(categoryId.toHexString(), newParentId, allCategories);
    if (oldParentId !== newParentId && category.childCount > 0) {
      throw invalidCatalogInput('Danh mục đang có danh mục con và không thể chuyển thành danh mục con.');
    }
    if (parentChanged && targetParentId) {
      const target = await Category.findById(targetParentId)
        .select('+childCount +directProductCount')
        .session(session)
        .lean<CategoryRecord>()
        .exec();
      assertCategoryCanReceiveChild(target);
      if (target.isArchived === true)
        throw invalidCatalogInput('Không thể chuyển danh mục vào danh mục cha đã lưu trữ.');
    }

    if (oldParentId !== newParentId) {
      await touchCategoryLifecycleFences(category._id, session);
      if (oldParentId) {
        assertConcurrentGuard(
          await Category.updateOne(
            { _id: oldParentId, childCount: { $gt: 0 } },
            { $inc: { childCount: -1, lifecycleVersion: 1 } },
            { session },
          ),
        );
      } else if (category.directProductCount > 0) {
        throw invalidCatalogInput(
          'Hãy chuyển sản phẩm sang danh mục lá khác trước khi chuyển danh mục gốc xuống cấp con.',
        );
      }

      if (newParentId) {
        assertConcurrentGuard(
          await Category.updateOne(
            { _id: newParentId, parentId: null, directProductCount: 0, isArchived: { $ne: true } },
            { $inc: { childCount: 1, lifecycleVersion: 1 } },
            { session },
          ),
        );
      }
      category.parentId = targetParentId ?? null;
    }
    if (input.name !== undefined) category.name = input.name;
    if (oldParentId === newParentId) await touchCategoryLifecycleFences(category._id, session);
    category.lifecycleVersion += 1;
    await category.save({ session });
    updated = asCategoryRecord(category.toObject());
  });

  if (!updated) throw catalogUnavailable();
  return categoryDto(updated);
}

export async function listAdminProducts(query: Record<string, unknown>) {
  const view =
    query.view === undefined || query.view === 'active'
      ? 'active'
      : query.view === 'archived'
        ? 'archived'
        : null;
  if (!view) throw invalidCatalogInput('Danh sách sản phẩm không hợp lệ.');
  const requestedPage = readPage(query.page);
  if (
    query.limit !== undefined &&
    (typeof query.limit !== 'string' || !['10', '20', '50'].includes(query.limit))
  )
    throw invalidCatalogInput('Số dòng mỗi trang không hợp lệ.');
  const pageSize = query.limit === undefined ? PAGE_SIZE : Number(query.limit);
  const filters: Record<string, unknown>[] = [
    view === 'archived' ? { isArchived: true } : { isArchived: { $ne: true } },
  ];
  if (query.businessStatus !== undefined) {
    if (query.businessStatus !== 'ACTIVE' && query.businessStatus !== 'DISCONTINUED')
      throw invalidCatalogInput('Trạng thái sản phẩm không hợp lệ.');
    filters.push({ businessStatus: query.businessStatus });
  }
  if (query.variantActive !== undefined) {
    if (query.variantActive !== 'true' && query.variantActive !== 'false')
      throw invalidCatalogInput('Trạng thái biến thể không hợp lệ.');
    const matching = await Variant.distinct('productId', {
      isActive: query.variantActive === 'true',
      isArchived: { $ne: true },
    }).exec();
    filters.push({ _id: { $in: matching } });
  }
  if (query.categoryId !== undefined) {
    const id = requireObjectId(query.categoryId, 'Danh mục');
    const categories = await loadCategories();
    const matching = categories
      .filter(
        (category) =>
          String(category._id) === id.toHexString() || String(category.parentId ?? '') === id.toHexString(),
      )
      .map((category) => category._id);
    filters.push({ categoryId: { $in: matching } });
  }
  const regex = readSearch(query.q);
  if (regex) {
    const skuProductIds = await searchProductIdsBySku(regex, view === 'archived');
    filters.push({ $or: [{ name: regex }, { productCode: regex }, { _id: { $in: skuProductIds } }] });
  }
  const filter = filters.length ? { $and: filters } : {};
  const totalItems = await Product.countDocuments(filter).exec();
  const page = clampPage(requestedPage, totalItems, pageSize);
  const products = await Product.find(filter)
    .sort(view === 'active' ? { createdAt: -1, _id: -1 } : { name: 1, _id: 1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .lean<ProductRecord[]>()
    .exec();
  const variants = await queryVariantsForProducts(
    products.map((product) => product._id),
    { includeArchived: view === 'archived' },
  );
  const items = products.map((product) => productDto(product, variants.get(String(product._id)) ?? [], true));
  return { items, page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

export async function getAdminProduct(productIdValue: string) {
  const productId = requireObjectId(productIdValue, 'Sản phẩm');
  const product = await Product.findById(productId).lean<ProductRecord>().exec();
  if (!product) throw catalogNotFound();
  const variants = await queryVariantsForProducts([product._id], { includeArchived: false });
  return {
    product: {
      ...productDto(product, variants.get(String(product._id)) ?? [], true),
      ...productEnrichmentDto(product),
    },
  };
}

export async function createProduct(
  value: unknown,
  options: { autoAssignProductCode?: boolean; requireParentCategory?: boolean } = {},
) {
  await requireIndexReadiness();
  await requireTransactionalWrite();
  const productId = new Types.ObjectId();
  const input = parseProductInput(value, productId.toHexString());
  const categoryId = requireObjectId(input.categoryId, 'Danh mục');
  let productCode = options.autoAssignProductCode ? await nextProductCode() : input.productCode;
  if (!productCode) throw invalidCatalogInput('Mã sản phẩm bắt buộc nếu mã không được hệ thống tự cấp.');
  let created: ProductRecord | undefined;

  for (let retry = 0; retry < 8 && !created; retry += 1) {
    let attemptCreated: ProductRecord | undefined;
    try {
      await mongoose.connection.transaction(async (session) => {
        const category = await Category.findById(categoryId)
          .select('+childCount +directProductCount')
          .session(session)
          .lean<CategoryRecord>()
          .exec();
        const categories = await loadCategories(session);
        await assertProductCategorySelectable({
          categoryId,
          category,
          categories,
          requireParent: options.requireParentCategory === true,
          session,
        });
        const slug = await uniqueProductSlug(input.slug, session);
        await attachProductImageAssets(
          [
            ...(input.images?.map((image) => image.url) ?? []),
            ...descriptionImageUrls(input.descriptionContent ?? null),
          ],
          session,
        );
        assertConcurrentGuard(
          await Category.updateOne(
            { _id: categoryId, childCount: 0, isArchived: { $ne: true }, isActive: true },
            { $inc: { directProductCount: 1, lifecycleVersion: 1 } },
            { session },
          ),
        );
        await touchCategoryLifecycleFences(categoryId, session);
        const [product] = await Product.create(
          [
            {
              _id: productId,
              ...input,
              productCode,
              slug,
              images: normalizeImageUrls(input.images ?? []),
              categoryId,
            },
          ],
          { session },
        );
        attemptCreated = product.toObject() as ProductRecord;
      });
      created = attemptCreated;
    } catch (error) {
      const field = duplicateKeyField(error);
      if (field === 'slug' && retry < 7) continue;
      if (field === 'productCode' && options.autoAssignProductCode && retry < 7) {
        productCode = await nextProductCode();
        continue;
      }
      throw error;
    }
  }
  if (!created) throw catalogUnavailable();
  return { ...productDto(created, [], true, true), ...productEnrichmentDto(created) };
}

export async function updateProduct(
  productIdValue: string,
  value: unknown,
  options: { requireParentCategory?: boolean } = {},
) {
  await requireIndexReadiness();
  const productId = requireObjectId(productIdValue, 'Sản phẩm');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidCatalogInput();
  const input = value as Record<string, unknown>;
  const existingProduct = await Product.findById(productId)
    .select('categoryId productCode')
    .lean<{ categoryId: Types.ObjectId; productCode: string }>()
    .exec();
  if (!existingProduct) throw catalogNotFound();
  if (
    input.productCode !== undefined &&
    readText(input.productCode, 'Mã sản phẩm', 100) !== existingProduct.productCode
  ) {
    throw new CatalogError(400, 'PRODUCT_CODE_IMMUTABLE', 'Mã sản phẩm được giữ nguyên sau khi tạo.');
  }
  const targetCategoryId =
    input.categoryId === undefined ? null : requireObjectId(input.categoryId, 'Danh mục');
  const normalizedImages =
    input.images === undefined ? undefined : normalizeImageUrls(readImages(input.images));
  const requestedSlug =
    input.slug === undefined ? undefined : readText(input.slug, 'Slug', 160).toLowerCase();
  const enrichment = parseProductEnrichmentInput(input, {
    partial: true,
    excludeProductId: productId.toHexString(),
  });
  const descriptionContent =
    input.descriptionContent === undefined ? undefined : parseProductDescription(input.descriptionContent);
  await requireTransactionalWrite();
  let updated: ProductRecord | undefined;

  await mongoose.connection.transaction(async (session) => {
    const product = await Product.findById(productId).session(session).exec();
    if (!product) throw catalogNotFound();
    const previousDescriptionImages = descriptionImageUrls(
      product.descriptionContent as ProductDescriptionDocument | null,
    );
    const sourceCategoryId = product.categoryId;
    const categoryChanged = targetCategoryId !== null && !targetCategoryId.equals(sourceCategoryId);
    const nextCategoryId = categoryChanged && targetCategoryId ? targetCategoryId : sourceCategoryId;
    await touchCategoryLifecycleFences(sourceCategoryId, session);
    if (categoryChanged) await touchCategoryLifecycleFences(nextCategoryId, session);
    const categories = await loadCategories(session);
    const targetCategory = await Category.findById(nextCategoryId)
      .select('+childCount +directProductCount')
      .session(session)
      .lean<CategoryRecord>()
      .exec();
    await assertProductCategorySelectable({
      categoryId: nextCategoryId,
      category: targetCategory,
      categories,
      requireParent: categoryChanged ? options.requireParentCategory === true : false,
      session,
    });

    if (input.name !== undefined) product.name = readText(input.name, 'Tên sản phẩm');
    if (requestedSlug !== undefined && requestedSlug !== product.slug) {
      const newSlug = normalizeProductSlug(requestedSlug);
      const slugConflict = await Product.exists({ _id: { $ne: productId }, slug: newSlug })
        .session(session)
        .exec();
      if (slugConflict)
        throw new CatalogError(
          409,
          'CATALOG_IDENTIFIER_CONFLICT',
          'Slug đã được sử dụng bởi sản phẩm khác.',
          { field: 'slug' },
        );
      product.slug = newSlug;
    }
    if (descriptionContent !== undefined) {
      product.set('descriptionContent', descriptionContent);
      product.description = descriptionContent
        ? descriptionPlainText(descriptionContent)
        : readOptionalText(input.description, 'Mô tả');
    } else if (input.description !== undefined) {
      product.description = readOptionalText(input.description, 'Mô tả');
      product.set('descriptionContent', null);
    }
    if (enrichment.shortDescription !== undefined) product.shortDescription = enrichment.shortDescription;
    if (enrichment.highlights !== undefined) product.highlights = enrichment.highlights;
    if (enrichment.specifications !== undefined) product.set('specifications', enrichment.specifications);
    if (input.businessStatus !== undefined) {
      if (input.businessStatus !== 'ACTIVE' && input.businessStatus !== 'DISCONTINUED')
        throw invalidCatalogInput('Trạng thái kinh doanh không hợp lệ.');
      product.businessStatus = input.businessStatus;
    }
    if (normalizedImages !== undefined || descriptionContent !== undefined) {
      await attachProductImageAssets(
        [
          ...(normalizedImages ?? product.images).map((image) => image.url),
          ...descriptionImageUrls(product.descriptionContent as ProductDescriptionDocument | null),
        ],
        session,
        [...product.images.map((image) => image.url), ...previousDescriptionImages],
      );
    }
    if (normalizedImages !== undefined) {
      product.set('images', normalizedImages);
    }

    if (categoryChanged && targetCategoryId) {
      const targetId = targetCategoryId;
      const sourceId = String(product.categoryId);
      if (sourceId !== targetId.toHexString()) {
        const target = await Category.findById(targetId)
          .select('+childCount +directProductCount')
          .session(session)
          .lean<CategoryRecord>()
          .exec();
        await assertProductCategorySelectable({
          categoryId: targetId,
          category: target,
          categories,
          requireParent: options.requireParentCategory === true,
          session,
        });
        assertConcurrentGuard(
          await Category.updateOne(
            { _id: product.categoryId, directProductCount: { $gt: 0 } },
            { $inc: { directProductCount: -1, lifecycleVersion: 1 } },
            { session },
          ),
        );
        assertConcurrentGuard(
          await Category.updateOne(
            { _id: targetId, childCount: 0, isArchived: { $ne: true } },
            { $inc: { directProductCount: 1, lifecycleVersion: 1 } },
            { session },
          ),
        );
        product.categoryId = targetId;
      }
    }
    if (input.businessStatus !== undefined || categoryChanged) product.lifecycleVersion += 1;
    await product.save({ session });
    updated = product.toObject() as ProductRecord;
  });
  if (!updated) throw catalogUnavailable();
  const variants = await queryVariantsForProducts([updated._id], { includeArchived: false });
  return {
    ...productDto(updated, variants.get(String(updated._id)) ?? [], true, true),
    ...productEnrichmentDto(updated),
  };
}

export async function createVariant(
  productIdValue: string,
  value: unknown,
  options: { autoAssignSku?: boolean } = {},
) {
  await requireIndexReadiness();
  if (inventoryWriteUnavailable(true))
    throw catalogUnavailable('Chức năng kho chưa sẵn sàng để tạo biến thể mới.');
  const productId = requireObjectId(productIdValue, 'Sản phẩm');
  const input = parseVariantInput(value, false, { autoAssignSku: options.autoAssignSku === true });
  const attributes = input.attributes ?? {};
  const attributeLabels = input.attributeLabels ?? {};
  const attributeIdentity =
    input.attributeIdentity ?? normalizeVariantAttributeMaps(attributes, attributeLabels).identity;
  let created: VariantRecord | undefined;
  let samples: ColorSamples | undefined;
  for (let retry = 0; retry < 8 && !created; retry += 1) {
    let attemptCreated: VariantRecord | undefined;
    try {
      await mongoose.connection.transaction(async (session) => {
        const product = await Product.findById(productId).session(session).exec();
        if (!product) throw catalogNotFound();
        if (product.isArchived === true)
          throw catalogWriteConflict('Không thể thêm SKU vào sản phẩm đã lưu trữ.');
        if (input.colorHex !== undefined)
          product.set(
            'colorSamples',
            changeColorSample(product.colorSamples ?? [], attributes.color, input.colorHex, input.colorValue),
          );
        samples = product.colorSamples ?? undefined;
        product.lifecycleVersion += 1;
        await product.save({ session });
        await touchCategoryLifecycleFences(product.categoryId, session);
        if (input.shippingGroupId) {
          const groupExists = await ShippingGroup.exists({ _id: input.shippingGroupId })
            .session(session)
            .exec();
          if (!groupExists) throw catalogNotFound();
        }
        await assertVariantAttributeSetAvailable({ productId, identity: attributeIdentity, session });
        const sku = options.autoAssignSku ? await nextGeneratedVariantSku(product, session) : input.sku;
        if (!sku) throw invalidCatalogInput('SKU bắt buộc nếu không được hệ thống tự cấp.');
        const [variant] = await Variant.create(
          [
            {
              productId,
              sku,
              attributes: new Map(Object.entries(attributes)),
              attributeLabels: new Map(Object.entries(attributeLabels)),
              priceVnd: parseVnd(input.priceVnd),
              isActive: input.isActive ?? true,
              shippingGroupId: input.shippingGroupId ?? null,
              image: input.image ?? null,
            },
          ],
          { session },
        );
        if (input.image) await attachProductImageAssets([input.image.url], session);
        if (input.shippingGroupId) await advanceShippingConfigFence(`variant-group:${variant._id}`, session);
        await InventoryBalance.create(
          [
            {
              variantId: variant._id,
              onHand: 0n,
              reserved: 0n,
              openingStatus: 'OPENING_PENDING',
            },
          ],
          { session },
        );
        attemptCreated = variant.toObject() as VariantRecord;
      });
      created = attemptCreated;
    } catch (error) {
      if (options.autoAssignSku && duplicateKeyField(error) === 'sku' && retry < 7) continue;
      throw error;
    }
  }
  if (!created) throw catalogUnavailable();
  return variantDto(created, true, true, samples);
}

export async function updateVariant(variantIdValue: string, value: unknown) {
  await requireIndexReadiness();
  const variantId = requireObjectId(variantIdValue, 'Biến thể');
  const input = parseVariantInput(value, true);
  await requireTransactionalWrite();
  let updated: VariantRecord | undefined;
  let samples: ColorSamples | undefined;
  await mongoose.connection.transaction(async (session) => {
    const variant = await Variant.findById(variantId).session(session).exec();
    if (!variant) throw catalogNotFound();
    if (input.sku !== undefined && input.sku !== variant.sku) {
      throw new CatalogError(400, 'SKU_IMMUTABLE', 'SKU được giữ nguyên sau khi tạo.');
    }
    const product = await Product.findById(variant.productId).session(session).exec();
    if (!product) throw catalogNotFound();
    if (input.colorHex !== undefined) {
      const color = input.attributes === undefined ? variant.attributes.get('color') : input.attributes.color;
      product.set(
        'colorSamples',
        changeColorSample(product.colorSamples ?? [], color, input.colorHex, input.colorValue),
      );
    }
    samples = product.colorSamples ?? undefined;
    product.lifecycleVersion += 1;
    await product.save({ session });
    await touchCategoryLifecycleFences(product.categoryId, session);
    if (input.attributes !== undefined || input.attributeLabels !== undefined) {
      const nextAttributes = input.attributes ?? {};
      const nextLabels = input.attributeLabels ?? {};
      const nextIdentity =
        input.attributeIdentity ?? normalizeVariantAttributeMaps(nextAttributes, nextLabels).identity;
      const currentIdentity = variantAttributeIdentity(variant);
      if (nextIdentity !== currentIdentity) {
        await assertVariantAttributeSetAvailable({
          productId: product._id,
          identity: nextIdentity,
          session,
          excludeVariantId: variant._id,
        });
      }
      variant.attributes = new Map(Object.entries(nextAttributes));
      variant.attributeLabels = new Map(Object.entries(nextLabels));
    }
    if (input.priceVnd !== undefined) variant.priceVnd = parseVnd(input.priceVnd);
    if (input.isActive !== undefined) variant.isActive = input.isActive;
    if (input.shippingGroupId !== undefined) {
      await assignVariantShippingGroupInTransaction(
        variant._id,
        input.shippingGroupId ?? null,
        session,
        variant,
      );
    }
    if (input.image !== undefined) {
      if (input.image)
        await attachProductImageAssets([input.image.url], session, variant.image ? [variant.image.url] : []);
      variant.image = input.image;
    }
    variant.lifecycleVersion += 1;
    await variant.save({ session });
    updated = variant.toObject() as VariantRecord;
  });
  if (!updated) throw catalogUnavailable();
  return variantDto(updated, true, true, samples);
}

const PRODUCT_CODE_SEQUENCE_ID = 'catalog-product-code';
const SKU_SEQUENCE_PREFIX = 'variant:';

function duplicateKeyField(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 11000) return null;
  const keyPattern =
    'keyPattern' in error && error.keyPattern && typeof error.keyPattern === 'object'
      ? (error.keyPattern as Record<string, unknown>)
      : {};
  return typeof keyPattern.productCode === 'number' || 'productCode' in keyPattern
    ? 'productCode'
    : typeof keyPattern.slug === 'number' || 'slug' in keyPattern
      ? 'slug'
      : typeof keyPattern.sku === 'number' || 'sku' in keyPattern
        ? 'sku'
        : null;
}

async function nextCatalogSequenceValue(sequenceId: string, session?: ClientSession): Promise<number> {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    try {
      await CatalogIdentifierSequence.updateOne(
        { _id: sequenceId },
        { $setOnInsert: { value: 0 } },
        { upsert: true, ...(session ? { session } : {}) },
      ).exec();
    } catch (error) {
      // Two app instances can race to create the singleton; the losing upsert retries its atomic increment.
      if (session) throw error;
      if (
        duplicateKeyField(error) !== null ||
        !error ||
        typeof error !== 'object' ||
        !('code' in error) ||
        error.code !== 11000
      )
        throw error;
    }
    const counter = await CatalogIdentifierSequence.findOneAndUpdate(
      { _id: sequenceId },
      { $inc: { value: 1 } },
      { returnDocument: 'after', ...(session ? { session } : {}) },
    )
      .lean<{ value: number }>()
      .exec();
    if (!counter || !Number.isSafeInteger(counter.value) || counter.value < 1)
      throw catalogUnavailable('Không thể cấp thêm mã catalog. Hãy thử lại sau.');
    return counter.value;
  }
  throw catalogUnavailable('Không thể cấp thêm mã catalog. Hãy thử lại sau.');
}

async function nextProductCode(): Promise<string> {
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const candidate = formatProductCode(await nextCatalogSequenceValue(PRODUCT_CODE_SEQUENCE_ID));
    if (!(await Product.exists({ productCode: candidate }).exec())) return candidate;
  }
  throw catalogUnavailable('Không thể cấp mã sản phẩm duy nhất. Hãy thử lại sau.');
}

async function nextGeneratedVariantSku(
  product: InstanceType<typeof Product>,
  session: ClientSession,
): Promise<string> {
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const sequence = await nextCatalogSequenceValue(`${SKU_SEQUENCE_PREFIX}${product._id}`, session);
    const candidate = `${product.productCode}-V${String(sequence).padStart(3, '0')}`;
    if (candidate.length > 200)
      throw catalogUnavailable('ProductCode quá dài để cấp SKU tự động. Hãy liên hệ hỗ trợ.');
    if (!(await Variant.exists({ sku: candidate }).session(session).exec())) return candidate;
  }
  throw catalogUnavailable('Không thể cấp SKU duy nhất cho sản phẩm. Hãy thử lại sau.');
}

async function uniqueProductSlug(
  baseSlug: string,
  session: ClientSession,
  excludeId?: Types.ObjectId,
): Promise<string> {
  for (let suffix = 1; suffix <= 10_000; suffix += 1) {
    const candidate = productSlugCandidate(baseSlug, suffix);
    const filter: Record<string, unknown> = { slug: candidate };
    if (excludeId) filter._id = { $ne: excludeId };
    if (!(await Product.exists(filter).session(session).exec())) return candidate;
  }
  throw catalogUnavailable('Không thể tạo slug duy nhất cho sản phẩm. Hãy đổi tên hoặc slug rồi thử lại.');
}

async function assertProductCategorySelectable(input: {
  categoryId: Types.ObjectId;
  category: CategoryRecord | null;
  categories: CategoryRecord[];
  requireParent: boolean;
  session: ClientSession;
}): Promise<void> {
  const { categoryId, category, categories, requireParent } = input;
  if (!category) throw catalogNotFound();
  if (
    (category.childCount ?? 0) > 0 ||
    (await Category.exists({ parentId: categoryId }).session(input.session).exec())
  ) {
    throw new CatalogError(
      409,
      'PRODUCT_CATEGORY_UNAVAILABLE',
      'Danh mục vừa có danh mục con. Chọn một danh mục cấp cuối khác.',
    );
  }
  if (
    category.isArchived === true ||
    !isCategoryPathActive(categoryId, categories) ||
    isCategoryPathArchived(categoryId, categories)
  ) {
    throw new CatalogError(
      409,
      'PRODUCT_CATEGORY_UNAVAILABLE',
      'Danh mục đã bị ẩn/lưu trữ. Hãy chọn một danh mục đang khả dụng.',
    );
  }
  if (!category.parentId) {
    if (requireParent)
      throw new CatalogError(
        409,
        'PRODUCT_CATEGORY_UNAVAILABLE',
        'Hãy chọn danh mục cấp cuối thuộc một danh mục cha đang khả dụng.',
      );
    return;
  }
  const parent = categories.find((item) => String(item._id) === String(category.parentId));
  if (!parent || parent.parentId || parent.isArchived === true || !parent.isActive) {
    throw new CatalogError(
      409,
      'PRODUCT_CATEGORY_UNAVAILABLE',
      'Danh mục cha không còn khả dụng. Hãy chọn danh mục cấp cuối khác.',
    );
  }
}

function variantAttributeIdentity(variant: {
  attributes: Map<string, string> | Record<string, string>;
  attributeLabels?: Map<string, string> | Record<string, string>;
}): string {
  return normalizeStoredVariantAttributes(variant.attributes, variant.attributeLabels).identity;
}

interface StoredVariantAttributes {
  _id: Types.ObjectId;
  sku: string;
  attributes: Map<string, string> | Record<string, string>;
  attributeLabels?: Map<string, string> | Record<string, string>;
  isArchived?: boolean;
}

async function assertVariantAttributeSetAvailable(input: {
  productId: Types.ObjectId;
  identity: string;
  session: ClientSession;
  excludeVariantId?: Types.ObjectId;
}): Promise<void> {
  const variants = await Variant.find({
    productId: input.productId,
    ...(input.excludeVariantId ? { _id: { $ne: input.excludeVariantId } } : {}),
  })
    .select('sku attributes attributeLabels isArchived')
    .session(input.session)
    .lean<StoredVariantAttributes[]>()
    .exec();
  const duplicate = variants.find((variant) => variantAttributeIdentity(variant) === input.identity);
  if (!duplicate) return;
  if (duplicate.isArchived === true) {
    throw new CatalogError(
      409,
      'VARIANT_ATTRIBUTES_ARCHIVED',
      `Bộ thuộc tính này thuộc SKU ${duplicate.sku} đã lưu trữ. Hãy khôi phục SKU đó thay vì tạo thêm.`,
      {
        variantId: String(duplicate._id),
        sku: duplicate.sku,
      },
    );
  }
  throw new CatalogError(
    409,
    'VARIANT_ATTRIBUTES_DUPLICATE',
    `Bộ thuộc tính này đã được dùng bởi SKU ${duplicate.sku}.`,
  );
}

export async function assignVariantShippingGroupInTransaction(
  variantId: Types.ObjectId,
  shippingGroupId: string | null,
  session: mongoose.ClientSession,
  existingVariant?: InstanceType<typeof Variant>,
): Promise<void> {
  const variant = existingVariant ?? (await Variant.findById(variantId).session(session).exec());
  if (!variant) throw catalogNotFound();
  const normalizedGroupId = shippingGroupId
    ? requireObjectId(shippingGroupId, 'Nhóm vận chuyển').toHexString()
    : null;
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

export async function listAdminArchivedCategoriesPage(query: Record<string, unknown>) {
  return listAdminArchivedCategories(query);
}

export async function listAdminVariantPage(query: Record<string, unknown>) {
  return listAdminVariants(query);
}

export async function listAdminLifecycleEventPage(query: Record<string, unknown>) {
  return listAdminLifecycleEvents(query);
}

export function isCatalogError(error: unknown): error is CatalogError {
  return error instanceof CatalogError;
}
