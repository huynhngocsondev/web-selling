import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from 'lucide-react';
import { AuthApiError, getAdminCatalogCategories, getAdminCatalogProduct, saveAdminProduct, type CatalogCategory, type CatalogImage, type CatalogProduct } from '../../api';
import FormMessage from '../../components/FormMessage';
import { Button } from '../../components/ui/button';
import { CatalogLoading } from '../CatalogStates';
import VariantEditor from './VariantEditor';

function flatten(categories: CatalogCategory[], depth = 0): Array<CatalogCategory & { depth: number }> {
  return categories.flatMap((category) => [
    { ...category, depth },
    ...flatten(category.children, depth + 1),
  ]);
}

const emptyProduct: CatalogProduct = {
  id: '', name: '', productCode: '', slug: '', categoryId: '', businessStatus: 'ACTIVE',
  images: [], startingPriceVnd: null, hasPriceRange: false, description: '', variants: [],
};

export default function ProductEditorPage() {
  const { productId } = useParams();
  const isNew = !productId || productId === 'new';
  const navigate = useNavigate();
  const [product, setProduct] = useState<CatalogProduct>(emptyProduct);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [reload, setReload] = useState(0);
  const leaves = useMemo(() => flatten(categories).filter((category) => category.depth === 1 || category.children.length === 0), [categories]);

  const load = useCallback(async () => {
    setError('');
    try {
      setCategories(await getAdminCatalogCategories());
      if (!isNew && productId) setProduct(await getAdminCatalogProduct(productId));
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được dữ liệu sản phẩm.');
    } finally {
      setLoading(false);
    }
  }, [isNew, productId, reload]);

  useEffect(() => { void load(); }, [load]);

  const update = <K extends keyof CatalogProduct>(key: K, value: CatalogProduct[K]) => setProduct((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true); setError(''); setMessage('');
    try {
      const saved = await saveAdminProduct({
        name: product.name,
        productCode: product.productCode,
        slug: product.slug,
        categoryId: product.categoryId,
        description: product.description,
        businessStatus: product.businessStatus,
        images: product.images,
      }, isNew ? undefined : productId);
      setProduct(saved);
      setMessage('Đã lưu thông tin sản phẩm.');
      if (isNew) navigate(`/admin/catalog/products/${saved.id}`, { replace: true });
    } catch (reason) {
      if (reason instanceof AuthApiError && reason.status === 409) {
        setError('Mã sản phẩm hoặc slug đã được sử dụng. Tải lại dữ liệu rồi thử lại.');
        if (!isNew) setReload((value) => value + 1);
      } else setError(reason instanceof Error ? reason.message : 'Chưa lưu được sản phẩm.');
    } finally {
      setSaving(false);
    }
  };

  const addImage = () => {
    if (!imageUrl.trim() || !imageAlt.trim()) return;
    update('images', [...product.images, { url: imageUrl.trim(), altText: imageAlt.trim() }]);
    setImageUrl(''); setImageAlt('');
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    const next = [...product.images];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    update('images', next);
  };

  const changeImage = (index: number, key: keyof CatalogImage, value: string) => {
    update('images', product.images.map((image, imageIndex) => imageIndex === index ? { ...image, [key]: value } : image));
  };

  if (loading) return <CatalogLoading>Đang tải sản phẩm…</CatalogLoading>;

  return (
      <div className="mx-auto max-w-4xl">
        <Link to="/admin/catalog/products" className="inline-flex min-h-11 items-center text-sm text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Quay lại sản phẩm</Link>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">{isNew ? 'Tạo sản phẩm' : 'Sửa sản phẩm'}</h1>
        <p className="mt-2 text-sm text-secondary-text">Chọn danh mục lá phù hợp để sản phẩm xuất hiện đúng nhóm.</p>
        {error && <div className="mt-5"><FormMessage title="Chưa lưu được sản phẩm" message={error} /></div>}
        {message && <div className="mt-5"><FormMessage title="Đã cập nhật" message={message} variant="success" /></div>}
        <section aria-label="Thông tin sản phẩm" className="mt-6 border border-border bg-surface p-4 sm:p-6">
        <form onSubmit={(event) => void submit(event)} className="grid gap-5" aria-busy={saving}>
          <div className="grid gap-5 sm:grid-cols-2">
            <div><label htmlFor="product-name" className="mb-2 block text-sm font-medium">Tên sản phẩm</label><input id="product-name" required value={product.name} onChange={(event) => update('name', event.target.value)} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
            <div><label htmlFor="product-code" className="mb-2 block text-sm font-medium">Mã sản phẩm</label><input id="product-code" required value={product.productCode} onChange={(event) => update('productCode', event.target.value)} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
            <div><label htmlFor="product-slug" className="mb-2 block text-sm font-medium">Slug</label><input id="product-slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={product.slug} onChange={(event) => update('slug', event.target.value.toLowerCase())} aria-describedby="product-slug-help" className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /><p id="product-slug-help" className="mt-1 text-xs text-secondary-text">Dùng chữ thường, số và dấu gạch ngang.</p></div>
            <div><label htmlFor="product-category" className="mb-2 block text-sm font-medium">Danh mục lá</label><select id="product-category" required value={product.categoryId} onChange={(event) => update('categoryId', event.target.value)} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><option value="">Chọn danh mục</option>{leaves.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div>
            <div><label htmlFor="product-status" className="mb-2 block text-sm font-medium">Trạng thái kinh doanh</label><select id="product-status" value={product.businessStatus} onChange={(event) => update('businessStatus', event.target.value as CatalogProduct['businessStatus'])} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><option value="ACTIVE">Đang kinh doanh</option><option value="DISCONTINUED">Ngừng kinh doanh</option></select></div>
          </div>
          <div><label htmlFor="product-description" className="mb-2 block text-sm font-medium">Mô tả</label><textarea id="product-description" rows={5} value={product.description} onChange={(event) => update('description', event.target.value)} className="w-full rounded-md border border-input bg-surface px-3 py-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>

          <section className="border-t border-line pt-5">
            <h2 className="text-lg font-semibold">Ảnh sản phẩm</h2>
            <p className="mt-1 text-sm text-secondary-text">Thêm URL tới asset đã được duyệt và mô tả thay thế. Gỡ ảnh chỉ gỡ tham chiếu, không xóa tệp nguồn.</p>
            <ul className="mt-4 divide-y divide-line border-y border-line">
              {product.images.map((image, index) => <li key={`${image.url}-${index}`} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div><label htmlFor={`image-url-${index}`} className="mb-2 block text-xs font-medium">URL ảnh {index + 1}</label><input id={`image-url-${index}`} type="url" value={image.url} onChange={(event) => changeImage(index, 'url', event.target.value)} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
                <div><label htmlFor={`image-alt-${index}`} className="mb-2 block text-xs font-medium">Mô tả ảnh {index + 1}</label><input id={`image-alt-${index}`} value={image.altText} onChange={(event) => changeImage(index, 'altText', event.target.value)} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
                <div role="group" aria-label={`Thao tác ảnh ${index + 1}`} className="flex flex-wrap items-end gap-2"><Button type="button" size="sm" variant="outline" disabled={index === 0} onClick={() => moveImage(index, -1)} aria-label={`Chuyển ảnh ${index + 1} lên trước`} title={`Chuyển ảnh ${index + 1} lên trước`} className="min-h-11"><ArrowUp aria-hidden="true" />Lên</Button><Button type="button" size="sm" variant="outline" disabled={index === product.images.length - 1} onClick={() => moveImage(index, 1)} aria-label={`Chuyển ảnh ${index + 1} xuống sau`} title={`Chuyển ảnh ${index + 1} xuống sau`} className="min-h-11"><ArrowDown aria-hidden="true" />Xuống</Button><Button type="button" size="sm" variant="outline" onClick={() => update('images', product.images.filter((_, imageIndex) => imageIndex !== index))} aria-label={`Gỡ tham chiếu ảnh ${index + 1}`} title={`Gỡ tham chiếu ảnh ${index + 1}`} className="min-h-11"><Trash2 aria-hidden="true" />Gỡ</Button></div>
              </li>)}
            </ul>
            <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <div><label htmlFor="new-image-url" className="mb-2 block text-sm font-medium">URL ảnh mới</label><input id="new-image-url" type="url" value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
              <div><label htmlFor="new-image-alt" className="mb-2 block text-sm font-medium">Mô tả ảnh</label><input id="new-image-alt" value={imageAlt} onChange={(event) => setImageAlt(event.target.value)} className="min-h-11 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></div>
              <Button type="button" variant="outline" onClick={addImage} disabled={!imageUrl.trim() || !imageAlt.trim()} className="min-h-11 self-end"><ImagePlus aria-hidden="true" />Thêm ảnh</Button>
            </div>
          </section>
          <div className="flex flex-wrap gap-2 border-t border-line pt-5"><Button type="submit" disabled={saving || leaves.length === 0} className="min-h-11">{saving ? 'Đang lưu…' : 'Lưu sản phẩm'}</Button><Button asChild type="button" variant="outline" className="min-h-11"><Link to="/admin/catalog/products">Hủy</Link></Button></div>
        </form>
        </section>
        {!isNew && product.id && <div className="mt-10"><VariantEditor productId={product.id} variants={product.variants} onSaved={async () => { setReload((value) => value + 1); }} /></div>}
      </div>
  );
}
