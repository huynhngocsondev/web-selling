import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowUp, ImagePlus, Trash2, X } from 'lucide-react';
import { AuthApiError, getAdminCatalogCategories, getAdminCatalogProduct, saveAdminProduct, type CatalogCategory, type CatalogProduct } from '../../api';
import FormMessage from '../../components/FormMessage';
import FormField from '../../components/FormField';
import DiscardChangesPrompt from '../../components/DiscardChangesPrompt';
import UnsavedNavigationDialog from '../../components/UnsavedNavigationDialog';
import useUnsavedNavigationGuard from '../../routes/useUnsavedNavigationGuard';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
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

function productFormSnapshot(product: CatalogProduct): string {
  return JSON.stringify({ name: product.name, productCode: product.productCode, slug: product.slug, categoryId: product.categoryId, businessStatus: product.businessStatus, images: product.images, description: product.description });
}

export default function ProductEditorPage() {
  const { productId } = useParams();
  const isNew = !productId || productId === 'new';
  const navigate = useNavigate();
  const location = useLocation();
  const [product, setProduct] = useState<CatalogProduct>(emptyProduct);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [reload, setReload] = useState(0);
  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [editingImageIndex, setEditingImageIndex] = useState<number | null>(null);
  const [confirmImageDiscard, setConfirmImageDiscard] = useState(false);
  const [imageError, setImageError] = useState('');
  const [variantDialogDirty, setVariantDialogDirty] = useState(false);
  const imageTriggerRef = useRef<HTMLButtonElement | null>(null);
  const imageSectionRef = useRef<HTMLElement | null>(null);
  const imageInitialValuesRef = useRef(JSON.stringify(['', '']));
  const pageHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const initialProductSnapshotRef = useRef(productFormSnapshot(emptyProduct));
  const leaves = useMemo(() => flatten(categories).filter((category) => category.depth === 1 || category.children.length === 0), [categories]);
  const isProductDirty = productFormSnapshot(product) !== initialProductSnapshotRef.current || (imageDialogOpen && JSON.stringify([imageUrl, imageAlt]) !== imageInitialValuesRef.current) || variantDialogDirty;
  const navigationGuard = useUnsavedNavigationGuard(isProductDirty);

  const load = useCallback(async () => {
    setError('');
    try {
      setCategories(await getAdminCatalogCategories());
       if (!isNew && productId) {
         const loadedProduct = await getAdminCatalogProduct(productId);
         initialProductSnapshotRef.current = productFormSnapshot(loadedProduct);
         setProduct(loadedProduct);
       }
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
    if (saving) return;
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
      initialProductSnapshotRef.current = productFormSnapshot(saved);
      setProduct(saved);
      setMessage('Đã lưu thông tin sản phẩm.');
      if (isNew) navigate(`/admin/catalog/products/${saved.id}${location.search}`, { replace: true });
    } catch (reason) {
      if (reason instanceof AuthApiError && reason.status === 409) {
        setError('Mã sản phẩm hoặc slug đã được sử dụng. Sửa thông tin này rồi thử lại.');
      } else setError(reason instanceof Error ? reason.message : 'Chưa lưu được sản phẩm.');
    } finally {
      setSaving(false);
    }
  };

  const saveImageReference = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!imageUrl.trim() || !imageAlt.trim()) {
      setImageError('Nhập URL và mô tả ảnh trước khi thêm.');
      return;
    }
    const nextImage = { url: imageUrl.trim(), altText: imageAlt.trim() };
    update('images', editingImageIndex === null
      ? [...product.images, nextImage]
      : product.images.map((image, index) => index === editingImageIndex ? nextImage : image));
    setImageUrl(''); setImageAlt(''); setEditingImageIndex(null);
    imageInitialValuesRef.current = JSON.stringify(['', '']);
    setImageError(''); setConfirmImageDiscard(false); setImageDialogOpen(false);
  };

  function requestImageDialogClose() {
    if (saving) return;
    if (JSON.stringify([imageUrl, imageAlt]) !== imageInitialValuesRef.current) { setConfirmImageDiscard(true); return; }
    setImageDialogOpen(false);
  }

  function discardImageDraft() {
    setImageUrl(''); setImageAlt(''); setEditingImageIndex(null); setImageError(''); setConfirmImageDiscard(false); setImageDialogOpen(false);
    imageInitialValuesRef.current = JSON.stringify(['', '']);
  }

  function openAddImage(trigger: HTMLButtonElement) {
    imageTriggerRef.current = trigger;
    setImageUrl(''); setImageAlt(''); setEditingImageIndex(null);
    imageInitialValuesRef.current = JSON.stringify(['', '']);
    setImageError(''); setConfirmImageDiscard(false); setImageDialogOpen(true);
  }

  function openEditImage(index: number, trigger: HTMLButtonElement) {
    imageTriggerRef.current = trigger;
    setEditingImageIndex(index);
    setImageUrl(product.images[index]?.url ?? '');
    setImageAlt(product.images[index]?.altText ?? '');
    imageInitialValuesRef.current = JSON.stringify([product.images[index]?.url ?? '', product.images[index]?.altText ?? '']);
    setImageError(''); setConfirmImageDiscard(false); setImageDialogOpen(true);
  }

  function restoreImageFocus() {
    const trigger = imageTriggerRef.current;
    const fallback = imageSectionRef.current;
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const target = trigger?.isConnected && trigger.getClientRects().length > 0 ? trigger : fallback;
      target?.focus();
    }));
  }

  const moveImage = (index: number, direction: -1 | 1) => {
    const next = [...product.images];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    update('images', next);
  };

  if (loading) return <CatalogLoading>Đang tải sản phẩm…</CatalogLoading>;

  return (
      <div className="mx-auto max-w-4xl">
        <Link to={`/admin/catalog/products${location.search}`} className="inline-flex min-h-11 items-center text-sm text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Quay lại sản phẩm</Link>
        <h1 ref={pageHeadingRef} tabIndex={-1} className="mt-4 text-3xl font-semibold tracking-tight">{isNew ? 'Tạo sản phẩm' : 'Sửa sản phẩm'}</h1>
        <p className="mt-2 text-sm text-secondary-text">Chọn danh mục lá phù hợp để sản phẩm xuất hiện đúng nhóm.</p>
        {error && <div className="mt-5"><FormMessage title="Chưa lưu được sản phẩm" message={error} /></div>}
        {message && <div className="mt-5"><FormMessage title="Đã cập nhật" message={message} variant="success" /></div>}
        <section aria-label="Thông tin sản phẩm" className="mt-6 border border-border bg-surface p-4 sm:p-6">
        <form onSubmit={(event) => void submit(event)} className="grid gap-5" aria-busy={saving}>
          <fieldset className="grid gap-5 border-b border-line pb-5">
            <legend className="px-1 text-lg font-semibold text-ink">Thông tin sản phẩm</legend>
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField id="product-name" label="Tên sản phẩm"><Input id="product-name" required value={product.name} disabled={saving} onChange={(event) => update('name', event.target.value)} /></FormField>
              <FormField id="product-code" label="Mã sản phẩm"><Input id="product-code" required value={product.productCode} disabled={saving} onChange={(event) => update('productCode', event.target.value)} /></FormField>
              <FormField id="product-slug" label="Slug"><Input id="product-slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={product.slug} disabled={saving} onChange={(event) => update('slug', event.target.value.toLowerCase())} aria-describedby="product-slug-help" /><p id="product-slug-help" className="text-xs text-secondary-text">Dùng chữ thường, số và dấu gạch ngang.</p></FormField>
              <FormField id="product-category" label="Danh mục lá"><select id="product-category" required value={product.categoryId} disabled={saving} onChange={(event) => update('categoryId', event.target.value)} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><option value="">Chọn danh mục</option>{leaves.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></FormField>
              <FormField id="product-status" label="Trạng thái kinh doanh"><select id="product-status" value={product.businessStatus} disabled={saving} onChange={(event) => update('businessStatus', event.target.value as CatalogProduct['businessStatus'])} className="min-h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><option value="ACTIVE">Đang kinh doanh</option><option value="DISCONTINUED">Ngừng kinh doanh</option></select></FormField>
            </div>
            <FormField id="product-description" label="Mô tả"><textarea id="product-description" rows={5} value={product.description} disabled={saving} onChange={(event) => update('description', event.target.value)} className="w-full rounded-md border border-input bg-surface px-3 py-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /></FormField>
          </fieldset>

          <section ref={imageSectionRef} tabIndex={-1} className="border-t border-line pt-5" aria-labelledby="product-images-heading">
            <h2 id="product-images-heading" className="text-lg font-semibold">Ảnh sản phẩm</h2>
            <p className="mt-1 text-sm text-secondary-text">Thêm URL tới asset đã được duyệt và mô tả thay thế. Gỡ ảnh chỉ gỡ tham chiếu, không xóa tệp nguồn.</p>
            <ul className="mt-4 divide-y divide-line border-y border-line">
              {product.images.map((image, index) => <li key={`${image.url}-${index}`} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                <dl className="grid min-w-0 gap-2 text-sm"><div><dt className="text-xs font-medium text-secondary-text">URL ảnh {index + 1}</dt><dd className="mt-1 break-all text-ink">{image.url}</dd></div><div><dt className="text-xs font-medium text-secondary-text">Mô tả ảnh</dt><dd className="mt-1 break-words text-ink">{image.altText}</dd></div></dl>
                <div role="group" aria-label={`Thao tác ảnh ${index + 1}`} className="flex flex-wrap items-end gap-2"><Button type="button" size="sm" variant="outline" onClick={(event) => openEditImage(index, event.currentTarget)} aria-label={`Sửa tham chiếu ảnh ${index + 1}`} title={`Sửa tham chiếu ảnh ${index + 1}`} className="min-h-11">Sửa ảnh</Button><Button type="button" size="sm" variant="outline" disabled={index === 0} onClick={() => moveImage(index, -1)} aria-label={`Chuyển ảnh ${index + 1} lên trước`} title={`Chuyển ảnh ${index + 1} lên trước`} className="min-h-11"><ArrowUp aria-hidden="true" />Lên</Button><Button type="button" size="sm" variant="outline" disabled={index === product.images.length - 1} onClick={() => moveImage(index, 1)} aria-label={`Chuyển ảnh ${index + 1} xuống sau`} title={`Chuyển ảnh ${index + 1} xuống sau`} className="min-h-11"><ArrowDown aria-hidden="true" />Xuống</Button><Button type="button" size="sm" variant="outline" onClick={() => update('images', product.images.filter((_, imageIndex) => imageIndex !== index))} aria-label={`Gỡ tham chiếu ảnh ${index + 1}`} title={`Gỡ tham chiếu ảnh ${index + 1}`} className="min-h-11"><Trash2 aria-hidden="true" />Gỡ</Button></div>
              </li>)}
            </ul>
            <Button type="button" variant="outline" onClick={(event) => openAddImage(event.currentTarget)} disabled={saving} className="mt-4 min-h-11"><ImagePlus aria-hidden="true" />Thêm ảnh</Button>
          </section>
          <div className="flex flex-wrap gap-2 border-t border-line pt-5"><Button type="submit" disabled={saving || leaves.length === 0} className="min-h-11">{saving ? 'Đang lưu…' : 'Lưu sản phẩm'}</Button><Button asChild type="button" variant="outline" className="min-h-11"><Link to={`/admin/catalog/products${location.search}`}>Hủy</Link></Button></div>
        </form>
        </section>
        {!isNew && product.id && <div className="mt-6"><VariantEditor productId={product.id} variants={product.variants} onSaved={async () => { setReload((value) => value + 1); }} onDirtyChange={setVariantDialogDirty} /></div>}
        <Dialog open={imageDialogOpen} onOpenChange={(nextOpen) => { if (nextOpen) setImageDialogOpen(true); else requestImageDialogClose(); }}>
          <DialogContent className="w-[min(32rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6" onEscapeKeyDown={(event) => { if (saving) event.preventDefault(); }} onInteractOutside={(event) => { if (saving) event.preventDefault(); }} onCloseAutoFocus={(event) => { event.preventDefault(); restoreImageFocus(); }}>
            <DialogHeader className="relative gap-2 pr-12">
              <DialogTitle>{editingImageIndex === null ? 'Thêm ảnh sản phẩm' : `Sửa tham chiếu ảnh ${editingImageIndex + 1}`}</DialogTitle>
              <DialogDescription>Nhập URL asset đã được duyệt cùng mô tả thay thế. Tệp nguồn không bị tải lên hoặc xóa.</DialogDescription>
              <Button type="button" variant="outline" size="icon" aria-label="Đóng hộp thoại" title="Đóng" disabled={saving} onClick={requestImageDialogClose} className="absolute right-0 top-0"><X aria-hidden="true" /></Button>
            </DialogHeader>
            <form className="grid gap-4" onSubmit={saveImageReference} aria-busy={saving}>
              {imageError && <FormMessage title={editingImageIndex === null ? 'Chưa thêm được ảnh' : 'Chưa lưu được ảnh'} message={imageError} />}
              <FormField id="new-image-url" label="URL ảnh"><Input id="new-image-url" type="url" required value={imageUrl} disabled={saving} onChange={(event) => { setImageUrl(event.target.value); setImageError(''); }} /></FormField>
              <FormField id="new-image-alt" label="Mô tả ảnh"><Input id="new-image-alt" required value={imageAlt} disabled={saving} onChange={(event) => { setImageAlt(event.target.value); setImageError(''); }} /></FormField>
              {confirmImageDiscard && <DiscardChangesPrompt onContinue={() => setConfirmImageDiscard(false)} onDiscard={discardImageDraft} />}
              <DialogFooter className="border-t border-line pt-4">
                <Button type="button" variant="outline" disabled={saving} onClick={requestImageDialogClose}>Hủy</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : editingImageIndex === null ? 'Thêm ảnh vào sản phẩm' : 'Lưu ảnh'}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        <UnsavedNavigationDialog open={navigationGuard.pendingNavigation !== null} title={isNew ? 'Sản phẩm mới' : `Sản phẩm ${product.name || product.productCode}`} details="Thông tin sản phẩm, ảnh hoặc SKU chưa được lưu." triggerRef={navigationGuard.triggerRef} fallbackFocusRef={pageHeadingRef} onStay={navigationGuard.stay} onLeave={navigationGuard.leave} />
      </div>
  );
}
