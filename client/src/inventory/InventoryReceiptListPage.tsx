import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  getInventoryReceipts,
  type InventoryReceiptVoucher,
  type InventoryVoucherStatus,
} from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import AdminTableActions from '../components/AdminTableActions';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import useListFilterDraft from '../lib/useListFilterDraft';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../lib/list-query';
import { formatDate } from '../lib/format';
import i18n from '../i18n';

export default function InventoryReceiptListPage() {
  const { t } = useTranslation('inventory');
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const scope = isAdmin ? 'admin' : 'staff';
  const basePath = `/${scope}/inventory/receipts`;
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const statusValue = searchParams.get('status') ?? 'all';
  const status = ['DRAFT', 'POSTED', 'CANCELLED'].includes(statusValue)
    ? (statusValue as InventoryVoucherStatus)
    : 'all';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const requestedSize = isAdmin ? readAdminPageSize(searchParams.get('limit')) : undefined;
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q: query, status, from, to });
  const [vouchers, setVouchers] = useState<InventoryReceiptVoucher[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const loadReceipts = useCallback(
    async (isCurrent: () => boolean) => {
      setLoading(true);
      setError('');
      try {
        const result = await getInventoryReceipts(scope, {
          q: query || undefined,
          status: status === 'all' ? undefined : status,
          from: from || undefined,
          to: to || undefined,
          page,
          limit: requestedSize,
        });
        if (!isCurrent()) return;
        setVouchers(result.items);
        setTotalItems(result.totalItems);
        setPageSize(result.pageSize);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      } catch (caught) {
        if (!isCurrent()) return;
        setVouchers([]);
        setTotalItems(0);
        setError(caught instanceof AuthApiError ? caught.message : i18n.t('inventory:receipts.loadFallback'));
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [page, query, from, to, scope, status, requestedSize, setSearchParams],
  );

  useEffect(() => {
    let current = true;
    void loadReceipts(() => current);
    return () => {
      current = false;
    };
  }, [loadReceipts, reloadKey]);

  const clearFilters = () => {
    setFilterDraft({ q: '', status: 'all', from: '', to: '' });
    if (!query && status === 'all' && !from && !to && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: undefined, status: undefined, from: undefined, to: undefined });
  };

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (
      next.q === query &&
      next.status === status &&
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

  function openVoucher(voucher: InventoryReceiptVoucher): string {
    return `${basePath}/${encodeURIComponent(voucher.id)}${location.search}`;
  }

  return (
    <section aria-labelledby="inventory-receipts-heading" className="min-w-0">
      <header
        className={`flex flex-wrap items-start justify-between gap-4${isAdmin ? '' : ' border-b border-border pb-5'}`}
      >
        <SectionHeading
          level="h1"
          icon={<ClipboardList className="size-4" />}
          titleId="inventory-receipts-heading"
          title={t('receipts.title')}
          description={t('receipts.description')}
          className="mb-0"
        />
        <Link
          to={`${basePath}/new${location.search}`}
          className="inline-flex min-h-11 items-center gap-2 border border-forest bg-primary px-3 text-sm font-medium text-primary-foreground underline underline-offset-4 hover:bg-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Plus aria-hidden="true" className="size-4" />
          {t('receipts.create')}
        </Link>
      </header>

      <ListSearchForm
        id="receipt-search"
        label={t('voucherList.search')}
        value={filterDraft.q}
        onChange={(q) => setFilterDraft((current) => ({ ...current, q }))}
        placeholder={t('voucherList.searchPlaceholder')}
        onSubmit={applyFilters}
        onClear={clearFilters}
        clearDisabled={
          !filterDraft.q &&
          filterDraft.status === 'all' &&
          !filterDraft.from &&
          !filterDraft.to &&
          !query &&
          status === 'all' &&
          !from &&
          !to
        }
        className="mt-6 border border-border bg-surface p-4 sm:p-5"
        fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_minmax(10rem,.5fr)_minmax(10rem,.45fr)_minmax(10rem,.45fr)]"
      >
        <div className="grid gap-2">
          <label htmlFor="receipt-status" className="text-sm font-medium text-ink">
            {t('voucherList.statusLabel')}
          </label>
          <Select
            value={filterDraft.status}
            onValueChange={(status) => setFilterDraft((current) => ({ ...current, status }))}
          >
            <SelectTrigger id="receipt-status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('voucherList.all')}</SelectItem>
              <SelectItem value="DRAFT">{t('voucherList.status.DRAFT')}</SelectItem>
              <SelectItem value="POSTED">{t('voucherList.status.POSTED')}</SelectItem>
              {isAdmin && <SelectItem value="CANCELLED">{t('voucherList.status.CANCELLED')}</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        <FormField id="receipt-from" label={t('receipts.from')}>
          <Input
            id="receipt-from"
            type="date"
            value={filterDraft.from}
            onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))}
          />
        </FormField>
        <FormField id="receipt-to" label={t('receipts.to')}>
          <Input
            id="receipt-to"
            type="date"
            value={filterDraft.to}
            onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))}
          />
        </FormField>
      </ListSearchForm>

      <div className={isAdmin ? 'mt-5 min-w-0 border border-border bg-surface p-4 sm:p-6' : 'mt-5'}>
        {!isAdmin && loading && (
          <>
            <LoadingStatus>{t('receipts.loading')}</LoadingStatus>
            <p
              role="status"
              className="border border-border bg-surface px-4 py-6 text-sm text-secondary-text"
            >
              {t('receipts.loading')}
            </p>
          </>
        )}
        {!isAdmin && !loading && error && (
          <FormMessage
            title={t('receipts.loadError')}
            message={error}
            action={
              <Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
                {t('voucherList.retry')}
              </Button>
            }
          />
        )}
        {!isAdmin && !loading && !error && vouchers.length === 0 && (
          <div className="border border-border bg-surface px-4 py-8 text-center sm:px-6">
            <p className="font-semibold text-ink">
              {t(query || status !== 'all' || from || to ? 'receipts.notFound' : 'receipts.empty')}
            </p>
            <p className="mt-2 text-sm text-secondary-text">{t('receipts.emptyHint')}</p>
          </div>
        )}
        {(isAdmin || (!loading && !error && vouchers.length > 0)) && (
          <>
            <div
              className={
                isAdmin
                  ? 'w-full overflow-x-auto border border-border bg-surface'
                  : 'hidden overflow-x-auto border border-border bg-surface lg:block'
              }
            >
              <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-xs font-semibold text-secondary-text">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      {t('voucherList.codeSku')}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t('voucherList.statusLabel')}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t('receipts.date')}
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      {t('voucherList.lines')}
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      {t('voucherList.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="p-4">
                        <LoadingStatus>{t('receipts.loading')}</LoadingStatus>
                      </td>
                    </tr>
                  ) : error ? (
                    <tr>
                      <td colSpan={5} className="p-4">
                        <FormMessage
                          title={t('receipts.loadError')}
                          message={error}
                          action={
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setReloadKey((key) => key + 1)}
                            >
                              {t('voucherList.retry')}
                            </Button>
                          }
                        />
                      </td>
                    </tr>
                  ) : vouchers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-4 text-secondary-text">
                        {t(query || status !== 'all' || from || to ? 'receipts.notFound' : 'receipts.empty')}
                      </td>
                    </tr>
                  ) : (
                    vouchers.map((voucher) => (
                      <tr key={voucher.id}>
                        <th scope="row" className="px-4 py-4 font-semibold text-ink">
                          <span className="block">{voucher.receiptCode}</span>
                          <span className="mt-1 block font-normal text-secondary-text">
                            {voucher.lines.map((line) => line.skuSnapshot).join(', ')}
                          </span>
                        </th>
                        <td className="px-4 py-4">
                          <span className="inline-flex min-h-8 items-center border border-line px-2.5 text-xs font-medium text-ink">
                            {t(`voucherList.status.${voucher.status}`)}
                          </span>
                        </td>
                        <td className="px-4 py-4">{formatDate(voucher.receivedAt)}</td>
                        <td className="px-4 py-4 text-right tabular-nums">{voucher.lines.length}</td>
                        <td className="px-4 py-4 text-right">
                          <AdminTableActions
                            recordLabel={t('receipts.record', { code: voucher.receiptCode })}
                            primary={
                              <Button asChild variant="outline">
                                <Link to={openVoucher(voucher)}>{t('voucherList.open')}</Link>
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
            {!isAdmin && (
              <ul className="divide-y divide-border border border-border bg-surface lg:hidden">
                {vouchers.map((voucher) => (
                  <li key={voucher.id} className="grid gap-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-ink">{voucher.receiptCode}</p>
                        <p className="mt-1 text-sm text-secondary-text">{formatDate(voucher.receivedAt)}</p>
                      </div>
                      <span className="inline-flex min-h-8 items-center border border-line px-2.5 text-xs font-medium text-ink">
                        {t(`voucherList.status.${voucher.status}`)}
                      </span>
                    </div>
                    <dl className="grid gap-2 text-sm">
                      <div>
                        <dt className="text-xs text-secondary-text">SKU</dt>
                        <dd className="mt-0.5 break-words">
                          {voucher.lines.map((line) => line.skuSnapshot).join(', ')}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">{t('voucherList.lines')}</dt>
                        <dd className="mt-0.5">{voucher.lines.length}</dd>
                      </div>
                    </dl>
                    <AdminTableActions
                      recordLabel={t('receipts.record', { code: voucher.receiptCode })}
                      primary={
                        <Button asChild variant="outline">
                          <Link to={openVoucher(voucher)}>{t('voucherList.open')}</Link>
                        </Button>
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {!loading && !error && (
          <ListPagination
            page={page}
            pageSize={pageSize}
            totalItems={totalItems}
            label={t('receipts.pagination')}
            alwaysShowControls={isAdmin}
            pageSizeOptions={isAdmin ? ADMIN_PAGE_SIZE_OPTIONS : undefined}
            onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit })}
            onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
          />
        )}
      </div>
    </section>
  );
}
