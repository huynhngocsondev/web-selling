import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Link } from 'react-router';
import {
  AuthApiError,
  createCustomerOrder,
  getCheckoutLocalities,
  getCheckoutPaymentCapabilities,
  requestCheckoutQuote,
  type CheckoutPaymentMethod,
  type CheckoutPaymentCapabilitiesResponse,
  type CheckoutQuoteResponse,
  type CustomerOrderPlacementResponse,
} from '../api';
import { useCart } from '../cart/CartProvider';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import { Button } from '../components/ui/button';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';
import CheckoutAddressForm, { type CheckoutAddressDraft } from './CheckoutAddressForm';
import CheckoutQuoteSummary from './CheckoutQuoteSummary';

const emptyAddress: CheckoutAddressDraft = { recipientName: '', phone: '', streetAddress: '', localityId: '' };

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

function toErrorText(error: unknown): string {
  if (error instanceof AuthApiError) return error.message;
  return 'Chưa tải được báo giá. Kiểm tra kết nối rồi thử lại.';
}

export default function CheckoutPage() {
  const { status: cartStatus, cart, error: cartError, reload: reloadCart } = useCart();
  const [localityState, setLocalityState] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading');
  const [localities, setLocalities] = useState<Awaited<ReturnType<typeof getCheckoutLocalities>>['localities']>([]);
  const [paymentCapability, setPaymentCapability] = useState<CheckoutPaymentCapabilitiesResponse | null>(null);
  const [paymentCapabilityState, setPaymentCapabilityState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [paymentCapabilityError, setPaymentCapabilityError] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<CheckoutPaymentMethod | null>(null);
  const [placementBusy, setPlacementBusy] = useState(false);
  const [placementError, setPlacementError] = useState('');
  const [placementResult, setPlacementResult] = useState<CustomerOrderPlacementResponse | null>(null);
  const placementKey = useRef<{ fingerprint: string; value: string } | null>(null);
  const [address, setAddress] = useState<CheckoutAddressDraft>(emptyAddress);
  const [quote, setQuote] = useState<CheckoutQuoteResponse | null>(null);
  const [quoteNeedsConfirmation, setQuoteNeedsConfirmation] = useState(false);
  const [quoteStatus, setQuoteStatus] = useState<'idle' | 'loading'>('idle');
  const [quoteError, setQuoteError] = useState('');
  const formRef = useRef<HTMLElement>(null);
  const initialAddress = useRef(JSON.stringify(emptyAddress));
  const isDirty = JSON.stringify(address) !== initialAddress.current;
  const navigationGuard = useUnsavedNavigationGuard(isDirty);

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

  useEffect(() => {
    void loadLocalities();
  }, [loadLocalities]);

  useEffect(() => {
    void loadPaymentCapabilities();
  }, [loadPaymentCapabilities]);

  useEffect(() => {
    if (!quote || !cart) return;
    if (quote.cartId !== cart.cartId || quote.cartVersion !== cart.version) {
      setQuote(null);
      setQuoteNeedsConfirmation(false);
      setQuoteError('Giỏ hàng đã thay đổi. Hãy kiểm tra lại các dòng hàng rồi tạo báo giá mới.');
    }
  }, [cart, quote]);

  function updateAddress(field: keyof CheckoutAddressDraft, value: string) {
    setAddress((current) => ({ ...current, [field]: value }));
    setQuote(null);
    setQuoteNeedsConfirmation(false);
    setQuoteError('');
    setPlacementResult(null);
    placementKey.current = null;
  }

  async function submitQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cart || cart.items.length === 0 || quoteStatus === 'loading' || !address.localityId) return;
    const previousQuote = quote;
    setQuoteStatus('loading');
    setQuoteError('');
    setQuote(null);
    try {
      const result = await requestCheckoutQuote({
        expectedCartId: cart.cartId,
        expectedCartVersion: cart.version,
        ...address,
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
    const key = placementKey.current?.fingerprint === quote.quoteFingerprint
      ? placementKey.current.value
      : crypto.randomUUID();
    placementKey.current = { fingerprint: quote.quoteFingerprint, value: key };
    try {
      const result = await createCustomerOrder({
        expectedCartId: cart.cartId,
        expectedCartVersion: cart.version,
        ...address,
        quoteFingerprint: quote.quoteFingerprint,
        method: selectedMethod,
        idempotencyKey: key,
      });
      setPlacementResult(result);
      initialAddress.current = JSON.stringify(address);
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

  const availableMethods = paymentCapability?.methods.filter((method) => method.available) ?? [];
  const lastAttemptStatus = placementResult?.payment.attempts.at(-1)?.status;
  const placementMessage = placementResult
    ? placementResult.handoffStatus === 'FAILED_CONFIRMED'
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
                    {item.image ? <img src={item.image.url} alt={item.image.altText} className="size-[4.5rem] rounded-sm object-cover sm:size-20" /> : <div aria-hidden="true" className="flex size-[4.5rem] items-center justify-center rounded-sm bg-surface-muted text-xs text-secondary-text sm:size-20">Nội thất</div>}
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
              quoteStatus={quoteStatus}
              quoteError={quoteError}
              onAddressChange={updateAddress}
              onSubmit={(event) => void submitQuote(event)}
              onRetryLocalities={() => void loadLocalities()}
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
            <fieldset className="grid gap-2"><legend className="font-medium text-ink">Chọn phương thức thanh toán</legend>{availableMethods.map((method) => <label key={method.method} className="flex min-h-11 items-center gap-3 text-sm text-ink"><input type="radio" name="checkout-payment-method" value={method.method} checked={selectedMethod === method.method} onChange={() => setSelectedMethod(method.method)} />{method.method === 'MOMO' ? 'MoMo' : method.method === 'BANK_TRANSFER' ? 'Chuyển khoản' : 'Thanh toán mô phỏng — không dùng tiền thật'}</label>)}</fieldset>
            <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={!quote || quoteNeedsConfirmation || !selectedMethod || placementBusy} aria-busy={placementBusy} onClick={() => void submitOrder()}>{placementBusy ? 'Đang tạo đơn…' : 'Xác nhận đơn hàng'}</Button>
          </div>
        )}
        {quoteNeedsConfirmation && <FormMessage title="Giá hoặc phí giao hàng đã thay đổi" message="Hãy kiểm tra breakdown mới và xác nhận báo giá trước khi đặt đơn." variant="info" className="mt-3" action={<Button type="button" variant="outline" onClick={() => setQuoteNeedsConfirmation(false)}>Xác nhận báo giá mới</Button>} />}
        {placementError && <FormMessage title="Chưa tạo được đơn hàng" message={placementError} className="mt-3" />}
        {placementMessage && placementResult && <FormMessage title={placementMessage.title} message={placementMessage.message} variant={placementMessage.variant} className="mt-3" action={<div className="flex flex-wrap gap-2">{placementResult.payment.method === 'LOCAL_SIMULATOR' && placementResult.payment.providerId === 'LOCAL_SIMULATOR' && <Button asChild><Link to={`/payments/simulator/${encodeURIComponent(placementResult.order.id)}`}>Mở thanh toán mô phỏng</Link></Button>}<Button asChild variant="outline"><Link to={`/orders/${encodeURIComponent(placementResult.order.id)}`}>Mở đơn hàng</Link></Button></div>} />}
        {placementBusy && <div role="status" className="mt-3"><LoadingStatus>Đang tạo đơn và chuẩn bị thông tin thanh toán…</LoadingStatus></div>}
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
