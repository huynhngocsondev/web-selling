import type { CatalogProductDetail } from '../api';
import { useTranslation } from 'react-i18next';
import ProductDescriptionContent from './ProductDescriptionContent';

export default function ProductDetailsSection({ product }: { product: CatalogProductDetail }) {
  const { t } = useTranslation('catalog');
  const hasShortDescription = product.shortDescription.trim().length > 0;
  const hasHighlights = product.highlights.length > 0;
  const hasSpecifications = product.specifications.length > 0;
  const hasDescription = Boolean(
    product.description.trim() || product.descriptionContent?.content.some((node) => node.type === 'image'),
  );
  const hasDetails = hasShortDescription || hasHighlights || hasSpecifications || hasDescription;

  return (
    <section aria-labelledby="product-details-heading" className="mt-12 border-t border-line-accent pt-8">
      <h2 id="product-details-heading" className="text-xl font-semibold tracking-tight text-ink">
        {t('detailParts.detailsTitle')}
      </h2>

      {hasShortDescription && (
        <p className="mt-4 max-w-3xl text-base leading-7 text-ink">{product.shortDescription}</p>
      )}

      {hasHighlights && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-ink">{t('detailParts.highlights')}</h3>
          <ul className="mt-3 grid gap-2 text-sm leading-6 text-secondary-text sm:grid-cols-2">
            {product.highlights.map((highlight, index) => (
              <li key={`${index}-${highlight}`} className="flex gap-2">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-forest" />
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasSpecifications && (
        <div className="mt-7">
          <h3 className="text-sm font-semibold text-ink">{t('detailParts.specifications')}</h3>
          <dl className="mt-3 grid gap-x-8 gap-y-0 sm:grid-cols-2">
            {product.specifications.map((specification, index) => (
              <div
                key={`${index}-${specification.label}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line py-3 text-sm"
              >
                <dt className="text-secondary-text">{specification.label}</dt>
                <dd className="max-w-full break-words font-medium text-ink">{specification.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {hasDescription && (
        <div className="mt-7">
          <h3 className="text-sm font-semibold text-ink">{t('detailParts.description')}</h3>
          {product.descriptionContent ? (
            <ProductDescriptionContent document={product.descriptionContent} />
          ) : (
            <p className="mt-3 max-w-3xl whitespace-pre-line text-sm leading-7 text-secondary-text">
              {product.description}
            </p>
          )}
        </div>
      )}

      {!hasDetails && (
        <p className="mt-4 text-sm text-secondary-text" role="status">
          {t('detailParts.noDetails')}
        </p>
      )}

      <p className="mt-7 border-t border-line pt-5 text-sm leading-6 text-secondary-text">
        {t('detailParts.policy')}
      </p>
    </section>
  );
}
