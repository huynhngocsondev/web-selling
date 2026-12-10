import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  catalogImageSrc,
  getCustomerRecentlyViewed,
  getCustomerWishlist,
  type CatalogProduct,
} from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';
import { BrokenImageFallback, CatalogImage } from '../catalog/CatalogStates';
import i18n from '../i18n';

interface SavedSummary {
  href: string;
  titleKey: 'wishlistTitle' | 'recentTitle';
  count: number;
  products: Array<{ product: CatalogProduct; productId: string }>;
  emptyKey: 'wishlistEmpty' | 'wishlistSomeUnavailable' | 'recentEmpty';
}

function SavedProductsCard({ summary }: { summary: SavedSummary }) {
  const { t } = useTranslation('account');
  const title = t(`savedProducts.${summary.titleKey}` as never);
  return (
    <section className="min-w-0 border border-line bg-surface p-4 sm:p-5" aria-label={title}>
      <Link
        to={summary.href}
        className="flex min-h-11 items-center gap-2 text-base font-medium text-ink underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span>{title}</span>
        <span
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-status-inactive text-xs font-semibold text-status-inactive-ink"
          aria-label={t('savedProducts.productCount', { count: summary.count })}
        >
          {summary.count}
        </span>
      </Link>
      {summary.products.length > 0 ? (
        <ul className="mt-4 grid grid-cols-3 gap-3">
          {summary.products.slice(0, 3).map(({ product, productId }) => {
            const image = product.images[0];
            return (
              <li key={productId} className="min-w-0">
                <Link
                  to={`/products/${encodeURIComponent(product.slug)}`}
                  aria-label={t('savedProducts.openProduct', { name: product.name })}
                  title={product.name}
                  className="block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <div className="relative aspect-square overflow-hidden bg-surface-muted">
                    <CatalogImage
                      src={image ? catalogImageSrc(image.url) : undefined}
                      alt={image?.altText ?? t('savedProducts.noImage', { name: product.name })}
                      className="aspect-square object-contain"
                    />
                    {image && <BrokenImageFallback alt={image.altText} className="absolute inset-0 w-full" />}
                  </div>
                  <span className="mt-2 block truncate text-xs text-ink">{product.name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mb-0 mt-4 text-sm text-secondary-text">
          {t(`savedProducts.${summary.emptyKey}` as never)}
        </p>
      )}
    </section>
  );
}

export default function AccountSavedProductsPanel() {
  const { t } = useTranslation('account');
  const [summaries, setSummaries] = useState<SavedSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void Promise.all([getCustomerWishlist({ page: 1, limit: 3 }), getCustomerRecentlyViewed()])
      .then(([wishlist, recent]) => {
        if (!current) return;
        setSummaries([
          {
            href: '/wishlist',
            titleKey: 'wishlistTitle',
            count: wishlist.totalItems,
            products: wishlist.items.flatMap((item) =>
              item.product ? [{ product: item.product, productId: item.productId }] : [],
            ),
            emptyKey: wishlist.totalItems ? 'wishlistSomeUnavailable' : 'wishlistEmpty',
          },
          {
            href: '/recently-viewed',
            titleKey: 'recentTitle',
            count: recent.items.length,
            products: recent.items.flatMap((item) =>
              item.product ? [{ product: item.product, productId: item.productId }] : [],
            ),
            emptyKey: 'recentEmpty',
          },
        ]);
      })
      .catch((reason: unknown) => {
        if (current)
          setError(
            reason instanceof AuthApiError
              ? reason.message
              : i18n.t('account:savedProducts.loadErrorFallback'),
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [reload]);

  return (
    <div className="grid min-w-0 gap-4" aria-label={t('savedProducts.sectionLabel')}>
      {error && (
        <FormMessage
          title={t('savedProducts.loadErrorTitle')}
          message={error}
          action={
            <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
              {t('savedProducts.retry')}
            </Button>
          }
        />
      )}
      {loading ? (
        <div className="border border-line bg-surface p-5">
          <LoadingStatus>{t('savedProducts.loading')}</LoadingStatus>
        </div>
      ) : (
        !error && summaries.map((summary) => <SavedProductsCard key={summary.href} summary={summary} />)
      )}
    </div>
  );
}
