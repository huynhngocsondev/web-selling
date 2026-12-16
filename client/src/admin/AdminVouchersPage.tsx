import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Tag, Search, Plus, Pencil, Power } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  getAdminVouchers,
  createAdminVoucher,
  updateAdminVoucher,
  updateAdminVoucherStatus,
  type AdminVoucherDto,
} from '../api';
import FormMessage from '../components/FormMessage';
import FormField from '../components/FormField';
import AdminStatusBadge from '../components/AdminStatusBadge';
import AdminTableActions from '../components/AdminTableActions';
import ListPagination from '../components/ListPagination';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { useToast } from '../components/ToastProvider';
import {
  buildVoucherPayload,
  emptyVoucherDraft,
  normalizeVoucherCodeInput,
  voucherDraftFromDto,
  type VoucherFormDraft,
} from './voucher-form';
import { formatNumber, formatVnd } from '../lib/format';
import i18n from '../i18n';

type VoucherStatusFilter = 'all' | 'ACTIVE' | 'INACTIVE' | 'EXPIRED';
type VoucherTypeFilter = 'all' | 'PERCENTAGE' | 'FIXED_AMOUNT';

// Select phải cùng chiều cao và viền với Input để hai cột form thẳng hàng.
const voucherSelectClass =
  'h-12 w-full rounded-lg border border-input bg-surface px-3.5 text-base text-ink focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

