import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, CornerDownRight, Eye, EyeOff, FolderPlus, FolderTree, Pencil, Plus } from 'lucide-react';
import { AuthApiError, getAdminCatalogCategories, saveAdminCategory, type CatalogCategory } from '../../api';
import FormField from '../../components/FormField';
import FormMessage from '../../components/FormMessage';
import SectionHeading from '../../components/SectionHeading';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { CatalogEmpty, CatalogLoading } from '../CatalogStates';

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
  onEdit: () => void;
  onToggle: () => void;
  onAddChild: () => void;
}) {
  const StatusIcon = category.isActive ? EyeOff : Eye;

  return (
    <div role="group" aria-label={`Thao tác ${category.name}`} className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant={selected ? 'secondary' : 'outline'} aria-pressed={selected} onClick={onEdit} disabled={busy} className="min-h-11">
        {selected ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}
        {selected ? 'Đang sửa' : 'Sửa'}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={onToggle} disabled={busy} aria-busy={pending} className="min-h-11">
        <StatusIcon aria-hidden="true" />
        {pending ? 'Đang cập nhật…' : category.isActive ? (level === 0 ? 'Ẩn nhánh' : 'Ẩn') : (level === 0 ? 'Bật nhánh' : 'Bật')}
      </Button>
      {level === 0 && category.canReceiveChild && (
        <Button type="button" size="sm" variant="secondary" onClick={onAddChild} disabled={busy} className="min-h-11">
          <Plus aria-hidden="true" />
          Thêm danh mục con
        </Button>
      )}
    </div>
  );
}

