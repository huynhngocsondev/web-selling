import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { AuthApiError, getAdminOrder, updateAdminOrderStatus, type OrderSnapshot, type OrderStatus } from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';

function formatVnd(value: string): string { return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`; }
function statusText(status: OrderStatus): string { return ({ PENDING_PAYMENT: 'Chờ thanh toán', CONFIRMED: 'Đã xác nhận', PROCESSING: 'Đang chuẩn bị', SHIPPING: 'Đang giao', COMPLETED: 'Đã hoàn tất', CANCELLED: 'Đã hủy' } satisfies Record<OrderStatus, string>)[status]; }

export default function AdminOrderDetailPage() {
  const location = useLocation();
  const { orderId = '' } = useParams();
  const [order, setOrder] = useState<OrderSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingStatus, setPendingStatus] = useState<'PROCESSING' | 'SHIPPING' | 'COMPLETED' | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const statusTriggerRef = useRef<HTMLElement | null>(null);
  const detailHeadingRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async (messageAfterReload?: string) => {
    setLoading(true);
    setError('');
    try {
      setOrder(await getAdminOrder(orderId));
      if (messageAfterReload) setError(messageAfterReload);
    }
    catch (reason) { setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được đơn hàng.'); }
    finally { setLoading(false); }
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

  return (
    <div className="grid gap-6">
      <div ref={detailHeadingRef} tabIndex={-1} className="flex flex-wrap items-end justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <SectionHeading icon={<ReceiptText className="size-4" />} title={order ? `Đơn hàng ${order.orderCode}` : 'Chi tiết đơn hàng'} titleId="admin-order-detail-heading" description="Thông tin đơn và các snapshot tại thời điểm tạo." level="h1" className="mb-0" />
        <Link to={`/admin/orders${location.search}`} className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Quản lý đơn hàng</Link>
      </div>
      {error && <FormMessage title="Chưa cập nhật được đơn hàng" message={error} action={<Button type="button" variant="outline" onClick={() => void reload()}>Tải lại</Button>} />}
      {loading && <LoadingStatus>Đang tải chi tiết đơn hàng…</LoadingStatus>}
      {!loading && order && (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            <section className="border-y border-line" aria-labelledby="admin-order-items-heading">
              <div className="flex flex-wrap items-center justify-between gap-3 py-4"><h2 id="admin-order-items-heading" className="text-lg font-semibold text-ink">Sản phẩm</h2><span className="inline-flex min-h-7 items-center rounded-full bg-surface-muted px-2.5 py-1 text-xs font-medium text-ink">{statusText(order.status)}</span></div>
              <ul className="m-0 list-none divide-y divide-line p-0">{order.items.map((item) => <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-4"><div className="min-w-0"><p className="font-medium text-ink">{item.productName}</p><p className="mt-1 text-xs text-secondary-text">SKU: {item.sku} · Số lượng: {item.quantity}</p><p className="mt-1 text-sm text-secondary-text">Nhóm vận chuyển: {item.shippingGroup.name}</p></div><p className="m-0 font-semibold text-ink">{formatVnd(item.lineTotalVnd)}</p></li>)}</ul>
            </section>
            <section className="border border-line bg-surface p-5 sm:p-6"><h2 className="text-lg font-semibold text-ink">Địa chỉ giao hàng</h2><dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-secondary-text">Người nhận</dt><dd className="mt-1 text-ink">{order.shippingAddress.recipientName}</dd></div><div><dt className="text-secondary-text">Số liên hệ</dt><dd className="mt-1 text-ink">{order.shippingAddress.phone}</dd></div><div className="sm:col-span-2"><dt className="text-secondary-text">Địa chỉ</dt><dd className="mt-1 text-ink">{order.shippingAddress.streetAddress}, {order.shippingAddress.localityName}</dd></div></dl></section>
            <section className="border border-line bg-surface p-5 sm:p-6"><h2 className="text-lg font-semibold text-ink">Lịch sử trạng thái</h2><ol className="mt-4 grid gap-3">{order.statusHistory.map((entry, index) => <li key={`${entry.status}-${entry.at}-${index}`} className="border-l-2 border-line-accent pl-4"><p className="font-medium text-ink">{statusText(entry.status)}</p><p className="mt-1 text-sm text-secondary-text">{new Date(entry.at).toLocaleString('vi-VN')}</p></li>)}</ol></section>
          </div>
          <aside className="h-fit border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-6">
            <h2 className="text-lg font-semibold text-ink">Tóm tắt đơn</h2>
            <dl className="mt-4 grid gap-3 border-t border-line pt-4 text-sm"><div className="flex justify-between gap-3"><dt className="text-secondary-text">Tiền hàng</dt><dd className="m-0 text-ink">{formatVnd(order.subtotalVnd)}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">Giao hàng</dt><dd className="m-0 text-ink">{formatVnd(order.shippingFeeVnd)}</dd></div><div className="flex justify-between gap-3 border-t border-line pt-3"><dt className="font-semibold text-ink">Tổng cộng</dt><dd className="m-0 font-semibold text-forest">{formatVnd(order.totalVnd)}</dd></div></dl>
            <section className="mt-5 border-t border-line pt-4"><h3 className="font-semibold text-ink">Thanh toán</h3><p className="mt-2 text-sm leading-6 text-secondary-text">Chưa có dữ liệu thanh toán trong feature 007.</p></section>
            <section className="mt-4 border-t border-line pt-4"><h3 className="font-semibold text-ink">Hoàn tiền</h3><p className="mt-2 text-sm leading-6 text-secondary-text">Chưa có dữ liệu hoàn tiền trong feature 007.</p></section>
            {order.status === 'CONFIRMED' && <Button type="button" className="mt-5 w-full" onClick={(event) => { statusTriggerRef.current = event.currentTarget; setPendingStatus('PROCESSING'); }}>Bắt đầu xử lý</Button>}
            {order.status === 'PROCESSING' && order.shippingEligible && <Button type="button" className="mt-5 w-full" onClick={(event) => { statusTriggerRef.current = event.currentTarget; setPendingStatus('SHIPPING'); }}>Xác nhận xuất và chuyển sang giao</Button>}
            {order.status === 'PROCESSING' && !order.shippingEligible && <p role="status" className="mt-5 border border-line bg-surface-muted p-3 text-sm leading-6 text-secondary-text">Chưa thể chuyển sang giao: cần xác nhận thanh toán và đủ lượng giữ cho mọi dòng.</p>}
        {order.status === 'SHIPPING' && order.completionEligible && <Button type="button" variant="outline" className="mt-5 w-full" onClick={(event) => { statusTriggerRef.current = event.currentTarget; setPendingStatus('COMPLETED'); }}>Xác nhận đã giao</Button>}
          </aside>
        </div>
      )}
      <ConfirmActionDialog
        open={pendingStatus !== null}
        title={pendingStatus === 'SHIPPING' ? 'Ghi sổ phiếu xuất?' : pendingStatus === 'COMPLETED' ? 'Xác nhận giao hoàn tất?' : 'Bắt đầu xử lý đơn?'}
        description={pendingStatus === 'SHIPPING' ? 'Toàn bộ đơn sẽ được xuất kho trong cùng một giao dịch.' : 'Trạng thái đơn sẽ được cập nhật theo quy trình.'}
        subject={<span>{order?.orderCode}</span>}
        impact={pendingStatus === 'SHIPPING' ? 'Tồn thực tế và lượng đang giữ sẽ cùng giảm theo từng dòng. Nếu một dòng không hợp lệ, toàn bộ thao tác sẽ bị hủy.' : 'Chỉ xác nhận khi thông tin đơn đã được kiểm tra.'}
        confirmLabel={pendingStatus === 'SHIPPING' ? 'Ghi sổ và chuyển sang giao' : pendingStatus === 'COMPLETED' ? 'Xác nhận đã giao' : 'Bắt đầu xử lý'}
        pending={savingStatus}
        triggerRef={statusTriggerRef}
        fallbackFocusRef={detailHeadingRef}
        onOpenChange={(open) => { if (!open && !savingStatus) setPendingStatus(null); }}
        onConfirm={() => void confirmStatusChange()}
      />
    </div>
  );
}
