import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Check, CornerDownRight, Eye, EyeOff, FolderPlus, FolderTree, Pencil, Plus } from 'lucide-react';
import { AuthApiError, getAdminCatalogCategories, saveAdminCategory, type CatalogCategory } from '../../api';
import FormMessage from '../../components/FormMessage';
import SectionHeading from '../../components/SectionHeading';
import { Button } from '../../components/ui/button';
import ListSearchForm from '../../components/ListSearchForm';
import { CatalogEmpty, CatalogLoading } from '../CatalogStates';
import CategoryEditorDialog, { type CategoryEditorInput, type CategoryEditorMode } from './CategoryEditorDialog';
import UnsavedNavigationDialog from '../../components/UnsavedNavigationDialog';
import useUnsavedNavigationGuard from '../../routes/useUnsavedNavigationGuard';
import useListFilterDraft from '../../lib/useListFilterDraft';
import { patchListQuery } from '../../lib/list-query';
import { foldSearchText } from '../../lib/search-text';

interface CategoryRow {
  category: CatalogCategory;
  level: 0 | 1;
}

function categoryRows(categories: CatalogCategory[]): CategoryRow[] {
  return categories.flatMap((root) => [
    { category: root, level: 0 as const },
    ...root.children.map((child) => ({ category: child, level: 1 as const })),
  ]);
}

