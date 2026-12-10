import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, Heart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AuthApiError, getCustomerWishlist, removeCustomerWishlistItem, type WishlistPageDto } from '../api';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import ListPagination from '../components/ListPagination';
import { patchListQuery, readPositivePage } from '../lib/list-query';
import ProductCard from '../catalog/ProductCard';
import { CatalogLoading } from '../catalog/CatalogStates';
import SectionHeading from '../components/SectionHeading';
import i18n from '../i18n';

export default function WishlistPage() {
  const { t } = useTranslation('catalog');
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
    void getCustomerWishlist({ page, limit: 20 })
      .then((result) => {
        if (!current) return;
        setData(result);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      })
      .catch((reason: unknown) => {
        if (current)
          setError(reason instanceof AuthApiError ? reason.message : i18n.t('catalog:wishlist.loadFallback'));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [page, reload, setSearchParams]);

  async function removeHiddenItem(productId: string) {
    setRemovePending(productId);
    setError('');
    try {
      await removeCustomerWishlistItem(productId);
      setReload((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : t('wishlist.removeFallback'));
    } finally {
      setRemovePending('');
    }
  }

  return (
    <section
      className="mx-auto max-w-screen-xl px-4 pb-12 pt-8 sm:px-6 lg:px-8 lg:pt-10"
      aria-labelledby="wishlist-heading"
    >
      <SectionHeading
        icon={<Heart className="size-4" />}
        title={t('wishlist.title')}
        titleId="wishlist-heading"
        description={t('wishlist.description')}
        level="h1"
      />
      <Link
        to="/account"
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t('wishlist.backAccount')}
      </Link>

      {error && (
        <div className="mb-5">
          <FormMessage
            title={t('wishlist.errorTitle')}
            message={error}
            action={
              <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
                {t('wishlist.reload')}
              </Button>
            }
          />
        </div>
      )}
      {loading ? (
        <CatalogLoading>{t('wishlist.loading')}</CatalogLoading>
      ) : !error && data?.items.length === 0 ? (
        <div className="border border-line bg-surface p-8 text-center sm:p-12">
          <h2 className="text-lg font-semibold text-ink">{t('wishlist.emptyTitle')}</h2>
          <p className="mt-2 text-sm text-secondary-text">{t('wishlist.emptyMessage')}</p>
          <Link
            to="/products"
            className="mt-5 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t('wishlist.explore')}
          </Link>
        </div>
      ) : (
        !error &&
        data && (
          <>
            <ul className="product-card-grid">
              {data.items.map((item) =>
                item.product ? (
                  <ProductCard
                    key={item.id}
                    product={item.product}
                    onFavoriteChanged={() => setReload((value) => value + 1)}
                  />
                ) : (
                  <li
                    key={item.id}
                    className="flex min-h-48 flex-col justify-between gap-5 border border-line bg-surface p-5"
                  >
                    <div>
                      <h2 className="font-semibold text-ink">{t('wishlist.hiddenTitle')}</h2>
                      <p className="mt-2 text-sm text-secondary-text">{t('wishlist.hiddenMessage')}</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={removePending === item.productId}
                      onClick={() => void removeHiddenItem(item.productId)}
                    >
                      {removePending === item.productId ? t('wishlist.removing') : t('wishlist.remove')}
                    </Button>
                  </li>
                ),
              )}
            </ul>
            <div className="mt-6">
              <ListPagination
                page={data.page}
                pageSize={data.pageSize}
                totalItems={data.totalItems}
                label={t('wishlist.pagination')}
                onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
              />
            </div>
          </>
        )
      )}
    </section>
  );
}
