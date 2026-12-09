import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { catalogImageSrc, type BestSellerItem } from '../api';
import { BrokenImageFallback, CatalogImage } from './CatalogStates';
import { formatVnd } from './product-format';

export default function BestSellerCard({ item }: { item: BestSellerItem }) {
  const { t } = useTranslation('catalog');
  const image = item.imageUrl;
  return (
    <li className="min-w-0 border border-line bg-surface">
      <Link
        to={`/products/${encodeURIComponent(item.slug)}`}
        className="group flex h-full min-w-0 flex-col rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
          <CatalogImage
            src={image ? catalogImageSrc(image) : undefined}
             alt={image ? t('detailParts.productImage', { name: item.name }) : t('product.missingImageAlt', { name: item.name })}
            className="aspect-[4/3] motion-safe:transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none"
          />
           {image && <BrokenImageFallback alt={t('detailParts.productImage', { name: item.name })} className="absolute inset-0 w-full" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 p-4">
          <h3 className="break-words text-base font-semibold leading-6 text-ink group-hover:text-forest group-hover:underline group-hover:decoration-line-accent group-hover:underline-offset-4">{item.name}</h3>
          <p className="mt-auto pt-3 text-sm font-semibold text-forest">{formatVnd(item.startingPriceVnd)}</p>
           <p className="text-xs text-secondary-text">{t('detailParts.sold', { count: item.soldQuantity })}</p>
        </div>
      </Link>
    </li>
  );
}
