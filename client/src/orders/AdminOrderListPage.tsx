import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ClipboardList } from 'lucide-react';
import { AuthApiError, getAdminOrders, type OrderListResponse, type OrderStatus } from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import FormField from '../components/FormField';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { patchListQuery, readPositivePage } from '../lib/list-query';
import useListFilterDraft from '../lib/useListFilterDraft';

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

function statusText(status: OrderStatus): string {
  return ({ PENDING_PAYMENT: 'Chờ thanh toán', CONFIRMED: 'Đã xác nhận', PROCESSING: 'Đang chuẩn bị', SHIPPING: 'Đang giao', COMPLETED: 'Đã hoàn tất', CANCELLED: 'Đã hủy' } satisfies Record<OrderStatus, string>)[status];
}

const validOrderStatuses = new Set<OrderStatus>(['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING', 'SHIPPING', 'COMPLETED', 'CANCELLED']);

export default function AdminOrderListPage() {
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
  const [data, setData] = useState<OrderListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void getAdminOrders({ page, limit: 20, q: query || undefined, status, from: from || undefined, to: to || undefined })
      .then((result) => {
        if (!current) return;
        setData(result);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      })
      .catch((reason: unknown) => { if (current) { setData(null); setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được đơn hàng.'); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page, query, status, from, to, reloadKey, setSearchParams]);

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
    <div className="grid gap-6">
      <SectionHeading icon={<ClipboardList className="size-4" />} title="Quản lý đơn hàng" titleId="admin-orders-heading" description="Xem trạng thái và chi tiết các đơn hàng." level="h1" />
      <ListSearchForm id="admin-order-search" label="Tìm theo mã đơn" value={filterDraft.q} maxLength={80} onChange={(q) => setFilterDraft((current) => ({ ...current, q }))} placeholder="Nhập mã đơn" onSubmit={applyFilters} onClear={clearFilters} clearDisabled={!filterDraft.q && filterDraft.status === 'all' && !filterDraft.from && !filterDraft.to && !query && statusValue === 'all' && !from && !to} className="border border-line bg-surface p-4" fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_minmax(11rem,.5fr)_minmax(11rem,.5fr)_minmax(11rem,.5fr)]">
        <FormField id="admin-order-status" label="Trạng thái đơn"><Select value={filterDraft.status} onValueChange={(status) => setFilterDraft((current) => ({ ...current, status }))}><SelectTrigger id="admin-order-status" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="PENDING_PAYMENT">Chờ thanh toán</SelectItem><SelectItem value="CONFIRMED">Đã xác nhận</SelectItem><SelectItem value="PROCESSING">Đang chuẩn bị</SelectItem><SelectItem value="SHIPPING">Đang giao</SelectItem><SelectItem value="COMPLETED">Đã hoàn tất</SelectItem><SelectItem value="CANCELLED">Đã hủy</SelectItem></SelectContent></Select></FormField>
        <FormField id="admin-order-from" label="Tạo từ ngày"><Input id="admin-order-from" type="date" value={filterDraft.from} onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))} /></FormField>
        <FormField id="admin-order-to" label="Tạo đến ngày"><Input id="admin-order-to" type="date" value={filterDraft.to} onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))} /></FormField>
      </ListSearchForm>
      {error && <FormMessage title="Chưa tải được đơn hàng" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>Thử lại</Button>} />}
      {loading && <LoadingStatus>Đang tải đơn hàng…</LoadingStatus>}
      {!loading && !error && data?.orders.length === 0 && <div className="border-y border-line py-8"><p className="text-sm text-secondary-text">{query || status || from || to ? 'Không tìm thấy đơn hàng phù hợp.' : 'Chưa có đơn hàng để hiển thị.'}</p></div>}
      {!loading && !error && data && data.orders.length > 0 && <>
        <div className="hidden overflow-x-auto border-y border-line md:block"><table className="w-full min-w-[44rem] border-collapse text-left text-sm">
          <thead className="bg-surface-muted text-secondary-text"><tr><th className="px-4 py-3 font-medium">Mã đơn</th><th className="px-4 py-3 font-medium">Người nhận</th><th className="px-4 py-3 font-medium">Trạng thái</th><th className="px-4 py-3 font-medium">Tổng tiền</th><th className="px-4 py-3 text-right font-medium">Thao tác</th></tr></thead>
          <tbody className="divide-y divide-line">{data.orders.map((order) => <tr key={order.id}>
             <td className="px-4 py-4 font-semibold text-ink">{order.orderCode}</td><td className="px-4 py-4 text-ink">{order.shippingAddress.recipientName}</td><td className="px-4 py-4"><span className="inline-flex min-h-7 items-center rounded-full bg-surface-muted px-2.5 py-1 text-xs font-medium text-ink">{statusText(order.status)}</span></td><td className="px-4 py-4 font-medium text-ink">{formatVnd(order.totalVnd)}</td><td className="px-4 py-3 text-right"><Button asChild variant="outline" className="min-h-11"><Link to={`/admin/orders/${encodeURIComponent(order.id)}${location.search}`}>Mở đơn</Link></Button></td>
          </tr>)}</tbody>
        </table></div>
        <ul className="grid gap-3 p-0 md:hidden">{data.orders.map((order) => <li key={order.id} className="list-none border border-line bg-surface p-4"><dl className="grid grid-cols-2 gap-x-4 gap-y-3">
           <div className="col-span-2"><dt className="text-xs text-secondary-text">Mã đơn</dt><dd className="mt-1 font-semibold text-ink">{order.orderCode}</dd></div><div><dt className="text-xs text-secondary-text">Người nhận</dt><dd className="mt-1 text-sm text-ink">{order.shippingAddress.recipientName}</dd></div><div><dt className="text-xs text-secondary-text">Trạng thái</dt><dd className="mt-1 text-sm text-ink">{statusText(order.status)}</dd></div><div className="col-span-2"><dt className="text-xs text-secondary-text">Tổng tiền</dt><dd className="mt-1 font-medium text-ink">{formatVnd(order.totalVnd)}</dd></div>
         </dl><div className="mt-3 border-t border-line pt-3"><Button asChild variant="outline" className="min-h-11 w-full"><Link to={`/admin/orders/${encodeURIComponent(order.id)}${location.search}`}>Mở đơn</Link></Button></div></li>)}</ul>
        <ListPagination page={data.page} pageSize={data.limit} totalItems={data.totalItems} label="đơn hàng quản trị" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />
      </>}
      {!loading && !error && data?.orders.length === 0 && <ListPagination page={data.page} pageSize={data.limit} totalItems={data.totalItems} label="đơn hàng quản trị" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />}
    </div>
  );
}
