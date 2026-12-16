import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowUp, History, ImagePlus, Trash2, X } from 'lucide-react';
import {
  AuthApiError,
  catalogImageSrc,
  discardUnattachedAdminProductImage,
  getAdminCatalogCategories,
  getAdminCatalogProduct,
  saveAdminProduct,
  uploadAdminProductImage,
  type AdminCatalogProduct,
  type CatalogCategory,
  type CatalogProduct,
} from '../../api';
import FormMessage from '../../components/FormMessage';
import { useToast } from '../../components/ToastProvider';
import FormField from '../../components/FormField';
import DiscardChangesPrompt from '../../components/DiscardChangesPrompt';
import UnsavedNavigationDialog from '../../components/UnsavedNavigationDialog';
import useUnsavedNavigationGuard from '../../routes/useUnsavedNavigationGuard';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { BrokenImageFallback, CatalogImage, CatalogLoading } from '../CatalogStates';
import VariantEditor from './VariantEditor';
import { descriptionPlainText, type DescriptionDocument } from '../product-description';
import CatalogLifecycleHistoryDialog from './CatalogLifecycleHistoryDialog';
import ProductCategoryPickerDialog from './ProductCategoryPickerDialog';
import { suggestProductSlug } from './product-slug';
import {
  linesToValues,
  parseSpecifications,
  specificationsToLines,
  valuesToLines,
} from './product-enrichment';

const ProductDescriptionEditor = lazy(() => import('./ProductDescriptionEditor'));

function findCategoryPath(categories: CatalogCategory[], categoryId: string, parentPath = ''): string | null {
  for (const category of categories) {
    const path = parentPath ? `${parentPath} / ${category.name}` : category.name;
    if (category.id === categoryId) return path;
    const childPath = findCategoryPath(category.children, categoryId, path);
    if (childPath) return childPath;
  }
  return null;
}

type ProductEnrichmentFields = Pick<
  AdminCatalogProduct,
  'shortDescription' | 'highlights' | 'specifications'
>;

type ProductForm = AdminCatalogProduct;

interface EnrichmentDrafts {
  shortDescription: string;
  highlights: string;
  specifications: string;
}

const emptyDrafts: EnrichmentDrafts = {
  shortDescription: '',
  highlights: '',
  specifications: '',
};

function draftsFromProduct(product: ProductForm): EnrichmentDrafts {
  return {
    shortDescription: product.shortDescription ?? '',
    highlights: valuesToLines(product.highlights ?? []),
    specifications: specificationsToLines(product.specifications ?? []),
  };
}

const emptyProduct: ProductForm = {
  id: '',
  name: '',
  productCode: '',
  slug: '',
  categoryId: '',
  businessStatus: 'ACTIVE',
  images: [],
  startingPriceVnd: null,
  hasPriceRange: false,
  description: '',
  descriptionContent: null,
  variants: [],
  shortDescription: '',
  highlights: [],
  specifications: [],
};

function productFormSnapshot(product: ProductForm, drafts: EnrichmentDrafts): string {
  return JSON.stringify({
    name: product.name,
    productCode: product.productCode,
    slug: product.slug,
    categoryId: product.categoryId,
    businessStatus: product.businessStatus,
    images: product.images,
    description: product.description,
    descriptionContent: product.descriptionContent,
    drafts,
  });
}

