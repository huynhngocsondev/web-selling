import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MapPin } from 'lucide-react';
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
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';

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
  return error instanceof AuthApiError
    ? error.message
    : 'Không thể kết nối để tải địa chỉ. Kiểm tra mạng rồi thử lại.';
}

export default function CustomerAddressPanel() {
  const { user } = useAuth();
  const [address, setAddress] = useState<AddressDraft>(emptyAddress);
  const [localities, setLocalities] = useState<CheckoutLocalityOption[]>([]);
  const [wards, setWards] = useState<CheckoutWardOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [wardState, setWardState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [wardError, setWardError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AddressField, string>>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const wardRequestId = useRef(0);
  const selectedProvinceCode = localities.find((locality) => locality.id === address.localityId)?.code ?? '';
  const savedLocalityNoLongerListed = Boolean(address.localityId && !localities.some((locality) => locality.id === address.localityId));

  const loadAddress = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [localityResponse, savedAddress] = await Promise.all([
        getCheckoutLocalities(),
        getCustomerDefaultShippingAddress(),
      ]);
      setLocalities(localityResponse.localities);
      setAddress(savedAddress ? {
        ...savedAddress,
        wardCode: savedAddress.wardCode ?? '',
      } : emptyAddress);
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
    return () => { wardRequestId.current += 1; };
  }, [loadWards, selectedProvinceCode]);

  function updateAddress(field: AddressField, value: string) {
    setAddress((current) => ({
      ...current,
      [field]: value,
      ...(field === 'localityId' && value !== current.localityId ? { wardCode: '' } : {}),
    }));
    setFieldErrors((current) => ({ ...current, [field]: undefined, ...(field === 'localityId' ? { wardCode: undefined } : {}) }));
    setSaveError('');
    setSavedMessage('');
  }

  function validateAddress(): Partial<Record<AddressField, string>> {
    const errors: Partial<Record<AddressField, string>> = {};
    if (!address.recipientName.trim() || address.recipientName.trim().length > 100) {
      errors.recipientName = 'Nhập tên người nhận (tối đa 100 ký tự).';
    }
    if (!address.phone.trim() || address.phone.trim().length > 40) {
      errors.phone = 'Nhập số điện thoại liên hệ (tối đa 40 ký tự).';
    }
    if (!address.streetAddress.trim() || address.streetAddress.trim().length > 300) {
      errors.streetAddress = 'Nhập địa chỉ cụ thể (tối đa 300 ký tự).';
    }
    if (!address.localityId || !localities.some((locality) => locality.id === address.localityId)) {
      errors.localityId = 'Chọn tỉnh/thành trong danh sách.';
    }
    if (!address.wardCode || !wards.some((ward) => ward.code === address.wardCode)) {
      errors.wardCode = 'Chọn phường/xã trong danh sách.';
    }
    return errors;
  }

  async function submitAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validateAddress();
    setFieldErrors(errors);
    setSaveError('');
    setSavedMessage('');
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
      setSavedMessage('Địa chỉ mặc định đã được lưu cho lần mua sau.');
    } catch (error: unknown) {
      setSaveError(error instanceof AuthApiError
        ? error.message
        : 'Chưa lưu được địa chỉ. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setSaving(false);
    }
  }

  const savedWardNoLongerListed = wardState === 'ready' && Boolean(address.wardCode) &&
    !wards.some((ward) => ward.code === address.wardCode);

  return (
    <section className="min-w-0 border border-line bg-surface p-5 sm:p-6" aria-labelledby="account-address-heading">
      <div className="flex items-start gap-3 border-b border-line pb-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-forest" aria-hidden="true">
          <MapPin className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id="account-address-heading" className="m-0 text-lg font-semibold text-ink">Địa chỉ giao hàng</h2>
          <p className="mt-1 text-sm leading-5 text-secondary-text">Lưu địa chỉ để điền nhanh hơn ở lần mua sau.</p>
        </div>
      </div>

      {loading && <div className="py-6"><LoadingStatus>Đang tải địa chỉ…</LoadingStatus></div>}
      {!loading && loadError && (
        <div className="mt-4">
          <FormMessage
            title="Chưa tải được thông tin địa chỉ"
            message={loadError}
            action={<Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>Tải lại</Button>}
          />
        </div>
      )}
      {!loading && !loadError && (
        <form className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2" onSubmit={(event) => void submitAddress(event)} noValidate>
          <FormField id="account-address-email" label="Email">
            <Input id="account-address-email" type="email" value={user?.email ?? ''} readOnly aria-readonly="true" className="bg-surface-muted" />
          </FormField>
          <FormField id="account-address-recipient" label="Tên người nhận" error={fieldErrors.recipientName}>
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
          <FormField id="account-address-phone" label="Số điện thoại" error={fieldErrors.phone}>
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
          <FormField id="account-address-province" label="Tỉnh / Thành phố" error={fieldErrors.localityId}>
            <Select value={address.localityId} onValueChange={(value) => updateAddress('localityId', value)}>
              <SelectTrigger
                id="account-address-province"
                className="w-full"
                aria-label="Tỉnh / Thành phố"
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.localityId)}
                aria-describedby={fieldErrors.localityId ? 'account-address-province-error' : undefined}
              >
                <SelectValue placeholder="Chọn tỉnh/thành" />
              </SelectTrigger>
              <SelectContent>
                {localities.map((locality) => <SelectItem key={locality.id} value={locality.id}>{locality.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
          {savedLocalityNoLongerListed && (
            <p className="sm:col-span-2 text-sm leading-5 text-secondary-text">Tỉnh/thành đã lưu không còn trong danh sách hiện hành. Hãy chọn lại trước khi cập nhật.</p>
          )}
          <FormField id="account-address-ward" label="Phường / Xã" error={fieldErrors.wardCode}>
            <Select value={address.wardCode} onValueChange={(value) => updateAddress('wardCode', value)} disabled={wardState !== 'ready' || wards.length === 0}>
              <SelectTrigger
                id="account-address-ward"
                className="w-full"
                aria-label="Phường / Xã"
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.wardCode)}
                aria-describedby={fieldErrors.wardCode ? 'account-address-ward-error' : undefined}
              >
                <SelectValue placeholder={wardState === 'ready' ? 'Chọn phường/xã' : 'Chọn tỉnh/thành trước'} />
              </SelectTrigger>
              <SelectContent>
                {wards.map((ward) => <SelectItem key={ward.code} value={ward.code}>{ward.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
          {wardState === 'loading' && <p role="status" aria-live="polite" className="sm:col-span-2 text-sm text-secondary-text">Đang tải phường/xã…</p>}
          {wardState === 'error' && (
            <div className="sm:col-span-2">
              <FormMessage
                title="Chưa tải được phường/xã"
                message={wardError}
                action={<Button type="button" variant="outline" onClick={() => { if (selectedProvinceCode) void loadWards(selectedProvinceCode); }}>Tải lại danh sách</Button>}
              />
            </div>
          )}
          {savedWardNoLongerListed && (
            <p className="sm:col-span-2 text-sm leading-5 text-error-text">Phường/xã đã lưu không còn trong danh sách. Hãy chọn lại trước khi cập nhật địa chỉ.</p>
          )}
          <FormField id="account-address-street" label="Địa chỉ cụ thể" className="sm:col-span-2" error={fieldErrors.streetAddress}>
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
          {saveError && (
            <div className="sm:col-span-2">
              <FormMessage title="Chưa lưu được địa chỉ" message={saveError} />
            </div>
          )}
          {savedMessage && (
            <div className="sm:col-span-2">
              <FormMessage variant="success" title="Đã lưu địa chỉ" message={savedMessage} />
            </div>
          )}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={saving || wardState !== 'ready' || savedWardNoLongerListed}>
              {saving ? 'Đang lưu…' : 'Lưu địa chỉ'}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
