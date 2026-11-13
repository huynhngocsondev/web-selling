import { Link } from 'react-router';
import { catalogImageSrc, type CatalogProductSummary } from '../api';
import { BrokenImageFallback, CatalogImage } from './CatalogStates';

function formatVnd(value: string | null): string {
  return value === null ? 'Chưa có giá' : `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

export default function ProductCard({ product, presentation = 'default' }: { product: CatalogProductSummary; presentation?: 'default' | 'catalog' }) {
  const image = product.images[0];
  const isCatalog = presentation === 'catalog';

  return (
    <li className="min-w-0">
      <Link
        to={`/products/${encodeURIComponent(product.slug)}`}
        className={isCatalog
          ? 'group flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-surface no-underline motion-safe:transition-colors hover:border-forest hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring'
          : 'group block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring'}
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
          <CatalogImage
            src={image ? catalogImageSrc(image.url) : undefined}
            alt={image?.altText ?? `Chưa có ảnh cho ${product.name}`}
            className="aspect-[4/3] transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none"
          />
          {image && <BrokenImageFallback alt={image.altText} className="absolute inset-0 w-full" />}
        </div>
        <div className={isCatalog ? 'flex min-w-0 flex-1 flex-col gap-1 p-4' : 'grid gap-1 border-b border-line-accent py-4'}>
          <p className="break-words text-xs text-secondary-text">{product.productCode}</p>
          <h3 className="break-words text-base font-semibold leading-6 text-ink group-hover:text-forest"><span className={isCatalog ? '' : 'underline decoration-line-accent underline-offset-4 group-hover:decoration-forest'}>{product.name}</span></h3>
          <p className={isCatalog ? 'mt-auto pt-3 text-sm font-semibold text-forest' : 'pt-1 text-sm font-semibold text-forest'}>
            {product.hasPriceRange && <span className="font-normal text-secondary-text">Từ </span>}
            {formatVnd(product.startingPriceVnd)}
          </p>
        </div>
      </Link>
    </li>
  );
}
