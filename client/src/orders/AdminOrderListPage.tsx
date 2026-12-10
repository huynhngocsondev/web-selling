import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ClipboardList } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AuthApiError, getAdminOrders, type OrderListResponse, type OrderStatus } from '../api';
import AdminStatusBadge from '../components/AdminStatusBadge';
import FormMessage from '../components/FormMessage';
import AdminTableActions from '../components/AdminTableActions';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import FormField from '../components/FormField';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../lib/list-query';
import useListFilterDraft from '../lib/useListFilterDraft';
import {
  formatTimestamp,
  formatVnd,
  isDemoFinancialFixture,
  orderStatusLabel,
  orderStatusTone,
  paymentStatusLabel,
  paymentStatusTone,
} from '../payments/admin-financial-utils';
import i18n from '../i18n';

const validOrderStatuses = new Set<OrderStatus>([
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPING',
  'COMPLETED',
  'CANCELLED',
]);

export default function AdminOrderListPage() {
  const { t } = useTranslation('order');
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const query = searchParams.get('q') ?? '';
  const statusQuery = searchParams.get('status') ?? 'all';
  const statusValue =
    statusQuery === 'all' || validOrderStatuses.has(statusQuery as OrderStatus) ? statusQuery : 'all';
  const status = statusValue === 'all' ? undefined : (statusValue as OrderStatus);
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const pageSize = readAdminPageSize(searchParams.get('limit'));
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q: query, status: statusValue, from, to });
  const [data, setData] = useState<OrderListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void getAdminOrders({
      page,
      limit: pageSize,
      q: query || undefined,
      status,
      from: from || undefined,
      to: to || undefined,
    })
      .then((result) => {
        if (!current) return;
        setData(result);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      })
      .catch((reason: unknown) => {
        if (current) {
          setData(null);
          setError(reason instanceof AuthApiError ? reason.message : i18n.t('order:adminList.loadFallback'));
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [page, pageSize, query, status, from, to, reloadKey, setSearchParams]);

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (
      next.q === query &&
      next.status === statusValue &&
      next.from === from &&
      next.to === to &&
      page === 1 &&
      !searchParams.has('page')
    )
      return;
    patchListQuery(setSearchParams, {
      q: next.q || undefined,
      status: next.status === 'all' ? undefined : next.status,
      from: next.from || undefined,
      to: next.to || undefined,
    });
  };
  const clearFilters = () => {
    setFilterDraft({ q: '', status: 'all', from: '', to: '' });
    if (!query && statusValue === 'all' && !from && !to && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: undefined, status: undefined, from: undefined, to: undefined });
  };

  return (
    <div className="grid gap-6">
      <SectionHeading
        icon={<ClipboardList className="size-4" />}
        title={t('adminList.title')}
        titleId="admin-orders-heading"
        description={t('adminList.description')}
        level="h1"
      />
      <ListSearchForm
        id="admin-order-search"
        label={t('list.searchLabel')}
        value={filterDraft.q}
        maxLength={80}
        onChange={(q) => setFilterDraft((current) => ({ ...current, q }))}
        placeholder={t('list.searchPlaceholder')}
        onSubmit={applyFilters}
        onClear={clearFilters}
        clearDisabled={
          !filterDraft.q &&
          filterDraft.status === 'all' &&
          !filterDraft.from &&
          !filterDraft.to &&
          !query &&
          statusValue === 'all' &&
          !from &&
          !to
        }
        className="border border-line bg-surface p-4"
        fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_minmax(11rem,.5fr)_minmax(11rem,.5fr)_minmax(11rem,.5fr)]"
      >
        <FormField id="admin-order-status" label={t('list.statusFilter')}>
          <Select
            value={filterDraft.status}
            onValueChange={(value) => setFilterDraft((current) => ({ ...current, status: value }))}
          >
            <SelectTrigger id="admin-order-status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('list.all')}</SelectItem>
              {Array.from(validOrderStatuses).map((code) => (
                <SelectItem key={code} value={code}>
                  {orderStatusLabel(code)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField id="admin-order-from" label={t('list.fromDate')}>
          <Input
            id="admin-order-from"
            type="date"
            value={filterDraft.from}
            onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))}
          />
        </FormField>
        <FormField id="admin-order-to" label={t('list.toDate')}>
          <Input
            id="admin-order-to"
            type="date"
            value={filterDraft.to}
            onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))}
          />
        </FormField>
      </ListSearchForm>
      <div className="min-w-0 border border-line bg-surface p-4 sm:p-6">
        <div className="w-full overflow-x-auto border-y border-line">
          <table className="w-full min-w-[58rem] table-fixed border-collapse text-left text-sm">
            <thead className="bg-surface-muted text-secondary-text">
              <tr>
                <th scope="col" className="w-[21%] px-1.5 py-3 font-medium">
                  {t('list.code')}
                </th>
                <th scope="col" className="w-[17%] px-1.5 py-3 font-medium">
                  {t('adminList.recipient')}
                </th>
                <th scope="col" className="w-[12%] px-1.5 py-3 font-medium">
                  {t('list.total')}
                </th>
                <th scope="col" className="w-[13%] px-1.5 py-3 font-medium">
                  {t('list.created')}
                </th>
                <th scope="col" className="w-[13%] px-1.5 py-3 font-medium">
                  {t('list.statusFilter')}
                </th>
                <th scope="col" className="w-[15%] px-1.5 py-3 font-medium">
                  {t('adminList.paymentStatus')}
                </th>
                <th scope="col" className="w-[9%] px-1.5 py-3 text-right font-medium">
                  {t('adminList.actions')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-4">
                    <LoadingStatus>{t('list.loading')}</LoadingStatus>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={7} className="p-4">
                    <FormMessage
                      title={t('list.loadError')}
                      message={error}
                      action={
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setReloadKey((value) => value + 1)}
                        >
                          {t('list.retry')}
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : data?.orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-4 text-secondary-text">
                    {query || status || from || to ? t('list.noMatch') : t('adminList.none')}
                  </td>
                </tr>
              ) : (
                data?.orders.map((order) => (
                  <tr key={order.id}>
                    <td className="break-all px-1.5 py-4 font-semibold text-ink">
                      {order.orderCode}
                      {isDemoFinancialFixture(
                        order.demoOnly || order.paymentSummary?.demoOnly,
                        order.paymentSummary?.method,
                        order.paymentSummary?.providerId,
                      ) && (
                        <span className="mt-1 block">
                          <AdminStatusBadge>{t('list.demo')}</AdminStatusBadge>
                        </span>
                      )}
                    </td>
                    <td className="px-1.5 py-4 text-ink">{order.shippingAddress.recipientName}</td>
                    <td className="px-1.5 py-4 font-medium tabular-nums text-ink">
                      {formatVnd(order.totalVnd)}
                    </td>
                    <td className="px-1.5 py-4 text-xs text-ink">{formatTimestamp(order.createdAt)}</td>
                    <td className="px-1.5 py-4">
                      <AdminStatusBadge tone={orderStatusTone(order.status)}>
                        {orderStatusLabel(order.status)}
                      </AdminStatusBadge>
                    </td>
                    <td className="px-1.5 py-4">
                      {order.paymentSummary ? (
                        <AdminStatusBadge tone={paymentStatusTone(order.paymentSummary.status)}>
                          {paymentStatusLabel(order.paymentSummary.status)}
                        </AdminStatusBadge>
                      ) : (
                        <AdminStatusBadge>{t('adminList.noPayment')}</AdminStatusBadge>
                      )}
                    </td>
                    <td className="px-1.5 py-3 text-right">
                      <AdminTableActions
                        recordLabel={t('adminList.record', { code: order.orderCode })}
                        primary={
                          <Button asChild variant="outline">
                            <Link to={`/admin/orders/${encodeURIComponent(order.id)}${location.search}`}>
                              {t('adminList.details')}
                            </Link>
                          </Button>
                        }
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {!loading && !error && data && (
          <ListPagination
            page={data.page}
            pageSize={data.limit}
            totalItems={data.totalItems}
            label={t('adminList.pagination')}
            alwaysShowControls
            pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
            onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit }, 'page')}
            onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
          />
        )}
      </div>
    </div>
  );
}
