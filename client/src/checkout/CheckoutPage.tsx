import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Link } from 'react-router';
import {
  catalogImageSrc,
  AuthApiError,
  createCustomerOrder,
  getCheckoutLocalities,
  getCheckoutPaymentCapabilities,
  getCheckoutWards,
  getCustomerDefaultShippingAddress,
  getCustomerPaymentLink,
  requestCheckoutQuote,
  saveCustomerDefaultShippingAddress,
  type CustomerDefaultShippingAddress,
  type CheckoutPaymentMethod,
  type CheckoutPaymentCapabilitiesResponse,
  type CheckoutQuoteResponse,
  type CheckoutWardOption,
  type CustomerOrderPlacementResponse,
} from '../api';
import { useCart } from '../cart/CartProvider';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { useToast } from '../components/ToastProvider';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import { Button } from '../components/ui/button';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';
import CheckoutAddressForm, { type CheckoutAddressDraft } from './CheckoutAddressForm';
import CheckoutQuoteSummary from './CheckoutQuoteSummary';

const emptyAddress: CheckoutAddressDraft = { recipientName: '', phone: '', streetAddress: '', localityId: '', wardCode: '' };

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

function toErrorText(error: unknown): string {
  if (error instanceof AuthApiError) return error.message;
  return 'Chưa tải được báo giá. Kiểm tra kết nối rồi thử lại.';
}

