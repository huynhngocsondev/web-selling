import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { AuthApiError, cancelCustomerOrder, getCustomerOrder, type OrderSnapshot, type OrderStatus } from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';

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

export default function OrderDetailPage() {
  const location = useLocation();
  const { orderId = '' } = useParams();
  const [order, setOrder] = useState<OrderSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState('');
  const cancelTriggerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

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

  const canRequestCancel = Boolean(order && order.status === 'PENDING_PAYMENT' && Date.now() < Date.parse(order.paymentExpiresAt));

  async function confirmCancel() {
    if (!order || cancelling) return;
    setCancelling(true);
    setError('');
    try {
      const result = await cancelCustomerOrder(order.id, order.version);
      setCancelDialogOpen(false);
      setMessage(result.idempotent ? 'Đơn hàng đã được hủy.' : 'Đã hủy đơn hàng và giải phóng lượng giữ.');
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
      <div ref={headingRef} tabIndex={-1} className="flex flex-wrap items-end justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <SectionHeading icon={<ReceiptText className="size-4" />} title={order ? `Đơn hàng ${order.orderCode}` : 'Chi tiết đơn hàng'} titleId="order-detail-heading" description="Thông tin sản phẩm và địa chỉ được lưu tại thời điểm tạo đơn." level="h1" />
        <Link to={`/orders${location.search}`} className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Đơn hàng của tôi</Link>
      </div>
      {message && <FormMessage title="Đã cập nhật đơn hàng" message={message} variant="success" className="mb-5" />}
      {error && <FormMessage title="Không thể hoàn tất yêu cầu" message={error} className="mb-5" action={<Button type="button" variant="outline" onClick={() => void reload()}>Tải lại</Button>} />}
      {loading && <div className="border-y border-line py-8"><LoadingStatus>Đang tải chi tiết đơn hàng…</LoadingStatus></div>}
      {!loading && order && (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            <section aria-labelledby="order-items-heading" className="border-y border-line">
              <div className="flex flex-wrap items-center justify-between gap-3 py-4"><h2 id="order-items-heading" className="text-lg font-semibold text-ink">Sản phẩm</h2><span className="inline-flex min-h-7 items-center rounded-full bg-surface-muted px-2.5 py-1 text-xs font-medium text-ink">{statusText(order.status)}</span></div>
              <ul className="m-0 list-none divide-y divide-line p-0">{order.items.map((item) => <li key={item.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0"><p className="break-words font-medium text-ink">{item.productName}</p><p className="mt-1 break-all text-xs text-secondary-text">SKU: {item.sku}</p><p className="mt-1 text-sm text-secondary-text">Số lượng: {item.quantity}</p><p className="mt-1 text-sm text-secondary-text">Nhóm vận chuyển: {item.shippingGroup.name} · {formatVnd(item.shippingGroup.surchargeTotalVnd)}</p></div>
                <div className="text-left sm:text-right"><p className="text-sm text-secondary-text">{formatVnd(item.unitPriceVnd)} / sản phẩm</p><p className="mt-1 font-semibold text-ink">{formatVnd(item.lineTotalVnd)}</p></div>
              </li>)}</ul>
            </section>
            <section aria-labelledby="order-address-heading" className="border border-line bg-surface p-5 sm:p-6">
              <h2 id="order-address-heading" className="text-lg font-semibold text-ink">Địa chỉ giao hàng</h2>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-secondary-text">Người nhận</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.recipientName}</dd></div><div><dt className="text-secondary-text">Số liên hệ</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.phone}</dd></div><div className="sm:col-span-2"><dt className="text-secondary-text">Địa chỉ</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.streetAddress}, {order.shippingAddress.localityName}</dd></div><div><dt className="text-secondary-text">Mã địa phương</dt><dd className="mt-1 text-ink">{order.shippingAddress.localityCode}</dd></div><div><dt className="text-secondary-text">Phiên bản danh sách</dt><dd className="mt-1 text-ink">{order.shippingAddress.catalogVersionId}</dd></div></dl>
            </section>
            <section aria-labelledby="order-timeline-heading" className="border border-line bg-surface p-5 sm:p-6">
              <h2 id="order-timeline-heading" className="text-lg font-semibold text-ink">Lịch sử đơn hàng</h2>
              <ol className="mt-4 grid gap-3">{order.statusHistory.map((entry, index) => <li key={`${entry.status}-${entry.at}-${index}`} className="border-l-2 border-line-accent pl-4"><p className="font-medium text-ink">{statusText(entry.status)}</p><p className="mt-1 text-sm text-secondary-text">{new Date(entry.at).toLocaleString('vi-VN')}</p>{entry.reason && <p className="mt-1 text-sm text-secondary-text">{entry.reason}</p>}</li>)}</ol>
            </section>
          </div>
          <aside className="h-fit border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-6">
            <h2 className="text-lg font-semibold text-ink">Tóm tắt đơn</h2>
            <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm"><div className="flex justify-between gap-3"><dt className="text-secondary-text">Tiền hàng</dt><dd className="m-0 font-medium text-ink">{formatVnd(order.subtotalVnd)}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Phí giao hàng</dt><dd className="m-0 font-medium text-ink">{formatVnd(order.shippingFeeVnd)}</dd></div><div className="flex justify-between gap-3 border-t border-line pt-3"><dt className="font-semibold text-ink">Tổng cộng</dt><dd className="m-0 font-semibold text-forest">{formatVnd(order.totalVnd)}</dd></div></dl>
            <section aria-labelledby="order-payment-heading" className="mt-5 border-t border-line pt-4"><h3 id="order-payment-heading" className="font-semibold text-ink">Thanh toán</h3><p className="mt-2 text-sm leading-6 text-secondary-text">Chưa có dữ liệu thanh toán trong tính năng này.</p></section>
            <section aria-labelledby="order-refund-heading" className="mt-4 border-t border-line pt-4"><h3 id="order-refund-heading" className="font-semibold text-ink">Hoàn tiền</h3><p className="mt-2 text-sm leading-6 text-secondary-text">Chưa có dữ liệu hoàn tiền trong tính năng này.</p></section>
            {canRequestCancel && <Button type="button" variant="destructive" className="mt-5 w-full" onClick={(event) => { cancelTriggerRef.current = event.currentTarget; setCancelDialogOpen(true); }}>Yêu cầu hủy đơn</Button>}
          </aside>
        </div>
      )}
      <ConfirmActionDialog
        open={cancelDialogOpen}
        title="Yêu cầu hủy đơn?"
        description="Đơn chưa thanh toán sẽ được hủy và lượng hàng đang giữ sẽ được giải phóng."
        subject={<span>{order?.orderCode}</span>}
        impact="Nếu đơn đã hết hạn hoặc trạng thái thay đổi, hệ thống sẽ cập nhật trạng thái hiện tại thay vì xác nhận hủy nhầm."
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
