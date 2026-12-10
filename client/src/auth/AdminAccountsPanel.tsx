import { Fragment, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, UsersRound } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AuthApiError, getManagedAccounts, setManagedAccountStatus, type ManagedAccount } from '../api';
import { Button } from '../components/ui/button';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import AdminTableActions from '../components/AdminTableActions';
import FormField from '../components/FormField';
import SectionHeading from '../components/SectionHeading';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import useListFilterDraft from '../lib/useListFilterDraft';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../lib/list-query';
import i18n from '../i18n';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';

type RoleFilter = 'all' | 'CUSTOMER' | 'STAFF';
type StatusFilter = 'all' | 'true' | 'false';

export default function AdminAccountsPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t } = useTranslation('account');
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const roleValue = searchParams.get('role');
  const role: RoleFilter = roleValue === 'CUSTOMER' || roleValue === 'STAFF' ? roleValue : 'all';
  const activeValue = searchParams.get('isActive');
  const active: StatusFilter = activeValue === 'true' || activeValue === 'false' ? activeValue : 'all';
  const page = readPositivePage(searchParams.get('page'));
  const pageSize = readAdminPageSize(searchParams.get('limit'));
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q: query, role, isActive: active });
  const [data, setData] = useState<{
    accounts: ManagedAccount[];
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ManagedAccount | null>(null);
  const [error, setError] = useState('');
  const [rowError, setRowError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const confirmationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let current = true;
    setIsLoading(true);
    setError('');
    void getManagedAccounts({
      role: role === 'all' ? undefined : role,
      isActive: active === 'all' ? undefined : active === 'true',
      q: query || undefined,
      page,
      limit: pageSize,
    })
      .then((result) => {
        if (!current) return;
        setData(result);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      })
      .catch((caught: unknown) => {
        if (!current) return;
        setData(null);
        setError(
          caught instanceof AuthApiError && caught.status === 403
            ? i18n.t('account:adminAccounts.permissionError')
            : caught instanceof Error
              ? caught.message
              : i18n.t('account:adminAccounts.loadErrorFallback'),
        );
      })
      .finally(() => {
        if (current) setIsLoading(false);
      });
    return () => {
      current = false;
    };
  }, [role, active, query, page, pageSize, refreshKey, reloadKey, setSearchParams]);

  const accounts = data?.accounts ?? [];

  function applyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (
      next.q === query &&
      next.role === role &&
      next.isActive === active &&
      page === 1 &&
      !searchParams.has('page')
    )
      return;
    patchListQuery(setSearchParams, {
      q: next.q || undefined,
      role: next.role === 'all' ? undefined : next.role,
      isActive: next.isActive === 'all' ? undefined : next.isActive,
    });
  }

  function clearFilters() {
    setFilterDraft({ q: '', role: 'all', isActive: 'all' });
    if (!query && role === 'all' && active === 'all' && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: undefined, role: undefined, isActive: undefined });
  }

  async function confirmStatusChange() {
    if (!confirming) return;
    setPendingId(confirming.id);
    setRowError('');
    try {
      const updated = await setManagedAccountStatus(confirming.id, !confirming.isActive);
      toast.success({
        title: t('adminAccounts.updateSuccessTitle'),
        message: t(
          updated.isActive ? 'adminAccounts.updateSuccessActive' : 'adminAccounts.updateSuccessInactive',
          { name: updated.displayName },
        ),
      });
      setConfirming(null);
      setReloadKey((current) => current + 1);
    } catch (caught) {
      setRowError(caught instanceof Error ? caught.message : t('adminAccounts.updateErrorFallback'));
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="min-w-0" aria-labelledby="accounts-title">
      <SectionHeading
        className="mb-5"
        icon={<UsersRound size={18} />}
        titleId="accounts-title"
        title={t('adminAccounts.title')}
        description={t('adminAccounts.description')}
      />

      <ListSearchForm
        id="accounts-search"
        label={t('adminAccounts.searchLabel')}
        value={filterDraft.q}
        onChange={(q) => setFilterDraft((current) => ({ ...current, q }))}
        placeholder={t('adminAccounts.searchPlaceholder')}
        onSubmit={applyFilters}
        onClear={clearFilters}
        clearDisabled={
          !filterDraft.q &&
          filterDraft.role === 'all' &&
          filterDraft.isActive === 'all' &&
          !query &&
          role === 'all' &&
          active === 'all'
        }
        className="mb-4 border border-border bg-surface p-4"
        fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(16rem,1.3fr)_minmax(12rem,.5fr)_minmax(12rem,.5fr)]"
      >
        <FormField id="filter-role" label={t('adminAccounts.roleFilterLabel')} className="gap-1.5">
          <Select
            value={filterDraft.role}
            onValueChange={(value) =>
              setFilterDraft((current) => ({ ...current, role: value as RoleFilter }))
            }
          >
            <SelectTrigger
              id="filter-role"
              className="h-11 w-full rounded-lg bg-surface text-sm text-ink"
              aria-label={t('adminAccounts.roleFilterAria')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('adminAccounts.all')}</SelectItem>
              <SelectItem value="CUSTOMER">{t('roles.CUSTOMER')}</SelectItem>
              <SelectItem value="STAFF">{t('roles.STAFF')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField id="filter-status" label={t('adminAccounts.statusFilterLabel')} className="gap-1.5">
          <Select
            value={filterDraft.isActive}
            onValueChange={(value) =>
              setFilterDraft((current) => ({ ...current, isActive: value as StatusFilter }))
            }
          >
            <SelectTrigger
              id="filter-status"
              className="h-11 w-full rounded-lg bg-surface text-sm text-ink"
              aria-label={t('adminAccounts.statusFilterAria')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('adminAccounts.all')}</SelectItem>
              <SelectItem value="true">{t('status.active')}</SelectItem>
              <SelectItem value="false">{t('status.inactive')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      </ListSearchForm>

      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
          <thead className="bg-surface-muted text-secondary-text">
            <tr>
              <th scope="col" className="w-[20%] px-4 py-3 font-medium">
                {t('adminAccounts.table.name')}
              </th>
              <th scope="col" className="w-[31%] px-4 py-3 font-medium">
                {t('adminAccounts.table.email')}
              </th>
              <th scope="col" className="w-[16%] px-4 py-3 font-medium">
                {t('adminAccounts.table.role')}
              </th>
              <th scope="col" className="w-[17%] px-4 py-3 font-medium">
                {t('adminAccounts.table.status')}
              </th>
              <th scope="col" className="w-[16%] px-4 py-3 text-right font-medium">
                {t('adminAccounts.table.actions')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="p-4" role="status">
                  {t('adminAccounts.loading')}
                </td>
              </tr>
            ) : error ? (
              <tr>
                <td colSpan={5} className="p-4">
                  <FormMessage title={t('adminAccounts.loadErrorTitle')} message={error} />
                </td>
              </tr>
            ) : accounts.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-4 text-secondary-text">
                  {t('adminAccounts.empty')}
                </td>
              </tr>
            ) : (
              accounts.map((account) => (
                <Fragment key={account.id}>
                  <tr>
                    <td className="px-4 py-4 font-semibold text-ink">{account.displayName}</td>
                    <td className="break-all px-4 py-4 text-secondary-text">{account.email}</td>
                    <td className="px-4 py-4">
                      <span className="inline-flex min-h-7 items-center rounded-full bg-role px-2.5 py-1 text-xs font-medium text-role-ink">
                        {t(`roles.${account.role}` as never)}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${account.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}
                      >
                        {account.isActive ? t('status.active') : t('status.inactive')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <AdminTableActions
                        recordLabel={`${account.displayName} · ${account.email}`}
                        disabled={pendingId !== null}
                        primary={
                          <Button
                            type="button"
                            size="status"
                            variant="outline"
                            onClick={(event) => {
                              confirmationTriggerRef.current = event.currentTarget;
                              setConfirming(account);
                              setRowError('');
                            }}
                            disabled={pendingId !== null}
                          >
                            {account.isActive ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                            {account.isActive ? t('adminAccounts.deactivate') : t('adminAccounts.activate')}
                          </Button>
                        }
                      />
                    </td>
                  </tr>
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
      {!isLoading && !error && data && (
        <ListPagination
          page={data.page}
          pageSize={data.limit}
          totalItems={data.totalItems}
          label={t('adminAccounts.paginationLabel')}
          alwaysShowControls
          pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
          onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit }, 'page')}
          onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage })}
        />
      )}
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        {t('adminAccounts.listHeading')}
      </h2>
      {confirming && (
        <ConfirmActionDialog
          open
          title={
            confirming.isActive
              ? t('adminAccounts.confirmDeactivateTitle')
              : t('adminAccounts.confirmActivateTitle')
          }
          description={
            confirming.isActive
              ? t('adminAccounts.confirmDeactivateDescription')
              : t('adminAccounts.confirmActivateDescription')
          }
          subject={
            <dl className="grid gap-1">
              <dt className="font-semibold">
                {confirming.displayName} · {t(`roles.${confirming.role}` as never)}
              </dt>
              <dd className="m-0 break-all text-secondary-text">{confirming.email}</dd>
            </dl>
          }
          impact={
            confirming.isActive
              ? t('adminAccounts.confirmDeactivateImpact')
              : t('adminAccounts.confirmActivateImpact')
          }
          confirmLabel={
            confirming.isActive
              ? t('adminAccounts.confirmDeactivateAction')
              : t('adminAccounts.confirmActivateAction')
          }
          destructive={confirming.isActive}
          pending={pendingId !== null}
          error={rowError && <FormMessage title={t('adminAccounts.updateErrorTitle')} message={rowError} />}
          triggerRef={confirmationTriggerRef}
          fallbackFocusRef={headingRef}
          onOpenChange={(open) => {
            if (!open) {
              setConfirming(null);
              setRowError('');
            }
          }}
          onConfirm={() => void confirmStatusChange()}
        />
      )}
    </section>
  );
}
