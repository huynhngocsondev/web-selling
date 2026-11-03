import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { MapPin, Pencil, Plus, Truck } from 'lucide-react';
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
import ListPagination from '../components/ListPagination';
import SectionHeading from '../components/SectionHeading';
import DiscardChangesPrompt from '../components/DiscardChangesPrompt';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import useListFilterDraft from '../lib/useListFilterDraft';
import { patchListQuery, readPositivePage } from '../lib/list-query';
import { foldSearchText } from '../lib/search-text';

type GroupDraft = { code: string; name: string; description: string; perUnitSurchargeVnd: string; isActive: boolean };
type RateDraft = { baseFeeVnd: string; isServed: boolean };
const emptyGroup: GroupDraft = { code: '', name: '', description: '', perUnitSurchargeVnd: '', isActive: true };

function formatVnd(value: string | null): string {
  return value === null ? 'Chưa cấu hình' : `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Chưa lưu được cấu hình. Kiểm tra kết nối rồi thử lại.';
}

export default function AdminShippingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [groups, setGroups] = useState<ShippingGroupDto[]>([]);
  const [groupTotalItems, setGroupTotalItems] = useState(0);
  const [localityData, setLocalityData] = useState<AdminShippingLocalitiesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [editingGroup, setEditingGroup] = useState<ShippingGroupDto | null>(null);
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [editingLocality, setEditingLocality] = useState<AdminShippingLocality | null>(null);
  const [rateDialogOpen, setRateDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');

  const localityQuery = searchParams.get('localityQ') ?? '';
  const localityServiceValue = searchParams.get('localityService') ?? 'all';
  const localityService = ['served', 'not-served'].includes(localityServiceValue) ? localityServiceValue : 'all';
  const localityRateValue = searchParams.get('localityRate') ?? 'all';
  const localityRate = ['configured', 'unconfigured'].includes(localityRateValue) ? localityRateValue : 'all';
  const localityPage = readPositivePage(searchParams.get('localityPage'));
  const localityPageSizeValue = Number(searchParams.get('localitySize') ?? 10);
  const localityPageSize = [10, 20, 50].includes(localityPageSizeValue) ? localityPageSizeValue : 10;
  const groupQuery = searchParams.get('groupQ') ?? '';
  const groupActiveParam = searchParams.get('groupActive') ?? 'all';
  const groupActive = groupActiveParam === 'active' || groupActiveParam === 'inactive' ? groupActiveParam : 'all';
  const groupPage = readPositivePage(searchParams.get('groupPage'));
  const groupPageSizeValue = Number(searchParams.get('groupSize') ?? 10);
  const groupPageSize = [10, 20, 50].includes(groupPageSizeValue) ? groupPageSizeValue : 10;
  const [localityDraft, setLocalityDraft] = useListFilterDraft({ q: localityQuery, service: localityService, rate: localityRate });
  const [groupDraft, setGroupDraft] = useListFilterDraft({ q: groupQuery, active: groupActive });
  const reloadRequestRef = useRef(0);

  const visibleLocalities = (localityData?.localities ?? []).filter((locality) => {
    const foldedQuery = foldSearchText(localityQuery);
    if (foldedQuery && !foldSearchText(`${locality.name} ${locality.sourceLocalityCode}`).includes(foldedQuery)) return false;
    const served = locality.rate?.isServed === true;
    if (localityService === 'served' && !served) return false;
    if (localityService === 'not-served' && served) return false;
    if (localityRate === 'configured' && !locality.rate) return false;
    if (localityRate === 'unconfigured' && locality.rate) return false;
    return true;
  });
  const localityTotalPages = Math.max(1, Math.ceil(visibleLocalities.length / localityPageSize));
  const groupTotalPages = Math.max(1, Math.ceil(groupTotalItems / groupPageSize));
  const pageLocalities = visibleLocalities.slice((Math.min(localityPage, localityTotalPages) - 1) * localityPageSize, Math.min(localityPage, localityTotalPages) * localityPageSize);
  const pageGroups = groups;

  useEffect(() => {
    if (!loading && localityData?.available && localityPage > localityTotalPages) patchListQuery(setSearchParams, { localityPage: localityTotalPages }, null);
  }, [loading, localityData?.available, localityPage, localityTotalPages, setSearchParams]);
  useEffect(() => {
    if (!loading && groupPage > groupTotalPages) patchListQuery(setSearchParams, { groupPage: groupTotalPages }, null);
  }, [loading, groupPage, groupTotalPages, setSearchParams]);

  const reload = useCallback(async () => {
    const requestId = ++reloadRequestRef.current;
    setLoading(true);
    setPageError('');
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
      if (nextGroupPage.page !== groupPage) patchListQuery(setSearchParams, { groupPage: nextGroupPage.page }, null);
      setLocalityData(nextLocalities);
    } catch (error) {
      if (requestId === reloadRequestRef.current) setPageError(errorText(error));
    } finally {
      if (requestId === reloadRequestRef.current) setLoading(false);
    }
  }, [groupQuery, groupActive, groupPage, groupPageSize, setSearchParams]);
  useEffect(() => { void reload(); }, [reload]);

  function openCreateGroup() {
    setEditingGroup(null);
    setGroupDialogOpen(true);
    setSuccess('');
  }

  function openEditGroup(group: ShippingGroupDto) {
    setEditingGroup(group);
    setGroupDialogOpen(true);
    setSuccess('');
  }

  function openEditRate(locality: AdminShippingLocality) {
    setEditingLocality(locality);
    setRateDialogOpen(true);
    setSuccess('');
  }

  function applyLocalityFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...localityDraft, q: localityDraft.q.trim() };
    setLocalityDraft(next);
    if (next.q === localityQuery && next.service === localityService && next.rate === localityRate && localityPage === 1 && !searchParams.has('localityPage')) return;
    patchListQuery(setSearchParams, {
      localityQ: next.q || undefined,
      localityService: next.service === 'all' ? undefined : next.service,
      localityRate: next.rate === 'all' ? undefined : next.rate,
    }, 'localityPage');
  }

  function clearLocalityFilters() {
    setLocalityDraft({ q: '', service: 'all', rate: 'all' });
    if (!localityQuery && localityService === 'all' && localityRate === 'all' && !searchParams.has('localityPage')) return;
    patchListQuery(setSearchParams, { localityQ: undefined, localityService: undefined, localityRate: undefined }, 'localityPage');
  }

  function applyGroupFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...groupDraft, q: groupDraft.q.trim() };
    setGroupDraft(next);
    if (next.q === groupQuery && next.active === groupActive && groupPage === 1 && !searchParams.has('groupPage')) return;
    patchListQuery(setSearchParams, { groupQ: next.q || undefined, groupActive: next.active === 'all' ? undefined : next.active }, 'groupPage');
  }

  function clearGroupFilters() {
    setGroupDraft({ q: '', active: 'all' });
    if (!groupQuery && groupActive === 'all' && !searchParams.has('groupPage')) return;
    patchListQuery(setSearchParams, { groupQ: undefined, groupActive: undefined }, 'groupPage');
  }

  async function saveGroup(draft: GroupDraft) {
    if (busy) return;
    setBusy(true);
    setPageError('');
    try {
      await saveAdminShippingGroup({
        ...draft,
        description: draft.description.trim() || null,
        perUnitSurchargeVnd: draft.perUnitSurchargeVnd,
        expectedRevision: editingGroup?.revision,
      }, editingGroup?.id);
      setGroupDialogOpen(false);
      setSuccess(editingGroup ? 'Đã cập nhật nhóm vận chuyển.' : 'Đã thêm nhóm vận chuyển.');
      await reload();
    } catch (error) {
      setPageError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveRate(draft: RateDraft) {
    if (!editingLocality || busy) return;
    setBusy(true);
    setPageError('');
    try {
      await saveAdminShippingRate({
        ...(editingLocality.rate ? {} : { localityId: editingLocality.id }),
        baseFeeVnd: draft.baseFeeVnd,
        isServed: draft.isServed,
        expectedRevision: editingLocality.rate?.revision,
      }, editingLocality.rate?.id);
      setRateDialogOpen(false);
      setSuccess('Đã cập nhật phí giao hàng.');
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
        title="Cấu hình vận chuyển"
        titleId="admin-shipping-heading"
        description="Quản lý phí nền theo tỉnh/thành và phụ phí theo nhóm vận chuyển."
        level="h1"
      />
      {pageError && <FormMessage title="Chưa tải hoặc lưu được cấu hình" message={pageError} action={<Button type="button" variant="outline" onClick={() => void reload()}>Tải lại</Button>} />}
      {success && <FormMessage title="Đã cập nhật cấu hình" message={success} variant="success" />}

      <section aria-labelledby="shipping-locality-heading" className="grid gap-4 border border-line bg-surface p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <MapPin aria-hidden="true" className="mt-1 size-5 text-forest" />
            <div>
              <h2 id="shipping-locality-heading" className="text-lg font-semibold text-ink">Khu vực giao hàng</h2>
              <p className="mt-1 text-sm leading-6 text-secondary-text">Phí nền được tính một lần cho mỗi đơn hàng.</p>
            </div>
          </div>
          {loading && <p role="status" aria-live="polite" className="text-sm text-secondary-text">Đang tải khu vực…</p>}
        </div>
        {!loading && localityData && !localityData.available && (
          <FormMessage title="Danh sách tỉnh/thành chưa sẵn sàng" message="Cần danh sách địa phương chính thức trước khi cấu hình nơi giao hàng. Hiện chưa thể bật khu vực giao." />
        )}
        {!loading && localityData?.available && localityData.localities.length === 0 && (
          <p className="border-y border-line py-5 text-sm text-secondary-text">Chưa có tỉnh/thành trong danh sách hiện hành.</p>
        )}
        {!loading && localityData?.available && localityData.localities.length > 0 && (
          <ListSearchForm id="shipping-locality-search" label="Tìm tỉnh/thành hoặc mã" value={localityDraft.q} onChange={(q) => setLocalityDraft((current) => ({ ...current, q }))} placeholder="Nhập tên hoặc mã" onSubmit={applyLocalityFilters} onClear={clearLocalityFilters} clearDisabled={!localityDraft.q && localityDraft.service === 'all' && localityDraft.rate === 'all' && !localityQuery && localityService === 'all' && localityRate === 'all' && !searchParams.has('localityPage')} className="border-y border-line py-4" fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_minmax(12rem,.5fr)_minmax(12rem,.5fr)]">
            <FormField id="shipping-locality-service-filter" label="Trạng thái phục vụ"><Select value={localityDraft.service} onValueChange={(service) => setLocalityDraft((current) => ({ ...current, service }))}><SelectTrigger id="shipping-locality-service-filter" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="served">Đang phục vụ</SelectItem><SelectItem value="not-served">Chưa phục vụ</SelectItem></SelectContent></Select></FormField>
            <FormField id="shipping-locality-rate-filter" label="Phí nền"><Select value={localityDraft.rate} onValueChange={(rate) => setLocalityDraft((current) => ({ ...current, rate }))}><SelectTrigger id="shipping-locality-rate-filter" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="configured">Đã cấu hình</SelectItem><SelectItem value="unconfigured">Chưa cấu hình</SelectItem></SelectContent></Select></FormField>
          </ListSearchForm>
        )}
        {!loading && localityData?.available && localityData.localities.length > 0 && (
          <>
            {visibleLocalities.length === 0 && <p className="border-y border-line py-5 text-sm text-secondary-text">Không tìm thấy tỉnh/thành phù hợp với bộ lọc.</p>}
            {visibleLocalities.length > 0 && <>
            <div className="hidden overflow-x-auto border-y border-line md:block">
              <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-secondary-text"><tr><th className="px-4 py-3 font-medium">Tỉnh/thành</th><th className="px-4 py-3 font-medium">Mã danh mục</th><th className="px-4 py-3 font-medium">Phí nền</th><th className="px-4 py-3 font-medium">Trạng thái</th><th className="px-4 py-3 text-right font-medium">Thao tác</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {pageLocalities.map((locality) => (
                    <tr key={locality.id}>
                      <td className="px-4 py-4 font-medium text-ink">{locality.name}</td>
                      <td className="px-4 py-4 text-secondary-text">{locality.sourceLocalityCode}</td>
                       <td className="px-4 py-4 text-ink">{formatVnd(locality.rate?.baseFeeVnd ?? null)}{locality.rate?.demoOnly && <span className="ml-2 inline-flex min-h-6 items-center rounded-full bg-surface-muted px-2 text-xs font-medium text-secondary-text">Mẫu demo</span>}</td>
                      <td className="px-4 py-4"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${locality.rate?.isServed ? 'bg-surface-success text-success' : 'bg-surface-muted text-secondary-text'}`}>{locality.rate?.isServed ? 'Đang phục vụ' : 'Chưa phục vụ'}</span></td>
                      <td className="px-4 py-3 text-right"><Button type="button" variant="outline" onClick={() => openEditRate(locality)} className="min-h-11"><Pencil aria-hidden="true" />{locality.rate ? 'Sửa phí' : 'Cấu hình phí'}</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="grid gap-3 p-0 md:hidden">
              {pageLocalities.map((locality) => (
                <li key={locality.id} className="list-none border border-line bg-surface p-4">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                    <div className="col-span-2"><dt className="text-xs text-secondary-text">Tỉnh/thành</dt><dd className="mt-1 break-words font-medium text-ink">{locality.name}</dd></div>
                    <div><dt className="text-xs text-secondary-text">Mã danh mục</dt><dd className="mt-1 break-all text-sm text-ink">{locality.sourceLocalityCode}</dd></div>
                    <div><dt className="text-xs text-secondary-text">Phí nền</dt><dd className="mt-1 text-sm text-ink">{formatVnd(locality.rate?.baseFeeVnd ?? null)}{locality.rate?.demoOnly && <span className="mt-1 block text-xs text-secondary-text">Mức phí mẫu demo, chưa được duyệt kinh doanh</span>}</dd></div>
                    <div className="col-span-2"><dt className="text-xs text-secondary-text">Trạng thái</dt><dd className="mt-1 text-sm text-ink">{locality.rate?.isServed ? 'Đang phục vụ' : 'Chưa phục vụ'}</dd></div>
                  </dl>
                  <div className="mt-3 border-t border-line pt-3"><Button type="button" variant="outline" onClick={() => openEditRate(locality)} className="min-h-11 w-full"><Pencil aria-hidden="true" />{locality.rate ? 'Sửa phí' : 'Cấu hình phí'}</Button></div>
                </li>
              ))}
            </ul>
            </>}
            <ListPagination page={Math.min(localityPage, localityTotalPages)} pageSize={localityPageSize} totalItems={visibleLocalities.length} label="khu vực giao hàng" pageSizeOptions={[10, 20, 50]} onPageSizeChange={(size) => patchListQuery(setSearchParams, { localitySize: size }, 'localityPage')} onPageChange={(nextPage) => patchListQuery(setSearchParams, { localityPage: nextPage }, null)} />
          </>
        )}
      </section>

      <section aria-labelledby="shipping-groups-heading" className="grid gap-4 border border-line bg-surface p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3"><Truck aria-hidden="true" className="mt-1 size-5 text-forest" /><div><h2 id="shipping-groups-heading" className="text-lg font-semibold text-ink">Nhóm vận chuyển</h2><p className="mt-1 text-sm leading-6 text-secondary-text">Phụ phí được tính theo từng sản phẩm trong đơn.</p></div></div>
          <Button type="button" variant="secondary" onClick={openCreateGroup} disabled={busy} className="min-h-11"><Plus aria-hidden="true" />Thêm nhóm</Button>
        </div>
        <ListSearchForm id="shipping-group-search" label="Tìm mã hoặc tên nhóm" value={groupDraft.q} onChange={(q) => setGroupDraft((current) => ({ ...current, q }))} placeholder="Nhập mã hoặc tên" onSubmit={applyGroupFilters} onClear={clearGroupFilters} clearDisabled={!groupDraft.q && groupDraft.active === 'all' && !groupQuery && groupActive === 'all' && !searchParams.has('groupPage')} className="border-y border-line py-4" fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_minmax(12rem,.5fr)]">
          <FormField id="shipping-group-active-filter" label="Trạng thái nhóm"><Select value={groupDraft.active} onValueChange={(active) => setGroupDraft((current) => ({ ...current, active }))}><SelectTrigger id="shipping-group-active-filter" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="active">Đang hoạt động</SelectItem><SelectItem value="inactive">Ngừng hoạt động</SelectItem></SelectContent></Select></FormField>
        </ListSearchForm>
        {loading && <p role="status" aria-live="polite" className="text-sm text-secondary-text">Đang tải nhóm vận chuyển…</p>}
        {!loading && groupTotalItems === 0 && !groupQuery && groupActive === 'all' && <p className="border-y border-line py-5 text-sm text-secondary-text">Chưa có nhóm vận chuyển. Bạn có thể thêm nhóm cho các SKU đủ điều kiện.</p>}
        {!loading && groupTotalItems === 0 && (groupQuery || groupActive !== 'all') && <p className="border-y border-line py-5 text-sm text-secondary-text">Không tìm thấy nhóm vận chuyển phù hợp.</p>}
        {!loading && groups.length > 0 && (
          <>
            <div className="hidden overflow-x-auto border-y border-line md:block">
              <table className="w-full min-w-[38rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-secondary-text"><tr><th className="px-4 py-3 font-medium">Mã nhóm</th><th className="px-4 py-3 font-medium">Tên nhóm</th><th className="px-4 py-3 font-medium">Phụ phí/đơn vị</th><th className="px-4 py-3 font-medium">Trạng thái</th><th className="px-4 py-3 text-right font-medium">Thao tác</th></tr></thead>
                <tbody className="divide-y divide-line">{pageGroups.map((group) => <tr key={group.id}>
                  <td className="px-4 py-4 text-ink">{group.code}</td><td className="px-4 py-4 font-medium text-ink">{group.name}{group.demoOnly && <span className="ml-2 inline-flex min-h-6 items-center rounded-full bg-surface-muted px-2 text-xs font-medium text-secondary-text">Mẫu demo</span>}</td><td className="px-4 py-4 text-ink">{formatVnd(group.perUnitSurchargeVnd)}</td>
                  <td className="px-4 py-4"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${group.isActive ? 'bg-surface-success text-success' : 'bg-surface-muted text-secondary-text'}`}>{group.isActive ? 'Đang hoạt động' : 'Đã tắt'}</span></td>
                  <td className="px-4 py-3 text-right"><Button type="button" variant="outline" onClick={() => openEditGroup(group)} className="min-h-11"><Pencil aria-hidden="true" />Sửa</Button></td>
                </tr>)}</tbody>
              </table>
            </div>
            <ul className="grid gap-3 p-0 md:hidden">{pageGroups.map((group) => <li key={group.id} className="list-none border border-line bg-surface p-4">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                <div><dt className="text-xs text-secondary-text">Mã nhóm</dt><dd className="mt-1 break-all text-sm text-ink">{group.code}</dd></div><div><dt className="text-xs text-secondary-text">Tên nhóm</dt><dd className="mt-1 break-words text-sm font-medium text-ink">{group.name}</dd></div>
                <div><dt className="text-xs text-secondary-text">Phụ phí/đơn vị</dt><dd className="mt-1 text-sm text-ink">{formatVnd(group.perUnitSurchargeVnd)}{group.demoOnly && <span className="mt-1 block text-xs text-secondary-text">Mẫu demo, chưa phải mức phí kinh doanh được duyệt</span>}</dd></div><div><dt className="text-xs text-secondary-text">Trạng thái</dt><dd className="mt-1 text-sm text-ink">{group.isActive ? 'Đang hoạt động' : 'Đã tắt'}</dd></div>
              </dl><div className="mt-3 border-t border-line pt-3"><Button type="button" variant="outline" onClick={() => openEditGroup(group)} className="min-h-11 w-full"><Pencil aria-hidden="true" />Sửa</Button></div>
            </li>)}</ul>
          </>
        )}
        {!loading && <ListPagination page={Math.min(groupPage, groupTotalPages)} pageSize={groupPageSize} totalItems={groupTotalItems} label="nhóm vận chuyển" pageSizeOptions={groupTotalItems > 10 ? [10, 20, 50] : undefined} onPageSizeChange={(size) => patchListQuery(setSearchParams, { groupSize: size }, 'groupPage')} onPageChange={(nextPage) => patchListQuery(setSearchParams, { groupPage: nextPage }, null)} showOnlyWhenMultiplePages={groupTotalItems <= 10} />}
      </section>

      <ShippingGroupDialog open={groupDialogOpen} group={editingGroup} busy={busy} onOpenChange={setGroupDialogOpen} onSave={saveGroup} />
      <ShippingRateDialog open={rateDialogOpen} locality={editingLocality} busy={busy} onOpenChange={setRateDialogOpen} onSave={saveRate} />
    </div>
  );
}

function ShippingGroupDialog({ open, group, busy, onOpenChange, onSave }: {
  open: boolean;
  group: ShippingGroupDto | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (draft: GroupDraft) => Promise<void>;
}) {
  const initial: GroupDraft = group ? {
    code: group.code,
    name: group.name,
    description: group.description ?? '',
    perUnitSurchargeVnd: group.perUnitSurchargeVnd,
    isActive: group.isActive,
  } : emptyGroup;
  const [draft, setDraft] = useState<GroupDraft>(initial);
  const [discardPrompt, setDiscardPrompt] = useState(false);
  const initialValue = useRef(JSON.stringify(initial));
  const isDirty = JSON.stringify(draft) !== initialValue.current;

  useEffect(() => {
    const next: GroupDraft = group ? { code: group.code, name: group.name, description: group.description ?? '', perUnitSurchargeVnd: group.perUnitSurchargeVnd, isActive: group.isActive } : emptyGroup;
    initialValue.current = JSON.stringify(next);
    setDraft(next);
    setDiscardPrompt(false);
  }, [group, open]);

  function requestClose() {
    if (busy) return;
    if (isDirty) { setDiscardPrompt(true); return; }
    onOpenChange(false);
  }

  function closeDiscarded() {
    setDraft(initial);
    setDiscardPrompt(false);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) requestClose(); else onOpenChange(true); }}>
      <DialogContent className="w-[min(34rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6" onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} onInteractOutside={(event) => { if (busy) event.preventDefault(); }}>
        <DialogHeader><DialogTitle>{group ? 'Sửa nhóm vận chuyển' : 'Thêm nhóm vận chuyển'}</DialogTitle><DialogDescription>Mỗi nhóm xác định phụ phí cho từng sản phẩm trong đơn.</DialogDescription></DialogHeader>
        <form onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void onSave(draft); }} className="grid gap-4">
          {discardPrompt && <DiscardChangesPrompt onContinue={() => setDiscardPrompt(false)} onDiscard={closeDiscarded} />}
          <FormField id="shipping-group-code" label="Mã nhóm"><Input id="shipping-group-code" required maxLength={80} value={draft.code} disabled={busy} onChange={(event) => setDraft((current) => ({ ...current, code: event.target.value }))} /></FormField>
          <FormField id="shipping-group-name" label="Tên nhóm"><Input id="shipping-group-name" required maxLength={120} value={draft.name} disabled={busy} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} /></FormField>
          <FormField id="shipping-group-description" label="Mô tả (không bắt buộc)"><Input id="shipping-group-description" maxLength={500} value={draft.description} disabled={busy} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} /></FormField>
          <FormField id="shipping-group-surcharge" label="Phụ phí mỗi đơn vị (VND)"><Input id="shipping-group-surcharge" required inputMode="numeric" pattern="0|[1-9][0-9]*" value={draft.perUnitSurchargeVnd} disabled={busy} onChange={(event) => setDraft((current) => ({ ...current, perUnitSurchargeVnd: event.target.value }))} /><p className="text-xs leading-5 text-secondary-text">Nhập số nguyên không âm; 0 được chấp nhận khi cấu hình rõ.</p></FormField>
          <FormField id="shipping-group-active" label="Trạng thái"><Select value={draft.isActive ? 'active' : 'inactive'} onValueChange={(value) => setDraft((current) => ({ ...current, isActive: value === 'active' }))} disabled={busy}><SelectTrigger id="shipping-group-active" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">Đang hoạt động</SelectItem><SelectItem value="inactive">Đã tắt</SelectItem></SelectContent></Select></FormField>
          <DialogFooter className="border-t border-line pt-4"><Button type="button" variant="outline" disabled={busy} onClick={requestClose}>Hủy</Button><Button type="submit" disabled={busy || !draft.code.trim() || !draft.name.trim() || !/^(0|[1-9]\d*)$/.test(draft.perUnitSurchargeVnd)}>{busy ? 'Đang lưu…' : group ? 'Lưu thay đổi' : 'Thêm nhóm'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ShippingRateDialog({ open, locality, busy, onOpenChange, onSave }: {
  open: boolean;
  locality: AdminShippingLocality | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (draft: RateDraft) => Promise<void>;
}) {
  const initial: RateDraft = { baseFeeVnd: locality?.rate?.baseFeeVnd ?? '', isServed: locality?.rate?.isServed ?? true };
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
    if (isDirty) { setDiscardPrompt(true); return; }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) requestClose(); else onOpenChange(true); }}>
      <DialogContent className="w-[min(32rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6" onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} onInteractOutside={(event) => { if (busy) event.preventDefault(); }}>
        <DialogHeader><DialogTitle>{locality?.rate ? 'Sửa phí giao hàng' : 'Cấu hình phí giao hàng'}</DialogTitle><DialogDescription>{locality?.name} · {locality?.sourceLocalityCode}</DialogDescription></DialogHeader>
        <form onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void onSave(draft); }} className="grid gap-4">
          {discardPrompt && <DiscardChangesPrompt onContinue={() => setDiscardPrompt(false)} onDiscard={() => { setDraft(initial); setDiscardPrompt(false); onOpenChange(false); }} />}
          <FormField id="shipping-base-fee" label="Phí nền (VND)"><Input id="shipping-base-fee" required inputMode="numeric" pattern="0|[1-9][0-9]*" value={draft.baseFeeVnd} disabled={busy} onChange={(event) => setDraft((current) => ({ ...current, baseFeeVnd: event.target.value }))} /><p className="text-xs leading-5 text-secondary-text">Nhập 0 nếu tỉnh/thành này được giao miễn phí.</p></FormField>
          <FormField id="shipping-rate-served" label="Trạng thái phục vụ"><Select value={draft.isServed ? 'served' : 'not-served'} onValueChange={(value) => setDraft((current) => ({ ...current, isServed: value === 'served' }))} disabled={busy}><SelectTrigger id="shipping-rate-served" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="served">Đang phục vụ</SelectItem><SelectItem value="not-served">Chưa phục vụ</SelectItem></SelectContent></Select></FormField>
          <DialogFooter className="border-t border-line pt-4"><Button type="button" variant="outline" disabled={busy} onClick={requestClose}>Hủy</Button><Button type="submit" disabled={busy || !/^(0|[1-9]\d*)$/.test(draft.baseFeeVnd)}>{busy ? 'Đang lưu…' : 'Lưu cấu hình'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
