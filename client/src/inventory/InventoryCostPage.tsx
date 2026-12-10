import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Coins } from 'lucide-react';
import {
  AuthApiError,
  declareInventoryCost,
  getInventoryCostBalances,
  type InventoryCostBalanceItem,
} from '../api';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { readPositivePage, patchListQuery } from '../lib/list-query';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';

export default function InventoryCostPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedQuery = searchParams.get('q') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const [draftQuery, setDraftQuery] = useState(appliedQuery);
  const [items, setItems] = useState<InventoryCostBalanceItem[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [selected, setSelected] = useState<InventoryCostBalanceItem | null>(null);
  const [totalCostVnd, setTotalCostVnd] = useState('');
  const [reason, setReason] = useState('');
  const [sourceNote, setSourceNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [operationKey, setOperationKey] = useState(() => `valuation:${crypto.randomUUID()}`);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const declarationDirty =
    selected !== null && (totalCostVnd !== '' || reason !== '' || sourceNote !== '' || confirmed);
  const navigationGuard = useUnsavedNavigationGuard(declarationDirty);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void getInventoryCostBalances({ q: appliedQuery || undefined, page })
      .then((result) => {
        if (!current) return;
        setItems(result.items);
        setTotalPages(result.totalPages);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      })
      .catch((caught: unknown) => {
        if (!current) return;
        setItems([]);
        setError(caught instanceof AuthApiError ? caught.message : 'Chưa tải được giá trị tồn. Thử lại sau.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [appliedQuery, page, reload, setSearchParams]);

  async function declare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || saving) return;
    setSaving(true);
    setError('');
    try {
      await declareInventoryCost({
        variantId: selected.variantId,
        expectedOnHand: selected.onHand,
        expectedReserved: selected.reserved,
        expectedVersion: selected.version,
        totalCostVnd,
        reason,
        sourceNote,
        costSource: 'GROUNDED',
        idempotencyKey: operationKey,
        confirmIncludesPricedReceipts: true,
      });
      setSelected(null);
      setTotalCostVnd('');
      setReason('');
      setSourceNote('');
      setConfirmed(false);
      toast.success({ title: 'Thành công', message: `Đã khai báo giá vốn toàn bộ tồn cho ${selected.sku}.` });
      setReload((value) => value + 1);
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Chưa khai báo được giá vốn. Tải lại số dư rồi thử lại.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="inventory-cost-heading" className="min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div>
          <SectionHeading
            level="h1"
            icon={<Coins className="size-4" />}
            titleId="inventory-cost-heading"
            title="Giá vốn tồn kho"
            description="Khai báo có căn cứ cho toàn bộ hàng còn trong kho, kể cả hàng đang giữ."
            className="mb-0"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
            Tải lại
          </Button>
        </div>
      </header>
      {error && <FormMessage title="Chưa hoàn tất" message={error} className="mt-5" />}
      <form
        className="mt-6 flex flex-wrap items-end gap-3 border border-border bg-surface p-4"
        onSubmit={(event) => {
          event.preventDefault();
          patchListQuery(setSearchParams, { q: draftQuery.trim() || undefined });
        }}
      >
        <FormField id="cost-sku-query" label="Tìm SKU">
          <Input
            id="cost-sku-query"
            value={draftQuery}
            maxLength={100}
            onChange={(event) => setDraftQuery(event.target.value)}
          />
        </FormField>
        <Button type="submit" variant="outline">
          Tìm kiếm
        </Button>
      </form>
      {loading ? (
        <LoadingStatus>Đang tải số dư giá vốn…</LoadingStatus>
      ) : items.length === 0 && !error ? (
        <p role="status" className="mt-5 border border-border bg-surface p-4 text-sm text-secondary-text">
          Không tìm thấy SKU trong trang này.
        </p>
      ) : (
        <>
          <div className="mt-5 w-full overflow-x-auto border border-border bg-surface">
            <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
              <thead className="bg-surface-muted text-xs font-semibold text-secondary-text">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    SKU / Sản phẩm
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Tồn
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Đang giữ
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Trạng thái giá vốn
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Nguồn giá
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr key={item.variantId}>
                    <th scope="row" className="px-4 py-4 font-medium text-ink">
                      <span className="block">{item.sku}</span>
                      <span className="mt-1 block font-normal text-secondary-text">
                        Tồn: {item.onHand} · Đang giữ: {item.reserved}
                      </span>
                    </th>
                    <td className="px-4 py-4 text-right tabular-nums">{item.onHand}</td>
                    <td className="px-4 py-4 text-right tabular-nums">{item.reserved}</td>
                    <td className="px-4 py-4">
                      {item.costState === 'KNOWN' ? (
                        <span className="inline-flex min-h-8 items-center border border-line-success bg-surface-success px-2.5 text-xs font-medium text-success">
                          Đã khai báo
                        </span>
                      ) : (
                        <span className="inline-flex min-h-8 items-center border border-line-accent bg-surface-muted px-2.5 text-xs font-medium text-ink">
                          Chưa đủ dữ liệu
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-secondary-text">
                      {item.costState === 'KNOWN'
                        ? item.costSource === 'ESTIMATED'
                          ? 'Ước tính'
                          : 'Có căn cứ'
                        : '—'}
                    </td>
                    <td className="px-4 py-4 text-right">
                      {item.costState === 'INCOMPLETE' && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setSelected(item);
                            setTotalCostVnd('');
                            setReason('');
                            setSourceNote('');
                            setConfirmed(false);
                            setOperationKey(`valuation:${crypto.randomUUID()}`);
                            setError('');
                          }}
                        >
                          Khai báo giá vốn
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-4 divide-y divide-border border border-border bg-surface md:hidden">
            {items.map((item) => (
              <li key={item.variantId} className="grid gap-3 p-4">
                <div>
                  <p className="font-semibold text-ink">{item.sku}</p>
                  <p className="mt-1 text-sm text-secondary-text">
                    Tồn: {item.onHand} · Đang giữ: {item.reserved}
                  </p>
                </div>
                <p className="text-sm text-secondary-text">
                  {item.costState === 'KNOWN'
                    ? `Giá vốn tồn: ${item.onHandCostVnd} VND · Nguồn: ${item.costSource === 'ESTIMATED' ? 'Ước tính' : 'Có căn cứ'}`
                    : 'Chưa đủ dữ liệu giá vốn'}
                </p>
                {item.costState === 'INCOMPLETE' && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSelected(item);
                      setTotalCostVnd('');
                      setReason('');
                      setSourceNote('');
                      setConfirmed(false);
                      setOperationKey(`valuation:${crypto.randomUUID()}`);
                      setError('');
                    }}
                  >
                    Khai báo giá vốn
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {totalPages > 1 && (
        <nav aria-label="Phân trang giá vốn" className="mt-5 flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={page <= 1 || loading}
            onClick={() => patchListQuery(setSearchParams, { page: page - 1 }, null)}
          >
            Trang trước
          </Button>
          <span className="text-sm text-secondary-text">
            Trang {page} / {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={page >= totalPages || loading}
            onClick={() => patchListQuery(setSearchParams, { page: page + 1 }, null)}
          >
            Trang sau
          </Button>
        </nav>
      )}
      {selected && (
        <form
          className="mt-6 grid gap-4 border border-border bg-surface p-4 sm:p-6"
          onSubmit={(event) => void declare(event)}
          aria-busy={saving}
        >
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Khai báo giá trị toàn bộ tồn — {selected.sku}
          </h2>
          <p className="text-sm text-secondary-text">
            Đang có {selected.onHand} chiếc, gồm {selected.reserved} chiếc giữ cho đơn. Giá trị khai báo phải
            bao gồm các lần nhập có giá trước đây; không cộng thêm lần nữa.
          </p>
          <p className="text-sm text-secondary-text">
            Nguồn giá: có căn cứ. Giá ước tính chỉ được ghi qua bảng đề xuất đã được phê duyệt.
          </p>
          <FormField id="cost-total" label="Tổng giá vốn tồn hiện tại (VND)">
            <Input
              id="cost-total"
              required
              inputMode="numeric"
              pattern="[0-9]+"
              value={totalCostVnd}
              disabled={saving}
              onChange={(event) => {
                setTotalCostVnd(event.target.value);
                setOperationKey(`valuation:${crypto.randomUUID()}`);
              }}
            />
          </FormField>
          <FormField id="cost-reason" label="Lý do khai báo">
            <Input
              id="cost-reason"
              required
              maxLength={1000}
              value={reason}
              disabled={saving}
              onChange={(event) => {
                setReason(event.target.value);
                setOperationKey(`valuation:${crypto.randomUUID()}`);
              }}
            />
          </FormField>
          <FormField id="cost-source" label="Nguồn chứng từ">
            <Input
              id="cost-source"
              required
              maxLength={1000}
              value={sourceNote}
              disabled={saving}
              onChange={(event) => {
                setSourceNote(event.target.value);
                setOperationKey(`valuation:${crypto.randomUUID()}`);
              }}
            />
          </FormField>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={saving}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Đã tính cả phiếu nhập có giá vào tổng giá trị này.
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving || !confirmed || !/^\d+$/.test(totalCostVnd)}>
              {saving ? 'Đang ghi…' : 'Ghi nhận giá vốn'}
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={() => setSelected(null)}>
              Đóng
            </Button>
          </div>
        </form>
      )}
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title="Khai báo giá vốn"
        details="Số tiền, lý do, nguồn chứng từ hoặc xác nhận chưa được lưu."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={headingRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </section>
  );
}
