import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AuthApiError, getCatalogCategories, getCatalogProducts, type CatalogCategory, type CatalogPage, type CatalogProductSummary } from '../api';
import CatalogLayout from './CatalogLayout';
import { BrokenImageFallback, CatalogEmpty, CatalogError, CatalogImage, CatalogLoading } from './CatalogStates';

function flattenCategories(categories: CatalogCategory[], depth = 0): Array<CatalogCategory & { depth: number }> {
  return categories.flatMap((category) => [
    { ...category, depth },
    ...flattenCategories(category.children, depth + 1),
  ]);
}

function formatVnd(value: string | null): string {
  return value === null ? 'Chưa có giá' : `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

export default function CustomerCatalogPage() {
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [pageData, setPageData] = useState<CatalogPage<CatalogProductSummary> | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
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

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setQuery(searchInput.trim());
  };

  return (
    <CatalogLayout>
      <section className="mx-auto max-w-screen-2xl px-4 pb-8 pt-10 sm:px-6 lg:px-8 lg:pt-14">
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-walnut">Danh mục nội thất</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Tìm món đồ hợp với không gian sống</h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-secondary-text">Duyệt theo danh mục hoặc tìm theo tên, mã sản phẩm và SKU. Giá hiển thị theo biến thể.</p>
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside aria-label="Danh mục sản phẩm" className="self-start border-b border-border pb-6 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-6">
            <h2 className="text-base font-semibold">Danh mục</h2>
            <label htmlFor="catalog-category" className="sr-only">Lọc theo danh mục</label>
            <select id="catalog-category" value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setPage(1); }} className="mt-3 min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <option value="">Tất cả danh mục</option>
              {flattenCategories(categories).map((category) => (
                <option key={category.id} value={category.id}>{'　'.repeat(category.depth)}{category.name}</option>
              ))}
            </select>
          </aside>

          <div className="min-w-0">
            <form onSubmit={submitSearch} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div>
                <label htmlFor="catalog-search" className="mb-2 block text-sm font-medium">Tìm sản phẩm</label>
                <input id="catalog-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} maxLength={100} placeholder="Tên, mã sản phẩm hoặc SKU" className="min-h-12 w-full rounded-md border border-input bg-surface px-4 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
              </div>
              <button type="submit" className="min-h-12 self-end rounded-md bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Tìm kiếm</button>
            </form>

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
                <ul className="mt-6 grid gap-x-5 gap-y-9 sm:grid-cols-2 xl:grid-cols-3">
                  {pageData.items.map((product) => {
                    const image = product.images[0];
                    return (
                      <li key={product.id} className="min-w-0">
                        <Link to={`/products/${encodeURIComponent(product.slug)}`} className="group block rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
                          <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
                            <CatalogImage src={image?.url} alt={image?.altText ?? `Chưa có ảnh cho ${product.name}`} />
                            {image && <BrokenImageFallback alt={image.altText} className="absolute inset-0 w-full" />}
                          </div>
                          <div className="pt-4">
                            <p className="text-xs text-secondary-text">{product.productCode}</p>
                            <h2 className="mt-1 text-base font-semibold group-hover:text-forest">{product.name}</h2>
                            <p className="mt-2 text-sm font-semibold text-forest">{product.hasPriceRange && <span className="font-normal text-secondary-text">Từ </span>}{formatVnd(product.startingPriceVnd)}</p>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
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
    </CatalogLayout>
  );
}
