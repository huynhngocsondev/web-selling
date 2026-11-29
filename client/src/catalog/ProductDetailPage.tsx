import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { AuthApiError, catalogImageSrc, getCatalogProduct, type CatalogProduct } from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import QuantityStepper from '../components/QuantityStepper';
import { useCart } from '../cart/CartProvider';
import { BrokenImageFallback, CatalogError, CatalogImage, CatalogLoading } from './CatalogStates';
import FavoriteButton from './FavoriteButton';
import { formatVariantAttributes } from './variant-attributes';
import { recordCustomerRecentlyViewed } from '../api';
import { getBrowserGuestHistoryStorage, recordGuestView } from '../recently-viewed/guest-history';

function formatVnd(value: string | null): string {
  return value === null ? 'Chưa có giá' : `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

interface CartStockErrorDetails {
  currentAvailableQuantity: string | null;
  quantityInCart: string;
  requestedAdditionalQuantity: string;
  maximumAdditionalQuantity: string | null;
}

function isCartStockErrorDetails(value: unknown): value is CartStockErrorDetails {
  if (!value || typeof value !== 'object') return false;
  const details = value as Record<string, unknown>;
  return (details.currentAvailableQuantity === null || typeof details.currentAvailableQuantity === 'string') &&
    typeof details.quantityInCart === 'string' && typeof details.requestedAdditionalQuantity === 'string' &&
    (details.maximumAdditionalQuantity === null || typeof details.maximumAdditionalQuantity === 'string');
}

export default function ProductDetailPage() {
  const { slug = '' } = useParams();
  const [product, setProduct] = useState<CatalogProduct | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [imageIndex, setImageIndex] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [quantity, setQuantity] = useState('1');
  const [addPending, setAddPending] = useState(false);
  const [quantityError, setQuantityError] = useState('');
  const { status: authStatus, user } = useAuth();
  const recordedViewKey = useRef('');
  const cart = useCart();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setProduct(null);
    try {
      const result = await getCatalogProduct(slug);
      setProduct(result);
      setSelectedVariantId(result.variants.find((variant) => variant.isActive && variant.isArchived !== true)?.id ?? '');
      setImageIndex(0);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa kết nối được. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setLoading(false);
    }
  }, [slug, reload]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!product || authStatus === 'loading' || authStatus === 'error') return;
    if (authStatus === 'signed-in' && user?.role !== 'CUSTOMER') return;
    const ownerKey = authStatus === 'signed-in' ? user?.id ?? '' : 'guest';
    const key = `${ownerKey}:${product.id}`;
    if (recordedViewKey.current === key) return;
    recordedViewKey.current = key;
    if (authStatus === 'signed-in' && user?.role === 'CUSTOMER') {
      void recordCustomerRecentlyViewed(product.id).catch(() => undefined);
      return;
    }
    const storage = getBrowserGuestHistoryStorage();
    if (storage) recordGuestView(storage, product.id);
  }, [product, authStatus, user?.id, user?.role]);

  const visibleVariants = product?.variants.filter((variant) => variant.isArchived !== true) ?? [];
  const selectedVariant = visibleVariants.find((variant) => variant.id === selectedVariantId);
  const galleryImages = selectedVariant?.image ? [selectedVariant.image] : product?.images ?? [];
  const selectedImage = galleryImages[imageIndex];
  const addStockDetails = cart.addFailure?.variantId === selectedVariantId && isCartStockErrorDetails(cart.addFailure.details)
    ? cart.addFailure.details
    : null;
  const addStockMessage = addStockDetails && cart.addFailure?.code === 'CART_STOCK_LIMIT'
    ? `Hiện có thể bán ${addStockDetails.currentAvailableQuantity ?? '0'}. Trong giỏ đã có ${addStockDetails.quantityInCart}; hiện có thể thêm tối đa ${addStockDetails.maximumAdditionalQuantity ?? '0'}.`
    : addStockDetails && cart.addFailure?.code === 'CART_STOCK_UNAVAILABLE'
      ? `Tồn kho chưa được xác nhận. Trong giỏ hiện có ${addStockDetails.quantityInCart}; chưa thể xác định lượng có thể thêm.`
    : null;
  const canAddToCart = Boolean(
    selectedVariant?.isActive && product?.businessStatus === 'ACTIVE' &&
    selectedVariant.availability === 'AVAILABLE' &&
    selectedVariant?.isArchived !== true && product?.isArchived !== true &&
    (authStatus === 'signed-out' || (authStatus === 'signed-in' && user?.role === 'CUSTOMER')),
  );

  async function addToCart(trigger: HTMLButtonElement) {
    if (!selectedVariant || !canAddToCart) return;
    if (!/^[1-9]\d*$/.test(quantity)) {
      setQuantityError('Nhập số lượng là số nguyên dương.');
      return;
    }
    try {
      if (BigInt(quantity) > 9_223_372_036_854_775_807n) {
        setQuantityError('Số lượng vượt giới hạn được hỗ trợ.');
        return;
      }
    } catch {
      setQuantityError('Nhập số lượng là số nguyên dương.');
      return;
    }
    setQuantityError('');
    setAddPending(true);
    try { await cart.addItem(selectedVariant.id, quantity, trigger); }
    finally { setAddPending(false); }
  }

  function stepAddQuantity(direction: -1 | 1) {
    if (!/^[1-9]\d*$/.test(quantity)) {
      setQuantityError('Nhập số lượng là số nguyên dương.');
      return;
    }
    const next = BigInt(quantity) + BigInt(direction);
    if (next < 1n || next > 9_223_372_036_854_775_807n) return;
    setQuantity(next.toString());
    setQuantityError('');
  }

  return (
      <div className="mx-auto max-w-screen-xl px-4 pb-12 pt-7 sm:px-6 lg:px-8 lg:pt-9">
        <nav aria-label="Đường dẫn" className="flex flex-wrap items-center gap-2 text-sm text-secondary-text">
          <Link to="/" className="inline-flex min-h-11 items-center underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Trang chủ</Link>
          <span aria-hidden="true">/</span>
          <Link to="/products" className="inline-flex min-h-11 items-center underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Sản phẩm</Link>
          {product && <><span aria-hidden="true">/</span><span aria-current="page" className="max-w-full truncate font-medium text-ink">{product.name}</span></>}
        </nav>
        {loading ? <div className="mt-6"><CatalogLoading>Đang tải sản phẩm…</CatalogLoading></div> : error ? (
          <div className="mt-6"><CatalogError message={error} onRetry={() => setReload((value) => value + 1)} /></div>
        ) : !product || product.isArchived === true ? (
          <div className="mt-6 rounded-md border border-border bg-surface p-6" role="status">Không tìm thấy sản phẩm công khai này.</div>
        ) : (
          <article className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(20rem,0.9fr)] lg:gap-12">
            <section aria-label="Hình ảnh sản phẩm" className="min-w-0">
              <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
                <CatalogImage src={selectedImage ? catalogImageSrc(selectedImage.url) : undefined} alt={selectedImage?.altText ?? `Chưa có ảnh cho ${product.name}`} className="aspect-[4/3]" />
                {selectedImage && <BrokenImageFallback alt={selectedImage.altText} className="absolute inset-0 w-full" />}
              </div>
              {galleryImages.length > 1 && (
                <div className="mt-4 flex gap-3 overflow-x-auto pb-2" aria-label="Chọn ảnh sản phẩm">
                  {galleryImages.map((image, index) => (
                    <button key={`${image.url}-${index}`} type="button" aria-label={`Xem ảnh ${index + 1}: ${image.altText}`} title={`Xem ảnh ${index + 1}: ${image.altText}`} aria-pressed={imageIndex === index} onClick={() => setImageIndex(index)} className={`w-24 shrink-0 overflow-hidden border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${imageIndex === index ? 'border-forest' : 'border-transparent'}`}>
                      <img src={catalogImageSrc(image.url)} alt="" className="aspect-square w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="min-w-0 self-start border-t border-line-accent pt-5 lg:border-t-0 lg:pt-1">
              <p className="text-sm font-medium text-walnut">{product.productCode}</p>
              <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">{product.name}</h1>
              <div className="mt-4"><FavoriteButton productId={product.id} productName={product.name} /></div>
              {product.businessStatus === 'DISCONTINUED' && (
                <p className="mt-4 inline-flex rounded-sm bg-status-inactive px-3 py-2 text-sm font-semibold text-status-inactive-ink">Sản phẩm đã ngừng kinh doanh</p>
              )}
              <p className="mt-5 text-3xl font-semibold tracking-tight text-forest" aria-live="polite">
                {selectedVariant ? formatVnd(selectedVariant.priceVnd) : <>{product.hasPriceRange && <span className="text-base font-normal text-secondary-text">Từ </span>}{formatVnd(product.startingPriceVnd)}</>}
              </p>
              {selectedVariant && selectedVariant.availability && selectedVariant.availability !== 'AVAILABLE' && (
                <p className="mt-3 inline-flex rounded-sm bg-status-inactive px-3 py-2 text-sm font-semibold text-status-inactive-ink" role="status">
                  {selectedVariant.availability === 'OUT_OF_STOCK' ? 'Hết hàng' : 'Chưa ghi nhận tồn kho — hiện chưa thể mua'}
                </p>
              )}
              {visibleVariants.length > 0 && (
                <fieldset className="mt-8 border-t border-line pt-5">
                  <legend className="text-sm font-semibold">Chọn biến thể</legend>
                  <div className="mt-3 grid gap-2">
                    {visibleVariants.map((variant) => {
                      const details = formatVariantAttributes(variant.attributes, variant.attributeLabels);
                      return (
                        <label key={variant.id} className={`flex min-h-14 items-center justify-between gap-3 border px-4 py-3 ${variant.isActive ? 'border-line bg-surface has-[:checked]:border-forest has-[:checked]:bg-surface-muted' : 'border-border bg-surface-muted text-secondary-text'}`}>
                          <span className="flex items-center gap-3">
                            <input type="radio" name="catalog-variant" value={variant.id} checked={selectedVariantId === variant.id} disabled={!variant.isActive} onChange={() => { setSelectedVariantId(variant.id); setImageIndex(0); }} className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
                            <span><span className="block text-sm font-medium">{details || variant.sku}</span><span className="block text-xs text-secondary-text">SKU: {variant.sku}{!variant.isActive && ' · Không hoạt động'}</span></span>
                          </span>
                          <span className="shrink-0 text-sm font-semibold">{formatVnd(variant.priceVnd)}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              {canAddToCart && (
                <div className="mt-6 grid gap-3 border-t border-line pt-5">
                  <div className="grid max-w-64 gap-1.5">
                    <label htmlFor="product-cart-quantity" className="text-sm font-medium text-ink">Số lượng muốn thêm</label>
                    <QuantityStepper
                      id="product-cart-quantity"
                      value={quantity}
                      invalid={Boolean(quantityError)}
                      describedBy={quantityError ? 'product-cart-quantity-error' : undefined}
                      onChange={(value) => { setQuantity(value); setQuantityError(''); }}
                      onStep={stepAddQuantity}
                    />
                    {quantityError && <p id="product-cart-quantity-error" className="text-sm text-error-text">{quantityError}</p>}
                  </div>
                  <Button type="button" className="w-full sm:w-fit" disabled={addPending || cart.status !== 'ready' || !cart.cart} onClick={(event) => void addToCart(event.currentTarget)}>
                    {addPending ? 'Đang thêm vào giỏ…' : cart.status === 'loading' ? 'Đang tải giỏ hàng…' : 'Thêm vào giỏ'}
                  </Button>
                  {cart.error && <FormMessage title="Chưa thêm được sản phẩm" message={addStockMessage ?? cart.error} action={<Button type="button" variant="outline" onClick={() => void cart.reload()}>Tải lại giỏ</Button>} />}
                  {cart.success && <FormMessage title="Đã thêm sản phẩm" message={cart.success} variant="success" />}
                </div>
              )}
              <div className="mt-8 border-t border-line-accent pt-6">
                <h2 className="text-base font-semibold">Thông tin sản phẩm</h2>
                <p className="mt-3 whitespace-pre-line text-sm leading-7 text-secondary-text">{product.description || 'Chưa có mô tả cho sản phẩm này.'}</p>
              </div>
              <p className="mt-6 text-sm text-secondary-text">Giá và tình trạng còn hàng được hiển thị theo biến thể. Số lượng cụ thể không hiển thị.</p>
            </section>
          </article>
        )}
      </div>
  );
}
