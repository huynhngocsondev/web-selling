import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ImageOff, ReceiptText } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  cancelCustomerOrder,
  catalogImageSrc,
  getCustomerOrder,
  getCustomerPaymentLink,
  refundEvidenceUrl,
  retryCustomerPaymentAttempt,
  type OrderSnapshot,
  type OrderStatus,
} from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import { Button } from '../components/ui/button';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';
import OrderProgress from './OrderProgress';
import ReturnRequestsPanel from './ReturnRequestsPanel';
import { customerPaymentMethodLabel } from './payment-method-label';
import i18n from '../i18n';
import { formatDateTime, formatVnd } from '../lib/format';

function statusText(status: OrderStatus): string {
  return i18n.t(`order:detail.orderStatus.${status}`);
}

function paymentStatusText(status: NonNullable<OrderSnapshot['paymentSummary']>['status']): string {
  return i18n.t(`order:detail.paymentStatus.${status}`);
}

function attemptStatusText(
  status: NonNullable<OrderSnapshot['paymentSummary']>['attempts'][number]['status'],
): string {
  return i18n.t(`order:detail.attemptStatus.${status}`);
}

function refundStatusText(
  status: NonNullable<OrderSnapshot['refundSummary']>['cases'][number]['status'],
  demoOnly = false,
): string {
  const label = i18n.t(`order:detail.refundStatus.${status}`);
  return demoOnly ? i18n.t('order:detail.demoSuffix', { label }) : label;
}

function formatTimestamp(value: string | null): string {
  return value ? formatDateTime(value) : i18n.t('order:detail.noTimestamp');
}

function historyReasonText(reason: string): string {
  switch (reason) {
    case 'COD_COLLECTED':
      return i18n.t('order:detail.historyReason.COD_COLLECTED');
    case 'DELIVERY_FAILED':
      return i18n.t('order:detail.historyReason.DELIVERY_FAILED');
    case 'PAID_CANCEL_APPROVED':
      return i18n.t('order:detail.historyReason.PAID_CANCEL_APPROVED');
    case 'VNPAY_CUSTOMER_CANCELLED':
      return i18n.t('order:detail.historyReason.VNPAY_CUSTOMER_CANCELLED');
    default:
      return reason;
  }
}

function OrderItemThumbnail({ imageUrl, productName }: { imageUrl?: string | null; productName: string }) {
  const { t } = useTranslation('order');
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = imageUrl ? catalogImageSrc(imageUrl) : null;
  return (
    <div className="size-16 shrink-0 overflow-hidden rounded border border-line bg-surface-muted">
      {src && failedUrl !== src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailedUrl(src)}
          className="size-full object-cover"
        />
      ) : (
        <span
          role="img"
          aria-label={t(src ? 'detail.imageError' : 'detail.imageMissing', { name: productName })}
          className="grid size-full place-items-center text-secondary-text"
        >
          <ImageOff aria-hidden="true" className="size-5" />
        </span>
      )}
    </div>
  );
}

