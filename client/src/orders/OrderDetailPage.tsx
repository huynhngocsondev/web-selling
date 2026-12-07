import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ImageOff, ReceiptText } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { AuthApiError, cancelCustomerOrder, catalogImageSrc, getCustomerOrder, getCustomerPaymentLink, refundEvidenceUrl, retryCustomerPaymentAttempt, type OrderSnapshot, type OrderStatus } from '../api';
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

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

function statusText(status: OrderStatus): string {
  return ({
    PENDING_PAYMENT: 'Chờ thanh toán',
    CONFIRMED: 'Đã xác nhận',
    PROCESSING: 'Đang chuẩn bị',
    SHIPPING: 'Đang giao',
    COMPLETED: 'Đã hoàn tất',
    CANCELLED: 'Đã hủy',
  } satisfies Record<OrderStatus, string>)[status];
}

function paymentStatusText(status: NonNullable<OrderSnapshot['paymentSummary']>['status']): string {
  return ({ UNPAID: 'Chưa thanh toán', PENDING: 'Đang xác minh', PAID: 'Đã xác nhận thanh toán', FAILED: 'Thanh toán thất bại', EXPIRED: 'Hết hạn thanh toán', CANCELLED: 'Đã hủy phương thức thanh toán' } satisfies Record<typeof status, string>)[status];
}

function attemptStatusText(status: NonNullable<OrderSnapshot['paymentSummary']>['attempts'][number]['status']): string {
  return ({
    READY_TO_SUBMIT: 'Chưa bắt đầu thanh toán', SUBMITTING: 'Đang gửi yêu cầu thanh toán', PENDING: 'Đang xác minh',
    UNKNOWN: 'Chưa rõ kết quả', FAILED_CONFIRMED: 'Đã xác minh thất bại', SUCCEEDED_VERIFIED: 'Đã xác minh giao dịch',
    CANCELLED: 'Đã hủy lần thử', EXPIRED: 'Hết hạn',
  } satisfies Record<typeof status, string>)[status];
}

function refundStatusText(status: NonNullable<OrderSnapshot['refundSummary']>['cases'][number]['status'], demoOnly = false): string {
  const label = ({ PENDING_REVIEW: 'Đang chờ đối soát', PARTIALLY_REFUNDED: 'Đã hoàn một phần', REFUNDED: 'Đã hoàn đủ' } satisfies Record<typeof status, string>)[status];
  return demoOnly ? `${label} · mô phỏng` : label;
}

function formatTimestamp(value: string | null): string {
  return value ? new Date(value).toLocaleString('vi-VN') : 'Chưa có thời điểm xác minh';
}

