import type { CartRecord } from '../models/Cart.js';

export const CART_AVAILABILITY_STATES = [
  'AVAILABLE',
  'INSUFFICIENT_STOCK',
  'STOCK_NOT_INITIALIZED',
  'VARIANT_INACTIVE',
  'VARIANT_ARCHIVED',
  'PRODUCT_DISCONTINUED',
  'PRODUCT_ARCHIVED',
  'CATEGORY_UNAVAILABLE',
  'VARIANT_MISSING',
] as const;

export type CartAvailabilityState = (typeof CART_AVAILABILITY_STATES)[number];

export interface CartLineDto {
  variantId: string;
  image: { url: string; altText: string } | null;
  sku: string;
  productName: string;
  productSlug: string;
  variantAttributes: Record<string, string>;
  variantAttributeLabels?: Record<string, string>;
  quantity: string;
  unitPriceVnd: string | null;
  lineTotalVnd: string | null;
  priceAtAddVnd: string;
  availability: { state: CartAvailabilityState; availableQuantity: string | null };
  statusMessage: string | null;
}

export interface CartDto {
  owner: 'GUEST' | 'CUSTOMER';
  cartId: string;
  guestContext:
    { state: 'ACTIVE'; reason: null } | { state: 'RESET'; reason: 'PREVIOUS_CONTEXT_UNAVAILABLE' } | null;
  version: number;
  items: CartLineDto[];
  eligibleSubtotalVnd: string;
  excludedUnavailableCount: number;
}

export type CartDtoSource = Pick<CartRecord, 'ownerType' | 'items' | 'version'> & { _id: unknown };

export function serializeCartSnapshot(
  cart: CartDtoSource,
  lines: CartLineDto[],
  guestReset = false,
): CartDto {
  let subtotal = 0n;
  let excludedUnavailableCount = 0;
  for (const line of lines) {
    if (line.unitPriceVnd === null || line.lineTotalVnd === null) {
      excludedUnavailableCount += 1;
      continue;
    }
    subtotal += BigInt(line.lineTotalVnd);
  }

  return {
    owner: cart.ownerType,
    cartId: String(cart._id),
    guestContext:
      cart.ownerType === 'GUEST'
        ? guestReset
          ? { state: 'RESET', reason: 'PREVIOUS_CONTEXT_UNAVAILABLE' }
          : { state: 'ACTIVE', reason: null }
        : null,
    version: cart.version,
    items: lines,
    eligibleSubtotalVnd: subtotal.toString(),
    excludedUnavailableCount,
  };
}
