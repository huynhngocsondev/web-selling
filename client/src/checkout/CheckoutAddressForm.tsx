import { MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { FormEvent, RefObject } from 'react';
import type { CheckoutLocalityOption, CheckoutWardOption } from '../api';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { normalizeCheckoutVoucherCode } from './voucher-code';

import { useState } from 'react';
import { validateAddress, type AddressDraft } from './address-validation';

export type CheckoutAddressDraft = AddressDraft;

export default function CheckoutAddressForm({
  address,
  localityState,
  localities,
  wards,
  wardState,
  wardError,
  defaultAddressState,
  defaultAddressError,
  defaultAddressNeedsLocality,
  showSaveDefaultAddress,
  saveAddressAsDefault,
  quoteStatus,
  quoteError,
  voucherCode,
  onVoucherCodeChange,
  onAddressChange,
  onSaveAddressAsDefaultChange,
  onSubmit,
  onRetryLocalities,
  onRetryWards,
  onRetryDefaultAddress,
  sectionRef,
}: {
  address: CheckoutAddressDraft;
  localityState: 'loading' | 'ready' | 'unavailable' | 'error';
  localities: CheckoutLocalityOption[];
  wards: CheckoutWardOption[];
  wardState: 'idle' | 'loading' | 'ready' | 'error';
  wardError: string;
  defaultAddressState: 'loading' | 'ready' | 'error';
  defaultAddressError: string;
  defaultAddressNeedsLocality: boolean;
  showSaveDefaultAddress: boolean;
  saveAddressAsDefault: boolean;
  quoteStatus: 'idle' | 'loading';
  quoteError: string;
  voucherCode: string;
  onVoucherCodeChange: (value: string) => void;
  onAddressChange: (field: keyof CheckoutAddressDraft, value: string) => void;
  onSaveAddressAsDefaultChange: (checked: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onRetryLocalities: () => void;
  onRetryWards: () => void;
  onRetryDefaultAddress: () => void;
  sectionRef: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation('checkout');
  const availableLocalities = localities.filter((locality) => locality.available);

  const { t: addressText } = useTranslation('account');
  const [attempted, setAttempted] = useState(false);
  const errors = attempted ? validateAddress(address, availableLocalities, wards, addressText) : {};

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby="checkout-address-heading"
      className="border border-line bg-surface p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <MapPin aria-hidden="true" className="mt-1 size-5 shrink-0 text-forest" />
        <div>
          <h2 id="checkout-address-heading" className="text-lg font-semibold text-ink">
            {t('address.title')}
          </h2>
          <p className="mt-1 text-sm leading-6 text-secondary-text">{t('address.description')}</p>
        </div>
      </div>
      {defaultAddressState === 'loading' && (
        <p role="status" aria-live="polite" className="mt-4 text-sm text-secondary-text">
          {t('address.loadingDefault')}
        </p>
      )}
      {defaultAddressState === 'error' && (
        <FormMessage
          title={t('address.defaultErrorTitle')}
          message={defaultAddressError || t('address.defaultErrorFallback')}
          variant="info"
          className="mt-4"
          action={
            <Button type="button" variant="outline" onClick={onRetryDefaultAddress}>
              {t('address.reload')}
            </Button>
          }
        />
      )}
      {defaultAddressNeedsLocality && (
        <FormMessage
          title={t('address.localityChangedTitle')}
          message={t('address.localityChanged')}
          variant="info"
          className="mt-4"
        />
      )}
      {localityState === 'loading' && (
        <p role="status" aria-live="polite" className="mt-4 text-sm text-secondary-text">
          {t('address.loadingLocalities')}
        </p>
      )}
      {localityState === 'unavailable' && (
        <FormMessage
          title={t('address.localitiesUnavailableTitle')}
          message={t('address.localitiesUnavailable')}
          className="mt-4"
        />
      )}
      {localityState === 'error' && (
        <FormMessage
          title={t('address.localitiesErrorTitle')}
          message={quoteError || t('address.networkFallback')}
          className="mt-4"
          action={
            <Button type="button" variant="outline" onClick={onRetryLocalities}>
              {t('address.reloadList')}
            </Button>
          }
        />
      )}
      {localityState === 'ready' && availableLocalities.length === 0 && (
        <FormMessage
          title={t('address.noLocalityTitle')}
          message={t('address.noLocality')}
          className="mt-4"
        />
      )}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (!Object.keys(validateAddress(address, availableLocalities, wards, addressText)).length)
            onSubmit(event);
        }}
        className="mt-5 grid gap-4 sm:grid-cols-2"
        aria-busy={quoteStatus === 'loading'}
      >
        <FormField error={errors.recipientName} id="checkout-recipient-name" label={t('address.recipient')}>
          <Input
            id="checkout-recipient-name"
            aria-invalid={Boolean(errors.recipientName)}
            aria-describedby={errors.recipientName ? 'checkout-recipient-name-error' : undefined}
            autoComplete="name"
            required
            maxLength={100}
            value={address.recipientName}
            onChange={(event) => onAddressChange('recipientName', event.target.value)}
          />
        </FormField>
        <FormField error={errors.phone} id="checkout-phone" label={t('address.phone')}>
          <Input
            id="checkout-phone"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? 'checkout-phone-error' : undefined}
            type="tel"
            autoComplete="tel"
            required
            maxLength={40}
            value={address.phone}
            onChange={(event) => onAddressChange('phone', event.target.value)}
          />
        </FormField>
        <FormField
          error={errors.streetAddress}
          id="checkout-street"
          label={t('address.street')}
          className="sm:col-span-2"
        >
          <Input
            id="checkout-street"
            aria-invalid={Boolean(errors.streetAddress)}
            aria-describedby={errors.streetAddress ? 'checkout-street-error' : undefined}
            autoComplete="street-address"
            required
            maxLength={300}
            value={address.streetAddress}
            onChange={(event) => onAddressChange('streetAddress', event.target.value)}
          />
        </FormField>
        <FormField error={errors.localityId} id="checkout-locality" label={t('address.locality')}>
          <Select
            value={address.localityId}
            onValueChange={(value) => onAddressChange('localityId', value)}
            disabled={localityState !== 'ready' || availableLocalities.length === 0}
          >
            <SelectTrigger
              id="checkout-locality"
              aria-invalid={Boolean(errors.localityId)}
              aria-describedby={errors.localityId ? 'checkout-locality-error' : undefined}
              className="w-full"
              aria-label={t('address.locality')}
              aria-required="true"
            >
              <SelectValue
                placeholder={
                  localityState === 'ready' ? t('address.selectLocality') : t('address.listUnavailable')
                }
              />
            </SelectTrigger>
            <SelectContent>
              {availableLocalities.map((locality) => (
                <SelectItem key={locality.id} value={locality.id}>
                  {locality.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField error={errors.wardCode} id="checkout-ward" label={t('address.ward')}>
          <Select
            value={address.wardCode}
            onValueChange={(value) => onAddressChange('wardCode', value)}
            disabled={wardState !== 'ready' || wards.length === 0}
          >
            <SelectTrigger
              id="checkout-ward"
              aria-invalid={Boolean(errors.wardCode)}
              aria-describedby={errors.wardCode ? 'checkout-ward-error' : undefined}
              className="w-full"
              aria-label={t('address.ward')}
              aria-required="true"
            >
              <SelectValue
                placeholder={
                  wardState === 'ready' ? t('address.selectWard') : t('address.selectLocalityFirst')
                }
              />
            </SelectTrigger>
            <SelectContent>
              {wards.map((ward) => (
                <SelectItem key={ward.code} value={ward.code}>
                  {ward.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        {wardState === 'ready' && !wards.some((ward) => ward.code === address.wardCode) && (
          <p className="sm:col-span-2 text-sm leading-5 text-secondary-text">
            {address.wardCode ? t('address.wardChanged') : t('address.wardRequired')}
          </p>
        )}
        {wardState === 'loading' && (
          <p role="status" aria-live="polite" className="sm:col-span-2 text-sm text-secondary-text">
            {t('address.loadingWards')}
          </p>
        )}
        {wardState === 'error' && (
          <FormMessage
            title={t('address.wardsErrorTitle')}
            message={wardError || t('address.networkFallback')}
            className="sm:col-span-2"
            action={
              <Button type="button" variant="outline" onClick={onRetryWards}>
                {t('address.reloadList')}
              </Button>
            }
          />
        )}
        {showSaveDefaultAddress && (
          <label
            htmlFor="checkout-save-default-address"
            className="sm:col-span-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink"
          >
            <input
              id="checkout-save-default-address"
              type="checkbox"
              checked={saveAddressAsDefault}
              onChange={(event) => onSaveAddressAsDefaultChange(event.target.checked)}
              className="size-4 shrink-0 accent-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
            />
            <span>{t('address.saveDefault')}</span>
          </label>
        )}
        <FormField id="checkout-voucher-code" label={t('address.voucher')} className="sm:col-span-2">
          <Input
            id="checkout-voucher-code"
            maxLength={40}
            value={voucherCode}
            onChange={(event) => onVoucherCodeChange(normalizeCheckoutVoucherCode(event.target.value))}
            placeholder={t('address.voucherPlaceholder')}
          />
        </FormField>
        {quoteError && localityState !== 'error' && localityState !== 'unavailable' && (
          <FormMessage title={t('address.quoteErrorTitle')} message={quoteError} className="sm:col-span-2" />
        )}
        {localityState === 'ready' && availableLocalities.length > 0 && (
          <div className="sm:col-span-2">
            <Button type="submit" disabled={quoteStatus === 'loading' || wardState === 'loading'}>
              {quoteStatus === 'loading' ? t('address.calculating') : t('address.viewShipping')}
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}
