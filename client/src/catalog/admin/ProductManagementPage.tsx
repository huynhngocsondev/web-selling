import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Archive, History, Pencil, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import {
  archiveAdminCatalogRecord,
  AuthApiError,
  getAdminArchivedVariants,
  getAdminCatalogCategories,
  getAdminCatalogProducts,
  restoreAdminCatalogRecord,
  type AdminArchivedVariant,
  type CatalogCategory,
  type CatalogPage,
  type CatalogProduct,
} from '../../api';
import FormMessage from '../../components/FormMessage';
import { useToast } from '../../components/ToastProvider';
import AdminStatusBadge from '../../components/AdminStatusBadge';
import AdminTableActions from '../../components/AdminTableActions';
import UnderlineTabs, { underlineTabId, underlineTabPanelId } from '../../components/UnderlineTabs';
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
import { BrokenImageFallback, CatalogImage, CatalogEmpty, CatalogLoading } from '../CatalogStates';
import { catalogImageSrc } from '../../api';
import ListPagination from '../../components/ListPagination';
import useListFilterDraft from '../../lib/useListFilterDraft';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../../lib/list-query';
import SectionHeading from '../../components/SectionHeading';
import { adminProducts } from '../../layouts/admin-navigation';
import CatalogLifecycleDialog from './CatalogLifecycleDialog';
import CatalogLifecycleHistoryDialog from './CatalogLifecycleHistoryDialog';
import {
  applyCatalogListSearch,
  clearCatalogListSearch,
  readCatalogArchiveType,
  readCatalogArchiveView,
} from './catalog-lifecycle-query';
import { formatVariantAttributes } from '../variant-attributes';

function flatten(
  categories: CatalogCategory[],
  depth = 0,
  parentName = '',
): Array<CatalogCategory & { depth: number; parentName: string }> {
  return categories.flatMap((category) => [
    { ...category, depth, parentName },
    ...flatten(category.children, depth + 1, category.name),
  ]);
}

function priceLabel(product: CatalogProduct): string {
  if (product.startingPriceVnd === null) return 'Chưa có giá';
  const amount = `${new Intl.NumberFormat('vi-VN').format(BigInt(product.startingPriceVnd))} ₫`;
  return product.hasPriceRange ? `Từ ${amount}` : amount;
}

function archiveSummary(record: { lastArchivedAt?: string; lastArchivedBy?: string }): string {
  if (!record.lastArchivedAt) return 'Chưa có thời điểm lưu trữ';
  const at = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(
    new Date(record.lastArchivedAt),
  );
  return `Lưu trữ ${at}${record.lastArchivedBy ? ` · Admin ${record.lastArchivedBy}` : ''}`;
}

type RestoreTarget =
  | { type: 'products'; id: string; label: string; detail: string }
  | { type: 'variants'; id: string; label: string; detail: string };

