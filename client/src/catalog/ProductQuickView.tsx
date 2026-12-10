import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import type { CatalogProductDetail, CatalogVariant } from '../api';
import { DialogClose, DialogContent, DialogTitle } from '../components/ui/dialog';
import { Button } from '../components/ui/button';
import QuantityStepper from '../components/QuantityStepper';
import { CatalogError, CatalogLoading } from './CatalogStates';
import ProductGallery from './ProductGallery';

export default function ProductQuickView({
  name,
  href,
  detail,
  variant,
  preview,
  price,
  status,
  error,
  retry,
  children,
  purchase,
  pending,
  canAdd,
  add,
  failure,
  restoreFocus,
}: {
  name: string;
  href: string;
  detail?: CatalogProductDetail;
  variant?: CatalogVariant | null;
  preview?: CatalogVariant;
  price: string;
  status: string;
  error: boolean;
  retry: () => void;
  children: ReactNode;
  purchase: boolean;
  pending: boolean;
  canAdd: boolean;
  add: (quantity: string) => void;
  failure?: string;
  restoreFocus: (event: Event) => void;
}) {
  const { t } = useTranslation(['catalog', 'common']);
  const id = useId();
  const [quantity, setQuantity] = useState('1');
  const pictured = variant ?? preview;
  const [photo, setPhoto] = useState({ variantId: pictured?.id, index: 0 });
  const index = photo.variantId === pictured?.id ? photo.index : 0;
  const valid = /^[1-9]\d{0,18}$/.test(quantity) && BigInt(quantity) <= 9223372036854775807n;
  const images = pictured?.image
    ? [pictured.image, ...(detail?.images ?? []).filter((image) => image.url !== pictured.image?.url)]
    : (detail?.images ?? []);
  return (
    <DialogContent
      aria-describedby={undefined}
      onCloseAutoFocus={restoreFocus}
      className="w-[min(56rem,calc(100vw-1.5rem))] rounded-lg p-4 sm:p-6"
    >
      <header className="flex items-start justify-between gap-4">
        <DialogTitle>{name}</DialogTitle>
        <DialogClose asChild>
          <Button
            variant="outline"
            size="icon"
            aria-label={t('common:actions.close')}
            title={t('common:actions.close')}
          >
            <X />
          </Button>
        </DialogClose>
      </header>
      {error ? (
        <CatalogError message={t('detailParts.loadFallback')} onRetry={retry} />
      ) : !detail ? (
        <CatalogLoading>{t('detailParts.productLoading')}</CatalogLoading>
      ) : (
        <div className="grid min-w-0 items-start gap-5 sm:grid-cols-2">
          <ProductGallery
            images={images}
            activeIndex={index}
            onSelect={(i) => setPhoto({ variantId: pictured?.id, index: i })}
            productName={name}
          />
          <div className="grid min-w-0 gap-3 break-words">
            <p className="text-xs text-secondary-text">{variant?.sku ?? detail.productCode}</p>
            <p className="text-xl font-semibold text-forest">{price}</p>
            <p className="whitespace-pre-line text-sm text-ink">
              {detail.shortDescription || detail.description}
            </p>
            {detail.specifications.length > 0 && (
              <dl className="text-sm">
                {detail.specifications.map((spec, i) => (
                  <div key={i} className="flex flex-wrap justify-between gap-x-3 border-b border-line py-1">
                    <dt className="text-secondary-text">{spec.label}</dt>
                    <dd>{spec.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {children}
            <p role="status" className="text-sm text-secondary-text">
              {status}
            </p>
            {purchase && (
              <>
                <label htmlFor={id} className="text-sm font-semibold">
                  {t('detailParts.quantityLabel')}
                </label>
                <QuantityStepper
                  id={id}
                  value={quantity}
                  disabled={pending}
                  invalid={!valid}
                  describedBy={!valid ? `${id}-error` : undefined}
                  onChange={setQuantity}
                  onStep={(direction) => setQuantity((BigInt(quantity) + BigInt(direction)).toString())}
                />
                {!valid && (
                  <p id={`${id}-error`} className="text-sm text-error-text">
                    {t(
                      /^[1-9]\d*$/.test(quantity)
                        ? 'detailParts.quantityLimit'
                        : 'detailParts.quantityPositive',
                    )}
                  </p>
                )}
                <Button
                  disabled={!valid || !canAdd || pending}
                  aria-busy={pending}
                  onClick={() => add(quantity)}
                >
                  {t(pending ? 'detailParts.adding' : 'detailParts.addToCart')}
                </Button>
                {failure && (
                  <p role="alert" className="text-sm text-error-text">
                    {failure}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
      <Link className="w-fit text-sm font-semibold text-forest underline underline-offset-4" to={href}>
        {t('product.viewDetails')}
      </Link>
    </DialogContent>
  );
}
