import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Boxes, ClipboardPlus, History } from 'lucide-react';
import { Link } from 'react-router';
import { useSearchParams } from 'react-router';
import {
  AuthApiError,
  getAdminInventoryBalances,
  getStaffInventoryBalances,
  type InventoryBalanceItem,
  type InventoryOpeningStatus,
} from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormMessage from '../components/FormMessage';
import AdminTableActions from '../components/AdminTableActions';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import ListSearchForm from '../components/ListSearchForm';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import ListPagination from '../components/ListPagination';
import useListFilterDraft from '../lib/useListFilterDraft';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../lib/list-query';
import { formatVariantAttributes } from '../catalog/variant-attributes';

interface BalanceFilters {
  q: string;
  openingStatus?: InventoryOpeningStatus;
  variantActive?: boolean;
}

function quantity(value: string | null): string {
  return value === null ? '—' : value;
}

function attributesText(attributes: Record<string, string>, labels: Record<string, string> = {}): string {
  return formatVariantAttributes(attributes, labels) || 'Không có thuộc tính';
}

function OpeningStatus({ item }: { item: InventoryBalanceItem }) {
  return item.openingStatus === 'OPENING_PENDING' ? (
    <span className="inline-flex min-h-8 items-center border border-line-accent bg-surface-muted px-2.5 text-xs font-medium text-ink">
      Chưa ghi nhận tồn đầu kỳ
    </span>
  ) : (
    <span className="inline-flex min-h-8 items-center border border-line-success bg-surface-success px-2.5 text-xs font-medium text-success">
      Đã ghi nhận
    </span>
  );
}

