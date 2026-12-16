import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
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
import i18n from '../i18n';

interface HistoryRow extends RecentlyViewedItemDto {
  id: string;
}

export default function RecentlyViewedPage() {
  const { t } = useTranslation('catalog');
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

  const userId = user?.id;
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isCustomer) {
        const result = await getCustomerRecentlyViewed();
        setItems(result.items.map((item) => ({ ...item, id: item.productId })));
        setLoadedOwnerId(userId!);
      } else {
        const storage = getBrowserGuestHistoryStorage();
        if (!storage) throw new Error(i18n.t('catalog:recent.storageDisabled'));
        if (!canReadGuestHistoryStorage(storage)) throw new Error(i18n.t('catalog:recent.storageUnreadable'));
        const entries: GuestHistoryEntry[] = getActiveGuestHistory(storage);
        const result = await Promise.all(
          entries.map(async (entry) => {
            try {
              const product = await getCatalogProductById(entry.productId);
              const unavailable =
                product.businessStatus !== 'ACTIVE' ||
                product.variants.length === 0 ||
                !product.variants.some((variant) => variant.isActive);
              return {
                id: entry.productId,
                productId: entry.productId,
                lastViewedAt: entry.lastViewedAt,
                product,
                unavailable,
              };
            } catch (reason) {
              if (reason instanceof AuthApiError && reason.status === 404) {
                return {
                  id: entry.productId,
                  productId: entry.productId,
                  lastViewedAt: entry.lastViewedAt,
                  product: null,
                  unavailable: true,
                };
              }
              throw reason;
            }
          }),
        );
        setItems(result);
        setLoadedOwnerId('guest');
      }
    } catch (reason) {
      setError(
        reason instanceof AuthApiError
          ? reason.message
          : reason instanceof Error
            ? reason.message
            : i18n.t('catalog:recent.loadFallback'),
      );
    } finally {
      setLoading(false);
    }
  }, [isCustomer, userId]);

  useEffect(() => {
    void load();
  }, [load, reload]);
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
        if (!storage || !clearGuestHistory(storage))
          throw new Error(i18n.t('catalog:recent.clearStorageError'));
      }
      setReload((value) => value + 1);
    } catch (reason) {
      setError(
        reason instanceof AuthApiError
          ? reason.message
          : reason instanceof Error
            ? reason.message
            : t('recent.clearFallback'),
      );
    } finally {
      setMutating(false);
    }
  }

  async function removeItem(productId: string) {
    setRemovePendingId(productId);
    setError('');
    try {
      if (isCustomer) await removeCustomerRecentlyViewed(productId);
      else {
        const storage = getBrowserGuestHistoryStorage();
        if (!storage || !removeGuestHistoryItem(storage, productId))
          throw new Error(i18n.t('catalog:recent.removeStorageError'));
      }
      setReload((value) => value + 1);
    } catch (reason) {
      setError(
        reason instanceof AuthApiError
          ? reason.message
          : reason instanceof Error
            ? reason.message
            : t('recent.removeFallback'),
      );
    } finally {
      setRemovePendingId('');
    }
  }

  if (authStatus === 'loading') return <AuthRoutePending />;
  if (authStatus === 'error') return <AuthRouteUnavailable message={t('recent.authUnavailable')} />;
  if (authStatus === 'signed-in' && user?.role !== 'CUSTOMER') return <ForbiddenPage returnTo="/account" />;

  const visibleOwnerId = isCustomer ? user!.id : 'guest';
  const visibleItems = loadedOwnerId === visibleOwnerId ? items : [];
  const scopeLoading = loading || loadedOwnerId !== visibleOwnerId;

  return (
    <section
      className="mx-auto max-w-screen-xl px-4 pb-12 pt-8 sm:px-6 lg:px-8 lg:pt-10"
      aria-labelledby="recently-viewed-heading"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeading
          icon={<Eye className="size-4" />}
          title={t('recent.title')}
          titleId="recently-viewed-heading"
          description={t('recent.description')}
          level="h1"
        />
        <Button
          type="button"
          variant="outline"
          disabled={mutating || visibleItems.length === 0}
          onClick={() => void clearHistory()}
        >
          {mutating ? t('recent.clearing') : t('recent.clear')}
        </Button>
      </div>
      <Link
        to={isCustomer ? '/account' : '/products'}
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {isCustomer ? t('recent.backAccount') : t('recent.backStore')}
      </Link>

      {isCustomer && sync.status === 'syncing' && (
        <p className="mb-4 text-sm text-secondary-text" role="status">
          {t('recent.syncing')}
        </p>
      )}
      {isCustomer && sync.status === 'error' && (
        <div className="mb-4">
          <FormMessage
            title={t('recent.syncErrorTitle')}
            message={sync.message}
            action={
              <Button type="button" variant="outline" onClick={sync.retry}>
                {t('recent.syncRetry')}
              </Button>
            }
          />
        </div>
      )}
      {error && (
        <div className="mb-4">
          <FormMessage
            title={t('recent.errorTitle')}
            message={error}
            action={
              <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
                {t('recent.reload')}
              </Button>
            }
          />
        </div>
      )}
      {scopeLoading ? (
        <CatalogLoading>{t('recent.loading')}</CatalogLoading>
      ) : !error && visibleItems.length === 0 ? (
        <div className="border border-line bg-surface p-8 text-center sm:p-12">
          <h2 className="text-lg font-semibold text-ink">{t('recent.emptyTitle')}</h2>
          <p className="mt-2 text-sm text-secondary-text">{t('recent.emptyMessage')}</p>
          <Link
            to="/products"
            className="mt-5 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t('recent.explore')}
          </Link>
        </div>
      ) : (
        !error && (
          <ul className="product-card-grid">
            {visibleItems.map((item) =>
              item.product ? (
                <ProductCard
                  key={item.id}
                  product={item.product}
                  onRemoveRecentlyViewed={() => void removeItem(item.productId)}
                  removePending={removePendingId === item.productId}
                />
              ) : (
                <li
                  key={item.id}
                  className="relative flex min-h-48 flex-col justify-between gap-5 border border-line bg-surface p-5"
                >
                  <div className="absolute right-3 top-3">
                    <RemoveRecentlyViewedButton
                      productName={t('recent.hiddenTitle')}
                      pending={removePendingId === item.productId || mutating}
                      onClick={() => void removeItem(item.productId)}
                    />
                  </div>
                  <div className="pr-12">
                    <h2 className="font-semibold text-ink">{t('recent.hiddenTitle')}</h2>
                    <p className="mt-2 text-sm text-secondary-text">{t('recent.hiddenMessage')}</p>
                  </div>
                </li>
              ),
            )}
          </ul>
        )
      )}
    </section>
  );
}
