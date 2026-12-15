import { createHash } from 'node:crypto';

export const optionLabel = 'Phối màu (minh họa)';
const options = ['Tông sáng', 'Tông trung tính', 'Tông trầm'] as const;

export type LocalVariantProduct = {
  id: string;
  code: string;
  slug: string;
  category: string;
};
export type LocalVariantPlan = {
  productId: string;
  productCode: string;
  slug: string;
  sku: string;
  option: (typeof options)[number];
  priceVnd: string;
};

function basePrice(category: string): number {
  if (category === 'Sofa góc' || category === 'Sofa điện') return 28_000_000;
  if (category.startsWith('Sofa')) return 18_000_000;
  if (category === 'Armchair') return 7_000_000;
  if (category === 'Ghế ăn') return 3_200_000;
  if (category === 'Bàn ăn') return 12_000_000;
  if (category === 'Bàn nước') return 5_500_000;
  if (category === 'Bàn làm việc') return 7_500_000;
  if (category === 'Giường') return 14_000_000;
  if (category === 'Tủ tivi' || category === 'Tủ rượu') return 9_000_000;
  if (category === 'Tủ đầu giường') return 4_000_000;
  if (category === 'Kệ trưng bày' || category === 'Tủ ly') return 7_000_000;
  throw new Error(`No illustrative price band for category ${category}.`);
}

export function buildLocalVariantPlan(products: LocalVariantProduct[]): LocalVariantPlan[] {
  const sorted = [...products].sort((a, b) => a.code.localeCompare(b.code, 'en'));
  if (
    sorted.length !== 100 ||
    new Set(sorted.map((product) => product.id)).size !== 100 ||
    new Set(sorted.map((product) => product.code)).size !== 100
  ) {
    throw new Error('Expected exactly 100 distinct local products.');
  }
  const plan: LocalVariantPlan[] = [];
  for (const [index, product] of sorted.entries()) {
    if (!/^NX-\d+$/.test(product.code) || !/^[a-z0-9-]+$/.test(product.slug)) {
      throw new Error(`Unexpected local product identity: ${product.slug}.`);
    }
    const jitter = createHash('sha256').update(product.code).digest()[0]! % 9;
    const base = basePrice(product.category) + jitter * 350_000;
    const count = index % 3 === 0 ? 3 : 2;
    for (let ordinal = 0; ordinal < count; ordinal += 1) {
      plan.push({
        productId: product.id,
        productCode: product.code,
        slug: product.slug,
        sku: `${product.code}-V${String(ordinal + 1).padStart(2, '0')}`,
        option: options[ordinal]!,
        priceVnd: String(base + ordinal * 900_000),
      });
    }
  }
  if (plan.length !== 234 || new Set(plan.map((variant) => variant.sku)).size !== 234) {
    throw new Error('Variant plan is incomplete or duplicates SKU.');
  }
  return plan;
}

export function localVariantPlanHash(plan: LocalVariantPlan[]): string {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex');
}
