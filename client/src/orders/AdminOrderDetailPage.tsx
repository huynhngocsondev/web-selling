import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileDown, ReceiptText } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import {
  AuthApiError,
  getAdminCatalogProducts,
  getAdminOrder,
  updateAdminOrderStatus,
  recordCodDeliveryFailure,
  catalogImageSrc,
  type AdminOrderDetailSnapshot,
} from '../api';
import { BrokenImageFallback, CatalogImage } from '../catalog/CatalogStates';
import AdminStatusBadge from '../components/AdminStatusBadge';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  formatTimestamp,
  formatVnd,
  isDemoFinancialFixture,
  orderHistoryReasonLabel,
  orderStatusLabel,
  orderStatusTone,
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
  refundStatusLabel,
  refundStatusTone,
} from '../payments/admin-financial-utils';
import { needsPaymentReconciliation } from '../payments/payment-review';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';
import OrderProgress from './OrderProgress';
import FailedDeliveryReturnPanel from './FailedDeliveryReturnPanel';
import CodDeliveryReconciliationPanel from './CodDeliveryReconciliationPanel';
import OrderInTransitPanel from './OrderInTransitPanel';
import { salesSlipDocument } from '../exports/document-data';
import DocumentPreviewDialog from '../exports/DocumentPreviewDialog';

interface AdminFinancialRowItem {
  label: string;
  value: string;
  emphasis?: boolean;
}

