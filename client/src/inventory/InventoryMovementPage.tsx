import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { History } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  getAdminInventoryMovements,
  getStaffInventoryMovements,
  type InventoryMovementItem,
  type InventoryMovementKind,
} from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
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
import { formatDateTime } from '../lib/format';
import i18n from '../i18n';

const kinds: InventoryMovementKind[] = [
  'OPENING_BALANCE',
  'RECEIPT',
  'ISSUE',
  'ADJUSTMENT',
  'REVERSAL',
  'RESERVATION',
  'RESERVATION_RELEASE',
];

function displayDate(value: string): string {
  return formatDateTime(value);
}

function movementDelta(item: InventoryMovementItem): string {
  const reservation = item.kind === 'RESERVATION' || item.kind === 'RESERVATION_RELEASE';
  const value = reservation ? item.deltaReserved : item.deltaOnHand;
  const signedValue = `${value.startsWith('-') ? '' : '+'}${value}`;
  return reservation ? i18n.t('inventory:movement.reservedDelta', { value: signedValue }) : signedValue;
}

export default function InventoryMovementPage() {
  const { t } = useTranslation('inventory');
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [searchParams, setSearchParams] = useSearchParams();
  const sku = searchParams.get('sku') ?? '';
  const kindParam = searchParams.get('kind') ?? 'all';
  const kindValue = [
    'OPENING_BALANCE',
    'RECEIPT',
    'ISSUE',
    'ADJUSTMENT',
    'REVERSAL',
    'RESERVATION',
    'RESERVATION_RELEASE',
  ].includes(kindParam)
    ? kindParam
    : 'all';
  const kind = kindValue === 'all' ? undefined : (kindValue as InventoryMovementKind);
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const requestedSize = isAdmin ? readAdminPageSize(searchParams.get('limit')) : undefined;
  const [filterDraft, setFilterDraft] = useListFilterDraft({ sku, kind: kindValue, from, to });
  const [items, setItems] = useState<InventoryMovementItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const loadMovements = useCallback(
    async (isCurrent: () => boolean) => {
      setLoading(true);
      setError('');
      try {
        const query = {
          sku: sku || undefined,
          kind,
          from: from || undefined,
          to: to || undefined,
          page,
          limit: requestedSize,
        };
        const result = isAdmin
          ? await getAdminInventoryMovements(query)
          : await getStaffInventoryMovements(query);
        if (!isCurrent()) return;
        setItems(result.items);
        setTotalItems(result.totalItems);
        setPageSize(result.pageSize);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      } catch (caught) {
        if (!isCurrent()) return;
        setItems([]);
        setTotalItems(0);
        setError(caught instanceof AuthApiError ? caught.message : i18n.t('inventory:movement.loadFallback'));
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [sku, kind, from, to, isAdmin, page, requestedSize, setSearchParams],
  );

  useEffect(() => {
    let current = true;
    void loadMovements(() => current);
    return () => {
      current = false;
    };
  }, [loadMovements, reloadKey]);

  const clearFilters = () => {
    setFilterDraft({ sku: '', kind: 'all', from: '', to: '' });
    if (!sku && kindValue === 'all' && !from && !to && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { sku: undefined, kind: undefined, from: undefined, to: undefined });
  };

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = { ...filterDraft, sku: filterDraft.sku.trim() };
    setFilterDraft(next);
    if (
      next.sku === sku &&
      next.kind === kindValue &&
      next.from === from &&
      next.to === to &&
      page === 1 &&
      !searchParams.has('page')
    )
      return;
    patchListQuery(setSearchParams, {
      sku: next.sku || undefined,
      kind: next.kind === 'all' ? undefined : next.kind,
      from: next.from || undefined,
      to: next.to || undefined,
    });
  };

  return (
    <section aria-labelledby="inventory-movement-heading" className="min-w-0">
      <header className={isAdmin ? undefined : 'border-b border-border pb-5'}>
        <SectionHeading
          level="h1"
          icon={<History className="size-4" />}
          titleId="inventory-movement-heading"
          title={t('movement.title')}
          description={t('movement.description')}
          className="mb-0"
        />
      </header>

      <ListSearchForm
        id="movement-sku"
        label={t('movement.search')}
        value={filterDraft.sku}
        onChange={(sku) => setFilterDraft((current) => ({ ...current, sku }))}
        placeholder={t('movement.searchPlaceholder')}
        onSubmit={applyFilters}
        onClear={clearFilters}
        clearDisabled={
          !filterDraft.sku &&
          filterDraft.kind === 'all' &&
          !filterDraft.from &&
          !filterDraft.to &&
          !sku &&
          kindValue === 'all' &&
          !from &&
          !to
        }
        className="mt-6 border border-border bg-surface p-4 sm:p-5"
        fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(17rem,1.2fr)_minmax(12rem,.5fr)_minmax(10rem,.4fr)_minmax(10rem,.4fr)]"
      >
        <div className="grid gap-2">
          <label htmlFor="movement-kind" className="text-sm font-medium text-ink">
            {t('movement.kind')}
          </label>
          <Select
            value={filterDraft.kind}
            onValueChange={(kind) => setFilterDraft((current) => ({ ...current, kind }))}
          >
            <SelectTrigger id="movement-kind" className="w-full min-w-0">
              <SelectValue className="min-w-0 truncate" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('movement.all')}</SelectItem>
              {kinds.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {t(`movement.kinds.${kind}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <FormField id="movement-from" label={t('movement.from')}>
          <Input
            id="movement-from"
            type="date"
            value={filterDraft.from}
            onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))}
          />
        </FormField>
        <FormField id="movement-to" label={t('movement.to')}>
          <Input
            id="movement-to"
            type="date"
            value={filterDraft.to}
            onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))}
          />
        </FormField>
      </ListSearchForm>

      <div className={isAdmin ? 'mt-5 min-w-0 border border-border bg-surface p-4 sm:p-6' : 'mt-5'}>
        {!isAdmin && loading && (
          <>
            <LoadingStatus>{t('movement.loading')}</LoadingStatus>
            <p
              role="status"
              className="border border-border bg-surface px-4 py-6 text-sm text-secondary-text"
            >
              {t('movement.loading')}
            </p>
          </>
        )}
        {!isAdmin && !loading && error && (
          <FormMessage
            title={t('movement.loadError')}
            message={error}
            action={
              <Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
                {t('movement.retry')}
              </Button>
            }
          />
        )}
        {!isAdmin && !loading && !error && items.length === 0 && (
          <div className="border border-border bg-surface px-4 py-8 text-center sm:px-6">
            <p className="font-semibold text-ink">
              {t(sku || kind || from || to ? 'movement.notFound' : 'movement.empty')}
            </p>
            <p className="mt-2 text-sm leading-6 text-secondary-text">{t('movement.emptyHint')}</p>
          </div>
        )}
        {(isAdmin || (!loading && !error && items.length > 0)) && (
          <>
            <div
              className={
                isAdmin
                  ? 'w-full overflow-x-auto border border-border bg-surface'
                  : 'hidden overflow-x-auto border border-border bg-surface lg:block'
              }
            >
              <table className="w-full min-w-[62rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-xs font-semibold text-secondary-text">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      SKU
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t('movement.change')}
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      {t('movement.stockAfter')}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t('movement.actor')}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t('movement.time')}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t('movement.source')}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t('movement.reason')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="p-4">
                        <LoadingStatus>{t('movement.loading')}</LoadingStatus>
                      </td>
                    </tr>
                  ) : error ? (
                    <tr>
                      <td colSpan={7} className="p-4">
                        <FormMessage
                          title={t('movement.loadError')}
                          message={error}
                          action={
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setReloadKey((key) => key + 1)}
                            >
                              {t('movement.retry')}
                            </Button>
                          }
                        />
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-4 text-secondary-text">
                        {t(sku || kind || from || to ? 'movement.notFound' : 'movement.empty')}
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => (
                      <tr key={item.id}>
                        <th scope="row" className="px-4 py-4 font-semibold text-ink">
                          {item.sku}
                        </th>
                        <td className="px-4 py-4">
                          <span className="block">{t(`movement.kinds.${item.kind}`)}</span>
                          <span className="text-secondary-text">{movementDelta(item)}</span>
                        </td>
                        <td className="px-4 py-4 text-right tabular-nums">
                          {item.onHandAfter}{' '}
                          <span className="text-xs text-secondary-text">
                            {t('movement.reservedAfter', { value: item.reservedAfter })}
                          </span>
                        </td>
                        <td className="px-4 py-4">{item.actor.displayName}</td>
                        <td className="px-4 py-4">{displayDate(item.createdAt)}</td>
                        <td className="px-4 py-4 text-xs text-secondary-text">{item.voucherId}</td>
                        <td className="max-w-64 px-4 py-4 text-sm text-secondary-text">
                          {item.reason || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {!isAdmin && (
              <ul className="divide-y divide-border border border-border bg-surface lg:hidden">
                {items.map((item) => (
                  <li key={item.id} className="grid gap-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink">{item.sku}</p>
                        <p className="mt-1 text-sm text-secondary-text">{t(`movement.kinds.${item.kind}`)}</p>
                      </div>
                      <span className="font-semibold tabular-nums text-ink">{movementDelta(item)}</span>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <div>
                        <dt className="text-xs text-secondary-text">{t('movement.stockAfter')}</dt>
                        <dd className="mt-0.5 tabular-nums">{item.onHandAfter}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">{t('movement.held')}</dt>
                        <dd className="mt-0.5 tabular-nums">{item.reservedAfter}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">{t('movement.actor')}</dt>
                        <dd className="mt-0.5">{item.actor.displayName}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">{t('movement.time')}</dt>
                        <dd className="mt-0.5">{displayDate(item.createdAt)}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-xs text-secondary-text">{t('movement.source')}</dt>
                        <dd className="mt-0.5 break-all text-xs">{item.voucherId}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-xs text-secondary-text">{t('movement.reason')}</dt>
                        <dd className="mt-0.5 break-words">{item.reason || '—'}</dd>
                      </div>
                    </dl>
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
            label={t('movement.pagination')}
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
