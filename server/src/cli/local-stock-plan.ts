import { createHash } from 'node:crypto';

export type LocalStockSku = { id: string; productId: string; productCode: string; sku: string };
export type LocalStockLine = {
  productId: string;
  productCode: string;
  variantId: string;
  sku: string;
  quantity: number;
  productTotal: number;
};

export function buildLocalStockPlan(variants: LocalStockSku[]): LocalStockLine[] {
  const byProduct = new Map<string, LocalStockSku[]>();
  for (const variant of variants) {
    const group = byProduct.get(variant.productId) ?? [];
    group.push(variant);
    byProduct.set(variant.productId, group);
  }
  if (
    variants.length !== 234 ||
    byProduct.size !== 100 ||
    new Set(variants.map((variant) => variant.sku)).size !== variants.length
  )
    throw new Error('Expected 100 products and 234 distinct local SKU.');
  const plan: LocalStockLine[] = [];
  for (const [productId, group] of [...byProduct].sort((a, b) =>
    a[1][0]!.productCode.localeCompare(b[1][0]!.productCode, 'en'),
  )) {
    group.sort((a, b) => a.sku.localeCompare(b.sku, 'en'));
    if (
      ![2, 3].includes(group.length) ||
      new Set(group.map((item) => item.productCode)).size !== 1 ||
      group.some((item, index) => item.sku !== `${item.productCode}-V${String(index + 1).padStart(2, '0')}`)
    )
      throw new Error(`Invalid SKU group: ${productId}.`);
    const code = group[0]!.productCode;
    const total = 10 + (createHash('sha256').update(code).digest()[1]! % 11);
    for (const [index, variant] of group.entries()) {
      plan.push({
        productId,
        productCode: code,
        variantId: variant.id,
        sku: variant.sku,
        quantity: Math.floor(total / group.length) + (index < total % group.length ? 1 : 0),
        productTotal: total,
      });
    }
  }
  if (plan.length !== 234) throw new Error('Incomplete stock plan.');
  return plan;
}

export function localStockPlanHash(plan: LocalStockLine[]): string {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex');
}