export default function OrderDetailPage() {
  const { t } = useTranslation('order');
  const toast = useToast();
  const location = useLocation();
  const { orderId = '' } = useParams();
  const [order, setOrder] = useState<OrderSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [paymentLink, setPaymentLink] = useState<string | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const retryKey = useRef<string | null>(null);
  const cancelTriggerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const [dirtyPanels, setDirtyPanels] = useState<Record<string, boolean>>({});
  const unsavedDirty = Object.values(dirtyPanels).some(Boolean);
  const navigationGuard = useUnsavedNavigationGuard(unsavedDirty);
  const handlePanelDirty = useCallback((key: string, dirty: boolean) => {
    setDirtyPanels((current) => {
      if (dirty ? current[key] === true : !(key in current)) return current;
      const next = { ...current };
      if (dirty) next[key] = true;
      else delete next[key];
      return next;
    });
  }, []);

  const reload = useCallback(
    async (messageAfterReload?: string) => {
      setLoading(true);
      setError('');
      try {
        setOrder(await getCustomerOrder(orderId));
        if (messageAfterReload) setError(messageAfterReload);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : i18n.t('order:detail.loadFallback'));
      } finally {
        setLoading(false);
      }
    },
    [orderId],
  );

  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (order?.paymentSummary?.method !== 'VNPAY') {
      setPaymentLink(null);
      return;
    }
    let alive = true;
    void getCustomerPaymentLink(order.id)
      .then((url) => {
        if (alive) setPaymentLink(url);
      })
      .catch(() => {
        if (alive) setPaymentLink(null);
      });
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [order]);

  async function retryVnpay() {
    if (!order || paymentBusy) return;
    setPaymentBusy(true);
    setError('');
    retryKey.current ??= `vnpay-retry-${crypto.randomUUID()}`;
    try {
      await retryCustomerPaymentAttempt(order.id, retryKey.current);
      retryKey.current = null;
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('detail.retryFallback'));
    } finally {
      setPaymentBusy(false);
    }
  }
  async function openVnpay() {
    if (!order || paymentBusy) return;
    setPaymentBusy(true);
    setError('');
    try {
      const url = await getCustomerPaymentLink(order.id);
      if (!url) {
        await reload(t('detail.linkExpired'));
        return;
      }
      window.location.assign(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('detail.openFallback'));
    } finally {
      setPaymentBusy(false);
    }
  }

  const cancelDeadline =
    order?.deadlinePolicyVersion === '008_V1' ? order.verificationEndsAt : order?.paymentExpiresAt;
  const canRequestCancel = Boolean(
    order &&
    (order.deadlinePolicyVersion === 'COD_V1'
      ? ['CONFIRMED', 'PROCESSING'].includes(order.status) && order.paymentSummary?.status === 'UNPAID'
      : order.status === 'PENDING_PAYMENT' && cancelDeadline && Date.now() < Date.parse(cancelDeadline)),
  );

  async function confirmCancel() {
    if (!order || cancelling) return;
    setCancelling(true);
    setError('');
    try {
      const result = await cancelCustomerOrder(order.id, order.version);
      setCancelDialogOpen(false);
      toast.success({
        title: t('detail.cancelSuccessTitle'),
        message: t(result.idempotent ? 'detail.cancelIdempotent' : 'detail.cancelSuccess'),
      });
      await reload();
    } catch (reason) {
      setCancelDialogOpen(false);
      const message =
        reason instanceof AuthApiError && reason.status === 409
          ? t('detail.cancelConflict')
          : reason instanceof Error
            ? reason.message
            : t('detail.cancelFallback');
      await reload(message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div
        ref={headingRef}
        tabIndex={-1}
        className="grid gap-4 border-b border-line pb-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <SectionHeading
            icon={<ReceiptText className="size-4" />}
            title={order ? t('detail.orderTitle', { code: order.orderCode }) : t('detail.title')}
            titleId="order-detail-heading"
            description={t('detail.description')}
            level="h1"
            className="mb-0"
          />
          <Link
            to={`/orders${location.search}`}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {t('detail.back')}
          </Link>
        </div>
      </div>
      {error && (
        <FormMessage
          title={t('detail.requestError')}
          message={error}
          className="mb-5"
          action={
            <Button type="button" variant="outline" onClick={() => void reload()}>
              {t('detail.reload')}
            </Button>
          }
        />
      )}
      {loading && (
        <div className="border-y border-line py-8">
          <LoadingStatus>{t('detail.loading')}</LoadingStatus>
        </div>
      )}
      {!loading && order && (
        <>
          {order.status === 'CANCELLED' &&
            order.statusHistory.at(-1)?.reason === 'VNPAY_CUSTOMER_CANCELLED' && (
              <FormMessage
                title={t('detail.cancelledTitle')}
                message={t('detail.vnpayCancelled')}
                variant="info"
                className="my-5"
              />
            )}
          {order.status === 'PENDING_PAYMENT' &&
            order.paymentSummary?.method === 'VNPAY' &&
            location.state?.vnpayCancellationRequested === true && (
              <FormMessage
                title={t('detail.verifyingTitle')}
                message={t('detail.verifyingMessage')}
                variant="info"
                className="my-5"
              />
            )}
          {(order.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR') && (
            <FormMessage
              title={t(order.demoOnly ? 'detail.demoTitle' : 'detail.simulationTitle')}
              message={t(order.demoOnly ? 'detail.demoMessage' : 'detail.simulationMessage')}
              variant="info"
              className="mb-5"
            />
          )}
          <div className="mb-6">
            <OrderProgress order={order} headingId="customer-order-progress-heading" />
          </div>
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="grid min-w-0 gap-6">
              <section aria-labelledby="order-items-heading" className="border-y border-line">
                <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <h2 id="order-items-heading" className="text-lg font-semibold text-ink">
                    {t('detail.products')}
                  </h2>
                  <span className="text-sm text-secondary-text">
                    {t('detail.lineCount', { count: order.items.length })}
                  </span>
                </div>
                <ul className="m-0 list-none divide-y divide-line p-0">
                  {order.items.map((item) => (
                    <li
                      key={item.id}
                      className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-start"
                    >
                      <OrderItemThumbnail imageUrl={item.imageUrl} productName={item.productName} />
                      <div className="min-w-0">
                        <p className="break-words font-medium text-ink">{item.productName}</p>
                        <p className="mt-1 break-all text-xs text-secondary-text">SKU: {item.sku}</p>
                        <p className="mt-1 text-sm text-secondary-text">
                          {t('detail.quantity', { count: item.quantity })}
                        </p>
                        <p className="mt-1 text-sm text-secondary-text">
                          {t('detail.shippingGroup', {
                            name: item.shippingGroup.name,
                            amount: formatVnd(item.shippingGroup.surchargeTotalVnd),
                          })}
                        </p>
                        {order.status === 'COMPLETED' && item.productSlug && (
                          <div className="mt-2">
                            <Button asChild variant="outline" className="min-h-11">
                              <Link to={`/products/${encodeURIComponent(item.productSlug)}#reviews-heading`}>
                                {t('detail.reviewProduct')}
                              </Link>
                            </Button>
                          </div>
                        )}
                      </div>
                      <div className="col-start-2 text-left sm:col-auto sm:text-right">
                        <p className="text-sm text-secondary-text">
                          {t('detail.unitPrice', { amount: formatVnd(item.unitPriceVnd) })}
                        </p>
                        <p className="mt-1 font-semibold text-ink">{formatVnd(item.lineTotalVnd)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
              {!order.demoOnly && (
                <ReturnRequestsPanel order={order} onOrderChanged={reload} onDirtyChange={handlePanelDirty} />
              )}
              <section
                aria-labelledby="order-address-heading"
                className="border border-line bg-surface p-5 sm:p-6"
              >
                <h2 id="order-address-heading" className="text-lg font-semibold text-ink">
                  {t('detail.address')}
                </h2>
                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-secondary-text">{t('detail.recipient')}</dt>
                    <dd className="mt-1 font-medium text-ink">{order.shippingAddress.recipientName}</dd>
                  </div>
                  <div>
                    <dt className="text-secondary-text">{t('detail.phone')}</dt>
                    <dd className="mt-1 font-medium text-ink">{order.shippingAddress.phone}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-secondary-text">{t('detail.street')}</dt>
                    <dd className="mt-1 font-medium text-ink">
                      {order.shippingAddress.streetAddress},{' '}
                      {order.shippingAddress.wardName ? `${order.shippingAddress.wardName}, ` : ''}
                      {order.shippingAddress.localityName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-secondary-text">{t('detail.localityCode')}</dt>
                    <dd className="mt-1 text-ink">{order.shippingAddress.localityCode}</dd>
                  </div>
                  <div>
                    <dt className="text-secondary-text">{t('detail.catalogVersion')}</dt>
                    <dd className="mt-1 text-ink">{order.shippingAddress.catalogVersionId}</dd>
                  </div>
                </dl>
              </section>
              <section
                aria-labelledby="order-timeline-heading"
                className="border border-line bg-surface p-5 sm:p-6"
              >
                <h2 id="order-timeline-heading" className="text-lg font-semibold text-ink">
                  {t('detail.history')}
                </h2>
                <ol className="mt-4 grid gap-3">
                  {order.statusHistory.map((entry, index) => (
                    <li
                      key={`${entry.status}-${entry.at}-${index}`}
                      className="border-l-2 border-line-accent pl-4"
                    >
                      <p className="font-medium text-ink">{statusText(entry.status)}</p>
                      <p className="mt-1 text-sm text-secondary-text">{formatDateTime(entry.at)}</p>
                      {entry.reason && (
                        <p className="mt-1 text-sm text-secondary-text">{historyReasonText(entry.reason)}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            </div>
            <aside className="h-fit border border-line bg-surface p-5 sm:p-6 xl:sticky xl:top-6">
              <h2 className="text-lg font-semibold text-ink">{t('detail.summary')}</h2>
              <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-secondary-text">{t('detail.subtotal')}</dt>
                  <dd className="m-0 font-medium text-ink">{formatVnd(order.subtotalVnd)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-secondary-text">{t('detail.shippingFee')}</dt>
                  <dd className="m-0 font-medium text-ink">{formatVnd(order.shippingFeeVnd)}</dd>
                </div>
                {order.voucherCode && BigInt(order.discountVnd) > 0n && (
                  <div className="flex justify-between gap-3">
                    <dt className="min-w-0 break-words text-secondary-text">Voucher {order.voucherCode}</dt>
                    <dd className="m-0 whitespace-nowrap font-medium text-ink">
                      -{formatVnd(order.discountVnd)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-3 border-t border-line pt-3">
                  <dt className="font-semibold text-ink">{t('detail.total')}</dt>
                  <dd className="m-0 font-semibold text-forest">{formatVnd(order.totalVnd)}</dd>
                </div>
              </dl>
              <section aria-labelledby="order-payment-heading" className="mt-5 border-t border-line pt-4">
                <h3 id="order-payment-heading" className="font-semibold text-ink">
                  {t('detail.payment')}
                </h3>
                {!order.paymentSummary && (
                  <p className="mt-2 text-sm leading-6 text-secondary-text">{t('detail.noPayment')}</p>
                )}
                {order.paymentSummary && (
                  <div className="mt-3 grid gap-4 text-sm">
                    <dl className="grid gap-2">
                      <div className="flex justify-between gap-3">
                        <dt className="text-secondary-text">{t('detail.paymentStatusLabel')}</dt>
                        <dd className="m-0 font-medium text-ink">
                          {paymentStatusText(order.paymentSummary.status)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-secondary-text">{t('detail.methodLabel')}</dt>
                        <dd className="m-0 text-ink">
                          {customerPaymentMethodLabel(order.paymentSummary.method)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-secondary-text">{t('detail.amountDue')}</dt>
                        <dd className="m-0 font-medium text-ink">
                          {formatVnd(order.paymentSummary.amountDueVnd)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-secondary-text">{t('detail.received')}</dt>
                        <dd className="m-0 text-ink">
                          {formatVnd(order.paymentSummary.verifiedReceivedAmountVnd)}
                        </dd>
                      </div>
                    </dl>
                    {order.simulationProviderId === 'LOCAL_SIMULATOR' &&
                      order.status === 'PENDING_PAYMENT' &&
                      !order.demoOnly && (
                        <Button asChild variant="outline" className="w-full">
                          <Link to={`/payments/simulator/${encodeURIComponent(order.id)}`}>
                            {t('detail.openSimulator')}
                          </Link>
                        </Button>
                      )}
                    {order.paymentSummary.method === 'VNPAY' &&
                      order.status === 'PENDING_PAYMENT' &&
                      order.paymentDueAt &&
                      now < Date.parse(order.paymentDueAt) && (
                        <>
                          {paymentLink && (
                            <Button
                              type="button"
                              className="w-full"
                              disabled={paymentBusy}
                              onClick={() => void openVnpay()}
                            >
                              {t('detail.openVnpay')}
                            </Button>
                          )}
                          {order.paymentSummary.status === 'FAILED' &&
                            order.paymentSummary.attempts.at(-1)?.status === 'FAILED_CONFIRMED' && (
                              <Button type="button" disabled={paymentBusy} onClick={() => void retryVnpay()}>
                                {t(paymentBusy ? 'detail.processing' : 'detail.retryVnpay')}
                              </Button>
                            )}
                        </>
                      )}
                    {order.paymentSummary.deadlinePolicyVersion === '008_V1' && (
                      <dl className="grid gap-2 border-t border-line pt-3">
                        <div>
                          <dt className="text-secondary-text">{t('detail.paymentDue')}</dt>
                          <dd className="mt-1 text-ink">
                            {formatTimestamp(order.paymentSummary.paymentDueAt)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-secondary-text">{t('detail.verificationEnds')}</dt>
                          <dd className="mt-1 text-ink">
                            {formatTimestamp(order.paymentSummary.verificationEndsAt)}
                          </dd>
                        </div>
                      </dl>
                    )}
                    {order.paymentSummary.attempts.length > 0 && (
                      <div className="border-t border-line pt-3">
                        <h4 className="font-medium text-ink">{t('detail.attempts')}</h4>
                        <ul className="mt-2 grid gap-2 p-0">
                          {order.paymentSummary.attempts.map((attempt) => (
                            <li key={attempt.id} className="list-none text-secondary-text">
                              <span className="font-medium text-ink">
                                {attemptStatusText(attempt.status)}
                              </span>
                              <span className="block text-xs">
                                {t('detail.attemptStart', {
                                  time: formatTimestamp(attempt.submittedAt ?? attempt.createdAt),
                                })}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {order.paymentSummary.receipts.length > 0 && (
                      <div className="border-t border-line pt-3">
                        <h4 className="font-medium text-ink">{t('detail.receipts')}</h4>
                        {order.status === 'CANCELLED' && (
                          <p
                            role="status"
                            className="mt-2 rounded-sm border border-line bg-surface-muted p-3 text-sm leading-6 text-ink"
                          >
                            {t('detail.cancelledReceipt')}
                          </p>
                        )}
                        <ul className="mt-2 grid gap-3 p-0">
                          {order.paymentSummary.receipts.map((receipt) => (
                            <li key={receipt.id} className="list-none border-t border-line pt-2">
                              <p className="font-medium text-ink">
                                {receipt.amountVnd === null
                                  ? t('detail.unknownAmount')
                                  : formatVnd(receipt.amountVnd)}{' '}
                                ·{' '}
                                {t(
                                  `detail.claim.${['RECONCILIATION', 'CLAIMED'].includes(receipt.claimState) ? receipt.claimState : 'UNCLAIMED'}`,
                                )}
                              </p>
                              <p className="mt-1 text-xs leading-5 text-secondary-text">
                                {t('detail.receivedAt', { time: formatTimestamp(receipt.receivedAt) })}
                              </p>
                              <p className="text-xs leading-5 text-secondary-text">
                                {t('detail.notifiedAt', {
                                  time: formatTimestamp(receipt.notificationReceivedAt),
                                })}
                              </p>
                              <p className="text-xs leading-5 text-secondary-text">
                                {t('detail.verifiedAt', { time: formatTimestamp(receipt.verifiedAt) })}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </section>
              {order.refundTotals && (
                <section
                  aria-labelledby="order-refund-summary-heading"
                  className="mt-4 border-t border-line pt-4"
                >
                  <h3 id="order-refund-summary-heading" className="font-semibold text-ink">
                    {t('detail.refundSummary')}
                  </h3>
                  {order.refundTotals.dataState === 'INCOMPLETE' ? (
                    <p className="mt-2 text-sm text-secondary-text">{t('detail.refundIncomplete')}</p>
                  ) : (
                    <dl className="mt-2 grid gap-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-secondary-text">{t('detail.refundTarget')}</dt>
                        <dd className="m-0 text-ink">
                          {order.refundTotals.targetAmountVnd === null
                            ? t('detail.noData')
                            : formatVnd(order.refundTotals.targetAmountVnd)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-secondary-text">{t('detail.refunded')}</dt>
                        <dd className="m-0 text-ink">
                          {order.refundTotals.refundedAmountVnd === null
                            ? t('detail.noData')
                            : formatVnd(order.refundTotals.refundedAmountVnd)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-secondary-text">{t('detail.remaining')}</dt>
                        <dd className="m-0 font-medium text-ink">
                          {order.refundTotals.remainingAmountVnd === null
                            ? t('detail.noData')
                            : formatVnd(order.refundTotals.remainingAmountVnd)}
                        </dd>
                      </div>
                    </dl>
                  )}
                </section>
              )}
              <section aria-labelledby="order-refund-heading" className="mt-4 border-t border-line pt-4">
                <h3 id="order-refund-heading" className="font-semibold text-ink">
                  {t('detail.refund')}
                </h3>
                {!order.refundSummary && (
                  <p className="mt-2 text-sm leading-6 text-secondary-text">{t('detail.noRefund')}</p>
                )}
                {order.refundSummary && (
                  <div className="mt-3 grid gap-3 text-sm">
                    {order.refundSummary.cases.map((refund) => (
                      <div key={refund.id} className="border border-line bg-surface-muted p-3">
                        <p className="font-medium text-ink">
                          {refundStatusText(
                            refund.status,
                            refund.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR',
                          )}
                        </p>
                        <dl className="mt-2 grid gap-1 text-secondary-text">
                          <div className="flex justify-between gap-3">
                            <dt>{t('detail.refundAmount')}</dt>
                            <dd className="m-0 text-ink">{formatVnd(refund.targetAmountVnd)}</dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt>{t(refund.demoOnly ? 'detail.refundedDemo' : 'detail.refundedActual')}</dt>
                            <dd className="m-0 text-ink">{formatVnd(refund.amountRefundedVnd)}</dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt>{t('detail.remaining')}</dt>
                            <dd className="m-0 text-ink">{formatVnd(refund.remainingAmountVnd)}</dd>
                          </div>
                        </dl>
                      </div>
                    ))}
                    {order.refundSummary.transfers.length > 0 && (
                      <ul className="grid gap-2 p-0">
                        {order.refundSummary.transfers.map((transfer) => (
                          <li key={transfer.id} className="list-none text-xs leading-5 text-secondary-text">
                            <span>
                              {transfer.amountVnd ? formatVnd(transfer.amountVnd) : t('detail.noAmount')} ·{' '}
                              {t(
                                transfer.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR'
                                  ? 'detail.transferDemo'
                                  : 'detail.transferActual',
                                { time: formatTimestamp(transfer.confirmedAt) },
                              )}
                            </span>
                            {transfer.refundMethod && (
                              <span className="ml-1">
                                {t(
                                  transfer.refundMethod === 'BANK_TRANSFER'
                                    ? 'detail.bankTransfer'
                                    : 'detail.cash',
                                )}
                              </span>
                            )}
                            {transfer.cashVoucherCode && (
                              <span className="ml-1">
                                {t('detail.cashVoucher', { code: transfer.cashVoucherCode })}
                              </span>
                            )}
                            {transfer.refundMethod === 'BANK_TRANSFER' && transfer.reference && (
                              <span className="ml-1">
                                {t('detail.transaction', { reference: transfer.reference })}
                              </span>
                            )}
                            {transfer.evidenceIds && transfer.evidenceIds.length > 0 && (
                              <span className="ml-2 inline-flex flex-wrap gap-x-3">
                                {transfer.evidenceIds.map((id) => (
                                  <a
                                    key={id}
                                    href={refundEvidenceUrl(id)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-forest underline underline-offset-4"
                                  >
                                    {t('detail.viewEvidence')}
                                  </a>
                                ))}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </section>
              {canRequestCancel && !order.demoOnly && (
                <Button
                  type="button"
                  variant="destructive"
                  className="mt-5 w-full"
                  onClick={(event) => {
                    cancelTriggerRef.current = event.currentTarget;
                    setCancelDialogOpen(true);
                  }}
                >
                  {t('detail.cancelAction')}
                </Button>
              )}
            </aside>
          </div>
        </>
      )}
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={order ? t('detail.orderTitle', { code: order.orderCode }) : t('detail.title')}
        details={t('detail.unsaved')}
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={headingRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
      <ConfirmActionDialog
        open={cancelDialogOpen}
        title={t('detail.cancelTitle')}
        description={t('detail.cancelDescription')}
        subject={<span>{order?.orderCode}</span>}
        impact={t('detail.cancelImpact')}
        confirmLabel={t('detail.cancelConfirm')}
        destructive
        pending={cancelling}
        triggerRef={cancelTriggerRef}
        fallbackFocusRef={headingRef}
        onOpenChange={setCancelDialogOpen}
        onConfirm={() => void confirmCancel()}
      />
    </div>
  );
}
