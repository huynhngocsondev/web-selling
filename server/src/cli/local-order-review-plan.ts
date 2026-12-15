import { createHash } from 'node:crypto';

export interface PresentationProduct {
  id: string;
  code: string;
  variants: Array<{ id: string; sku: string; priceVnd: string }>;
}

export interface PresentationLine {
  productId: string;
  productCode: string;
  variantId: string;
  sku: string;
  priceVnd: string;
  reviewOrdinal: number;
}

export interface PresentationOrder {
  customerId: string;
  orderOrdinal: number;
  lines: PresentationLine[];
}

/** Read-only allocation. No purchase, payment, inventory or review writes occur here. */
export function buildLocalOrderReviewPlan(
  products: PresentationProduct[],
  customerIds: string[],
): PresentationOrder[] {
  if (
    products.length !== 100 ||
    customerIds.length !== 5 ||
    new Set(customerIds).size !== 5 ||
    products.some(
      (product) =>
        !product.id ||
        !product.code ||
        ![2, 3].includes(product.variants.length) ||
        product.variants.some(
          (variant) => !variant.id || !variant.sku || !/^[1-9]\d*$/.test(variant.priceVnd),
        ),
    ) ||
    new Set(products.map((product) => product.id)).size !== 100 ||
    new Set(products.map((product) => product.code)).size !== 100 ||
    new Set(products.flatMap((product) => product.variants.map((variant) => variant.sku))).size !== 234
  ) {
    throw new Error('Expected 100 distinct products, 234 priced SKU and five distinct local customers.');
  }
  const orderedProducts = [...products].sort((a, b) => a.code.localeCompare(b.code, 'en'));
  const customers = [...customerIds].sort();
  const byCustomer = customers.map(() => [] as PresentationLine[]);
  for (const [productIndex, product] of orderedProducts.entries()) {
    const variants = [...product.variants].sort((a, b) => a.sku.localeCompare(b.sku, 'en'));
    for (let reviewOrdinal = 0; reviewOrdinal < 6; reviewOrdinal += 1) {
      const variant = variants[reviewOrdinal % variants.length]!;
      byCustomer[(productIndex + reviewOrdinal) % customers.length]!.push({
        productId: product.id,
        productCode: product.code,
        variantId: variant.id,
        sku: variant.sku,
        priceVnd: variant.priceVnd,
        reviewOrdinal: reviewOrdinal + 1,
      });
    }
  }
  const plan: PresentationOrder[] = [];
  for (const [customerIndex, lines] of byCustomer.entries()) {
    // Put the repeated purchase after every customer's first pass through the catalog.
    lines.sort(
      (a, b) =>
        Number(a.reviewOrdinal === 6) - Number(b.reviewOrdinal === 6) ||
        a.productCode.localeCompare(b.productCode, 'en'),
    );
    if (lines.length !== 120) throw new Error('Uneven customer allocation.');
    for (let orderOrdinal = 0; orderOrdinal < 20; orderOrdinal += 1) {
      const orderLines = lines.slice(orderOrdinal * 6, (orderOrdinal + 1) * 6);
      if (new Set(orderLines.map((line) => line.productId)).size !== 6) {
        throw new Error('One order may not repeat a product.');
      }
      plan.push({
        customerId: customers[customerIndex]!,
        orderOrdinal: orderOrdinal + 1,
        lines: orderLines,
      });
    }
  }
  if (plan.length !== 100 || plan.reduce((sum, order) => sum + order.lines.length, 0) !== 600) {
    throw new Error('Incomplete presentation allocation.');
  }
  return plan;
}

export function localOrderReviewPlanHash(plan: PresentationOrder[]): string {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex');
}
