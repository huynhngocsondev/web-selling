import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  getCatalogProduct,
  canAddCartQuantity,
  recordCustomerRecentlyViewed,
  type CatalogProductDetail,
  type ProductReviewSummary,
} from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import QuantityStepper from '../components/QuantityStepper';
import { useToast } from '../components/ToastProvider';
import { useCart } from '../cart/CartProvider';
import { getBrowserGuestHistoryStorage, recordGuestView } from '../recently-viewed/guest-history';
import { CatalogError, CatalogLoading } from './CatalogStates';
import FavoriteButton from './FavoriteButton';
import MobilePurchaseBar from './MobilePurchaseBar';
import ProductDetailsSection from './ProductDetailsSection';
import ProductGallery from './ProductGallery';
import ProductRelationsSection from './ProductRelationsSection';
import ReviewsSection from './ReviewsSection';
import ShareButton from './ShareButton';
import { formatVnd } from './product-format';
import { cartStockMessage } from './cart-stock-message';
import i18n from '../i18n';
import { applyProductSeo, buildProductSeoPlan } from './product-seo';
import VariantSelector from './VariantSelector';
import {
  buildVariantGroups,
  isSelectionComplete,
  resolveSelectedVariant,
  toggleVariantSelection,
  variantAvailabilityLabel,
  type VariantSelection,
} from './variant-selection';

