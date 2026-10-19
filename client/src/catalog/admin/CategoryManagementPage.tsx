import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AuthApiError, getAdminCatalogCategories, saveAdminCategory, type CatalogCategory } from '../../api';
import FormMessage from '../../components/FormMessage';
import { Button } from '../../components/ui/button';
import CatalogLayout from '../CatalogLayout';
import { CatalogLoading } from '../CatalogStates';

export default function CategoryManagementPage() {
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [selected, setSelected] = useState<CatalogCategory | null>(null);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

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
        setError(`${reason.message} Cây danh mục đã được làm mới; kiểm tra rồi thử lại.`);
        await load();
      } else setError(reason instanceof Error ? reason.message : 'Chưa lưu được danh mục.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (category: CatalogCategory) => {
    setError('');
    setMessage('');
    try {
      await saveAdminCategory({ isActive: !category.isActive }, category.id);
      setMessage(category.isActive ? 'Đã ẩn nhánh này khỏi cửa hàng. Trạng thái riêng của danh mục con và sản phẩm không đổi.' : 'Đã bật danh mục; các mục chỉ hiện nếu trạng thái riêng cho phép.');
      await load();
    } catch (reason) {
      if (reason instanceof AuthApiError && reason.status === 409) await load();
      setError(reason instanceof Error ? reason.message : 'Chưa cập nhật được trạng thái danh mục.');
    }
  };

  return (
    <CatalogLayout>
      <main className="mx-auto max-w-screen-2xl px-4 py-8 sm:px-6 lg:px-8">
        <nav aria-label="Điều hướng catalog quản trị" className="flex gap-3 text-sm">
          <Link to="/admin/catalog/products" className="min-h-11 content-center text-forest underline-offset-4 hover:underline">Sản phẩm</Link>
          <span aria-current="page" className="min-h-11 content-center font-semibold">Danh mục</span>
        </nav>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div><h1 className="text-3xl font-semibold tracking-tight">Danh mục</h1><p className="mt-2 text-sm text-secondary-text">Tối đa hai cấp. Danh mục có sản phẩm không thể nhận danh mục con.</p></div>
          <Button type="button" onClick={() => startCreate()} className="min-h-11">Tạo danh mục gốc</Button>
        </div>
        {error && <div className="mt-5"><FormMessage title="Chưa hoàn tất thao tác" message={error} /></div>}
        {message && <div className="mt-5"><FormMessage title="Đã cập nhật" message={message} variant="success" /></div>}
        {loading ? <div className="mt-8"><CatalogLoading>Đang tải cây danh mục…</CatalogLoading></div> : (
          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(18rem,0.85fr)_minmax(24rem,1.15fr)]">
            <section aria-labelledby="category-tree-heading" className="border-t border-border pt-5">
              <h2 id="category-tree-heading" className="text-lg font-semibold">Cây danh mục</h2>
              {categories.length === 0 ? <p className="mt-4 text-sm text-secondary-text">Chưa có danh mục. Tạo danh mục gốc để bắt đầu.</p> : (
                <ul className="mt-4 space-y-3">
                  {categories.map((root) => (
                    <li key={root.id} className="border-l-2 border-line pl-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => selectCategory(root)} className="min-h-11 text-left font-semibold hover:text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{root.name}</button>
                        <span className={`rounded-sm px-2 py-1 text-xs ${root.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{root.isActive ? 'Đang bật' : 'Đang ẩn'}</span>
                        <button type="button" onClick={() => void toggleActive(root)} className="min-h-11 px-2 text-sm text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{root.isActive ? 'Ẩn nhánh' : 'Bật danh mục'}</button>
                        {root.canReceiveChild && <button type="button" onClick={() => startCreate(root)} className="min-h-11 px-2 text-sm text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Thêm danh mục con</button>}
                        {!root.canReceiveChild && root.children.length === 0 && <span className="text-xs text-secondary-text">Chuyển sản phẩm sang danh mục lá khác để thêm danh mục con.</span>}
                      </div>
                      {root.children.length > 0 && <ul className="mt-2 space-y-2 border-l border-line pl-4">{root.children.map((child) => (
                        <li key={child.id} className="flex flex-wrap items-center gap-2">
                          <button type="button" onClick={() => selectCategory(child)} className="min-h-11 text-left text-sm font-medium hover:text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{child.name}</button>
                          <span className={`rounded-sm px-2 py-1 text-xs ${child.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{child.isActive ? 'Đang bật' : 'Đang ẩn'}</span>
                          <button type="button" onClick={() => void toggleActive(child)} className="min-h-11 px-2 text-sm text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{child.isActive ? 'Ẩn' : 'Bật'}</button>
                        </li>
                      ))}</ul>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="category-form-heading" className="border-t border-border pt-5">
              <h2 id="category-form-heading" className="text-lg font-semibold">{selected ? 'Sửa danh mục' : 'Tạo danh mục'}</h2>
              <form onSubmit={(event) => void submit(event)} className="mt-4 grid gap-4">
                <div>
                  <label htmlFor="category-name" className="mb-2 block text-sm font-medium">Tên danh mục</label>
                  <input id="category-name" required value={name} onChange={(event) => setName(event.target.value)} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
                </div>
                {(!selected || !selected.children.length) && <div>
                  <label htmlFor="category-parent" className="mb-2 block text-sm font-medium">Danh mục cha</label>
                  <select id="category-parent" value={parentId} onChange={(event) => setParentId(event.target.value)} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <option value="">Không có — danh mục gốc</option>
                    {categories.filter((category) => category.id !== selected?.id && category.canReceiveChild).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select>
                  <p className="mt-2 text-xs leading-5 text-secondary-text">Chỉ danh mục gốc không có sản phẩm trực tiếp mới nhận danh mục con; backend kiểm tra lại khi lưu.</p>
                </div>}
                {selected?.children.length ? <p className="text-sm text-secondary-text">Danh mục gốc đang có danh mục con nên không thể chuyển xuống cấp con.</p> : null}
                <div className="flex flex-wrap gap-3">
                  <Button type="submit" disabled={saving} className="min-h-11">{saving ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Tạo danh mục'}</Button>
                  {selected && <Button type="button" variant="outline" onClick={() => startCreate()} className="min-h-11">Hủy sửa</Button>}
                </div>
              </form>
              <p className="mt-6 border-t border-border pt-4 text-sm text-secondary-text">Không hỗ trợ xóa cứng. Đổi cha của danh mục đã có sản phẩm sẽ được backend kiểm tra theo giới hạn cây.</p>
            </section>
          </div>
        )}
      </main>
    </CatalogLayout>
  );
}
