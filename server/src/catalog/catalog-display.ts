export interface PriceVariant {
  priceVnd: bigint;
  isActive: boolean;
}

export function minimumDisplayedPrice(variants: PriceVariant[]): bigint | null {
  let minimum: bigint | null = null;
  for (const variant of variants) {
    if (minimum === null || variant.priceVnd < minimum) minimum = variant.priceVnd;
  }
  return minimum;
}

export function compareDisplayedPrices(
  a: bigint | null,
  b: bigint | null,
  direction: 'asc' | 'desc',
): number {
  if (a === null && b !== null) return 1;
  if (a !== null && b === null) return -1;
  if (a === null || b === null || a === b) return 0;
  const comparison = a < b ? -1 : 1;
  return direction === 'asc' ? comparison : -comparison;
}
