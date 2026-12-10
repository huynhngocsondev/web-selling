import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/ui/button';
import QuantityStepper from '../components/QuantityStepper';
import FormMessage from '../components/FormMessage';
import { catalogImageSrc, type CartLineDto } from '../api';
import { BrokenImageFallback, CatalogImage } from '../catalog/CatalogStates';
import { formatVariantAttributes } from '../catalog/variant-attributes';
import { formatVnd } from '../lib/format';

export default function CartLine({
  item,
  quantity,
  disabled,
  saving,
  lineError,
  onQuantity,
  onRemove,
  onReload,
}: {
  item: CartLineDto;
  quantity: string;
  disabled: boolean;
  saving: boolean;
  lineError?: string;
  onQuantity: (quantity: string) => void;
  onRemove: () => Promise<{ ok: boolean; code?: string }>;
  onReload: () => Promise<void>;
}) {
  const { t } = useTranslation('cart');
  const displayPrice = (value: string | null) =>
    value === null ? t('line.noCurrentPrice') : formatVnd(value);
  const quantityId = useId();
  const errorId = useId();
  const [removePending, setRemovePending] = useState(false);
  const publicProduct = item.unitPriceVnd !== null;
  const changedPrice = item.unitPriceVnd !== null && item.unitPriceVnd !== item.priceAtAddVnd;
  let fieldError = '';
  if (!/^[1-9]\d*$/.test(quantity)) fieldError = t('line.quantityIntegerError');
  else {
    try {
      if (BigInt(quantity) > 9_223_372_036_854_775_807n) fieldError = t('line.quantityLimitError');
    } catch {
      fieldError = t('line.quantityIntegerError');
    }
  }

  function stepQuantity(direction: -1 | 1) {
    if (!/^[1-9]\d*$/.test(quantity)) {
      return;
    }
    const next = BigInt(quantity) + BigInt(direction);
    if (next < 1n || next > 9_223_372_036_854_775_807n) return;
    onQuantity(next.toString());
  }

  async function remove() {
    setRemovePending(true);
    try {
      await onRemove();
    } finally {
      setRemovePending(false);
    }
  }

  const rowDisabled = disabled || saving || removePending;
  const unavailableKey = item.availability.state;
  const warning =
    item.unitPriceVnd === null
      ? t('line.noCurrentPrice')
      : unavailableKey === 'STOCK_NOT_INITIALIZED'
        ? t('line.stockUnconfirmed')
        : unavailableKey === 'INSUFFICIENT_STOCK'
          ? t('line.insufficientStock')
          : unavailableKey === 'VARIANT_INACTIVE' ||
              unavailableKey === 'VARIANT_ARCHIVED' ||
              unavailableKey === 'PRODUCT_ARCHIVED' ||
              unavailableKey === 'PRODUCT_DISCONTINUED' ||
              unavailableKey === 'CATEGORY_UNAVAILABLE' ||
              unavailableKey === 'VARIANT_MISSING'
            ? t(`line.unavailable.${unavailableKey}` as never)
            : item.statusMessage;
  const warningTitle =
    item.availability.state === 'INSUFFICIENT_STOCK'
      ? t('line.warningTitle.INSUFFICIENT_STOCK')
      : item.availability.state === 'STOCK_NOT_INITIALIZED'
        ? t('line.warningTitle.STOCK_NOT_INITIALIZED')
        : t('line.warningTitle.default');

  return (
    <li className="border-b border-line py-5 first:border-t">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_12rem_9rem_9rem_6rem] xl:items-center xl:gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-start gap-3">
            <div className="relative size-20 shrink-0 overflow-hidden border border-line bg-surface-muted">
              <CatalogImage
                src={item.image ? catalogImageSrc(item.image.url) : undefined}
                alt={item.image?.altText ?? t('line.noImageAlt', { name: item.productName })}
                className="size-full object-cover"
              />
              {item.image && (
                <BrokenImageFallback alt={item.image.altText} className="absolute inset-0 size-full" />
              )}
            </div>
            <div className="min-w-0">
              {publicProduct ? (
                <Link
                  to={`/products/${encodeURIComponent(item.productSlug)}`}
                  className="font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {item.productName}
                </Link>
              ) : (
                <p className="font-semibold text-ink">{item.productName}</p>
              )}
              <p className="mt-1 text-sm text-secondary-text">{t('line.sku', { sku: item.sku })}</p>
              {Object.entries(item.variantAttributes).length > 0 && (
                <p className="mt-1 text-sm text-secondary-text">
                  {formatVariantAttributes(item.variantAttributes, item.variantAttributeLabels)}
                </p>
              )}
            </div>
          </div>
        </div>

        <form
          onSubmit={(event) => event.preventDefault()}
          className="min-w-0"
          aria-label={t('line.quantityAria', { name: item.productName })}
          aria-busy={saving}
        >
          <label htmlFor={quantityId} className="mb-1 block text-xs font-medium text-secondary-text">
            {t('line.quantityLabel')}
          </label>
          <QuantityStepper
            id={quantityId}
            value={quantity}
            disabled={rowDisabled}
            invalid={Boolean(fieldError)}
            describedBy={fieldError ? errorId : undefined}
            onChange={onQuantity}
            onStep={stepQuantity}
          />
          {fieldError && (
            <p id={errorId} className="mt-1 text-sm text-error-text">
              {fieldError}
            </p>
          )}
          <span className="sr-only" role="status" aria-live="polite">
            {saving ? t('line.savingQuantity') : ''}
          </span>
        </form>

        <div className="min-w-0 xl:text-right">
          <p className="text-sm text-secondary-text">{t('line.currentPrice')}</p>
          <p className="font-semibold text-ink">{displayPrice(item.unitPriceVnd)}</p>
        </div>

        <div className="min-w-0 xl:text-right">
          <p className="text-sm text-secondary-text">{t('line.lineTotal')}</p>
          <p className="font-semibold text-ink">{displayPrice(item.lineTotalVnd)}</p>
        </div>

        <div className="flex items-start xl:justify-end">
          <Button
            type="button"
            variant="destructive"
            onClick={() => void remove()}
            disabled={rowDisabled}
            aria-label={t('line.removeAria', { name: item.productName })}
            title={t('line.removeAria', { name: item.productName })}
          >
            {removePending ? t('line.removing') : t('line.remove')}
          </Button>
        </div>
      </div>

      {(warning || changedPrice || lineError) && (
        <div className="mt-4 grid gap-2" aria-live="polite">
          {changedPrice && (
            <FormMessage title={t('line.priceChangedTitle')} message={t('line.priceChangedMessage')} />
          )}
          {warning && <FormMessage title={warningTitle} message={warning} />}
          {item.availability.state === 'INSUFFICIENT_STOCK' &&
            item.availability.availableQuantity !== null && (
              <p className="text-sm text-error-text">
                {t('line.insufficientStockDetail', { count: item.availability.availableQuantity })}
              </p>
            )}
          {lineError && (
            <FormMessage
              title={t('line.updateErrorTitle')}
              message={lineError}
              action={
                <Button type="button" variant="outline" disabled={saving} onClick={() => void onReload()}>
                  {t('line.reloadCart')}
                </Button>
              }
            />
          )}
        </div>
      )}
    </li>
  );
}