export default function ProductEditorPage() {
  const toast = useToast();
  const { productId } = useParams();
  const isNew = !productId || productId === 'new';
  const navigate = useNavigate();
  const location = useLocation();
  const [product, setProduct] = useState<ProductForm>(emptyProduct);
  const [drafts, setDrafts] = useState<EnrichmentDrafts>(emptyDrafts);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageAlt, setImageAlt] = useState('');
  const [reload, setReload] = useState(0);
  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [selectedCategoryPath, setSelectedCategoryPath] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [editingImageIndex, setEditingImageIndex] = useState<number | null>(null);
  const [confirmImageDiscard, setConfirmImageDiscard] = useState(false);
  const [imageError, setImageError] = useState('');
  const [variantDialogDirty, setVariantDialogDirty] = useState(false);
  const [inlineImageDraftDirty, setInlineImageDraftDirty] = useState(false);
  const [descriptionEditorVersion, setDescriptionEditorVersion] = useState(0);
  const imageTriggerRef = useRef<HTMLButtonElement | null>(null);
  const categoryPickerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const imageSectionRef = useRef<HTMLElement | null>(null);
  const imageInitialValuesRef = useRef<{ file: File | null; altText: string }>({ file: null, altText: '' });
  const pendingImageFilesRef = useRef(new Map<string, File>());
  const pendingInlineImageFilesRef = useRef(new Map<string, File>());
  const pageHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const initialProductSnapshotRef = useRef(productFormSnapshot(emptyProduct, emptyDrafts));
  const isProductDirty =
    productFormSnapshot(product, drafts) !== initialProductSnapshotRef.current ||
    (imageDialogOpen &&
      (imageFile !== imageInitialValuesRef.current.file ||
        imageAlt !== imageInitialValuesRef.current.altText)) ||
    variantDialogDirty ||
    inlineImageDraftDirty;
  const navigationGuard = useUnsavedNavigationGuard(isProductDirty);

  const load = useCallback(async () => {
    setError('');
    try {
      const nextCategories = await getAdminCatalogCategories();
      if (!isNew && productId) {
        const loadedProduct = (await getAdminCatalogProduct(productId)) as ProductForm;
        const loadedDrafts = draftsFromProduct(loadedProduct);
        initialProductSnapshotRef.current = productFormSnapshot(loadedProduct, loadedDrafts);
        setProduct(loadedProduct);
        setDrafts(loadedDrafts);
        setSelectedCategoryPath(findCategoryPath(nextCategories, loadedProduct.categoryId) ?? '');
        setSlugManuallyEdited(false);
      } else {
        setSelectedCategoryPath('');
        setSlugManuallyEdited(false);
        setProduct(emptyProduct);
        setDrafts(emptyDrafts);
      }
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được dữ liệu sản phẩm.');
    } finally {
      setLoading(false);
    }
  }, [isNew, productId]);

  useEffect(() => {
    void load();
  }, [load, reload]);
  useEffect(
    () => () => {
      for (const url of pendingImageFilesRef.current.keys()) URL.revokeObjectURL(url);
      for (const url of pendingInlineImageFilesRef.current.keys()) URL.revokeObjectURL(url);
    },
    [],
  );

  const update = <K extends keyof ProductForm>(key: K, value: ProductForm[K]) =>
    setProduct((current) => ({ ...current, [key]: value }));

  const updateProductName = (name: string) => {
    setProduct((current) => ({
      ...current,
      name,
      ...(isNew && !slugManuallyEdited ? { slug: suggestProductSlug(name) } : {}),
    }));
  };

  const selectCategory = (category: { id: string; path: string }) => {
    update('categoryId', category.id);
    setSelectedCategoryPath(category.path);
    setCategoryPickerOpen(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setAttempted(true);
    if (!product.name.trim() || !product.categoryId || !event.currentTarget.reportValidity()) return;
    setSaving(true);
    setError('');
    let enrichment: ProductEnrichmentFields;
    try {
      const shortDescription = drafts.shortDescription.trim();
      if (shortDescription.length > 500) throw new Error('Mô tả ngắn tối đa 500 ký tự.');
      enrichment = {
        shortDescription,
        highlights: linesToValues(drafts.highlights, 6, 160, 'Điểm nổi bật'),
        specifications: parseSpecifications(drafts.specifications),
      };
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Thông tin bổ sung không hợp lệ.');
      setSaving(false);
      return;
    }
    const uploadedUrls: string[] = [];
    try {
      const images = [];
      for (const image of product.images) {
        const file = pendingImageFilesRef.current.get(image.url);
        if (!file) {
          images.push(image);
          continue;
        }
        const uploaded = await uploadAdminProductImage(file);
        uploadedUrls.push(uploaded.url);
        images.push({ url: uploaded.url, altText: image.altText });
      }
      const content: DescriptionDocument['content'] = [];
      for (const node of product.descriptionContent?.content ?? []) {
        if (node.type !== 'image') {
          content.push(node);
          continue;
        }
        const file = pendingInlineImageFilesRef.current.get(node.attrs.src);
        if (!file) {
          content.push(node);
          continue;
        }
        const uploaded = await uploadAdminProductImage(file);
        uploadedUrls.push(uploaded.url);
        content.push({ ...node, attrs: { src: uploaded.url, alt: node.attrs.alt } });
      }
      const descriptionContent: DescriptionDocument | null = product.descriptionContent
        ? { type: 'doc', content }
        : null;
      const saved = await saveAdminProduct(
        {
          name: product.name,
          slug: product.slug,
          categoryId: product.categoryId,
          description: product.description,
          descriptionContent,
          businessStatus: product.businessStatus,
          images,
          ...enrichment,
        },
        isNew ? undefined : productId,
      );
      uploadedUrls.length = 0;
      for (const url of pendingImageFilesRef.current.keys()) URL.revokeObjectURL(url);
      pendingImageFilesRef.current.clear();
      for (const url of pendingInlineImageFilesRef.current.keys()) URL.revokeObjectURL(url);
      pendingInlineImageFilesRef.current.clear();
      const savedForm = saved as ProductForm;
      const savedDrafts = draftsFromProduct(savedForm);
      initialProductSnapshotRef.current = productFormSnapshot(savedForm, savedDrafts);
      setProduct(savedForm);
      setDrafts(savedDrafts);
      setDescriptionEditorVersion((version) => version + 1);
      toast.success({ title: 'Thành công', message: 'Đã lưu thông tin sản phẩm.' });
      if (isNew) {
        const nextSearch = new URLSearchParams(location.search);
        for (const key of ['q', 'categoryId', 'businessStatus', 'variantActive', 'page'])
          nextSearch.delete(key);
        const suffix = nextSearch.toString();
        navigate(`/admin/catalog/products/${saved.id}${suffix ? `?${suffix}` : ''}`, { replace: true });
      }
    } catch (reason) {
      const cleanupResults = await Promise.allSettled(uploadedUrls.map(discardUnattachedAdminProductImage));
      const cleanupFailed = cleanupResults.some((result) => result.status === 'rejected');
      if (reason instanceof AuthApiError && reason.code === 'CATALOG_IDENTIFIER_CONFLICT') {
        setError(
          `Slug đã được sử dụng. Hãy đổi slug rồi thử lại.${cleanupFailed ? ' Chưa dọn được ảnh tải lên; hãy tải lại sản phẩm để kiểm tra trạng thái ảnh.' : ''}`,
        );
      } else
        setError(
          `${reason instanceof Error ? reason.message : 'Chưa lưu được sản phẩm.'}${cleanupFailed ? ' Chưa dọn được ảnh tải lên; hãy tải lại sản phẩm để kiểm tra trạng thái ảnh.' : ''}`,
        );
    } finally {
      setSaving(false);
    }
  };

  const saveImageReference = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if ((!imageFile && editingImageIndex === null) || !imageAlt.trim()) {
      setImageError('Chọn tệp ảnh và nhập mô tả ảnh trước khi thêm.');
      return;
    }
    const previousUrl = editingImageIndex === null ? null : product.images[editingImageIndex]?.url;
    let url = previousUrl ?? '';
    if (imageFile) {
      if (previousUrl && pendingImageFilesRef.current.has(previousUrl)) {
        pendingImageFilesRef.current.delete(previousUrl);
        URL.revokeObjectURL(previousUrl);
      }
      url = URL.createObjectURL(imageFile);
      pendingImageFilesRef.current.set(url, imageFile);
    }
    const nextImage = { url, altText: imageAlt.trim() };
    update(
      'images',
      editingImageIndex === null
        ? [...product.images, nextImage]
        : product.images.map((image, index) => (index === editingImageIndex ? nextImage : image)),
    );
    setImageFile(null);
    setImageAlt('');
    setEditingImageIndex(null);
    imageInitialValuesRef.current = { file: null, altText: '' };
    setImageError('');
    setConfirmImageDiscard(false);
    setImageDialogOpen(false);
  };

  function imageDialogDirty() {
    return (
      imageFile !== imageInitialValuesRef.current.file || imageAlt !== imageInitialValuesRef.current.altText
    );
  }

  function requestImageDialogClose() {
    if (saving) return;
    if (imageDialogDirty()) {
      setConfirmImageDiscard(true);
      return;
    }
    setImageDialogOpen(false);
  }

  function discardImageDraft() {
    setImageFile(null);
    setImageAlt('');
    setEditingImageIndex(null);
    setImageError('');
    setConfirmImageDiscard(false);
    setImageDialogOpen(false);
    imageInitialValuesRef.current = { file: null, altText: '' };
  }

  function openAddImage(trigger: HTMLButtonElement) {
    imageTriggerRef.current = trigger;
    setImageFile(null);
    setImageAlt('');
    setEditingImageIndex(null);
    imageInitialValuesRef.current = { file: null, altText: '' };
    setImageError('');
    setConfirmImageDiscard(false);
    setImageDialogOpen(true);
  }

  function openEditImage(index: number, trigger: HTMLButtonElement) {
    imageTriggerRef.current = trigger;
    setEditingImageIndex(index);
    setImageFile(null);
    setImageAlt(product.images[index]?.altText ?? '');
    imageInitialValuesRef.current = { file: null, altText: product.images[index]?.altText ?? '' };
    setImageError('');
    setConfirmImageDiscard(false);
    setImageDialogOpen(true);
  }

  function removeImage(index: number) {
    const image = product.images[index];
    if (image && pendingImageFilesRef.current.has(image.url)) {
      pendingImageFilesRef.current.delete(image.url);
      URL.revokeObjectURL(image.url);
    }
    update(
      'images',
      product.images.filter((_, imageIndex) => imageIndex !== index),
    );
  }

  function selectImageFile(file: File | undefined) {
    if (!file) {
      setImageFile(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setImageFile(null);
      setImageError('Chọn ảnh JPEG, PNG hoặc WebP có kích thước tối đa 5 MiB.');
      return;
    }
    setImageFile(file);
    setImageError('');
  }

  function restoreImageFocus() {
    const trigger = imageTriggerRef.current;
    const fallback = imageSectionRef.current;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const target = trigger?.isConnected && trigger.getClientRects().length > 0 ? trigger : fallback;
        target?.focus();
      }),
    );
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
      <Link
        to={`/admin/catalog/products${location.search}`}
        className="inline-flex min-h-11 items-center text-sm text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        Quay lại sản phẩm
      </Link>
      <h1 ref={pageHeadingRef} tabIndex={-1} className="mt-4 text-3xl font-semibold tracking-tight">
        {isNew ? 'Tạo sản phẩm' : 'Sửa sản phẩm'}
      </h1>
      <p className="mt-2 text-sm text-secondary-text">
        Chọn danh mục lá phù hợp để sản phẩm xuất hiện đúng nhóm.
      </p>
      {!isNew && product.id && (
        <Button
          type="button"
          variant="outline"
          className="mt-3 min-h-11"
          onClick={(event) => {
            historyTriggerRef.current = event.currentTarget;
            setHistoryOpen(true);
          }}
        >
          <History aria-hidden="true" />
          Lịch sử lưu trữ
        </Button>
      )}
      {error && (
        <div className="mt-5">
          <FormMessage title="Chưa lưu được sản phẩm" message={error} />
        </div>
      )}
      <section aria-label="Thông tin sản phẩm" className="mt-6 border border-border bg-surface p-4 sm:p-6">
        <form noValidate onSubmit={(event) => void submit(event)} className="grid gap-5" aria-busy={saving}>
          <fieldset className="grid gap-5 border-b border-line pb-5">
            <legend className="px-1 text-lg font-semibold text-ink">Thông tin sản phẩm</legend>
            <div className="grid items-start gap-5 sm:grid-cols-2">
              <FormField
                error={attempted && !product.name.trim() ? 'Nhập tên sản phẩm.' : undefined}
                id="product-name"
                label="Tên sản phẩm"
              >
                <Input
                  id="product-name"
                  aria-invalid={attempted && !product.name.trim()}
                  aria-describedby={attempted && !product.name.trim() ? 'product-name-error' : undefined}
                  required
                  value={product.name}
                  disabled={saving}
                  onChange={(event) => updateProductName(event.target.value)}
                />
              </FormField>
              <FormField id="product-code" label="Mã sản phẩm">
                <output
                  id="product-code"
                  className="flex min-h-12 items-center border border-input bg-surface-muted px-3 text-sm text-ink"
                >
                  {isNew ? 'Tự tạo khi lưu' : product.productCode}
                </output>
                <p className="text-xs text-secondary-text">
                  Mã sản phẩm được giữ nguyên khi sửa; SKU được quản lý riêng trong từng biến thể.
                </p>
              </FormField>
              <FormField id="product-slug" label="Slug">
                <Input
                  id="product-slug"
                  required
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  value={product.slug}
                  disabled={saving}
                  onChange={(event) => {
                    setSlugManuallyEdited(true);
                    update('slug', event.target.value.toLowerCase());
                  }}
                  aria-describedby="product-slug-help"
                />
                <p id="product-slug-help" className="text-xs text-secondary-text">
                  {isNew && !slugManuallyEdited
                    ? 'Gợi ý theo tên; bạn có thể sửa trước khi lưu.'
                    : isNew
                      ? 'Slug đã chỉnh tay; đổi tên không thay slug này.'
                      : 'Slug hiện tại được giữ khi đổi tên; chỉ thay đổi khi bạn sửa trường này.'}
                </p>
              </FormField>
              <FormField
                error={attempted && !product.categoryId ? 'Chọn danh mục cho sản phẩm.' : undefined}
                id="product-category-trigger"
                label="Danh mục"
              >
                <div className="grid gap-2">
                  <p
                    className="m-0 min-h-12 border border-line bg-surface-muted px-3 py-3 text-sm text-ink"
                    aria-live="polite"
                  >
                    {selectedCategoryPath ||
                      (product.categoryId
                        ? 'Danh mục hiện tại không còn trong danh sách khả dụng.'
                        : 'Chưa chọn danh mục')}
                  </p>
                  <Button
                    id="product-category-trigger"
                    aria-invalid={attempted && !product.categoryId}
                    aria-describedby={
                      attempted && !product.categoryId ? 'product-category-trigger-error' : undefined
                    }
                    type="button"
                    variant="outline"
                    disabled={saving}
                    className="min-h-11 w-fit"
                    onClick={(event) => {
                      categoryPickerTriggerRef.current = event.currentTarget;
                      setCategoryPickerOpen(true);
                    }}
                  >
                    Chọn danh mục
                  </Button>
                </div>
              </FormField>
              <FormField id="product-status" label="Trạng thái kinh doanh">
                <select
                  id="product-status"
                  value={product.businessStatus}
                  disabled={saving}
                  onChange={(event) =>
                    update('businessStatus', event.target.value as CatalogProduct['businessStatus'])
                  }
                  className="h-12 w-full rounded-md border border-input bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <option value="ACTIVE">Đang kinh doanh</option>
                  <option value="DISCONTINUED">Ngừng kinh doanh</option>
                </select>
              </FormField>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-ink">Mô tả chi tiết</p>
              <Suspense
                fallback={
                  <p role="status" className="text-sm text-secondary-text">
                    Đang mở trình soạn mô tả…
                  </p>
                }
              >
                <ProductDescriptionEditor
                  key={`${product.id}-${reload}-${descriptionEditorVersion}`}
                  document={product.descriptionContent}
                  legacyText={product.description}
                  disabled={saving}
                  onDraftChange={setInlineImageDraftDirty}
                  onInsertImage={(file) => {
                    const url = URL.createObjectURL(file);
                    pendingInlineImageFilesRef.current.set(url, file);
                    return url;
                  }}
                  onChange={(document) =>
                    setProduct((current) => ({
                      ...current,
                      descriptionContent: document,
                      description: descriptionPlainText(document),
                    }))
                  }
                />
              </Suspense>
            </div>
          </fieldset>

          <section aria-labelledby="product-enrichment-heading" className="border-t border-line pt-5">
            <h2 id="product-enrichment-heading" className="text-lg font-semibold">
              Thông tin chi tiết công khai
            </h2>
            <p className="mt-1 text-sm text-secondary-text">
              Các nội dung này hiển thị trên trang chi tiết sản phẩm sau khi lưu. Trường để trống sẽ không
              hiển thị; không tự tạo điểm nổi bật, thông số hay sản phẩm gợi ý.
            </p>
            <div className="mt-4 grid gap-5">
              <FormField id="product-short-description" label="Mô tả ngắn">
                <textarea
                  id="product-short-description"
                  rows={3}
                  maxLength={500}
                  value={drafts.shortDescription}
                  disabled={saving}
                  onChange={(event) =>
                    setDrafts((current) => ({ ...current, shortDescription: event.target.value }))
                  }
                  aria-describedby="product-short-description-help"
                  className="w-full rounded-md border border-input bg-surface px-3 py-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                />
                <p id="product-short-description-help" className="text-xs text-secondary-text">
                  Tối đa 500 ký tự; ưu tiên dùng làm mô tả tìm kiếm.
                </p>
              </FormField>
              <FormField id="product-highlights" label="Điểm nổi bật">
                <textarea
                  id="product-highlights"
                  rows={4}
                  value={drafts.highlights}
                  disabled={saving}
                  onChange={(event) =>
                    setDrafts((current) => ({ ...current, highlights: event.target.value }))
                  }
                  aria-describedby="product-highlights-help"
                  className="w-full rounded-md border border-input bg-surface px-3 py-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                />
                <p id="product-highlights-help" className="text-xs text-secondary-text">
                  Mỗi dòng một ý, tối đa 6 dòng và 160 ký tự mỗi dòng; không trùng nhau.
                </p>
              </FormField>
              <FormField id="product-specifications" label="Thông số kỹ thuật">
                <textarea
                  id="product-specifications"
                  rows={5}
                  value={drafts.specifications}
                  disabled={saving}
                  onChange={(event) =>
                    setDrafts((current) => ({ ...current, specifications: event.target.value }))
                  }
                  aria-describedby="product-specifications-help"
                  className="w-full rounded-md border border-input bg-surface px-3 py-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                />
                <p id="product-specifications-help" className="text-xs text-secondary-text">
                  Mỗi dòng dạng “Tên: Giá trị”, tối đa 20 dòng; cả tên và giá trị đều bắt buộc.
                </p>
              </FormField>
            </div>
          </section>

          <section
            ref={imageSectionRef}
            tabIndex={-1}
            className="border-t border-line pt-5"
            aria-labelledby="product-images-heading"
          >
            <h2 id="product-images-heading" className="text-lg font-semibold">
              Ảnh sản phẩm
            </h2>
            <p className="mt-1 text-sm text-secondary-text">
              Chọn ảnh từ thiết bị (JPEG, PNG hoặc WebP, tối đa 5 MiB) rồi thêm mô tả. Ảnh chỉ được tải lên
              khi lưu sản phẩm.
            </p>
            <ul className="mt-4 divide-y divide-line border-y border-line">
              {product.images.map((image, index) => (
                <li
                  key={`${image.url}-${index}`}
                  className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto]"
                >
                  <div className="flex min-w-0 gap-3">
                    <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded border border-border bg-surface-muted">
                      <CatalogImage
                        src={catalogImageSrc(image.url)}
                        alt={image.altText}
                        className="h-20 w-24 object-cover"
                      />
                      <BrokenImageFallback alt={image.altText} className="absolute inset-0 w-full" />
                    </div>
                    <dl className="grid min-w-0 gap-2 text-sm">
                      <div>
                        <dt className="text-xs font-medium text-secondary-text">Tệp ảnh {index + 1}</dt>
                        <dd className="mt-1 break-all text-ink">
                          {pendingImageFilesRef.current.get(image.url)?.name ?? image.url.split('/').pop()}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium text-secondary-text">Mô tả ảnh</dt>
                        <dd className="mt-1 break-words text-ink">{image.altText}</dd>
                      </div>
                    </dl>
                  </div>
                  <div
                    role="group"
                    aria-label={`Thao tác ảnh ${index + 1}`}
                    className="flex flex-wrap items-end gap-2"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={(event) => openEditImage(index, event.currentTarget)}
                      aria-label={`Sửa ảnh ${index + 1}`}
                      title={`Sửa ảnh ${index + 1}`}
                      className="min-h-11"
                    >
                      Sửa ảnh
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={index === 0}
                      onClick={() => moveImage(index, -1)}
                      aria-label={`Chuyển ảnh ${index + 1} lên trước`}
                      title={`Chuyển ảnh ${index + 1} lên trước`}
                      className="min-h-11"
                    >
                      <ArrowUp aria-hidden="true" />
                      Lên
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={index === product.images.length - 1}
                      onClick={() => moveImage(index, 1)}
                      aria-label={`Chuyển ảnh ${index + 1} xuống sau`}
                      title={`Chuyển ảnh ${index + 1} xuống sau`}
                      className="min-h-11"
                    >
                      <ArrowDown aria-hidden="true" />
                      Xuống
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => removeImage(index)}
                      aria-label={`Gỡ ảnh ${index + 1}`}
                      title={`Gỡ ảnh ${index + 1}`}
                      className="min-h-11"
                    >
                      <Trash2 aria-hidden="true" />
                      Gỡ
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              onClick={(event) => openAddImage(event.currentTarget)}
              disabled={saving}
              className="mt-4 min-h-11"
            >
              <ImagePlus aria-hidden="true" />
              Thêm ảnh
            </Button>
          </section>
          <div className="flex flex-wrap gap-2 border-t border-line pt-5">
            <Button type="submit" disabled={saving} className="min-h-11">
              {saving ? 'Đang lưu…' : 'Lưu sản phẩm'}
            </Button>
            <Button asChild type="button" variant="outline" className="min-h-11">
              <Link to={`/admin/catalog/products${location.search}`}>Hủy</Link>
            </Button>
          </div>
        </form>
      </section>
      <ProductCategoryPickerDialog
        open={categoryPickerOpen}
        selectedCategoryId={product.categoryId}
        triggerRef={categoryPickerTriggerRef}
        fallbackFocusRef={pageHeadingRef}
        onClose={() => setCategoryPickerOpen(false)}
        onSelect={selectCategory}
      />
      {!isNew && product.id && (
        <div className="mt-6">
          <VariantEditor
            productId={product.id}
            variants={product.variants}
            onSaved={async () => {
              setReload((value) => value + 1);
            }}
            onDirtyChange={setVariantDialogDirty}
          />
        </div>
      )}
      <Dialog
        open={imageDialogOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen) setImageDialogOpen(true);
          else requestImageDialogClose();
        }}
      >
        <DialogContent
          className="w-[min(32rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
          onEscapeKeyDown={(event) => {
            if (saving) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (saving) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreImageFocus();
          }}
        >
          <DialogHeader className="relative gap-2 pr-12">
            <DialogTitle>
              {editingImageIndex === null
                ? 'Thêm ảnh sản phẩm'
                : `Sửa tham chiếu ảnh ${editingImageIndex + 1}`}
            </DialogTitle>
            <DialogDescription>
              Chọn ảnh từ thiết bị và nhập mô tả thay thế. Ảnh chỉ tải lên khi bạn lưu sản phẩm.
            </DialogDescription>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Đóng hộp thoại"
              title="Đóng"
              disabled={saving}
              onClick={requestImageDialogClose}
              className="absolute right-0 top-0"
            >
              <X aria-hidden="true" />
            </Button>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={saveImageReference} aria-busy={saving}>
            {imageError && (
              <FormMessage
                title={editingImageIndex === null ? 'Chưa thêm được ảnh' : 'Chưa lưu được ảnh'}
                message={imageError}
              />
            )}
            <FormField
              id="new-image-file"
              label={editingImageIndex === null ? 'Tệp ảnh' : 'Thay bằng tệp ảnh (không bắt buộc)'}
            >
              <Input
                id="new-image-file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required={editingImageIndex === null}
                disabled={saving}
                onChange={(event) => selectImageFile(event.currentTarget.files?.[0])}
                aria-describedby="new-image-file-help"
              />
              <p id="new-image-file-help" className="text-xs text-secondary-text">
                JPEG, PNG hoặc WebP; tối đa 5 MiB.
              </p>
              {imageFile && <p className="text-sm text-secondary-text">Đã chọn: {imageFile.name}</p>}
            </FormField>
            <FormField id="new-image-alt" label="Mô tả ảnh">
              <Input
                id="new-image-alt"
                required
                value={imageAlt}
                disabled={saving}
                onChange={(event) => {
                  setImageAlt(event.target.value);
                  setImageError('');
                }}
              />
            </FormField>
            {confirmImageDiscard && (
              <DiscardChangesPrompt
                onContinue={() => setConfirmImageDiscard(false)}
                onDiscard={discardImageDraft}
              />
            )}
            <DialogFooter className="border-t border-line pt-4">
              <Button type="button" variant="outline" disabled={saving} onClick={requestImageDialogClose}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu…' : editingImageIndex === null ? 'Thêm ảnh vào sản phẩm' : 'Lưu ảnh'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {!isNew && product.id && (
        <CatalogLifecycleHistoryDialog
          open={historyOpen}
          targetType="PRODUCT"
          targetId={product.id}
          label={`Sản phẩm ${product.name || product.productCode}`}
          triggerRef={historyTriggerRef}
          fallbackFocusRef={pageHeadingRef}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={isNew ? 'Sản phẩm mới' : `Sản phẩm ${product.name || product.productCode}`}
        details="Thông tin sản phẩm, ảnh hoặc SKU chưa được lưu."
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={pageHeadingRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </div>
  );
}
