import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { ClipboardCheck, X } from 'lucide-react';
import {
  AuthApiError,
  cancelInventoryAdjustment,
  getAdminInventoryBalances,
  getAdminInventoryMovements,
  getInventoryAdjustments,
  postInventoryAdjustment,
  saveInventoryAdjustment,
  type InventoryAdjustmentVoucher,
  type InventoryBalanceItem,
  type InventoryMovementItem,
} from '../api';
import FormField from '../components/FormField';
import ListSearchForm from '../components/ListSearchForm';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import DiscardChangesPrompt from '../components/DiscardChangesPrompt';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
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
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';
import ListPagination from '../components/ListPagination';
import useListFilterDraft from '../lib/useListFilterDraft';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../lib/list-query';

function adjustmentLabel(adjustment: InventoryAdjustmentVoucher): string {
  return adjustment.kind === 'REVERSAL' ? 'Phiếu đảo' : 'Điều chỉnh kiểm kê';
}

export default function InventoryAdjustmentPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const statusParam = searchParams.get('status') ?? 'all';
  const statusValue = ['DRAFT', 'POSTED', 'CANCELLED'].includes(statusParam) ? statusParam : 'all';
  const status = statusValue === 'all' ? undefined : (statusValue as 'DRAFT' | 'POSTED' | 'CANCELLED');
  const kindParam = searchParams.get('kind') ?? 'all';
  const kindValue = kindParam === 'COUNT_ADJUSTMENT' || kindParam === 'REVERSAL' ? kindParam : 'all';
  const kind = kindValue === 'all' ? undefined : (kindValue as 'COUNT_ADJUSTMENT' | 'REVERSAL');
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const requestedSize = readAdminPageSize(searchParams.get('limit'));
  const [filterDraft, setFilterDraft] = useListFilterDraft({
    q: query,
    status: statusValue,
    kind: kindValue,
    from,
    to,
  });
  const [balances, setBalances] = useState<InventoryBalanceItem[]>([]);
  const [sources, setSources] = useState<InventoryMovementItem[]>([]);
  const [adjustments, setAdjustments] = useState<InventoryAdjustmentVoucher[]>([]);
  const [countVariantId, setCountVariantId] = useState('');
  const [countQuantity, setCountQuantity] = useState('1');
  const [countDirection, setCountDirection] = useState<'INCREASE' | 'DECREASE'>('INCREASE');
  const [countReason, setCountReason] = useState('');
  const [sourceMovementId, setSourceMovementId] = useState('');
  const [reversalReason, setReversalReason] = useState('');
  const [physicalGoodsConfirmed, setPhysicalGoodsConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [confirmPostId, setConfirmPostId] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [adjustmentTotal, setAdjustmentTotal] = useState(0);
  const [adjustmentPageSize, setAdjustmentPageSize] = useState(12);
  const [formDialog, setFormDialog] = useState<'count' | 'reversal' | null>(null);
  const [confirmFormDiscard, setConfirmFormDiscard] = useState(false);
  const [formDirty, setFormDirty] = useState(false);
  const actionTriggerRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const adjustmentReasonRef = useRef<HTMLInputElement | null>(null);
  const reversalReasonRef = useRef<HTMLInputElement | null>(null);
  const requestSequenceRef = useRef(0);
  const navigationGuard = useUnsavedNavigationGuard(formDialog !== null && formDirty);

  function applyAdjustmentFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (
      next.q === query &&
      next.status === statusValue &&
      next.kind === kindValue &&
      next.from === from &&
      next.to === to &&
      page === 1 &&
      !searchParams.has('page')
    )
      return;
    patchListQuery(setSearchParams, {
      q: next.q || undefined,
      status: next.status === 'all' ? undefined : next.status,
      kind: next.kind === 'all' ? undefined : next.kind,
      from: next.from || undefined,
      to: next.to || undefined,
    });
  }

  function clearAdjustmentFilters() {
    setFilterDraft({ q: '', status: 'all', kind: 'all', from: '', to: '' });
    if (!query && statusValue === 'all' && kindValue === 'all' && !from && !to && !searchParams.has('page'))
      return;
    patchListQuery(setSearchParams, {
      q: undefined,
      status: undefined,
      kind: undefined,
      from: undefined,
      to: undefined,
    });
  }

  const sourceMovement = sources.find((movement) => movement.id === sourceMovementId);
  const sourceBalance = sourceMovement
    ? balances.find((balance) => balance.sku === sourceMovement.sku)
    : undefined;
  const sourceQuantity = sourceMovement
    ? (BigInt(sourceMovement.deltaOnHand) < 0n
        ? -BigInt(sourceMovement.deltaOnHand)
        : BigInt(sourceMovement.deltaOnHand)
      ).toString()
    : '';
  const reversalDirection =
    sourceMovement && BigInt(sourceMovement.deltaOnHand) > 0n ? 'DECREASE' : 'INCREASE';

  function openCountDialog(trigger: HTMLElement) {
    actionTriggerRef.current = trigger;
    setCountVariantId(balances[0]?.variantId ?? '');
    setCountQuantity('1');
    setCountDirection('INCREASE');
    setCountReason('');
    setFormDirty(false);
    setConfirmFormDiscard(false);
    setError('');
    setFormDialog('count');
  }

  function openReversalDialog(trigger: HTMLElement) {
    actionTriggerRef.current = trigger;
    setSourceMovementId('');
    setReversalReason('');
    setPhysicalGoodsConfirmed(false);
    setFormDirty(false);
    setConfirmFormDiscard(false);
    setError('');
    setFormDialog('reversal');
  }

  function requestFormClose() {
    if (saving) return;
    if (formDirty) {
      setConfirmFormDiscard(true);
      return;
    }
    setFormDialog(null);
  }

  function discardForm() {
    if (formDialog === 'count') {
      setCountQuantity('1');
      setCountDirection('INCREASE');
      setCountReason('');
    } else {
      setSourceMovementId('');
      setReversalReason('');
      setPhysicalGoodsConfirmed(false);
    }
    setConfirmFormDiscard(false);
    setFormDirty(false);
    setFormDialog(null);
  }

  function restoreFormFocus() {
    const trigger = actionTriggerRef.current;
    const fallback = returnFocusRef.current;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const target = trigger?.isConnected && trigger.getClientRects().length > 0 ? trigger : fallback;
        target?.focus();
      }),
    );
  }

  const loadPage = useCallback(async () => {
    const requestId = ++requestSequenceRef.current;
    setLoading(true);
    setError('');
    setListError('');
    try {
      const [balanceResult, receiptMovements, issueMovements, adjustmentResult] = await Promise.all([
        getAdminInventoryBalances({ openingStatus: 'OPENING_RECORDED', page: 1 }),
        getAdminInventoryMovements({ kind: 'RECEIPT', page: 1 }),
        getAdminInventoryMovements({ kind: 'ISSUE', page: 1 }),
        getInventoryAdjustments({
          q: query || undefined,
          status,
          kind,
          from: from || undefined,
          to: to || undefined,
          page,
          limit: requestedSize,
        }),
      ]);
      if (requestId !== requestSequenceRef.current) return;
      setBalances(balanceResult.items);
      setSources(
        [...receiptMovements.items, ...issueMovements.items].filter(
          (movement) => BigInt(movement.deltaOnHand) !== 0n,
        ),
      );
      setAdjustments(adjustmentResult.items);
      setAdjustmentTotal(adjustmentResult.totalItems);
      setAdjustmentPageSize(adjustmentResult.pageSize);
      if (adjustmentResult.page !== page)
        patchListQuery(setSearchParams, { page: adjustmentResult.page }, null);
      if (!countVariantId && balanceResult.items[0]) setCountVariantId(balanceResult.items[0].variantId);
    } catch (caught) {
      if (requestId !== requestSequenceRef.current) return;
      setListError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Chưa tải được danh sách điều chỉnh. Kiểm tra kết nối rồi thử lại.',
      );
    } finally {
      if (requestId === requestSequenceRef.current) setLoading(false);
    }
  }, [countVariantId, query, status, kind, from, to, page, requestedSize, setSearchParams]);

  useEffect(() => {
    void loadPage();
  }, [loadPage, reloadKey]);

  async function createCountAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const adjustment = await saveInventoryAdjustment({
        kind: 'COUNT_ADJUSTMENT',
        reason: countReason.trim(),
        lines: [{ variantId: countVariantId, quantity: countQuantity, direction: countDirection }],
      });
      toast.success({ title: 'Thành công', message: `Đã tạo bản nháp ${adjustment.adjustmentCode}.` });
      setCountReason('');
      setFormDirty(false);
      setConfirmFormDiscard(false);
      setFormDialog(null);
      await loadPage();
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Chưa tạo được bản nháp điều chỉnh. Kiểm tra thông tin rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function createReversal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!sourceMovement || !sourceBalance) {
      setError('Chọn dòng lịch sử đã ghi sổ cần đảo.');
      return;
    }
    if (!reversalReason.trim()) {
      setError('Nhập lý do đảo phiếu.');
      return;
    }
    if (sourceMovement.kind === 'ISSUE' && !physicalGoodsConfirmed) {
      setError('Xác nhận hàng đã thực sự có lại trong kho trước khi tạo phiếu đảo.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const adjustment = await saveInventoryAdjustment({
        kind: 'REVERSAL',
        reason: reversalReason.trim(),
        sourceVoucherId: sourceMovement.voucherId,
        sourceLineId: sourceMovement.voucherLineId,
        lines: [
          {
            variantId: sourceBalance.variantId,
            quantity: sourceQuantity,
            direction: reversalDirection,
            physicalGoodsConfirmed,
          },
        ],
      });
      toast.success({ title: 'Thành công', message: `Đã tạo bản nháp đảo ${adjustment.adjustmentCode}.` });
      setReversalReason('');
      setPhysicalGoodsConfirmed(false);
      setFormDirty(false);
      setConfirmFormDiscard(false);
      setFormDialog(null);
      await loadPage();
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Chưa tạo được bản nháp đảo. Kiểm tra dòng nguồn rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function postDraft(adjustmentId: string) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const posted = await postInventoryAdjustment(adjustmentId);
      toast.success({
        title: 'Thành công',
        message: `Đã ghi sổ ${adjustmentLabel(posted).toLowerCase()} ${posted.adjustmentCode}.`,
      });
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

  async function cancelDraft(adjustmentId: string, version: number) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await cancelInventoryAdjustment(adjustmentId, version, 'Hủy bản nháp điều chỉnh');
      toast.success({ title: 'Thành công', message: 'Đã hủy bản nháp điều chỉnh. Số dư kho chưa thay đổi.' });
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
    <section aria-labelledby="inventory-adjustment-heading" className="min-w-0">
      <header
        ref={returnFocusRef}
        tabIndex={-1}
        className="flex flex-wrap items-end justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <SectionHeading
          level="h1"
          icon={<ClipboardCheck className="size-4" />}
          titleId="inventory-adjustment-heading"
          title="Điều chỉnh và đảo phiếu"
          description="Chứng từ đã ghi sổ không bị sửa. Ghi nhận sai lệch bằng lý do và nguồn đối chiếu."
          className="mb-0"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={(event) => openCountDialog(event.currentTarget)}
            disabled={loading || saving}
            className="min-h-11"
          >
            Điều chỉnh theo kiểm kê
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={(event) => openReversalDialog(event.currentTarget)}
            disabled={loading || saving}
            className="min-h-11"
          >
            Đảo dòng đã ghi sổ
          </Button>
        </div>
      </header>
      {error && (
        <FormMessage
          title="Chưa hoàn tất thao tác kho"
          message={error}
          className="mt-5"
          action={
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Tải lại
            </Button>
          }
        />
      )}
      <section
        className="mt-6 border border-border bg-surface p-4 sm:p-6"
        aria-labelledby="adjustments-list-heading"
      >
        <h2 id="adjustments-list-heading" className="text-lg font-semibold text-ink">
          Phiếu điều chỉnh đã tạo
        </h2>
        <ListSearchForm
          id="adjustment-search"
          label="Tìm mã phiếu hoặc SKU"
          value={filterDraft.q}
          onChange={(q) => setFilterDraft((current) => ({ ...current, q }))}
          placeholder="Nhập mã phiếu hoặc SKU"
          onSubmit={applyAdjustmentFilters}
          onClear={clearAdjustmentFilters}
          clearDisabled={
            !filterDraft.q &&
            filterDraft.status === 'all' &&
            filterDraft.kind === 'all' &&
            !filterDraft.from &&
            !filterDraft.to &&
            !query &&
            statusValue === 'all' &&
            kindValue === 'all' &&
            !from &&
            !to
          }
          className="mt-4 border-y border-line py-4"
          fieldsClassName="sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(14rem,1fr)_minmax(11rem,.5fr)_minmax(11rem,.5fr)_minmax(10rem,.45fr)_minmax(10rem,.45fr)]"
        >
          <FormField id="adjustment-status-filter" label="Trạng thái">
            <Select
              value={filterDraft.status}
              onValueChange={(status) => setFilterDraft((current) => ({ ...current, status }))}
            >
              <SelectTrigger id="adjustment-status-filter" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
                <SelectItem value="DRAFT">Bản nháp</SelectItem>
                <SelectItem value="POSTED">Đã ghi sổ</SelectItem>
                <SelectItem value="CANCELLED">Đã hủy</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="adjustment-kind-filter" label="Loại phiếu">
            <Select
              value={filterDraft.kind}
              onValueChange={(kind) => setFilterDraft((current) => ({ ...current, kind }))}
            >
              <SelectTrigger id="adjustment-kind-filter" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
                <SelectItem value="COUNT_ADJUSTMENT">Điều chỉnh kiểm kê</SelectItem>
                <SelectItem value="REVERSAL">Đảo phiếu</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="adjustment-from" label="Tạo từ ngày">
            <Input
              id="adjustment-from"
              type="date"
              value={filterDraft.from}
              onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))}
            />
          </FormField>
          <FormField id="adjustment-to" label="Tạo đến ngày">
            <Input
              id="adjustment-to"
              type="date"
              value={filterDraft.to}
              onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))}
            />
          </FormField>
        </ListSearchForm>
        <div className="mt-4 w-full overflow-x-auto border-y border-border">
          <table className="w-full min-w-[60rem] border-collapse text-left text-sm">
            <thead className="bg-surface-muted text-secondary-text">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Mã phiếu
                </th>
                <th scope="col" className="px-4 py-3">
                  Loại / lý do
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
                    <LoadingStatus>Đang tải điều chỉnh kho…</LoadingStatus>
                  </td>
                </tr>
              ) : listError ? (
                <tr>
                  <td colSpan={5} className="p-4">
                    <FormMessage
                      title="Chưa tải được điều chỉnh kho"
                      message={listError}
                      action={
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setReloadKey((key) => key + 1)}
                        >
                          Thử lại
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : adjustments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-4 text-secondary-text">
                    {query || status || kind || from || to
                      ? 'Không tìm thấy phiếu điều chỉnh hoặc đảo phiếu phù hợp.'
                      : 'Chưa có phiếu điều chỉnh hoặc đảo phiếu.'}
                  </td>
                </tr>
              ) : (
                adjustments.map((adjustment) => (
                  <tr key={adjustment.id}>
                    <td className="px-4 py-4 font-semibold text-ink">{adjustment.adjustmentCode}</td>
                    <td className="px-4 py-4">
                      {adjustmentLabel(adjustment)} · {adjustment.reason}
                      {adjustment.sourceVoucherId && (
                        <span className="block break-all text-xs text-secondary-text">
                          Phiếu nguồn {adjustment.sourceVoucherId} · dòng {adjustment.sourceLineId}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {adjustment.lines
                        .map(
                          (line) =>
                            `${line.skuSnapshot} · ${line.direction === 'INCREASE' ? 'Tăng' : 'Giảm'} ${line.quantity}`,
                        )
                        .join(', ')}
                    </td>
                    <td className="px-4 py-4">
                      {adjustment.status === 'DRAFT'
                        ? 'Bản nháp'
                        : adjustment.status === 'POSTED'
                          ? 'Đã ghi sổ'
                          : 'Đã hủy'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <AdminTableActions
                        recordLabel={`Phiếu ${adjustment.adjustmentCode}`}
                        onMenuOpen={(trigger) => {
                          actionTriggerRef.current = trigger;
                        }}
                        primary={
                          adjustment.status === 'DRAFT' ? (
                            <Button
                              type="button"
                              disabled={saving}
                              onClick={(event) => {
                                actionTriggerRef.current = event.currentTarget;
                                setConfirmCancelId('');
                                setConfirmPostId(adjustment.id);
                              }}
                            >
                              Ghi sổ
                            </Button>
                          ) : null
                        }
                        menuActions={
                          adjustment.status === 'DRAFT'
                            ? [
                                {
                                  label: 'Hủy bản nháp',
                                  icon: <X />,
                                  destructive: true,
                                  disabled: saving,
                                  onSelect: () => {
                                    setConfirmPostId('');
                                    setConfirmCancelId(adjustment.id);
                                  },
                                },
                              ]
                            : []
                        }
                        disabled={saving}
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
            page={page}
            pageSize={adjustmentPageSize}
            totalItems={adjustmentTotal}
            label="phiếu điều chỉnh"
            alwaysShowControls
            pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
            onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit })}
            onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
          />
        )}
      </section>
      <Dialog
        open={formDialog !== null}
        onOpenChange={(open) => {
          if (open) return;
          requestFormClose();
        }}
      >
        <DialogContent
          className="w-[min(36rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
          onEscapeKeyDown={(event) => {
            if (saving) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (saving) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFormFocus();
          }}
        >
          <DialogHeader className="relative gap-2 pr-12">
            <DialogTitle>
              {formDialog === 'count' ? 'Điều chỉnh theo kiểm kê' : 'Đảo một dòng đã ghi sổ'}
            </DialogTitle>
            <DialogDescription>
              {formDialog === 'count'
                ? 'Tạo bản nháp tăng hoặc giảm tồn thực tế. Lượng đang giữ không được sử dụng.'
                : 'Chọn dòng nguồn; hệ thống tạo đúng lượng đảo và giữ nguyên lịch sử gốc.'}
            </DialogDescription>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Đóng hộp thoại"
              title="Đóng"
              disabled={saving}
              onClick={requestFormClose}
              className="absolute right-0 top-0"
            >
              <X aria-hidden="true" />
            </Button>
          </DialogHeader>
          {formDialog === 'count' ? (
            <form
              className="grid min-w-0 gap-4"
              onSubmit={(event) => void createCountAdjustment(event)}
              aria-busy={saving}
            >
              {error && <FormMessage title="Chưa tạo được bản nháp điều chỉnh" message={error} />}
              <div className="grid min-w-0 gap-2">
                <label htmlFor="adjustment-variant" className="text-sm font-medium text-ink">
                  SKU
                </label>
                <Select
                  value={countVariantId}
                  onValueChange={(value) => {
                    setCountVariantId(value);
                    setFormDirty(true);
                  }}
                  disabled={saving}
                >
                  <SelectTrigger id="adjustment-variant" className="w-full min-w-0 overflow-hidden">
                    <SelectValue className="min-w-0 truncate" placeholder="Chọn SKU" />
                  </SelectTrigger>
                  <SelectContent>
                    {balances.map((item) => (
                      <SelectItem key={item.variantId} value={item.variantId}>
                        {item.sku} — {item.productName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <FormField id="adjustment-quantity" label="Số lượng điều chỉnh">
                <Input
                  id="adjustment-quantity"
                  type="text"
                  inputMode="numeric"
                  pattern="[1-9][0-9]*"
                  value={countQuantity}
                  disabled={saving}
                  onChange={(event) => {
                    setCountQuantity(event.target.value);
                    setFormDirty(true);
                  }}
                />
              </FormField>
              <div className="grid min-w-0 gap-2">
                <label htmlFor="adjustment-direction" className="text-sm font-medium text-ink">
                  Hướng điều chỉnh
                </label>
                <Select
                  value={countDirection}
                  onValueChange={(value) => {
                    setCountDirection(value as 'INCREASE' | 'DECREASE');
                    setFormDirty(true);
                  }}
                  disabled={saving}
                >
                  <SelectTrigger id="adjustment-direction" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INCREASE">Tăng tồn thực tế</SelectItem>
                    <SelectItem value="DECREASE">Giảm tồn thực tế</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <FormField id="adjustment-reason" label="Lý do">
                <Input
                  ref={adjustmentReasonRef}
                  id="adjustment-reason"
                  value={countReason}
                  maxLength={1000}
                  required
                  disabled={saving}
                  onChange={(event) => {
                    setCountReason(event.target.value);
                    setFormDirty(true);
                  }}
                />
              </FormField>
              {confirmFormDiscard && (
                <DiscardChangesPrompt
                  onContinue={() => setConfirmFormDiscard(false)}
                  onDiscard={discardForm}
                />
              )}
              <DialogFooter className="border-t border-line pt-4">
                <Button type="button" variant="outline" disabled={saving} onClick={requestFormClose}>
                  Hủy
                </Button>
                <Button type="submit" disabled={saving || !countVariantId}>
                  {saving ? 'Đang tạo…' : 'Tạo bản nháp điều chỉnh'}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <form
              className="grid min-w-0 gap-4"
              onSubmit={(event) => void createReversal(event)}
              aria-busy={saving}
            >
              {error && <FormMessage title="Chưa tạo được bản nháp đảo" message={error} />}
              <div className="grid min-w-0 gap-2">
                <label htmlFor="adjustment-source" className="text-sm font-medium text-ink">
                  Dòng lịch sử nguồn
                </label>
                <Select
                  value={sourceMovementId}
                  onValueChange={(value) => {
                    setSourceMovementId(value);
                    setFormDirty(true);
                  }}
                  disabled={saving}
                >
                  <SelectTrigger id="adjustment-source" className="w-full min-w-0 overflow-hidden">
                    <SelectValue placeholder="Chọn dòng lịch sử" className="min-w-0 truncate" />
                  </SelectTrigger>
                  <SelectContent>
                    {sources.map((movement) => (
                      <SelectItem key={movement.id} value={movement.id}>
                        {movement.sku} · {movement.kind} · {movement.deltaOnHand}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {sourceMovement && (
                <div className="grid grid-cols-2 gap-3 border border-line bg-surface-muted p-3 text-sm">
                  <div>
                    <p className="text-xs text-secondary-text">Lượng đảo</p>
                    <p className="mt-1 font-semibold tabular-nums">{sourceQuantity}</p>
                  </div>
                  <div>
                    <p className="text-xs text-secondary-text">Chiều đảo</p>
                    <p className="mt-1 font-semibold text-ink">
                      {reversalDirection === 'INCREASE' ? 'Tăng tồn' : 'Giảm tồn'}
                    </p>
                  </div>
                </div>
              )}
              <FormField id="reversal-reason" label="Lý do đảo">
                <Input
                  ref={reversalReasonRef}
                  id="reversal-reason"
                  value={reversalReason}
                  maxLength={1000}
                  required
                  disabled={saving}
                  onChange={(event) => {
                    setReversalReason(event.target.value);
                    setFormDirty(true);
                  }}
                />
              </FormField>
              {sourceMovement?.kind === 'ISSUE' && (
                <label
                  htmlFor="reversal-physical-confirmation"
                  className="flex min-h-11 items-start gap-3 border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink"
                >
                  <input
                    id="reversal-physical-confirmation"
                    type="checkbox"
                    className="mt-1 size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    checked={physicalGoodsConfirmed}
                    disabled={saving}
                    onChange={(event) => {
                      setPhysicalGoodsConfirmed(event.target.checked);
                      setFormDirty(true);
                    }}
                  />
                  <span>Tôi đã xác nhận số hàng này thực sự có lại trong kho.</span>
                </label>
              )}
              {confirmFormDiscard && (
                <DiscardChangesPrompt
                  onContinue={() => setConfirmFormDiscard(false)}
                  onDiscard={discardForm}
                />
              )}
              <DialogFooter className="border-t border-line pt-4">
                <Button type="button" variant="outline" disabled={saving} onClick={requestFormClose}>
                  Hủy
                </Button>
                <Button
                  type="submit"
                  disabled={
                    saving || !sourceMovement || (sourceMovement.kind === 'ISSUE' && !physicalGoodsConfirmed)
                  }
                >
                  {saving ? 'Đang tạo…' : 'Tạo bản nháp đảo'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {confirmPostId &&
        adjustments.find((item) => item.id === confirmPostId) &&
        (() => {
          const adjustment = adjustments.find((item) => item.id === confirmPostId)!;
          return (
            <ConfirmActionDialog
              open
              title={`Ghi sổ ${adjustmentLabel(adjustment).toLowerCase()}?`}
              description="Kiểm tra chứng từ và số lượng trước khi tạo biến động kho."
              subject={
                <div className="grid gap-1">
                  <strong>{adjustment.adjustmentCode}</strong>
                  <span>
                    {adjustmentLabel(adjustment)} · {adjustment.reason}
                  </span>
                  {adjustment.lines.map((line) => (
                    <span key={line.id}>
                      {line.skuSnapshot}: {line.direction === 'INCREASE' ? 'tăng' : 'giảm'} {line.quantity}
                    </span>
                  ))}
                </div>
              }
              impact="Ghi sổ tạo movement mới theo các dòng trên, không sửa chứng từ nguồn và không thay đổi lượng đang giữ."
              confirmLabel="Ghi sổ phiếu"
              pending={saving}
              error={error && <FormMessage title="Chưa ghi sổ được" message={error} />}
              triggerRef={actionTriggerRef}
              fallbackFocusRef={returnFocusRef}
              onOpenChange={(open) => {
                if (!open) setConfirmPostId('');
              }}
              onConfirm={() => void postDraft(adjustment.id)}
            />
          );
        })()}
      {confirmCancelId &&
        adjustments.find((item) => item.id === confirmCancelId) &&
        (() => {
          const adjustment = adjustments.find((item) => item.id === confirmCancelId)!;
          return (
            <ConfirmActionDialog
              open
              title={`Hủy ${adjustmentLabel(adjustment).toLowerCase()}?`}
              description="Phiếu nháp sẽ không thể ghi sổ sau khi bị hủy."
              subject={
                <div className="grid gap-1">
                  <strong>{adjustment.adjustmentCode}</strong>
                  <span>
                    {adjustmentLabel(adjustment)} · {adjustment.reason}
                  </span>
                  {adjustment.lines.map((line) => (
                    <span key={line.id}>
                      {line.skuSnapshot}: {line.direction === 'INCREASE' ? 'tăng' : 'giảm'} {line.quantity}
                    </span>
                  ))}
                </div>
              }
              impact="Hủy bản nháp không làm thay đổi số dư kho hoặc lịch sử đã ghi sổ."
              confirmLabel="Xác nhận hủy phiếu điều chỉnh"
              destructive
              pending={saving}
              error={error && <FormMessage title="Chưa hủy được phiếu" message={error} />}
              triggerRef={actionTriggerRef}
              fallbackFocusRef={returnFocusRef}
              onOpenChange={(open) => {
                if (!open) setConfirmCancelId('');
              }}
              onConfirm={() => void cancelDraft(adjustment.id, adjustment.version)}
            />
          );
        })()}
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={formDialog === 'count' ? 'Điều chỉnh theo kiểm kê' : 'Đảo dòng đã ghi sổ'}
        details="Thông tin SKU, số lượng, lý do hoặc xác nhận hàng vật lý chưa được lưu."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={
          formDialog === 'count'
            ? adjustmentReasonRef
            : formDialog === 'reversal'
              ? reversalReasonRef
              : returnFocusRef
        }
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </section>
  );
}