export default function InventoryBalancePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const openingValue = searchParams.get('openingStatus') ?? 'all';
  const activeValue = searchParams.get('variantActive') ?? 'all';
  const filters: BalanceFilters = {
    q: query,
    openingStatus: openingValue === 'all' ? undefined : (openingValue as InventoryOpeningStatus),
    variantActive: activeValue === 'all' ? undefined : activeValue === 'true',
  };
  const page = readPositivePage(searchParams.get('page'));
  const pageSize = isAdmin ? readAdminPageSize(searchParams.get('limit')) : 12;
  const [filterDraft, setFilterDraft] = useListFilterDraft({
    q: query,
    openingStatus: openingValue,
    variantActive: activeValue,
  });
  const [items, setItems] = useState<InventoryBalanceItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const loadBalances = useCallback(
    async (isCurrent: () => boolean) => {
      setLoading(true);
      setError('');
      try {
        const query = {
          q: filters.q,
          openingStatus: filters.openingStatus,
          variantActive: filters.variantActive,
          page,
          limit: isAdmin ? pageSize : undefined,
        };
        const result = isAdmin
          ? await getAdminInventoryBalances(query)
          : await getStaffInventoryBalances(query);
        if (!isCurrent()) return;
        setItems(result.items);
        setTotalItems(result.totalItems);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      } catch (caught) {
        if (!isCurrent()) return;
        setItems([]);
        setTotalItems(0);
        setError(
          caught instanceof AuthApiError
            ? caught.message
            : 'Chưa tải được số dư kho. Kiểm tra kết nối rồi thử lại.',
        );
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [filters.q, filters.openingStatus, filters.variantActive, isAdmin, page, pageSize, setSearchParams],
  );

  useEffect(() => {
    let current = true;
    void loadBalances(() => current);
    return () => {
      current = false;
    };
  }, [loadBalances, reloadKey]);

  const clearFilters = () => {
    setFilterDraft({ q: '', openingStatus: 'all', variantActive: 'all' });
    if (!query && openingValue === 'all' && activeValue === 'all' && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: undefined, openingStatus: undefined, variantActive: undefined });
  };

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (
      next.q === query &&
      next.openingStatus === openingValue &&
      next.variantActive === activeValue &&
      page === 1 &&
      !searchParams.has('page')
    )
      return;
    patchListQuery(setSearchParams, {
      q: next.q || undefined,
      openingStatus: next.openingStatus === 'all' ? undefined : next.openingStatus,
      variantActive: next.variantActive === 'all' ? undefined : next.variantActive,
    });
  };

  return (
    <section aria-labelledby="inventory-balance-heading" className="min-w-0">
      <header
        className={`flex flex-wrap items-start justify-between gap-4${isAdmin ? '' : ' border-b border-border pb-5'}`}
      >
        <div>
          <SectionHeading
            level="h1"
            icon={<Boxes className="size-4" />}
            titleId="inventory-balance-heading"
            title="Quản lý kho"
            description="Tìm SKU và đối chiếu tồn thực tế, lượng giữ, lượng có thể bán."
            className="mb-0"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <Link
              to="/admin/inventory/opening"
              className="inline-flex min-h-11 items-center gap-2 border border-forest bg-primary px-3 text-sm font-medium text-primary-foreground underline underline-offset-4 hover:bg-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ClipboardPlus aria-hidden="true" className="size-4" />
              Ghi tồn đầu kỳ
            </Link>
          )}
          {isAdmin && (
            <Link
              to="/admin/inventory/adjustments"
              className="inline-flex min-h-11 items-center border border-line-hover bg-surface px-3 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:border-forest hover:bg-surface-muted hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Điều chỉnh
            </Link>
          )}
          <Link
            to={isAdmin ? '/admin/inventory/receipts' : '/staff/inventory/receipts'}
            className="inline-flex min-h-11 items-center border border-line-hover bg-surface px-3 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:border-forest hover:bg-surface-muted hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Phiếu nhập
          </Link>
          <Link
            to={isAdmin ? '/admin/inventory/issues' : '/staff/inventory/issues'}
            className="inline-flex min-h-11 items-center border border-line-hover bg-surface px-3 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:border-forest hover:bg-surface-muted hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Phiếu xuất
          </Link>
          <Link
            to={isAdmin ? '/admin/inventory/movements' : '/staff/inventory/movements'}
            className="inline-flex min-h-11 items-center gap-2 border border-line-hover bg-surface px-3 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:border-forest hover:bg-surface-muted hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <History aria-hidden="true" className="size-4" />
            Lịch sử kho
          </Link>
        </div>
      </header>

      <ListSearchForm
        id="inventory-search"
        label="Tìm SKU, tên hoặc mã sản phẩm"
        value={filterDraft.q}
        onChange={(q) => setFilterDraft((current) => ({ ...current, q }))}
        placeholder="Ví dụ: SOFA-MILANO-01"
        onSubmit={applyFilters}
        onClear={clearFilters}
        clearDisabled={
          !filterDraft.q &&
          filterDraft.openingStatus === 'all' &&
          filterDraft.variantActive === 'all' &&
          !query &&
          openingValue === 'all' &&
          activeValue === 'all'
        }
        className="mt-6 border border-border bg-surface p-4 sm:p-5"
        fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(18rem,1.3fr)_minmax(12rem,.35fr)_minmax(12rem,.35fr)]"
      >
        <div className="grid gap-2">
          <label htmlFor="inventory-opening-filter" className="text-sm font-medium text-ink">
            Tồn đầu kỳ
          </label>
          <Select
            value={filterDraft.openingStatus}
            onValueChange={(openingStatus) => setFilterDraft((current) => ({ ...current, openingStatus }))}
          >
            <SelectTrigger id="inventory-opening-filter" className="w-full min-w-0">
              <SelectValue className="min-w-0 truncate" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả</SelectItem>
              <SelectItem value="OPENING_PENDING">Chưa ghi nhận</SelectItem>
              <SelectItem value="OPENING_RECORDED">Đã ghi nhận</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <label htmlFor="inventory-activity-filter" className="text-sm font-medium text-ink">
            Trạng thái biến thể
          </label>
          <Select
            value={
              filterDraft.variantActive === 'all'
                ? 'all'
                : filterDraft.variantActive === 'true'
                  ? 'active'
                  : 'inactive'
            }
            onValueChange={(value) =>
              setFilterDraft((current) => ({
                ...current,
                variantActive: value === 'all' ? 'all' : value === 'active' ? 'true' : 'false',
              }))
            }
          >
            <SelectTrigger id="inventory-activity-filter" className="w-full min-w-0">
              <SelectValue className="min-w-0 truncate" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả</SelectItem>
              <SelectItem value="active">Đang hoạt động</SelectItem>
              <SelectItem value="inactive">Ngừng hoạt động</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </ListSearchForm>

      <div className={isAdmin ? 'mt-5 min-w-0 border border-border bg-surface p-4 sm:p-6' : 'mt-5'}>
        {!isAdmin && loading && (
          <>
            <LoadingStatus>Đang tải số dư kho…</LoadingStatus>
            <p
              role="status"
              className="border border-border bg-surface px-4 py-6 text-sm text-secondary-text"
            >
              Đang tải số dư kho…
            </p>
          </>
        )}
        {!isAdmin && !loading && error && (
          <FormMessage
            title="Chưa tải được số dư kho"
            message={error}
            action={
              <Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
                Thử lại
              </Button>
            }
          />
        )}
        {!isAdmin && !loading && !error && items.length === 0 && (
          <div className="border border-border bg-surface px-4 py-8 text-center sm:px-6">
            <p className="font-semibold text-ink">
              {query || openingValue !== 'all' || activeValue !== 'all'
                ? 'Không tìm thấy SKU phù hợp'
                : 'Chưa có SKU trong danh sách kho'}
            </p>
            <p className="mt-2 text-sm leading-6 text-secondary-text">
              Kiểm tra từ khóa hoặc bộ lọc rồi thử lại.
            </p>
          </div>
        )}
        {(isAdmin || (!loading && !error && items.length > 0)) && (
          <>
            <div
              className={
                isAdmin
                  ? 'w-full overflow-x-auto border border-border bg-surface'
                  : 'hidden overflow-x-auto border border-border bg-surface lg:block'
              }
            >
              <table className="w-full min-w-[58rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-xs font-semibold text-secondary-text">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      SKU / Sản phẩm
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Tồn đầu kỳ
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Tồn thực tế
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Đang giữ
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Có thể bán
                    </th>
                    {isAdmin && (
                      <th scope="col" className="px-4 py-3 text-right">
                        Thao tác
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="p-4">
                        <LoadingStatus>Đang tải số dư kho…</LoadingStatus>
                      </td>
                    </tr>
                  ) : error ? (
                    <tr>
                      <td colSpan={6} className="p-4">
                        <FormMessage
                          title="Chưa tải được số dư kho"
                          message={error}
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
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-4 text-secondary-text">
                        Không tìm thấy SKU phù hợp.
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => (
                      <tr key={item.variantId}>
                        <th scope="row" className="px-4 py-4 font-medium text-ink">
                          <span className="block">{item.sku}</span>
                          <span className="mt-1 block font-normal text-secondary-text">
                            {item.productName} · {attributesText(item.attributes, item.attributeLabels)}
                          </span>
                        </th>
                        <td className="px-4 py-4">
                          <OpeningStatus item={item} />
                        </td>
                        <td className="px-4 py-4 text-right tabular-nums">{quantity(item.onHand)}</td>
                        <td className="px-4 py-4 text-right tabular-nums">{quantity(item.reserved)}</td>
                        <td className="px-4 py-4 text-right font-semibold tabular-nums">
                          {quantity(item.available)}
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-4 text-right">
                            <AdminTableActions
                              recordLabel={`SKU ${item.sku}`}
                              primary={
                                item.openingStatus === 'OPENING_PENDING' ? (
                                  <Button asChild variant="outline">
                                    <Link
                                      to={`/admin/inventory/opening?variantId=${encodeURIComponent(item.variantId)}&pendingQ=${encodeURIComponent(item.sku)}`}
                                    >
                                      Ghi số đếm
                                    </Link>
                                  </Button>
                                ) : null
                              }
                            />
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {!isAdmin && (
              <ul className="divide-y divide-border border border-border bg-surface lg:hidden">
                {items.map((item) => (
                  <li key={item.variantId} className="grid gap-3 p-4">
                    <div>
                      <p className="font-semibold text-ink">{item.sku}</p>
                      <p className="mt-1 text-sm text-secondary-text">
                        {item.productName} · {attributesText(item.attributes, item.attributeLabels)}
                      </p>
                    </div>
                    <div>
                      <span className="text-xs font-medium text-secondary-text">Tồn đầu kỳ</span>
                      <div className="mt-1">
                        <OpeningStatus item={item} />
                      </div>
                    </div>
                    <dl className="grid grid-cols-3 gap-2 text-right text-sm">
                      <div>
                        <dt className="text-xs text-secondary-text">Tồn thực tế</dt>
                        <dd className="mt-1 font-medium tabular-nums">{quantity(item.onHand)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Đang giữ</dt>
                        <dd className="mt-1 font-medium tabular-nums">{quantity(item.reserved)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Có thể bán</dt>
                        <dd className="mt-1 font-semibold tabular-nums">{quantity(item.available)}</dd>
                      </div>
                    </dl>
                    {isAdmin && item.openingStatus === 'OPENING_PENDING' && (
                      <Link
                        to={`/admin/inventory/opening?variantId=${encodeURIComponent(item.variantId)}&pendingQ=${encodeURIComponent(item.sku)}`}
                        className="inline-flex min-h-11 items-center text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        Ghi số đếm
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {!loading && !error && (
          <ListPagination
            page={page}
            pageSize={pageSize}
            totalItems={totalItems}
            label="số dư kho"
            alwaysShowControls={isAdmin}
            pageSizeOptions={isAdmin ? ADMIN_PAGE_SIZE_OPTIONS : undefined}
            onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit })}
            onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
          />
        )}
      </div>
    </section>
  );
}
