import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import {
  getAdminSelectableProductCategories,
  type AdminSelectableProductCategory,
  type CatalogPage,
} from '../../api';
import FormMessage from '../../components/FormMessage';
import AdminTableActions from '../../components/AdminTableActions';
import ListPagination from '../../components/ListPagination';
import { CatalogEmpty, CatalogLoading } from '../CatalogStates';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import ListSearchForm from '../../components/ListSearchForm';
import { ADMIN_PAGE_SIZE_OPTIONS } from '../../lib/list-query';

interface ProductCategoryPickerDialogProps {
  open: boolean;
  selectedCategoryId: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSelect: (category: AdminSelectableProductCategory) => void;
}

export default function ProductCategoryPickerDialog({
  open,
  selectedCategoryId,
  triggerRef,
  fallbackFocusRef,
  onClose,
  onSelect,
}: ProductCategoryPickerDialogProps) {
  const [queryDraft, setQueryDraft] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<CatalogPage<AdminSelectableProductCategory> | null>(null);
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
    void getAdminSelectableProductCategories({ q: query, page, limit: pageSize as 10 | 20 | 50 })
      .then((result) => {
        if (!current) return;
        setData(result);
        if (result.page !== page) setPage(result.page);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setData(null);
        setError(reason instanceof Error ? reason.message : 'Chưa tải được danh sách danh mục.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [open, query, page, pageSize, reload]);

  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = queryDraft.trim();
    setQueryDraft(next);
    if (next !== query || page !== 1) {
      setQuery(next);
      setPage(1);
    }
  };

  const clearSearch = () => {
    setQueryDraft('');
    if (query || page !== 1) {
      setQuery('');
      setPage(1);
    }
  };

  const close = () => {
    onClose();
  };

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
        if (!nextOpen) close();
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
          <DialogTitle>Chọn danh mục</DialogTitle>
          <DialogDescription>
            Chỉ hiển thị danh mục cấp cuối còn hoạt động trong một nhánh khả dụng.
          </DialogDescription>
        </DialogHeader>

        <ListSearchForm
          id="product-category-picker-search"
          label="Tìm theo tên hoặc đường dẫn danh mục"
          value={queryDraft}
          onChange={setQueryDraft}
          onSubmit={search}
          onClear={clearSearch}
          clearDisabled={!query && !queryDraft}
          placeholder="Ví dụ: Phòng khách / Sofa"
          className="border border-border bg-surface p-4"
          fieldsClassName="sm:grid-cols-[minmax(0,1fr)_auto]"
          inlineActions
        />

        <section
          aria-labelledby="product-category-picker-results"
          className="min-w-0 border border-border bg-surface p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border pb-3">
            <h3 id="product-category-picker-results" className="m-0 text-base font-semibold text-ink">
              Danh mục có thể chọn
            </h3>
            {data && (
              <p className="m-0 text-sm text-secondary-text" aria-live="polite">
                {data.totalItems} danh mục
              </p>
            )}
          </div>
          {loading ? (
            <div className="p-4">
              <CatalogLoading>Đang tải danh mục…</CatalogLoading>
            </div>
          ) : error ? (
            <div className="p-4">
              <FormMessage
                title="Chưa tải được danh mục"
                message={error}
                action={
                  <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
                    Thử lại
                  </Button>
                }
              />
            </div>
          ) : !data?.items.length ? (
            <div className="p-4">
              <CatalogEmpty>
                {query
                  ? 'Không tìm thấy danh mục phù hợp.'
                  : 'Chưa có danh mục cấp cuối nào có thể chọn. Hãy tạo nhánh danh mục phù hợp trước.'}
              </CatalogEmpty>
            </div>
          ) : (
            <>
              <div className="mt-4 hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                  <thead className="bg-surface-muted text-secondary-text">
                    <tr>
                      <th scope="col" className="w-[32%] px-4 py-3 font-medium">
                        Tên danh mục
                      </th>
                      <th scope="col" className="w-[48%] px-4 py-3 font-medium">
                        Đường dẫn
                      </th>
                      <th scope="col" className="w-[20%] px-4 py-3 text-right font-medium">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.items.map((category) => (
                      <tr
                        key={category.id}
                        aria-selected={category.id === selectedCategoryId || undefined}
                        className={category.id === selectedCategoryId ? 'bg-surface-muted' : ''}
                      >
                        <td className="px-4 py-4 font-medium text-ink">{category.name}</td>
                        <td className="px-4 py-4 text-secondary-text">{category.path}</td>
                        <td className="px-4 py-3 text-right">
                          <AdminTableActions
                            recordLabel={category.path}
                            primary={
                              <Button
                                type="button"
                                variant={category.id === selectedCategoryId ? 'secondary' : 'outline'}
                                onClick={() => onSelect(category)}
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
                {data.items.map((category) => (
                  <li
                    key={category.id}
                    className={`list-none border border-border p-4 ${category.id === selectedCategoryId ? 'bg-surface-muted' : 'bg-surface'}`}
                  >
                    <dl className="grid gap-3">
                      <div>
                        <dt className="text-xs text-secondary-text">Tên danh mục</dt>
                        <dd className="mt-1 font-medium text-ink">{category.name}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Đường dẫn</dt>
                        <dd className="mt-1 break-words text-sm">{category.path}</dd>
                      </div>
                    </dl>
                    <div className="mt-3 border-t border-border pt-3">
                      <Button
                        type="button"
                        variant={category.id === selectedCategoryId ? 'secondary' : 'outline'}
                        className="min-h-11 w-full"
                        onClick={() => onSelect(category)}
                      >
                        Chọn
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <ListPagination
                page={data.page}
                pageSize={data.pageSize}
                totalItems={data.totalItems}
                label="danh mục"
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
          <Button type="button" variant="outline" onClick={close}>
            Hủy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
