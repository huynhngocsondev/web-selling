import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  getCheckoutLocalities,
  getCheckoutWards,
  getCustomerDefaultShippingAddress,
  saveCustomerDefaultShippingAddress,
  type CheckoutLocalityOption,
  type CheckoutWardOption,
} from '../api';
import { useAuth } from './AuthProvider';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import i18n from '../i18n';

type AddressDraft = {
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
  wardCode: string;
};

type AddressField = keyof AddressDraft;

const emptyAddress: AddressDraft = {
  recipientName: '',
  phone: '',
  streetAddress: '',
  localityId: '',
  wardCode: '',
};

function getErrorMessage(error: unknown): string {
  return error instanceof AuthApiError ? error.message : i18n.t('account:address.loadErrorFallback');
}

export default function CustomerAddressPanel() {
  const { t } = useTranslation('account');
  const toast = useToast();
  const { user } = useAuth();
  const [address, setAddress] = useState<AddressDraft>(emptyAddress);
  const [localities, setLocalities] = useState<CheckoutLocalityOption[]>([]);
  const [wards, setWards] = useState<CheckoutWardOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [wardState, setWardState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [wardError, setWardError] = useState('');
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AddressField, string>>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const wardRequestId = useRef(0);
  const selectedProvinceCode = localities.find((locality) => locality.id === address.localityId)?.code ?? '';
  const savedLocalityNoLongerListed = Boolean(
    address.localityId && !localities.some((locality) => locality.id === address.localityId),
  );

  const loadAddress = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [localityResponse, savedAddress] = await Promise.all([
        getCheckoutLocalities(),
        getCustomerDefaultShippingAddress(),
      ]);
      setLocalities(localityResponse.localities);
      setAddress(
        savedAddress
          ? {
              ...savedAddress,
              wardCode: savedAddress.wardCode ?? '',
            }
          : emptyAddress,
      );
    } catch (error: unknown) {
      setLocalities([]);
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAddress();
  }, [loadAddress, reloadKey]);

  const loadWards = useCallback(async (provinceCode: string) => {
    const requestId = ++wardRequestId.current;
    setWardState('loading');
    setWardError('');
    try {
      const result = await getCheckoutWards(provinceCode);
      if (requestId !== wardRequestId.current) return;
      setWards(result);
      setWardState('ready');
    } catch (error: unknown) {
      if (requestId !== wardRequestId.current) return;
      setWards([]);
      setWardState('error');
      setWardError(getErrorMessage(error));
    }
  }, []);

  useEffect(() => {
    if (!selectedProvinceCode) {
      wardRequestId.current += 1;
      setWards([]);
      setWardState('idle');
      setWardError('');
      return;
    }
    void loadWards(selectedProvinceCode);
    return () => {
      wardRequestId.current += 1;
    };
  }, [loadWards, selectedProvinceCode]);

  function updateAddress(field: AddressField, value: string) {
    setAddress((current) => ({
      ...current,
      [field]: value,
      ...(field === 'localityId' && value !== current.localityId ? { wardCode: '' } : {}),
    }));
    setFieldErrors((current) => ({
      ...current,
      [field]: undefined,
      ...(field === 'localityId' ? { wardCode: undefined } : {}),
    }));
  }

  function validateAddress(): Partial<Record<AddressField, string>> {
    const errors: Partial<Record<AddressField, string>> = {};
    if (!address.recipientName.trim() || address.recipientName.trim().length > 100) {
      errors.recipientName = t('address.recipientNameError');
    }
    if (!address.phone.trim() || address.phone.trim().length > 40) {
      errors.phone = t('address.phoneError');
    }
    if (!address.streetAddress.trim() || address.streetAddress.trim().length > 300) {
      errors.streetAddress = t('address.streetAddressError');
    }
    if (!address.localityId || !localities.some((locality) => locality.id === address.localityId)) {
      errors.localityId = t('address.localityError');
    }
    if (!address.wardCode || !wards.some((ward) => ward.code === address.wardCode)) {
      errors.wardCode = t('address.wardError');
    }
    return errors;
  }

  async function submitAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validateAddress();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      const saved = await saveCustomerDefaultShippingAddress({
        ...address,
        recipientName: address.recipientName.trim(),
        phone: address.phone.trim(),
        streetAddress: address.streetAddress.trim(),
      });
      setAddress({ ...saved, wardCode: saved.wardCode ?? '' });
      toast.success({ title: t('address.saveSuccessTitle'), message: t('address.saveSuccessMessage') });
    } catch (error: unknown) {
      toast.error({
        title: t('address.saveErrorTitle'),
        message: error instanceof AuthApiError ? error.message : t('address.saveErrorFallback'),
      });
    } finally {
      setSaving(false);
    }
  }

  const savedWardNoLongerListed =
    wardState === 'ready' &&
    Boolean(address.wardCode) &&
    !wards.some((ward) => ward.code === address.wardCode);

  return (
    <section
      className="min-w-0 border border-line bg-surface p-5 sm:p-6"
      aria-labelledby="account-address-heading"
    >
      <div className="flex items-start gap-3 border-b border-line pb-4">
        <span
          className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-forest"
          aria-hidden="true"
        >
          <MapPin className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id="account-address-heading" className="m-0 text-lg font-semibold text-ink">
            {t('address.heading')}
          </h2>
          <p className="mt-1 text-sm leading-5 text-secondary-text">{t('address.description')}</p>
        </div>
      </div>

      {loading && (
        <div className="py-6">
          <LoadingStatus>{t('address.loading')}</LoadingStatus>
        </div>
      )}
      {!loading && loadError && (
        <div className="mt-4">
          <FormMessage
            title={t('address.loadErrorTitle')}
            message={loadError}
            action={
              <Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                {t('address.reload')}
              </Button>
            }
          />
        </div>
      )}
      {!loading && !loadError && (
        <form
          className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2"
          onSubmit={(event) => void submitAddress(event)}
          noValidate
        >
          <FormField id="account-address-email" label={t('address.email')}>
            <Input
              id="account-address-email"
              type="email"
              value={user?.email ?? ''}
              readOnly
              aria-readonly="true"
              className="bg-surface-muted"
            />
          </FormField>
          <FormField
            id="account-address-recipient"
            label={t('address.recipientName')}
            error={fieldErrors.recipientName}
          >
            <Input
              id="account-address-recipient"
              value={address.recipientName}
              onChange={(event) => updateAddress('recipientName', event.target.value)}
              autoComplete="name"
              maxLength={100}
              required
              aria-invalid={Boolean(fieldErrors.recipientName)}
              aria-describedby={fieldErrors.recipientName ? 'account-address-recipient-error' : undefined}
            />
          </FormField>
          <FormField id="account-address-phone" label={t('address.phone')} error={fieldErrors.phone}>
            <Input
              id="account-address-phone"
              type="tel"
              value={address.phone}
              onChange={(event) => updateAddress('phone', event.target.value)}
              autoComplete="tel"
              maxLength={40}
              required
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={fieldErrors.phone ? 'account-address-phone-error' : undefined}
            />
          </FormField>
          <FormField
            id="account-address-province"
            label={t('address.locality')}
            error={fieldErrors.localityId}
          >
            <Select value={address.localityId} onValueChange={(value) => updateAddress('localityId', value)}>
              <SelectTrigger
                id="account-address-province"
                className="w-full"
                aria-label={t('address.locality')}
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.localityId)}
                aria-describedby={fieldErrors.localityId ? 'account-address-province-error' : undefined}
              >
                <SelectValue placeholder={t('address.localityPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {localities.map((locality) => (
                  <SelectItem key={locality.id} value={locality.id}>
                    {locality.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          {savedLocalityNoLongerListed && (
            <p className="sm:col-span-2 text-sm leading-5 text-secondary-text">
              {t('address.localityNotListed')}
            </p>
          )}
          <FormField id="account-address-ward" label={t('address.ward')} error={fieldErrors.wardCode}>
            <Select
              value={address.wardCode}
              onValueChange={(value) => updateAddress('wardCode', value)}
              disabled={wardState !== 'ready' || wards.length === 0}
            >
              <SelectTrigger
                id="account-address-ward"
                className="w-full"
                aria-label={t('address.ward')}
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.wardCode)}
                aria-describedby={fieldErrors.wardCode ? 'account-address-ward-error' : undefined}
              >
                <SelectValue
                  placeholder={
                    wardState === 'ready'
                      ? t('address.wardPlaceholder')
                      : t('address.wardSelectLocalityFirst')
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
          {wardState === 'loading' && (
            <p role="status" aria-live="polite" className="sm:col-span-2 text-sm text-secondary-text">
              {t('address.wardLoading')}
            </p>
          )}
          {wardState === 'error' && (
            <div className="sm:col-span-2">
              <FormMessage
                title={t('address.wardLoadErrorTitle')}
                message={wardError}
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      if (selectedProvinceCode) void loadWards(selectedProvinceCode);
                    }}
                  >
                    {t('address.wardReload')}
                  </Button>
                }
              />
            </div>
          )}
          {savedWardNoLongerListed && (
            <p className="sm:col-span-2 text-sm leading-5 text-error-text">{t('address.wardNotListed')}</p>
          )}
          <FormField
            id="account-address-street"
            label={t('address.streetAddress')}
            className="sm:col-span-2"
            error={fieldErrors.streetAddress}
          >
            <Input
              id="account-address-street"
              value={address.streetAddress}
              onChange={(event) => updateAddress('streetAddress', event.target.value)}
              autoComplete="street-address"
              maxLength={300}
              required
              aria-invalid={Boolean(fieldErrors.streetAddress)}
              aria-describedby={fieldErrors.streetAddress ? 'account-address-street-error' : undefined}
            />
          </FormField>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={saving || wardState !== 'ready' || savedWardNoLongerListed}>
              {saving ? t('address.saving') : t('address.save')}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