export default function ProductDetailPage() {
  const { t, i18n: activeI18n } = useTranslation('catalog');
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState<CatalogProductDetail | null>(null);
  const [reviewSummary, setReviewSummary] = useState<ProductReviewSummary>({
    count: 0,
    average: null,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    helpfulCount: 0,
    reviewsWithImages: 0,
  });
  const [selection, setSelection] = useState<VariantSelection>({});
  const [productImageIndex, setProductImageIndex] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [quantity, setQuantity] = useState('1');
  const [addPending, setAddPending] = useState(false);
  const [quantityError, setQuantityError] = useState('');
  const [selectionHint, setSelectionHint] = useState('');
  const { status: authStatus, user } = useAuth();
  const recordedViewKey = useRef('');
  const cart = useCart();
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setProduct(null);
    setSelection({});
    setProductImageIndex(0);
    setSelectionHint('');
    try {
      const result = await getCatalogProduct(slug);
      setProduct(result);
      setReviewSummary(result.reviewSummary);
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : i18n.t('catalog:detailParts.loadFallback'));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  useEffect(() => {
    if (!product || authStatus === 'loading' || authStatus === 'error') return;
    if (authStatus === 'signed-in' && user?.role !== 'CUSTOMER') return;
    const ownerKey = authStatus === 'signed-in' ? (user?.id ?? '') : 'guest';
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

  const visibleVariants = useMemo(
    () => product?.variants.filter((variant) => variant.isArchived !== true) ?? [],
    [product],
  );
  const groups = useMemo(
    () => buildVariantGroups(visibleVariants, selection, activeI18n.resolvedLanguage),
    [visibleVariants, selection, activeI18n.resolvedLanguage],
  );
  const selectedVariant = useMemo(
    () => resolveSelectedVariant(visibleVariants, groups, selection),
    [visibleVariants, groups, selection],
  );
  const hasCompleteSelection = isSelectionComplete(groups, selection);
  const galleryImages = selectedVariant?.image ? [selectedVariant.image] : (product?.images ?? []);
  const activeImageIndex = selectedVariant?.image
    ? 0
    : Math.min(productImageIndex, Math.max(galleryImages.length - 1, 0));
  const selectedImage = galleryImages[activeImageIndex];
  const reviewProductImage = selectedImage
    ? { url: selectedImage.url, altText: product?.name ?? '' }
    : product?.images?.[0]
      ? { url: product.images[0].url, altText: product.name }
      : null;
  const addStockMessage = cartStockMessage(cart.addFailure, selectedVariant?.id);
  const canAddToCart = Boolean(
    selectedVariant?.isActive &&
    product?.businessStatus === 'ACTIVE' &&
    selectedVariant.availability === 'AVAILABLE' &&
    selectedVariant?.isArchived !== true &&
    product?.isArchived !== true &&
    (authStatus === 'signed-out' || (authStatus === 'signed-in' && user?.role === 'CUSTOMER')),
  );
  const selectedId = selectedVariant?.id;
  const inCart = cart.cart?.items.find((item) => item.variantId === selectedId)?.quantity ?? '0';
  const nextTotal = /^[1-9]\d{0,18}$/.test(quantity) ? BigInt(inCart) + BigInt(quantity) + 1n : 0n;
  const checkKey =
    canAddToCart && cart.cart && selectedId && nextTotal > 0n && nextTotal <= 9_223_372_036_854_775_807n
      ? `${cart.cart.cartId}:${cart.cart.version}:${selectedId}:${nextTotal}`
      : '';
  const [allowedIncrement, setAllowedIncrement] = useState('');
  useEffect(() => {
    if (!checkKey || !selectedId) return;
    const controller = new AbortController();
    void canAddCartQuantity(selectedId, nextTotal, controller.signal)
      .then((allowed) => {
        if (!controller.signal.aborted) setAllowedIncrement(allowed ? checkKey : '');
      })
      .catch(() => {
        if (!controller.signal.aborted) setAllowedIncrement('');
      });
    return () => controller.abort();
  }, [checkKey, selectedId, nextTotal]);
  const incrementDisabled = !checkKey || allowedIncrement !== checkKey;
  const canShowPurchase = Boolean(
    product?.businessStatus === 'ACTIVE' &&
    product?.isArchived !== true &&
    product?.variants.some((variant) => variant.isActive) &&
    (authStatus === 'signed-out' || (authStatus === 'signed-in' && user?.role === 'CUSTOMER')),
  );
  const isCustomer = authStatus === 'signed-in' && user?.role === 'CUSTOMER';
  const isGuest = authStatus === 'signed-out';
  const priceLabel = selectedVariant
    ? formatVnd(selectedVariant.priceVnd)
    : product
      ? `${product.hasPriceRange ? `${t('product.from')} ` : ''}${formatVnd(product.startingPriceVnd)}`
      : '';

  const seoPlan = useMemo(
    () =>
      product
        ? buildProductSeoPlan(
            {
              name: product.name,
              slug: product.slug,
              description: product.description,
              shortDescription: product.shortDescription,
              imageUrl: selectedImage?.url ?? product.images[0]?.url ?? null,
              startingPriceVnd: product.startingPriceVnd,
              hasPriceRange: product.hasPriceRange,
              selectedVariant: selectedVariant
                ? { sku: selectedVariant.sku, priceVnd: selectedVariant.priceVnd }
                : null,
              reviewSummary,
            },
            window.location.origin,
          )
        : null,
    [product, selectedImage, selectedVariant, reviewSummary],
  );

  useEffect(() => {
    if (!seoPlan) return;
    return applyProductSeo(seoPlan, document);
  }, [seoPlan]);

  function handleVariantChange(key: string, value: string) {
    setSelection((current) => toggleVariantSelection(current, key, value));
    setSelectionHint('');
    setQuantity('1');
    setQuantityError('');
  }

  function blockedAddMessage(): string {
    if (!selectedVariant) return t('detailParts.selectVariant');
    if (!selectedVariant.isActive) return t('detailParts.inactiveVariant');
    if (product?.businessStatus !== 'ACTIVE') return t('detailParts.discontinued');
    if (selectedVariant.availability === 'OUT_OF_STOCK') return t('detailParts.variantOut');
    if (selectedVariant.availability === 'STOCK_NOT_CONFIRMED') return t('detailParts.variantUnconfirmed');
    return t('detailParts.variantUnavailable');
  }

  async function addToCart(trigger: HTMLButtonElement): Promise<boolean> {
    if (!selectedVariant || !canAddToCart) {
      const message = blockedAddMessage();
      setSelectionHint(message);
      toast.warning(t('detailParts.cartAddError'), message);
      return false;
    }
    if (!/^[1-9]\d*$/.test(quantity)) {
      setQuantityError(t('detailParts.quantityPositive'));
      return false;
    }
    try {
      if (BigInt(quantity) > 9_223_372_036_854_775_807n) {
        setQuantityError(t('detailParts.quantityLimit'));
        return false;
      }
    } catch {
      setQuantityError(t('detailParts.quantityPositive'));
      return false;
    }
    setQuantityError('');
    setAddPending(true);
    try {
      const outcome = await cart.addItem(selectedVariant.id, quantity, trigger);
      return outcome.ok;
    } finally {
      setAddPending(false);
    }
  }

  async function buyNow(trigger: HTMLButtonElement) {
    const added = await addToCart(trigger);
    if (added) navigate('/checkout');
  }

  function stepAddQuantity(direction: -1 | 1) {
    if (!/^[1-9]\d*$/.test(quantity)) {
      setQuantityError(t('detailParts.quantityPositive'));
      return;
    }
    const next = BigInt(quantity) + BigInt(direction);
    if (next < 1n || next > 9_223_372_036_854_775_807n) return;
    setQuantity(next.toString());
    setQuantityError('');
  }

  return (
    <div className="mx-auto max-w-screen-xl px-4 pb-40 pt-7 sm:px-6 sm:pb-12 lg:px-8 lg:pt-9">
      <nav
        aria-label={t('detailParts.breadcrumb')}
        className="flex flex-wrap items-center gap-2 text-sm text-secondary-text"
      >
        <Link
          to="/"
          className="inline-flex min-h-11 items-center underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t('detailParts.home')}
        </Link>
        <span aria-hidden="true">/</span>
        <Link
          to="/products"
          className="inline-flex min-h-11 items-center underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t('detailParts.products')}
        </Link>
        {product && (
          <>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="max-w-full truncate font-medium text-ink">
              {product.name}
            </span>
          </>
        )}
      </nav>
      {loading ? (
        <div className="mt-6">
          <CatalogLoading>{t('detailParts.productLoading')}</CatalogLoading>
        </div>
      ) : error ? (
        <div className="mt-6">
          <CatalogError message={error} onRetry={() => setReload((value) => value + 1)} />
        </div>
      ) : !product || product.isArchived === true ? (
        <div className="mt-6 rounded-md border border-border bg-surface p-6" role="status">
          {t('detailParts.productNotFound')}
        </div>
      ) : (
        <>
          <article className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(20rem,0.9fr)] lg:gap-12">
            <ProductGallery
              images={galleryImages}
              activeIndex={activeImageIndex}
              onSelect={setProductImageIndex}
              productName={product.name}
              variantLabel={selectedVariant?.sku}
            />

            <section className="min-w-0 self-start border-t border-line-accent pt-5 lg:border-t-0 lg:pt-1">
              <p className="text-sm font-medium text-walnut">{product.productCode}</p>
              <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">
                {product.name}
              </h1>
              <div className="mt-4 flex items-center gap-2">
                <FavoriteButton productId={product.id} productName={product.name} />
                <ShareButton productName={product.name} />
              </div>
              {product.businessStatus === 'DISCONTINUED' && (
                <p className="mt-4 inline-flex rounded-sm bg-status-inactive px-3 py-2 text-sm font-semibold text-status-inactive-ink">
                  {t('detailParts.discontinuedBadge')}
                </p>
              )}
              <p className="mt-5 text-3xl font-semibold tracking-tight text-forest" aria-live="polite">
                {selectedVariant ? (
                  formatVnd(selectedVariant.priceVnd)
                ) : (
                  <>
                    {product.hasPriceRange && (
                      <span className="text-base font-normal text-secondary-text">{t('product.from')} </span>
                    )}
                    {formatVnd(product.startingPriceVnd)}
                  </>
                )}
              </p>
              {visibleVariants.length > 0 ? (
                <VariantSelector groups={groups} selection={selection} onChange={handleVariantChange} />
              ) : (
                <p className="mt-7 border-t border-line pt-5 text-sm text-secondary-text" role="status">
                  {t('detailParts.noVariants')}
                </p>
              )}

              {visibleVariants.length > 0 && (
                <p
                  className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-secondary-text"
                  role="status"
                  aria-live="polite"
                >
                  {hasCompleteSelection && selectedVariant ? (
                    <>
                      <span className="font-medium text-ink">
                        SKU: <span className="font-normal">{selectedVariant.sku}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={`size-2 shrink-0 rounded-full ${
                            selectedVariant.availability === 'AVAILABLE'
                              ? 'bg-forest'
                              : selectedVariant.availability === 'OUT_OF_STOCK'
                                ? 'bg-error'
                                : selectedVariant.availability === 'STOCK_NOT_CONFIRMED'
                                  ? 'bg-warning-text'
                                  : 'bg-line-accent'
                          }`}
                        />
                        {variantAvailabilityLabel(selectedVariant.availability)}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        {hasCompleteSelection
                          ? t('detailParts.combinationMissing')
                          : t('detailParts.selectionRequired')}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-line-accent" />
                        {t('detailParts.unknownAvailability')}
                      </span>
                    </>
                  )}
                </p>
              )}

              {canShowPurchase && (
                <div className="mt-6 grid gap-3 border-t border-line pt-5">
                  <div className="grid max-w-64 gap-1.5">
                    <label htmlFor="product-cart-quantity" className="text-sm font-medium text-ink">
                      {t('detailParts.quantityLabel')}
                    </label>
                    <QuantityStepper
                      incrementDisabled={incrementDisabled}
                      id="product-cart-quantity"
                      value={quantity}
                      disabled={!canAddToCart}
                      invalid={Boolean(quantityError)}
                      describedBy={quantityError ? 'product-cart-quantity-error' : undefined}
                      onChange={(value) => {
                        setQuantity(value);
                        setQuantityError('');
                      }}
                      onStep={stepAddQuantity}
                    />
                    {quantityError && (
                      <p id="product-cart-quantity-error" className="text-sm text-error-text">
                        {quantityError}
                      </p>
                    )}
                  </div>
                  {selectionHint && (
                    <FormMessage
                      variant="warning"
                      title={t('detailParts.cartAddError')}
                      message={selectionHint}
                    />
                  )}
                  <Button
                    type="button"
                    className="w-full sm:w-fit"
                    disabled={addPending || cart.status !== 'ready' || !cart.cart}
                    onClick={(event) => void addToCart(event.currentTarget)}
                  >
                    {addPending
                      ? t('detailParts.addingToCart')
                      : cart.status === 'loading'
                        ? t('detailParts.cartLoading')
                        : t('detailParts.addToCart')}
                  </Button>
                  {cart.error && (
                    <FormMessage
                      title={t('detailParts.cartErrorTitle')}
                      message={addStockMessage ?? cart.error}
                      action={
                        <Button type="button" variant="outline" onClick={() => void cart.reload()}>
                          {t('detailParts.cartReload')}
                        </Button>
                      }
                    />
                  )}
                </div>
              )}
            </section>
          </article>

          <ProductDetailsSection product={product} />
          <ReviewsSection
            slug={slug}
            productId={product.id}
            productName={product.name}
            productImage={reviewProductImage}
            summary={reviewSummary}
            isCustomer={isCustomer}
            isGuest={isGuest}
            onSummaryChange={setReviewSummary}
          />
          <ProductRelationsSection product={product} />

          {(isGuest || isCustomer) && (
            <MobilePurchaseBar
              incrementDisabled={incrementDisabled}
              productName={product.name}
              priceLabel={priceLabel}
              availabilityLabel={
                selectedVariant
                  ? variantAvailabilityLabel(selectedVariant.availability)
                  : t('detailParts.availabilityMissing')
              }
              quantity={quantity}
              quantityError={quantityError}
              onQuantityChange={(value) => {
                setQuantity(value);
                setQuantityError('');
              }}
              onStep={stepAddQuantity}
              selectionHint={selectionHint}
              addPending={addPending}
              cartReady={cart.status === 'ready' && Boolean(cart.cart)}
              canBuy={canAddToCart}
              isGuest={isGuest}
              isCustomer={isCustomer}
              onAdd={addToCart}
              onBuyNow={buyNow}
            />
          )}
        </>
      )}
    </div>
  );
}
