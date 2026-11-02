import { MapPin } from 'lucide-react';
import type { FormEvent, RefObject } from 'react';
import type { CheckoutLocalityOption } from '../api';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';

export interface CheckoutAddressDraft {
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
}

export default function CheckoutAddressForm({
  address,
  localityState,
  localities,
  quoteStatus,
  quoteError,
  onAddressChange,
  onSubmit,
  onRetryLocalities,
  sectionRef,
}: {
  address: CheckoutAddressDraft;
  localityState: 'loading' | 'ready' | 'unavailable' | 'error';
  localities: CheckoutLocalityOption[];
  quoteStatus: 'idle' | 'loading';
  quoteError: string;
  onAddressChange: (field: keyof CheckoutAddressDraft, value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onRetryLocalities: () => void;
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
        <FormField id="checkout-locality" label="Tỉnh/thành" className="sm:col-span-2">
          <Select value={address.localityId} onValueChange={(value) => onAddressChange('localityId', value)} disabled={localityState !== 'ready' || availableLocalities.length === 0}>
            <SelectTrigger id="checkout-locality" className="w-full" aria-label="Tỉnh/thành">
              <SelectValue placeholder={localityState === 'ready' ? 'Chọn tỉnh/thành' : 'Danh sách chưa khả dụng'} />
            </SelectTrigger>
            <SelectContent>
              {availableLocalities.map((locality) => <SelectItem key={locality.id} value={locality.id}>{locality.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        {quoteError && localityState !== 'error' && localityState !== 'unavailable' && <FormMessage title="Chưa tạo được báo giá" message={quoteError} className="sm:col-span-2" />}
        {localityState === 'ready' && availableLocalities.length > 0 && <div className="sm:col-span-2">
          <Button type="submit" disabled={quoteStatus === 'loading' || !address.localityId}>
            {quoteStatus === 'loading' ? 'Đang tính phí…' : 'Xem phí giao hàng'}
          </Button>
        </div>}
      </form>
    </section>
  );
}