function AdminFinancialRows({ label, items }: { label: string; items: AdminFinancialRowItem[] }) {
  return (
    <dl aria-label={label} className="mt-3 grid divide-y divide-line text-sm">
      {items.map((item) => (
        <div key={item.label} className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
          <dt className="min-w-0 text-secondary-text">{item.label}</dt>
          <dd
            className={`m-0 whitespace-nowrap text-right tabular-nums ${item.emphasis ? 'font-semibold text-forest' : 'font-medium text-ink'}`}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function AdminOrderDetailPage() {
  const location = useLocation();
  const { orderId = '' } = useParams();
  const [order, setOrder] = useState<AdminOrderDetailSnapshot | null>(null);
  const [variantImages, setVariantImages] = useState<Record<string, string>>({});
  const [skuImages, setSkuImages] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingStatus, setPendingStatus] = useState<'PROCESSING' | 'SHIPPING' | 'COMPLETED' | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const [preparingPreview, setPreparingPreview] = useState(false);
  const [preview, setPreview] = useState<{
    document: ReturnType<typeof salesSlipDocument>;
    orderCode: string;
  } | null>(null);
  const previewRequestVersion = useRef(0);
  const previewAbortRef = useRef<AbortController | null>(null);
  const [exportError, setExportError] = useState('');
  const [failureOpen, setFailureOpen] = useState(false);
  const [failureReason, setFailureReason] = useState('');
  const [failureError, setFailureError] = useState('');
  const failureKey = useRef<string | null>(null);
  const detailRequestVersion = useRef(0);
  const statusTriggerRef = useRef<HTMLElement | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const detailHeadingRef = useRef<HTMLDivElement>(null);
  const [dirtyPanels, setDirtyPanels] = useState<Record<string, boolean>>({});
  const failureDirty = failureOpen && failureReason !== '';
  const unsavedDirty = failureDirty || Object.values(dirtyPanels).some(Boolean);
  const navigationGuard = useUnsavedNavigationGuard(unsavedDirty);
  useEffect(() => {
    let current = true;
    void getAdminCatalogProducts({ limit: 50 })
      .then((result) => {
        if (!current) return;
        const variantMap: Record<string, string> = {};
        const skuMap: Record<string, string> = {};
        for (const product of result.items) {
          const imageUrl = product.images?.[0]?.url;
          for (const variant of product.variants ?? []) {
            const variantImageUrl = variant.image?.url ?? imageUrl;
            if (variantImageUrl) {
              variantMap[variant.id] = variantImageUrl;
              skuMap[variant.sku] = variantImageUrl;
            }
          }
          if (imageUrl && product.variants.length === 0) skuMap[product.productCode] = imageUrl;
        }
        setVariantImages(variantMap);
        setSkuImages(skuMap);
      })
      .catch(() => {
        if (current) setVariantImages({});
      });
    return () => {
      current = false;
    };
  }, []);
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
      const requestVersion = ++detailRequestVersion.current;
      setLoading(true);
      setError('');
      setOrder(null);
      try {
        const result = await getAdminOrder(orderId);
        if (requestVersion !== detailRequestVersion.current) return;
        setOrder(result);
        if (messageAfterReload) setError(messageAfterReload);
      } catch (reason) {
        if (requestVersion !== detailRequestVersion.current) return;
        setOrder(null);
        setError(
          reason instanceof AuthApiError ? reason.message : 'Chưa tải được dữ liệu tài chính đơn hàng.',
        );
      } finally {
        if (requestVersion === detailRequestVersion.current) setLoading(false);
      }
    },
    [orderId],
  );
  useEffect(() => {
    void reload();
    return () => {
      detailRequestVersion.current += 1;
    };
  }, [reload]);

  useEffect(() => {
    previewRequestVersion.current += 1;
    previewAbortRef.current?.abort();
    setPreview(null);
    setPreparingPreview(false);
    return () => previewAbortRef.current?.abort();
  }, [orderId, order?.version]);

  async function confirmStatusChange() {
    if (!order || !pendingStatus || savingStatus) return;
    setSavingStatus(true);
    setError('');
    try {
      await updateAdminOrderStatus(order.id, order.version, pendingStatus);
      setPendingStatus(null);
      await reload();
    } catch (reason) {
      setPendingStatus(null);
      const message = reason instanceof Error ? reason.message : 'Chưa cập nhật được trạng thái đơn.';
      await reload(message);
    } finally {
      setSavingStatus(false);
    }
  }
  async function confirmDeliveryFailure() {
    if (!order || savingStatus) return;
    if (!failureReason.trim()) {
      setFailureError('Hãy nhập lý do giao hàng không thành công.');
      return;
    }
    setSavingStatus(true);
    setFailureError('');
    failureKey.current ??= `delivery-failed-${crypto.randomUUID()}`;
    try {
      await recordCodDeliveryFailure(order.id, {
        expectedVersion: order.version,
        reason: failureReason,
        idempotencyKey: failureKey.current,
      });
      failureKey.current = null;
      setFailureOpen(false);
      setFailureReason('');
      await reload();
    } catch (reason) {
      setFailureError(reason instanceof Error ? reason.message : 'Chưa ghi nhận được trạng thái giao hàng.');
    } finally {
      setSavingStatus(false);
    }
  }

  async function previewSalesSlip() {
    if (!order || loading || preparingPreview) return;
    const requestVersion = ++previewRequestVersion.current;
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setPreparingPreview(true);
    setExportError('');
    try {
      const fresh = await getAdminOrder(order.id, controller.signal);
      if (requestVersion === previewRequestVersion.current)
        setPreview({ document: salesSlipDocument(fresh), orderCode: fresh.orderCode });
    } catch (reason) {
      if (requestVersion === previewRequestVersion.current)
        setExportError(reason instanceof Error ? reason.message : 'Chưa dựng được phiếu bán hàng.');
    } finally {
      if (requestVersion === previewRequestVersion.current) {
        setPreparingPreview(false);
        previewAbortRef.current = null;
      }
    }
  }

  const paymentSummary = order?.paymentSummary;
  const financialSummary = order?.financialSummary;
  const collection = financialSummary?.collection;
  const paymentMethod = collection?.method ?? paymentSummary?.method ?? null;
  const paymentStatus = collection?.status ?? paymentSummary?.status ?? null;
  const demoPayment = Boolean(
    order &&
    (order.simulationProviderId === 'LOCAL_SIMULATOR' ||
      isDemoFinancialFixture(
        order.demoOnly || collection?.demoOnly || paymentSummary?.demoOnly,
        paymentMethod,
        collection?.providerId ?? paymentSummary?.providerId,
      )),
  );
  const sampleOnlyOrder = order?.demoOnly === true;
  const paymentReceiptTotal = paymentSummary?.receipts.reduce((total, receipt) => {
    if (typeof receipt.amountVnd !== 'string' || !/^(0|[1-9]\d*)$/.test(receipt.amountVnd)) return total;
    return total + BigInt(receipt.amountVnd);
  }, 0n);
  const needsPaymentReview = Boolean(
    order &&
    paymentSummary &&
    needsPaymentReconciliation({
      orderStatus: order.status,
      receipts: paymentSummary.receipts,
      reconciliations: paymentSummary.reconciliations,
    }),
  );
  const nextAction =
    order?.demoOnly || order?.paidCancellationPending
      ? null
      : order?.status === 'CONFIRMED'
        ? { status: 'PROCESSING' as const, label: 'Bắt đầu xử lý' }
        : order?.status === 'PROCESSING' && order.shippingEligible
          ? { status: 'SHIPPING' as const, label: 'Xác nhận giao hàng' }
          : order?.status === 'SHIPPING' && order.completionEligible
            ? {
                status: 'COMPLETED' as const,
                label:
                  paymentMethod === 'COD' ? 'Xác nhận giao thành công và đã thu đủ tiền' : 'Xác nhận đã giao',
              }
            : null;

  const financialVnd = (value: string | null | undefined) =>
    value === null || value === undefined ? 'Chưa có dữ liệu' : formatVnd(value);
  const financialPaymentStatusLabel = (
    status: string | null | undefined,
    method: string | null | undefined,
  ) =>
    method === 'COD' && status === 'UNPAID'
      ? 'Chưa thu'
      : status
        ? paymentStatusLabel(status)
        : 'Chưa có dữ liệu';
  const refundRecordStatusLabel = (status: string | null, kind: string) =>
    kind === 'RETURN' && status === 'PENDING'
      ? 'Chờ xử lý'
      : status
        ? refundStatusLabel(status)
        : 'Chưa có dữ liệu';
  const refundRecordLabel = (kind: string) =>
    kind === 'CASE' ? 'Hồ sơ hoàn tiền' : 'Nghĩa vụ hoàn trả hàng';

  return (
    <div className="grid gap-6">
      <div
        ref={detailHeadingRef}
        tabIndex={-1}
        className="grid gap-4 border-b border-line pb-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <SectionHeading
            icon={<ReceiptText className="size-4" />}
            title={order ? `Đơn hàng ${order.orderCode}` : 'Chi tiết đơn hàng'}
            titleId="admin-order-detail-heading"
            description={
              order
                ? `Tạo ngày ${formatTimestamp(order.createdAt)}.`
                : 'Thông tin đơn và các snapshot tại thời điểm tạo.'
            }
            level="h1"
            className="mb-0"
          />
          <div className="flex flex-wrap items-center gap-2">
            {order && (
              <Button
                ref={previewTriggerRef}
                type="button"
                variant="outline"
                disabled={loading || preparingPreview}
                onClick={() => void previewSalesSlip()}
              >
                <FileDown aria-hidden="true" className="size-4" />
                {preparingPreview ? 'Đang chuẩn bị…' : 'Xuất phiếu bán hàng'}
              </Button>
            )}
            <Link
              to={`/admin/orders${location.search}`}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              Quản lý đơn hàng
            </Link>
          </div>
        </div>
        {order && (
          <p className="m-0 text-xs text-secondary-text">
            Phiếu bán hàng để lưu/in, không phải hóa đơn điện tử hoặc chứng từ thuế.
          </p>
        )}
        {preparingPreview && (
          <p role="status" className="text-sm text-secondary-text">
            Đang chuẩn bị bản xem trước…
          </p>
        )}
        {exportError && (
          <FormMessage title="Chưa dựng được phiếu bán hàng" message={exportError} variant="error" />
        )}
        <DocumentPreviewDialog
          data={preview?.document ?? null}
          filenameBase={preview ? `phieu-ban-hang_${preview.orderCode.replace(/[^a-zA-Z0-9_-]/gu, '-')}` : ''}
          onClose={() => setPreview(null)}
          returnFocusRef={previewTriggerRef}
        />
        {!loading && order && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div
              className="flex min-w-0 flex-wrap items-center gap-3"
              aria-label="Trạng thái đơn và thanh toán"
            >
              <span className="text-sm font-medium text-secondary-text">Trạng thái đơn</span>
              <AdminStatusBadge tone={orderStatusTone(order.status)}>
                {orderStatusLabel(order.status)}
              </AdminStatusBadge>
              <span className="ml-0 text-sm font-medium text-secondary-text sm:ml-3">Thanh toán</span>
              {paymentStatus ? (
                <AdminStatusBadge tone={paymentStatusTone(paymentStatus)}>
                  {financialPaymentStatusLabel(paymentStatus, paymentMethod)}
                </AdminStatusBadge>
              ) : (
                <AdminStatusBadge>Chưa có dữ liệu</AdminStatusBadge>
              )}
              {demoPayment && <AdminStatusBadge>Dữ liệu mẫu — mô phỏng</AdminStatusBadge>}
            </div>
            <div className="flex flex-wrap gap-2">
              {order.status === 'SHIPPING' &&
                paymentMethod === 'COD' &&
                paymentStatus === 'UNPAID' &&
                !order.demoOnly && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={savingStatus}
                    onClick={(event) => {
                      statusTriggerRef.current = event.currentTarget;
                      setFailureOpen(true);
                    }}
                  >
                    Ghi nhận giao thất bại
                  </Button>
                )}
              {nextAction && (
                <Button
                  type="button"
                  disabled={savingStatus}
                  onClick={(event) => {
                    statusTriggerRef.current = event.currentTarget;
                    setPendingStatus(nextAction.status);
                  }}
                >
                  {savingStatus ? 'Đang cập nhật…' : nextAction.label}
                </Button>
              )}
            </div>
          </div>
        )}
        {!loading && nextAction?.status === 'SHIPPING' && (
          <p className="m-0 text-sm text-secondary-text sm:text-right">
            Toàn bộ đơn sẽ được xuất kho trong cùng một giao dịch.
          </p>
        )}
        {!loading &&
          !sampleOnlyOrder &&
          order?.paidCancellationPending &&
          (order.status === 'CONFIRMED' || order.status === 'PROCESSING') && (
            <FormMessage
              title="Đơn đang chờ duyệt hủy"
              message="Đơn tạm dừng xử lý và bàn giao cho đến khi có quyết định về yêu cầu hủy."
              variant="info"
              action={
                <Button asChild variant="outline">
                  <Link to={`/admin/refunds?refunds_q=${encodeURIComponent(order.orderCode)}`}>
                    Xem yêu cầu hủy
                  </Link>
                </Button>
              }
            />
          )}
        {!loading &&
          !sampleOnlyOrder &&
          order?.status === 'PROCESSING' &&
          !order.shippingEligible &&
          !order.paidCancellationPending && (
            <p
              role="status"
              className="m-0 border border-line bg-surface-muted p-3 text-sm leading-6 text-ink"
            >
              Chưa thể xác nhận giao hàng: cần trạng thái thanh toán hợp lệ và đủ lượng giữ cho mọi sản phẩm.
            </p>
          )}
        {!loading && !sampleOnlyOrder && order?.status === 'SHIPPING' && !order.completionEligible && (
          <p role="status" className="m-0 border border-line bg-surface-muted p-3 text-sm leading-6 text-ink">
            Chưa có phiếu xuất toàn đơn đã ghi sổ để xác nhận giao hoàn tất.
          </p>
        )}
        {!loading && order?.deliveryFailure && (
          <p className="m-0 text-sm text-secondary-text">
            Giao hàng không thành công: {order.deliveryFailure.reason}. Chỉ nhập lại hàng sau khi đã nhận và
            kiểm tra.
          </p>
        )}
      </div>
      {!loading && order && <OrderProgress order={order} headingId="admin-order-progress-heading" />}
      {!loading &&
        order &&
        !order.demoOnly &&
        (paymentMethod === 'COD' ? (
          <CodDeliveryReconciliationPanel
            order={order}
            onOrderChanged={reload}
            onDirtyChange={handlePanelDirty}
          />
        ) : (
          ['SHIPPING', 'CANCELLED'].includes(order.status) && (
            <OrderInTransitPanel order={order} onOrderChanged={reload} />
          )
        ))}
      {!loading && order?.deliveryFailure && (
        <FailedDeliveryReturnPanel order={order} onOrderChanged={reload} onDirtyChange={handlePanelDirty} />
      )}
      {demoPayment && (
        <FormMessage
          title={sampleOnlyOrder ? 'Dữ liệu mẫu — mô phỏng' : 'Thanh toán mô phỏng — không dùng tiền thật'}
          message={
            sampleOnlyOrder
              ? 'Đơn, số tiền và phí này chỉ phục vụ kiểm tra giao diện. Không có giao dịch thật; không thể hủy, đối soát, hoàn hoặc xử lý giao hàng.'
              : 'Khoản tiền và phí trong đơn không có giao dịch hoặc chuyển tiền thật.'
          }
          variant="info"
        />
      )}
      {error && (
        <FormMessage
          title="Chưa tải được dữ liệu đơn hàng"
          message={error}
          action={
            <Button type="button" variant="outline" onClick={() => void reload()}>
              Tải lại
            </Button>
          }
        />
      )}
      {loading && <LoadingStatus>Đang tải chi tiết đơn hàng…</LoadingStatus>}
      {!loading && order && financialSummary && collection && (
        <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            <section className="border-y border-line" aria-labelledby="admin-order-items-heading">
              <div className="flex items-center justify-between gap-3 py-4">
                <h2 id="admin-order-items-heading" className="text-lg font-semibold text-ink">
                  Sản phẩm
                </h2>
                <span className="text-sm text-secondary-text">{order.items.length} dòng</span>
              </div>
              <ul className="m-0 list-none divide-y divide-line p-0">
                {order.items.map((item) => (
                  <li
                    key={item.id}
                    className="grid gap-3 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-start"
                  >
                    <div className="relative h-14 w-16 shrink-0 overflow-hidden rounded border border-border bg-surface-muted">
                      {(variantImages[item.variantId] ?? skuImages[item.sku]) ? (
                        <>
                          <CatalogImage
                            src={catalogImageSrc(
                              (variantImages[item.variantId] ?? skuImages[item.sku]) as string,
                            )}
                            alt={item.productName}
                            className="h-14 w-16 object-cover"
                          />
                          <BrokenImageFallback alt={item.productName} className="absolute inset-0 w-full" />
                        </>
                      ) : (
                        <span className="grid h-14 place-items-center bg-surface-muted text-sm font-semibold text-forest">
                          {item.productName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="break-words font-medium text-ink">{item.productName}</p>
                      <p className="mt-1 break-all text-xs text-secondary-text">SKU: {item.sku}</p>
                      <p className="mt-1 text-sm text-secondary-text">
                        Số lượng: {item.quantity} · Nhóm vận chuyển: {item.shippingGroup.name}
                      </p>
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="text-sm text-secondary-text">{formatVnd(item.unitPriceVnd)} / sản phẩm</p>
                      <p className="mt-1 font-semibold tabular-nums text-ink">
                        {formatVnd(item.lineTotalVnd)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section
              className="border border-line bg-surface p-5 sm:p-6"
              aria-labelledby="admin-order-shipping-heading"
            >
              <h2 id="admin-order-shipping-heading" className="text-lg font-semibold text-ink">
                Thông tin giao hàng
              </h2>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-secondary-text">Người nhận</dt>
                  <dd className="mt-1 font-medium text-ink">{order.shippingAddress.recipientName}</dd>
                </div>
                <div>
                  <dt className="text-secondary-text">Số liên hệ</dt>
                  <dd className="mt-1 font-medium text-ink">{order.shippingAddress.phone}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-secondary-text">Địa chỉ</dt>
                  <dd className="mt-1 font-medium text-ink">
                    {order.shippingAddress.streetAddress},{' '}
                    {order.shippingAddress.wardName ? `${order.shippingAddress.wardName}, ` : ''}
                    {order.shippingAddress.localityName}
                  </dd>
                </div>
                <div>
                  <dt className="text-secondary-text">Mã địa phương</dt>
                  <dd className="mt-1 text-ink">{order.shippingAddress.localityCode}</dd>
                </div>
              </dl>
            </section>

            <section
              className="border border-line bg-surface p-5 sm:p-6"
              aria-labelledby="admin-order-timeline-heading"
            >
              <h2 id="admin-order-timeline-heading" className="text-lg font-semibold text-ink">
                Lịch sử đơn hàng
              </h2>
              {order.statusHistory.length === 0 ? (
                <p className="mt-3 text-sm text-secondary-text">Chưa có mốc trạng thái được ghi nhận.</p>
              ) : (
                <ol className="mt-4 grid gap-0">
                  {order.statusHistory.map((entry, index) => (
                    <li
                      key={`${entry.status}-${entry.at}-${index}`}
                      className="relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0"
                    >
                      {index < order.statusHistory.length - 1 && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[0.53rem] top-3 h-full w-px bg-line-accent"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className="relative mt-1.5 size-[1.125rem] rounded-full border-4 border-surface bg-forest ring-1 ring-line-accent"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-ink">{orderStatusLabel(entry.status)}</p>
                        <p className="mt-1 text-sm tabular-nums text-secondary-text">
                          {formatTimestamp(entry.at)}
                        </p>
                        <p className="mt-1 break-all text-xs text-secondary-text">
                          {entry.actorId
                            ? `Người thực hiện · mã tài khoản ${entry.actorId}`
                            : 'Không ghi nhận mã người thực hiện'}
                        </p>
                        {orderHistoryReasonLabel(entry.reason) && (
                          <p className="mt-1 text-sm text-secondary-text">
                            {orderHistoryReasonLabel(entry.reason)}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <aside className="grid h-fit gap-5 border border-line bg-surface p-5 sm:p-6 xl:sticky xl:top-6">
            <section aria-labelledby="admin-order-summary-heading">
              <h2 id="admin-order-summary-heading" className="text-lg font-semibold text-ink">
                Phải thu
              </h2>
              <AdminFinancialRows
                label="Phải thu theo snapshot lúc đặt"
                items={[
                  { label: 'Tiền hàng', value: financialVnd(financialSummary.receivable.subtotalVnd) },
                  { label: 'Phí giao', value: financialVnd(financialSummary.receivable.shippingFeeVnd) },
                  ...(order.voucherCode
                    ? [
                        {
                          label: `Voucher ${order.voucherCode}`,
                          value: `-${financialVnd(order.discountVnd)}`,
                        },
                      ]
                    : []),
                  {
                    label: 'Tổng đơn',
                    value: financialVnd(financialSummary.receivable.totalVnd),
                    emphasis: true,
                  },
                ]}
              />
            </section>

            <section className="border-t border-line pt-4" aria-labelledby="admin-order-payment-heading">
              <h2 id="admin-order-payment-heading" className="font-semibold text-ink">
                Đã thu
              </h2>
              <dl className="mt-3 grid gap-3 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-secondary-text">Phương thức</dt>
                  <dd className="m-0 text-right text-ink">
                    {collection.method ? paymentMethodLabel(collection.method) : 'Chưa có dữ liệu'}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-secondary-text">Trạng thái</dt>
                  <dd className="m-0 flex flex-wrap justify-end gap-2">
                    {collection.status ? (
                      <AdminStatusBadge tone={paymentStatusTone(collection.status)}>
                        {financialPaymentStatusLabel(collection.status, collection.method)}
                      </AdminStatusBadge>
                    ) : (
                      <AdminStatusBadge>Chưa có dữ liệu</AdminStatusBadge>
                    )}
                    {needsPaymentReview && <AdminStatusBadge tone="attention">Cần đối soát</AdminStatusBadge>}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-secondary-text">Đã nhận</dt>
                  <dd className="m-0 whitespace-nowrap text-right font-medium tabular-nums text-ink">
                    {financialVnd(collection.receivedAmountVnd)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-secondary-text">Đã phân bổ cho đơn</dt>
                  <dd className="m-0 whitespace-nowrap text-right font-medium tabular-nums text-ink">
                    {financialVnd(collection.allocatedAmountVnd)}
                  </dd>
                </div>
                {paymentSummary?.deadlinePolicyVersion === '008_V1' && (
                  <>
                    <div>
                      <dt className="text-secondary-text">Hạn thanh toán</dt>
                      <dd className="mt-1 text-ink">{formatTimestamp(paymentSummary.paymentDueAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-secondary-text">Kết thúc xác minh</dt>
                      <dd className="mt-1 text-ink">{formatTimestamp(paymentSummary.verificationEndsAt)}</dd>
                    </div>
                  </>
                )}
              </dl>
              {paymentReceiptTotal !== undefined &&
                paymentSummary &&
                paymentReceiptTotal > BigInt(paymentSummary.verifiedReceivedAmountVnd) && (
                  <p className="mt-3 border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink">
                    Khoản nhận chưa phân bổ:{' '}
                    {formatVnd(
                      (paymentReceiptTotal - BigInt(paymentSummary.verifiedReceivedAmountVnd)).toString(),
                    )}
                    . Khoản này chưa được cộng vào số đã thanh toán cho đơn.
                  </p>
                )}
              {order.status === 'CANCELLED' &&
                collection.receivedAmountVnd !== null &&
                collection.receivedAmountVnd !== '0' && (
                  <p
                    role="status"
                    className="mt-3 border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink"
                  >
                    Đơn đã hủy; tiền đã thu được lưu riêng với tiền đã hoàn. Xem mục Hoàn tiền bên dưới để
                    biết còn phải hoàn hay không. Đơn không được mở lại.
                  </p>
                )}
              {paymentSummary && (
                <>
                  {paymentSummary.receipts.length > 0 && (
                    <p className="mt-3 text-sm text-secondary-text">
                      Có {paymentSummary.receipts.length} khoản nhận được ghi nhận.
                    </p>
                  )}
                </>
              )}
              {collection.paymentId && (
                <Button asChild variant="outline" className="mt-4 min-h-11 w-full">
                  <Link
                    to={`/admin/payments/${encodeURIComponent(collection.paymentId)}?q=${encodeURIComponent(order.orderCode)}`}
                  >
                    Xem chi tiết thanh toán
                  </Link>
                </Button>
              )}
            </section>

            <section className="border-t border-line pt-4" aria-labelledby="admin-order-refund-heading">
              <h2 id="admin-order-refund-heading" className="font-semibold text-ink">
                Hoàn tiền
              </h2>
              <AdminFinancialRows
                label="Tổng hoàn tiền đơn hàng"
                items={[
                  { label: 'Cần hoàn', value: financialVnd(financialSummary.refund.targetAmountVnd) },
                  { label: 'Đã hoàn', value: financialVnd(financialSummary.refund.refundedAmountVnd) },
                  {
                    label: 'Còn phải hoàn',
                    value: financialVnd(financialSummary.refund.remainingAmountVnd),
                    emphasis: financialSummary.refund.remainingAmountVnd !== '0',
                  },
                ]}
              />
              {financialSummary.refund.dataState === 'NONE' && (
                <p className="mt-3 text-sm text-secondary-text">Chưa có hồ sơ hoàn tiền.</p>
              )}
              {financialSummary.refund.dataState === 'INCOMPLETE' && (
                <p role="status" className="mt-3 text-sm text-secondary-text">
                  Một số thông tin lịch sử hoàn tiền chưa có dữ liệu đầy đủ.
                </p>
              )}
              {financialSummary.refund.records.length > 0 && (
                <ul className="mt-3 grid gap-3 p-0">
                  {financialSummary.refund.records.map((refund) => (
                    <li key={`${refund.kind}-${refund.id}`} className="list-none border-t border-line pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <AdminStatusBadge tone={refundStatusTone(refund.status ?? '')}>
                            {refundRecordStatusLabel(refund.status, refund.kind)}
                          </AdminStatusBadge>
                          {(demoPayment || refund.demoOnly) && (
                            <AdminStatusBadge>Hoàn mô phỏng</AdminStatusBadge>
                          )}
                        </div>
                        <span className="text-xs text-secondary-text">{refundRecordLabel(refund.kind)}</span>
                      </div>
                      <dl className="mt-3 grid gap-2 text-sm">
                        <div className="flex justify-between gap-3">
                          <dt className="text-secondary-text">Cần hoàn</dt>
                          <dd className="m-0 whitespace-nowrap text-right tabular-nums text-ink">
                            {financialVnd(refund.targetAmountVnd)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-secondary-text">Đã hoàn</dt>
                          <dd className="m-0 whitespace-nowrap text-right tabular-nums text-ink">
                            {financialVnd(refund.refundedAmountVnd)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-secondary-text">Còn phải hoàn</dt>
                          <dd className="m-0 whitespace-nowrap text-right font-medium tabular-nums text-ink">
                            {financialVnd(refund.remainingAmountVnd)}
                          </dd>
                        </div>
                      </dl>
                      {refund.kind === 'CASE' ? (
                        <Button asChild variant="outline" className="mt-3 min-h-11 w-full">
                          <Link
                            to={`/admin/refunds/${encodeURIComponent(refund.id)}?q=${encodeURIComponent(order.orderCode)}`}
                          >
                            Mở hồ sơ hoàn tiền
                          </Link>
                        </Button>
                      ) : refund.requestId ? (
                        <Button asChild variant="outline" className="mt-3 min-h-11 w-full">
                          <Link
                            to={`/admin/refunds/returns/${encodeURIComponent(refund.requestId)}?q=${encodeURIComponent(order.orderCode)}`}
                          >
                            Mở yêu cầu trả hàng
                          </Link>
                        </Button>
                      ) : (
                        <p className="mt-3 text-sm text-secondary-text">
                          Chưa có dữ liệu liên kết tới yêu cầu trả hàng.
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      )}
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={order ? `Đơn hàng ${order.orderCode}` : 'Chi tiết đơn hàng'}
        details="Đối chiếu COD, yêu cầu hoàn, hàng giao thất bại, giảm trừ hoặc lý do giao thất bại chưa được lưu."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={detailHeadingRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
      <ConfirmActionDialog
        open={pendingStatus !== null}
        title={
          pendingStatus === 'SHIPPING'
            ? 'Ghi sổ xuất kho và xác nhận giao hàng?'
            : pendingStatus === 'COMPLETED' && paymentMethod === 'COD'
              ? 'Xác nhận giao thành công và đã thu đủ tiền?'
              : pendingStatus === 'COMPLETED'
                ? 'Xác nhận giao hoàn tất?'
                : 'Bắt đầu xử lý đơn?'
        }
        description={
          pendingStatus === 'SHIPPING'
            ? 'Toàn bộ đơn sẽ được xuất kho trong cùng một giao dịch.'
            : 'Trạng thái đơn sẽ được cập nhật theo quy trình.'
        }
        subject={<span>{order?.orderCode}</span>}
        impact={
          pendingStatus === 'SHIPPING'
            ? 'Tồn thực tế và lượng đang giữ sẽ cùng giảm theo từng dòng. Nếu một dòng không hợp lệ, toàn bộ thao tác sẽ được hủy.'
            : 'Chỉ xác nhận khi thông tin đơn đã được kiểm tra.'
        }
        confirmLabel={
          pendingStatus === 'SHIPPING'
            ? 'Ghi sổ và xác nhận giao hàng'
            : pendingStatus === 'COMPLETED' && paymentMethod === 'COD'
              ? 'Xác nhận giao thành công và đã thu đủ tiền'
              : pendingStatus === 'COMPLETED'
                ? 'Xác nhận đã giao'
                : 'Bắt đầu xử lý'
        }
        pending={savingStatus}
        triggerRef={statusTriggerRef}
        fallbackFocusRef={detailHeadingRef}
        onOpenChange={(open) => {
          if (!open && !savingStatus) setPendingStatus(null);
        }}
        onConfirm={() => void confirmStatusChange()}
      />
      <ConfirmActionDialog
        open={failureOpen}
        title="Ghi nhận giao hàng không thành công?"
        description="Chỉ xác nhận khi đơn chưa thu tiền và giao hàng không thành công."
        subject={
          <label htmlFor="delivery-failure-reason">
            Lý do
            <Input
              id="delivery-failure-reason"
              value={failureReason}
              onChange={(event) => {
                setFailureReason(event.target.value);
                failureKey.current = null;
              }}
              maxLength={2000}
            />
          </label>
        }
        impact="Đơn sẽ được hủy. Hàng đã xuất không tự nhập lại kho; chỉ nhập sau khi hàng thực sự được nhận và kiểm tra."
        confirmLabel="Ghi nhận giao thất bại"
        pending={savingStatus}
        error={failureError && <FormMessage title="Chưa ghi nhận được" message={failureError} />}
        triggerRef={statusTriggerRef}
        fallbackFocusRef={detailHeadingRef}
        onOpenChange={(open) => {
          if (!savingStatus) setFailureOpen(open);
        }}
        onConfirm={() => void confirmDeliveryFailure()}
      />
    </div>
  );
}
