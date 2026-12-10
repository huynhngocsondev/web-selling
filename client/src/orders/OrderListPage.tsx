import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ArrowLeft, ClipboardList } from 'lucide-react';
import { useTranslation } from 'react-i18next';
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
import { formatDate, formatDateTime, formatVnd } from '../lib/format';
import i18n from '../i18n';

const validOrderStatuses = new Set<OrderStatus>([
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPING',
  'COMPLETED',
  'CANCELLED',
]);

export default function OrderListPage() {
  const { t } = useTranslation('order');
  const refundStatusText = (
    status: NonNullable<OrderListResponse['orders'][number]['refundSummary']>['cases'][number]['status'],
    demoOnly = false,
  ) => {
    const label = t(`list.refundStatus.${status}`);
    return demoOnly ? `${label} · ${t('list.demoSuffix')}` : label;
  };
  const paymentStatusText = (
    status: NonNullable<NonNullable<OrderListResponse['orders'][number]['paymentSummary']>['status']>,
  ) => t(`list.paymentStatus.${status}`);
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
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q: query, status: statusValue, from, to });
  const [result, setResult] = useState<OrderListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void getCustomerOrders({
      page,
      limit: 10,
      status,
      q: query || undefined,
      from: from || undefined,
      to: to || undefined,
    })
      .then((response) => {
        if (!current) return;
        setResult(response);
        if (response.page !== page) patchListQuery(setSearchParams, { page: response.page }, null);
      })
      .catch((reason: unknown) => {
        if (current)
          setError(reason instanceof AuthApiError ? reason.message : i18n.t('order:list.loadFallback'));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [page, status, query, from, to, reloadKey, setSearchParams]);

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
    <div className="mx-auto w-full max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <SectionHeading
        icon={<ClipboardList className="size-4" />}
        title={t('list.title')}
        titleId="orders-heading"
        description={t('list.description')}
        level="h1"
      />
      <Link
        to="/account"
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t('list.backAccount')}
      </Link>
      <ListSearchForm
        id="customer-order-search"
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
        className="mb-5 border border-line bg-surface p-4"
        fieldsClassName="sm:grid-cols-2 lg:grid-cols-4"
      >
        <FormField id="customer-order-status" label={t('list.statusFilter')}>
          <Select
            value={filterDraft.status}
            onValueChange={(status) => setFilterDraft((current) => ({ ...current, status }))}
          >
            <SelectTrigger id="customer-order-status" className="w-full">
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
        <FormField id="customer-order-from" label={t('list.fromDate')}>
          <Input
            id="customer-order-from"
            type="date"
            value={filterDraft.from}
            onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))}
          />
        </FormField>
        <FormField id="customer-order-to" label={t('list.toDate')}>
          <Input
            id="customer-order-to"
            type="date"
            value={filterDraft.to}
            onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))}
          />
        </FormField>
      </ListSearchForm>
      {error && (
        <FormMessage
          title={t('list.loadError')}
          message={error}
          action={
            <Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
              {t('list.retry')}
            </Button>
          }
        />
      )}
      {loading && (
        <div className="border-y border-line py-8">
          <LoadingStatus>{t('list.loading')}</LoadingStatus>
        </div>
      )}
      {!loading && !error && result?.orders.length === 0 && !query && !status && !from && !to && (
        <div className="border-y border-line py-10">
          <h2 className="text-lg font-semibold text-ink">{t('list.empty')}</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-secondary-text">{t('list.emptyDescription')}</p>
          <Button asChild variant="outline" className="mt-5">
            <Link to="/products">{t('list.browseProducts')}</Link>
          </Button>
        </div>
      )}
      {!loading && !error && result?.orders.length === 0 && (query || status || from || to) && (
        <div className="border-y border-line py-8">
          <p className="font-semibold text-ink">{t('list.noMatch')}</p>
        </div>
      )}
      {!loading && !error && result && result.orders.length > 0 && (
        <>
          <div className="hidden overflow-x-auto border border-line bg-surface p-4 sm:p-6 md:block">
            <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
              <thead className="bg-surface-muted text-secondary-text">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t('list.code')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t('list.created')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t('list.status')}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t('list.total')}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    {t('list.detail')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.orders.map((order) => (
                  <tr key={order.id}>
                    <td className="px-4 py-4 font-semibold text-ink">
                      {order.orderCode}
                      {order.demoOnly && (
                        <span className="mt-1 block text-xs font-medium text-secondary-text">
                          {t('list.demo')}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-secondary-text">{formatDateTime(order.createdAt)}</td>
                    <td className="px-4 py-4">
                      <AdminStatusBadge tone={orderStatusTone(order.status)}>
                        {orderStatusLabel(order.status)}
                      </AdminStatusBadge>
                      <span className="mt-1 block text-xs text-secondary-text">
                        {order.paymentSummary
                          ? paymentStatusText(order.paymentSummary.status)
                          : t('list.paymentUnavailable')}
                      </span>
                      {order.refundSummary?.cases[0] && (
                        <span className="mt-1 block text-xs text-secondary-text">
                          {refundStatusText(
                            order.refundSummary.cases[0].status,
                            order.demoOnly ||
                              order.refundSummary.cases[0].demoOnly ||
                              order.simulationProviderId === 'LOCAL_SIMULATOR',
                          )}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 font-medium tabular-nums text-ink">
                      {formatVnd(order.totalVnd)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button asChild variant="outline" className="min-h-11">
                        <Link to={`/orders/${encodeURIComponent(order.id)}${location.search}`}>
                          {t('list.view')}
                        </Link>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-3 p-0 md:hidden">
            {result.orders.map((order) => (
              <li key={order.id} className="list-none border border-line bg-surface p-4">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <div className="col-span-2">
                    <dt className="text-xs text-secondary-text">{t('list.code')}</dt>
                    <dd className="mt-1 break-all font-semibold text-ink">{order.orderCode}</dd>
                    {order.demoOnly && (
                      <dd className="mt-1 text-xs font-medium text-secondary-text">{t('list.demo')}</dd>
                    )}
                  </div>
                  <div>
                    <dt className="text-xs text-secondary-text">{t('list.created')}</dt>
                    <dd className="mt-1 text-sm text-ink">{formatDate(order.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-secondary-text">{t('list.statusFilter')}</dt>
                    <dd className="mt-1 text-sm text-ink">{orderStatusLabel(order.status)}</dd>
                    <dt className="mt-2 text-xs text-secondary-text">{t('list.payment')}</dt>
                    <dd className="mt-1 text-sm text-ink">
                      {order.paymentSummary
                        ? paymentStatusText(order.paymentSummary.status)
                        : t('list.paymentUnavailable')}
                    </dd>
                    {order.refundSummary?.cases[0] && (
                      <>
                        <dt className="mt-2 text-xs text-secondary-text">{t('list.refund')}</dt>
                        <dd className="mt-1 text-sm text-ink">
                          {refundStatusText(
                            order.refundSummary.cases[0].status,
                            order.demoOnly ||
                              order.refundSummary.cases[0].demoOnly ||
                              order.simulationProviderId === 'LOCAL_SIMULATOR',
                          )}
                        </dd>
                      </>
                    )}
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-secondary-text">{t('list.total')}</dt>
                    <dd className="mt-1 font-semibold text-ink">{formatVnd(order.totalVnd)}</dd>
                  </div>
                </dl>
                <div className="mt-3 border-t border-line pt-3">
                  <Button asChild variant="outline" className="min-h-11 w-full">
                    <Link to={`/orders/${encodeURIComponent(order.id)}${location.search}`}>
                      {t('list.view')}
                    </Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <ListPagination
            page={result.page}
            pageSize={result.limit}
            totalItems={result.totalItems}
            label={t('list.pagination')}
            onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
          />
        </>
      )}
      {!loading && !error && result?.orders.length === 0 && (
        <ListPagination
          page={result.page}
          pageSize={result.limit}
          totalItems={result.totalItems}
          label={t('list.pagination')}
          onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
        />
      )}
    </div>
  );
}
