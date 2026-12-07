/** Catalog images are display-only on order detail; never replace the order's snapshots. */
export function currentOrderItemImageUrl(variantImage: unknown, productImage: unknown): string | null {
  for (const value of [variantImage, productImage]) {
    if (typeof value !== 'string') continue;
    if (/^\/api\/catalog\/images\/[a-f\d]{24}$/i.test(value)) return value;
    try {
      const url = new URL(value);
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname) return value;
    } catch {
      // Old/missing catalog images should not break the historical order read.
    }
  }
  return null;
}
