import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ArrowLeft, ClipboardList } from 'lucide-react';
import { AuthApiError, getCustomerOrders, type OrderListResponse, type OrderStatus } from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import AdminStatusBadge from '../components/AdminStatusBadge';
import { Button } from '../components/ui/button';
import FormField from '../components/FormField';
import ListPagination from '../components/ListPagination';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import ListSearchForm from '../components/ListSearchForm';
import { patchListQuery, readPositivePage } from '../lib/list-query';
import useListFilterDraft from '../lib/useListFilterDraft';
import { orderStatusLabel, orderStatusTone } from '../payments/admin-financial-utils';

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

function paymentStatusText(status: NonNullable<NonNullable<OrderListResponse['orders'][number]['paymentSummary']>['status']>): string {
  return ({ UNPAID: 'Chưa thanh toán', PENDING: 'Đang xác minh', PAID: 'Đã xác nhận thanh toán', FAILED: 'Thanh toán thất bại', EXPIRED: 'Hết hạn thanh toán', CANCELLED: 'Đã hủy phương thức thanh toán' } satisfies Record<typeof status, string>)[status];
}

function refundStatusText(status: NonNullable<OrderListResponse['orders'][number]['refundSummary']>['cases'][number]['status'], demoOnly = false): string {
  const label = ({ PENDING_REVIEW: 'Chờ đối soát/hoàn', PARTIALLY_REFUNDED: 'Đã hoàn một phần', REFUNDED: 'Đã hoàn đủ' } satisfies Record<typeof status, string>)[status];
  return demoOnly ? `${label} · mô phỏng` : label;
}

const validOrderStatuses = new Set<OrderStatus>(['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING', 'SHIPPING', 'COMPLETED', 'CANCELLED']);

