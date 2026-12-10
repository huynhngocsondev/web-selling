import type {
  CatalogProduct,
  RecentlyViewedItemDto,
  RecentlyViewedMergeResponseDto,
  RecentlyViewedResponseDto,
  SavedProductProjection,
  WishlistItemDto,
  WishlistPageDto,
  WishlistStatusResponseDto,
} from '../api';

function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isProduct(value: unknown): value is CatalogProduct {
  if (!value || typeof value !== 'object') return false;
  const product = value as Record<string, unknown>;
  if (
    !isId(product.id) ||
    typeof product.name !== 'string' ||
    typeof product.productCode !== 'string' ||
    typeof product.slug !== 'string' ||
    !isId(product.categoryId) ||
    (product.businessStatus !== 'ACTIVE' && product.businessStatus !== 'DISCONTINUED') ||
    typeof product.description !== 'string' ||
    !Array.isArray(product.images) ||
    !Array.isArray(product.variants) ||
    !(
      product.startingPriceVnd === null ||
      (typeof product.startingPriceVnd === 'string' && /^(0|[1-9]\d*)$/.test(product.startingPriceVnd))
    ) ||
    typeof product.hasPriceRange !== 'boolean'
  )
    return false;
  const imagesValid = product.images.every(
    (image) =>
      image &&
      typeof image === 'object' &&
      typeof (image as Record<string, unknown>).url === 'string' &&
      typeof (image as Record<string, unknown>).altText === 'string',
  );
  const variantsValid = product.variants.every((variant) => {
    if (!variant || typeof variant !== 'object') return false;
    const item = variant as Record<string, unknown>;
    return (
      isId(item.id) &&
      typeof item.sku === 'string' &&
      item.attributes !== null &&
      typeof item.attributes === 'object' &&
      !Array.isArray(item.attributes) &&
      typeof item.priceVnd === 'string' &&
      /^(0|[1-9]\d*)$/.test(item.priceVnd) &&
      typeof item.isActive === 'boolean'
    );
  });
  return imagesValid && variantsValid;
}

export function isSavedProductProjection(value: unknown): value is SavedProductProjection {
  if (!value || typeof value !== 'object') return false;
  const projection = value as Record<string, unknown>;
  return (
    typeof projection.unavailable === 'boolean' &&
    (projection.product === null || isProduct(projection.product))
  );
}

function isWishlistItem(value: unknown): value is WishlistItemDto {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    isId(item.id) &&
    isId(item.productId) &&
    isIsoDate(item.createdAt) &&
    isSavedProductProjection(item) &&
    (item.product === null || (item.product as CatalogProduct).id === item.productId)
  );
}

export function isWishlistPageDto(value: unknown): value is WishlistPageDto {
  if (!value || typeof value !== 'object') return false;
  const page = value as Record<string, unknown>;
  return (
    Array.isArray(page.items) &&
    page.items.every(isWishlistItem) &&
    Number.isSafeInteger(page.page) &&
    Number(page.page) > 0 &&
    Number.isSafeInteger(page.pageSize) &&
    Number(page.pageSize) > 0 &&
    Number.isSafeInteger(page.totalItems) &&
    Number(page.totalItems) >= 0 &&
    Number.isSafeInteger(page.totalPages) &&
    Number(page.totalPages) >= 0
  );
}

export function isWishlistStatusResponseDto(value: unknown): value is WishlistStatusResponseDto {
  if (!value || typeof value !== 'object') return false;
  const response = value as Record<string, unknown>;
  return (
    Array.isArray(response.items) &&
    response.items.length <= 50 &&
    response.items.every(
      (value) =>
        value !== null &&
        typeof value === 'object' &&
        isId((value as Record<string, unknown>).productId) &&
        typeof (value as Record<string, unknown>).saved === 'boolean',
    )
  );
}

function isRecentlyViewedItem(value: unknown): value is RecentlyViewedItemDto {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    isId(item.productId) &&
    isIsoDate(item.lastViewedAt) &&
    isSavedProductProjection(item) &&
    (item.product === null || (item.product as CatalogProduct).id === item.productId)
  );
}

export function isRecentlyViewedResponseDto(value: unknown): value is RecentlyViewedResponseDto {
  if (!value || typeof value !== 'object') return false;
  const response = value as Record<string, unknown>;
  return (
    Array.isArray(response.items) &&
    response.items.length <= 20 &&
    response.items.every(isRecentlyViewedItem) &&
    Number.isSafeInteger(response.version) &&
    Number(response.version) >= 0
  );
}

export function isRecentlyViewedMergeResponseDto(value: unknown): value is RecentlyViewedMergeResponseDto {
  if (!isRecentlyViewedResponseDto(value)) return false;
  const response = value as RecentlyViewedMergeResponseDto;
  return (
    typeof response.syncAttemptId === 'string' &&
    response.syncAttemptId.length >= 16 &&
    isId(response.targetCustomerId)
  );
}