export default function AdminVouchersPage() {
  const { t } = useTranslation('voucher');
  const [vouchers, setVouchers] = useState<AdminVoucherDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const toast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<AdminVoucherDto | null>(null);
  const [draft, setDraft] = useState<VoucherFormDraft>(emptyVoucherDraft);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<VoucherStatusFilter>('all');
  const [appliedStatus, setAppliedStatus] = useState<VoucherStatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<VoucherTypeFilter>('all');
  const [appliedType, setAppliedType] = useState<VoucherTypeFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalItems, setTotalItems] = useState(0);
  const [busy, setBusy] = useState(false);

  function setField<K extends keyof VoucherFormDraft>(field: K, value: VoucherFormDraft[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  const reload = useCallback(
    async (nextPage: number) => {
      setLoading(true);
      setError('');
      try {
        const result = await getAdminVouchers({
          q: appliedSearch || undefined,
          status: appliedStatus,
          type: appliedType,
          page: nextPage,
          limit: pageSize,
        });
        setVouchers(result.items);
        setPage(result.page);
        setTotalItems(result.totalItems);
      } catch (err) {
        setError(err instanceof Error ? err.message : i18n.t('voucher:errors.loadFallback'));
      } finally {
        setLoading(false);
      }
    },
    [appliedSearch, appliedStatus, appliedType, pageSize],
  );

  useEffect(() => {
    void reload(1);
  }, [reload]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedSearch(search.trim());
    setAppliedStatus(statusFilter);
    setAppliedType(typeFilter);
    setPage(1);
  }

  function clearFilters() {
    setSearch('');
    setAppliedSearch('');
    setStatusFilter('all');
    setAppliedStatus('all');
    setTypeFilter('all');
    setAppliedType('all');
    setPage(1);
  }

  function openCreateDialog() {
    setEditingVoucher(null);
    setDraft({ ...emptyVoucherDraft });
    setFormError('');
    setDialogOpen(true);
  }

  function openEditDialog(voucher: AdminVoucherDto) {
    setEditingVoucher(voucher);
    setDraft(voucherDraftFromDto(voucher));
    setFormError('');
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const payload = buildVoucherPayload(draft);
      if (editingVoucher) {
        await updateAdminVoucher(editingVoucher.id, payload);
        toast.success({ title: t('toast.updateSuccessTitle'), message: t('toast.updateSuccessMessage') });
      } else {
        await createAdminVoucher(payload);
        toast.success({ title: t('toast.createSuccessTitle'), message: t('toast.createSuccessMessage') });
      }
      setDialogOpen(false);
      await reload(page);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t('errors.saveFallback'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(voucher: AdminVoucherDto) {
    setBusy(true);
    setError('');
    try {
      await updateAdminVoucherStatus(voucher.id, voucher.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
      toast.success({ title: t('toast.statusSuccessTitle'), message: t('toast.statusSuccessMessage') });
      await reload(page);
    } catch (err) {
      toast.error({
        title: t('toast.statusErrorTitle'),
        message: err instanceof Error ? err.message : t('toast.statusErrorFallback'),
      });
    } finally {
      setBusy(false);
    }
  }

  const statusBadge = (voucher: AdminVoucherDto) => (
    <AdminStatusBadge
      tone={voucher.status === 'ACTIVE' ? 'positive' : voucher.status === 'EXPIRED' ? 'negative' : 'neutral'}
    >
      {t(`status.${voucher.status}`)}
    </AdminStatusBadge>
  );

  const actions = (voucher: AdminVoucherDto) => (
    <AdminTableActions
      recordLabel={t('actions.record', { code: voucher.code })}
      primary={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => openEditDialog(voucher)}
          disabled={busy}
        >
          <Pencil aria-hidden="true" /> {t('actions.edit')}
        </Button>
      }
      menuActions={[
        {
          label: voucher.status === 'ACTIVE' ? t('actions.deactivate') : t('actions.activate'),
          icon: <Power aria-hidden="true" />,
          onSelect: () => void toggleStatus(voucher),
          disabled: busy,
        },
      ]}
    />
  );

  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Tag className="size-5 text-forest" />
          <h1 className="text-xl font-semibold text-ink">{t('title')}</h1>
        </div>
        <Button type="button" onClick={openCreateDialog}>
          <Plus className="size-4" aria-hidden="true" /> {t('create')}
        </Button>
      </div>
      {error && <FormMessage title={t('errors.loadTitle')} message={error} />}

      <form onSubmit={handleSearch} className="grid gap-3 border border-line bg-surface p-4 sm:grid-cols-4">
        <FormField id="voucher-search" label={t('search.label')}>
          <Input
            id="voucher-search"
            placeholder={t('search.placeholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </FormField>
        <FormField id="voucher-status-filter" label={t('filters.status')}>
          <select
            id="voucher-status-filter"
            className={voucherSelectClass}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as VoucherStatusFilter)}
          >
            <option value="all">{t('status.all')}</option>
            <option value="ACTIVE">{t('status.ACTIVE')}</option>
            <option value="INACTIVE">{t('status.INACTIVE')}</option>
            <option value="EXPIRED">{t('status.EXPIRED')}</option>
          </select>
        </FormField>
        <FormField id="voucher-type-filter" label={t('filters.type')}>
          <select
            id="voucher-type-filter"
            className={voucherSelectClass}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as VoucherTypeFilter)}
          >
            <option value="all">{t('type.all')}</option>
            <option value="PERCENTAGE">{t('type.PERCENTAGE')}</option>
            <option value="FIXED_AMOUNT">{t('type.FIXED_AMOUNT')}</option>
          </select>
        </FormField>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="outline">
            <Search className="size-4" aria-hidden="true" /> {t('search.submit')}
          </Button>
          <Button type="button" variant="outline" onClick={clearFilters}>
            {t('search.clear')}
          </Button>
        </div>
      </form>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && !busy) setDialogOpen(false);
        }}
      >
        <DialogContent
          className="w-[min(42rem,calc(100vw-2rem))]"
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{editingVoucher ? t('dialog.editTitle') : t('dialog.createTitle')}</DialogTitle>
            <DialogDescription>
              {editingVoucher ? t('dialog.editDescription') : t('dialog.createDescription')}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
            <FormField id="voucher-code" label={t('fields.code')}>
              <Input
                id="voucher-code"
                value={draft.code}
                onChange={(e) => setField('code', normalizeVoucherCodeInput(e.target.value))}
                required
              />
            </FormField>
            <FormField id="voucher-name" label={t('fields.name')}>
              <Input
                id="voucher-name"
                value={draft.name}
                onChange={(e) => setField('name', e.target.value)}
                required
              />
            </FormField>
            <FormField id="voucher-discount-type" label={t('fields.discountType')}>
              <select
                id="voucher-discount-type"
                className={voucherSelectClass}
                value={draft.discountType}
                onChange={(e) => setField('discountType', e.target.value as VoucherFormDraft['discountType'])}
              >
                <option value="PERCENTAGE">{t('type.PERCENTAGE')}</option>
                <option value="FIXED_AMOUNT">{t('type.FIXED_AMOUNT')}</option>
              </select>
            </FormField>
            <FormField id="voucher-discount-value" label={t('fields.discountValue')}>
              <Input
                id="voucher-discount-value"
                value={draft.discountValue}
                onChange={(e) => setField('discountValue', e.target.value)}
                aria-describedby="voucher-discount-value-help"
                required
              />
              <p id="voucher-discount-value-help" className="text-sm leading-5 text-secondary-text">
                {t('fields.discountValueHelp')}
              </p>
            </FormField>
            <FormField id="voucher-max-discount" label={t('fields.maxDiscount')}>
              <Input
                id="voucher-max-discount"
                value={draft.maxDiscountVnd}
                onChange={(e) => setField('maxDiscountVnd', e.target.value)}
                placeholder={t('placeholders.optionalLimit')}
              />
            </FormField>
            <FormField id="voucher-min-order" label={t('fields.minOrder')}>
              <Input
                id="voucher-min-order"
                value={draft.minOrderVnd}
                onChange={(e) => setField('minOrderVnd', e.target.value)}
                placeholder={t('placeholders.optionalLimit')}
              />
            </FormField>
            <FormField id="voucher-applicability" label={t('fields.applicability')}>
              <select
                id="voucher-applicability"
                className={voucherSelectClass}
                value={draft.applicability}
                onChange={(e) =>
                  setField('applicability', e.target.value as VoucherFormDraft['applicability'])
                }
              >
                <option value="ALL">{t('applicability.ALL')}</option>
                <option value="CATEGORY">{t('applicability.CATEGORY')}</option>
                <option value="PRODUCT">{t('applicability.PRODUCT')}</option>
                <option value="MIXED">{t('applicability.MIXED')}</option>
              </select>
            </FormField>
            <FormField id="voucher-customer-eligibility" label={t('fields.customerEligibility')}>
              <select
                id="voucher-customer-eligibility"
                className={voucherSelectClass}
                value={draft.customerEligibility}
                onChange={(e) =>
                  setField('customerEligibility', e.target.value as VoucherFormDraft['customerEligibility'])
                }
              >
                <option value="ALL">{t('eligibility.ALL')}</option>
                <option value="NEW_CUSTOMER">{t('eligibility.NEW_CUSTOMER')}</option>
                <option value="SPECIFIC_CUSTOMERS">{t('eligibility.SPECIFIC_CUSTOMERS')}</option>
              </select>
            </FormField>
            <FormField id="voucher-usage-limit" label={t('fields.usageLimit')}>
              <Input
                id="voucher-usage-limit"
                value={draft.usageLimit}
                onChange={(e) => setField('usageLimit', e.target.value)}
                placeholder={t('placeholders.optionalLimit')}
              />
            </FormField>
            <FormField id="voucher-per-customer-limit" label={t('fields.perCustomerLimit')}>
              <Input
                id="voucher-per-customer-limit"
                value={draft.perCustomerLimit}
                onChange={(e) => setField('perCustomerLimit', e.target.value)}
                placeholder={t('placeholders.optionalLimit')}
              />
            </FormField>
            <FormField id="voucher-starts-at" label={t('fields.startsAt')}>
              <Input
                id="voucher-starts-at"
                type="datetime-local"
                value={draft.startsAt}
                onChange={(e) => setField('startsAt', e.target.value)}
                required
              />
            </FormField>
            <FormField id="voucher-ends-at" label={t('fields.endsAt')}>
              <Input
                id="voucher-ends-at"
                type="datetime-local"
                value={draft.endsAt}
                onChange={(e) => setField('endsAt', e.target.value)}
                required
              />
            </FormField>
            <FormField id="voucher-status" label={t('fields.status')}>
              <select
                id="voucher-status"
                className={voucherSelectClass}
                value={draft.status}
                onChange={(e) => setField('status', e.target.value as VoucherFormDraft['status'])}
              >
                <option value="ACTIVE">{t('status.ACTIVE')}</option>
                <option value="INACTIVE">{t('status.INACTIVE')}</option>
              </select>
            </FormField>
            {formError && (
              <div className="sm:col-span-2">
                <FormMessage
                  title={editingVoucher ? t('errors.updateTitle') : t('errors.createTitle')}
                  message={formError}
                />
              </div>
            )}
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={busy}>
                {t('actions.cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy
                  ? t('actions.saving')
                  : editingVoucher
                    ? t('actions.updateSubmit')
                    : t('actions.createSubmit')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <div className="border border-line bg-surface">
        {loading ? (
          <p className="p-4 text-sm text-secondary-text">{t('table.loading')}</p>
        ) : vouchers.length === 0 ? (
          <p className="p-4 text-sm text-secondary-text">{t('table.empty')}</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line">
                    <th className="p-3 text-left">{t('table.code')}</th>
                    <th className="p-3 text-left">{t('table.name')}</th>
                    <th className="p-3 text-left">{t('table.type')}</th>
                    <th className="p-3 text-left">{t('table.value')}</th>
                    <th className="p-3 text-left">{t('table.applicability')}</th>
                    <th className="p-3 text-left">{t('table.status')}</th>
                    <th className="p-3 text-left">{t('table.used')}</th>
                    <th className="p-3 text-left">{t('table.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {vouchers.map((voucher) => (
                    <tr key={voucher.id} className="border-b border-line">
                      <td className="p-3 font-medium">{voucher.code}</td>
                      <td className="p-3">{voucher.name}</td>
                      <td className="p-3">{t(`type.${voucher.discountType}`)}</td>
                      <td className="p-3">
                        {voucher.discountType === 'PERCENTAGE'
                          ? `${formatNumber(voucher.discountValue)}%`
                          : formatVnd(voucher.discountValue)}
                      </td>
                      <td className="p-3">{t(`applicability.${voucher.applicability}`)}</td>
                      <td className="p-3">{statusBadge(voucher)}</td>
                      <td className="p-3">
                        {voucher.usedCount}
                        {voucher.usageLimit ? `/${voucher.usageLimit}` : ''}
                      </td>
                      <td className="p-3">{actions(voucher)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 p-3 md:hidden">
              {vouchers.map((voucher) => (
                <article
                  key={voucher.id}
                  className="grid gap-2 rounded-sm border border-line bg-surface-muted p-3 text-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-ink">{voucher.code}</span>
                    {statusBadge(voucher)}
                  </div>
                  <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1">
                    <dt className="text-secondary-text">{t('mobile.name')}</dt>
                    <dd className="text-ink">{voucher.name}</dd>
                    <dt className="text-secondary-text">{t('mobile.value')}</dt>
                    <dd className="text-ink">
                      {voucher.discountType === 'PERCENTAGE'
                        ? `${formatNumber(voucher.discountValue)}%`
                        : formatVnd(voucher.discountValue)}
                    </dd>
                    <dt className="text-secondary-text">{t('mobile.applicability')}</dt>
                    <dd className="text-ink">{t(`applicability.${voucher.applicability}`)}</dd>
                    <dt className="text-secondary-text">{t('mobile.used')}</dt>
                    <dd className="text-ink">
                      {voucher.usedCount}
                      {voucher.usageLimit ? `/${voucher.usageLimit}` : ''}
                    </dd>
                  </dl>
                  {actions(voucher)}
                </article>
              ))}
            </div>
            <div className="p-4">
              <ListPagination
                page={page}
                pageSize={pageSize}
                totalItems={totalItems}
                onPageChange={(p) => void reload(p)}
                label={t('pagination.label')}
                pageSizeOptions={[10, 20, 50]}
                onPageSizeChange={setPageSize}
                alwaysShowControls
              />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
