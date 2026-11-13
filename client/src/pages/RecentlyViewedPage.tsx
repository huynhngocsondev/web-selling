import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Eye } from 'lucide-react';
import {
  AuthApiError,
  clearCustomerRecentlyViewed,
  getCatalogProductById,
  getCustomerRecentlyViewed,
  removeCustomerRecentlyViewed,
  type RecentlyViewedItemDto,
} from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { CatalogLoading } from '../catalog/CatalogStates';
import ProductCard, { RemoveRecentlyViewedButton } from '../catalog/ProductCard';
import ForbiddenPage from '../routes/ForbiddenPage';
import { AuthRoutePending, AuthRouteUnavailable } from '../routes/RequireAuth';
import {
  canReadGuestHistoryStorage,
  clearGuestHistory,
  getActiveGuestHistory,
  getBrowserGuestHistoryStorage,
  removeGuestHistoryItem,
  type GuestHistoryEntry,
} from '../recently-viewed/guest-history';
import { useRecentlyViewedSync } from '../recently-viewed/RecentlyViewedSyncProvider';
import SectionHeading from '../components/SectionHeading';

interface HistoryRow extends RecentlyViewedItemDto {
  id: string;
}

export default function RecentlyViewedPage() {
  const { status: authStatus, user } = useAuth();
  const sync = useRecentlyViewedSync();
  const isCustomer = authStatus === 'signed-in' && user?.role === 'CUSTOMER';
  const [items, setItems] = useState<HistoryRow[]>([]);
  const [loadedOwnerId, setLoadedOwnerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [mutating, setMutating] = useState(false);
  const [removePendingId, setRemovePendingId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isCustomer) {
        const result = await getCustomerRecentlyViewed();
        setItems(result.items.map((item) => ({ ...item, id: item.productId })));
        setLoadedOwnerId(user!.id);
      } else {
        const storage = getBrowserGuestHistoryStorage();
        if (!storage) throw new Error('Trình duyệt chưa cho phép lưu lịch sử xem. Hãy bật bộ nhớ trang rồi thử lại.');
        if (!canReadGuestHistoryStorage(storage)) throw new Error('Trình duyệt không đọc được lịch sử xem. Hãy kiểm tra quyền bộ nhớ rồi thử lại.');
        const entries: GuestHistoryEntry[] = getActiveGuestHistory(storage);
        const result = await Promise.all(entries.map(async (entry) => {
          try {
            const product = await getCatalogProductById(entry.productId);
            const unavailable = product.businessStatus !== 'ACTIVE' || product.variants.length === 0 || !product.variants.some((variant) => variant.isActive);
            return { id: entry.productId, productId: entry.productId, lastViewedAt: entry.lastViewedAt, product, unavailable };
          } catch (reason) {
            if (reason instanceof AuthApiError && reason.status === 404) {
              return { id: entry.productId, productId: entry.productId, lastViewedAt: entry.lastViewedAt, product: null, unavailable: true };
            }
            throw reason;
          }
        }));
        setItems(result);
        setLoadedOwnerId('guest');
      }
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : reason instanceof Error ? reason.message : 'Chưa tải được lịch sử xem.');
    } finally { setLoading(false); }
  }, [isCustomer]);

  useEffect(() => { void load(); }, [load, reload]);
  useEffect(() => {
    const update = () => setReload((value) => value + 1);
    window.addEventListener('recent-history-updated', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('recent-history-updated', update);
      window.removeEventListener('storage', update);
    };
  }, []);

  async function clearHistory() {
    setMutating(true);
    setError('');
    try {
      if (isCustomer) await clearCustomerRecentlyViewed();
      else {
        const storage = getBrowserGuestHistoryStorage();
        if (!storage || !clearGuestHistory(storage)) throw new Error('Chưa xóa được lịch sử trong bộ nhớ trình duyệt.');
      }
      setReload((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : reason instanceof Error ? reason.message : 'Chưa xóa được lịch sử xem.');
    } finally { setMutating(false); }
  }

  async function removeItem(productId: string) {
    setRemovePendingId(productId);
    setError('');
    try {
      if (isCustomer) await removeCustomerRecentlyViewed(productId);
      else {
        const storage = getBrowserGuestHistoryStorage();
        if (!storage || !removeGuestHistoryItem(storage, productId)) throw new Error('Chưa xóa được lượt xem trong bộ nhớ trình duyệt.');
      }
      setReload((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : reason instanceof Error ? reason.message : 'Chưa xóa được lượt xem.');
    } finally { setRemovePendingId(''); }
  }

  if (authStatus === 'loading') return <AuthRoutePending />;
  if (authStatus === 'error') return <AuthRouteUnavailable message="Chưa xác nhận được phiên đăng nhập. Hãy thử tải lại trang." />;
  if (authStatus === 'signed-in' && user?.role !== 'CUSTOMER') return <ForbiddenPage returnTo="/account" />;

  const visibleOwnerId = isCustomer ? user!.id : 'guest';
  const visibleItems = loadedOwnerId === visibleOwnerId ? items : [];
  const scopeLoading = loading || loadedOwnerId !== visibleOwnerId;

  return (
    <section className="mx-auto max-w-screen-xl px-4 pb-12 pt-8 sm:px-6 lg:px-8 lg:pt-10" aria-labelledby="recently-viewed-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeading icon={<Eye className="size-4" />} title="Sản phẩm vừa xem" titleId="recently-viewed-heading" description="Tối đa 20 sản phẩm trong 30 ngày gần nhất." level="h1" />
        <Button type="button" variant="outline" disabled={mutating || visibleItems.length === 0} onClick={() => void clearHistory()}>
          {mutating ? 'Đang xóa…' : 'Xóa lịch sử'}
        </Button>
      </div>
      <Link to={isCustomer ? '/account' : '/products'} className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {isCustomer ? 'Quay lại tài khoản' : 'Quay lại cửa hàng'}
      </Link>

      {isCustomer && sync.status === 'syncing' && <p className="mb-4 text-sm text-secondary-text" role="status">Đang gộp lịch sử xem trên thiết bị này vào tài khoản.</p>}
      {isCustomer && sync.status === 'error' && <div className="mb-4"><FormMessage title="Lịch sử trên thiết bị chưa được đồng bộ" message={sync.message} action={<Button type="button" variant="outline" onClick={sync.retry}>Thử đồng bộ lại</Button>} /></div>}
      {error && <div className="mb-4"><FormMessage title="Chưa tải được lịch sử xem" message={error} action={<Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>Tải lại</Button>} /></div>}
      {scopeLoading ? <CatalogLoading>Đang tải lịch sử xem…</CatalogLoading> : !error && visibleItems.length === 0 ? (
        <div className="border border-line bg-surface p-8 text-center sm:p-12">
          <h2 className="text-lg font-semibold text-ink">Chưa có sản phẩm nào được xem</h2>
          <p className="mt-2 text-sm text-secondary-text">Mở trang chi tiết sản phẩm để lưu lại lượt xem gần đây.</p>
          <Link to="/products" className="mt-5 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Khám phá sản phẩm</Link>
        </div>
      ) : !error && (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleItems.map((item) => item.product ? (
            <ProductCard
              key={item.id}
              product={item.product}
              presentation="catalog"
              onRemoveRecentlyViewed={() => void removeItem(item.productId)}
              removePending={removePendingId === item.productId}
            />
          ) : (
            <li key={item.id} className="relative flex min-h-48 flex-col justify-between gap-5 border border-line bg-surface p-5">
              <div className="absolute right-3 top-3"><RemoveRecentlyViewedButton productName="Sản phẩm không còn hiển thị" pending={removePendingId === item.productId || mutating} onClick={() => void removeItem(item.productId)} /></div>
              <div className="pr-12"><h2 className="font-semibold text-ink">Sản phẩm không còn hiển thị</h2><p className="mt-2 text-sm text-secondary-text">Sản phẩm này hiện không có trong cửa hàng công khai.</p></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