export default function OrderListPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const query = searchParams.get('q') ?? '';
  const statusQuery = searchParams.get('status') ?? 'all';
  const statusValue = statusQuery === 'all' || validOrderStatuses.has(statusQuery as OrderStatus) ? statusQuery : 'all';
  const status = statusValue === 'all' ? undefined : statusValue as OrderStatus;
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q: query, status: statusValue, from, to });
  const [result, setResult] = useState<OrderListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void getCustomerOrders({ page, limit: 10, status, q: query || undefined, from: from || undefined, to: to || undefined })
      .then((response) => {
        if (!current) return;
        setResult(response);
        if (response.page !== page) patchListQuery(setSearchParams, { page: response.page }, null);
      })
      .catch((reason: unknown) => { if (current) setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được đơn hàng. Kiểm tra kết nối rồi thử lại.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page, status, query, from, to, reloadKey, setSearchParams]);

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (next.q === query && next.status === statusValue && next.from === from && next.to === to && page === 1 && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: next.q || undefined, status: next.status === 'all' ? undefined : next.status, from: next.from || undefined, to: next.to || undefined });
  };
  const clearFilters = () => {
    setFilterDraft({ q: '', status: 'all', from: '', to: '' });
    if (!query && statusValue === 'all' && !from && !to && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: undefined, status: undefined, from: undefined, to: undefined });
  };

  return (
    <div className="mx-auto w-full max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <SectionHeading icon={<ClipboardList className="size-4" />} title="Đơn hàng của tôi" titleId="orders-heading" description="Xem lại các đơn hàng đã được ghi nhận." level="h1" />
      <Link to="/account" className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <ArrowLeft aria-hidden="true" className="size-4" />
        Quay lại tài khoản
      </Link>
      <ListSearchForm id="customer-order-search" label="Tìm theo mã đơn" value={filterDraft.q} maxLength={80} onChange={(q) => setFilterDraft((current) => ({ ...current, q }))} placeholder="Nhập mã đơn" onSubmit={applyFilters} onClear={clearFilters} clearDisabled={!filterDraft.q && filterDraft.status === 'all' && !filterDraft.from && !filterDraft.to && !query && statusValue === 'all' && !from && !to} className="mb-5 border border-line bg-surface p-4" fieldsClassName="sm:grid-cols-2 lg:grid-cols-4">
        <FormField id="customer-order-status" label="Trạng thái đơn"><Select value={filterDraft.status} onValueChange={(status) => setFilterDraft((current) => ({ ...current, status }))}><SelectTrigger id="customer-order-status" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="PENDING_PAYMENT">Chờ thanh toán</SelectItem><SelectItem value="CONFIRMED">Đã xác nhận</SelectItem><SelectItem value="PROCESSING">Đang chuẩn bị</SelectItem><SelectItem value="SHIPPING">Đang giao</SelectItem><SelectItem value="COMPLETED">Đã hoàn tất</SelectItem><SelectItem value="CANCELLED">Đã hủy</SelectItem></SelectContent></Select></FormField>
        <FormField id="customer-order-from" label="Tạo từ ngày"><Input id="customer-order-from" type="date" value={filterDraft.from} onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))} /></FormField>
        <FormField id="customer-order-to" label="Tạo đến ngày"><Input id="customer-order-to" type="date" value={filterDraft.to} onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))} /></FormField>
      </ListSearchForm>
      {error && <FormMessage title="Chưa tải được đơn hàng" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>Thử lại</Button>} />}
      {loading && <div className="border-y border-line py-8"><LoadingStatus>Đang tải đơn hàng…</LoadingStatus></div>}
      {!loading && !error && result?.orders.length === 0 && !query && !status && !from && !to && (
        <div className="border-y border-line py-10">
          <h2 className="text-lg font-semibold text-ink">Chưa có đơn hàng</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-secondary-text">Các đơn hàng sẽ xuất hiện ở đây sau khi tính năng đặt hàng được kết nối với phương thức thanh toán.</p>
          <Button asChild variant="outline" className="mt-5"><Link to="/products">Xem sản phẩm</Link></Button>
        </div>
      )}
      {!loading && !error && result?.orders.length === 0 && (query || status || from || to) && <div className="border-y border-line py-8"><p className="font-semibold text-ink">Không tìm thấy đơn hàng phù hợp.</p></div>}
      {!loading && !error && result && result.orders.length > 0 && (
        <>
          <div className="hidden overflow-x-auto border border-line bg-surface p-4 sm:p-6 md:block">
            <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
              <thead className="bg-surface-muted text-secondary-text"><tr><th scope="col" className="px-4 py-3 font-medium">Mã đơn</th><th scope="col" className="px-4 py-3 font-medium">Ngày tạo</th><th scope="col" className="px-4 py-3 font-medium">Trạng thái</th><th scope="col" className="px-4 py-3 font-medium">Tổng tiền</th><th scope="col" className="px-4 py-3 text-right font-medium">Chi tiết</th></tr></thead>
              <tbody className="divide-y divide-line">{result.orders.map((order) => <tr key={order.id}>
                <td className="px-4 py-4 font-semibold text-ink">{order.orderCode}{order.demoOnly && <span className="mt-1 block text-xs font-medium text-secondary-text">Dữ liệu mẫu — mô phỏng</span>}</td>
                <td className="px-4 py-4 text-secondary-text">{new Date(order.createdAt).toLocaleString('vi-VN')}</td>
                <td className="px-4 py-4"><AdminStatusBadge tone={orderStatusTone(order.status)}>{orderStatusLabel(order.status)}</AdminStatusBadge><span className="mt-1 block text-xs text-secondary-text">{order.paymentSummary ? paymentStatusText(order.paymentSummary.status) : 'Chưa có trạng thái thanh toán'}</span>{order.refundSummary?.cases[0] && <span className="mt-1 block text-xs text-secondary-text">{refundStatusText(order.refundSummary.cases[0].status, order.demoOnly || order.refundSummary.cases[0].demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR')}</span>}</td>
                <td className="px-4 py-4 font-medium tabular-nums text-ink">{formatVnd(order.totalVnd)}</td>
                  <td className="px-4 py-3 text-right"><Button asChild variant="outline" className="min-h-11"><Link to={`/orders/${encodeURIComponent(order.id)}${location.search}`}>Xem đơn hàng</Link></Button></td>
              </tr>)}</tbody>
            </table>
          </div>
          <ul className="grid gap-3 p-0 md:hidden">{result.orders.map((order) => <li key={order.id} className="list-none border border-line bg-surface p-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
               <div className="col-span-2"><dt className="text-xs text-secondary-text">Mã đơn</dt><dd className="mt-1 break-all font-semibold text-ink">{order.orderCode}</dd>{order.demoOnly && <dd className="mt-1 text-xs font-medium text-secondary-text">Dữ liệu mẫu — mô phỏng</dd>}</div>
              <div><dt className="text-xs text-secondary-text">Ngày tạo</dt><dd className="mt-1 text-sm text-ink">{new Date(order.createdAt).toLocaleDateString('vi-VN')}</dd></div>
                <div><dt className="text-xs text-secondary-text">Trạng thái đơn</dt><dd className="mt-1 text-sm text-ink">{statusText(order.status)}</dd><dt className="mt-2 text-xs text-secondary-text">Thanh toán</dt><dd className="mt-1 text-sm text-ink">{order.paymentSummary ? paymentStatusText(order.paymentSummary.status) : 'Chưa có trạng thái thanh toán'}</dd>{order.refundSummary?.cases[0] && <><dt className="mt-2 text-xs text-secondary-text">Hoàn tiền</dt><dd className="mt-1 text-sm text-ink">{refundStatusText(order.refundSummary.cases[0].status, order.demoOnly || order.refundSummary.cases[0].demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR')}</dd></>}</div>
              <div className="col-span-2"><dt className="text-xs text-secondary-text">Tổng tiền</dt><dd className="mt-1 font-semibold text-ink">{formatVnd(order.totalVnd)}</dd></div>
            </dl>
             <div className="mt-3 border-t border-line pt-3"><Button asChild variant="outline" className="min-h-11 w-full"><Link to={`/orders/${encodeURIComponent(order.id)}${location.search}`}>Xem đơn hàng</Link></Button></div>
          </li>)}</ul>
          <ListPagination page={result.page} pageSize={result.limit} totalItems={result.totalItems} label="đơn hàng" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />
        </>
      )}
      {!loading && !error && result?.orders.length === 0 && <ListPagination page={result.page} pageSize={result.limit} totalItems={result.totalItems} label="đơn hàng" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />}
    </div>
  );
}
