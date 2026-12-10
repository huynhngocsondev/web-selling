import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { MapPin, Pencil, Plus, Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  getAdminShippingGroupsPage,
  getAdminShippingLocalities,
  saveAdminShippingGroup,
  saveAdminShippingRate,
  type AdminShippingLocalitiesResponse,
  type AdminShippingLocality,
  type ShippingGroupDto,
} from '../api';
import FormField from '../components/FormField';
import ListSearchForm from '../components/ListSearchForm';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import AdminTableActions from '../components/AdminTableActions';
import ListPagination from '../components/ListPagination';
import SectionHeading from '../components/SectionHeading';
import DiscardChangesPrompt from '../components/DiscardChangesPrompt';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import useListFilterDraft from '../lib/useListFilterDraft';
import { patchListQuery, readPositivePage } from '../lib/list-query';
import { foldSearchText } from '../lib/search-text';
import { formatVnd as formatMoney } from '../lib/format';
import i18n from '../i18n';

type GroupDraft = {
  code: string;
  name: string;
  description: string;
  perUnitSurchargeVnd: string;
  isActive: boolean;
};
type RateDraft = { baseFeeVnd: string; isServed: boolean };
const emptyGroup: GroupDraft = {
  code: '',
  name: '',
  description: '',
  perUnitSurchargeVnd: '',
  isActive: true,
};

function formatVnd(value: string | null): string {
  return value === null ? i18n.t('shipping:unconfigured') : formatMoney(value);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : i18n.t('shipping:saveFallback');
}

