import { MapPin } from 'lucide-react';
import type { FormEvent, RefObject } from 'react';
import type { CheckoutLocalityOption, CheckoutWardOption } from '../api';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { normalizeCheckoutVoucherCode } from './voucher-code';

export interface CheckoutAddressDraft {
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
  wardCode: string;
}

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
  const availableLocalities = localities.filter((locality) => locality.available);

  return (
    <section ref={sectionRef} tabIndex={-1} aria-labelledby="checkout-address-heading" className="border border-line bg-surface p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <MapPin aria-hidden="true" className="mt-1 size-5 shrink-0 text-forest" />
        <div>
          <h2 id="checkout-address-heading" className="text-lg font-semibold text-ink">Địa chỉ giao hàng</h2>
          <p className="mt-1 text-sm leading-6 text-secondary-text">Nhập thông tin người nhận để xem phí giao hàng hiện tại.</p>
        </div>
      </div>
      {defaultAddressState === 'loading' && <p role="status" aria-live="polite" className="mt-4 text-sm text-secondary-text">Đang tải địa chỉ mặc định…</p>}
      {defaultAddressState === 'error' && <FormMessage title="Chưa tải được địa chỉ đã lưu" message={defaultAddressError || 'Bạn vẫn có thể nhập địa chỉ giao hàng bên dưới.'} variant="info" className="mt-4" action={<Button type="button" variant="outline" onClick={onRetryDefaultAddress}>Tải lại</Button>} />}
      {defaultAddressNeedsLocality && <FormMessage title="Cần chọn lại tỉnh/thành" message="Tỉnh/thành đã lưu không còn trong danh sách đang phục vụ. Hãy chọn địa phương hiện có trước khi xem phí giao hàng." variant="info" className="mt-4" />}
      {localityState === 'loading' && <p role="status" aria-live="polite" className="mt-4 text-sm text-secondary-text">Đang tải danh sách tỉnh/thành…</p>}
      {localityState === 'unavailable' && <FormMessage title="Chưa thể chọn tỉnh/thành" message="Danh sách địa phương đang được cập nhật. Bạn có thể xem lại giỏ hàng; hiện chưa thể tính phí giao hàng." className="mt-4" />}
      {localityState === 'error' && <FormMessage title="Chưa tải được tỉnh/thành" message={quoteError || 'Kiểm tra kết nối rồi thử lại.'} className="mt-4" action={<Button type="button" variant="outline" onClick={onRetryLocalities}>Tải lại danh sách</Button>} />}
      {localityState === 'ready' && availableLocalities.length === 0 && <FormMessage title="Chưa có nơi nhận hàng phù hợp" message="Hiện chưa có tỉnh/thành đang được phục vụ để tính phí giao hàng." className="mt-4" />}
      <form onSubmit={onSubmit} className="mt-5 grid gap-4 sm:grid-cols-2" aria-busy={quoteStatus === 'loading'}>
        <FormField id="checkout-recipient-name" label="Tên người nhận">
          <Input id="checkout-recipient-name" autoComplete="name" required maxLength={100} value={address.recipientName} onChange={(event) => onAddressChange('recipientName', event.target.value)} />
        </FormField>
        <FormField id="checkout-phone" label="Số liên hệ">
          <Input id="checkout-phone" type="tel" autoComplete="tel" required maxLength={40} value={address.phone} onChange={(event) => onAddressChange('phone', event.target.value)} />
        </FormField>
        <FormField id="checkout-street" label="Địa chỉ cụ thể" className="sm:col-span-2">
          <Input id="checkout-street" autoComplete="street-address" required maxLength={300} value={address.streetAddress} onChange={(event) => onAddressChange('streetAddress', event.target.value)} />
        </FormField>
        <FormField id="checkout-locality" label="Tỉnh / Thành phố">
          <Select value={address.localityId} onValueChange={(value) => onAddressChange('localityId', value)} disabled={localityState !== 'ready' || availableLocalities.length === 0}>
            <SelectTrigger id="checkout-locality" className="w-full" aria-label="Tỉnh / Thành phố" aria-required="true">
              <SelectValue placeholder={localityState === 'ready' ? 'Chọn tỉnh/thành' : 'Danh sách chưa khả dụng'} />
            </SelectTrigger>
            <SelectContent>
              {availableLocalities.map((locality) => <SelectItem key={locality.id} value={locality.id}>{locality.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        <FormField id="checkout-ward" label="Phường / Xã">
          <Select value={address.wardCode} onValueChange={(value) => onAddressChange('wardCode', value)} disabled={wardState !== 'ready' || wards.length === 0}>
            <SelectTrigger id="checkout-ward" className="w-full" aria-label="Phường / Xã" aria-required="true">
              <SelectValue placeholder={wardState === 'ready' ? 'Chọn phường/xã' : 'Chọn tỉnh/thành trước'} />
            </SelectTrigger>
            <SelectContent>
              {wards.map((ward) => <SelectItem key={ward.code} value={ward.code}>{ward.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        {wardState === 'ready' && !wards.some((ward) => ward.code === address.wardCode) && (
          <p className="sm:col-span-2 text-sm leading-5 text-secondary-text">
            {address.wardCode ? 'Phường/xã đã lưu không còn trong danh sách. Hãy chọn lại.' : 'Chọn phường/xã để tiếp tục.'}
          </p>
        )}
        {wardState === 'loading' && <p role="status" aria-live="polite" className="sm:col-span-2 text-sm text-secondary-text">Đang tải phường/xã…</p>}
        {wardState === 'error' && <FormMessage title="Chưa tải được phường/xã" message={wardError || 'Kiểm tra kết nối rồi thử lại.'} className="sm:col-span-2" action={<Button type="button" variant="outline" onClick={onRetryWards}>Tải lại danh sách</Button>} />}
        {showSaveDefaultAddress && (
          <label htmlFor="checkout-save-default-address" className="sm:col-span-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
            <input
              id="checkout-save-default-address"
              type="checkbox"
              checked={saveAddressAsDefault}
              onChange={(event) => onSaveAddressAsDefaultChange(event.target.checked)}
              className="size-4 shrink-0 accent-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
            />
            <span>Lưu địa chỉ này làm mặc định cho lần mua sau</span>
          </label>
        )}
        <FormField id="checkout-voucher-code" label="Mã giảm giá (nếu có)" className="sm:col-span-2">
          <Input id="checkout-voucher-code" maxLength={40} value={voucherCode} onChange={(event) => onVoucherCodeChange(normalizeCheckoutVoucherCode(event.target.value))} placeholder="Nhập mã voucher" />
        </FormField>
        {quoteError && localityState !== 'error' && localityState !== 'unavailable' && <FormMessage title="Chưa tạo được báo giá" message={quoteError} className="sm:col-span-2" />}
        {localityState === 'ready' && availableLocalities.length > 0 && <div className="sm:col-span-2">
          <Button type="submit" disabled={quoteStatus === 'loading' || !address.localityId || !wards.some((ward) => ward.code === address.wardCode)}>
            {quoteStatus === 'loading' ? 'Đang tính phí…' : 'Xem phí giao hàng'}
          </Button>
        </div>}
      </form>
    </section>
  );
}
