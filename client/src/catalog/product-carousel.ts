/** Responsive page size follows the Tailwind breakpoints used by product grids. */
export function pageSizeForWidth(width: number): 1 | 2 | 3 | 4 {
  if (width >= 880) return 4;
  if (width >= 640) return 3;
  if (width >= 328) return 2;
  return 1;
}

/** Split items into non-empty pages so the last slide is never empty. */
export function chunkForCarousel<T>(items: readonly T[], pageSize: number): T[][] {
  if (pageSize < 1 || items.length === 0) return [];
  const pages: T[][] = [];
  for (let start = 0; start < items.length; start += pageSize) {
    pages.push(items.slice(start, start + pageSize));
  }
  return pages;
}

export function clampCarouselPage(page: number, pageCount: number): number {
  if (pageCount <= 0) return 0;
  if (!Number.isFinite(page)) return 0;
  return Math.max(0, Math.min(pageCount - 1, Math.trunc(page)));
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
