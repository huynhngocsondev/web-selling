import type { CatalogImage, CatalogVariant } from '../api';
import i18n from '../i18n';
import { variantAttributeLabel } from './variant-attributes';

export const BASE_VARIANT_GROUP_KEY = '__base__';
export const BASE_VARIANT_VALUE = 'default';

export type VariantSelection = Record<string, string>;
export type VariantAvailability = NonNullable<CatalogVariant['availability']>;
export type VariantOptionDisabledReason = 'INACTIVE';

export interface VariantOption {
  colorHex?: string;
  value: string;
  label: string;
  image: CatalogImage | null;
  availability?: VariantAvailability;
  disabled: boolean;
  disabledReason?: VariantOptionDisabledReason;
}

export interface VariantGroup {
  key: string;
  label: string;
  options: VariantOption[];
}

function hasAttributes(variant: CatalogVariant): boolean {
  return Object.values(variant.attributes ?? {}).some(
    (value) => typeof value === 'string' && value.trim() !== '',
  );
}

function variantCoordinate(variant: CatalogVariant, key: string): string {
  if (key === BASE_VARIANT_GROUP_KEY) return hasAttributes(variant) ? '' : BASE_VARIANT_VALUE;
  const value = variant.attributes?.[key];
  return typeof value === 'string' ? value : '';
}

function availabilityRank(availability: VariantAvailability | undefined): number {
  if (availability === 'AVAILABLE') return 3;
  if (availability === 'STOCK_NOT_CONFIRMED' || availability === undefined) return 2;
  if (availability === 'OUT_OF_STOCK') return 1;
  return 0;
}

/**
 * Build grouped options from the variant data returned by the public catalog API.
 * Groups and option order are derived only from the catalog, never from the
 * current selection, so every option stays visible while choices change. An
 * option is disabled only when all variants carrying it are inactive;
 * out-of-stock / unconfirmed stock remain selectable for information and the
 * caller still blocks add-to-cart.
 */
export function buildVariantGroups(
  variants: CatalogVariant[],
  selection: VariantSelection = {},
  language?: string,
): VariantGroup[] {
  const keys: string[] = [];
  const valuesByKey = new Map<string, string[]>();
  const labelsByKey = new Map<string, string>();
  let hasBaseVariant = false;
  const baseSelected = selection[BASE_VARIANT_GROUP_KEY] === BASE_VARIANT_VALUE;
  const hasAttributeSelection = Object.keys(selection).some((key) => key !== BASE_VARIANT_GROUP_KEY);
  for (const variant of variants) {
    for (const [key, rawValue] of Object.entries(variant.attributes ?? {})) {
      const value = typeof rawValue === 'string' ? rawValue.trim() : '';
      if (!value) continue;
      if (!valuesByKey.has(key)) {
        valuesByKey.set(key, []);
        keys.push(key);
      }
      const values = valuesByKey.get(key)!;
      if (!values.includes(value)) values.push(value);
      if (!labelsByKey.has(key)) {
        const explicit = variant.attributeLabels?.[key]?.trim();
        if (explicit) labelsByKey.set(key, explicit);
      }
    }
    if (!hasAttributes(variant)) hasBaseVariant = true;
  }

  if (hasBaseVariant) keys.push(BASE_VARIANT_GROUP_KEY);

  return keys.map((key) => {
    const values = [...(valuesByKey.get(key) ?? [])];
    const options = values.map((value) => ({ value, label: value }));
    // A fully unattributed variant is represented by its own base group; the
    // not-applicable option is only needed when an attributed variant omits this key.
    if (
      key !== BASE_VARIANT_GROUP_KEY &&
      variants.some((variant) => hasAttributes(variant) && variantCoordinate(variant, key) === '')
    ) {
      options.push({ value: '', label: i18n.t('catalog:attribute.notApplicable', { lng: language }) });
    }
    if (key === BASE_VARIANT_GROUP_KEY)
      options.push({
        value: BASE_VARIANT_VALUE,
        label: i18n.t('catalog:attribute.baseOption', { lng: language }),
      });

    return {
      key,
      label:
        key === BASE_VARIANT_GROUP_KEY
          ? i18n.t('catalog:attribute.baseGroup', { lng: language })
          : variantAttributeLabel(key, Object.fromEntries(labelsByKey), language),
      options: options.map(({ value, label }) => {
        const candidates = variants.filter((variant) => variantCoordinate(variant, key) === value);

        // Keep every option visible, but gray out choices that cannot be combined
        // with the selections already made in the other groups. Out-of-stock or
        // unconfirmed stock remain selectable so the customer can still view the
        // exact SKU/price; only impossible or inactive combinations are disabled.
        let compatibleCandidates = candidates;
        if (key === BASE_VARIANT_GROUP_KEY) {
          if (hasAttributeSelection) compatibleCandidates = [];
        } else if (baseSelected) {
          compatibleCandidates = [];
        } else {
          compatibleCandidates = candidates.filter((variant) =>
            Object.entries(selection).every(([selectedKey, selectedValue]) => {
              if (selectedKey === key || selectedKey === BASE_VARIANT_GROUP_KEY) return true;
              return variantCoordinate(variant, selectedKey) === selectedValue;
            }),
          );
        }

        const activeCandidates = compatibleCandidates.filter((variant) => variant.isActive);
        const representativePool = activeCandidates.length ? activeCandidates : compatibleCandidates;
        const withImage =
          (activeCandidates.length ? activeCandidates : compatibleCandidates).find(
            (variant) => variant.image,
          ) ?? candidates.find((variant) => variant.image);
        const representative =
          [...representativePool].sort(
            (left, right) => availabilityRank(right.availability) - availabilityRank(left.availability),
          )[0] ?? candidates[0];

        const disabled = compatibleCandidates.length === 0 || activeCandidates.length === 0;
        const disabledReason =
          compatibleCandidates.length > 0 && activeCandidates.length === 0 ? 'INACTIVE' : undefined;

        return {
          value,
          label,
          ...(key === 'color' && representative?.colorHex ? { colorHex: representative.colorHex } : {}),
          image: withImage?.image ?? null,
          availability: representative?.availability,
          disabled,
          disabledReason,
        } satisfies VariantOption;
      }),
    };
  });
}

