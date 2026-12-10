import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ClipboardPlus, X } from 'lucide-react';
import { useSearchParams } from 'react-router';
import {
  AuthApiError,
  cancelOpeningBalance,
  getAdminInventoryBalances,
  getOpeningBalances,
  postOpeningBalance,
  saveOpeningBalance,
  type InventoryBalanceItem,
  type InventoryOpeningVoucher,
} from '../api';
import FormField from '../components/FormField';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import DiscardChangesPrompt from '../components/DiscardChangesPrompt';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import AdminTableActions from '../components/AdminTableActions';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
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
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import useListFilterDraft from '../lib/useListFilterDraft';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../lib/list-query';
import { formatVariantAttributes } from '../catalog/variant-attributes';

function todayInput(): string {
  const today = new Date();
  return new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(new Date(value));
}

export default function InventoryOpeningPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedVariantId = searchParams.get('variantId') ?? '';
  const pendingQuery = searchParams.get('pendingQ') ?? '';
  const pendingPage = readPositivePage(searchParams.get('pendingPage'));
  const pendingSize = readAdminPageSize(searchParams.get('pendingSize'));
  const draftQuery = searchParams.get('draftQ') ?? '';
  const draftFrom = searchParams.get('draftFrom') ?? '';
  const draftTo = searchParams.get('draftTo') ?? '';
  const draftPage = readPositivePage(searchParams.get('draftPage'));
  const draftSize = readAdminPageSize(searchParams.get('draftSize'));
  const [pendingFilterDraft, setPendingFilterDraft] = useListFilterDraft({ q: pendingQuery });
  const [openingDraftFilters, setOpeningDraftFilters] = useListFilterDraft({
    q: draftQuery,
    from: draftFrom,
    to: draftTo,
  });
  const [pendingBalances, setPendingBalances] = useState<InventoryBalanceItem[]>([]);
  const [drafts, setDrafts] = useState<InventoryOpeningVoucher[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [pendingPageSize, setPendingPageSize] = useState(12);
  const [draftTotal, setDraftTotal] = useState(0);
  const [draftPageSize, setDraftPageSize] = useState(12);
  const [selectedVariantId, setSelectedVariantId] = useState(requestedVariantId);
  const [quantity, setQuantity] = useState('0');
  const [countSource, setCountSource] = useState('');
  const [note, setNote] = useState('');
  const [countDate, setCountDate] = useState(todayInput());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [confirmPostId, setConfirmPostId] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState('');
  const [entryDialogOpen, setEntryDialogOpen] = useState(false);
  const [confirmEntryDiscard, setConfirmEntryDiscard] = useState(false);
  const [entryDirty, setEntryDirty] = useState(false);
  const actionTriggerRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const openingQuantityRef = useRef<HTMLInputElement | null>(null);
  const autoOpenedRef = useRef(false);
  const requestSequenceRef = useRef(0);
  const navigationGuard = useUnsavedNavigationGuard(entryDialogOpen && entryDirty);

  const selectedVariant = useMemo(
    () => pendingBalances.find((item) => item.variantId === selectedVariantId),
    [pendingBalances, selectedVariantId],
  );

  const loadPage = useCallback(async () => {
    const requestId = ++requestSequenceRef.current;
    setLoading(true);
    setError('');
    setListError('');
    try {
      const [balancesResult, draftsResult] = await Promise.all([
        getAdminInventoryBalances({
          openingStatus: 'OPENING_PENDING',
          q: pendingQuery || undefined,
          page: pendingPage,
          limit: pendingSize,
        }),
        getOpeningBalances({
          q: draftQuery || undefined,
          status: 'DRAFT',
          from: draftFrom || undefined,
          to: draftTo || undefined,
          page: draftPage,
          limit: draftSize,
        }),
      ]);
      if (requestId !== requestSequenceRef.current) return;
      setPendingBalances(balancesResult.items);
      setPendingTotal(balancesResult.totalItems);
      setPendingPageSize(balancesResult.pageSize);
      setDrafts(draftsResult.items);
      setDraftTotal(draftsResult.totalItems);
      setDraftPageSize(draftsResult.pageSize);
      if (balancesResult.page !== pendingPage)
        patchListQuery(setSearchParams, { pendingPage: balancesResult.page }, null);
      if (draftsResult.page !== draftPage)
        patchListQuery(setSearchParams, { draftPage: draftsResult.page }, null);
      if (requestedVariantId && balancesResult.items.some((item) => item.variantId === requestedVariantId)) {
        setSelectedVariantId(requestedVariantId);
        if (!autoOpenedRef.current) {
          autoOpenedRef.current = true;
          setEntryDirty(false);
          setEntryDialogOpen(true);
        }
      } else if (!selectedVariantId && balancesResult.items[0]) {
        setSelectedVariantId(balancesResult.items[0].variantId);
      }
    } catch (caught) {
      if (requestId !== requestSequenceRef.current) return;
      setListError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Chưa tải được tồn đầu kỳ. Kiểm tra kết nối rồi thử lại.',
      );
    } finally {
      if (requestId === requestSequenceRef.current) setLoading(false);
    }
  }, [
    requestedVariantId,
    selectedVariantId,
    pendingQuery,
    pendingPage,
    pendingSize,
    draftQuery,
    draftFrom,
    draftTo,
    draftPage,
    draftSize,
    setSearchParams,
  ]);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  function openEntry(variantId: string, trigger: HTMLElement) {
    actionTriggerRef.current = trigger;
    setSelectedVariantId(variantId);
    setQuantity('0');
    setCountSource('');
    setNote('');
    setCountDate(todayInput());
    setEntryDirty(false);
    setConfirmEntryDiscard(false);
    setEntryDialogOpen(true);
  }

  function requestEntryClose() {
    if (saving) return;
    if (entryDirty) {
      setConfirmEntryDiscard(true);
      return;
    }
    setEntryDialogOpen(false);
  }

  function discardEntry() {
    setQuantity('0');
    setCountSource('');
    setNote('');
    setEntryDirty(false);
    setConfirmEntryDiscard(false);
    setEntryDialogOpen(false);
  }

  function restoreFocus() {
    const trigger = actionTriggerRef.current;
    const fallback = returnFocusRef.current;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const target = trigger?.isConnected && trigger.getClientRects().length > 0 ? trigger : fallback;
        target?.focus();
      }),
    );
  }

  async function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!selectedVariant) {
      setError('Chọn SKU đang chờ ghi nhận tồn đầu kỳ.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const receivedAt = new Date(`${countDate}T12:00:00.000Z`).toISOString();
      const voucher = await saveOpeningBalance({
        receivedAt,
        note,
        lines: [{ variantId: selectedVariant.variantId, quantity, countSource, note }],
      });
      toast.success({
        title: 'Thành công',
        message: `Đã tạo bản nháp tồn đầu kỳ cho ${selectedVariant.sku}.`,
      });
      setQuantity('0');
      setCountSource('');
      setNote('');
      setEntryDirty(false);
      setConfirmEntryDiscard(false);
      setEntryDialogOpen(false);
      await loadPage();
      setSelectedVariantId(voucher.lines[0]?.variantId ?? '');
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Chưa tạo được bản nháp. Kiểm tra thông tin rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function confirmPosting(voucherId: string) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const voucher = await postOpeningBalance(voucherId);
      toast.success({ title: 'Thành công', message: `Đã ghi sổ tồn đầu kỳ ${voucher.receiptCode}.` });
      setConfirmPostId('');
      await loadPage();
    } catch (caught) {
      setError(
        caught instanceof AuthApiError ? caught.message : 'Chưa ghi sổ được. Tải lại tồn kho rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function confirmCancellation(voucherId: string, version: number) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await cancelOpeningBalance(voucherId, version, 'Hủy bản nháp tồn đầu kỳ');
      toast.success({ title: 'Thành công', message: 'Đã hủy bản nháp tồn đầu kỳ. Số dư chưa thay đổi.' });
      setConfirmCancelId('');
      await loadPage();
    } catch (caught) {
      setError(
        caught instanceof AuthApiError ? caught.message : 'Chưa hủy được bản nháp. Tải lại rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="inventory-opening-heading" className="min-w-0">
      <header
        ref={returnFocusRef}
        tabIndex={-1}
        className="focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <SectionHeading
          level="h1"
          icon={<ClipboardPlus className="size-4" />}
          titleId="inventory-opening-heading"
          title="Ghi tồn đầu kỳ"
          description="Ghi nhận số đếm thực tế một lần cho từng SKU trước khi lập phiếu nhập hoặc xuất."
          className="mb-0"
        />
      </header>

      {error && (
        <FormMessage
          title="Chưa hoàn tất thao tác kho"
          message={error}
          className="mt-5"
          action={
            <Button type="button" variant="outline" disabled={saving} onClick={() => void loadPage()}>
              Thử lại
            </Button>
          }
        />
      )}
      <div className="mt-6 grid min-w-0 gap-6">
        <section
          className="min-w-0 border border-border bg-surface p-4 sm:p-6"
          aria-labelledby="opening-pending-heading"
        >
          <h2 id="opening-pending-heading" className="text-lg font-semibold text-ink">
            SKU chờ ghi tồn đầu kỳ
          </h2>
          <p className="mt-1 text-sm leading-6 text-secondary-text">
            Ghi nhận số đếm thực tế cho từng SKU. Số 0 hợp lệ nếu đã kiểm kê và không còn hàng.
          </p>
          <ListSearchForm
            id="opening-pending-search"
            label="Tìm theo SKU, tên hoặc mã sản phẩm"
            value={pendingFilterDraft.q}
            onChange={(q) => setPendingFilterDraft({ q })}
            placeholder="Nhập SKU hoặc tên"
            className="mt-4 border-y border-line py-4"
            fieldsClassName="sm:grid-cols-[minmax(14rem,1fr)]"
            onSubmit={(event) => {
              event.preventDefault();
              const next = pendingFilterDraft.q.trim();
              setPendingFilterDraft({ q: next });
              if (next !== pendingQuery || pendingPage !== 1 || searchParams.has('pendingPage'))
                patchListQuery(setSearchParams, { pendingQ: next || undefined }, 'pendingPage');
            }}
            onClear={() => {
              setPendingFilterDraft({ q: '' });
              if (pendingQuery || searchParams.has('pendingPage'))
                patchListQuery(setSearchParams, { pendingQ: undefined }, 'pendingPage');
            }}
            clearDisabled={!pendingFilterDraft.q && !pendingQuery}
          />
          <div className="mt-4 w-full overflow-x-auto border-y border-border">
            <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
              <thead className="bg-surface-muted text-secondary-text">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    SKU
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Sản phẩm / thuộc tính
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={3} className="p-4">
                      <LoadingStatus>Đang tải tồn đầu kỳ…</LoadingStatus>
                    </td>
                  </tr>
                ) : listError ? (
                  <tr>
                    <td colSpan={3} className="p-4">
                      <FormMessage
                        title="Chưa tải được tồn đầu kỳ"
                        message={listError}
                        action={
                          <Button type="button" variant="outline" onClick={() => void loadPage()}>
                            Thử lại
                          </Button>
                        }
                      />
                    </td>
                  </tr>
                ) : pendingBalances.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="p-4 text-secondary-text">
                      {pendingQuery
                        ? 'Không tìm thấy SKU phù hợp.'
                        : 'Tất cả SKU hiện có đã được ghi nhận tồn đầu kỳ.'}
                    </td>
                  </tr>
                ) : (
                  pendingBalances.map((item) => (
                    <tr key={item.variantId}>
                      <td className="px-4 py-4 font-semibold text-ink">{item.sku}</td>
                      <td className="px-4 py-4">
                        {item.productName} · {formatVariantAttributes(item.attributes, item.attributeLabels)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <AdminTableActions
                          recordLabel={`SKU ${item.sku}`}
                          primary={
                            <Button
                              type="button"
                              variant="outline"
                              onClick={(event) => openEntry(item.variantId, event.currentTarget)}
                            >
                              Ghi số đếm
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
              page={pendingPage}
              pageSize={pendingPageSize}
              totalItems={pendingTotal}
              label="SKU chờ tồn đầu kỳ"
              alwaysShowControls
              pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
              onPageSizeChange={(pendingSize) =>
                patchListQuery(setSearchParams, { pendingSize }, 'pendingPage')
              }
              onPageChange={(nextPage) => patchListQuery(setSearchParams, { pendingPage: nextPage }, null)}
            />
          )}
        </section>

        <section
          className="min-w-0 border border-border bg-surface p-4 sm:p-6"
          aria-labelledby="opening-drafts-heading"
        >
          <h2 id="opening-drafts-heading" className="text-lg font-semibold text-ink">
            Phiếu tồn đầu kỳ đang chờ
          </h2>
          <ListSearchForm
            id="opening-draft-search"
            label="Tìm mã phiếu hoặc SKU"
            value={openingDraftFilters.q}
            onChange={(q) => setOpeningDraftFilters((current) => ({ ...current, q }))}
            placeholder="Nhập mã phiếu hoặc SKU"
            className="mt-4 border-y border-line py-4"
            fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(14rem,1fr)_minmax(10rem,.5fr)_minmax(10rem,.5fr)]"
            onSubmit={(event) => {
              event.preventDefault();
              const next = { ...openingDraftFilters, q: openingDraftFilters.q.trim() };
              setOpeningDraftFilters(next);
              if (
                next.q === draftQuery &&
                next.from === draftFrom &&
                next.to === draftTo &&
                draftPage === 1 &&
                !searchParams.has('draftPage')
              )
                return;
              patchListQuery(
                setSearchParams,
                {
                  draftQ: next.q || undefined,
                  draftFrom: next.from || undefined,
                  draftTo: next.to || undefined,
                },
                'draftPage',
              );
            }}
            onClear={() => {
              setOpeningDraftFilters({ q: '', from: '', to: '' });
              if (draftQuery || draftFrom || draftTo || searchParams.has('draftPage'))
                patchListQuery(
                  setSearchParams,
                  { draftQ: undefined, draftFrom: undefined, draftTo: undefined },
                  'draftPage',
                );
            }}
            clearDisabled={
              !openingDraftFilters.q &&
              !openingDraftFilters.from &&
              !openingDraftFilters.to &&
              !draftQuery &&
              !draftFrom &&
              !draftTo
            }
          >
            <FormField id="opening-draft-from" label="Ngày kiểm kê từ">
              <Input
                id="opening-draft-from"
                type="date"
                value={openingDraftFilters.from}
                onChange={(event) =>
                  setOpeningDraftFilters((current) => ({ ...current, from: event.target.value }))
                }
              />
            </FormField>
            <FormField id="opening-draft-to" label="Ngày kiểm kê đến">
              <Input
                id="opening-draft-to"
                type="date"
                value={openingDraftFilters.to}
                onChange={(event) =>
                  setOpeningDraftFilters((current) => ({ ...current, to: event.target.value }))
                }
              />
            </FormField>
          </ListSearchForm>
          <div className="mt-4 w-full overflow-x-auto border-y border-border">
            <table className="w-full min-w-[55rem] border-collapse text-left text-sm">
              <thead className="bg-surface-muted text-secondary-text">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Mã phiếu
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Ngày kiểm kê
                  </th>
                  <th scope="col" className="px-4 py-3">
                    SKU / số lượng
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Trạng thái
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="p-4">
                      <LoadingStatus>Đang tải phiếu tồn đầu kỳ…</LoadingStatus>
                    </td>
                  </tr>
                ) : listError ? (
                  <tr>
                    <td colSpan={5} className="p-4">
                      <FormMessage
                        title="Chưa tải được phiếu tồn đầu kỳ"
                        message={listError}
                        action={
                          <Button type="button" variant="outline" onClick={() => void loadPage()}>
                            Thử lại
                          </Button>
                        }
                      />
                    </td>
                  </tr>
                ) : drafts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-secondary-text">
                      {draftQuery || draftFrom || draftTo
                        ? 'Không tìm thấy phiếu tồn đầu kỳ phù hợp.'
                        : 'Chưa có bản nháp tồn đầu kỳ.'}
                    </td>
                  </tr>
                ) : (
                  drafts.map((voucher) => (
                    <tr key={voucher.id}>
                      <td className="px-4 py-4 font-semibold text-ink">{voucher.receiptCode}</td>
                      <td className="px-4 py-4">{dateLabel(voucher.receivedAt)}</td>
                      <td className="px-4 py-4">
                        {voucher.lines.map((line) => `${line.skuSnapshot}: ${line.quantity}`).join(', ')}
                      </td>
                      <td className="px-4 py-4">Bản nháp</td>
                      <td className="px-4 py-3 text-right">
                        <AdminTableActions
                          recordLabel={`Phiếu ${voucher.receiptCode}`}
                          onMenuOpen={(trigger) => {
                            actionTriggerRef.current = trigger;
                          }}
                          disabled={saving}
                          primary={
                            <Button
                              type="button"
                              disabled={saving}
                              onClick={(event) => {
                                actionTriggerRef.current = event.currentTarget;
                                setConfirmCancelId('');
                                setConfirmPostId(voucher.id);
                              }}
                            >
                              Ghi sổ
                            </Button>
                          }
                          menuActions={[
                            {
                              label: 'Hủy bản nháp',
                              icon: <X />,
                              destructive: true,
                              disabled: saving,
                              onSelect: () => {
                                setConfirmPostId('');
                                setConfirmCancelId(voucher.id);
                              },
                            },
                          ]}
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
              page={draftPage}
              pageSize={draftPageSize}
              totalItems={draftTotal}
              label="phiếu tồn đầu kỳ"
              alwaysShowControls
              pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
              onPageSizeChange={(draftSize) => patchListQuery(setSearchParams, { draftSize }, 'draftPage')}
              onPageChange={(nextPage) => patchListQuery(setSearchParams, { draftPage: nextPage }, null)}
            />
          )}
        </section>
      </div>
      <Dialog
        open={entryDialogOpen}
        onOpenChange={(open) => {
          if (open) setEntryDialogOpen(true);
          else requestEntryClose();
        }}
      >
        <DialogContent
          className="w-[min(34rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
          onEscapeKeyDown={(event) => {
            if (saving) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (saving) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
        >
          <DialogHeader className="relative gap-2 pr-12">
            <DialogTitle>Ghi số đếm tồn đầu kỳ</DialogTitle>
            <DialogDescription>
              Tạo bản nháp theo số kiểm kê thực tế. Chỉ ghi sổ mới cập nhật tồn kho.
            </DialogDescription>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Đóng hộp thoại"
              title="Đóng"
              disabled={saving}
              onClick={requestEntryClose}
              className="absolute right-0 top-0"
            >
              <X aria-hidden="true" />
            </Button>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(event) => void submitDraft(event)} aria-busy={saving}>
            <div className="grid min-w-0 gap-2">
              <label htmlFor="opening-variant" className="text-sm font-medium text-ink">
                SKU đang chờ ghi nhận
              </label>
              <Select
                value={selectedVariantId}
                onValueChange={(value) => {
                  setSelectedVariantId(value);
                  setEntryDirty(true);
                }}
                disabled={saving}
              >
                <SelectTrigger id="opening-variant" className="w-full min-w-0 overflow-hidden">
                  <SelectValue className="min-w-0 truncate" placeholder="Chọn SKU" />
                </SelectTrigger>
                <SelectContent>
                  {pendingBalances.map((item) => (
                    <SelectItem key={item.variantId} value={item.variantId}>
                      {item.sku} — {item.productName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {selectedVariant && (
              <p className="-mt-2 text-sm text-secondary-text">
                {selectedVariant.productName} ·{' '}
                {formatVariantAttributes(selectedVariant.attributes, selectedVariant.attributeLabels)}
              </p>
            )}
            <FormField id="opening-quantity" label="Số lượng đã kiểm kê">
              <Input
                ref={openingQuantityRef}
                id="opening-quantity"
                type="text"
                inputMode="numeric"
                pattern="0|[1-9][0-9]*"
                value={quantity}
                required
                disabled={saving}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  setEntryDirty(true);
                }}
                aria-describedby="opening-quantity-help"
              />
              <p id="opening-quantity-help" className="text-xs leading-5 text-secondary-text">
                Có thể ghi nhận 0 nếu đã kiểm kê và không còn hàng.
              </p>
            </FormField>
            <FormField id="opening-date" label="Ngày kiểm kê">
              <Input
                id="opening-date"
                type="date"
                value={countDate}
                required
                disabled={saving}
                onChange={(event) => {
                  setCountDate(event.target.value);
                  setEntryDirty(true);
                }}
              />
            </FormField>
            <FormField id="opening-source" label="Nguồn kiểm kê">
              <Input
                id="opening-source"
                value={countSource}
                maxLength={300}
                required
                disabled={saving}
                placeholder="Ví dụ: Kiểm kê kho ngày 20/10"
                onChange={(event) => {
                  setCountSource(event.target.value);
                  setEntryDirty(true);
                }}
              />
            </FormField>
            <FormField id="opening-note" label="Ghi chú">
              <Input
                id="opening-note"
                value={note}
                maxLength={1000}
                disabled={saving}
                onChange={(event) => {
                  setNote(event.target.value);
                  setEntryDirty(true);
                }}
              />
            </FormField>
            {confirmEntryDiscard && (
              <DiscardChangesPrompt
                onContinue={() => setConfirmEntryDiscard(false)}
                onDiscard={discardEntry}
              />
            )}
            {saving && <LoadingStatus>Đang tạo bản nháp tồn đầu kỳ…</LoadingStatus>}
            <DialogFooter className="border-t border-line pt-4">
              <Button type="button" variant="outline" disabled={saving} onClick={requestEntryClose}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving || !selectedVariant}>
                {saving ? 'Đang tạo bản nháp…' : 'Tạo bản nháp'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {confirmPostId && drafts.find((voucher) => voucher.id === confirmPostId) && (
        <ConfirmActionDialog
          open
          title="Ghi sổ tồn đầu kỳ?"
          description="Kiểm tra mã phiếu và số đếm trước khi thiết lập tồn thực tế cho các SKU."
          subject={
            <div className="grid gap-1">
              <strong>{drafts.find((voucher) => voucher.id === confirmPostId)?.receiptCode}</strong>
              {drafts
                .find((voucher) => voucher.id === confirmPostId)
                ?.lines.map((line) => (
                  <span key={line.id}>
                    {line.skuSnapshot}: {line.quantity} chiếc
                  </span>
                ))}
            </div>
          }
          impact="Ghi sổ sẽ thiết lập tồn thực tế, bắt đầu lịch sử cho các SKU và để lượng giữ bằng 0. Không thể ghi nhận tồn đầu kỳ lần thứ hai cho cùng SKU."
          confirmLabel="Ghi sổ tồn đầu kỳ"
          pending={saving}
          error={error && <FormMessage title="Chưa ghi sổ được" message={error} />}
          triggerRef={actionTriggerRef}
          fallbackFocusRef={returnFocusRef}
          onOpenChange={(open) => {
            if (!open) setConfirmPostId('');
          }}
          onConfirm={() => void confirmPosting(confirmPostId)}
        />
      )}
      {confirmCancelId && drafts.find((voucher) => voucher.id === confirmCancelId) && (
        <ConfirmActionDialog
          open
          title="Hủy bản nháp tồn đầu kỳ?"
          description="Phiếu này sẽ không thể ghi sổ sau khi bị hủy."
          subject={
            <div className="grid gap-1">
              <strong>{drafts.find((voucher) => voucher.id === confirmCancelId)?.receiptCode}</strong>
              {drafts
                .find((voucher) => voucher.id === confirmCancelId)
                ?.lines.map((line) => (
                  <span key={line.id}>
                    {line.skuSnapshot}: {line.quantity} chiếc
                  </span>
                ))}
            </div>
          }
          impact="Hủy bản nháp không làm thay đổi số dư kho."
          confirmLabel="Xác nhận hủy tồn đầu kỳ"
          destructive
          pending={saving}
          error={error && <FormMessage title="Chưa hủy được phiếu" message={error} />}
          triggerRef={actionTriggerRef}
          fallbackFocusRef={returnFocusRef}
          onOpenChange={(open) => {
            if (!open) setConfirmCancelId('');
          }}
          onConfirm={() => {
            const voucher = drafts.find((item) => item.id === confirmCancelId);
            if (voucher) void confirmCancellation(voucher.id, voucher.version);
          }}
        />
      )}
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title="Tồn đầu kỳ"
        details="Số đếm, ngày kiểm kê, nguồn và ghi chú chưa được lưu thành bản nháp."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={entryDialogOpen ? openingQuantityRef : returnFocusRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </section>
  );
}
