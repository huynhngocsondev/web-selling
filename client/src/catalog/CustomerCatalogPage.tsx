import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AuthApiError, getCatalogCategories, getCatalogProducts, type CatalogCategory, type CatalogPage, type CatalogProductSummary } from '../api';
import { CatalogEmpty, CatalogError, CatalogLoading } from './CatalogStates';
import ProductCard from './ProductCard';

export default function CustomerCatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [pageData, setPageData] = useState<CatalogPage<CatalogProductSummary> | null>(null);
  const query = searchParams.get('q') ?? '';
  const categoryId = searchParams.get('categoryId') ?? '';
  const [sort, setSort] = useState<'name' | 'price'>('name');
  const [direction, setDirection] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [nextCategories, nextPage] = await Promise.all([
        getCatalogCategories(),
        getCatalogProducts({ q: query, categoryId, sort, direction, page }),
      ]);
      setCategories(nextCategories);
      setPageData(nextPage);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa kết nối được. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setLoading(false);
    }
  }, [query, categoryId, sort, direction, page, reload]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => { setPage(1); }, [query, categoryId]);

  const changeCategory = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('categoryId', value);
    else next.delete('categoryId');
    next.delete('page');
    setSearchParams(next);
    setPage(1);
  };

  const categoryTarget = useCallback((id: string) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set('categoryId', id);
    else next.delete('categoryId');
    next.delete('page');
    return `/products${next.size ? `?${next.toString()}` : ''}`;
  }, [searchParams]);

  return (
      <section className="mx-auto max-w-screen-xl px-4 pb-10 pt-8 sm:px-6 lg:px-8 lg:pt-10">
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-walnut">Khám phá cửa hàng</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Tìm món đồ hợp với không gian sống</h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-secondary-text">Duyệt theo danh mục hoặc tìm theo tên, mã sản phẩm và SKU. Giá hiển thị theo biến thể.</p>
        </div>

        <div className="mt-8 grid gap-7 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
          <aside aria-label="Danh mục sản phẩm" className="self-start border-b border-line pb-5 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-7">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-base font-semibold text-ink">Danh mục</h2>
              <button type="button" onClick={() => changeCategory('')} className="min-h-11 text-sm text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Xóa lọc</button>
            </div>
            <nav aria-label="Cây danh mục sản phẩm" className="mt-2">
              <ul className="grid gap-1">
                {categories.map((category) => (
                  <li key={category.id}>
                    <Link to={categoryTarget(category.id)} aria-current={categoryId === category.id ? 'page' : undefined} className={`flex min-h-11 items-center rounded-sm px-3 text-sm font-semibold underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${categoryId === category.id ? 'bg-surface-muted text-forest' : 'text-ink hover:text-forest hover:decoration-forest'}`}>
                      {category.name}
                    </Link>
                    {category.children.length > 0 && (
                      <ul className="ml-4 grid gap-1 border-l border-line-accent py-1 pl-2">
                        {category.children.map((child) => (
                          <li key={child.id}>
                            <Link to={categoryTarget(child.id)} aria-current={categoryId === child.id ? 'page' : undefined} className={`flex min-h-10 items-center rounded-sm px-3 text-sm underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${categoryId === child.id ? 'bg-surface-muted font-semibold text-forest' : 'text-secondary-text hover:text-forest hover:decoration-forest'}`}>
                              {child.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <div className="min-w-0">
            <div className="mt-5 flex flex-wrap items-end gap-3 border-b border-border pb-4">
              <div>
                <label htmlFor="catalog-sort" className="mb-2 block text-sm font-medium">Sắp xếp theo</label>
                <select id="catalog-sort" value={sort} onChange={(event) => { setSort(event.target.value as 'name' | 'price'); setPage(1); }} className="min-h-11 rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <option value="name">Tên sản phẩm</option>
                  <option value="price">Giá khởi điểm</option>
                </select>
              </div>
              <div>
                <label htmlFor="catalog-direction" className="mb-2 block text-sm font-medium">Thứ tự</label>
                <select id="catalog-direction" value={direction} onChange={(event) => { setDirection(event.target.value as 'asc' | 'desc'); setPage(1); }} className="min-h-11 rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <option value="asc">Tăng dần</option>
                  <option value="desc">Giảm dần</option>
                </select>
              </div>
              {pageData && <p className="ml-auto pb-2 text-sm text-secondary-text" aria-live="polite">{pageData.totalItems} sản phẩm</p>}
            </div>

            {loading ? <CatalogLoading /> : error ? <div className="mt-6"><CatalogError message={error} onRetry={() => setReload((value) => value + 1)} /></div> : !pageData?.items.length ? (
              <div className="mt-6"><CatalogEmpty>Không tìm thấy sản phẩm phù hợp. Thử đổi từ khóa hoặc danh mục.</CatalogEmpty></div>
            ) : (
              <>
                <ul className="mt-6 grid gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
                  {pageData.items.map((product) => <ProductCard key={product.id} product={product} />)}
                </ul>
                <nav aria-label="Phân trang sản phẩm" className="mt-10 flex items-center justify-between border-t border-border pt-5">
                  <button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="min-h-11 rounded-md border border-line px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Trang trước</button>
                  <p aria-live="polite" className="text-sm text-secondary-text">Trang {page} / {pageData.totalPages}</p>
                  <button type="button" disabled={page >= pageData.totalPages} onClick={() => setPage((value) => value + 1)} className="min-h-11 rounded-md border border-line px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Trang sau</button>
                </nav>
              </>
            )}
          </div>
        </div>
      </section>
  );
}
