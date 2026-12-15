import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  FolderPlus,
  FolderTree,
  History,
  Pencil,
  Plus,
  RotateCcw,
} from 'lucide-react';
import {
  archiveAdminCategoryBranch,
  AuthApiError,
  getAdminArchivedCategories,
  getAdminCategoryArchivePreview,
  getAdminCatalogCategories,
  restoreAdminCategory,
  saveAdminCategory,
  type AdminArchivedCategory,
  type AdminCategoryArchivePreview,
  type CatalogCategory,
  type CatalogPage,
} from '../../api';
import FormMessage from '../../components/FormMessage';
import { useToast } from '../../components/ToastProvider';
import SectionHeading from '../../components/SectionHeading';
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
import { CatalogEmpty, CatalogLoading } from '../CatalogStates';
import CategoryEditorDialog, {
  type CategoryEditorInput,
  type CategoryEditorMode,
} from './CategoryEditorDialog';
import UnsavedNavigationDialog from '../../components/UnsavedNavigationDialog';
import useUnsavedNavigationGuard from '../../routes/useUnsavedNavigationGuard';
import useListFilterDraft from '../../lib/useListFilterDraft';
import { patchListQuery } from '../../lib/list-query';
import { foldSearchText } from '../../lib/search-text';
import { adminCategories } from '../../layouts/admin-navigation';
import ListPagination from '../../components/ListPagination';
import { ADMIN_PAGE_SIZE_OPTIONS, readAdminPageSize, readPositivePage } from '../../lib/list-query';
import CatalogLifecycleHistoryDialog from './CatalogLifecycleHistoryDialog';
import {
  applyCatalogListSearch,
  clearCatalogListSearch,
  readCatalogArchiveView,
} from './catalog-lifecycle-query';
import { categoryRows, paginateCategoryTree, type CategoryTreeRow } from './category-tree-pagination';

function CategoryIdentity({
  category,
  level,
  expandable = false,
  expanded = false,
  onToggle,
}: CategoryTreeRow & {
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div className={`flex min-w-0 items-center gap-2 ${level === 1 ? 'pl-6 sm:pl-9' : ''}`}>
      {expandable ? (
        <button
          type="button"
          aria-label={`${expanded ? 'Thu gọn' : 'Mở rộng'} danh mục ${category.name}`}
          title={`${expanded ? 'Thu gọn' : 'Mở rộng'} danh mục ${category.name}`}
          aria-expanded={expanded}
          onClick={onToggle}
          className="inline-flex size-11 shrink-0 items-center justify-center border-0 bg-transparent p-0 text-ink shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring hover:bg-transparent"
        >
          {expanded ? (
            <ChevronDown aria-hidden="true" className="size-4" />
          ) : (
            <ChevronRight aria-hidden="true" className="size-4" />
          )}
        </button>
      ) : (
        <span aria-hidden="true" className="inline-flex size-11 shrink-0" />
      )}
      <div className="min-w-0">
        <p className={`m-0 break-words ${level === 0 ? 'font-semibold text-ink' : 'font-medium text-ink'}`}>
          {category.name}
        </p>
        {level === 0 && !category.canReceiveChild && category.children.length === 0 && (
          <p className="mt-1 max-w-xl text-xs leading-5 text-secondary-text">
            Đang có sản phẩm. Chuyển chúng sang danh mục lá khác trước khi thêm nhánh con.
          </p>
        )}
        {category.isActive === false && (
          <p className="mt-1 max-w-xl text-xs leading-5 text-secondary-text">
            Danh mục này đã bị ẩn từ trước và sẽ tiếp tục ngoài cửa hàng. Hãy lưu trữ để chuyển vào danh sách
            Đã lưu trữ nếu nhánh không còn sản phẩm đang bán.
          </p>
        )}
      </div>
    </div>
  );
}

