import { invalidCatalogInput } from './errors.js';

export type CatalogIdentifierField = 'sku' | 'productCode' | 'slug';
export type CatalogIdentifier = Partial<Record<CatalogIdentifierField, string>>;

export function isCatalogRecordArchived(record: { isArchived?: unknown } | null | undefined): boolean {
  return record?.isArchived === true;
}

export function effectiveVariantSellability(input: {
  productBusinessStatus: unknown;
  productArchived: boolean;
  variantActive: boolean;
  variantArchived: boolean;
  categoryPathActive: boolean;
}): boolean {
  return (
    input.productBusinessStatus === 'ACTIVE' &&
    !input.productArchived &&
    input.variantActive &&
    !input.variantArchived &&
    input.categoryPathActive
  );
}

export function categoryBranchArchiveBlocker(input: {
  sellableProductCount: number;
}): 'CATEGORY_HAS_SELLABLE_PRODUCTS' | null {
  return input.sellableProductCount > 0 ? 'CATEGORY_HAS_SELLABLE_PRODUCTS' : null;
}

export function findIdentifierConflict(
  target: CatalogIdentifier,
  candidates: CatalogIdentifier[],
): CatalogIdentifierField | null {
  const fields: CatalogIdentifierField[] = ['sku', 'productCode', 'slug'];
  for (const field of fields) {
    const value = target[field];
    if (value !== undefined && candidates.some((candidate) => candidate[field] === value)) return field;
  }
  return null;
}

export function validateLifecyclePageQuery(value: unknown, label: string): number {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))
    throw invalidCatalogInput(`${label} không hợp lệ.`);
  const page = Number(value);
  if (!Number.isSafeInteger(page) || page > 1_000_000)
    throw invalidCatalogInput(`${label} vượt giới hạn cho phép.`);
  return page;
}
