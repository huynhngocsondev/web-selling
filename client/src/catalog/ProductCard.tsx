import { Link } from 'react-router';
import type { CatalogProductSummary } from '../api';
import { BrokenImageFallback, CatalogImage } from './CatalogStates';

function formatVnd(value: string | null): string {
  return value === null ? 'Chưa có giá' : `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

export default function ProductCard({ product }: { product: CatalogProductSummary }) {
  const image = product.images[0];

  return (
    <li className="min-w-0">
      <Link
        to={`/products/${encodeURIComponent(product.slug)}`}
        className="group block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
          <CatalogImage
            src={image?.url}
            alt={image?.altText ?? `Chưa có ảnh cho ${product.name}`}
            className="aspect-[4/3] transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none"
          />
          {image && <BrokenImageFallback alt={image.altText} className="absolute inset-0 w-full" />}
        </div>
        <div className="grid gap-1 border-b border-line-accent py-4">
          <p className="text-xs text-secondary-text">{product.productCode}</p>
          <h3 className="text-base font-semibold leading-6 text-ink group-hover:text-forest"><span className="underline decoration-line-accent underline-offset-4 group-hover:decoration-forest">{product.name}</span></h3>
          <p className="pt-1 text-sm font-semibold text-forest">
            {product.hasPriceRange && <span className="font-normal text-secondary-text">Từ </span>}
            {formatVnd(product.startingPriceVnd)}
          </p>
        </div>
      </Link>
    </li>
  );
}
