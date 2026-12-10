import { ReceiptText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CartDto, CheckoutQuoteResponse } from '../api';
import { formatVnd } from '../lib/format';

export default function CheckoutQuoteSummary({
  cart,
  quote,
}: {
  cart: CartDto | null;
  quote: CheckoutQuoteResponse | null;
}) {
  const { t } = useTranslation('checkout');
  const subtotalComplete = Boolean(cart && cart.excludedUnavailableCount === 0);

  return (
    <aside
      aria-labelledby="checkout-summary-heading"
      className="h-fit border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-6"
    >
      <div className="flex items-center gap-2 border-b border-line pb-4">
        <ReceiptText aria-hidden="true" className="size-5 text-forest" />
        <h2 id="checkout-summary-heading" className="text-lg font-semibold text-ink">
          {t('summary.title')}
        </h2>
      </div>
      <dl className="mt-4 grid gap-3 text-sm">
        <div className="flex items-start justify-between gap-3">
          <dt className="text-secondary-text">{t('summary.subtotal')}</dt>
          <dd className="m-0 text-right font-medium text-ink">
            {cart && subtotalComplete ? formatVnd(cart.eligibleSubtotalVnd) : t('summary.incomplete')}
          </dd>
        </div>
        {quote ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-secondary-text">{t('summary.baseFee')}</dt>
              <dd className="m-0 text-right font-medium text-ink">{formatVnd(quote.baseFeeVnd)}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-secondary-text">{t('summary.groupSurcharge')}</dt>
              <dd className="m-0 text-right font-medium text-ink">{formatVnd(quote.groupSurchargeVnd)}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-secondary-text">{t('summary.shipping')}</dt>
              <dd className="m-0 text-right font-medium text-ink">{formatVnd(quote.shippingFeeVnd)}</dd>
            </div>
            {BigInt(quote.discountVnd) > 0n && (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-secondary-text">
                  {quote.voucherCode
                    ? t('summary.discountWithCode', { code: quote.voucherCode })
                    : t('summary.discount')}
                </dt>
                <dd className="m-0 text-right font-medium text-ink">-{formatVnd(quote.discountVnd)}</dd>
              </div>
            )}
            <div className="flex items-start justify-between gap-3 border-t border-line pt-3">
              <dt className="font-semibold text-ink">{t('summary.total')}</dt>
              <dd className="m-0 text-right text-base font-semibold text-forest">
                {formatVnd(quote.totalVnd)}
              </dd>
            </div>
          </>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <dt className="text-secondary-text">{t('summary.shippingAndTotal')}</dt>
            <dd className="m-0 text-right font-medium text-secondary-text">{t('summary.unavailable')}</dd>
          </div>
        )}
      </dl>
      {!subtotalComplete && cart && (
        <p className="mt-3 text-sm text-secondary-text">{t('summary.excludedNote')}</p>
      )}
      <p className="mt-4 border-t border-line pt-4 text-sm leading-6 text-secondary-text">
        {t('summary.reviewOnly')}
      </p>
    </aside>
  );
}
