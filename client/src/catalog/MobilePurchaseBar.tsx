import { useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import FormMessage from '../components/FormMessage';
import LoginRequiredDialog from '../components/LoginRequiredDialog';
import { Button } from '../components/ui/button';
import QuantityStepper from '../components/QuantityStepper';

export default function MobilePurchaseBar({
  productName,
  priceLabel,
  availabilityLabel,
  quantity,
  quantityError,
  incrementDisabled,
  onQuantityChange,
  onStep,
  selectionHint,
  addPending,
  cartReady,
  canBuy,
  isGuest,
  isCustomer,
  onAdd,
  onBuyNow,
}: {
  productName: string;
  priceLabel: string;
  availabilityLabel: string;
  quantity: string;
  quantityError: string;
  incrementDisabled: boolean;
  onQuantityChange: (value: string) => void;
  onStep: (direction: -1 | 1) => void;
  selectionHint: string;
  addPending: boolean;
  cartReady: boolean;
  canBuy: boolean;
  isGuest: boolean;
  isCustomer: boolean;
  onAdd: (trigger: HTMLButtonElement) => Promise<boolean>;
  onBuyNow: (trigger: HTMLButtonElement) => Promise<void>;
}) {
  const { t } = useTranslation('catalog');
  const location = useLocation();
  const [loginOpen, setLoginOpen] = useState(false);
  const buyNowRef = useRef<HTMLButtonElement>(null);
  const disabled = addPending || !cartReady;
  const loginReturn = `${location.pathname}${location.search}${location.hash}`;

  return (
    <aside
      aria-label={t('detailParts.mobilePurchase')}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-popover sm:hidden"
    >
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-lg font-semibold tabular-nums text-forest" aria-live="polite">
            {priceLabel}
          </p>
          <p className="truncate text-xs text-secondary-text">{availabilityLabel}</p>
        </div>
        <QuantityStepper
          id="mobile-product-cart-quantity"
          value={quantity}
          incrementDisabled={incrementDisabled}
          disabled={!canBuy}
          invalid={Boolean(quantityError)}
          describedBy={quantityError ? 'mobile-product-cart-quantity-error' : undefined}
          onChange={onQuantityChange}
          onStep={onStep}
        />
      </div>
      {quantityError && (
        <p id="mobile-product-cart-quantity-error" className="mt-1 text-xs text-error-text">
          {quantityError}
        </p>
      )}
      {selectionHint && (
        <div className="mt-2">
          <FormMessage variant="warning" title={t('detailParts.cartAddError')} message={selectionHint} />
        </div>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button
          type="button"
          className="w-full"
          disabled={disabled}
          onClick={(event) => void onAdd(event.currentTarget)}
        >
          {addPending ? t('detailParts.adding') : t('detailParts.addToCart')}
        </Button>
        {(isCustomer || isGuest) && (
          <Button
            ref={buyNowRef}
            type="button"
            variant="brandOutline"
            className="w-full"
            disabled={isGuest ? addPending : disabled}
            aria-haspopup={isGuest ? 'dialog' : undefined}
            aria-expanded={isGuest ? loginOpen : undefined}
            onClick={(event) => {
              if (isGuest) setLoginOpen(true);
              else void onBuyNow(event.currentTarget);
            }}
          >
            {t('detailParts.buyNow')}
          </Button>
        )}
      </div>
      {isGuest && (
        <LoginRequiredDialog
          open={loginOpen}
          title={t('detailParts.buyLoginTitle')}
          description={t('detailParts.buyLoginDescription', { name: productName })}
          impact={t('detailParts.buyLoginImpact')}
          returnTo={loginReturn}
          triggerRef={buyNowRef}
          onOpenChange={setLoginOpen}
        />
      )}
    </aside>
  );
}