function OrderItemThumbnail({ imageUrl, productName }: { imageUrl?: string | null; productName: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = imageUrl ? catalogImageSrc(imageUrl) : null;
  return (
    <div className="size-16 shrink-0 overflow-hidden rounded border border-line bg-surface-muted">
      {src && failedUrl !== src
        ? <img src={src} alt="" loading="lazy" onError={() => setFailedUrl(src)} className="size-full object-cover" />
        : <span role="img" aria-label={src ? `Ảnh của ${productName} không tải được` : `Chưa có ảnh cho ${productName}`} className="grid size-full place-items-center text-secondary-text"><ImageOff aria-hidden="true" className="size-5" /></span>}
    </div>
  );
}

export default function OrderDetailPage() {
  const toast = useToast();
  const location = useLocation();
  const { orderId = '' } = useParams();
  const [order, setOrder] = useState<OrderSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [paymentLink, setPaymentLink] = useState<string | null>(null); const [paymentBusy, setPaymentBusy] = useState(false);
  const [now, setNow] = useState(Date.now()); const retryKey = useRef<string | null>(null);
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

  const reload = useCallback(async (messageAfterReload?: string) => {
    setLoading(true);
    setError('');
    try {
      setOrder(await getCustomerOrder(orderId));
      if (messageAfterReload) setError(messageAfterReload);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa tải được đơn hàng.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { if (order?.paymentSummary?.method !== 'VNPAY') { setPaymentLink(null); return; } let alive = true;
    void getCustomerPaymentLink(order.id).then((url) => { if (alive) setPaymentLink(url); }).catch(() => { if (alive) setPaymentLink(null); });
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; window.clearInterval(timer); }; }, [order]);

  async function retryVnpay() {
    if (!order || paymentBusy) return; setPaymentBusy(true); setError(''); retryKey.current ??= `vnpay-retry-${crypto.randomUUID()}`;
    try { await retryCustomerPaymentAttempt(order.id, retryKey.current); retryKey.current = null; await reload(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Chưa thử lại được thanh toán.'); }
    finally { setPaymentBusy(false); }
  }
  async function openVnpay() {
    if (!order || paymentBusy) return; setPaymentBusy(true); setError('');
    try {
      const url = await getCustomerPaymentLink(order.id);
      if (!url) { await reload('Liên kết thanh toán không còn khả dụng. Đã tải trạng thái mới nhất.'); return; }
      window.location.assign(url);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Chưa mở được thanh toán.'); }
    finally { setPaymentBusy(false); }
  }

  const cancelDeadline = order?.deadlinePolicyVersion === '008_V1'
    ? order.verificationEndsAt
    : order?.paymentExpiresAt;
  const canRequestCancel = Boolean(order && (order.deadlinePolicyVersion === 'COD_V1'
    ? ['CONFIRMED', 'PROCESSING'].includes(order.status) && order.paymentSummary?.status === 'UNPAID'
    : order.status === 'PENDING_PAYMENT' && cancelDeadline && Date.now() < Date.parse(cancelDeadline)));

  async function confirmCancel() {
    if (!order || cancelling) return;
    setCancelling(true);
    setError('');
    try {
      const result = await cancelCustomerOrder(order.id, order.version);
      setCancelDialogOpen(false);
      toast.success({ title: 'Đã cập nhật đơn hàng', message: result.idempotent ? 'Đơn hàng đã được hủy.' : 'Đã hủy đơn hàng và giải phóng lượng giữ.' });
      await reload();
    } catch (reason) {
      setCancelDialogOpen(false);
      const message = reason instanceof AuthApiError && reason.status === 409
        ? 'Đơn hàng đã thay đổi hoặc hết hạn. Đã tải lại trạng thái mới nhất.'
        : reason instanceof Error ? reason.message : 'Chưa hủy được đơn hàng.';
      await reload(message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div ref={headingRef} tabIndex={-1} className="grid gap-4 border-b border-line pb-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <SectionHeading icon={<ReceiptText className="size-4" />} title={order ? `Đơn hàng ${order.orderCode}` : 'Chi tiết đơn hàng'} titleId="order-detail-heading" description="Thông tin sản phẩm và địa chỉ được lưu tại thời điểm tạo đơn." level="h1" className="mb-0" />
          <Link to={`/orders${location.search}`} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Đơn hàng của tôi</Link>
        </div>
      </div>
      {error && <FormMessage title="Không thể hoàn tất yêu cầu" message={error} className="mb-5" action={<Button type="button" variant="outline" onClick={() => void reload()}>Tải lại</Button>} />}
      {loading && <div className="border-y border-line py-8"><LoadingStatus>Đang tải chi tiết đơn hàng…</LoadingStatus></div>}
      {!loading && order && (
        <>
        {order.status === 'CANCELLED' && order.statusHistory.at(-1)?.reason === 'VNPAY_CUSTOMER_CANCELLED' && (
          <FormMessage title="Đơn hàng đã hủy" message="Bạn đã hủy thanh toán trên VNPAY. Hàng không còn được giữ cho đơn này." variant="info" className="my-5" />
        )}
        {order.status === 'PENDING_PAYMENT' && order.paymentSummary?.method === 'VNPAY' && location.state?.vnpayCancellationRequested === true && (
          <FormMessage title="Đang xác minh kết quả thanh toán" message="Đơn hàng vẫn đang chờ xử lý. Nếu không muốn mua nữa, bạn có thể chọn “Yêu cầu hủy đơn” bên dưới." variant="info" className="my-5" />
        )}
         {(order.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR') && <FormMessage title={order.demoOnly ? 'Dữ liệu mẫu — mô phỏng' : 'Thanh toán mô phỏng — không dùng tiền thật'} message={order.demoOnly ? 'Đơn này chỉ dùng để kiểm tra giao diện. Không có giao dịch, giao hàng hoặc chuyển hoàn thật.' : 'Phí giao hàng trong đơn là dữ liệu mẫu, chưa phải mức phí kinh doanh đã được duyệt.'} variant="info" className="mb-5" />}
        <div className="mb-6"><OrderProgress order={order} headingId="customer-order-progress-heading" /></div>
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            <section aria-labelledby="order-items-heading" className="border-y border-line">
              <div className="flex flex-wrap items-center justify-between gap-3 py-4"><h2 id="order-items-heading" className="text-lg font-semibold text-ink">Sản phẩm</h2><span className="text-sm text-secondary-text">{order.items.length} dòng</span></div>
               <ul className="m-0 list-none divide-y divide-line p-0">{order.items.map((item) => <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-start">
                 <OrderItemThumbnail imageUrl={item.imageUrl} productName={item.productName} />
                 <div className="min-w-0"><p className="break-words font-medium text-ink">{item.productName}</p><p className="mt-1 break-all text-xs text-secondary-text">SKU: {item.sku}</p><p className="mt-1 text-sm text-secondary-text">Số lượng: {item.quantity}</p><p className="mt-1 text-sm text-secondary-text">Nhóm vận chuyển: {item.shippingGroup.name} · {formatVnd(item.shippingGroup.surchargeTotalVnd)}</p>{order.status === 'COMPLETED' && item.productSlug && <div className="mt-2"><Button asChild variant="outline" className="min-h-11"><Link to={`/products/${encodeURIComponent(item.productSlug)}#reviews-heading`}>Đánh giá sản phẩm</Link></Button></div>}</div>
                 <div className="col-start-2 text-left sm:col-auto sm:text-right"><p className="text-sm text-secondary-text">{formatVnd(item.unitPriceVnd)} / sản phẩm</p><p className="mt-1 font-semibold text-ink">{formatVnd(item.lineTotalVnd)}</p></div>
              </li>)}</ul>
            </section>
            {!order.demoOnly && <ReturnRequestsPanel order={order} onOrderChanged={reload} onDirtyChange={handlePanelDirty} />}
            <section aria-labelledby="order-address-heading" className="border border-line bg-surface p-5 sm:p-6">
              <h2 id="order-address-heading" className="text-lg font-semibold text-ink">Địa chỉ giao hàng</h2>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-secondary-text">Người nhận</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.recipientName}</dd></div><div><dt className="text-secondary-text">Số liên hệ</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.phone}</dd></div><div className="sm:col-span-2"><dt className="text-secondary-text">Địa chỉ</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.streetAddress}, {order.shippingAddress.wardName ? `${order.shippingAddress.wardName}, ` : ''}{order.shippingAddress.localityName}</dd></div><div><dt className="text-secondary-text">Mã địa phương</dt><dd className="mt-1 text-ink">{order.shippingAddress.localityCode}</dd></div><div><dt className="text-secondary-text">Phiên bản danh sách</dt><dd className="mt-1 text-ink">{order.shippingAddress.catalogVersionId}</dd></div></dl>
            </section>
            <section aria-labelledby="order-timeline-heading" className="border border-line bg-surface p-5 sm:p-6">
              <h2 id="order-timeline-heading" className="text-lg font-semibold text-ink">Lịch sử đơn hàng</h2>
              <ol className="mt-4 grid gap-3">{order.statusHistory.map((entry, index) => <li key={`${entry.status}-${entry.at}-${index}`} className="border-l-2 border-line-accent pl-4"><p className="font-medium text-ink">{statusText(entry.status)}</p><p className="mt-1 text-sm text-secondary-text">{new Date(entry.at).toLocaleString('vi-VN')}</p>{entry.reason && <p className="mt-1 text-sm text-secondary-text">{entry.reason === 'COD_COLLECTED' ? 'Đã giao thành công và xác nhận thu đủ tiền.' : entry.reason === 'DELIVERY_FAILED' ? 'Giao hàng không thành công.' : entry.reason === 'PAID_CANCEL_APPROVED' ? 'Yêu cầu hủy đã được duyệt; theo dõi hoàn tiền riêng.' : entry.reason === 'VNPAY_CUSTOMER_CANCELLED' ? 'Khách đã hủy thanh toán trên VNPAY.' : entry.reason}</p>}</li>)}</ol>
            </section>
          </div>
          <aside className="h-fit border border-line bg-surface p-5 sm:p-6 xl:sticky xl:top-6">
            <h2 className="text-lg font-semibold text-ink">Tóm tắt đơn</h2>
            <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm"><div className="flex justify-between gap-3"><dt className="text-secondary-text">Tiền hàng</dt><dd className="m-0 font-medium text-ink">{formatVnd(order.subtotalVnd)}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Phí giao hàng</dt><dd className="m-0 font-medium text-ink">{formatVnd(order.shippingFeeVnd)}</dd></div>{order.voucherCode && BigInt(order.discountVnd) > 0n && <div className="flex justify-between gap-3"><dt className="min-w-0 break-words text-secondary-text">Voucher {order.voucherCode}</dt><dd className="m-0 whitespace-nowrap font-medium text-ink">-{formatVnd(order.discountVnd)}</dd></div>}<div className="flex justify-between gap-3 border-t border-line pt-3"><dt className="font-semibold text-ink">Tổng cộng</dt><dd className="m-0 font-semibold text-forest">{formatVnd(order.totalVnd)}</dd></div></dl>
            <section aria-labelledby="order-payment-heading" className="mt-5 border-t border-line pt-4">
              <h3 id="order-payment-heading" className="font-semibold text-ink">Thanh toán</h3>
              {!order.paymentSummary && <p className="mt-2 text-sm leading-6 text-secondary-text">Chưa có thông tin thanh toán cho đơn hàng này.</p>}
              {order.paymentSummary && <div className="mt-3 grid gap-4 text-sm">
                <dl className="grid gap-2">
                  <div className="flex justify-between gap-3"><dt className="text-secondary-text">Trạng thái thanh toán</dt><dd className="m-0 font-medium text-ink">{paymentStatusText(order.paymentSummary.status)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-secondary-text">Phương thức</dt><dd className="m-0 text-ink">{order.paymentSummary.method === 'COD' ? 'Tiền mặt khi nhận hàng' : order.paymentSummary.method === 'VNPAY' ? 'VNPAY Sandbox' : order.paymentSummary.method === 'ADMIN_DEMO_FIXTURE' ? 'Mô phỏng — dữ liệu mẫu' : order.paymentSummary.method === 'BANK_TRANSFER' ? 'Chuyển khoản' : 'Thanh toán mô phỏng'}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-secondary-text">Số tiền cần thanh toán</dt><dd className="m-0 font-medium text-ink">{formatVnd(order.paymentSummary.amountDueVnd)}</dd></div>
                   <div className="flex justify-between gap-3"><dt className="text-secondary-text">Tiền đã thu/xác minh</dt><dd className="m-0 text-ink">{formatVnd(order.paymentSummary.verifiedReceivedAmountVnd)}</dd></div>
                </dl>
                 {order.simulationProviderId === 'LOCAL_SIMULATOR' && order.status === 'PENDING_PAYMENT' && !order.demoOnly && <Button asChild variant="outline" className="w-full"><Link to={`/payments/simulator/${encodeURIComponent(order.id)}`}>Mở thanh toán mô phỏng</Link></Button>}
                  {order.paymentSummary.method === 'VNPAY' && order.status === 'PENDING_PAYMENT' && order.paymentDueAt && now < Date.parse(order.paymentDueAt) && <>
                    {paymentLink && <Button type="button" className="w-full" disabled={paymentBusy} onClick={() => void openVnpay()}>Mở VNPAY Sandbox</Button>}
                    {order.paymentSummary.status === 'FAILED' && order.paymentSummary.attempts.at(-1)?.status === 'FAILED_CONFIRMED' && <Button type="button" disabled={paymentBusy} onClick={() => void retryVnpay()}>{paymentBusy ? 'Đang xử lý…' : 'Thử lại VNPAY Sandbox'}</Button>}
                 </>}
                {order.paymentSummary.deadlinePolicyVersion === '008_V1' && <dl className="grid gap-2 border-t border-line pt-3">
                  <div><dt className="text-secondary-text">Hạn bắt đầu thanh toán (15 phút)</dt><dd className="mt-1 text-ink">{formatTimestamp(order.paymentSummary.paymentDueAt)}</dd></div>
                  <div><dt className="text-secondary-text">Kết thúc thời gian xác minh (thêm đúng 5 phút)</dt><dd className="mt-1 text-ink">{formatTimestamp(order.paymentSummary.verificationEndsAt)}</dd></div>
                </dl>}
                {order.paymentSummary.attempts.length > 0 && <div className="border-t border-line pt-3">
                  <h4 className="font-medium text-ink">Lần thử thanh toán</h4>
                  <ul className="mt-2 grid gap-2 p-0">
                    {order.paymentSummary.attempts.map((attempt) => <li key={attempt.id} className="list-none text-secondary-text">
                      <span className="font-medium text-ink">{attemptStatusText(attempt.status)}</span>
                      <span className="block text-xs">Bắt đầu: {formatTimestamp(attempt.submittedAt ?? attempt.createdAt)}</span>
                    </li>)}
                  </ul>
                </div>}
                 {order.paymentSummary.receipts.length > 0 && <div className="border-t border-line pt-3">
                  <h4 className="font-medium text-ink">Khoản tiền nhận được</h4>
                  {order.status === 'CANCELLED' && <p role="status" className="mt-2 rounded-sm border border-line bg-surface-muted p-3 text-sm leading-6 text-ink">Đơn đã hủy. Tiền đã nhận và tiền đã hoàn được theo dõi riêng; xem Tóm tắt hoàn tiền bên dưới để biết số còn phải hoàn. Đơn sẽ không được mở lại.</p>}
                  <ul className="mt-2 grid gap-3 p-0">
                    {order.paymentSummary.receipts.map((receipt) => <li key={receipt.id} className="list-none border-t border-line pt-2">
                      <p className="font-medium text-ink">{receipt.amountVnd === null ? 'Chưa xác minh số tiền' : formatVnd(receipt.amountVnd)} · {receipt.claimState === 'RECONCILIATION' ? 'Cần đối soát' : receipt.claimState === 'CLAIMED' ? 'Đã gắn với đơn này' : 'Đang kiểm tra'}</p>
                      <p className="mt-1 text-xs leading-5 text-secondary-text">Thời điểm tiền nhận: {formatTimestamp(receipt.receivedAt)}</p>
                      <p className="text-xs leading-5 text-secondary-text">Thông báo đến: {formatTimestamp(receipt.notificationReceivedAt)}</p>
                      <p className="text-xs leading-5 text-secondary-text">Xác minh hoàn tất: {formatTimestamp(receipt.verifiedAt)}</p>
                    </li>)}
                  </ul>
                 </div>}
               </div>}
             </section>
             {order.refundTotals && <section aria-labelledby="order-refund-summary-heading" className="mt-4 border-t border-line pt-4">
               <h3 id="order-refund-summary-heading" className="font-semibold text-ink">Tóm tắt hoàn tiền</h3>
               {order.refundTotals.dataState === 'INCOMPLETE'
                 ? <p className="mt-2 text-sm text-secondary-text">Chưa có đủ dữ liệu để tính tổng hoàn tiền.</p>
                 : <dl className="mt-2 grid gap-2 text-sm">
                   <div className="flex justify-between gap-3"><dt className="text-secondary-text">Cần hoàn</dt><dd className="m-0 text-ink">{order.refundTotals.targetAmountVnd === null ? 'Chưa có dữ liệu' : formatVnd(order.refundTotals.targetAmountVnd)}</dd></div>
                   <div className="flex justify-between gap-3"><dt className="text-secondary-text">Đã hoàn</dt><dd className="m-0 text-ink">{order.refundTotals.refundedAmountVnd === null ? 'Chưa có dữ liệu' : formatVnd(order.refundTotals.refundedAmountVnd)}</dd></div>
                   <div className="flex justify-between gap-3"><dt className="text-secondary-text">Còn phải hoàn</dt><dd className="m-0 font-medium text-ink">{order.refundTotals.remainingAmountVnd === null ? 'Chưa có dữ liệu' : formatVnd(order.refundTotals.remainingAmountVnd)}</dd></div>
                 </dl>}
             </section>}
             <section aria-labelledby="order-refund-heading" className="mt-4 border-t border-line pt-4">
              <h3 id="order-refund-heading" className="font-semibold text-ink">Hoàn tiền</h3>
              {!order.refundSummary && <p className="mt-2 text-sm leading-6 text-secondary-text">Chưa có hồ sơ hoàn tiền.</p>}
              {order.refundSummary && <div className="mt-3 grid gap-3 text-sm">
                {order.refundSummary.cases.map((refund) => <div key={refund.id} className="border border-line bg-surface-muted p-3">
                  <p className="font-medium text-ink">{refundStatusText(refund.status, refund.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR')}</p>
                  <dl className="mt-2 grid gap-1 text-secondary-text">
                    <div className="flex justify-between gap-3"><dt>Số tiền cần hoàn</dt><dd className="m-0 text-ink">{formatVnd(refund.targetAmountVnd)}</dd></div>
                     <div className="flex justify-between gap-3"><dt>{refund.demoOnly ? 'Đã hoàn (mô phỏng)' : 'Đã hoàn thực tế'}</dt><dd className="m-0 text-ink">{formatVnd(refund.amountRefundedVnd)}</dd></div>
                    <div className="flex justify-between gap-3"><dt>Còn phải hoàn</dt><dd className="m-0 text-ink">{formatVnd(refund.remainingAmountVnd)}</dd></div>
                  </dl>
                </div>)}
                {order.refundSummary.transfers.length > 0 && <ul className="grid gap-2 p-0">
                  {order.refundSummary.transfers.map((transfer) => <li key={transfer.id} className="list-none text-xs leading-5 text-secondary-text">
                    <span>{transfer.amountVnd ? formatVnd(transfer.amountVnd) : 'Chưa có số tiền'} · {transfer.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR' ? `Khoản hoàn mô phỏng, không dùng tiền thật: ${formatTimestamp(transfer.confirmedAt)}` : `Đã hoàn: ${formatTimestamp(transfer.confirmedAt)}`}</span>
                    {transfer.refundMethod && <span className="ml-1">{transfer.refundMethod === 'BANK_TRANSFER' ? '· Chuyển khoản' : '· Tiền mặt'}</span>}
                    {transfer.cashVoucherCode && <span className="ml-1">· Phiếu {transfer.cashVoucherCode}</span>}
                    {transfer.refundMethod === 'BANK_TRANSFER' && transfer.reference && <span className="ml-1">· Mã giao dịch {transfer.reference}</span>}
                    {transfer.evidenceIds && transfer.evidenceIds.length > 0 && <span className="ml-2 inline-flex flex-wrap gap-x-3">{transfer.evidenceIds.map((id) => <a key={id} href={refundEvidenceUrl(id)} target="_blank" rel="noreferrer" className="text-forest underline underline-offset-4">Xem chứng từ</a>)}</span>}
                  </li>)}
                </ul>}
              </div>}
            </section>
            {canRequestCancel && !order.demoOnly && <Button type="button" variant="destructive" className="mt-5 w-full" onClick={(event) => { cancelTriggerRef.current = event.currentTarget; setCancelDialogOpen(true); }}>Yêu cầu hủy đơn</Button>}
          </aside>
        </div>
        </>
      )}
      <UnsavedNavigationDialog open={navigationGuard.pendingNavigation !== null}
        title={order ? `Đơn hàng ${order.orderCode}` : 'Chi tiết đơn hàng'}
        details="Yêu cầu hoàn không nhận lại hàng chưa được gửi."
        triggerRef={navigationGuard.triggerRef} fallbackFocusRef={headingRef}
        onStay={navigationGuard.stay} onLeave={navigationGuard.leave} />
      <ConfirmActionDialog
        open={cancelDialogOpen}
        title="Yêu cầu hủy đơn?"
        description="Bạn có thể yêu cầu hủy khi chưa có xác nhận thanh toán. Lượng hàng đang giữ sẽ được giải phóng."
        subject={<span>{order?.orderCode}</span>}
        impact="Tiền vẫn có thể đến sau khi hủy. Đơn sẽ không được mở lại; khoản tiền cần ADMIN đối soát hoặc hoàn. Nếu trạng thái đơn đã thay đổi, hãy tải lại trước khi thử lại."
        confirmLabel="Hủy đơn hàng"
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
