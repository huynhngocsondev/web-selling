import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LoaderCircle, X } from 'lucide-react';
import { catalogImageSrc, type CatalogProductSummary } from '../api';
import { Button } from '../components/ui/button';
import { BrokenImageFallback, CatalogImage } from './CatalogStates';
import FavoriteButton from './FavoriteButton';

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

export function RemoveRecentlyViewedButton({ productName, pending, onClick }: {
  productName: string;
  pending: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation('catalog');
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className="min-h-11 min-w-11 rounded-full border-line bg-surface shadow-popover hover:border-forest hover:bg-surface-muted"
      aria-label={t('product.removeRecentlyViewed', { name: productName })}
      title={t('product.removeRecentlyViewedShort')}
      disabled={pending}
      onClick={onClick}
    >
      {pending ? <LoaderCircle aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" /> : <X aria-hidden="true" className="size-5" />}
    </Button>
  );
}

export default function ProductCard({ product, presentation = 'default', onFavoriteChanged, onRemoveRecentlyViewed, removePending = false }: {
  product: CatalogProductSummary;
  presentation?: 'default' | 'catalog';
  onFavoriteChanged?: () => void;
  onRemoveRecentlyViewed?: () => void;
  removePending?: boolean;
}) {
  const { t } = useTranslation('catalog');
  const image = product.images[0];
  const isCatalog = presentation === 'catalog';

  return (
    <li className="min-w-0">
      <div className={isCatalog ? 'relative flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-surface motion-safe:transition-colors hover:border-forest' : 'relative min-w-0'}>
      <Link
        to={`/products/${encodeURIComponent(product.slug)}`}
        className={isCatalog
          ? 'group flex min-w-0 flex-1 flex-col no-underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring'
          : 'group block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring'}
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
          <CatalogImage
            src={image ? catalogImageSrc(image.url) : undefined}
            alt={image?.altText ?? t('product.missingImageAlt', { name: product.name })}
            className="aspect-[4/3] transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none"
          />
          {image && <BrokenImageFallback alt={image.altText} className="absolute inset-0 w-full" />}
        </div>
        <div className={isCatalog ? 'flex min-w-0 flex-1 flex-col gap-1 p-4' : 'grid gap-1 border-b border-line-accent py-4'}>
          <p className="break-words text-xs text-secondary-text">{product.productCode}</p>
          <h3 className="break-words text-base font-semibold leading-6 text-ink group-hover:text-forest"><span className={isCatalog ? '' : 'underline decoration-line-accent underline-offset-4 group-hover:decoration-forest'}>{product.name}</span></h3>
          <p className={isCatalog ? 'mt-auto pt-3 text-sm font-semibold text-forest' : 'pt-1 text-sm font-semibold text-forest'}>
            {product.hasPriceRange && <span className="font-normal text-secondary-text">{t('product.from')} </span>}
            {product.startingPriceVnd === null ? t('product.priceMissing') : formatVnd(product.startingPriceVnd)}
          </p>
          {product.availability && product.availability !== 'AVAILABLE' && (
            <p className="pt-1 text-sm font-medium text-secondary-text">
              {product.availability === 'OUT_OF_STOCK' ? t('product.outOfStock') : t('product.stockUnrecorded')}
            </p>
          )}
        </div>
      </Link>
      <div className="absolute inset-x-3 top-3 z-10 flex items-start justify-between">
        {onRemoveRecentlyViewed ? (
          <RemoveRecentlyViewedButton productName={product.name} pending={removePending} onClick={onRemoveRecentlyViewed} />
        ) : <span aria-hidden="true" className="size-11" />}
        <FavoriteButton productId={product.id} productName={product.name} onChanged={onFavoriteChanged} iconOnly />
      </div>
      </div>
    </li>
  );
}
