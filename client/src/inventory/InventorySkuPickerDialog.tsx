import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { getAdminInventoryBalances, getStaffInventoryBalances, type InventoryBalanceItem } from '../api';
import AdminTableActions from '../components/AdminTableActions';
import FormMessage from '../components/FormMessage';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { ADMIN_PAGE_SIZE_OPTIONS } from '../lib/list-query';

interface InventorySkuPickerDialogProps {
  open: boolean;
  scope: 'admin' | 'staff';
  selectedVariantId: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSelect: (item: InventoryBalanceItem) => void;
}

export default function InventorySkuPickerDialog({
  open,
  scope,
  selectedVariantId,
  triggerRef,
  fallbackFocusRef,
  onClose,
  onSelect,
}: InventorySkuPickerDialogProps) {
  const [queryDraft, setQueryDraft] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [items, setItems] = useState<InventoryBalanceItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setQueryDraft('');
    setQuery('');
    setPage(1);
    setPageSize(10);
    setError('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true);
    setError('');
    const filters = {
      q: query || undefined,
      openingStatus: 'OPENING_RECORDED' as const,
      page,
      limit: pageSize,
    };
    const request =
      scope === 'admin' ? getAdminInventoryBalances(filters) : getStaffInventoryBalances(filters);
    void request
      .then((result) => {
        if (!current) return;
        setItems(result.items);
        setTotalItems(result.totalItems);
        if (result.page !== page) setPage(result.page);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setItems([]);
        setTotalItems(0);
        setError(reason instanceof Error ? reason.message : 'Chưa tải được danh sách SKU.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [open, scope, query, page, pageSize, reload]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = queryDraft.trim();
    setQueryDraft(next);
    if (next !== query || page !== 1) {
      setQuery(next);
      setPage(1);
    }
  }

  function clearSearch() {
    setQueryDraft('');
    if (query || page !== 1) {
      setQuery('');
      setPage(1);
    }
  }

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      window.setTimeout(() => {
        if (triggerRef.current?.isConnected && triggerRef.current.getClientRects().length > 0)
          triggerRef.current.focus();
        else fallbackFocusRef.current?.focus();
      }, 0);
    }
    wasOpenRef.current = open;
  }, [open, triggerRef, fallbackFocusRef]);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        className="max-h-[min(90vh,52rem)] w-[min(58rem,calc(100vw-2rem))] gap-5 overflow-y-auto p-5 sm:p-6"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => {
              if (triggerRef.current?.isConnected && triggerRef.current.getClientRects().length > 0)
                triggerRef.current.focus();
              else fallbackFocusRef.current?.focus();
            }),
          );
        }}
      >
        <DialogHeader className="gap-2">
          <DialogTitle>Chọn SKU nhập hàng</DialogTitle>
          <DialogDescription>
            Chỉ hiển thị SKU đã ghi tồn đầu kỳ. Tìm theo mã SKU hoặc tên sản phẩm.
          </DialogDescription>
        </DialogHeader>

        <ListSearchForm
          id="inventory-sku-picker-search"
          label="Tìm theo mã SKU hoặc tên sản phẩm"
          value={queryDraft}
          onChange={setQueryDraft}
          onSubmit={search}
          onClear={clearSearch}
          clearDisabled={!query && !queryDraft}
          placeholder="Ví dụ: đèn bàn hoặc SP000001"
          className="border border-border bg-surface p-4"
          fieldsClassName="sm:grid-cols-[minmax(16rem,1fr)]"
        />

        <section
          aria-labelledby="inventory-sku-picker-results"
          className="min-w-0 border border-border bg-surface p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border pb-3">
            <h3 id="inventory-sku-picker-results" className="m-0 text-base font-semibold text-ink">
              SKU có thể chọn
            </h3>
            <p className="m-0 text-sm text-secondary-text" aria-live="polite">
              {loading ? 'Đang tải…' : `${totalItems} SKU`}
            </p>
          </div>
          {loading ? (
            <p role="status" className="m-0 p-4 text-sm text-secondary-text">
              <LoadingStatus>Đang tải danh sách SKU…</LoadingStatus>Đang tải danh sách SKU…
            </p>
          ) : error ? (
            <FormMessage
              title="Chưa tải được danh sách SKU"
              message={error}
              action={
                <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
                  Thử lại
                </Button>
              }
            />
          ) : items.length === 0 ? (
            <p className="m-0 p-4 text-sm text-secondary-text">
              {query
                ? 'Không tìm thấy SKU phù hợp. Thử mã hoặc tên khác.'
                : 'Chưa có SKU nào được ghi tồn đầu kỳ. Hãy ghi số đếm thực tế trước khi lập phiếu nhập.'}
            </p>
          ) : (
            <>
              <div className="mt-4 hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                  <thead className="bg-surface-muted text-secondary-text">
                    <tr>
                      <th scope="col" className="w-[24%] px-3 py-3 font-medium">
                        Mã SKU
                      </th>
                      <th scope="col" className="w-[38%] px-3 py-3 font-medium">
                        Tên sản phẩm
                      </th>
                      <th scope="col" className="w-[20%] px-3 py-3 font-medium">
                        Thuộc tính
                      </th>
                      <th scope="col" className="w-[18%] px-3 py-3 text-right font-medium">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {items.map((item) => (
                      <tr
                        key={item.variantId}
                        aria-selected={item.variantId === selectedVariantId || undefined}
                        className={item.variantId === selectedVariantId ? 'bg-surface-muted' : ''}
                      >
                        <td className="px-3 py-3 font-medium text-ink">{item.sku}</td>
                        <td className="px-3 py-3 text-ink">{item.productName}</td>
                        <td className="px-3 py-3 text-secondary-text">
                          {Object.values(item.attributes).join(', ') || '—'}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <AdminTableActions
                            recordLabel={item.sku}
                            primary={
                              <Button
                                type="button"
                                variant={item.variantId === selectedVariantId ? 'secondary' : 'outline'}
                                onClick={() => onSelect(item)}
                              >
                                Chọn
                              </Button>
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="mt-4 grid gap-3 p-0 sm:hidden">
                {items.map((item) => (
                  <li
                    key={item.variantId}
                    className={`list-none border border-border p-4 ${item.variantId === selectedVariantId ? 'bg-surface-muted' : 'bg-surface'}`}
                  >
                    <dl className="grid gap-3">
                      <div>
                        <dt className="text-xs text-secondary-text">Mã SKU</dt>
                        <dd className="mt-1 font-medium text-ink">{item.sku}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Tên sản phẩm</dt>
                        <dd className="mt-1 break-words text-sm text-ink">{item.productName}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Thuộc tính</dt>
                        <dd className="mt-1 break-words text-sm text-secondary-text">
                          {Object.values(item.attributes).join(', ') || '—'}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-3 border-t border-border pt-3">
                      <Button
                        type="button"
                        variant={item.variantId === selectedVariantId ? 'secondary' : 'outline'}
                        className="min-h-11 w-full"
                        onClick={() => onSelect(item)}
                      >
                        Chọn
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <ListPagination
                page={page}
                pageSize={pageSize}
                totalItems={totalItems}
                label="SKU"
                alwaysShowControls
                pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
                onPageSizeChange={(limit) => {
                  setPageSize(limit);
                  setPage(1);
                }}
                onPageChange={setPage}
              />
            </>
          )}
        </section>

        <DialogFooter className="border-t border-line pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Đóng
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
