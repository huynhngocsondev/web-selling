export type CatalogArchiveView = 'active' | 'archived';
export type CatalogArchiveType = 'product' | 'sku';

export function readCatalogArchiveView(search: URLSearchParams): CatalogArchiveView {
  return search.get('view') === 'archived' ? 'archived' : 'active';
}

export function readCatalogArchiveType(search: URLSearchParams): CatalogArchiveType {
  return search.get('archiveType') === 'sku' ? 'sku' : 'product';
}

export function applyCatalogListSearch(search: URLSearchParams, draft: string): URLSearchParams {
  const next = new URLSearchParams(search);
  const query = draft.trim();
  if (query) next.set('q', query);
  else next.delete('q');
  next.delete('page');
  return next;
}

export function clearCatalogListSearch(search: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(search);
  next.delete('q');
  next.delete('page');
  return next;
}