function CategoryActions({
  category,
  level,
  selected,
  busy,
  onEdit,
  onArchive,
  onHistory,
  onAddChild,
  onMenuOpen,
}: {
  category: CatalogCategory;
  level: 0 | 1;
  selected: boolean;
  busy: boolean;
  onEdit: (trigger: HTMLButtonElement) => void;
  onArchive: (trigger: HTMLButtonElement) => void;
  onHistory: (trigger: HTMLButtonElement) => void;
  onAddChild: (trigger: HTMLButtonElement) => void;
  onMenuOpen: (trigger: HTMLButtonElement) => void;
}) {
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <AdminTableActions
      recordLabel={category.name}
      triggerRef={menuTriggerRef}
      onMenuOpen={onMenuOpen}
      disabled={busy}
      primary={
        <Button
          type="button"
          variant={selected ? 'secondary' : 'outline'}
          aria-pressed={selected}
          onClick={(event) => onEdit(event.currentTarget)}
          disabled={busy}
        >
          {selected ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}
          {selected ? 'Đang sửa' : 'Sửa'}
        </Button>
      }
      menuActions={[
        ...(level === 0 && category.canReceiveChild
          ? [
              {
                label: 'Thêm danh mục con',
                icon: <Plus />,
                onSelect: () => {
                  if (menuTriggerRef.current) onAddChild(menuTriggerRef.current);
                },
              },
            ]
          : []),
        {
          label: 'Xem lịch sử',
          icon: <History />,
          onSelect: () => {
            if (menuTriggerRef.current) onHistory(menuTriggerRef.current);
          },
        },
        {
          label: 'Lưu trữ',
          icon: <Archive />,
          destructive: true,
          onSelect: () => {
            if (menuTriggerRef.current) onArchive(menuTriggerRef.current);
          },
        },
      ]}
    />
  );
}

