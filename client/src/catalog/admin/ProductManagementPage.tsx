import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Pencil, Plus, RefreshCw } from 'lucide-react';
import { AuthApiError, getAdminCatalogCategories, getAdminCatalogProducts, type CatalogCategory, type CatalogPage, type CatalogProduct } from '../../api';
import FormMessage from '../../components/FormMessage';
import { Button } from '../../components/ui/button';
import ListSearchForm from '../../components/ListSearchForm';
import { CatalogEmpty, CatalogLoading } from '../CatalogStates';
import ListPagination from '../../components/ListPagination';
import useListFilterDraft from '../../lib/useListFilterDraft';
import { patchListQuery, readPositivePage } from '../../lib/list-query';

function flatten(categories: CatalogCategory[], depth = 0, parentName = ''): Array<CatalogCategory & { depth: number; parentName: string }> {
  return categories.flatMap((category) => [
    { ...category, depth, parentName },
    ...flatten(category.children, depth + 1, category.name),
  ]);
}

function priceLabel(product: CatalogProduct): string {
  if (product.startingPriceVnd === null) return 'Chưa có giá';
  const amount = `${new Intl.NumberFormat('vi-VN').format(BigInt(product.startingPriceVnd))} ₫`;
  return product.hasPriceRange ? `Từ ${amount}` : amount;
}

