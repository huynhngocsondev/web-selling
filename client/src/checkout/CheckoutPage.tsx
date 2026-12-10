import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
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
import i18n from '../i18n';
import { formatVnd } from '../lib/format';
import CheckoutAddressForm, { type CheckoutAddressDraft } from './CheckoutAddressForm';
import CheckoutQuoteSummary from './CheckoutQuoteSummary';

const emptyAddress: CheckoutAddressDraft = {
  recipientName: '',
  phone: '',
  streetAddress: '',
  localityId: '',
  wardCode: '',
};

function toErrorText(error: unknown): string {
  if (error instanceof AuthApiError) return error.message;
  return i18n.t('checkout:page.quoteLoadError');
}

export default function CheckoutPage() {
  const { t } = useTranslation(['checkout', 'cart']);
  const { status: cartStatus, cart, error: cartError, reload: reloadCart } = useCart();
  const toast = useToast();
  const [localityState, setLocalityState] = useState<'loading' | 'ready' | 'unavailable' | 'error'>(
    'loading',
  );
  const [localities, setLocalities] = useState<
    Awaited<ReturnType<typeof getCheckoutLocalities>>['localities']
  >([]);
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
  const [paymentCapability, setPaymentCapability] = useState<CheckoutPaymentCapabilitiesResponse | null>(
    null,
  );
  const [paymentCapabilityState, setPaymentCapabilityState] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [paymentCapabilityError, setPaymentCapabilityError] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<CheckoutPaymentMethod | null>(null);
  const [placementBusy, setPlacementBusy] = useState(false);
  const [placementError, setPlacementError] = useState('');
  const [placementResult, setPlacementResult] = useState<CustomerOrderPlacementResponse | null>(null);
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
      setLocalityState(
        error instanceof AuthApiError && error.code === 'LOCALITY_CATALOG_UNAVAILABLE'
          ? 'unavailable'
          : 'error',
      );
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
      setDefaultAddressError(
        error instanceof AuthApiError ? error.message : i18n.t('checkout:page.defaultAddressLoadError'),
      );
    }
  }, []);

  const loadPaymentCapabilities = useCallback(async () => {
    setPaymentCapabilityState('loading');
    setPaymentCapabilityError('');
    try {
      const result = await getCheckoutPaymentCapabilities();
      setPaymentCapability(result);
      setSelectedMethod((current) => {
        if (current && result.methods.some((method) => method.available && method.method === current))
          return current;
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
    return () => {
      wardRequestId.current += 1;
    };
  }, [loadWards, selectedLocalityCode]);

  useEffect(() => {
    void loadDefaultAddress();
  }, [loadDefaultAddress]);

  useEffect(() => {
    if (
      defaultAddressState !== 'ready' ||
      localityState === 'loading' ||
      !defaultAddress ||
      addressEdited.current
    )
      return;
    const locality =
      localityState === 'ready'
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

  useEffect(() => {
    if (!quote || !cart) return;
    if (quote.cartId !== cart.cartId || quote.cartVersion !== cart.version) {
      setQuote(null);
      setQuoteNeedsConfirmation(false);
      setQuoteError(i18n.t('checkout:page.cartChanged'));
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
      toast.success({
        title: i18n.t('checkout:page.defaultSavedTitle'),
        message: i18n.t('checkout:page.defaultSavedMessage'),
      });
    } catch (error: unknown) {
      setDefaultAddressSaveState('error');
      setDefaultAddressSaveError(
        error instanceof AuthApiError ? error.message : i18n.t('checkout:page.defaultSaveError'),
      );
    }
  }

  async function submitQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !cart ||
      cart.items.length === 0 ||
      quoteStatus === 'loading' ||
      !address.localityId ||
      !address.wardCode ||
      !wards.some((ward) => ward.code === address.wardCode)
    )
      return;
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
      setQuoteNeedsConfirmation(
        Boolean(
          quoteNeedsConfirmation ||
          (previousQuote && previousQuote.quoteFingerprint !== result.quoteFingerprint),
        ),
      );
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
    if (!quote || quoteNeedsConfirmation || !cart || !selectedMethod || placementBusy || placementResult)
      return;
    const capability = paymentCapability?.methods.find((item) => item.method === selectedMethod);
    if (!capability?.available) return;
    setPlacementBusy(true);
    setPlacementError('');
    setDefaultAddressSaveState('idle');
    setDefaultAddressSaveError('');
    const keyFingerprint = `${quote.quoteFingerprint}:${selectedMethod}`;
    const key =
      placementKey.current?.fingerprint === keyFingerprint ? placementKey.current.value : crypto.randomUUID();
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
      if (result.payment.method === 'VNPAY' && result.handoffUrl) {
        await redirectToVnpay(result.order.id);
      }
    } catch (reason) {
      setPlacementError(toErrorText(reason));
      if (
        reason instanceof AuthApiError &&
        ['QUOTE_STALE', 'CART_CHANGED', 'INVENTORY_CHANGED'].includes(reason.code ?? '')
      ) {
        setQuote(null);
        await reloadCart().catch(() => undefined);
      }
    } finally {
      setPlacementBusy(false);
    }
  }

  async function redirectToVnpay(orderId: string) {
    try {
      const url = await getCustomerPaymentLink(orderId);
      if (url) {
        window.location.assign(url);
        return;
      }
      setPlacementError(i18n.t('checkout:page.handoffUnavailable'));
    } catch {
      setPlacementError(i18n.t('checkout:page.handoffCheckOrder'));
    }
  }

  const lastAttemptStatus = placementResult?.payment.attempts.at(-1)?.status;
  const defaultAddressNeedsLocality =
    defaultAddressState === 'ready' &&
    localityState === 'ready' &&
    Boolean(defaultAddress) &&
    !localities.some((item) => item.id === defaultAddress?.localityId && item.available);
  const placementMessage = placementResult
    ? placementResult.payment.method === 'COD'
      ? {
          title: t('page.codConfirmedTitle'),
          message: t('page.codConfirmedMessage'),
          variant: 'success' as const,
        }
      : placementError
        ? { title: t('page.vnpayOpenFailedTitle'), message: placementError, variant: 'error' as const }
        : placementResult.payment.method === 'VNPAY' && placementResult.handoffUrl
          ? {
              title: t('page.orderCreatedTitle'),
              message: t('page.vnpayRedirectMessage'),
              variant: 'info' as const,
            }
          : placementResult.handoffStatus === 'FAILED_CONFIRMED'
            ? {
                title: t('page.attemptFailedTitle'),
                message: t('page.attemptFailedMessage'),
                variant: 'error' as const,
              }
            : placementResult.handoffStatus === 'UNKNOWN' ||
                placementResult.handoffStatus === 'NOT_CHARGEABLE' ||
                placementResult.handoffStatus === 'METHOD_MISMATCH'
              ? { title: t('page.unknownTitle'), message: t('page.unknownMessage'), variant: 'info' as const }
              : lastAttemptStatus === 'PENDING'
                ? {
                    title: t('page.attemptPendingTitle'),
                    message: t('page.attemptPendingMessage'),
                    variant: 'info' as const,
                  }
                : {
                    title: t('page.orderCreatedTitle'),
                    message: t('page.handoffMessage'),
                    variant: 'info' as const,
                  }
    : null;

  return (
    <div className="mx-auto w-full max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeading
          icon={<ReceiptText className="size-4" />}
          title={t('page.title')}
          titleId="checkout-heading"
          description={t('page.description')}
          level="h1"
          className="mb-0"
        />
        <Link
          to="/cart"
          className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> {t('page.backToCart')}
        </Link>
      </div>

      <div className="mt-7 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:gap-10">
        <div className="grid min-w-0 gap-6">
          <section ref={formRef} tabIndex={-1} aria-labelledby="checkout-items-heading" className="min-w-0">
            <h2 id="checkout-items-heading" className="text-lg font-semibold text-ink">
              {t('page.itemsTitle')}
            </h2>
            {cartStatus === 'loading' && (
              <div className="mt-4 border-y border-line py-8">
                <LoadingStatus>{t('page.cartLoading')}</LoadingStatus>
              </div>
            )}
            {cartStatus === 'error' && (
              <FormMessage
                title={t('page.cartLoadErrorTitle')}
                message={cartError || t('page.networkFallback')}
                className="mt-4"
                action={
                  <Button type="button" variant="outline" onClick={() => void reloadCart()}>
                    {t('page.reloadCart')}
                  </Button>
                }
              />
            )}
            {cartStatus === 'ready' && cart?.items.length === 0 && (
              <div className="mt-4 border-y border-line py-8">
                <p className="font-medium text-ink">{t('page.emptyTitle')}</p>
                <p className="mt-2 text-sm leading-6 text-secondary-text">{t('page.emptyMessage')}</p>
                <Button asChild variant="outline" className="mt-4">
                  <Link to="/products">{t('page.viewProducts')}</Link>
                </Button>
              </div>
            )}
            {cartStatus === 'ready' && cart && cart.items.length > 0 && (
              <ul className="mt-3 divide-y divide-line border-y border-line" aria-label={t('page.itemsAria')}>
                {cart.items.map((item) => (
                  <li
                    key={item.variantId}
                    className="grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] gap-4 py-4 sm:grid-cols-[5rem_minmax(0,1fr)_auto] sm:items-center"
                  >
                    {item.image ? (
                      <img
                        src={catalogImageSrc(item.image.url)}
                        alt={item.image.altText}
                        className="size-[4.5rem] rounded-sm object-cover sm:size-20"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="flex size-[4.5rem] items-center justify-center rounded-sm bg-surface-muted text-xs text-secondary-text sm:size-20"
                      >
                        {t('page.imageFallback')}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="break-words font-medium text-ink">{item.productName}</p>
                      <p className="mt-1 break-all text-xs text-secondary-text">
                        {t('page.sku', { sku: item.sku })}
                      </p>
                      <p className="mt-1 text-sm text-secondary-text">
                        {t('page.quantity', { quantity: item.quantity })}
                      </p>
                      {item.availability.state !== 'AVAILABLE' && (
                        <p className="mt-1 text-sm text-error-text">
                          {item.unitPriceVnd === null
                            ? t('cart:line.noCurrentPrice')
                            : item.availability.state === 'INSUFFICIENT_STOCK'
                              ? t('cart:line.insufficientStock')
                              : item.availability.state === 'STOCK_NOT_INITIALIZED'
                                ? t('cart:line.stockUnconfirmed')
                                : t(`cart:line.unavailable.${item.availability.state}` as never)}
                        </p>
                      )}
                    </div>
                    <p className="col-span-2 m-0 text-right text-sm font-semibold text-ink sm:col-span-1">
                      {item.lineTotalVnd === null ? t('page.noPrice') : formatVnd(item.lineTotalVnd)}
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
              onRetryWards={() => {
                if (selectedLocalityCode) void loadWards(selectedLocalityCode);
              }}
              onRetryDefaultAddress={() => void loadDefaultAddress()}
            />
          )}
        </div>

        <CheckoutQuoteSummary cart={cart} quote={quote} />
      </div>

      <section
        aria-labelledby="checkout-payment-heading"
        className="mt-6 border border-line bg-surface p-5 sm:p-6"
      >
        <h2 id="checkout-payment-heading" className="text-lg font-semibold text-ink">
          {t('page.paymentTitle')}
        </h2>
        {paymentCapabilityState === 'loading' && (
          <div className="mt-3">
            <LoadingStatus>{t('page.paymentLoading')}</LoadingStatus>
          </div>
        )}
        {paymentCapabilityState === 'error' && (
          <FormMessage
            title={t('page.paymentErrorTitle')}
            message={paymentCapabilityError || t('page.networkFallback')}
            className="mt-3"
            action={
              <Button type="button" variant="outline" onClick={() => void loadPaymentCapabilities()}>
                {t('page.retry')}
              </Button>
            }
          />
        )}
        {paymentCapabilityState === 'ready' &&
          paymentCapability?.methods.every((method) => !method.available) && (
            <FormMessage
              title={t('page.paymentUnavailableTitle')}
              message={t('page.paymentUnavailableMessage')}
              className="mt-3"
            />
          )}
        {paymentCapabilityState === 'ready' &&
          paymentCapability?.methods.some((method) => method.available) && (
            <div className="mt-3 grid gap-4">
              <fieldset className="grid gap-2">
                <legend className="font-medium text-ink">{t('page.selectMethod')}</legend>
                {paymentCapability.methods.map((method) => (
                  <label key={method.method} className="flex min-h-11 items-center gap-3 text-sm text-ink">
                    <input
                      type="radio"
                      name="checkout-payment-method"
                      value={method.method}
                      disabled={!method.available}
                      checked={selectedMethod === method.method}
                      onChange={() => setSelectedMethod(method.method)}
                    />
                    {method.method === 'COD' ? t('page.codMethod') : t('page.vnpayMethod')}
                    {!method.available && t('page.methodUnavailable')}
                  </label>
                ))}
              </fieldset>
              <Button
                type="button"
                className="min-h-11 w-full sm:w-auto"
                disabled={
                  !quote ||
                  quoteNeedsConfirmation ||
                  !selectedMethod ||
                  placementBusy ||
                  Boolean(placementResult)
                }
                aria-busy={placementBusy}
                onClick={() => void submitOrder()}
              >
                {placementBusy ? t('page.placing') : t('page.placeOrder')}
              </Button>
            </div>
          )}
        {quoteNeedsConfirmation && (
          <FormMessage
            title={t('page.quoteChangedTitle')}
            message={t('page.quoteChangedMessage')}
            variant="info"
            className="mt-3"
            action={
              <Button type="button" variant="outline" onClick={() => setQuoteNeedsConfirmation(false)}>
                {t('page.confirmQuote')}
              </Button>
            }
          />
        )}
        {placementError && !placementResult && (
          <FormMessage title={t('page.placementErrorTitle')} message={placementError} className="mt-3" />
        )}
        {placementMessage && placementResult && (
          <FormMessage
            title={placementMessage.title}
            message={placementMessage.message}
            variant={placementMessage.variant}
            className="mt-3"
            action={
              <div className="flex flex-wrap gap-2">
                {placementResult.payment.method === 'LOCAL_SIMULATOR' &&
                  placementResult.payment.providerId === 'LOCAL_SIMULATOR' && (
                    <Button asChild>
                      <Link to={`/payments/simulator/${encodeURIComponent(placementResult.order.id)}`}>
                        {t('page.openSimulator')}
                      </Link>
                    </Button>
                  )}
                <Button asChild variant="outline">
                  <Link to={`/orders/${encodeURIComponent(placementResult.order.id)}`}>
                    {t('page.openOrder')}
                  </Link>
                </Button>
              </div>
            }
          />
        )}
        {defaultAddressSaveState === 'saving' && (
          <div role="status" className="mt-3">
            <LoadingStatus>{t('page.savingDefault')}</LoadingStatus>
          </div>
        )}
        {defaultAddressSaveState === 'error' && (
          <FormMessage
            title={t('page.defaultSaveErrorTitle')}
            message={defaultAddressSaveError || t('page.defaultSaveRetryHint')}
            className="mt-3"
            action={
              <Button
                type="button"
                variant="outline"
                disabled={!addressPendingSave}
                onClick={() => addressPendingSave && void persistDefaultAddress(addressPendingSave)}
              >
                {t('page.retrySave')}
              </Button>
            }
          />
        )}
        {placementBusy && (
          <div role="status" className="mt-3">
            <LoadingStatus>
              {defaultAddressSaveState === 'saving'
                ? t('page.orderCreatedSavingAddress')
                : t('page.orderCreating')}
            </LoadingStatus>
          </div>
        )}
      </section>

      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={t('address.title')}
        details={t('page.unsavedDetails')}
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={formRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </div>
  );
}