export default function AdminShippingPage() {
  const { t } = useTranslation('shipping');
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [groups, setGroups] = useState<ShippingGroupDto[]>([]);
  const [groupTotalItems, setGroupTotalItems] = useState(0);
  const [localityData, setLocalityData] = useState<AdminShippingLocalitiesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [listError, setListError] = useState('');
  const [editingGroup, setEditingGroup] = useState<ShippingGroupDto | null>(null);
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [editingLocality, setEditingLocality] = useState<AdminShippingLocality | null>(null);
  const [rateDialogOpen, setRateDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [groupSaveError, setGroupSaveError] = useState('');

  const localityQuery = searchParams.get('localityQ') ?? '';
  const localityServiceValue = searchParams.get('localityService') ?? 'all';
  const localityService = ['served', 'not-served'].includes(localityServiceValue)
    ? localityServiceValue
    : 'all';
  const localityRateValue = searchParams.get('localityRate') ?? 'all';
  const localityRate = ['configured', 'unconfigured'].includes(localityRateValue) ? localityRateValue : 'all';
  const localityPage = readPositivePage(searchParams.get('localityPage'));
  const localityPageSizeValue = Number(searchParams.get('localitySize') ?? 10);
  const localityPageSize = [10, 20, 50].includes(localityPageSizeValue) ? localityPageSizeValue : 10;
  const groupQuery = searchParams.get('groupQ') ?? '';
  const groupActiveParam = searchParams.get('groupActive') ?? 'all';
  const groupActive =
    groupActiveParam === 'active' || groupActiveParam === 'inactive' ? groupActiveParam : 'all';
  const groupPage = readPositivePage(searchParams.get('groupPage'));
  const groupPageSizeValue = Number(searchParams.get('groupSize') ?? 10);
  const groupPageSize = [10, 20, 50].includes(groupPageSizeValue) ? groupPageSizeValue : 10;
  const [localityDraft, setLocalityDraft] = useListFilterDraft({
    q: localityQuery,
    service: localityService,
    rate: localityRate,
  });
  const [groupDraft, setGroupDraft] = useListFilterDraft({ q: groupQuery, active: groupActive });
  const reloadRequestRef = useRef(0);

  const visibleLocalities = (localityData?.localities ?? []).filter((locality) => {
    const foldedQuery = foldSearchText(localityQuery);
    if (
      foldedQuery &&
      !foldSearchText(`${locality.name} ${locality.sourceLocalityCode}`).includes(foldedQuery)
    )
      return false;
    const served = locality.rate?.isServed === true;
    if (localityService === 'served' && !served) return false;
    if (localityService === 'not-served' && served) return false;
    if (localityRate === 'configured' && !locality.rate) return false;
    if (localityRate === 'unconfigured' && locality.rate) return false;
    return true;
  });
  const localityTotalPages = Math.max(1, Math.ceil(visibleLocalities.length / localityPageSize));
  const groupTotalPages = Math.max(1, Math.ceil(groupTotalItems / groupPageSize));
  const pageLocalities = visibleLocalities.slice(
    (Math.min(localityPage, localityTotalPages) - 1) * localityPageSize,
    Math.min(localityPage, localityTotalPages) * localityPageSize,
  );
  const pageGroups = groups;

  useEffect(() => {
    if (!loading && localityData?.available && localityPage > localityTotalPages)
      patchListQuery(setSearchParams, { localityPage: localityTotalPages }, null);
  }, [loading, localityData?.available, localityPage, localityTotalPages, setSearchParams]);
  useEffect(() => {
    if (!loading && groupPage > groupTotalPages)
      patchListQuery(setSearchParams, { groupPage: groupTotalPages }, null);
  }, [loading, groupPage, groupTotalPages, setSearchParams]);

  const reload = useCallback(async () => {
    const requestId = ++reloadRequestRef.current;
    setLoading(true);
    setPageError('');
    setListError('');
    try {
      const [nextGroupPage, nextLocalities] = await Promise.all([
        getAdminShippingGroupsPage({
          q: groupQuery || undefined,
          isActive: groupActive === 'all' ? undefined : groupActive === 'active',
          page: groupPage,
          limit: groupPageSize as 10 | 20 | 50,
        }),
        getAdminShippingLocalities(),
      ]);
      if (requestId !== reloadRequestRef.current) return;
      setGroups(nextGroupPage.groups);
      setGroupTotalItems(nextGroupPage.totalItems);
      if (nextGroupPage.page !== groupPage)
        patchListQuery(setSearchParams, { groupPage: nextGroupPage.page }, null);
      setLocalityData(nextLocalities);
    } catch (error) {
      if (requestId === reloadRequestRef.current) setListError(errorText(error));
    } finally {
      if (requestId === reloadRequestRef.current) setLoading(false);
    }
  }, [groupQuery, groupActive, groupPage, groupPageSize, setSearchParams]);
  useEffect(() => {
    void reload();
  }, [reload]);

  function openCreateGroup() {
    setEditingGroup(null);
    setGroupSaveError('');
    setGroupDialogOpen(true);
  }

  function openEditGroup(group: ShippingGroupDto) {
    setEditingGroup(group);
    setGroupSaveError('');
    setGroupDialogOpen(true);
  }

  function openEditRate(locality: AdminShippingLocality) {
    setEditingLocality(locality);
    setRateDialogOpen(true);
  }

  function applyLocalityFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...localityDraft, q: localityDraft.q.trim() };
    setLocalityDraft(next);
    if (
      next.q === localityQuery &&
      next.service === localityService &&
      next.rate === localityRate &&
      localityPage === 1 &&
      !searchParams.has('localityPage')
    )
      return;
    patchListQuery(
      setSearchParams,
      {
        localityQ: next.q || undefined,
        localityService: next.service === 'all' ? undefined : next.service,
        localityRate: next.rate === 'all' ? undefined : next.rate,
      },
      'localityPage',
    );
  }

  function clearLocalityFilters() {
    setLocalityDraft({ q: '', service: 'all', rate: 'all' });
    if (
      !localityQuery &&
      localityService === 'all' &&
      localityRate === 'all' &&
      !searchParams.has('localityPage')
    )
      return;
    patchListQuery(
      setSearchParams,
      { localityQ: undefined, localityService: undefined, localityRate: undefined },
      'localityPage',
    );
  }

  function applyGroupFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...groupDraft, q: groupDraft.q.trim() };
    setGroupDraft(next);
    if (
      next.q === groupQuery &&
      next.active === groupActive &&
      groupPage === 1 &&
      !searchParams.has('groupPage')
    )
      return;
    patchListQuery(
      setSearchParams,
      { groupQ: next.q || undefined, groupActive: next.active === 'all' ? undefined : next.active },
      'groupPage',
    );
  }

  function clearGroupFilters() {
    setGroupDraft({ q: '', active: 'all' });
    if (!groupQuery && groupActive === 'all' && !searchParams.has('groupPage')) return;
    patchListQuery(setSearchParams, { groupQ: undefined, groupActive: undefined }, 'groupPage');
  }

  async function saveGroup(draft: GroupDraft) {
    if (busy) return;
    setBusy(true);
    setGroupSaveError('');
    setPageError('');
    try {
      await saveAdminShippingGroup(
        {
          ...draft,
          description: draft.description.trim() || null,
          perUnitSurchargeVnd: draft.perUnitSurchargeVnd,
          expectedRevision: editingGroup?.revision,
        },
        editingGroup?.id,
      );
      setGroupDialogOpen(false);
      toast.success({ title: t('successTitle'), message: t(editingGroup ? 'groupUpdated' : 'groupCreated') });
      await reload();
    } catch (error) {
      setGroupSaveError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveRate(draft: RateDraft) {
    if (!editingLocality || busy) return;
    setBusy(true);
    setPageError('');
    try {
      await saveAdminShippingRate(
        {
          ...(editingLocality.rate ? {} : { localityId: editingLocality.id }),
          baseFeeVnd: draft.baseFeeVnd,
          isServed: draft.isServed,
          expectedRevision: editingLocality.rate?.revision,
        },
        editingLocality.rate?.id,
      );
      setRateDialogOpen(false);
      toast.success({ title: t('successTitle'), message: t('rateUpdated') });
      await reload();
    } catch (error) {
      setPageError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-7">
      <SectionHeading
        icon={<Truck className="size-4" />}
        title={t('title')}
        titleId="admin-shipping-heading"
        description={t('description')}
        level="h1"
      />
      {pageError && (
        <FormMessage
          title={t('pageError')}
          message={pageError}
          action={
            <Button type="button" variant="outline" onClick={() => void reload()}>
              {t('reload')}
            </Button>
          }
        />
      )}

      <section
        aria-labelledby="shipping-locality-heading"
        className="grid gap-4 border border-line bg-surface p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <MapPin aria-hidden="true" className="mt-1 size-5 text-forest" />
            <div>
              <h2 id="shipping-locality-heading" className="text-lg font-semibold text-ink">
                {t('locality.title')}
              </h2>
              <p className="mt-1 text-sm leading-6 text-secondary-text">{t('locality.description')}</p>
            </div>
          </div>
        </div>
        {!loading && localityData?.available && localityData.localities.length > 0 && (
          <ListSearchForm
            id="shipping-locality-search"
            label={t('locality.search')}
            value={localityDraft.q}
            onChange={(q) => setLocalityDraft((current) => ({ ...current, q }))}
            placeholder={t('locality.placeholder')}
            onSubmit={applyLocalityFilters}
            onClear={clearLocalityFilters}
            clearDisabled={
              !localityDraft.q &&
              localityDraft.service === 'all' &&
              localityDraft.rate === 'all' &&
              !localityQuery &&
              localityService === 'all' &&
              localityRate === 'all' &&
              !searchParams.has('localityPage')
            }
            className="border-y border-line py-4"
            fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_minmax(12rem,.5fr)_minmax(12rem,.5fr)]"
          >
            <FormField id="shipping-locality-service-filter" label={t('locality.service')}>
              <Select
                value={localityDraft.service}
                onValueChange={(service) => setLocalityDraft((current) => ({ ...current, service }))}
              >
                <SelectTrigger id="shipping-locality-service-filter" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('locality.all')}</SelectItem>
                  <SelectItem value="served">{t('locality.served')}</SelectItem>
                  <SelectItem value="not-served">{t('locality.notServed')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="shipping-locality-rate-filter" label={t('locality.baseFee')}>
              <Select
                value={localityDraft.rate}
                onValueChange={(rate) => setLocalityDraft((current) => ({ ...current, rate }))}
              >
                <SelectTrigger id="shipping-locality-rate-filter" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('locality.all')}</SelectItem>
                  <SelectItem value="configured">{t('locality.configured')}</SelectItem>
                  <SelectItem value="unconfigured">{t('locality.unconfigured')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          </ListSearchForm>
        )}
        <div className="w-full overflow-x-auto border-y border-line">
          <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
            <thead className="bg-surface-muted text-secondary-text">
              <tr>
                <th className="px-4 py-3 font-medium">{t('locality.name')}</th>
                <th className="px-4 py-3 font-medium">{t('locality.code')}</th>
                <th className="px-4 py-3 font-medium">{t('locality.baseFee')}</th>
                <th className="px-4 py-3 font-medium">{t('locality.status')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('locality.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-4" role="status">
                    {t('locality.loading')}
                  </td>
                </tr>
              ) : listError ? (
                <tr>
                  <td colSpan={5} className="p-4">
                    <FormMessage
                      title={t('locality.loadError')}
                      message={listError}
                      action={
                        <Button type="button" variant="outline" onClick={() => void reload()}>
                          {t('reload')}
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : !localityData?.available ? (
                <tr>
                  <td colSpan={5} className="p-4">
                    <FormMessage
                      title={t('locality.unavailable')}
                      message={t('locality.unavailableDescription')}
                    />
                  </td>
                </tr>
              ) : pageLocalities.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-4 text-secondary-text">
                    {t('locality.empty')}
                  </td>
                </tr>
              ) : (
                pageLocalities.map((locality) => (
                  <tr key={locality.id}>
                    <td className="px-4 py-4 font-medium text-ink">{locality.name}</td>
                    <td className="px-4 py-4 text-secondary-text">{locality.sourceLocalityCode}</td>
                    <td className="px-4 py-4 text-ink">{formatVnd(locality.rate?.baseFeeVnd ?? null)}</td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${locality.rate?.isServed ? 'bg-surface-success text-success' : 'bg-surface-muted text-secondary-text'}`}
                      >
                        {t(locality.rate?.isServed ? 'locality.served' : 'locality.notServed')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <AdminTableActions
                        recordLabel={locality.name}
                        primary={
                          <Button type="button" variant="outline" onClick={() => openEditRate(locality)}>
                            <Pencil aria-hidden="true" />
                            {t(locality.rate ? 'locality.edit' : 'locality.configure')}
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
        {!loading && !listError && localityData?.available && (
          <ListPagination
            page={Math.min(localityPage, localityTotalPages)}
            pageSize={localityPageSize}
            totalItems={visibleLocalities.length}
            label={t('locality.pagination')}
            alwaysShowControls
            pageSizeOptions={[10, 20, 50]}
            onPageSizeChange={(size) =>
              patchListQuery(setSearchParams, { localitySize: size }, 'localityPage')
            }
            onPageChange={(nextPage) => patchListQuery(setSearchParams, { localityPage: nextPage }, null)}
          />
        )}
      </section>

      <section
        aria-labelledby="shipping-groups-heading"
        className="grid gap-4 border border-line bg-surface p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Truck aria-hidden="true" className="mt-1 size-5 text-forest" />
            <div>
              <h2 id="shipping-groups-heading" className="text-lg font-semibold text-ink">
                {t('group.title')}
              </h2>
              <p className="mt-1 text-sm leading-6 text-secondary-text">{t('group.description')}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={openCreateGroup}
            disabled={busy}
            className="min-h-11"
          >
            <Plus aria-hidden="true" />
            {t('group.add')}
          </Button>
        </div>
        <ListSearchForm
          id="shipping-group-search"
          label={t('group.search')}
          value={groupDraft.q}
          onChange={(q) => setGroupDraft((current) => ({ ...current, q }))}
          placeholder={t('group.placeholder')}
          onSubmit={applyGroupFilters}
          onClear={clearGroupFilters}
          clearDisabled={
            !groupDraft.q &&
            groupDraft.active === 'all' &&
            !groupQuery &&
            groupActive === 'all' &&
            !searchParams.has('groupPage')
          }
          className="border-y border-line py-4"
          fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_minmax(12rem,.5fr)]"
        >
          <FormField id="shipping-group-active-filter" label={t('group.statusFilter')}>
            <Select
              value={groupDraft.active}
              onValueChange={(active) => setGroupDraft((current) => ({ ...current, active }))}
            >
              <SelectTrigger id="shipping-group-active-filter" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('group.all')}</SelectItem>
                <SelectItem value="active">{t('group.active')}</SelectItem>
                <SelectItem value="inactive">{t('group.inactive')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
        </ListSearchForm>
        <div className="w-full overflow-x-auto border-y border-line">
          <table className="w-full min-w-[38rem] border-collapse text-left text-sm">
            <thead className="bg-surface-muted text-secondary-text">
              <tr>
                <th className="px-4 py-3 font-medium">{t('group.code')}</th>
                <th className="px-4 py-3 font-medium">{t('group.name')}</th>
                <th className="px-4 py-3 font-medium">{t('group.surcharge')}</th>
                <th className="px-4 py-3 font-medium">{t('group.status')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('group.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-4" role="status">
                    {t('group.loading')}
                  </td>
                </tr>
              ) : listError ? (
                <tr>
                  <td colSpan={5} className="p-4">
                    <FormMessage
                      title={t('group.loadError')}
                      message={listError}
                      action={
                        <Button type="button" variant="outline" onClick={() => void reload()}>
                          {t('reload')}
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : pageGroups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-4 text-secondary-text">
                    {t('group.empty')}
                  </td>
                </tr>
              ) : (
                pageGroups.map((group) => (
                  <tr key={group.id}>
                    <td className="px-4 py-4 text-ink">{group.code}</td>
                    <td className="px-4 py-4 font-medium text-ink">{group.name}</td>
                    <td className="px-4 py-4 text-ink">{formatVnd(group.perUnitSurchargeVnd)}</td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${group.isActive ? 'bg-surface-success text-success' : 'bg-surface-muted text-secondary-text'}`}
                      >
                        {t(group.isActive ? 'group.active' : 'group.off')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <AdminTableActions
                        recordLabel={group.name}
                        primary={
                          <Button type="button" variant="outline" onClick={() => openEditGroup(group)}>
                            <Pencil aria-hidden="true" />
                            {t('group.edit')}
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
        {!loading && !listError && (
          <ListPagination
            page={Math.min(groupPage, groupTotalPages)}
            pageSize={groupPageSize}
            totalItems={groupTotalItems}
            label={t('group.pagination')}
            alwaysShowControls
            pageSizeOptions={groupTotalItems > 10 ? [10, 20, 50] : undefined}
            onPageSizeChange={(size) => patchListQuery(setSearchParams, { groupSize: size }, 'groupPage')}
            onPageChange={(nextPage) => patchListQuery(setSearchParams, { groupPage: nextPage }, null)}
          />
        )}
      </section>

      <ShippingGroupDialog
        open={groupDialogOpen}
        group={editingGroup}
        busy={busy}
        error={groupSaveError}
        onOpenChange={setGroupDialogOpen}
        onSave={saveGroup}
      />
      <ShippingRateDialog
        open={rateDialogOpen}
        locality={editingLocality}
        busy={busy}
        onOpenChange={setRateDialogOpen}
        onSave={saveRate}
      />
    </div>
  );
}

function ShippingGroupDialog({
  open,
  group,
  busy,
  error,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  group: ShippingGroupDto | null;
  busy: boolean;
  error: string;
  onOpenChange: (open: boolean) => void;
  onSave: (draft: GroupDraft) => Promise<void>;
}) {
  const { t } = useTranslation('shipping');
  const initial: GroupDraft = group
    ? {
        code: group.code,
        name: group.name,
        description: group.description ?? '',
        perUnitSurchargeVnd: group.perUnitSurchargeVnd,
        isActive: group.isActive,
      }
    : emptyGroup;
  const [draft, setDraft] = useState<GroupDraft>(initial);
  const [discardPrompt, setDiscardPrompt] = useState(false);
  const initialValue = useRef(JSON.stringify(initial));
  const isDirty = JSON.stringify(draft) !== initialValue.current;

  useEffect(() => {
    const next: GroupDraft = group
      ? {
          code: group.code,
          name: group.name,
          description: group.description ?? '',
          perUnitSurchargeVnd: group.perUnitSurchargeVnd,
          isActive: group.isActive,
        }
      : emptyGroup;
    initialValue.current = JSON.stringify(next);
    setDraft(next);
    setDiscardPrompt(false);
  }, [group, open]);

  function requestClose() {
    if (busy) return;
    if (isDirty) {
      setDiscardPrompt(true);
      return;
    }
    onOpenChange(false);
  }

  function closeDiscarded() {
    setDraft(initial);
    setDiscardPrompt(false);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
        else onOpenChange(true);
      }}
    >
      <DialogContent
        className="w-[min(34rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(group ? 'dialog.editGroup' : 'dialog.addGroup')}</DialogTitle>
          <DialogDescription>{t('dialog.groupDescription')}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            void onSave(draft);
          }}
          className="grid gap-4"
        >
          {error && <FormMessage title={t('dialog.groupError')} message={error} />}
          {discardPrompt && (
            <DiscardChangesPrompt onContinue={() => setDiscardPrompt(false)} onDiscard={closeDiscarded} />
          )}
          <FormField id="shipping-group-code" label={t('group.code')}>
            <Input
              id="shipping-group-code"
              required
              maxLength={80}
              value={draft.code}
              disabled={busy}
              onChange={(event) => setDraft((current) => ({ ...current, code: event.target.value }))}
            />
          </FormField>
          <FormField id="shipping-group-name" label={t('group.name')}>
            <Input
              id="shipping-group-name"
              required
              maxLength={120}
              value={draft.name}
              disabled={busy}
              onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
            />
          </FormField>
          <FormField id="shipping-group-description" label={t('dialog.groupDescriptionField')}>
            <Input
              id="shipping-group-description"
              maxLength={500}
              value={draft.description}
              disabled={busy}
              onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
            />
          </FormField>
          <FormField id="shipping-group-surcharge" label={t('dialog.groupSurcharge')}>
            <Input
              id="shipping-group-surcharge"
              required
              inputMode="numeric"
              pattern="0|[1-9][0-9]*"
              value={draft.perUnitSurchargeVnd}
              disabled={busy}
              onChange={(event) =>
                setDraft((current) => ({ ...current, perUnitSurchargeVnd: event.target.value }))
              }
            />
            <p className="text-xs leading-5 text-secondary-text">{t('dialog.groupSurchargeHint')}</p>
          </FormField>
          <FormField id="shipping-group-active" label={t('group.status')}>
            <Select
              value={draft.isActive ? 'active' : 'inactive'}
              onValueChange={(value) => setDraft((current) => ({ ...current, isActive: value === 'active' }))}
              disabled={busy}
            >
              <SelectTrigger id="shipping-group-active" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">{t('group.active')}</SelectItem>
                <SelectItem value="inactive">{t('group.off')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <DialogFooter className="border-t border-line pt-4">
            <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>
              {t('dialog.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={
                busy ||
                !draft.code.trim() ||
                !draft.name.trim() ||
                !/^(0|[1-9]\d*)$/.test(draft.perUnitSurchargeVnd)
              }
            >
              {busy ? t('dialog.saving') : group ? t('dialog.saveChanges') : t('group.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ShippingRateDialog({
  open,
  locality,
  busy,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  locality: AdminShippingLocality | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (draft: RateDraft) => Promise<void>;
}) {
  const { t } = useTranslation('shipping');
  const initial: RateDraft = {
    baseFeeVnd: locality?.rate?.baseFeeVnd ?? '',
    isServed: locality?.rate?.isServed ?? true,
  };
  const [draft, setDraft] = useState<RateDraft>(initial);
  const [discardPrompt, setDiscardPrompt] = useState(false);
  const initialValue = useRef(JSON.stringify(initial));
  const isDirty = JSON.stringify(draft) !== initialValue.current;

  useEffect(() => {
    const next = { baseFeeVnd: locality?.rate?.baseFeeVnd ?? '', isServed: locality?.rate?.isServed ?? true };
    initialValue.current = JSON.stringify(next);
    setDraft(next);
    setDiscardPrompt(false);
  }, [locality, open]);

  function requestClose() {
    if (busy) return;
    if (isDirty) {
      setDiscardPrompt(true);
      return;
    }
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
        else onOpenChange(true);
      }}
    >
      <DialogContent
        className="w-[min(32rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(locality?.rate ? 'dialog.editRate' : 'dialog.configureRate')}</DialogTitle>
          <DialogDescription>
            {locality?.name} · {locality?.sourceLocalityCode}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            void onSave(draft);
          }}
          className="grid gap-4"
        >
          {discardPrompt && (
            <DiscardChangesPrompt
              onContinue={() => setDiscardPrompt(false)}
              onDiscard={() => {
                setDraft(initial);
                setDiscardPrompt(false);
                onOpenChange(false);
              }}
            />
          )}
          <FormField id="shipping-base-fee" label={t('dialog.baseFee')}>
            <Input
              id="shipping-base-fee"
              required
              inputMode="numeric"
              pattern="0|[1-9][0-9]*"
              value={draft.baseFeeVnd}
              disabled={busy}
              onChange={(event) => setDraft((current) => ({ ...current, baseFeeVnd: event.target.value }))}
            />
            <p className="text-xs leading-5 text-secondary-text">{t('dialog.baseFeeHint')}</p>
          </FormField>
          <FormField id="shipping-rate-served" label={t('locality.service')}>
            <Select
              value={draft.isServed ? 'served' : 'not-served'}
              onValueChange={(value) => setDraft((current) => ({ ...current, isServed: value === 'served' }))}
              disabled={busy}
            >
              <SelectTrigger id="shipping-rate-served" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="served">{t('locality.served')}</SelectItem>
                <SelectItem value="not-served">{t('locality.notServed')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <DialogFooter className="border-t border-line pt-4">
            <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>
              {t('dialog.cancel')}
            </Button>
            <Button type="submit" disabled={busy || !/^(0|[1-9]\d*)$/.test(draft.baseFeeVnd)}>
              {busy ? t('dialog.saving') : t('dialog.saveRate')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
