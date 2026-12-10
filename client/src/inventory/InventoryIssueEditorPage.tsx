import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { PackageMinus, Trash2 } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  AuthApiError,
  cancelInventoryIssue,
  getAdminInventoryBalances,
  getInventoryIssue,
  getStaffInventoryBalances,
  postInventoryIssue,
  saveInventoryIssue,
  type InventoryBalanceItem,
  type InventoryIssueVoucher,
} from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormField from '../components/FormField';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';

interface IssueLineDraft {
  localId: string;
  variantId: string;
  quantity: string;
  note: string;
}

function dateInputValue(value: string): string {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function availableQuantity(value: string | null): bigint {
  return value === null ? 0n : BigInt(value);
}

export default function InventoryIssueEditorPage() {
  const toast = useToast();
  const { user } = useAuth();
  const scope = user?.role === 'ADMIN' ? 'admin' : 'staff';
  const basePath = `/${scope}/inventory/issues`;
  const location = useLocation();
  const navigate = useNavigate();
  const { issueId } = useParams();
  const isNew = !issueId || issueId === 'new';
  const [balances, setBalances] = useState<InventoryBalanceItem[]>([]);
  const [voucher, setVoucher] = useState<InventoryIssueVoucher | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [lineQuantity, setLineQuantity] = useState('1');
  const [lineNote, setLineNote] = useState('');
  const [lines, setLines] = useState<IssueLineDraft[]>([]);
  const [issuedAt, setIssuedAt] = useState(dateInputValue(new Date().toISOString()));
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmPost, setConfirmPost] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const pageFallbackRef = useRef<HTMLElement | null>(null);
  const confirmationTriggerRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef<HTMLAnchorElement | null>(null);
  const navigationGuard = useUnsavedNavigationGuard(editorDirty && (!voucher || voucher.status === 'DRAFT'));

  const balanceById = useMemo(
    () => new Map(balances.map((balance) => [balance.variantId, balance])),
    [balances],
  );
  const selectedBalance = balanceById.get(selectedVariantId);
  const alreadyRequested = lines
    .filter((line) => line.variantId === selectedVariantId)
    .reduce((sum, line) => sum + BigInt(line.quantity), 0n);
  const remainingAvailable = selectedBalance
    ? availableQuantity(selectedBalance.available) - alreadyRequested
    : 0n;

  const loadEditor = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const balanceResult =
        scope === 'admin'
          ? await getAdminInventoryBalances({ openingStatus: 'OPENING_RECORDED', page: 1 })
          : await getStaffInventoryBalances({ openingStatus: 'OPENING_RECORDED', page: 1 });
      setBalances(balanceResult.items);
      if (issueId && issueId !== 'new') {
        const loaded = await getInventoryIssue(scope, issueId);
        setVoucher(loaded);
        setIssuedAt(dateInputValue(loaded.issuedAt));
        setNote(loaded.note);
        setLines(
          loaded.lines.map((line) => ({
            localId: line.id,
            variantId: line.variantId,
            quantity: line.quantity,
            note: line.note,
          })),
        );
        setEditorDirty(false);
      } else {
        setVoucher(null);
        setLines([]);
        setNote('');
        setIssuedAt(dateInputValue(new Date().toISOString()));
        setEditorDirty(false);
        if (balanceResult.items[0]) setSelectedVariantId(balanceResult.items[0].variantId);
      }
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Chưa tải được phiếu xuất. Kiểm tra kết nối rồi thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [issueId, scope]);

  useEffect(() => {
    void loadEditor();
  }, [loadEditor]);

  function addLine() {
    if (!selectedBalance) {
      setError('Chọn SKU đã ghi nhận tồn đầu kỳ trước khi thêm dòng.');
      return;
    }
    if (!/^[1-9]\d*$/.test(lineQuantity)) {
      setError('Số lượng xuất phải là số nguyên dương.');
      return;
    }
    const requested = BigInt(lineQuantity);
    if (requested > remainingAvailable) {
      setError(`Chỉ còn ${remainingAvailable.toString()} chiếc có thể bán cho SKU ${selectedBalance.sku}.`);
      return;
    }
    setError('');
    setLines((current) => [
      ...current,
      {
        localId: `${Date.now()}-${Math.random()}`,
        variantId: selectedVariantId,
        quantity: lineQuantity,
        note: lineNote.trim(),
      },
    ]);
    setEditorDirty(true);
    setLineQuantity('1');
    setLineNote('');
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (lines.length === 0) {
      setError('Thêm ít nhất một SKU vào phiếu xuất.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await saveInventoryIssue(
        scope,
        {
          ...(voucher ? { version: voucher.version } : {}),
          issuedAt: new Date(`${issuedAt}T12:00:00.000Z`).toISOString(),
          note,
          lines: lines.map(({ variantId, quantity, note: lineNoteValue }) => ({
            variantId,
            quantity,
            note: lineNoteValue,
          })),
        },
        voucher?.id,
      );
      setVoucher(saved);
      setLines(
        saved.lines.map((line) => ({
          localId: line.id,
          variantId: line.variantId,
          quantity: line.quantity,
          note: line.note,
        })),
      );
      setEditorDirty(false);
      toast.success({ title: 'Thành công', message: 'Đã lưu bản nháp phiếu xuất. Số dư kho chưa thay đổi.' });
      if (isNew) navigate(`${basePath}/${saved.id}${location.search}`, { replace: true });
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Chưa lưu được bản nháp. Kiểm tra thông tin rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function postDraft() {
    if (!voucher || saving) return;
    setSaving(true);
    setError('');
    try {
      const posted = await postInventoryIssue(scope, voucher.id);
      setVoucher(posted);
      setLines(
        posted.lines.map((line) => ({
          localId: line.id,
          variantId: line.variantId,
          quantity: line.quantity,
          note: line.note,
        })),
      );
      setEditorDirty(false);
      setConfirmPost(false);
      toast.success({ title: 'Thành công', message: `Đã ghi sổ phiếu xuất ${posted.issueCode}.` });
      await loadEditor();
    } catch (caught) {
      setError(
        caught instanceof AuthApiError ? caught.message : 'Chưa ghi sổ được. Tải lại tồn kho rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function cancelDraft() {
    if (!voucher || saving) return;
    setSaving(true);
    setError('');
    try {
      const cancelled = await cancelInventoryIssue(
        scope,
        voucher.id,
        voucher.version,
        'Hủy bản nháp phiếu xuất',
      );
      setVoucher(cancelled);
      setConfirmCancel(false);
      setEditorDirty(false);
      toast.success({ title: 'Thành công', message: 'Đã hủy phiếu xuất. Số dư kho chưa thay đổi.' });
    } catch (caught) {
      setError(
        caught instanceof AuthApiError ? caught.message : 'Chưa hủy được phiếu xuất. Tải lại rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  const isDraft = !voucher || voucher.status === 'DRAFT';
  const title = isNew ? 'Tạo phiếu xuất' : (voucher?.issueCode ?? 'Phiếu xuất');

  return (
    <section aria-labelledby="issue-editor-heading" className="min-w-0">
      <header
        ref={pageFallbackRef}
        tabIndex={-1}
        className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <div>
          <SectionHeading
            level="h1"
            icon={<PackageMinus className="size-4" />}
            titleId="issue-editor-heading"
            title={title}
            description="Phiếu xuất độc lập chỉ dùng lượng có thể bán; lượng giữ không được xuất nhầm."
            className="mb-0"
          />
          {voucher && (
            <p className="mt-2 text-sm text-secondary-text">
              Trạng thái:{' '}
              <span className="font-semibold text-ink">
                {voucher.status === 'DRAFT'
                  ? 'Bản nháp'
                  : voucher.status === 'POSTED'
                    ? 'Đã ghi sổ'
                    : 'Đã hủy'}
              </span>
            </p>
          )}
        </div>
        <Link
          ref={returnFocusRef}
          to={`${basePath}${location.search}`}
          className="inline-flex min-h-11 items-center text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Quay lại phiếu xuất
        </Link>
      </header>

      {error && <FormMessage title="Chưa hoàn tất phiếu xuất" message={error} className="mt-5" />}
      {loading && (
        <>
          <LoadingStatus>Đang tải phiếu xuất…</LoadingStatus>
          <p
            role="status"
            className="mt-5 border border-border bg-surface px-4 py-6 text-sm text-secondary-text"
          >
            Đang tải phiếu xuất…
          </p>
        </>
      )}
      {!loading && balances.length === 0 && isDraft && (
        <p className="mt-5 border border-line-accent bg-surface-muted p-4 text-sm leading-6 text-ink">
          Chưa có SKU nào được ghi tồn đầu kỳ nên chưa thể lập phiếu xuất.
        </p>
      )}

      {!loading && voucher?.status === 'POSTED' && (
        <section
          className="mt-6 border border-border bg-surface p-4 sm:p-6"
          aria-labelledby="posted-issue-heading"
        >
          <h2 id="posted-issue-heading" className="font-semibold text-ink">
            Phiếu đã ghi sổ
          </h2>
          <p className="mt-2 text-sm text-secondary-text">
            Chứng từ đã ghi sổ là bất biến. Lượng giữ không bị thay đổi bởi phiếu xuất độc lập.
          </p>
          <ul className="mt-4 divide-y divide-border border-y border-border">
            {voucher.lines.map((line) => (
              <li key={line.id} className="flex flex-wrap justify-between gap-3 py-3 text-sm">
                <span className="font-medium text-ink">{line.skuSnapshot}</span>
                <span className="tabular-nums">{line.quantity} chiếc</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!loading && isDraft && balances.length > 0 && (
        <div className="mt-6 grid min-w-0 gap-6 xl:grid-cols-[minmax(20rem,0.8fr)_minmax(0,1.2fr)]">
          <section
            className="min-w-0 border border-border bg-surface p-4 sm:p-6"
            aria-labelledby="issue-line-form-heading"
          >
            <h2 id="issue-line-form-heading" className="text-lg font-semibold text-ink">
              Thông tin phiếu
            </h2>
            <form
              className="mt-4 grid min-w-0 gap-4"
              onSubmit={(event) => void saveDraft(event)}
              aria-busy={saving}
            >
              <FormField id="issue-date" label="Ngày xuất">
                <Input
                  id="issue-date"
                  type="date"
                  value={issuedAt}
                  disabled={saving}
                  onChange={(event) => {
                    setIssuedAt(event.target.value);
                    setEditorDirty(true);
                  }}
                />
              </FormField>
              <div className="grid min-w-0 gap-2">
                <label htmlFor="issue-variant" className="text-sm font-medium text-ink">
                  Chọn SKU
                </label>
                <Select
                  value={selectedVariantId}
                  onValueChange={(value) => {
                    setSelectedVariantId(value);
                    setEditorDirty(true);
                  }}
                  disabled={saving || !isDraft}
                >
                  <SelectTrigger id="issue-variant" className="w-full min-w-0 overflow-hidden">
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
              {selectedBalance && (
                <dl className="grid grid-cols-2 gap-3 border border-line bg-surface-muted p-3 text-sm">
                  <div>
                    <dt className="text-xs text-secondary-text">Đang giữ</dt>
                    <dd className="mt-1 font-semibold tabular-nums text-ink">{selectedBalance.reserved}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-secondary-text">Có thể bán</dt>
                    <dd className="mt-1 font-semibold tabular-nums text-ink">
                      {remainingAvailable.toString()}
                    </dd>
                  </div>
                </dl>
              )}
              <FormField id="issue-line-quantity" label="Số lượng xuất">
                <Input
                  id="issue-line-quantity"
                  type="text"
                  inputMode="numeric"
                  pattern="[1-9][0-9]*"
                  value={lineQuantity}
                  disabled={saving || !isDraft}
                  onChange={(event) => {
                    setLineQuantity(event.target.value);
                    setEditorDirty(true);
                  }}
                  aria-describedby="issue-quantity-help"
                />
                <p id="issue-quantity-help" className="text-xs leading-5 text-secondary-text">
                  Không thể xuất phần hàng đang giữ cho nhu cầu khác.
                </p>
              </FormField>
              <FormField id="issue-line-note" label="Ghi chú dòng">
                <Input
                  id="issue-line-note"
                  value={lineNote}
                  maxLength={1000}
                  disabled={saving || !isDraft}
                  onChange={(event) => {
                    setLineNote(event.target.value);
                    setEditorDirty(true);
                  }}
                />
              </FormField>
              <Button type="button" variant="outline" disabled={saving || !isDraft} onClick={addLine}>
                Thêm vào phiếu
              </Button>
              <FormField id="issue-note" label="Ghi chú chung">
                <Input
                  id="issue-note"
                  value={note}
                  maxLength={1000}
                  disabled={saving || !isDraft}
                  onChange={(event) => {
                    setNote(event.target.value);
                    setEditorDirty(true);
                  }}
                />
              </FormField>
              {isDraft && (
                <Button type="submit" disabled={saving || lines.length === 0}>
                  {saving ? 'Đang lưu…' : 'Lưu bản nháp'}
                </Button>
              )}
              {editorDirty && voucher && (
                <p role="status" className="text-sm leading-6 text-secondary-text">
                  Lưu bản nháp trước khi ghi sổ để áp dụng các thay đổi hiện tại.
                </p>
              )}
            </form>
          </section>

          <section
            className="min-w-0 border border-border bg-surface p-4 sm:p-6"
            aria-labelledby="issue-lines-heading"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="issue-lines-heading" className="text-lg font-semibold text-ink">
                  Dòng phiếu
                </h2>
                <p className="mt-1 text-sm text-secondary-text">
                  {voucher ? `${voucher.issueCode} · ` : ''}
                  {lines.length} SKU
                </p>
              </div>
              {voucher?.status === 'DRAFT' && (
                <span className="inline-flex min-h-8 items-center border border-line-accent bg-surface-muted px-2.5 text-xs font-medium text-ink">
                  Bản nháp
                </span>
              )}
            </div>
            {lines.length === 0 ? (
              <p className="mt-4 border-t border-border pt-4 text-sm text-secondary-text">
                Chọn SKU và thêm dòng vào phiếu.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border border-y border-border">
                {lines.map((line) => {
                  const item = balanceById.get(line.variantId);
                  const stockLine = voucher?.lines.find((entry) => entry.id === line.localId);
                  return (
                    <li key={line.localId} className="flex flex-wrap items-start justify-between gap-3 py-4">
                      <div className="min-w-0">
                        <p className="break-words font-semibold text-ink">
                          {item?.sku ?? stockLine?.skuSnapshot ?? 'SKU'}
                        </p>
                        <p className="mt-1 text-sm text-secondary-text">
                          {item?.productName ?? ''}
                          {line.note ? ` · ${line.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="tabular-nums">{line.quantity} chiếc</span>
                        {isDraft && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="icon"
                            aria-label={`Xóa dòng ${item?.sku ?? 'SKU'}`}
                            title="Xóa dòng"
                            disabled={saving}
                            onClick={() => {
                              setLines((current) =>
                                current.filter((candidate) => candidate.localId !== line.localId),
                              );
                              setEditorDirty(true);
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {voucher?.status === 'DRAFT' && (
              <div className="mt-5 flex flex-wrap gap-2">
                <>
                  <Button
                    type="button"
                    disabled={saving || lines.length === 0 || editorDirty}
                    onClick={(event) => {
                      confirmationTriggerRef.current = event.currentTarget;
                      setConfirmCancel(false);
                      setConfirmPost(true);
                    }}
                  >
                    Ghi sổ
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={(event) => {
                      confirmationTriggerRef.current = event.currentTarget;
                      setConfirmPost(false);
                      setConfirmCancel(true);
                    }}
                  >
                    Hủy bản nháp
                  </Button>
                </>
              </div>
            )}
          </section>
        </div>
      )}
      {voucher?.status === 'DRAFT' && (confirmPost || confirmCancel) && (
        <ConfirmActionDialog
          open
          title={confirmPost ? 'Ghi sổ phiếu xuất?' : 'Hủy bản nháp phiếu xuất?'}
          description={
            confirmPost
              ? 'Kiểm tra lượng có thể bán và các SKU trước khi ghi nhận xuất kho.'
              : 'Phiếu nháp sẽ bị hủy và không thể ghi sổ sau đó.'
          }
          subject={
            <div className="grid gap-1">
              <strong>{voucher.issueCode}</strong>
              <span>{voucher.lines.length} SKU trong phiếu</span>
              {voucher.lines.map((line) => (
                <span key={line.id}>
                  {line.skuSnapshot}: xuất {line.quantity}
                </span>
              ))}
            </div>
          }
          impact={
            confirmPost
              ? 'Ghi sổ sẽ giảm tồn thực tế theo các dòng trên. Lượng đang giữ không đổi.'
              : 'Hủy phiếu nháp đã lưu không làm thay đổi số dư kho. Những thay đổi chưa lưu trên trang này cũng sẽ bị bỏ.'
          }
          confirmLabel={confirmPost ? 'Ghi sổ phiếu xuất' : 'Xác nhận hủy phiếu xuất'}
          destructive={confirmCancel}
          pending={saving}
          error={
            error && (
              <FormMessage title={confirmPost ? 'Chưa ghi sổ được' : 'Chưa hủy được phiếu'} message={error} />
            )
          }
          triggerRef={confirmationTriggerRef}
          fallbackFocusRef={returnFocusRef}
          onOpenChange={(open) => {
            if (!open) {
              setConfirmPost(false);
              setConfirmCancel(false);
            }
          }}
          onConfirm={() => void (confirmPost ? postDraft() : cancelDraft())}
        />
      )}
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={voucher?.issueCode ?? 'Phiếu xuất mới'}
        details="Ngày xuất, ghi chú và các dòng SKU chưa được lưu vào bản nháp."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={pageFallbackRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </section>
  );
}
