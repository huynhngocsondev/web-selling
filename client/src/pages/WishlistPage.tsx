import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, Heart } from 'lucide-react';
import { AuthApiError, getCustomerWishlist, removeCustomerWishlistItem, type WishlistPageDto } from '../api';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import ListPagination from '../components/ListPagination';
import { patchListQuery, readPositivePage } from '../lib/list-query';
import ProductCard from '../catalog/ProductCard';
import { CatalogLoading } from '../catalog/CatalogStates';
import SectionHeading from '../components/SectionHeading';

export default function WishlistPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = readPositivePage(searchParams.get('page'));
  const [data, setData] = useState<WishlistPageDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [removePending, setRemovePending] = useState('');

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void getCustomerWishlist({ page, limit: 20 }).then((result) => {
      if (!current) return;
      setData(result);
      if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được danh sách yêu thích.');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page, reload, setSearchParams]);

  async function removeHiddenItem(productId: string) {
    setRemovePending(productId);
    setError('');
    try {
      await removeCustomerWishlistItem(productId);
      setReload((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa bỏ được sản phẩm. Hãy thử lại.');
    } finally { setRemovePending(''); }
  }

  return (
    <section className="mx-auto max-w-screen-xl px-4 pb-12 pt-8 sm:px-6 lg:px-8 lg:pt-10" aria-labelledby="wishlist-heading">
      <SectionHeading icon={<Heart className="size-4" />} title="Sản phẩm yêu thích" titleId="wishlist-heading" description="Những sản phẩm bạn đã lưu để xem lại." level="h1" />
      <Link to="/account" className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <ArrowLeft aria-hidden="true" className="size-4" />
        Quay lại tài khoản
      </Link>

      {error && <div className="mb-5"><FormMessage title="Danh sách chưa sẵn sàng" message={error} action={<Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>Tải lại</Button>} /></div>}
      {loading ? <CatalogLoading>Đang tải sản phẩm yêu thích…</CatalogLoading> : !error && data?.items.length === 0 ? (
        <div className="border border-line bg-surface p-8 text-center sm:p-12">
          <h2 className="text-lg font-semibold text-ink">Bạn chưa lưu sản phẩm nào</h2>
          <p className="mt-2 text-sm text-secondary-text">Khi thấy món đồ phù hợp, chọn “Yêu thích” để lưu tại đây.</p>
          <Link to="/products" className="mt-5 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Khám phá sản phẩm</Link>
        </div>
      ) : !error && data && (
        <>
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.items.map((item) => item.product ? (
              <ProductCard key={item.id} product={item.product} presentation="catalog" onFavoriteChanged={() => setReload((value) => value + 1)} />
            ) : (
              <li key={item.id} className="flex min-h-48 flex-col justify-between gap-5 border border-line bg-surface p-5">
                <div>
                  <h2 className="font-semibold text-ink">Sản phẩm không còn hiển thị</h2>
                  <p className="mt-2 text-sm text-secondary-text">Sản phẩm này hiện không có trong cửa hàng công khai.</p>
                </div>
                <Button type="button" variant="outline" disabled={removePending === item.productId} onClick={() => void removeHiddenItem(item.productId)}>
                  {removePending === item.productId ? 'Đang bỏ…' : 'Bỏ khỏi danh sách'}
                </Button>
              </li>
            ))}
          </ul>
          <div className="mt-6">
            <ListPagination page={data.page} pageSize={data.pageSize} totalItems={data.totalItems} label="sản phẩm yêu thích" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />
          </div>
        </>
      )}
    </section>
  );
}