function hasBaseSelection(groups: VariantGroup[], selection: VariantSelection): boolean {
  return (
    selection[BASE_VARIANT_GROUP_KEY] === BASE_VARIANT_VALUE &&
    groups.some((group) => group.key === BASE_VARIANT_GROUP_KEY)
  );
}

/**
 * Clicking a chosen option clears only that group. Other groups keep their
 * choices so selecting or deselecting one attribute never changes another.
 */
export function toggleVariantSelection(
  selection: VariantSelection,
  key: string,
  value: string,
): VariantSelection {
  const next = { ...selection };
  if (next[key] === value) delete next[key];
  else next[key] = value;
  return next;
}

export function isSelectionComplete(groups: VariantGroup[], selection: VariantSelection): boolean {
  if (hasBaseSelection(groups, selection)) return true;
  // The base option is an alternative to the attribute groups, not an extra
  // group the customer must also choose.
  const attributeGroups = groups.filter((group) => group.key !== BASE_VARIANT_GROUP_KEY);
  return (
    attributeGroups.length > 0 &&
    attributeGroups.every((group) => Object.prototype.hasOwnProperty.call(selection, group.key))
  );
}

export function resolveSelectedVariant(
  variants: CatalogVariant[],
  groups: VariantGroup[],
  selection: VariantSelection,
): CatalogVariant | null {
  if (!isSelectionComplete(groups, selection)) return null;
  const applicable = groups.filter((group) => Object.prototype.hasOwnProperty.call(selection, group.key));
  const candidates = variants.filter((variant) =>
    applicable.every((group) => variantCoordinate(variant, group.key) === selection[group.key]),
  );
  return candidates.find((variant) => variant.isActive) ?? candidates[0] ?? null;
}

export function variantAvailabilityLabel(availability: VariantAvailability | undefined): string {
  if (availability === 'AVAILABLE') return i18n.t('catalog:detailParts.available');
  if (availability === 'OUT_OF_STOCK') return i18n.t('catalog:product.outOfStock');
  if (availability === 'STOCK_NOT_CONFIRMED') return i18n.t('catalog:product.stockUnrecorded');
  return i18n.t('catalog:detailParts.availabilityMissing');
}