export default function CheckoutPage() {
  const { status: cartStatus, cart, error: cartError, reload: reloadCart } = useCart();
  const toast = useToast();
  const [localityState, setLocalityState] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading');
  const [localities, setLocalities] = useState<Awaited<ReturnType<typeof getCheckoutLocalities>>['localities']>([]);
  const [wards, setWards] = useState<CheckoutWardOption[]>([]);
  const [wardState, setWardState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [wardError, setWardError] = useState('');
  const [defaultAddressState, setDefaultAddressState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [defaultAddress, setDefaultAddress] = useState<CustomerDefaultShippingAddress | null>(null);
  const [defaultAddressError, setDefaultAddressError] = useState('');
  const [saveAddressAsDefault, setSaveAddressAsDefault] = useState(false);
  const [defaultAddressSaveState, setDefaultAddressSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [defaultAddressSaveError, setDefaultAddressSaveError] = useState('');
  const [addressPendingSave, setAddressPendingSave] = useState<CustomerDefaultShippingAddress | null>(null);
  const [paymentCapability, setPaymentCapability] = useState<CheckoutPaymentCapabilitiesResponse | null>(null);
  const [paymentCapabilityState, setPaymentCapabilityState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [paymentCapabilityError, setPaymentCapabilityError] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<CheckoutPaymentMethod | null>(null);
  const [placementBusy, setPlacementBusy] = useState(false);
  const [placementError, setPlacementError] = useState('');
  const [placementResult, setPlacementResult] = useState<CustomerOrderPlacementResponse | null>(null);
  const [now, setNow] = useState(Date.now());
  const placementKey = useRef<{ fingerprint: string; value: string } | null>(null);
  const wardRequestId = useRef(0);
  const [address, setAddress] = useState<CheckoutAddressDraft>(emptyAddress);
  const [quote, setQuote] = useState<CheckoutQuoteResponse | null>(null);
  const [quoteNeedsConfirmation, setQuoteNeedsConfirmation] = useState(false);
  const [quoteStatus, setQuoteStatus] = useState<'idle' | 'loading'>('idle');
  const [quoteError, setQuoteError] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const formRef = useRef<HTMLElement>(null);
  const initialAddress = useRef(JSON.stringify(emptyAddress));
  const addressEdited = useRef(false);
  const isDirty = JSON.stringify(address) !== initialAddress.current;
  const navigationGuard = useUnsavedNavigationGuard(isDirty);
  const selectedLocalityCode = localities.find((item) => item.id === address.localityId)?.code ?? '';

  const loadLocalities = useCallback(async () => {
    setLocalityState('loading');
    try {
      const result = await getCheckoutLocalities();
      setLocalities(result.localities);
      setLocalityState('ready');
      setQuoteError('');
    } catch (error: unknown) {
      setLocalities([]);
      setLocalityState(error instanceof AuthApiError && error.code === 'LOCALITY_CATALOG_UNAVAILABLE' ? 'unavailable' : 'error');
      setQuoteError(toErrorText(error));
    }
  }, []);

  const loadDefaultAddress = useCallback(async () => {
    setDefaultAddressState('loading');
    setDefaultAddressError('');
    try {
      setDefaultAddress(await getCustomerDefaultShippingAddress());
      setDefaultAddressState('ready');
    } catch (error: unknown) {
      setDefaultAddress(null);
      setDefaultAddressState('error');
      setDefaultAddressError(error instanceof AuthApiError
        ? error.message
        : 'Kiểm tra kết nối rồi thử tải địa chỉ mặc định lại.');
    }
  }, []);

  const loadPaymentCapabilities = useCallback(async () => {
    setPaymentCapabilityState('loading');
    setPaymentCapabilityError('');
    try {
      const result = await getCheckoutPaymentCapabilities();
      setPaymentCapability(result);
      setSelectedMethod((current) => {
        if (current && result.methods.some((method) => method.available && method.method === current)) return current;
        return result.methods.find((method) => method.available)?.method ?? null;
      });
      setPaymentCapabilityState('ready');
    } catch (reason: unknown) {
      setPaymentCapability(null);
      setPaymentCapabilityState('error');
      setPaymentCapabilityError(toErrorText(reason));
    }
  }, []);

  const loadWards = useCallback(async (provinceCode: string) => {
    const requestId = ++wardRequestId.current;
    setWardState('loading');
    setWardError('');
    try {
      const result = await getCheckoutWards(provinceCode);
      if (requestId !== wardRequestId.current) return;
      setWards(result);
      setWardState('ready');
    } catch (reason: unknown) {
      if (requestId !== wardRequestId.current) return;
      setWards([]);
      setWardState('error');
      setWardError(toErrorText(reason));
    }
  }, []);

  useEffect(() => {
    void loadLocalities();
  }, [loadLocalities]);

  useEffect(() => {
    if (!selectedLocalityCode) {
      wardRequestId.current += 1;
      setWards([]);
      setWardState('idle');
      setWardError('');
      return;
    }
    void loadWards(selectedLocalityCode);
    return () => { wardRequestId.current += 1; };
  }, [loadWards, selectedLocalityCode]);

  useEffect(() => {
    void loadDefaultAddress();
  }, [loadDefaultAddress]);

  useEffect(() => {
    if (defaultAddressState !== 'ready' || localityState === 'loading' || !defaultAddress || addressEdited.current) return;
    const locality = localityState === 'ready'
      ? localities.find((item) => item.id === defaultAddress.localityId && item.available)
      : undefined;
    const hydratedAddress = {
      ...defaultAddress,
      localityId: locality?.id ?? '',
      wardCode: defaultAddress.wardCode ?? '',
    };
    setAddress(hydratedAddress);
    initialAddress.current = JSON.stringify(hydratedAddress);
  }, [defaultAddress, defaultAddressState, localityState, localities]);

  useEffect(() => {
    void loadPaymentCapabilities();
  }, [loadPaymentCapabilities]);
  useEffect(() => { if (!placementResult?.handoffUrl) return; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [placementResult?.handoffUrl]);

  useEffect(() => {
    if (!quote || !cart) return;
    if (quote.cartId !== cart.cartId || quote.cartVersion !== cart.version) {
      setQuote(null);
      setQuoteNeedsConfirmation(false);
      setQuoteError('Giỏ hàng đã thay đổi. Hãy kiểm tra lại các dòng hàng rồi tạo báo giá mới.');
    }
  }, [cart, quote]);

  function updateAddress(field: keyof CheckoutAddressDraft, value: string) {
    addressEdited.current = true;
    setAddress((current) => ({
      ...current,
      [field]: value,
      ...(field === 'localityId' && value !== current.localityId ? { wardCode: '' } : {}),
    }));
    setQuote(null);
    setQuoteNeedsConfirmation(false);
    setQuoteError('');
    setPlacementResult(null);
    placementKey.current = null;
  }

  async function persistDefaultAddress(addressToSave: CustomerDefaultShippingAddress) {
    setAddressPendingSave(addressToSave);
    setDefaultAddressSaveState('saving');
    setDefaultAddressSaveError('');
    try {
      const saved = await saveCustomerDefaultShippingAddress(addressToSave);
      setDefaultAddress(saved);
      setDefaultAddressSaveState('idle');
      toast.success({ title: 'Đã lưu địa chỉ mặc định', message: 'Địa chỉ này sẽ được điền sẵn ở lần mua sau.' });
    } catch (error: unknown) {
      setDefaultAddressSaveState('error');
      setDefaultAddressSaveError(error instanceof AuthApiError
        ? error.message
        : 'Đơn hàng đã tạo, nhưng chưa lưu được địa chỉ mặc định. Bạn có thể thử lưu lại.');
    }
  }

  async function submitQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cart || cart.items.length === 0 || quoteStatus === 'loading' || !address.localityId ||
      !address.wardCode || !wards.some((ward) => ward.code === address.wardCode)) return;
    const previousQuote = quote;
    setQuoteStatus('loading');
    setQuoteError('');
    setQuote(null);
    try {
      const result = await requestCheckoutQuote({
        expectedCartId: cart.cartId,
        expectedCartVersion: cart.version,
        ...address,
        ...(voucherCode.trim() ? { voucherCode: voucherCode.trim() } : {}),
      });
      setQuote(result);
      setQuoteNeedsConfirmation(Boolean(
        quoteNeedsConfirmation || (previousQuote && previousQuote.quoteFingerprint !== result.quoteFingerprint),
      ));
      setPlacementError('');
      setPlacementResult(null);
      placementKey.current = null;
    } catch (error) {
      setQuoteError(toErrorText(error));
      setQuoteNeedsConfirmation(false);
      if (error instanceof AuthApiError && ['CART_CHANGED', 'INVENTORY_CHANGED'].includes(error.code ?? '')) {
        await reloadCart().catch(() => undefined);
      }
    } finally {
      setQuoteStatus('idle');
    }
  }

  async function submitOrder() {
    if (!quote || quoteNeedsConfirmation || !cart || !selectedMethod || placementBusy) return;
    const capability = paymentCapability?.methods.find((item) => item.method === selectedMethod);
    if (!capability?.available) return;
    setPlacementBusy(true);
    setPlacementError('');
    setDefaultAddressSaveState('idle');
    setDefaultAddressSaveError('');
    const keyFingerprint = `${quote.quoteFingerprint}:${selectedMethod}`;
    const key = placementKey.current?.fingerprint === keyFingerprint
      ? placementKey.current.value
      : crypto.randomUUID();
    placementKey.current = { fingerprint: keyFingerprint, value: key };
    try {
      const result = await createCustomerOrder({
        expectedCartId: cart.cartId,
        expectedCartVersion: cart.version,
        ...address,
        quoteFingerprint: quote.quoteFingerprint,
        ...(quote.voucherCode ? { voucherCode: quote.voucherCode } : {}),
        method: selectedMethod,
        idempotencyKey: key,
      });
      setPlacementResult(result);
      initialAddress.current = JSON.stringify(address);
      if (saveAddressAsDefault) {
        await persistDefaultAddress({ ...address });
      }
      await reloadCart().catch(() => undefined);
    } catch (reason) {
      setPlacementError(toErrorText(reason));
      if (reason instanceof AuthApiError && ['QUOTE_STALE', 'CART_CHANGED', 'INVENTORY_CHANGED'].includes(reason.code ?? '')) {
        setQuote(null);
        await reloadCart().catch(() => undefined);
      }
    } finally {
      setPlacementBusy(false);
    }
  }

  async function openMomo() {
    if (!placementResult || placementBusy) return; setPlacementBusy(true); setPlacementError('');
    try {
      const url = await getCustomerPaymentLink(placementResult.order.id);
      if (!url) { setPlacementError('Liên kết thanh toán không còn khả dụng. Hãy mở đơn để xem trạng thái mới nhất.'); return; }
      window.location.assign(url);
    } catch (reason) { setPlacementError(toErrorText(reason)); }
    finally { setPlacementBusy(false); }
  }

  const lastAttemptStatus = placementResult?.payment.attempts.at(-1)?.status;
  const defaultAddressNeedsLocality = defaultAddressState === 'ready' &&
    localityState === 'ready' &&
    Boolean(defaultAddress) &&
    !localities.some((item) => item.id === defaultAddress?.localityId && item.available);
  const placementMessage = placementResult
    ? placementResult.payment.method === 'COD'
      ? { title: 'Đơn hàng đã được xác nhận', message: 'Bạn sẽ thanh toán khi nhận hàng.', variant: 'success' as const }
      : placementResult.payment.method === 'MOMO' && placementResult.handoffUrl
        ? { title: 'Đơn hàng đã tạo', message: 'Tiếp tục đến MoMo Sandbox. Thanh toán chỉ được cập nhật sau khi hệ thống xác minh.', variant: 'info' as const }
      : placementResult.handoffStatus === 'FAILED_CONFIRMED'
      ? { title: 'Đơn đã tạo, lần thử thanh toán thất bại', message: 'Lần thử đã được xác minh thất bại. Mở đơn hàng để xem trạng thái hiện tại.', variant: 'error' as const }
      : placementResult.handoffStatus === 'UNKNOWN' || placementResult.handoffStatus === 'NOT_CHARGEABLE' || placementResult.handoffStatus === 'METHOD_MISMATCH'
        ? { title: 'Chưa rõ kết quả thanh toán', message: 'Không tạo đơn thứ hai hoặc gửi thêm yêu cầu thu tiền. Mở đơn hàng để tiếp tục theo dõi.', variant: 'info' as const }
        : lastAttemptStatus === 'PENDING'
          ? { title: 'Lần thử thanh toán đang chờ xác minh', message: 'Đơn đã tạo và yêu cầu thanh toán đã được bàn giao. Chưa xác nhận đơn đã thanh toán.', variant: 'info' as const }
          : { title: 'Đơn hàng đã tạo', message: 'Yêu cầu thanh toán đã được bàn giao. Trạng thái thanh toán chưa được xác nhận.', variant: 'info' as const }
    : null;

  return (
    <div className="mx-auto w-full max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeading
          icon={<ReceiptText className="size-4" />}
          title="Rà soát đơn hàng"
          titleId="checkout-heading"
          description="Xem lại toàn bộ giỏ hàng và phí giao hàng hiện tại."
          level="h1"
          className="mb-0"
        />
        <Link to="/cart" className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <ArrowLeft aria-hidden="true" className="size-4" /> Quay lại giỏ hàng
        </Link>
      </div>

      <div className="mt-7 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:gap-10">
        <div className="grid min-w-0 gap-6">
          <section ref={formRef} tabIndex={-1} aria-labelledby="checkout-items-heading" className="min-w-0">
            <h2 id="checkout-items-heading" className="text-lg font-semibold text-ink">Sản phẩm trong giỏ</h2>
            {cartStatus === 'loading' && <div className="mt-4 border-y border-line py-8"><LoadingStatus>Đang tải giỏ hàng…</LoadingStatus></div>}
            {cartStatus === 'error' && <FormMessage title="Chưa tải được giỏ hàng" message={cartError || 'Kiểm tra kết nối rồi thử lại.'} className="mt-4" action={<Button type="button" variant="outline" onClick={() => void reloadCart()}>Tải lại giỏ hàng</Button>} />}
            {cartStatus === 'ready' && cart?.items.length === 0 && (
              <div className="mt-4 border-y border-line py-8">
                <p className="font-medium text-ink">Giỏ hàng đang trống</p>
                <p className="mt-2 text-sm leading-6 text-secondary-text">Thêm sản phẩm vào giỏ trước khi xem phí giao hàng.</p>
                <Button asChild variant="outline" className="mt-4"><Link to="/products">Xem sản phẩm</Link></Button>
              </div>
            )}
            {cartStatus === 'ready' && cart && cart.items.length > 0 && (
              <ul className="mt-3 divide-y divide-line border-y border-line" aria-label="Toàn bộ sản phẩm trong giỏ">
                {cart.items.map((item) => (
                  <li key={item.variantId} className="grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] gap-4 py-4 sm:grid-cols-[5rem_minmax(0,1fr)_auto] sm:items-center">
                    {item.image ? <img src={catalogImageSrc(item.image.url)} alt={item.image.altText} className="size-[4.5rem] rounded-sm object-cover sm:size-20" /> : <div aria-hidden="true" className="flex size-[4.5rem] items-center justify-center rounded-sm bg-surface-muted text-xs text-secondary-text sm:size-20">Nội thất</div>}
                    <div className="min-w-0">
                      <p className="break-words font-medium text-ink">{item.productName}</p>
                      <p className="mt-1 break-all text-xs text-secondary-text">SKU: {item.sku}</p>
                      <p className="mt-1 text-sm text-secondary-text">Số lượng: {item.quantity}</p>
                      {item.availability.state !== 'AVAILABLE' && <p className="mt-1 text-sm text-error-text">{item.statusMessage}</p>}
                    </div>
                    <p className="col-span-2 m-0 text-right text-sm font-semibold text-ink sm:col-span-1">
                      {item.lineTotalVnd === null ? 'Chưa có giá' : formatVnd(item.lineTotalVnd)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {cartStatus === 'ready' && cart && cart.items.length > 0 && (
            <CheckoutAddressForm
              sectionRef={formRef}
              address={address}
              localityState={localityState}
              localities={localities}
              wards={wards}
              wardState={wardState}
              wardError={wardError}
              defaultAddressState={defaultAddressState}
              defaultAddressError={defaultAddressError}
              defaultAddressNeedsLocality={defaultAddressNeedsLocality}
              showSaveDefaultAddress={!placementResult}
              saveAddressAsDefault={saveAddressAsDefault}
              quoteStatus={quoteStatus}
              quoteError={quoteError}
              voucherCode={voucherCode}
               onVoucherCodeChange={setVoucherCode}
               onAddressChange={updateAddress}
              onSaveAddressAsDefaultChange={setSaveAddressAsDefault}
              onSubmit={(event) => void submitQuote(event)}
              onRetryLocalities={() => void loadLocalities()}
              onRetryWards={() => { if (selectedLocalityCode) void loadWards(selectedLocalityCode); }}
              onRetryDefaultAddress={() => void loadDefaultAddress()}
            />
          )}
        </div>

        <CheckoutQuoteSummary cart={cart} quote={quote} />
      </div>

      <section aria-labelledby="checkout-payment-heading" className="mt-6 border border-line bg-surface p-5 sm:p-6">
        <h2 id="checkout-payment-heading" className="text-lg font-semibold text-ink">Thanh toán</h2>
        {paymentCapabilityState === 'loading' && <div className="mt-3"><LoadingStatus>Đang kiểm tra phương thức thanh toán…</LoadingStatus></div>}
        {paymentCapabilityState === 'error' && (
          <FormMessage title="Chưa kiểm tra được phương thức thanh toán" message={paymentCapabilityError || 'Kiểm tra kết nối rồi thử lại.'} className="mt-3" action={<Button type="button" variant="outline" onClick={() => void loadPaymentCapabilities()}>Thử lại</Button>} />
        )}
        {paymentCapabilityState === 'ready' && paymentCapability?.methods.every((method) => !method.available) && (
          <FormMessage
            title="Phương thức thanh toán chưa khả dụng"
            message="Giỏ hàng chưa được đặt. Bạn có thể quay lại giỏ hàng; chưa có khoản thanh toán nào được bắt đầu."
            className="mt-3"
          />
        )}
        {paymentCapabilityState === 'ready' && paymentCapability?.methods.some((method) => method.available) && (
          <div className="mt-3 grid gap-4">
            <fieldset className="grid gap-2"><legend className="font-medium text-ink">Chọn phương thức thanh toán</legend>{paymentCapability.methods.map((method) => <label key={method.method} className="flex min-h-11 items-center gap-3 text-sm text-ink"><input type="radio" name="checkout-payment-method" value={method.method} disabled={!method.available} checked={selectedMethod === method.method} onChange={() => setSelectedMethod(method.method)} />{method.method === 'COD' ? 'Thanh toán khi nhận hàng' : 'MoMo Sandbox'}{!method.available && ' — chưa khả dụng'}</label>)}</fieldset>
            <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={!quote || quoteNeedsConfirmation || !selectedMethod || placementBusy} aria-busy={placementBusy} onClick={() => void submitOrder()}>{placementBusy ? 'Đang tạo đơn…' : 'Xác nhận đơn hàng'}</Button>
          </div>
        )}
        {quoteNeedsConfirmation && <FormMessage title="Giá hoặc phí giao hàng đã thay đổi" message="Hãy kiểm tra breakdown mới và xác nhận báo giá trước khi đặt đơn." variant="info" className="mt-3" action={<Button type="button" variant="outline" onClick={() => setQuoteNeedsConfirmation(false)}>Xác nhận báo giá mới</Button>} />}
        {placementError && <FormMessage title="Chưa tạo được đơn hàng" message={placementError} className="mt-3" />}
        {placementMessage && placementResult && <FormMessage title={placementMessage.title} message={placementMessage.message} variant={placementMessage.variant} className="mt-3" action={<div className="flex flex-wrap gap-2">{placementResult.payment.method === 'MOMO' && placementResult.handoffUrl && placementResult.order.paymentDueAt && now < Date.parse(placementResult.order.paymentDueAt) && <Button type="button" disabled={placementBusy} onClick={() => void openMomo()}>Mở MoMo Sandbox</Button>}{placementResult.payment.method === 'LOCAL_SIMULATOR' && placementResult.payment.providerId === 'LOCAL_SIMULATOR' && <Button asChild><Link to={`/payments/simulator/${encodeURIComponent(placementResult.order.id)}`}>Mở thanh toán mô phỏng</Link></Button>}<Button asChild variant="outline"><Link to={`/orders/${encodeURIComponent(placementResult.order.id)}`}>Mở đơn hàng</Link></Button></div>} />}
        {defaultAddressSaveState === 'saving' && <div role="status" className="mt-3"><LoadingStatus>Đang lưu địa chỉ mặc định…</LoadingStatus></div>}
        {defaultAddressSaveState === 'error' && <FormMessage title="Đơn hàng đã tạo nhưng chưa lưu được địa chỉ mặc định" message={defaultAddressSaveError || 'Bạn có thể thử lưu lại; việc này không ảnh hưởng đến đơn hàng.'} className="mt-3" action={<Button type="button" variant="outline" disabled={!addressPendingSave} onClick={() => addressPendingSave && void persistDefaultAddress(addressPendingSave)}>Thử lưu lại</Button>} />}
        {placementBusy && <div role="status" className="mt-3"><LoadingStatus>{defaultAddressSaveState === 'saving' ? 'Đơn hàng đã tạo. Đang lưu địa chỉ mặc định…' : 'Đang tạo đơn và chuẩn bị thông tin thanh toán…'}</LoadingStatus></div>}
      </section>

      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title="Địa chỉ giao hàng"
        details="Thông tin người nhận bạn vừa nhập chưa được lưu."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={formRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </div>
  );
}
