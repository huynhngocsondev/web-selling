import type { CatalogCategory } from '../../api';

export interface CategoryTreeRow {
  category: CatalogCategory;
  level: 0 | 1;
}

export function categoryRows(
  categories: CatalogCategory[],
  expandedRootIds: ReadonlySet<string> = new Set(
    categories.filter((root) => root.children.length > 0).map((root) => root.id),
  ),
): CategoryTreeRow[] {
  return categories.flatMap((root) => [
    { category: root, level: 0 as const },
    ...(expandedRootIds.has(root.id)
      ? root.children.map((child) => ({ category: child, level: 1 as const }))
      : []),
  ]);
}

export function paginateCategoryTree(
  categories: CatalogCategory[],
  expandedRootIds: ReadonlySet<string>,
  requestedPage: number,
  pageSize: number,
): { page: number; totalPages: number; totalRoots: number; rows: CategoryTreeRow[] } {
  const totalRoots = categories.length;
  const totalPages = Math.max(1, Math.ceil(totalRoots / pageSize));
  const page = Math.min(Math.max(requestedPage, 1), totalPages);
  const pageRoots = categories.slice((page - 1) * pageSize, page * pageSize);

  return {
    page,
    totalPages,
    totalRoots,
    rows: categoryRows(pageRoots, expandedRootIds),
  };
}
