import { useEffect, useState } from 'react';
import { ArrowRight, ClipboardList } from 'lucide-react';
import { Link } from 'react-router';
import { AuthApiError, getCustomerOrders, type OrderListResponse, type OrderStatus } from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';

type CustomerOrder = OrderListResponse['orders'][number];

const orderStatusLabels = {
  PENDING_PAYMENT: 'Chờ thanh toán',
  CONFIRMED: 'Đã xác nhận',
  PROCESSING: 'Đang chuẩn bị',
  SHIPPING: 'Đang giao',
  COMPLETED: 'Đã hoàn tất',
  CANCELLED: 'Đã hủy',
} satisfies Record<OrderStatus, string>;

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

function OrderSummary({ order }: { order: CustomerOrder }) {
  return (
    <article className="grid gap-3 border-b border-line py-4 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="m-0 break-all text-sm font-semibold text-ink">{order.orderCode}</h3>
          <span className="inline-flex min-h-7 items-center rounded-full bg-surface-muted px-2.5 py-1 text-xs font-medium text-ink">
            {orderStatusLabels[order.status]}
          </span>
        </div>
        <p className="mt-1 text-sm text-secondary-text">
          <time dateTime={order.createdAt}>{new Date(order.createdAt).toLocaleDateString('vi-VN')}</time>
          {order.demoOnly && <span className="ml-2 font-medium">· Dữ liệu mô phỏng</span>}
        </p>
        <p className="mt-1 text-sm font-semibold text-ink">{formatVnd(order.totalVnd)}</p>
      </div>
      <Button asChild variant="outline" className="min-h-11 w-full sm:w-auto">
        <Link to={`/orders/${encodeURIComponent(order.id)}`}>
          Xem đơn hàng
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </Button>
    </article>
  );
}

export default function AccountOrdersPanel() {
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void getCustomerOrders({ page: 1, limit: 3 })
      .then((response) => {
        if (current) setOrders(response.orders);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setError(reason instanceof AuthApiError
          ? reason.message
          : 'Chưa tải được đơn hàng. Kiểm tra kết nối rồi thử lại.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [reloadKey]);

  return (
    <section className="min-w-0 border border-line bg-surface p-5 sm:p-6" aria-labelledby="account-orders-heading">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-forest" aria-hidden="true">
            <ClipboardList className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 id="account-orders-heading" className="m-0 text-lg font-semibold text-ink">Đơn hàng gần đây</h2>
            <p className="mt-1 text-sm leading-5 text-secondary-text">Theo dõi trạng thái và xem lại đơn hàng của bạn.</p>
          </div>
        </div>
        <Link
          to="/orders"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Tất cả đơn hàng
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>

      {error && (
        <div className="mt-4">
          <FormMessage
            title="Chưa tải được đơn hàng"
            message={error}
            action={<Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>Thử lại</Button>}
          />
        </div>
      )}
      {loading && <div className="py-6"><LoadingStatus>Đang tải đơn hàng…</LoadingStatus></div>}
      {!loading && !error && orders.length === 0 && (
        <div className="py-6">
          <p className="font-semibold text-ink">Bạn chưa có đơn hàng</p>
          <p className="mt-1 text-sm leading-6 text-secondary-text">Đơn hàng sẽ hiển thị tại đây sau khi bạn đặt hàng.</p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/products">Khám phá sản phẩm</Link>
          </Button>
        </div>
      )}
      {!loading && !error && orders.length > 0 && (
        <div>
          {orders.map((order) => <OrderSummary key={order.id} order={order} />)}
        </div>
      )}
    </section>
  );
}