export default function ProductManagementPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [data, setData] = useState<CatalogPage<CatalogProduct> | null>(null);
  const [archivedVariants, setArchivedVariants] = useState<CatalogPage<AdminArchivedVariant> | null>(null);
  const view = readCatalogArchiveView(searchParams);
  const archiveType = readCatalogArchiveType(searchParams);
  const query = searchParams.get('q') ?? '';
  const categoryId = searchParams.get('categoryId') ?? '';
  const businessStatusValue = searchParams.get('businessStatus') ?? 'all';
  const businessStatus =
    businessStatusValue === 'ACTIVE' || businessStatusValue === 'DISCONTINUED' ? businessStatusValue : '';
  const variantActiveValue = searchParams.get('variantActive') ?? 'all';
  const variantActive =
    variantActiveValue === 'true' || variantActiveValue === 'false' ? variantActiveValue : '';
  const page = readPositivePage(searchParams.get('page'));
  const pageSize = readAdminPageSize(searchParams.get('limit'));
  const [filterDraft, setFilterDraft] = useListFilterDraft({
    q: query,
    categoryId,
    businessStatus: businessStatus ?? '',
    variantActive: variantActive ?? '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [archiveTarget, setArchiveTarget] = useState<CatalogProduct | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<RestoreTarget | null>(null);
  const [restorePending, setRestorePending] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [lifecycleNotice, setLifecycleNotice] = useState('');
  const actionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const restoreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{
    targetType: 'PRODUCT' | 'VARIANT';
    id: string;
    label: string;
  } | null>(null);
  const pageHeadingRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    const listRequest =
      view === 'archived' && archiveType === 'sku'
        ? getAdminArchivedVariants({ view: 'archived', q: query, page, limit: pageSize })
        : getAdminCatalogProducts({
            view,
            q: query,
            categoryId: view === 'active' ? categoryId : undefined,
            businessStatus:
              view === 'active' && businessStatus ? (businessStatus as 'ACTIVE' | 'DISCONTINUED') : undefined,
            variantActive: view === 'active' && variantActive ? variantActive === 'true' : undefined,
            page,
            limit: pageSize,
          });
    void Promise.all([getAdminCatalogCategories(), listRequest])
      .then(([nextCategories, nextData]) => {
        if (!current) return;
        setCategories(nextCategories);
        if (view === 'archived' && archiveType === 'sku') {
          setArchivedVariants(nextData as CatalogPage<AdminArchivedVariant>);
          setData(null);
          if (nextData.page !== page) patchListQuery(setSearchParams, { page: nextData.page }, null);
        } else {
          setData(nextData as CatalogPage<CatalogProduct>);
          setArchivedVariants(null);
          if (nextData.page !== page) patchListQuery(setSearchParams, { page: nextData.page }, null);
        }
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setData(null);
        setArchivedVariants(null);
        setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được danh sách catalog.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [
    view,
    archiveType,
    query,
    categoryId,
    businessStatus,
    variantActive,
    page,
    pageSize,
    reload,
    setSearchParams,
  ]);

  const clearFilters = () => {
    setFilterDraft({ q: '', categoryId: '', businessStatus: '', variantActive: '' });
    setSearchParams(
      (current) => {
        const next = view === 'archived' ? clearCatalogListSearch(current) : new URLSearchParams(current);
        if (view === 'active')
          for (const key of ['q', 'categoryId', 'businessStatus', 'variantActive', 'page']) next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  const applyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (view === 'archived') {
      const next = applyCatalogListSearch(searchParams, filterDraft.q);
      setFilterDraft((current) => ({ ...current, q: next.get('q') ?? '' }));
      setSearchParams(next);
      return;
    }
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (
      next.q === query &&
      next.categoryId === categoryId &&
      next.businessStatus === (businessStatus ?? '') &&
      next.variantActive === (variantActive ?? '') &&
      page === 1 &&
      !searchParams.has('page')
    )
      return;
    patchListQuery(setSearchParams, {
      q: next.q || undefined,
      categoryId: next.categoryId || undefined,
      businessStatus: next.businessStatus || undefined,
      variantActive: next.variantActive || undefined,
    });
  };

  const selectView = (nextView: 'active' | 'archived') => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (nextView === 'active') {
        next.delete('view');
        next.delete('archiveType');
      } else {
        next.set('view', 'archived');
        if (!next.has('archiveType')) next.set('archiveType', 'product');
      }
      next.delete('page');
      return next;
    });
  };

  const selectArchiveType = (nextType: 'product' | 'sku') => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('view', 'archived');
      next.set('archiveType', nextType);
      next.delete('page');
      return next;
    });
  };

  const openRestore = (target: RestoreTarget, trigger: HTMLButtonElement) => {
    restoreTriggerRef.current = trigger;
    setRestoreError('');
    setRestoreTarget(target);
    setError('');
  };

  const confirmRestore = async () => {
    if (!restoreTarget || restorePending) return;
    setRestorePending(true);
    setRestoreError('');
    try {
      await restoreAdminCatalogRecord(restoreTarget.type, restoreTarget.id);
      toast.success({
        title: 'Thành công',
        message: restoreTarget.type === 'products' ? 'Đã khôi phục sản phẩm.' : 'Đã khôi phục SKU.',
      });
      setLifecycleNotice(
        restoreTarget.type === 'products'
          ? `Đã khôi phục sản phẩm "${restoreTarget.label}". Sản phẩm đang ở trạng thái ngừng kinh doanh.`
          : `Đã khôi phục ${restoreTarget.label}. SKU đang ở trạng thái không hoạt động và chưa thể bán.`,
      );
      setRestoreTarget(null);
      setReload((value) => value + 1);
    } catch (reason) {
      setRestoreError(reason instanceof Error ? reason.message : 'Chưa khôi phục được bản ghi. Hãy thử lại.');
      if (reason instanceof AuthApiError && reason.status === 409) setReload((value) => value + 1);
    } finally {
      setRestorePending(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    await archiveAdminCatalogRecord('products', archiveTarget.id);
    toast.success({ title: 'Thành công', message: 'Đã lưu trữ sản phẩm.' });
    setLifecycleNotice(
      `Đã lưu trữ sản phẩm "${archiveTarget.name}". Các SKU con không thể mua cho tới khi sản phẩm được khôi phục và bật bán lại.`,
    );
    setReload((value) => value + 1);
  };

  const productList = data?.items ?? [];
  const variantList = archivedVariants?.items ?? [];
  const totalItems =
    view === 'archived' && archiveType === 'sku' ? archivedVariants?.totalItems : data?.totalItems;
  const shownPage =
    view === 'archived' && archiveType === 'sku' ? (archivedVariants?.page ?? page) : (data?.page ?? page);
  const shownPageSize =
    view === 'archived' && archiveType === 'sku'
      ? (archivedVariants?.pageSize ?? pageSize)
      : (data?.pageSize ?? pageSize);

  return (
    <div className="mx-auto max-w-screen-2xl">
      <header
        ref={pageHeadingRef}
        tabIndex={-1}
        className="mt-2 flex flex-wrap items-end justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <SectionHeading
          level="h1"
          icon={<adminProducts.icon className="size-4" />}
          title="Sản phẩm và SKU"
          description="Quản lý thông tin, trạng thái bán và bản ghi đã lưu trữ."
          className="mb-0"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setReload((value) => value + 1)}
            className="min-h-11"
          >
            <RefreshCw aria-hidden="true" />
            Tải lại
          </Button>
          {view === 'active' && (
            <Button asChild className="min-h-11">
              <Link to={`/admin/catalog/products/new${location.search}`}>
                <Plus aria-hidden="true" />
                Tạo sản phẩm
              </Link>
            </Button>
          )}
        </div>
      </header>

      {error && (
        <div className="mt-5">
          <FormMessage
            title="Chưa tải hoặc hoàn tất được thao tác"
            message={error}
            action={
              <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
                Thử lại
              </Button>
            }
          />
        </div>
      )}
      {lifecycleNotice && (
        <div className="mt-5">
          <FormMessage variant="info" title="Đã cập nhật catalog" message={lifecycleNotice} />
        </div>
      )}

      <div className="mt-3">
        <UnderlineTabs
          id="admin-catalog-view"
          label="Danh sách catalog"
          value={view}
          options={[
            { value: 'active', label: 'Sản phẩm' },
            { value: 'archived', label: 'Đã lưu trữ' },
          ]}
          onChange={selectView}
        />
      </div>

      <div
        role="tabpanel"
        id={underlineTabPanelId('admin-catalog-view', view)}
        aria-labelledby={underlineTabId('admin-catalog-view', view)}
      >
        {view === 'archived' && (
          <div className="mt-3">
            <UnderlineTabs
              id="admin-archived-catalog-type"
              label="Loại bản ghi đã lưu trữ"
              value={archiveType}
              options={[
                { value: 'product', label: 'Sản phẩm' },
                { value: 'sku', label: 'SKU' },
              ]}
              onChange={selectArchiveType}
            />
          </div>
        )}

        <section
          aria-labelledby="admin-product-filters-heading"
          className="mt-4 border border-border bg-surface p-4 sm:p-5"
        >
          <h2 id="admin-product-filters-heading" className="text-base font-semibold text-ink">
            {view === 'archived' ? 'Tìm trong danh sách đã lưu trữ' : 'Tìm và lọc sản phẩm'}
          </h2>
          <ListSearchForm
            id="admin-product-search"
            label={
              view === 'archived' && archiveType === 'sku'
                ? 'Tìm theo SKU, tên sản phẩm hoặc mã sản phẩm'
                : 'Tìm theo tên, mã hoặc SKU'
            }
            value={filterDraft.q}
            onChange={(q) => setFilterDraft((current) => ({ ...current, q }))}
            onSubmit={applyFilters}
            onClear={clearFilters}
            clearDisabled={
              !filterDraft.q &&
              !filterDraft.categoryId &&
              !filterDraft.businessStatus &&
              !filterDraft.variantActive &&
              !query &&
              !categoryId &&
              !businessStatus &&
              !variantActive
            }
            className="mt-4"
            fieldsClassName={
              view === 'active'
                ? 'md:grid-cols-2 xl:grid-cols-[minmax(19rem,1.4fr)_repeat(3,minmax(9rem,1fr))]'
                : 'sm:grid-cols-[minmax(16rem,1fr)]'
            }
          >
            {view === 'active' && (
              <>
                <div>
                  <label htmlFor="admin-product-category" className="mb-2 block text-sm font-medium">
                    Danh mục
                  </label>
                  <select
                    id="admin-product-category"
                    value={filterDraft.categoryId}
                    onChange={(event) =>
                      setFilterDraft((current) => ({ ...current, categoryId: event.target.value }))
                    }
                    className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <option value="">Tất cả</option>
                    {flatten(categories).map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.depth > 0 ? `${category.parentName} / ${category.name}` : category.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="admin-product-status" className="mb-2 block text-sm font-medium">
                    Trạng thái sản phẩm
                  </label>
                  <select
                    id="admin-product-status"
                    value={filterDraft.businessStatus}
                    onChange={(event) =>
                      setFilterDraft((current) => ({ ...current, businessStatus: event.target.value }))
                    }
                    className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <option value="">Tất cả</option>
                    <option value="ACTIVE">Đang kinh doanh</option>
                    <option value="DISCONTINUED">Ngừng kinh doanh</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="admin-variant-status" className="mb-2 block text-sm font-medium">
                    Trạng thái biến thể
                  </label>
                  <select
                    id="admin-variant-status"
                    value={filterDraft.variantActive}
                    onChange={(event) =>
                      setFilterDraft((current) => ({ ...current, variantActive: event.target.value }))
                    }
                    className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <option value="">Tất cả</option>
                    <option value="true">Có biến thể đang hoạt động</option>
                    <option value="false">Có biến thể không hoạt động</option>
                  </select>
                </div>
              </>
            )}
          </ListSearchForm>
        </section>

        <section
          role={view === 'archived' ? 'tabpanel' : undefined}
          id={
            view === 'archived' ? underlineTabPanelId('admin-archived-catalog-type', archiveType) : undefined
          }
          aria-labelledby={
            view === 'archived'
              ? underlineTabId('admin-archived-catalog-type', archiveType)
              : 'admin-products-list-heading'
          }
          className="mt-6 min-w-0 border border-border bg-surface p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border pb-3">
            <h2 id="admin-products-list-heading" className="text-base font-semibold text-ink">
              {view === 'active'
                ? 'Danh sách sản phẩm'
                : archiveType === 'product'
                  ? 'Sản phẩm đã lưu trữ'
                  : 'SKU đã lưu trữ'}
            </h2>
            {totalItems !== undefined && (
              <p className="m-0 text-sm text-secondary-text" aria-live="polite">
                {totalItems} {view === 'archived' && archiveType === 'sku' ? 'SKU' : 'sản phẩm'}
              </p>
            )}
          </div>

          {loading ? (
            <div className="p-4">
              <CatalogLoading>Đang tải danh sách…</CatalogLoading>
            </div>
          ) : error ? null : view === 'archived' && archiveType === 'sku' ? (
            variantList.length === 0 ? (
              <div className="p-4">
                <CatalogEmpty>Chưa có SKU phù hợp trong danh sách đã lưu trữ.</CatalogEmpty>
              </div>
            ) : (
              <>
                <div className="mt-5 hidden overflow-x-auto lg:block">
                  <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
                    <thead className="bg-surface-muted text-secondary-text">
                      <tr>
                        <th className="px-4 py-3 font-medium">SKU</th>
                        <th className="px-4 py-3 font-medium">Sản phẩm</th>
                        <th className="px-4 py-3 font-medium">Trạng thái</th>
                        <th className="px-4 py-3 font-medium">Lưu trữ lần gần nhất</th>
                        <th className="px-4 py-3 text-right font-medium">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {variantList.map((variant) => (
                        <tr key={variant.id}>
                          <td className="px-4 py-4">
                            <span className="font-semibold">{variant.sku}</span>
                            <span className="mt-1 block text-xs text-secondary-text">
                              {formatVariantAttributes(variant.attributes, variant.attributeLabels) ||
                                'SKU mặc định'}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            {variant.productName ?? 'Sản phẩm không xác định'}
                            <span className="mt-1 block text-xs text-secondary-text">
                              {variant.productCode ?? ''}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            {variant.isActive ? 'Đang hoạt động trước khi lưu trữ' : 'Không hoạt động'}
                          </td>
                          <td className="px-4 py-4 text-secondary-text">{archiveSummary(variant)}</td>
                          <td className="px-4 py-3 text-right">
                            <AdminTableActions
                              recordLabel={`SKU ${variant.sku}`}
                              onMenuOpen={(trigger) => {
                                actionTriggerRef.current = trigger;
                                historyTriggerRef.current = trigger;
                              }}
                              primary={
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={(event) =>
                                    openRestore(
                                      {
                                        type: 'variants',
                                        id: variant.id,
                                        label: `SKU ${variant.sku}`,
                                        detail: `Sản phẩm: ${variant.productName ?? 'Không xác định'}. Sau khi khôi phục, SKU ở trạng thái không hoạt động và chưa thể bán.`,
                                      },
                                      event.currentTarget,
                                    )
                                  }
                                >
                                  <RotateCcw aria-hidden="true" />
                                  Khôi phục
                                </Button>
                              }
                              menuActions={[
                                {
                                  label: 'Xem lịch sử',
                                  icon: <History />,
                                  onSelect: () => {
                                    if (actionTriggerRef.current) {
                                      historyTriggerRef.current = actionTriggerRef.current;
                                      setHistoryTarget({
                                        targetType: 'VARIANT',
                                        id: variant.id,
                                        label: `SKU ${variant.sku}`,
                                      });
                                    }
                                  },
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="mt-4 grid gap-3 p-0 lg:hidden">
                  {variantList.map((variant) => (
                    <li key={variant.id} className="list-none border border-border bg-surface p-4">
                      <dl className="grid gap-3">
                        <div>
                          <dt className="text-xs text-secondary-text">SKU</dt>
                          <dd className="mt-1 break-all font-semibold">{variant.sku}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-secondary-text">Sản phẩm</dt>
                          <dd className="mt-1">
                            {variant.productName ?? 'Sản phẩm không xác định'} · {variant.productCode ?? ''}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-secondary-text">Lưu trữ lần gần nhất</dt>
                          <dd className="mt-1 text-sm text-secondary-text">{archiveSummary(variant)}</dd>
                        </div>
                      </dl>
                      <div className="mt-3 flex justify-end border-t border-border pt-3">
                        <AdminTableActions
                          recordLabel={`SKU ${variant.sku}`}
                          onMenuOpen={(trigger) => {
                            actionTriggerRef.current = trigger;
                            historyTriggerRef.current = trigger;
                          }}
                          primary={
                            <Button
                              type="button"
                              variant="outline"
                              onClick={(event) =>
                                openRestore(
                                  {
                                    type: 'variants',
                                    id: variant.id,
                                    label: `SKU ${variant.sku}`,
                                    detail: `Sản phẩm: ${variant.productName ?? 'Không xác định'}. Sau khi khôi phục, SKU ở trạng thái không hoạt động và chưa thể bán.`,
                                  },
                                  event.currentTarget,
                                )
                              }
                            >
                              <RotateCcw aria-hidden="true" />
                              Khôi phục
                            </Button>
                          }
                          menuActions={[
                            {
                              label: 'Xem lịch sử',
                              icon: <History />,
                              onSelect: () => {
                                if (actionTriggerRef.current) {
                                  historyTriggerRef.current = actionTriggerRef.current;
                                  setHistoryTarget({
                                    targetType: 'VARIANT',
                                    id: variant.id,
                                    label: `SKU ${variant.sku}`,
                                  });
                                }
                              },
                            },
                          ]}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )
          ) : productList.length === 0 ? (
            <div className="p-4">
              <CatalogEmpty>
                {view === 'active'
                  ? 'Chưa có sản phẩm phù hợp với bộ lọc.'
                  : 'Chưa có sản phẩm phù hợp trong danh sách đã lưu trữ.'}
              </CatalogEmpty>
            </div>
          ) : (
            <>
              <div className="mt-5 hidden overflow-x-auto lg:block">
                <table
                  className={`w-full ${view === 'archived' ? 'min-w-[72rem]' : 'min-w-[64rem]'} table-fixed border-collapse text-left text-sm`}
                >
                  <thead className="bg-surface-muted text-secondary-text">
                    <tr>
                      <th className="w-[8%] px-4 py-3 font-medium">Ảnh</th>
                      <th className={`${view === 'archived' ? 'w-[20%]' : 'w-[23%]'} px-4 py-3 font-medium`}>
                        Sản phẩm
                      </th>
                      <th className={`${view === 'archived' ? 'w-[13%]' : 'w-[16%]'} px-4 py-3 font-medium`}>
                        Danh mục
                      </th>
                      <th className={`${view === 'archived' ? 'w-[11%]' : 'w-[13%]'} px-4 py-3 font-medium`}>
                        Giá thấp nhất
                      </th>
                      <th className={`${view === 'archived' ? 'w-[14%]' : 'w-[18%]'} px-4 py-3 font-medium`}>
                        Trạng thái
                      </th>
                      {view === 'archived' && (
                        <th className="w-[17%] px-4 py-3 font-medium">Lưu trữ lần gần nhất</th>
                      )}
                      <th
                        className={`${view === 'archived' ? 'w-[17%]' : 'w-[20%]'} whitespace-nowrap px-4 py-3 text-right font-medium`}
                      >
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {productList.map((product) => {
                      const category = flatten(categories).find((item) => item.id === product.categoryId);
                      return (
                        <tr key={product.id}>
                          <td className="px-4 py-4">
                            <div className="relative h-12 w-16 overflow-hidden rounded border border-border bg-surface-muted">
                              {product.images[0] ? (
                                <>
                                  <CatalogImage
                                    src={catalogImageSrc(product.images[0].url)}
                                    alt={product.images[0].altText}
                                    className="h-12 w-16 object-cover"
                                  />
                                  <BrokenImageFallback
                                    alt={product.images[0].altText}
                                    className="absolute inset-0 w-full"
                                  />
                                </>
                              ) : (
                                <span className="grid h-12 place-items-center text-xs text-secondary-text">
                                  Chưa có ảnh
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <span className="block break-words font-semibold">{product.name}</span>
                            <span className="mt-1 block text-xs text-secondary-text">
                              {product.productCode} · {product.variants.length} SKU trong danh sách này
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            {category?.name ??
                              (view === 'archived' ? 'Danh mục đã lưu trữ' : 'Danh mục không xác định')}
                          </td>
                          <td className="px-4 py-4">{priceLabel(product)}</td>
                          <td className="px-4 py-4">
                            <AdminStatusBadge
                              tone={product.businessStatus === 'ACTIVE' ? 'positive' : 'neutral'}
                            >
                              {product.businessStatus === 'ACTIVE' ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}
                            </AdminStatusBadge>
                          </td>
                          {view === 'archived' && (
                            <td className="px-4 py-4 text-secondary-text">{archiveSummary(product)}</td>
                          )}
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <AdminTableActions
                              recordLabel={product.name}
                              onMenuOpen={(trigger) => {
                                actionTriggerRef.current = trigger;
                                historyTriggerRef.current = trigger;
                              }}
                              primary={
                                view === 'active' ? (
                                  <Button asChild variant="outline">
                                    <Link to={`/admin/catalog/products/${product.id}${location.search}`}>
                                      <Pencil aria-hidden="true" />
                                      Sửa
                                    </Link>
                                  </Button>
                                ) : (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    onClick={(event) =>
                                      openRestore(
                                        {
                                          type: 'products',
                                          id: product.id,
                                          label: product.name,
                                          detail: `Mã sản phẩm: ${product.productCode}. Sau khi khôi phục, sản phẩm ở trạng thái ngừng kinh doanh.`,
                                        },
                                        event.currentTarget,
                                      )
                                    }
                                  >
                                    <RotateCcw aria-hidden="true" />
                                    Khôi phục
                                  </Button>
                                )
                              }
                              menuActions={[
                                {
                                  label: 'Xem lịch sử',
                                  icon: <History />,
                                  onSelect: () => {
                                    if (actionTriggerRef.current) {
                                      historyTriggerRef.current = actionTriggerRef.current;
                                      setHistoryTarget({
                                        targetType: 'PRODUCT',
                                        id: product.id,
                                        label: `Sản phẩm ${product.name}`,
                                      });
                                    }
                                  },
                                },
                                ...(view === 'active'
                                  ? [
                                      {
                                        label: 'Lưu trữ',
                                        icon: <Archive />,
                                        destructive: true,
                                        onSelect: () => setArchiveTarget(product),
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ul className="mt-4 grid gap-3 p-0 lg:hidden">
                {productList.map((product) => (
                  <li key={product.id} className="list-none border border-border bg-surface p-4">
                    <dl className="grid grid-cols-2 gap-3">
                      <div className="col-span-2">
                        <dt className="text-xs text-secondary-text">Sản phẩm</dt>
                        <dd className="mt-1 break-words font-semibold">
                          {product.name} · {product.productCode}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Danh mục</dt>
                        <dd className="mt-1">
                          {flatten(categories).find((item) => item.id === product.categoryId)?.name ??
                            'Danh mục đã lưu trữ'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Trạng thái</dt>
                        <dd className="mt-1">
                          {product.businessStatus === 'ACTIVE' ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}
                        </dd>
                      </div>
                      {view === 'archived' && (
                        <div className="col-span-2">
                          <dt className="text-xs text-secondary-text">Lưu trữ lần gần nhất</dt>
                          <dd className="mt-1 text-sm text-secondary-text">{archiveSummary(product)}</dd>
                        </div>
                      )}
                    </dl>
                    <div className="mt-3 flex justify-end border-t border-border pt-3">
                      <AdminTableActions
                        recordLabel={product.name}
                        onMenuOpen={(trigger) => {
                          actionTriggerRef.current = trigger;
                          historyTriggerRef.current = trigger;
                        }}
                        primary={
                          view === 'active' ? (
                            <Button asChild variant="outline">
                              <Link to={`/admin/catalog/products/${product.id}${location.search}`}>
                                <Pencil aria-hidden="true" />
                                Sửa
                              </Link>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={(event) =>
                                openRestore(
                                  {
                                    type: 'products',
                                    id: product.id,
                                    label: product.name,
                                    detail: `Mã sản phẩm: ${product.productCode}. Sau khi khôi phục, sản phẩm ở trạng thái ngừng kinh doanh.`,
                                  },
                                  event.currentTarget,
                                )
                              }
                            >
                              <RotateCcw aria-hidden="true" />
                              Khôi phục
                            </Button>
                          )
                        }
                        menuActions={[
                          {
                            label: 'Xem lịch sử',
                            icon: <History />,
                            onSelect: () => {
                              if (actionTriggerRef.current) {
                                historyTriggerRef.current = actionTriggerRef.current;
                                setHistoryTarget({
                                  targetType: 'PRODUCT',
                                  id: product.id,
                                  label: `Sản phẩm ${product.name}`,
                                });
                              }
                            },
                          },
                          ...(view === 'active'
                            ? [
                                {
                                  label: 'Lưu trữ',
                                  icon: <Archive />,
                                  destructive: true,
                                  onSelect: () => setArchiveTarget(product),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {!loading && !error && totalItems !== undefined && (
            <ListPagination
              page={shownPage}
              pageSize={shownPageSize}
              totalItems={totalItems}
              label={view === 'archived' && archiveType === 'sku' ? 'SKU' : 'sản phẩm'}
              alwaysShowControls
              pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
              onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit }, 'page')}
              onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
            />
          )}
        </section>
      </div>

      <CatalogLifecycleDialog
        open={archiveTarget !== null}
        title="Lưu trữ sản phẩm?"
        description="Sản phẩm sẽ bị ẩn khỏi cửa hàng và mọi SKU con không thể mua. Trạng thái riêng của từng SKU được giữ nguyên; khôi phục sản phẩm không tự bật bán lại."
        confirmLabel="Lưu trữ sản phẩm"
        triggerRef={actionTriggerRef}
        fallbackFocusRef={pageHeadingRef}
        focusReturnLabel={archiveTarget ? `Thao tác khác cho ${archiveTarget.name}` : undefined}
        onClose={() => setArchiveTarget(null)}
        onConfirm={confirmArchive}
      />
      <Dialog
        open={restoreTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !restorePending) {
            setRestoreTarget(null);
            setRestoreError('');
          }
        }}
      >
        <DialogContent
          className="w-[min(34rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
          onEscapeKeyDown={(event) => {
            if (restorePending) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (restorePending) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            window.requestAnimationFrame(() =>
              window.requestAnimationFrame(() => {
                if (restoreTriggerRef.current?.isConnected) restoreTriggerRef.current.focus();
                else pageHeadingRef.current?.focus();
              }),
            );
          }}
        >
          <DialogHeader className="gap-2">
            <DialogTitle>Xác nhận khôi phục?</DialogTitle>
            <DialogDescription>
              {restoreTarget && (
                <>
                  <span className="font-medium text-ink">{restoreTarget.label}</span>
                  <br />
                </>
              )}
              {restoreTarget?.detail}
            </DialogDescription>
          </DialogHeader>
          {restoreError && <FormMessage title="Chưa khôi phục được bản ghi" message={restoreError} />}
          <DialogFooter className="border-t border-line pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={restorePending}
              onClick={() => {
                setRestoreTarget(null);
                setRestoreError('');
              }}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={restorePending || !restoreTarget}
              aria-busy={restorePending}
              onClick={() => void confirmRestore()}
            >
              {restorePending
                ? 'Đang khôi phục…'
                : restoreTarget?.type === 'variants'
                  ? 'Khôi phục SKU'
                  : 'Khôi phục sản phẩm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CatalogLifecycleHistoryDialog
        open={historyTarget !== null}
        targetType={historyTarget?.targetType ?? 'PRODUCT'}
        targetId={historyTarget?.id ?? ''}
        label={historyTarget?.label ?? 'Catalog'}
        triggerRef={historyTriggerRef}
        fallbackFocusRef={pageHeadingRef}
        focusReturnLabel={
          historyTarget
            ? `Thao tác khác cho ${historyTarget.targetType === 'PRODUCT' ? historyTarget.label.slice('Sản phẩm '.length) : historyTarget.label}`
            : undefined
        }
        onClose={() => setHistoryTarget(null)}
      />
    </div>
  );
}
