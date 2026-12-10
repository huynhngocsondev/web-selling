export type CartOwner = 'GUEST' | 'CUSTOMER';

export type CartAvailabilityState =
  | 'AVAILABLE'
  | 'INSUFFICIENT_STOCK'
  | 'STOCK_NOT_INITIALIZED'
  | 'VARIANT_INACTIVE'
  | 'VARIANT_ARCHIVED'
  | 'PRODUCT_DISCONTINUED'
  | 'PRODUCT_ARCHIVED'
  | 'CATEGORY_UNAVAILABLE'
  | 'VARIANT_MISSING';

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
  owner: CartOwner;
  cartId: string;
  guestContext:
    { state: 'ACTIVE'; reason: null } | { state: 'RESET'; reason: 'PREVIOUS_CONTEXT_UNAVAILABLE' } | null;
  version: number;
  items: CartLineDto[];
  eligibleSubtotalVnd: string;
  excludedUnavailableCount: number;
}

const objectIdPattern = /^[0-9a-f]{24}$/i;
const positiveInt64Pattern = /^[1-9]\d*$/;
const nonNegativeInt64Pattern = /^(0|[1-9]\d*)$/;
const nonNegativeMoneyPattern = /^(0|[1-9]\d{0,39})$/;
const maxInt64 = 9_223_372_036_854_775_807n;
const availabilityStates = new Set<CartAvailabilityState>([
  'AVAILABLE',
  'INSUFFICIENT_STOCK',
  'STOCK_NOT_INITIALIZED',
  'VARIANT_INACTIVE',
  'VARIANT_ARCHIVED',
  'PRODUCT_DISCONTINUED',
  'PRODUCT_ARCHIVED',
  'CATEGORY_UNAVAILABLE',
  'VARIANT_MISSING',
]);

function isNonNegativeInt64(value: unknown): value is string {
  if (typeof value !== 'string' || !nonNegativeInt64Pattern.test(value)) return false;
  try {
    return BigInt(value) <= maxInt64;
  } catch {
    return false;
  }
}

function isPositiveInt64(value: unknown): value is string {
  if (typeof value !== 'string' || !positiveInt64Pattern.test(value)) return false;
  try {
    return BigInt(value) <= maxInt64;
  } catch {
    return false;
  }
}

function isMoneyAmount(value: unknown): value is string {
  return typeof value === 'string' && nonNegativeMoneyPattern.test(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === 'string')
  );
}

function isCartLine(value: unknown): value is CartLineDto {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  const image = item.image;
  const validImage =
    image === null ||
    (typeof image === 'object' &&
      image !== null &&
      !Array.isArray(image) &&
      typeof (image as Record<string, unknown>).url === 'string' &&
      typeof (image as Record<string, unknown>).altText === 'string');
  const availability = item.availability;
  if (typeof availability !== 'object' || availability === null || Array.isArray(availability)) return false;
  const state = (availability as Record<string, unknown>).state;
  const availableQuantity = (availability as Record<string, unknown>).availableQuantity;
  if (typeof state !== 'string' || !availabilityStates.has(state as CartAvailabilityState)) return false;
  if (!isPositiveInt64(item.quantity)) return false;
  if (availableQuantity !== null && !isNonNegativeInt64(availableQuantity)) return false;

  const currentPriceValid = item.unitPriceVnd === null || isNonNegativeInt64(item.unitPriceVnd);
  const lineTotalValid = item.lineTotalVnd === null || isMoneyAmount(item.lineTotalVnd);
  if (!currentPriceValid || !lineTotalValid || (item.unitPriceVnd === null) !== (item.lineTotalVnd === null))
    return false;
  if (item.unitPriceVnd !== null && item.lineTotalVnd !== null) {
    if (
      BigInt(item.unitPriceVnd as string) * BigInt(item.quantity as string) !==
      BigInt(item.lineTotalVnd as string)
    )
      return false;
  }

  return (
    typeof item.variantId === 'string' &&
    objectIdPattern.test(item.variantId) &&
    validImage &&
    typeof item.sku === 'string' &&
    typeof item.productName === 'string' &&
    typeof item.productSlug === 'string' &&
    isStringRecord(item.variantAttributes) &&
    isPositiveInt64(item.quantity) &&
    (item.variantAttributeLabels === undefined || isStringRecord(item.variantAttributeLabels)) &&
    isNonNegativeInt64(item.priceAtAddVnd) &&
    currentPriceValid &&
    lineTotalValid &&
    typeof (availability as Record<string, unknown>).state === 'string' &&
    (item.statusMessage === null || typeof item.statusMessage === 'string')
  );
}

export function isCartDto(value: unknown): value is CartDto {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const cart = value as Record<string, unknown>;
  const owner = cart.owner;
  const guestContext = cart.guestContext;
  const validGuestContext =
    owner === 'GUEST'
      ? typeof guestContext === 'object' &&
        guestContext !== null &&
        !Array.isArray(guestContext) &&
        (((guestContext as Record<string, unknown>).state === 'ACTIVE' &&
          (guestContext as Record<string, unknown>).reason === null) ||
          ((guestContext as Record<string, unknown>).state === 'RESET' &&
            (guestContext as Record<string, unknown>).reason === 'PREVIOUS_CONTEXT_UNAVAILABLE'))
      : owner === 'CUSTOMER' && guestContext === null;

  return (
    (owner === 'GUEST' || owner === 'CUSTOMER') &&
    validGuestContext &&
    typeof cart.cartId === 'string' &&
    objectIdPattern.test(cart.cartId) &&
    typeof cart.version === 'number' &&
    Number.isSafeInteger(cart.version) &&
    cart.version >= 0 &&
    Array.isArray(cart.items) &&
    cart.items.length <= 100 &&
    cart.items.every(isCartLine) &&
    isMoneyAmount(cart.eligibleSubtotalVnd) &&
    typeof cart.excludedUnavailableCount === 'number' &&
    Number.isSafeInteger(cart.excludedUnavailableCount) &&
    cart.excludedUnavailableCount >= 0
  );
}