export default function CategoryManagementPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = readCatalogArchiveView(searchParams);
  const query = searchParams.get('q') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const pageSize = readAdminPageSize(searchParams.get('limit'));
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q: query });
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<string>>(() => new Set());
  const [searchCollapsedCategoryIds, setSearchCollapsedCategoryIds] = useState<Set<string>>(() => new Set());
  const expansionInitializedRef = useRef(false);
  const [archivedData, setArchivedData] = useState<CatalogPage<AdminArchivedCategory> | null>(null);
  const [editorMode, setEditorMode] = useState<CategoryEditorMode | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const dialogTriggerRef = useRef<HTMLButtonElement | null>(null);
  const lifecycleTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pageFallbackRef = useRef<HTMLElement | null>(null);
  const focusReturnRef = useRef<
    { kind: 'root' } | { kind: 'action'; categoryName: string; actionName: string } | null
  >(null);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [loading, setLoading] = useState(true);
  const [archiveTarget, setArchiveTarget] = useState<CatalogCategory | null>(null);
  const [archivePreview, setArchivePreview] = useState<AdminCategoryArchivePreview | null>(null);
  const [archivePreviewLoading, setArchivePreviewLoading] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<AdminArchivedCategory | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{ id: string; name: string } | null>(null);
  const [restoreParentId, setRestoreParentId] = useState('');
  const [lifecyclePending, setLifecyclePending] = useState(false);
  const [lifecycleError, setLifecycleError] = useState('');
  const [lifecycleNotice, setLifecycleNotice] = useState<{ title: string; message: string } | null>(null);
  const [lifecycleReload, setLifecycleReload] = useState(0);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const foldedQuery = foldSearchText(query);
  const visibleCategories = foldedQuery
    ? categories.flatMap((root) => {
        if (foldSearchText(root.name).includes(foldedQuery)) return [root];
        const children = root.children.filter((child) => foldSearchText(child.name).includes(foldedQuery));
        return children.length ? [{ ...root, children }] : [];
      })
    : categories;
  const searchExpandedCategoryIds = new Set(
    foldedQuery ? visibleCategories.filter((root) => root.children.length > 0).map((root) => root.id) : [],
  );
  const effectiveExpandedCategoryIds = new Set([
    ...expandedCategoryIds,
    ...[...searchExpandedCategoryIds].filter((id) => !searchCollapsedCategoryIds.has(id)),
  ]);
  const rows = categoryRows(visibleCategories, effectiveExpandedCategoryIds);
  const legacyHiddenCount = categoryRows(categories).filter(
    ({ category }) => category.isActive === false,
  ).length;
  const categoryPage = paginateCategoryTree(visibleCategories, effectiveExpandedCategoryIds, page, pageSize);
  const totalPages = categoryPage.totalPages;
  const safePage = categoryPage.page;
  const pageRows = categoryPage.rows;
  const navigationGuard = useUnsavedNavigationGuard(editorDirty);

  useEffect(() => {
    if (view === 'active' && !loading && !listError && page > totalPages)
      patchListQuery(setSearchParams, { page: totalPages }, null);
  }, [view, loading, listError, page, totalPages, setSearchParams]);

  useEffect(() => {
    setSearchCollapsedCategoryIds(new Set());
  }, [foldedQuery]);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError('');
    setListError('');
    try {
      const nextCategories = await getAdminCatalogCategories();
      setCategories(nextCategories);
      if (!expansionInitializedRef.current) {
        setExpandedCategoryIds(new Set());
        expansionInitializedRef.current = true;
      }
    } catch (reason) {
      setListError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được cây danh mục.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let current = true;
    if (view !== 'archived') {
      setArchivedData(null);
      return () => {
        current = false;
      };
    }
    setLoading(true);
    setListError('');
    void getAdminArchivedCategories({ q: query, page, limit: pageSize })
      .then((result) => {
        if (!current) return;
        setArchivedData(result);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
      })
      .catch((reason: unknown) => {
        if (current) {
          setArchivedData(null);
          setListError(reason instanceof Error ? reason.message : 'Chưa tải được danh mục đã lưu trữ.');
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [view, query, page, pageSize, lifecycleReload, setSearchParams]);

  const restoreDialogFocus = () => {
    const trigger = dialogTriggerRef.current;
    const focusTarget = focusReturnRef.current;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (focusTarget?.kind === 'action') {
          const group = Array.from(document.querySelectorAll<HTMLElement>('[role="group"]')).find(
            (item) =>
              item.getAttribute('aria-label') === `Thao tác ${focusTarget.categoryName}` &&
              item.getClientRects().length > 0,
          );
          const action =
            group &&
            Array.from(group.querySelectorAll<HTMLButtonElement>('button')).find(
              (button) => button.innerText.trim() === focusTarget.actionName,
            );
          if (action) {
            action.focus();
            return;
          }
        }
        if (trigger?.isConnected) trigger.focus();
        else document.getElementById('create-root-category')?.focus();
      }),
    );
  };

  const closeEditorDialog = () => {
    setEditorMode(null);
    restoreDialogFocus();
  };

  const openRootDialog = (trigger: HTMLButtonElement) => {
    dialogTriggerRef.current = trigger;
    focusReturnRef.current = { kind: 'root' };
    setEditorMode({ kind: 'root' });
    setError('');
  };

  const saveFromDialog = async (input: CategoryEditorInput, categoryId?: string) => {
    const saved = await saveAdminCategory(input, categoryId);
    if (categoryId) {
      focusReturnRef.current = { kind: 'action', categoryName: saved.name, actionName: 'Sửa' };
    } else if (input.parentId) {
      const parent = categories.find((category) => category.id === input.parentId);
      setExpandedCategoryIds((current) => new Set(current).add(input.parentId!));
      focusReturnRef.current = parent
        ? { kind: 'action', categoryName: parent.name, actionName: 'Thêm danh mục con' }
        : { kind: 'root' };
    } else {
      focusReturnRef.current = { kind: 'root' };
      setFilterDraft({ q: '' });
      patchListQuery(setSearchParams, { q: undefined, page: undefined }, null);
    }
    toast.success({
      title: 'Thành công',
      message: categoryId
        ? 'Đã lưu danh mục.'
        : input.parentId
          ? 'Đã tạo danh mục con.'
          : 'Đã tạo danh mục gốc.',
    });
    await load(false);
    closeEditorDialog();
  };

  const refreshFromDialog = async () => {
    await load(false);
  };

  const openEditDialog = (category: CatalogCategory, trigger: HTMLButtonElement) => {
    dialogTriggerRef.current = trigger;
    focusReturnRef.current = { kind: 'action', categoryName: category.name, actionName: 'Sửa' };
    setEditorMode({ kind: 'edit', category });
    setError('');
  };

  const openChildDialog = (parent: CatalogCategory, trigger: HTMLButtonElement) => {
    dialogTriggerRef.current = trigger;
    focusReturnRef.current = { kind: 'action', categoryName: parent.name, actionName: 'Thêm danh mục con' };
    setEditorMode({ kind: 'child', parent });
    setError('');
  };

  const openArchivePreview = async (category: CatalogCategory, trigger?: HTMLButtonElement) => {
    if (trigger) lifecycleTriggerRef.current = trigger;
    setArchiveTarget(category);
    setArchivePreview(null);
    setArchiveError('');
    setArchivePreviewLoading(true);
    setError('');
    try {
      setArchivePreview(await getAdminCategoryArchivePreview(category.id));
    } catch (reason) {
      setArchiveError(
        reason instanceof Error ? reason.message : 'Chưa tải được bản xem trước nhánh danh mục.',
      );
    } finally {
      setArchivePreviewLoading(false);
    }
  };

  const archiveCategory = async () => {
    if (
      !archiveTarget ||
      !archivePreview ||
      archivePreviewLoading ||
      archivePreview.blockers.length > 0 ||
      lifecyclePending
    )
      return;
    setLifecyclePending(true);
    setArchiveError('');
    try {
      const result = await archiveAdminCategoryBranch(archiveTarget.id);
      const archivedCount = result.categoryIds.length;
      toast.success({ title: 'Thành công', message: `Đã lưu trữ ${archivedCount} danh mục.` });
      setLifecycleNotice({
        title: 'Đã lưu trữ nhánh danh mục',
        message: `Nhánh “${archiveTarget.name}” đã được lưu trữ. Các danh mục con thuộc nhánh này cũng đã chuyển vào danh sách Đã lưu trữ.`,
      });
      setArchiveTarget(null);
      setArchivePreview(null);
      setLifecycleReload((value) => value + 1);
      await load(false);
    } catch (reason) {
      setArchiveError(reason instanceof Error ? reason.message : 'Chưa lưu trữ được nhánh danh mục.');
      if (reason instanceof AuthApiError && reason.status === 409 && archiveTarget) {
        try {
          setArchivePreview(await getAdminCategoryArchivePreview(archiveTarget.id));
        } catch {
          /* Keep the actionable mutation error visible. */
        }
      }
    } finally {
      setLifecyclePending(false);
    }
  };

  const openRestoreCategory = (category: AdminArchivedCategory, trigger: HTMLButtonElement) => {
    lifecycleTriggerRef.current = trigger;
    const existingParentAvailable =
      category.parentId && categoryRows(categories).some((row) => row.category.id === category.parentId);
    setRestoreParentId(existingParentAvailable ? category.parentId! : '');
    setRestoreTarget(category);
    setLifecycleError('');
  };

  const restoreCategory = async () => {
    if (!restoreTarget || lifecyclePending) return;
    setLifecyclePending(true);
    setLifecycleError('');
    try {
      await restoreAdminCategory(
        restoreTarget.id,
        restoreTarget.parentId && restoreParentId && restoreParentId !== restoreTarget.parentId
          ? restoreParentId
          : undefined,
      );
      setRestoreTarget(null);
      toast.success({ title: 'Thành công', message: `Đã khôi phục danh mục ${restoreTarget.name}.` });
      setLifecycleNotice({
        title: 'Đã khôi phục danh mục',
        message: `Danh mục “${restoreTarget.name}” đã quay lại danh sách chính. Danh mục con vẫn ở trạng thái lưu trữ; trạng thái hiển thị hiện có được giữ nguyên.`,
      });
      setLifecycleReload((value) => value + 1);
      await load(false);
    } catch (reason) {
      setLifecycleError(
        reason instanceof Error
          ? reason.message
          : 'Chưa khôi phục được danh mục. Hãy kiểm tra danh mục cha rồi thử lại.',
      );
    } finally {
      setLifecyclePending(false);
    }
  };

  const toggleCategoryExpanded = (categoryId: string, searchExpanded: boolean, expanded: boolean) => {
    if (expanded) {
      setExpandedCategoryIds((current) => {
        const next = new Set(current);
        next.delete(categoryId);
        return next;
      });
      if (searchExpanded) {
        setSearchCollapsedCategoryIds((current) => new Set(current).add(categoryId));
      }
    } else {
      setExpandedCategoryIds((current) => new Set(current).add(categoryId));
      if (searchExpanded) {
        setSearchCollapsedCategoryIds((current) => {
          const next = new Set(current);
          next.delete(categoryId);
          return next;
        });
      }
    }
  };

  const selectView = (nextView: 'active' | 'archived') => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (nextView === 'active') next.delete('view');
      else next.set('view', 'archived');
      next.delete('page');
      return next;
    });
  };

  const applySearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (view === 'archived') {
      const next = applyCatalogListSearch(searchParams, filterDraft.q);
      setFilterDraft({ q: next.get('q') ?? '' });
      setSearchParams(next);
      return;
    }
    const next = filterDraft.q.trim();
    setFilterDraft({ q: next });
    if (next !== query || page !== 1 || searchParams.has('page'))
      patchListQuery(setSearchParams, { q: next || undefined });
  };

  const clearSearch = () => {
    setFilterDraft({ q: '' });
    setSearchParams(
      (current) => (view === 'archived' ? clearCatalogListSearch(current) : patchSearchParams(current)),
      { replace: true },
    );
  };

  function patchSearchParams(current: URLSearchParams): URLSearchParams {
    const next = new URLSearchParams(current);
    for (const key of ['q', 'page']) next.delete(key);
    return next;
  }

  return (
    <div className="mx-auto max-w-screen-2xl">
      <header
        ref={pageFallbackRef}
        tabIndex={-1}
        className="flex flex-wrap items-end justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <SectionHeading
          level="h1"
          icon={<adminCategories.icon className="size-4" />}
          title="Danh mục"
          description="Quản lý cây hai cấp. Lưu trữ danh mục cha áp dụng cho toàn nhánh sau khi bạn xem lại danh sách."
          className="mb-0"
        />
        {view === 'active' && (
          <Button
            id="create-root-category"
            type="button"
            onClick={(event) => openRootDialog(event.currentTarget)}
            className="min-h-11"
          >
            <FolderPlus aria-hidden="true" />
            Tạo danh mục gốc
          </Button>
        )}
      </header>

      {error && (
        <div className="mt-5">
          <FormMessage title="Chưa hoàn tất thao tác" message={error} />
        </div>
      )}
      {lifecycleNotice && (
        <div className="mt-5">
          <FormMessage variant="info" title={lifecycleNotice.title} message={lifecycleNotice.message} />
        </div>
      )}

      <div className="mt-3">
        <UnderlineTabs
          id="catalog-categories-view"
          label="Danh sách danh mục"
          value={view}
          options={[
            { value: 'active', label: 'Danh sách' },
            { value: 'archived', label: 'Đã lưu trữ' },
          ]}
          onChange={selectView}
        />
      </div>

      <div
        role="tabpanel"
        id={underlineTabPanelId('catalog-categories-view', view)}
        aria-labelledby={underlineTabId('catalog-categories-view', view)}
      >
        <ListSearchForm
          id="category-search"
          label={view === 'archived' ? 'Tìm trong danh mục đã lưu trữ' : 'Tìm theo tên danh mục'}
          value={filterDraft.q}
          onChange={(q) => setFilterDraft({ q })}
          placeholder="Nhập tên danh mục"
          className="mt-4 border border-border bg-surface p-4"
          fieldsClassName="sm:grid-cols-[minmax(16rem,1fr)]"
          onSubmit={applySearch}
          onClear={clearSearch}
          clearDisabled={!query && !filterDraft.q}
        />

        {view === 'active' && !loading && !listError && legacyHiddenCount > 0 && (
          <div className="mt-5">
            <FormMessage
              title={`${legacyHiddenCount} danh mục cũ đang được giữ ngoài cửa hàng`}
              message="Dữ liệu này vẫn không xuất hiện trên storefront. Chọn Lưu trữ ở danh mục gốc để xem và chuyển cả nhánh vào Đã lưu trữ; nếu có sản phẩm đang bán, hãy chuyển các sản phẩm được liệt kê rồi thử lại."
            />
          </div>
        )}

        {view === 'active' ? (
          <section
            aria-labelledby="category-tree-heading"
            className="mt-7 min-w-0 border border-border bg-surface p-4 sm:p-6"
          >
            <SectionHeading
              icon={<FolderTree className="size-5" />}
              titleId="category-tree-heading"
              title="Cây danh mục"
              description="Danh mục con được hiển thị thụt vào bên dưới nhóm cha."
            />
            <div className="mt-5 w-full overflow-x-auto">
              <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-secondary-text">
                  <tr>
                    <th scope="col" className="w-[58%] px-4 py-3 font-medium">
                      Tên danh mục
                    </th>
                    <th scope="col" className="w-[42%] px-4 py-3 text-right font-medium">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {loading ? (
                    <tr>
                      <td colSpan={2} className="p-4">
                        <CatalogLoading>Đang tải cây danh mục…</CatalogLoading>
                      </td>
                    </tr>
                  ) : listError ? (
                    <tr>
                      <td colSpan={2} className="p-4">
                        <FormMessage
                          title="Chưa tải được cây danh mục"
                          message={listError}
                          action={
                            <Button type="button" variant="outline" onClick={() => void load()}>
                              Thử lại
                            </Button>
                          }
                        />
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="p-4">
                        <CatalogEmpty>
                          {categories.length === 0
                            ? 'Chưa có danh mục. Tạo danh mục gốc để bắt đầu.'
                            : 'Không tìm thấy danh mục phù hợp.'}
                        </CatalogEmpty>
                      </td>
                    </tr>
                  ) : (
                    pageRows.map(({ category, level }) => {
                      const isSelected =
                        editorMode?.kind === 'edit' && editorMode.category.id === category.id;
                      return (
                        <tr
                          key={category.id}
                          data-selected={isSelected || undefined}
                          className={`align-middle transition-colors data-[selected=true]:bg-surface-muted ${level === 1 ? 'bg-canvas/60' : 'bg-surface'}`}
                        >
                          <td className="px-4 py-4">
                            <CategoryIdentity
                              category={category}
                              level={level}
                              expandable={level === 0 && category.children.length > 0}
                              expanded={effectiveExpandedCategoryIds.has(category.id)}
                              onToggle={() =>
                                toggleCategoryExpanded(
                                  category.id,
                                  searchExpandedCategoryIds.has(category.id),
                                  effectiveExpandedCategoryIds.has(category.id),
                                )
                              }
                            />
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex justify-end">
                              <CategoryActions
                                category={category}
                                level={level}
                                selected={isSelected}
                                busy={lifecyclePending}
                                onEdit={(trigger) => openEditDialog(category, trigger)}
                                onArchive={(trigger) => void openArchivePreview(category, trigger)}
                                onHistory={(trigger) => {
                                  historyTriggerRef.current = trigger;
                                  setHistoryTarget({ id: category.id, name: category.name });
                                }}
                                onAddChild={(trigger) => openChildDialog(category, trigger)}
                                onMenuOpen={(trigger) => {
                                  lifecycleTriggerRef.current = trigger;
                                  historyTriggerRef.current = trigger;
                                }}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {!loading && !listError && (
              <ListPagination
                page={safePage}
                pageSize={pageSize}
                totalItems={categoryPage.totalRoots}
                label="danh mục gốc"
                pageSizeLabel="Danh mục gốc mỗi trang"
                alwaysShowControls
                pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
                onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit }, 'page')}
                onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
              />
            )}
          </section>
        ) : (
          <section
            aria-labelledby="archived-category-heading"
            className="mt-7 min-w-0 border border-border bg-surface p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border pb-3">
              <h2 id="archived-category-heading" className="text-base font-semibold text-ink">
                Danh mục đã lưu trữ
              </h2>
              {archivedData && (
                <p className="m-0 text-sm text-secondary-text" aria-live="polite">
                  {archivedData.totalItems} danh mục
                </p>
              )}
            </div>
            {loading ? (
              <div className="p-4">
                <CatalogLoading>Đang tải danh mục đã lưu trữ…</CatalogLoading>
              </div>
            ) : listError ? (
              <div className="p-4">
                <FormMessage
                  title="Chưa tải được danh sách"
                  message={listError}
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setLifecycleReload((value) => value + 1)}
                    >
                      Thử lại
                    </Button>
                  }
                />
              </div>
            ) : !archivedData?.items.length ? (
              <div className="p-4">
                <CatalogEmpty>Chưa có danh mục phù hợp trong danh sách đã lưu trữ.</CatalogEmpty>
              </div>
            ) : (
              <>
                <div className="mt-5 hidden overflow-x-auto lg:block">
                  <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
                    <thead className="bg-surface-muted text-secondary-text">
                      <tr>
                        <th className="w-[48%] px-4 py-3 font-medium">Danh mục</th>
                        <th className="w-[22%] px-4 py-3 font-medium">Danh mục cha</th>
                        <th className="w-[20%] px-4 py-3 font-medium">Lưu trữ lần gần nhất</th>
                        <th className="px-4 py-3 text-right font-medium">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {archivedData.items.map((category) => (
                        <tr key={category.id}>
                          <td className="px-4 py-4">
                            <CategoryIdentity
                              category={{ ...category, children: [] }}
                              level={category.parentId ? 1 : 0}
                            />
                          </td>
                          <td className="px-4 py-4">{category.parentName ?? 'Danh mục gốc'}</td>
                          <td className="px-4 py-4 text-secondary-text">
                            {category.lifecycleEvents[0]
                              ? `${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(category.lifecycleEvents[0].occurredAt))} · Admin ${category.lifecycleEvents[0].actorId}`
                              : 'Chưa có thời điểm lưu trữ'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <AdminTableActions
                              recordLabel={category.name}
                              onMenuOpen={(trigger) => {
                                lifecycleTriggerRef.current = trigger;
                                historyTriggerRef.current = trigger;
                              }}
                              primary={
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={(event) => openRestoreCategory(category, event.currentTarget)}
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
                                    if (lifecycleTriggerRef.current) {
                                      historyTriggerRef.current = lifecycleTriggerRef.current;
                                      setHistoryTarget({ id: category.id, name: category.name });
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
                  {archivedData.items.map((category) => (
                    <li key={category.id} className="list-none border border-border bg-surface p-4">
                      <dl className="grid gap-3">
                        <div>
                          <dt className="text-xs text-secondary-text">Danh mục</dt>
                          <dd className="mt-1 font-semibold">
                            {category.parentId && (
                              <CornerDownRight aria-hidden="true" className="mr-2 inline size-4" />
                            )}
                            {category.name}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-secondary-text">Danh mục cha</dt>
                          <dd className="mt-1">{category.parentName ?? 'Danh mục gốc'}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-secondary-text">Lưu trữ lần gần nhất</dt>
                          <dd className="mt-1 text-sm text-secondary-text">
                            {category.lifecycleEvents[0]?.actorId ?? 'Chưa có người thao tác'}
                            {category.lifecycleEvents[0]
                              ? ` · ${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(category.lifecycleEvents[0].occurredAt))}`
                              : ''}
                          </dd>
                        </div>
                      </dl>
                      <div className="mt-3 flex justify-end border-t border-border pt-3">
                        <AdminTableActions
                          recordLabel={category.name}
                          onMenuOpen={(trigger) => {
                            lifecycleTriggerRef.current = trigger;
                            historyTriggerRef.current = trigger;
                          }}
                          primary={
                            <Button
                              type="button"
                              variant="outline"
                              onClick={(event) => openRestoreCategory(category, event.currentTarget)}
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
                                if (lifecycleTriggerRef.current) {
                                  historyTriggerRef.current = lifecycleTriggerRef.current;
                                  setHistoryTarget({ id: category.id, name: category.name });
                                }
                              },
                            },
                          ]}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
                <ListPagination
                  page={archivedData.page}
                  pageSize={archivedData.pageSize}
                  totalItems={archivedData.totalItems}
                  label="danh mục"
                  alwaysShowControls
                  pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
                  onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit }, 'page')}
                  onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
                />
              </>
            )}
          </section>
        )}
      </div>
      {editorMode && (
        <CategoryEditorDialog
          key={
            editorMode.kind === 'edit'
              ? `edit-${editorMode.category.id}`
              : editorMode.kind === 'child'
                ? `child-${editorMode.parent.id}`
                : 'root-new'
          }
          mode={editorMode}
          categories={categories}
          onSave={saveFromDialog}
          onClose={closeEditorDialog}
          onRestoreFocus={restoreDialogFocus}
          onConflictRefresh={refreshFromDialog}
          onDirtyChange={setEditorDirty}
        />
      )}
      <Dialog
        open={archiveTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !lifecyclePending) {
            setArchiveTarget(null);
            setArchivePreview(null);
            setArchiveError('');
          }
        }}
      >
        <DialogContent
          className="max-h-[min(90vh,52rem)] w-[min(46rem,calc(100vw-2rem))] gap-5 overflow-y-auto p-5 sm:p-6"
          onEscapeKeyDown={(event) => {
            if (lifecyclePending) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (lifecyclePending) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            window.requestAnimationFrame(() =>
              window.requestAnimationFrame(() => {
                if (lifecycleTriggerRef.current?.isConnected) lifecycleTriggerRef.current.focus();
                else pageFallbackRef.current?.focus();
              }),
            );
          }}
        >
          <DialogHeader className="gap-2">
            <DialogTitle>Lưu trữ cả nhánh danh mục?</DialogTitle>
            <DialogDescription>
              {archiveTarget
                ? `Xem lại các danh mục thuộc nhánh “${archiveTarget.name}”. Một lần xác nhận sẽ lưu trữ tất cả mục chưa lưu trữ trong danh sách này.`
                : 'Xem lại danh mục bị ảnh hưởng trước khi lưu trữ.'}
            </DialogDescription>
          </DialogHeader>
          {archivePreviewLoading ? (
            <CatalogLoading>Đang kiểm tra nhánh và sản phẩm…</CatalogLoading>
          ) : archivePreview ? (
            <div className="grid gap-5">
              <section
                aria-labelledby="archive-branch-heading"
                className="border border-border bg-surface p-4"
              >
                <h3 id="archive-branch-heading" className="m-0 text-sm font-semibold text-ink">
                  Danh mục bị ảnh hưởng
                </h3>
                <ul className="mt-3 grid gap-2 p-0 text-sm">
                  {archivePreview.categories.map((category) => (
                    <li
                      key={category.id}
                      className={`list-none border-b border-line pb-2 last:border-0 last:pb-0 ${category.parentId ? 'ml-5' : ''}`}
                    >
                      <span className="font-medium text-ink">{category.name}</span>
                      {category.isArchived ? (
                        <span className="ml-2 text-secondary-text">Đã lưu trữ</span>
                      ) : (
                        <span className="ml-2 text-secondary-text">Sẽ lưu trữ</span>
                      )}
                      {!category.isActive && (
                        <p className="mb-0 mt-1 text-xs leading-5 text-secondary-text">
                          Đã bị ẩn từ trước; vẫn được giữ ngoài cửa hàng.
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
              {archivePreview.blockers.length > 0 && (
                <FormMessage
                  title="Chưa thể lưu trữ nhánh này"
                  message="Chuyển các sản phẩm đang bán bên dưới sang danh mục khác trước. Nhánh sẽ tiếp tục ngoài cửa hàng cho tới khi xử lý xong."
                  action={
                    <ul className="m-0 grid gap-3 p-0">
                      {archivePreview.blockers.map((blocker) => (
                        <li key={blocker.productId} className="list-none border-t border-error/20 pt-3">
                          <p className="m-0 font-medium">
                            {blocker.name} · {blocker.productCode}
                          </p>
                          <p className="mb-1 mt-1 text-sm">Danh mục đang chặn: {blocker.categoryName}</p>
                          <Link
                            className="text-sm font-medium text-forest underline underline-offset-4"
                            to={`/admin/catalog/products?categoryId=${encodeURIComponent(blocker.categoryId)}`}
                          >
                            Mở danh sách sản phẩm của danh mục này
                          </Link>
                        </li>
                      ))}
                    </ul>
                  }
                />
              )}
            </div>
          ) : null}
          {archiveError && (
            <FormMessage
              title="Chưa thể lưu trữ nhánh"
              message={archiveError}
              action={
                !archivePreview && !archivePreviewLoading ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => archiveTarget && void openArchivePreview(archiveTarget)}
                  >
                    Tải lại bản xem trước
                  </Button>
                ) : undefined
              }
            />
          )}
          <DialogFooter className="border-t border-line pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={lifecyclePending}
              onClick={() => {
                setArchiveTarget(null);
                setArchivePreview(null);
                setArchiveError('');
              }}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                lifecyclePending ||
                archivePreviewLoading ||
                !archivePreview ||
                archivePreview.blockers.length > 0
              }
              aria-busy={lifecyclePending}
              onClick={() => void archiveCategory()}
            >
              {lifecyclePending
                ? 'Đang lưu trữ nhánh…'
                : `Lưu trữ ${archivePreview?.categories.filter((category) => category.willArchive).length ?? 0} danh mục`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={restoreTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !lifecyclePending) setRestoreTarget(null);
        }}
      >
        <DialogContent
          className="w-[min(34rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
          onEscapeKeyDown={(event) => {
            if (lifecyclePending) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (lifecyclePending) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            window.requestAnimationFrame(() =>
              window.requestAnimationFrame(() => {
                if (lifecycleTriggerRef.current?.isConnected) lifecycleTriggerRef.current.focus();
                else pageFallbackRef.current?.focus();
              }),
            );
          }}
        >
          <DialogHeader className="gap-2">
            <DialogTitle>Xác nhận khôi phục danh mục?</DialogTitle>
            <DialogDescription>
              Bạn sắp khôi phục danh mục <span className="font-medium text-ink">{restoreTarget?.name}</span>{' '}
              về danh sách chính. Chỉ danh mục này được khôi phục; danh mục con vẫn nằm trong Đã lưu trữ.
              Trạng thái hiển thị hiện tại được giữ nguyên, nên danh mục từng bị ẩn sẽ tiếp tục ngoài cửa
              hàng.
            </DialogDescription>
          </DialogHeader>
          {restoreTarget?.parentId && (
            <div className="grid gap-2">
              <label htmlFor="restore-category-parent" className="text-sm font-medium">
                Danh mục gốc
              </label>
              <select
                id="restore-category-parent"
                value={restoreParentId}
                onChange={(event) => setRestoreParentId(event.target.value)}
                disabled={lifecyclePending}
                className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <option value="">Chọn danh mục cha hợp lệ</option>
                {categoryRows(categories)
                  .filter(({ category, level }) => level === 0 && !category.isArchived)
                  .map(({ category }) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
              </select>
              <p className="text-xs leading-5 text-secondary-text">
                Nếu cha hiện tại chưa được khôi phục, hãy chọn một danh mục gốc khác.
              </p>
            </div>
          )}
          {lifecycleError && <FormMessage title="Chưa khôi phục được danh mục" message={lifecycleError} />}
          <DialogFooter className="border-t border-line pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={lifecyclePending}
              onClick={() => setRestoreTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={lifecyclePending || Boolean(restoreTarget?.parentId && !restoreParentId)}
              aria-busy={lifecyclePending}
              onClick={() => void restoreCategory()}
            >
              {lifecyclePending ? 'Đang khôi phục…' : 'Khôi phục danh mục'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CatalogLifecycleHistoryDialog
        open={historyTarget !== null}
        targetType="CATEGORY"
        targetId={historyTarget?.id ?? ''}
        label={historyTarget ? `Danh mục ${historyTarget.name}` : 'Danh mục'}
        triggerRef={historyTriggerRef}
        fallbackFocusRef={pageFallbackRef}
        focusReturnLabel={historyTarget ? `Thao tác khác cho ${historyTarget.name}` : undefined}
        onClose={() => setHistoryTarget(null)}
      />
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={
          editorMode?.kind === 'edit'
            ? `Danh mục ${editorMode.category.name}`
            : editorMode?.kind === 'child'
              ? `Danh mục con của ${editorMode.parent.name}`
              : 'Danh mục gốc mới'
        }
        details="Tên hoặc vị trí danh mục chưa được lưu."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={pageFallbackRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </div>
  );
}