function CategoryStatus({ category }: { category: CatalogCategory }) {
  return (
    <span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${category.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>
      {category.isActive ? 'Đang bật' : 'Đang ẩn'}
    </span>
  );
}

function CategoryIdentity({ category, level }: CategoryRow) {
  return (
    <div className={`flex min-w-0 items-start gap-3 ${level === 1 ? 'pl-6 sm:pl-9' : ''}`}>
      {level === 1
        ? <CornerDownRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-secondary-text" />
        : <FolderTree aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-forest" />}
      <div className="min-w-0">
        <p className={`m-0 break-words ${level === 0 ? 'font-semibold text-ink' : 'font-medium text-ink'}`}>{category.name}</p>
        {level === 0 && !category.canReceiveChild && category.children.length === 0 && (
          <p className="mt-1 max-w-xl text-xs leading-5 text-secondary-text">Đang có sản phẩm. Chuyển chúng sang danh mục lá khác trước khi thêm nhánh con.</p>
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
  pending,
  onEdit,
  onToggle,
  onAddChild,
}: {
  category: CatalogCategory;
  level: 0 | 1;
  selected: boolean;
  busy: boolean;
  pending: boolean;
  onEdit: (trigger: HTMLButtonElement) => void;
  onToggle: () => void;
  onAddChild: (trigger: HTMLButtonElement) => void;
}) {
  const StatusIcon = category.isActive ? EyeOff : Eye;

  return (
    <div role="group" aria-label={`Thao tác ${category.name}`} className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant={selected ? 'secondary' : 'outline'} aria-pressed={selected} onClick={(event) => onEdit(event.currentTarget)} disabled={busy} className="min-h-11">
        {selected ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}
        {selected ? 'Đang sửa' : 'Sửa'}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={onToggle} disabled={busy} aria-busy={pending} className="min-h-11">
        <StatusIcon aria-hidden="true" />
        {pending ? 'Đang cập nhật…' : category.isActive ? (level === 0 ? 'Ẩn nhánh' : 'Ẩn') : (level === 0 ? 'Bật nhánh' : 'Bật')}
      </Button>
      {level === 0 && category.canReceiveChild && (
        <Button type="button" size="sm" variant="secondary" onClick={(event) => onAddChild(event.currentTarget)} disabled={busy} className="min-h-11">
          <Plus aria-hidden="true" />
          Thêm danh mục con
        </Button>
      )}
    </div>
  );
}

export default function CategoryManagementPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q: query });
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [editorMode, setEditorMode] = useState<CategoryEditorMode | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const dialogTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pageFallbackRef = useRef<HTMLElement | null>(null);
  const focusReturnRef = useRef<{ kind: 'root' } | { kind: 'action'; categoryName: string; actionName: string } | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [pendingCategoryId, setPendingCategoryId] = useState<string | null>(null);
  const foldedQuery = foldSearchText(query);
  const visibleCategories = foldedQuery ? categories.flatMap((root) => {
    if (foldSearchText(root.name).includes(foldedQuery)) return [root];
    const children = root.children.filter((child) => foldSearchText(child.name).includes(foldedQuery));
    return children.length ? [{ ...root, children }] : [];
  }) : categories;
  const rows = categoryRows(visibleCategories);
  const navigationGuard = useUnsavedNavigationGuard(editorDirty);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError('');
    try {
      setCategories(await getAdminCatalogCategories());
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được cây danh mục.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const restoreDialogFocus = () => {
    const trigger = dialogTriggerRef.current;
    const focusTarget = focusReturnRef.current;
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (focusTarget?.kind === 'action') {
        const group = Array.from(document.querySelectorAll<HTMLElement>('[role="group"]'))
          .find((item) => item.getAttribute('aria-label') === `Thao tác ${focusTarget.categoryName}` && item.getClientRects().length > 0);
        const action = group && Array.from(group.querySelectorAll<HTMLButtonElement>('button'))
          .find((button) => button.innerText.trim() === focusTarget.actionName);
        if (action) {
          action.focus();
          return;
        }
      }
      if (trigger?.isConnected) trigger.focus();
      else document.getElementById('create-root-category')?.focus();
    }));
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
    setMessage('');
  };

  const saveFromDialog = async (input: CategoryEditorInput, categoryId?: string) => {
    const saved = await saveAdminCategory(input, categoryId);
    if (categoryId) {
      focusReturnRef.current = { kind: 'action', categoryName: saved.name, actionName: 'Sửa' };
    } else if (input.parentId) {
      const parent = categories.find((category) => category.id === input.parentId);
      focusReturnRef.current = parent
        ? { kind: 'action', categoryName: parent.name, actionName: 'Thêm danh mục con' }
        : { kind: 'root' };
    } else {
      focusReturnRef.current = { kind: 'root' };
    }
    setMessage(categoryId ? 'Đã lưu danh mục.' : input.parentId ? 'Đã tạo danh mục con.' : 'Đã tạo danh mục gốc.');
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
    setMessage('');
  };

  const openChildDialog = (parent: CatalogCategory, trigger: HTMLButtonElement) => {
    dialogTriggerRef.current = trigger;
    focusReturnRef.current = { kind: 'action', categoryName: parent.name, actionName: 'Thêm danh mục con' };
    setEditorMode({ kind: 'child', parent });
    setError('');
    setMessage('');
  };

  const toggleActive = async (category: CatalogCategory) => {
    if (pendingCategoryId) return;
    setPendingCategoryId(category.id);
    setError('');
    setMessage('');
    try {
      await saveAdminCategory({ isActive: !category.isActive }, category.id);
      setMessage(category.isActive ? 'Đã ẩn nhánh này khỏi cửa hàng. Trạng thái riêng của danh mục con và sản phẩm không đổi.' : 'Đã bật danh mục; từng mục chỉ hiện khi trạng thái riêng cho phép.');
      await load(false);
    } catch (reason) {
      if (reason instanceof AuthApiError && reason.status === 409) await load(false);
      setError(reason instanceof Error ? reason.message : 'Chưa cập nhật được trạng thái danh mục.');
    } finally {
      setPendingCategoryId(null);
    }
  };

  return (
    <div className="mx-auto max-w-screen-2xl">
      <header ref={pageFallbackRef} tabIndex={-1} className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Danh mục</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-secondary-text">Tối đa hai cấp. Danh mục có sản phẩm trực tiếp chưa thể nhận nhánh con.</p>
        </div>
        <Button id="create-root-category" type="button" onClick={(event) => openRootDialog(event.currentTarget)} className="min-h-11">
          <FolderPlus aria-hidden="true" />
          Tạo danh mục gốc
        </Button>
      </header>

      {error && <div className="mt-5"><FormMessage title="Chưa hoàn tất thao tác" message={error} /></div>}
      {message && <div className="mt-5"><FormMessage title="Đã cập nhật" message={message} variant="success" /></div>}

      <ListSearchForm id="category-search" label="Tìm theo tên danh mục" value={filterDraft.q} onChange={(q) => setFilterDraft({ q })} placeholder="Nhập tên danh mục" className="mt-6 border border-border bg-surface p-4" fieldsClassName="sm:grid-cols-[minmax(16rem,1fr)]" onSubmit={(event) => {
        event.preventDefault();
        const next = filterDraft.q.trim();
        setFilterDraft({ q: next });
        if (next !== query) patchListQuery(setSearchParams, { q: next || undefined });
      }} onClear={() => { setFilterDraft({ q: '' }); if (query || searchParams.has('page')) patchListQuery(setSearchParams, { q: undefined }); }} clearDisabled={!query && !filterDraft.q} />

      {loading ? <div className="mt-7"><CatalogLoading>Đang tải cây danh mục…</CatalogLoading></div> : (
        <section aria-labelledby="category-tree-heading" className="mt-7 min-w-0 border border-border bg-surface p-4 sm:p-6">
          <SectionHeading icon={<FolderTree className="size-5" />} titleId="category-tree-heading" title="Cây danh mục" description="Danh mục con được hiển thị thụt vào bên dưới nhóm cha." />
          {categories.length === 0 ? <CatalogEmpty>Chưa có danh mục. Tạo danh mục gốc để bắt đầu.</CatalogEmpty> : visibleCategories.length === 0 ? <CatalogEmpty>Không tìm thấy danh mục phù hợp.</CatalogEmpty> : (
            <>
              <p className="mt-4 text-sm text-secondary-text" aria-live="polite">{rows.length} danh mục trong cây</p>
              <div className="mt-5 hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
                  <thead className="bg-surface-muted text-secondary-text">
                    <tr>
                      <th scope="col" className="w-[48%] px-4 py-3 font-medium">Tên danh mục</th>
                      <th scope="col" className="w-[17%] px-4 py-3 font-medium">Trạng thái</th>
                      <th scope="col" className="w-[35%] px-4 py-3 text-right font-medium">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map(({ category, level }) => {
                      const isSelected = editorMode?.kind === 'edit' && editorMode.category.id === category.id;
                      return (
                        <tr key={category.id} data-selected={isSelected || undefined} className={`align-middle transition-colors data-[selected=true]:bg-surface-muted ${level === 1 ? 'bg-canvas/60' : 'bg-surface'}`}>
                          <td className="px-4 py-4"><CategoryIdentity category={category} level={level} /></td>
                          <td className="px-4 py-4"><CategoryStatus category={category} /></td>
                          <td className="px-4 py-3.5">
                            <div className="flex justify-end">
                              <CategoryActions
                                category={category}
                                level={level}
                                selected={isSelected}
                                busy={pendingCategoryId !== null}
                                pending={pendingCategoryId === category.id}
                                onEdit={(trigger) => openEditDialog(category, trigger)}
                                onToggle={() => void toggleActive(category)}
                                onAddChild={(trigger) => openChildDialog(category, trigger)}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ul className="mt-5 grid gap-4 p-0 lg:hidden">
                {visibleCategories.map((root) => (
                  <li key={root.id} data-selected={editorMode?.kind === 'edit' && editorMode.category.id === root.id || undefined} className="list-none border border-line bg-surface p-4 data-[selected=true]:border-forest data-[selected=true]:bg-surface-muted">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="min-w-0"><p className="mb-1 text-xs text-secondary-text">Tên danh mục</p><CategoryIdentity category={root} level={0} /></div>
                      <div><p className="mb-1 text-xs text-secondary-text">Trạng thái</p><CategoryStatus category={root} /></div>
                    </div>
                    <div className="mt-3 border-t border-line pt-3">
                      <p className="mb-2 text-xs font-medium text-secondary-text">Thao tác · {root.name}</p>
                      <CategoryActions category={root} level={0} selected={editorMode?.kind === 'edit' && editorMode.category.id === root.id} busy={pendingCategoryId !== null} pending={pendingCategoryId === root.id} onEdit={(trigger) => openEditDialog(root, trigger)} onToggle={() => void toggleActive(root)} onAddChild={(trigger) => openChildDialog(root, trigger)} />
                    </div>
                    {root.children.length > 0 && (
                      <ul className="mt-3 grid gap-3 border-l-2 border-line-accent pl-3">
                        {root.children.map((child) => (
                          <li key={child.id} data-selected={editorMode?.kind === 'edit' && editorMode.category.id === child.id || undefined} className="list-none border-b border-line pb-3 last:border-b-0 last:pb-0 data-[selected=true]:bg-surface-muted">
                            <div className="grid gap-2 sm:grid-cols-2">
                              <div><p className="mb-1 text-xs text-secondary-text">Tên danh mục con</p><div className="flex min-w-0 items-center gap-2"><CornerDownRight aria-hidden="true" className="size-4 shrink-0 text-secondary-text" /><p className="m-0 break-words text-sm font-medium text-ink">{child.name}</p></div></div>
                              <div><p className="mb-1 text-xs text-secondary-text">Trạng thái</p><CategoryStatus category={child} /></div>
                            </div>
                            <div className="mt-2">
                              <p className="mb-2 text-xs font-medium text-secondary-text">Thao tác · {child.name}</p>
                              <CategoryActions category={child} level={1} selected={editorMode?.kind === 'edit' && editorMode.category.id === child.id} busy={pendingCategoryId !== null} pending={pendingCategoryId === child.id} onEdit={(trigger) => openEditDialog(child, trigger)} onToggle={() => void toggleActive(child)} onAddChild={() => undefined} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {editorMode && (
        <CategoryEditorDialog
          key={editorMode.kind === 'edit' ? `edit-${editorMode.category.id}` : editorMode.kind === 'child' ? `child-${editorMode.parent.id}` : 'root-new'}
          mode={editorMode}
          categories={categories}
          onSave={saveFromDialog}
          onClose={closeEditorDialog}
          onRestoreFocus={restoreDialogFocus}
          onConflictRefresh={refreshFromDialog}
          onDirtyChange={setEditorDirty}
        />
      )}
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={editorMode?.kind === 'edit' ? `Danh mục ${editorMode.category.name}` : editorMode?.kind === 'child' ? `Danh mục con của ${editorMode.parent.name}` : 'Danh mục gốc mới'}
        details="Tên hoặc vị trí danh mục chưa được lưu."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={pageFallbackRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </div>
  );
}
