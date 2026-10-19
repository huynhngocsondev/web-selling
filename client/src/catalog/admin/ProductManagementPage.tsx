import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AuthApiError, getAdminCatalogCategories, getAdminCatalogProducts, type CatalogCategory, type CatalogPage, type CatalogProduct } from '../../api';
import FormMessage from '../../components/FormMessage';
import CatalogLayout from '../CatalogLayout';
import { CatalogEmpty, CatalogLoading } from '../CatalogStates';

function flatten(categories: CatalogCategory[], depth = 0): Array<CatalogCategory & { depth: number }> {
  return categories.flatMap((category) => [
    { ...category, depth },
    ...flatten(category.children, depth + 1),
  ]);
}

function priceLabel(product: CatalogProduct): string {
  if (product.startingPriceVnd === null) return 'Chưa có giá';
  const amount = `${new Intl.NumberFormat('vi-VN').format(BigInt(product.startingPriceVnd))} ₫`;
  return product.hasPriceRange ? `Từ ${amount}` : amount;
}

export default function ProductManagementPage() {
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [data, setData] = useState<CatalogPage<CatalogProduct> | null>(null);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [businessStatus, setBusinessStatus] = useState('');
  const [variantActive, setVariantActive] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [nextCategories, nextData] = await Promise.all([
        getAdminCatalogCategories(),
        getAdminCatalogProducts({
          q: query,
          categoryId,
          businessStatus: businessStatus ? businessStatus as 'ACTIVE' | 'DISCONTINUED' : undefined,
          variantActive: variantActive ? variantActive === 'true' : undefined,
          page,
        }),
      ]);
      setCategories(nextCategories);
      setData(nextData);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được danh sách sản phẩm.');
    } finally {
      setLoading(false);
    }
  }, [query, categoryId, businessStatus, variantActive, page, reload]);

  useEffect(() => { void load(); }, [load]);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setQuery(queryInput.trim());
  };
  const changeFilter = (setter: (value: string) => void, value: string) => {
    setter(value);
    setPage(1);
  };

  return (
    <CatalogLayout>
      <main className="mx-auto max-w-screen-2xl px-4 py-8 sm:px-6 lg:px-8">
        <nav aria-label="Điều hướng catalog quản trị" className="flex flex-wrap gap-4 text-sm">
          <span aria-current="page" className="min-h-11 content-center font-semibold">Sản phẩm</span>
          <Link to="/admin/catalog/categories" className="min-h-11 content-center text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Danh mục</Link>
        </nav>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div><h1 className="text-3xl font-semibold tracking-tight">Sản phẩm</h1><p className="mt-2 text-sm text-secondary-text">Quản lý thông tin, biến thể và ảnh tham chiếu.</p></div>
          <div className="flex gap-3"><button type="button" onClick={() => setReload((value) => value + 1)} className="min-h-11 rounded-md border border-line px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Tải lại</button><Link to="/admin/catalog/products/new" className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Tạo sản phẩm</Link></div>
        </div>
        {error && <div className="mt-5"><FormMessage title="Chưa tải được danh sách" message={error} /></div>}

        <form onSubmit={submitSearch} className="mt-7 grid gap-4 border-y border-border py-5 md:grid-cols-2 xl:grid-cols-[minmax(15rem,1.4fr)_repeat(3,minmax(10rem,1fr))_auto]">
          <div>
            <label htmlFor="admin-product-search" className="mb-2 block text-sm font-medium">Tìm theo tên, mã hoặc SKU</label>
            <input id="admin-product-search" value={queryInput} onChange={(event) => setQueryInput(event.target.value)} maxLength={100} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
          </div>
          <div>
            <label htmlFor="admin-product-category" className="mb-2 block text-sm font-medium">Danh mục</label>
            <select id="admin-product-category" value={categoryId} onChange={(event) => changeFilter(setCategoryId, event.target.value)} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <option value="">Tất cả</option>{flatten(categories).map((category) => <option key={category.id} value={category.id}>{'　'.repeat(category.depth)}{category.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="admin-product-status" className="mb-2 block text-sm font-medium">Trạng thái sản phẩm</label>
            <select id="admin-product-status" value={businessStatus} onChange={(event) => changeFilter(setBusinessStatus, event.target.value)} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <option value="">Tất cả</option><option value="ACTIVE">Đang kinh doanh</option><option value="DISCONTINUED">Ngừng kinh doanh</option>
            </select>
          </div>
          <div>
            <label htmlFor="admin-variant-status" className="mb-2 block text-sm font-medium">Trạng thái biến thể</label>
            <select id="admin-variant-status" value={variantActive} onChange={(event) => changeFilter(setVariantActive, event.target.value)} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <option value="">Tất cả</option><option value="true">Có biến thể đang hoạt động</option><option value="false">Có biến thể không hoạt động</option>
            </select>
          </div>
          <button type="submit" className="min-h-11 self-end rounded-md border border-forest px-4 text-sm font-semibold text-forest hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Tìm kiếm</button>
        </form>

        {loading ? <CatalogLoading /> : !data?.items.length ? <div className="mt-6"><CatalogEmpty>Chưa có sản phẩm phù hợp với bộ lọc.</CatalogEmpty></div> : (
          <>
            <ul className="mt-5 divide-y divide-border border-y border-border md:hidden">
              {data.items.map((product) => {
                const category = flatten(categories).find((item) => item.id === product.categoryId);
                return <li key={product.id} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><p className="font-semibold">{product.name}</p><p className="mt-1 text-xs text-secondary-text">{product.productCode}</p></div>
                    <span className={`rounded-sm px-2 py-1 text-xs ${product.businessStatus === 'ACTIVE' ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{product.businessStatus === 'ACTIVE' ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}</span>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm"><div><dt className="text-xs text-secondary-text">Danh mục</dt><dd>{category?.name ?? 'Không xác định'}</dd></div><div><dt className="text-xs text-secondary-text">Giá thấp nhất</dt><dd>{priceLabel(product)}</dd></div><div><dt className="text-xs text-secondary-text">Biến thể</dt><dd>{product.variants.length}</dd></div></dl>
                  <Link to={`/admin/catalog/products/${product.id}`} className="mt-3 inline-flex min-h-11 items-center text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Sửa sản phẩm</Link>
                </li>;
              })}
            </ul>
            <div className="mt-5 hidden overflow-hidden border-y border-border md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-secondary-text"><tr><th scope="col" className="px-4 py-3 font-medium">Sản phẩm</th><th scope="col" className="px-4 py-3 font-medium">Danh mục</th><th scope="col" className="px-4 py-3 font-medium">Giá thấp nhất</th><th scope="col" className="px-4 py-3 font-medium">Trạng thái</th><th scope="col" className="px-4 py-3 font-medium">Thao tác</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {data.items.map((product) => {
                    const category = flatten(categories).find((item) => item.id === product.categoryId);
                    return <tr key={product.id}>
                      <td className="px-4 py-4"><span className="block font-semibold">{product.name}</span><span className="mt-1 block text-xs text-secondary-text">{product.productCode} · {product.variants.length} biến thể</span></td>
                      <td className="px-4 py-4">{category?.name ?? 'Danh mục không xác định'}</td>
                      <td className="px-4 py-4">{priceLabel(product)}</td>
                      <td className="px-4 py-4"><span className={`rounded-sm px-2 py-1 text-xs ${product.businessStatus === 'ACTIVE' ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{product.businessStatus === 'ACTIVE' ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}</span></td>
                      <td className="px-4 py-4"><Link to={`/admin/catalog/products/${product.id}`} className="inline-flex min-h-11 items-center text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Sửa</Link></td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <nav aria-label="Phân trang quản trị sản phẩm" className="mt-6 flex items-center justify-between">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="min-h-11 rounded-md border border-line px-4 text-sm disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Trang trước</button>
              <p aria-live="polite" className="text-sm text-secondary-text">Trang {page} / {data.totalPages}</p>
              <button type="button" disabled={page >= data.totalPages} onClick={() => setPage((value) => value + 1)} className="min-h-11 rounded-md border border-line px-4 text-sm disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Trang sau</button>
            </nav>
          </>
        )}
      </main>
    </CatalogLayout>
  );
}
