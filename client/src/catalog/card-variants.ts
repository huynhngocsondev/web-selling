import type { CatalogVariant } from '../api';
import { stableVariantAttributeKey } from './variant-attributes';

function cheapest(pool: CatalogVariant[]) {
  // Preserve the catalog order on ties; prices are integer VND strings.
  return pool.reduce<CatalogVariant | undefined>(
    (best, item) => (!best || BigInt(item.priceVnd) < BigInt(best.priceVnd) ? item : best),
    undefined,
  );
}

export function summarizeVariants(pool: CatalogVariant[]) {
  const active = pool.filter((v) => v.isActive);
  const available = active.filter((v) => v.availability === 'AVAILABLE');
  const unconfirmed = active.filter(
    (v) => v.availability !== 'AVAILABLE' && v.availability !== 'OUT_OF_STOCK',
  );
  const displayVariant = cheapest(available) ?? cheapest(unconfirmed) ?? cheapest(active) ?? cheapest(pool);
  return {
    displayVariant,
    hasRange: available.some((v) => v.priceVnd !== displayVariant?.priceVnd),
    // A second size still needs confirmation even if it is currently sold out.
    directVariant: active.length === 1 ? active[0] : undefined,
    availability: displayVariant?.availability,
    inactive: pool.length > 0 && active.length === 0,
  };
}

export function cardVariants(variants: CatalogVariant[], requestedColor?: string) {
  const visible = variants.filter((v) => !v.isArchived);
  const colorKey = visible
    .flatMap((v) => Object.keys(v.attributes))
    .find((key) => stableVariantAttributeKey(key) === 'color');
  const all = summarizeVariants(visible);
  const selectedColor = requestedColor ?? (colorKey && all.displayVariant?.attributes[colorKey]);
  const pool =
    colorKey && selectedColor ? visible.filter((v) => v.attributes[colorKey] === selectedColor) : visible;
  return { visible, colorKey, selectedColor, ...summarizeVariants(pool) };
}