export default function ProductManagementPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [data, setData] = useState<CatalogPage<CatalogProduct> | null>(null);
  const query = searchParams.get('q') ?? '';
  const categoryId = searchParams.get('categoryId') ?? '';
  const businessStatusValue = searchParams.get('businessStatus') ?? 'all';
  const businessStatus = businessStatusValue === 'ACTIVE' || businessStatusValue === 'DISCONTINUED' ? businessStatusValue : '';
  const variantActiveValue = searchParams.get('variantActive') ?? 'all';
  const variantActive = variantActiveValue === 'true' || variantActiveValue === 'false' ? variantActiveValue : '';
  const page = readPositivePage(searchParams.get('page'));
  const [filterDraft, setFilterDraft] = useListFilterDraft({
    q: query,
    categoryId,
    businessStatus: businessStatus ?? '',
    variantActive: variantActive ?? '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void Promise.all([
        getAdminCatalogCategories(),
        getAdminCatalogProducts({
          q: query,
          categoryId,
          businessStatus: businessStatus ? businessStatus as 'ACTIVE' | 'DISCONTINUED' : undefined,
          variantActive: variantActive ? variantActive === 'true' : undefined,
          page,
        }),
      ]).then(([nextCategories, nextData]) => {
        if (!current) return;
        setCategories(nextCategories);
        setData(nextData);
        if (nextData.page !== page) patchListQuery(setSearchParams, { page: nextData.page }, null);
      }).catch((reason: unknown) => {
        if (current) { setData(null); setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được danh sách sản phẩm.'); }
      }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [query, categoryId, businessStatus, variantActive, page, reload, setSearchParams]);

  const clearFilters = () => {
    setFilterDraft({ q: '', categoryId: '', businessStatus: '', variantActive: '' });
    setSearchParams((current) => { const next = new URLSearchParams(current); for (const key of ['q', 'categoryId', 'businessStatus', 'variantActive', 'page']) next.delete(key); return next; }, { replace: true });
  };

  const applyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (next.q === query && next.categoryId === categoryId && next.businessStatus === (businessStatus ?? '') && next.variantActive === (variantActive ?? '') && page === 1 && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, {
      q: next.q || undefined,
      categoryId: next.categoryId || undefined,
      businessStatus: next.businessStatus || undefined,
      variantActive: next.variantActive || undefined,
    });
  };

  return (
      <div className="mx-auto max-w-screen-2xl">
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
          <div><h1 className="text-3xl font-semibold tracking-tight text-ink">Sản phẩm</h1><p className="mt-2 text-sm text-secondary-text">Tìm và chỉnh sửa sản phẩm cùng các biến thể SKU.</p></div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)} className="min-h-11"><RefreshCw aria-hidden="true" />Tải lại</Button>
            <Button asChild className="min-h-11"><Link to={`/admin/catalog/products/new${location.search}`}><Plus aria-hidden="true" />Tạo sản phẩm</Link></Button>
          </div>
        </div>
        {error && <div className="mt-5"><FormMessage title="Chưa tải được danh sách" message={error} /></div>}

        <section aria-labelledby="admin-product-filters-heading" className="mt-6 border border-border bg-surface p-4 sm:p-5">
          <h2 id="admin-product-filters-heading" className="text-base font-semibold text-ink">Bộ lọc sản phẩm</h2>
          <ListSearchForm id="admin-product-search" label="Tìm theo tên, mã hoặc SKU" value={filterDraft.q} onChange={(q) => setFilterDraft((current) => ({ ...current, q }))} onSubmit={applyFilters} onClear={clearFilters} clearDisabled={!filterDraft.q && !filterDraft.categoryId && !filterDraft.businessStatus && !filterDraft.variantActive && !query && !categoryId && !businessStatus && !variantActive} className="mt-4" fieldsClassName="md:grid-cols-2 xl:grid-cols-[minmax(19rem,1.4fr)_repeat(3,minmax(9rem,1fr))]">
           <div>
            <label htmlFor="admin-product-category" className="mb-2 block text-sm font-medium">Danh mục</label>
              <select id="admin-product-category" value={filterDraft.categoryId} onChange={(event) => setFilterDraft((current) => ({ ...current, categoryId: event.target.value }))} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <option value="">Tất cả</option>{flatten(categories).map((category) => <option key={category.id} value={category.id}>{category.depth > 0 ? `${category.parentName} / ${category.name}` : category.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="admin-product-status" className="mb-2 block text-sm font-medium">Trạng thái sản phẩm</label>
              <select id="admin-product-status" value={filterDraft.businessStatus} onChange={(event) => setFilterDraft((current) => ({ ...current, businessStatus: event.target.value }))} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <option value="">Tất cả</option><option value="ACTIVE">Đang kinh doanh</option><option value="DISCONTINUED">Ngừng kinh doanh</option>
            </select>
          </div>
          <div>
            <label htmlFor="admin-variant-status" className="mb-2 block text-sm font-medium">Trạng thái biến thể</label>
              <select id="admin-variant-status" value={filterDraft.variantActive} onChange={(event) => setFilterDraft((current) => ({ ...current, variantActive: event.target.value }))} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <option value="">Tất cả</option><option value="true">Có biến thể đang hoạt động</option><option value="false">Có biến thể không hoạt động</option>
            </select>
          </div>
          </ListSearchForm>
        </section>

        <section aria-labelledby="admin-products-list-heading" className="mt-6 min-w-0 border border-border bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border pb-3">
            <h2 id="admin-products-list-heading" className="text-base font-semibold text-ink">Danh sách sản phẩm</h2>
              {data && <p className="m-0 text-sm text-secondary-text" aria-live="polite">{data.totalItems} sản phẩm</p>}
          </div>
          {loading ? <CatalogLoading /> : !data?.items.length ? <div className="mt-5"><CatalogEmpty>Chưa có sản phẩm phù hợp với bộ lọc.</CatalogEmpty></div> : (
            <>
              <ul className="mt-5 grid gap-3 lg:hidden">
                {data.items.map((product) => {
                  const category = flatten(categories).find((item) => item.id === product.categoryId);
                  return <li key={product.id} className="min-w-0 border border-border bg-surface p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0"><p className="mb-1 text-xs text-secondary-text">Tên sản phẩm</p><p className="break-words font-semibold text-ink">{product.name}</p><p className="mt-1 text-xs text-secondary-text">Mã: {product.productCode}</p></div>
                      <div className="shrink-0"><p className="mb-1 text-xs text-secondary-text">Trạng thái</p><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${product.businessStatus === 'ACTIVE' ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{product.businessStatus === 'ACTIVE' ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}</span></div>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-3 text-sm">
                      <div><dt className="text-xs text-secondary-text">Danh mục</dt><dd className="mt-1 break-words text-ink">{category?.name ?? 'Danh mục không xác định'}</dd></div>
                      <div><dt className="text-xs text-secondary-text">Giá thấp nhất</dt><dd className="mt-1 text-ink">{priceLabel(product)}</dd></div>
                      <div><dt className="text-xs text-secondary-text">Biến thể SKU</dt><dd className="mt-1 text-ink">{product.variants.length}</dd></div>
                    </dl>
                    <div className="mt-3 border-t border-line pt-3">
                      <p className="mb-2 text-xs font-medium text-secondary-text">Thao tác</p>
                       <Button asChild size="sm" variant="outline" className="min-h-11"><Link to={`/admin/catalog/products/${product.id}${location.search}`}><Pencil aria-hidden="true" />Sửa sản phẩm</Link></Button>
                    </div>
                  </li>;
                })}
              </ul>
              <div className="mt-5 hidden overflow-x-auto border-y border-border lg:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="bg-surface-muted text-secondary-text"><tr><th scope="col" className="w-[34%] px-4 py-3 font-medium">Sản phẩm</th><th scope="col" className="w-[20%] px-4 py-3 font-medium">Danh mục</th><th scope="col" className="w-[17%] px-4 py-3 font-medium">Giá thấp nhất</th><th scope="col" className="w-[17%] px-4 py-3 font-medium">Trạng thái</th><th scope="col" className="w-[12%] px-4 py-3 text-right font-medium">Thao tác</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {data.items.map((product) => {
                      const category = flatten(categories).find((item) => item.id === product.categoryId);
                      return <tr key={product.id}>
                        <td className="px-4 py-4"><span className="block break-words font-semibold text-ink">{product.name}</span><span className="mt-1 block text-xs text-secondary-text">{product.productCode} · {product.variants.length} biến thể SKU</span></td>
                        <td className="px-4 py-4">{category?.name ?? 'Danh mục không xác định'}</td>
                        <td className="px-4 py-4">{priceLabel(product)}</td>
                        <td className="px-4 py-4"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${product.businessStatus === 'ACTIVE' ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{product.businessStatus === 'ACTIVE' ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}</span></td>
                         <td className="px-4 py-3 text-right"><Button asChild size="sm" variant="outline" className="min-h-11"><Link to={`/admin/catalog/products/${product.id}${location.search}`}><Pencil aria-hidden="true" />Sửa</Link></Button></td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
               <ListPagination page={data.page} pageSize={data.pageSize} totalItems={data.totalItems} label="sản phẩm" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />
            </>
          )}
          {!loading && !error && data && data.items.length === 0 && <div className="mt-5"><ListPagination page={data.page} pageSize={data.pageSize} totalItems={data.totalItems} label="sản phẩm" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} /></div>}
        </section>
      </div>
  );
}