export default function CategoryManagementPage() {
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [selected, setSelected] = useState<CatalogCategory | null>(null);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingCategoryId, setPendingCategoryId] = useState<string | null>(null);
  const rows = categoryRows(categories);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setCategories(await getAdminCatalogCategories());
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được cây danh mục.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const startCreate = (parent: CatalogCategory | null = null) => {
    setSelected(null);
    setName('');
    setParentId(parent?.id ?? '');
    setError('');
    setMessage('');
  };

  const selectCategory = (category: CatalogCategory) => {
    setSelected(category);
    setName(category.name);
    setParentId(category.parentId ?? '');
    setError('');
    setMessage('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await saveAdminCategory({ name: name.trim(), parentId: parentId || null }, selected?.id);
      setMessage(selected ? 'Đã lưu danh mục.' : 'Đã tạo danh mục.');
      setSelected(null);
      setName('');
      setParentId('');
      await load();
    } catch (reason) {
      if (reason instanceof AuthApiError && reason.status === 409) {
        setError(`${reason.message} Cây danh mục đã thay đổi; kiểm tra lại lựa chọn rồi thử lần nữa.`);
        await load();
      } else setError(reason instanceof Error ? reason.message : 'Chưa lưu được danh mục.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (category: CatalogCategory) => {
    if (pendingCategoryId) return;
    setPendingCategoryId(category.id);
    setError('');
    setMessage('');
    try {
      await saveAdminCategory({ isActive: !category.isActive }, category.id);
      setMessage(category.isActive ? 'Đã ẩn nhánh này khỏi cửa hàng. Trạng thái riêng của danh mục con và sản phẩm không đổi.' : 'Đã bật danh mục; từng mục chỉ hiện khi trạng thái riêng cho phép.');
      await load();
    } catch (reason) {
      if (reason instanceof AuthApiError && reason.status === 409) await load();
      setError(reason instanceof Error ? reason.message : 'Chưa cập nhật được trạng thái danh mục.');
    } finally {
      setPendingCategoryId(null);
    }
  };

  return (
    <div className="mx-auto max-w-screen-2xl">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Danh mục</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-secondary-text">Tối đa hai cấp. Danh mục có sản phẩm trực tiếp chưa thể nhận nhánh con.</p>
        </div>
        <Button type="button" onClick={() => startCreate()} className="min-h-11">
          <FolderPlus aria-hidden="true" />
          Tạo danh mục gốc
        </Button>
      </header>

      {error && <div className="mt-5"><FormMessage title="Chưa hoàn tất thao tác" message={error} /></div>}
      {message && <div className="mt-5"><FormMessage title="Đã cập nhật" message={message} variant="success" /></div>}

      {loading ? <div className="mt-7"><CatalogLoading>Đang tải cây danh mục…</CatalogLoading></div> : (
        <div className="mt-7 grid items-start gap-6 min-[1680px]:grid-cols-[minmax(0,1.1fr)_minmax(22rem,0.9fr)]">
          <section aria-labelledby="category-tree-heading" className="min-w-0 border border-border bg-surface p-4 sm:p-6">
            <SectionHeading icon={<FolderTree className="size-5" />} titleId="category-tree-heading" title="Cây danh mục" description="Danh mục con được hiển thị thụt vào bên dưới nhóm cha." />
            {categories.length === 0 ? <CatalogEmpty>Chưa có danh mục. Tạo danh mục gốc để bắt đầu.</CatalogEmpty> : (
              <>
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
                        const isSelected = selected?.id === category.id;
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
                                  busy={saving || pendingCategoryId !== null}
                                  pending={pendingCategoryId === category.id}
                                  onEdit={() => selectCategory(category)}
                                  onToggle={() => void toggleActive(category)}
                                  onAddChild={() => startCreate(category)}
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
                  {categories.map((root) => (
                    <li key={root.id} data-selected={selected?.id === root.id || undefined} className="list-none border border-line bg-surface p-4 data-[selected=true]:border-forest data-[selected=true]:bg-surface-muted">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="min-w-0"><p className="mb-1 text-xs text-secondary-text">Tên danh mục</p><CategoryIdentity category={root} level={0} /></div>
                        <div><p className="mb-1 text-xs text-secondary-text">Trạng thái</p><CategoryStatus category={root} /></div>
                      </div>
                      <div className="mt-3 border-t border-line pt-3">
                        <p className="mb-2 text-xs font-medium text-secondary-text">Thao tác · {root.name}</p>
                         <CategoryActions category={root} level={0} selected={selected?.id === root.id} busy={saving || pendingCategoryId !== null} pending={pendingCategoryId === root.id} onEdit={() => selectCategory(root)} onToggle={() => void toggleActive(root)} onAddChild={() => startCreate(root)} />
                      </div>
                      {root.children.length > 0 && (
                        <ul className="mt-3 grid gap-3 border-l-2 border-line-accent pl-3">
                          {root.children.map((child) => (
                            <li key={child.id} data-selected={selected?.id === child.id || undefined} className="list-none border-b border-line pb-3 last:border-b-0 last:pb-0 data-[selected=true]:bg-surface-muted">
                              <div className="grid gap-2 sm:grid-cols-2">
                                <div><p className="mb-1 text-xs text-secondary-text">Tên danh mục con</p><div className="flex min-w-0 items-center gap-2"><CornerDownRight aria-hidden="true" className="size-4 shrink-0 text-secondary-text" /><p className="m-0 break-words text-sm font-medium text-ink">{child.name}</p></div></div>
                                <div><p className="mb-1 text-xs text-secondary-text">Trạng thái</p><CategoryStatus category={child} /></div>
                              </div>
                              <div className="mt-2">
                                <p className="mb-2 text-xs font-medium text-secondary-text">Thao tác · {child.name}</p>
                                 <CategoryActions category={child} level={1} selected={selected?.id === child.id} busy={saving || pendingCategoryId !== null} pending={pendingCategoryId === child.id} onEdit={() => selectCategory(child)} onToggle={() => void toggleActive(child)} onAddChild={() => undefined} />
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

          <section aria-labelledby="category-form-heading" className="min-w-0 border border-border bg-surface p-4 sm:p-6">
            <SectionHeading icon={<FolderPlus className="size-5" />} titleId="category-form-heading" title={selected ? 'Sửa danh mục' : 'Tạo danh mục'} description={selected ? `Đang chọn: ${selected.name}` : 'Đặt tên và chọn vị trí phù hợp trong cây danh mục.'} />
            <form onSubmit={(event) => void submit(event)} className="mt-5 grid gap-4" aria-busy={saving}>
              <FormField id="category-name" label="Tên danh mục">
                <Input id="category-name" required value={name} onChange={(event) => setName(event.target.value)} disabled={saving} />
              </FormField>
              {(!selected || !selected.children.length) && (
                <FormField id="category-parent" label="Danh mục cha">
                  <Select value={parentId || 'root'} onValueChange={(value) => setParentId(value === 'root' ? '' : value)} disabled={saving}>
                    <SelectTrigger id="category-parent" className="min-h-11 w-full" aria-label="Danh mục cha">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="root">Không có — danh mục gốc</SelectItem>
                      {categories.filter((category) => category.id !== selected?.id && category.canReceiveChild).map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p className="text-xs leading-5 text-secondary-text">Chọn danh mục gốc chưa có sản phẩm trực tiếp để tạo nhánh con; để trống nếu đây là danh mục gốc.</p>
                </FormField>
              )}
              {selected?.children.length ? <p className="text-sm leading-6 text-secondary-text">Danh mục đang có nhánh con nên giữ ở cấp gốc.</p> : null}
              <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                <Button type="submit" disabled={saving} className="min-h-11">
                  {saving ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo danh mục'}
                </Button>
                {selected && <Button type="button" variant="outline" onClick={() => startCreate()} disabled={saving} className="min-h-11">Hủy sửa</Button>}
              </div>
            </form>
            <p className="mt-5 border-t border-line pt-4 text-sm leading-6 text-secondary-text">Không xóa cứng danh mục. Để đổi cấu trúc, chọn sửa rồi chọn danh mục cha phù hợp.</p>
          </section>
        </div>
      )}
    </div>
  );
}
