import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { AuthApiError, getAdminOrder, updateAdminOrderStatus, recordCodDeliveryFailure, type OrderSnapshot } from '../api';
import AdminStatusBadge from '../components/AdminStatusBadge';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { formatTimestamp, formatVnd, isDemoFinancialFixture, orderHistoryReasonLabel, orderStatusLabel, orderStatusTone, paymentMethodLabel, paymentStatusLabel, paymentStatusTone, refundReasonLabel, refundStatusLabel, refundStatusTone } from '../payments/admin-financial-utils';
import OrderProgress from './OrderProgress';
import FailedDeliveryReturnPanel from './FailedDeliveryReturnPanel';

export default function AdminOrderDetailPage() {
  const location = useLocation();
  const { orderId = '' } = useParams();
  const [order, setOrder] = useState<OrderSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingStatus, setPendingStatus] = useState<'PROCESSING' | 'SHIPPING' | 'COMPLETED' | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const [failureOpen, setFailureOpen] = useState(false); const [failureReason, setFailureReason] = useState('');
  const [failureError, setFailureError] = useState(''); const failureKey = useRef<string | null>(null);
  const statusTriggerRef = useRef<HTMLElement | null>(null);
  const detailHeadingRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async (messageAfterReload?: string) => {
    setLoading(true);
    setError('');
    try {
      setOrder(await getAdminOrder(orderId));
      if (messageAfterReload) setError(messageAfterReload);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được đơn hàng.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);
  useEffect(() => { void reload(); }, [reload]);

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
    if (!failureReason.trim()) { setFailureError('Hãy nhập lý do giao hàng không thành công.'); return; }
    setSavingStatus(true); setFailureError(''); failureKey.current ??= `delivery-failed-${crypto.randomUUID()}`;
    try {
      await recordCodDeliveryFailure(order.id, { expectedVersion: order.version, reason: failureReason, idempotencyKey: failureKey.current });
      failureKey.current = null; setFailureOpen(false); setFailureReason(''); await reload();
    } catch (reason) { setFailureError(reason instanceof Error ? reason.message : 'Chưa ghi nhận được trạng thái giao hàng.'); }
    finally { setSavingStatus(false); }
  }

  const paymentSummary = order?.paymentSummary;
  const demoPayment = Boolean(order && (order.simulationProviderId === 'LOCAL_SIMULATOR' || isDemoFinancialFixture(order.demoOnly || paymentSummary?.demoOnly, paymentSummary?.method, paymentSummary?.providerId)));
  const sampleOnlyOrder = order?.demoOnly === true;
  const paymentReceiptTotal = paymentSummary?.receipts.reduce((total, receipt) => {
    if (typeof receipt.amountVnd !== 'string' || !/^(0|[1-9]\d*)$/.test(receipt.amountVnd)) return total;
    return total + BigInt(receipt.amountVnd);
  }, 0n);
  const paymentReceivedAmount = paymentSummary && paymentSummary.receipts.length > 0
    ? paymentReceiptTotal?.toString() ?? paymentSummary.verifiedReceivedAmountVnd
    : paymentSummary?.verifiedReceivedAmountVnd;
  const needsPaymentReview = Boolean(paymentSummary && (
    paymentSummary.receipts.some((receipt) => receipt.claimState === 'RECONCILIATION') ||
    paymentSummary.reconciliations.some((item) => item.status === 'LATE_REFUND_REQUIRED' || item.status === 'SURPLUS_REFUND_REQUIRED' || item.status === 'OPEN') ||
    (order?.status === 'CANCELLED' && paymentSummary.receipts.length > 0)
  ));
  const nextAction = order?.demoOnly ? null : order?.status === 'CONFIRMED'
    ? { status: 'PROCESSING' as const, label: 'Bắt đầu xử lý' }
    : order?.status === 'PROCESSING' && order.shippingEligible
      ? { status: 'SHIPPING' as const, label: 'Xác nhận giao hàng' }
      : order?.status === 'SHIPPING' && order.completionEligible
        ? { status: 'COMPLETED' as const, label: order.paymentSummary?.method === 'COD' ? 'Xác nhận giao thành công và đã thu đủ tiền' : 'Xác nhận đã giao' }
        : null;

  return (
    <div className="grid gap-6">
      <div ref={detailHeadingRef} tabIndex={-1} className="grid gap-4 border-b border-line pb-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <SectionHeading icon={<ReceiptText className="size-4" />} title={order ? `Đơn hàng ${order.orderCode}` : 'Chi tiết đơn hàng'} titleId="admin-order-detail-heading" description={order ? `Tạo ngày ${formatTimestamp(order.createdAt)}.` : 'Thông tin đơn và các snapshot tại thời điểm tạo.'} level="h1" className="mb-0" />
          <Link to={`/admin/orders${location.search}`} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Quản lý đơn hàng</Link>
        </div>
        {!loading && order && <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3" aria-label="Trạng thái đơn và thanh toán">
            <span className="text-sm font-medium text-secondary-text">Trạng thái đơn</span><AdminStatusBadge tone={orderStatusTone(order.status)}>{orderStatusLabel(order.status)}</AdminStatusBadge>
            <span className="ml-0 text-sm font-medium text-secondary-text sm:ml-3">Thanh toán</span>
            {paymentSummary ? <AdminStatusBadge tone={paymentStatusTone(paymentSummary.status)}>{paymentStatusLabel(paymentSummary.status)}</AdminStatusBadge> : <AdminStatusBadge>Chưa có thông tin</AdminStatusBadge>}
            {demoPayment && <AdminStatusBadge>Dữ liệu mẫu — mô phỏng</AdminStatusBadge>}
          </div>
          <div className="flex flex-wrap gap-2">{order.status === 'SHIPPING' && paymentSummary?.method === 'COD' && paymentSummary.status === 'UNPAID' && !order.demoOnly && <Button type="button" variant="outline" disabled={savingStatus} onClick={(event) => { statusTriggerRef.current = event.currentTarget; setFailureOpen(true); }}>Ghi nhận giao thất bại</Button>}{nextAction && <Button type="button" disabled={savingStatus} onClick={(event) => { statusTriggerRef.current = event.currentTarget; setPendingStatus(nextAction.status); }}>{savingStatus ? 'Đang cập nhật…' : nextAction.label}</Button>}</div>
        </div>}
        {!loading && nextAction?.status === 'SHIPPING' && <p className="m-0 text-sm text-secondary-text sm:text-right">Toàn bộ đơn sẽ được xuất kho trong cùng một giao dịch.</p>}
        {!loading && !sampleOnlyOrder && order?.status === 'PROCESSING' && !order.shippingEligible && <p role="status" className="m-0 border border-line bg-surface-muted p-3 text-sm leading-6 text-ink">{order.paidCancellationPending ? 'Đơn đang có yêu cầu hủy chờ xử lý; hãy xem tại mục Hoàn tiền.' : 'Chưa thể xác nhận giao hàng: cần trạng thái thanh toán hợp lệ và đủ lượng giữ cho mọi sản phẩm.'}</p>}
        {!loading && !sampleOnlyOrder && order?.status === 'SHIPPING' && !order.completionEligible && <p role="status" className="m-0 border border-line bg-surface-muted p-3 text-sm leading-6 text-ink">Chưa có phiếu xuất toàn đơn đã ghi sổ để xác nhận giao hoàn tất.</p>}
        {!loading && order?.deliveryFailure && <p className="m-0 text-sm text-secondary-text">Giao hàng không thành công: {order.deliveryFailure.reason}. Chỉ nhập lại hàng sau khi đã nhận và kiểm tra.</p>}
      </div>
      {!loading && order && <OrderProgress order={order} headingId="admin-order-progress-heading" />}
      {!loading && order?.deliveryFailure && <FailedDeliveryReturnPanel order={order} onOrderChanged={reload} />}
      {demoPayment && <FormMessage title={sampleOnlyOrder ? 'Dữ liệu mẫu — mô phỏng' : 'Thanh toán mô phỏng — không dùng tiền thật'} message={sampleOnlyOrder ? 'Đơn, số tiền và phí này chỉ phục vụ kiểm tra giao diện. Không có giao dịch thật; không thể hủy, đối soát, hoàn hoặc xử lý giao hàng.' : 'Khoản tiền và phí trong đơn chỉ phục vụ demo; không có giao dịch hoặc chuyển tiền thật.'} variant="info" />}
      {error && <FormMessage title="Chưa tải hoặc cập nhật được đơn hàng" message={error} action={<Button type="button" variant="outline" onClick={() => void reload()}>Tải lại</Button>} />}
      {loading && <LoadingStatus>Đang tải chi tiết đơn hàng…</LoadingStatus>}
      {!loading && order && <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          <section className="border-y border-line" aria-labelledby="admin-order-items-heading">
            <div className="flex items-center justify-between gap-3 py-4"><h2 id="admin-order-items-heading" className="text-lg font-semibold text-ink">Sản phẩm</h2><span className="text-sm text-secondary-text">{order.items.length} dòng</span></div>
            <ul className="m-0 list-none divide-y divide-line p-0">{order.items.map((item) => <li key={item.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <div className="min-w-0"><p className="break-words font-medium text-ink">{item.productName}</p><p className="mt-1 break-all text-xs text-secondary-text">SKU: {item.sku}</p><p className="mt-1 text-sm text-secondary-text">Số lượng: {item.quantity} · Nhóm vận chuyển: {item.shippingGroup.name}</p></div>
              <div className="text-left sm:text-right"><p className="text-sm text-secondary-text">{formatVnd(item.unitPriceVnd)} / sản phẩm</p><p className="mt-1 font-semibold tabular-nums text-ink">{formatVnd(item.lineTotalVnd)}</p></div>
            </li>)}</ul>
          </section>

          <section className="border border-line bg-surface p-5 sm:p-6" aria-labelledby="admin-order-shipping-heading">
            <h2 id="admin-order-shipping-heading" className="text-lg font-semibold text-ink">Thông tin giao hàng</h2>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-secondary-text">Người nhận</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.recipientName}</dd></div><div><dt className="text-secondary-text">Số liên hệ</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.phone}</dd></div><div className="sm:col-span-2"><dt className="text-secondary-text">Địa chỉ</dt><dd className="mt-1 font-medium text-ink">{order.shippingAddress.streetAddress}, {order.shippingAddress.wardName ? `${order.shippingAddress.wardName}, ` : ''}{order.shippingAddress.localityName}</dd></div><div><dt className="text-secondary-text">Mã địa phương</dt><dd className="mt-1 text-ink">{order.shippingAddress.localityCode}</dd></div></dl>
          </section>

          <section className="border border-line bg-surface p-5 sm:p-6" aria-labelledby="admin-order-timeline-heading">
            <h2 id="admin-order-timeline-heading" className="text-lg font-semibold text-ink">Lịch sử đơn hàng</h2>
            {order.statusHistory.length === 0 ? <p className="mt-3 text-sm text-secondary-text">Chưa có mốc trạng thái được ghi nhận.</p> : <ol className="mt-4 grid gap-0">
              {order.statusHistory.map((entry, index) => <li key={`${entry.status}-${entry.at}-${index}`} className="relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0">
                {index < order.statusHistory.length - 1 && <span aria-hidden="true" className="absolute left-[0.53rem] top-3 h-full w-px bg-line-accent" />}
                <span aria-hidden="true" className="relative mt-1.5 size-[1.125rem] rounded-full border-4 border-surface bg-forest ring-1 ring-line-accent" />
                <div className="min-w-0"><p className="font-medium text-ink">{orderStatusLabel(entry.status)}</p><p className="mt-1 text-sm tabular-nums text-secondary-text">{formatTimestamp(entry.at)}</p><p className="mt-1 break-all text-xs text-secondary-text">{entry.actorId ? `Người thực hiện · mã tài khoản ${entry.actorId}` : 'Không ghi nhận mã người thực hiện'}</p>{orderHistoryReasonLabel(entry.reason) && <p className="mt-1 text-sm text-secondary-text">{orderHistoryReasonLabel(entry.reason)}</p>}</div>
              </li>)}
            </ol>}
          </section>
        </div>

        <aside className="grid h-fit gap-5 border border-line bg-surface p-5 sm:p-6 xl:sticky xl:top-6">
          <section aria-labelledby="admin-order-summary-heading">
            <h2 id="admin-order-summary-heading" className="text-lg font-semibold text-ink">Tóm tắt đơn</h2>
            <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm"><div className="flex justify-between gap-3"><dt className="text-secondary-text">Tiền hàng</dt><dd className="m-0 font-medium tabular-nums text-ink">{formatVnd(order.subtotalVnd)}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Phí giao hàng</dt><dd className="m-0 font-medium tabular-nums text-ink">{formatVnd(order.shippingFeeVnd)}</dd></div><div className="flex justify-between gap-3 border-t border-line pt-3"><dt className="font-semibold text-ink">Tổng cộng</dt><dd className="m-0 font-semibold tabular-nums text-forest">{formatVnd(order.totalVnd)}</dd></div></dl>
          </section>

          <section className="border-t border-line pt-4" aria-labelledby="admin-order-payment-heading">
            <h2 id="admin-order-payment-heading" className="font-semibold text-ink">Tóm tắt thanh toán</h2>
            {!paymentSummary ? <p className="mt-2 text-sm leading-6 text-secondary-text">Chưa có thông tin thanh toán trong dữ liệu đơn này.</p> : <>
              <dl className="mt-3 grid gap-3 text-sm"><div className="flex items-start justify-between gap-3"><dt className="text-secondary-text">Trạng thái</dt><dd className="m-0 flex flex-wrap justify-end gap-2"><AdminStatusBadge tone={paymentStatusTone(paymentSummary.status)}>{paymentStatusLabel(paymentSummary.status)}</AdminStatusBadge>{needsPaymentReview && <AdminStatusBadge tone="attention">Cần đối soát</AdminStatusBadge>}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Phương thức</dt><dd className="m-0 text-right text-ink">{paymentMethodLabel(paymentSummary.method)}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Khoản nhận đã xác minh</dt><dd className="m-0 text-right font-medium tabular-nums text-ink">{paymentReceivedAmount ? formatVnd(paymentReceivedAmount) : 'Chưa có số tiền'}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Đã phân bổ cho đơn</dt><dd className="m-0 text-right font-medium tabular-nums text-ink">{formatVnd(paymentSummary.verifiedReceivedAmountVnd)}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Phải thu</dt><dd className="m-0 text-right font-medium tabular-nums text-ink">{formatVnd(paymentSummary.amountDueVnd)}</dd></div>{paymentSummary.deadlinePolicyVersion === '008_V1' && <><div><dt className="text-secondary-text">Hạn thanh toán</dt><dd className="mt-1 text-ink">{formatTimestamp(paymentSummary.paymentDueAt)}</dd></div><div><dt className="text-secondary-text">Kết thúc xác minh</dt><dd className="mt-1 text-ink">{formatTimestamp(paymentSummary.verificationEndsAt)}</dd></div></>}</dl>
              {paymentReceiptTotal !== undefined && paymentReceiptTotal > BigInt(paymentSummary.verifiedReceivedAmountVnd) && <p className="mt-3 border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink">Khoản nhận chưa phân bổ: {formatVnd((paymentReceiptTotal - BigInt(paymentSummary.verifiedReceivedAmountVnd)).toString())}. Khoản này chưa được cộng vào số đã thanh toán cho đơn.</p>}
              {order.status === 'CANCELLED' && paymentSummary.receipts.length > 0 && <p role="status" className="mt-3 border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink">Đơn đã hủy. Khoản tiền nhận được hiển thị riêng và cần ADMIN đối soát/hoàn; đơn không được mở lại.</p>}
              {paymentSummary.receipts.length > 0 && <p className="mt-3 text-sm text-secondary-text">Có {paymentSummary.receipts.length} khoản nhận được ghi nhận.</p>}
              <Button asChild variant="outline" className="mt-4 min-h-11 w-full"><Link to={`/admin/payments/${encodeURIComponent(paymentSummary.id)}?q=${encodeURIComponent(order.orderCode)}`}>Mở thanh toán và đối soát</Link></Button>
            </>}
          </section>

          <section className="border-t border-line pt-4" aria-labelledby="admin-order-refund-heading">
            <h2 id="admin-order-refund-heading" className="font-semibold text-ink">Hoàn tiền</h2>
            {!order.refundSummary?.cases.length ? <p className="mt-2 text-sm leading-6 text-secondary-text">Chưa có hồ sơ hoàn tiền trong dữ liệu đơn này.</p> : <ul className="mt-3 grid gap-3 p-0">{order.refundSummary.cases.map((refund) => <li key={refund.id} className="list-none border-t border-line pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap items-center gap-2"><AdminStatusBadge tone={refundStatusTone(refund.status)}>{refundStatusLabel(refund.status, refund.demoOnly === true)}</AdminStatusBadge>{(demoPayment || refund.demoOnly === true) && <AdminStatusBadge>Hoàn mô phỏng</AdminStatusBadge>}</div><span className="text-xs text-secondary-text">{refundReasonLabel(refund.reason)}</span></div>
              <dl className="mt-3 grid gap-2 text-sm"><div className="flex justify-between gap-3"><dt className="text-secondary-text">Cần hoàn</dt><dd className="m-0 tabular-nums text-ink">{formatVnd(refund.targetAmountVnd)}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Đã hoàn</dt><dd className="m-0 tabular-nums text-ink">{formatVnd(refund.amountRefundedVnd)}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Còn lại</dt><dd className="m-0 font-medium tabular-nums text-ink">{formatVnd(refund.remainingAmountVnd)}</dd></div></dl>
              <Button asChild variant="outline" className="mt-3 min-h-11 w-full"><Link to={`/admin/refunds/${encodeURIComponent(refund.id)}?q=${encodeURIComponent(order.orderCode)}`}>Mở hồ sơ hoàn tiền</Link></Button>
            </li>)}</ul>}
          </section>
        </aside>
      </div>}
      <ConfirmActionDialog
        open={pendingStatus !== null}
        title={pendingStatus === 'SHIPPING' ? 'Ghi sổ xuất kho và xác nhận giao hàng?' : pendingStatus === 'COMPLETED' && paymentSummary?.method === 'COD' ? 'Xác nhận giao thành công và đã thu đủ tiền?' : pendingStatus === 'COMPLETED' ? 'Xác nhận giao hoàn tất?' : 'Bắt đầu xử lý đơn?'}
        description={pendingStatus === 'SHIPPING' ? 'Toàn bộ đơn sẽ được xuất kho trong cùng một giao dịch.' : 'Trạng thái đơn sẽ được cập nhật theo quy trình.'}
        subject={<span>{order?.orderCode}</span>}
        impact={pendingStatus === 'SHIPPING' ? 'Tồn thực tế và lượng đang giữ sẽ cùng giảm theo từng dòng. Nếu một dòng không hợp lệ, toàn bộ thao tác sẽ được hủy.' : 'Chỉ xác nhận khi thông tin đơn đã được kiểm tra.'}
        confirmLabel={pendingStatus === 'SHIPPING' ? 'Ghi sổ và xác nhận giao hàng' : pendingStatus === 'COMPLETED' && paymentSummary?.method === 'COD' ? 'Xác nhận giao thành công và đã thu đủ tiền' : pendingStatus === 'COMPLETED' ? 'Xác nhận đã giao' : 'Bắt đầu xử lý'}
        pending={savingStatus}
        triggerRef={statusTriggerRef}
        fallbackFocusRef={detailHeadingRef}
        onOpenChange={(open) => { if (!open && !savingStatus) setPendingStatus(null); }}
        onConfirm={() => void confirmStatusChange()}
      />
      <ConfirmActionDialog open={failureOpen} title="Ghi nhận giao hàng không thành công?" description="Chỉ xác nhận khi đơn chưa thu tiền và giao hàng không thành công."
        subject={<label htmlFor="delivery-failure-reason">Lý do<Input id="delivery-failure-reason" value={failureReason} onChange={(event) => { setFailureReason(event.target.value); failureKey.current = null; }} maxLength={2000} /></label>}
        impact="Đơn sẽ được hủy. Hàng đã xuất không tự nhập lại kho; chỉ nhập sau khi hàng thực sự được nhận và kiểm tra."
        confirmLabel="Ghi nhận giao thất bại" pending={savingStatus} error={failureError && <FormMessage title="Chưa ghi nhận được" message={failureError} />}
        triggerRef={statusTriggerRef} fallbackFocusRef={detailHeadingRef} onOpenChange={(open) => { if (!savingStatus) setFailureOpen(open); }} onConfirm={() => void confirmDeliveryFailure()} />
    </div>
  );
}
