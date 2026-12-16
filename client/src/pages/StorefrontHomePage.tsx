import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  AuthApiError,
  getCatalogCategories,
  getCatalogProducts,
  type CatalogCategory,
  type CatalogProductSummary,
} from '../api';
import { CatalogEmpty, CatalogError, CatalogLoading } from '../catalog/CatalogStates';
import { Button } from '../components/ui/button';
import ProductCard from '../catalog/ProductCard';
import { clampCarouselPage } from '../catalog/product-carousel';

const heroSlides = [
  { src: '/home-dining-room.webp', altKey: 'home.heroAlt1' },
  { src: '/home-living-room.webp', altKey: 'home.heroAlt2' },
  { src: '/home-bedroom.webp', altKey: 'home.heroAlt3' },
] as const;
const HOME_CATEGORY_LIMIT = 6;
const PRODUCTS_PER_PAGE = 8;

export default function StorefrontHomePage() {
  const { t } = useTranslation(['catalog', 'common']);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [products, setProducts] = useState<CatalogProductSummary[]>([]);
  const [productPage, setProductPage] = useState(0);
  const productPageCount = Math.ceil(products.length / PRODUCTS_PER_PAGE);
  const firstProductIndex = productPage * PRODUCTS_PER_PAGE;
  const productsTitle = t('catalog:home.productsTitle');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [activeSlide, setActiveSlide] = useState(0);
  const [rotationKey, setRotationKey] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => setReducedMotion(preference.matches);
    preference.addEventListener('change', updatePreference);
    return () => preference.removeEventListener('change', updatePreference);
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setActiveSlide((current) => (current + 1) % heroSlides.length);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeSlide, reducedMotion, rotationKey]);

  const showSlide = (index: number) => {
    setActiveSlide(index);
    setRotationKey((key) => key + 1);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    async function loadShowcase() {
      const [nextCategories, firstPage] = await Promise.all([
        getCatalogCategories(),
        getCatalogProducts({ page: 1 }),
      ]);
      const categoryOrder = nextCategories.flatMap((root) =>
        [root, ...root.children].map((category) => category.id),
      );
      const categoryIds = new Set(categoryOrder);
      const representatives = new Map<string, CatalogProductSummary>();
      let result = firstPage;
      for (let page = 1; active; page += 1) {
        for (const product of result.items) {
          if (categoryIds.has(product.categoryId) && !representatives.has(product.categoryId)) {
            representatives.set(product.categoryId, product);
          }
        }
        if (result.page !== page || page >= result.totalPages || representatives.size === categoryIds.size) {
          break;
        }
        result = await getCatalogProducts({ page: page + 1 });
      }
      if (!active) return;
      setCategories(nextCategories);
      setProductPage(0);
      setProducts(
        categoryOrder.flatMap((id) => {
          const product = representatives.get(id);
          return product ? [product] : [];
        }),
      );
    }

    void loadShowcase()
      .catch((reason: unknown) => {
        if (!active) return;
        setCategories([]);
        setProducts([]);
        setError(reason instanceof AuthApiError ? reason.message : t('common:status.loadError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t, reload]);

  return (
    <div className="mx-auto max-w-screen-xl px-4 pb-12 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8">
      <section
        aria-labelledby="storefront-heading"
        className="relative isolate flex min-h-[32rem] items-end overflow-hidden bg-art-shade text-art-ink sm:min-h-[36rem] lg:min-h-[34rem]"
      >
        <div
          id="storefront-hero-image"
          role="region"
          aria-label={t('catalog:home.heroLabel')}
          aria-roledescription={t('catalog:home.slideRole')}
          className="absolute inset-0 bg-art-surface"
        >
          {heroSlides.map((slide, index) => (
            <img
              key={slide.src}
              src={slide.src}
              alt={index === activeSlide ? t(`catalog:${slide.altKey}`) : ''}
              aria-hidden={index !== activeSlide}
              data-hero-slide={index}
              data-active={index === activeSlide}
              className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700 motion-reduce:transition-none ${index === activeSlide ? 'opacity-100' : 'opacity-0'}`}
            />
          ))}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-linear-to-t from-art-shade/95 via-art-shade/60 to-transparent md:bg-linear-to-r md:from-art-shade/95 md:via-art-shade/65 md:to-transparent"
          />
          <div className="absolute bottom-4 right-4 z-20 flex items-center gap-0.5 sm:bottom-6 sm:right-6">
            {heroSlides.map((slide, index) => (
              <Button
                key={slide.src}
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('catalog:home.showSlide', { number: index + 1 })}
                aria-current={index === activeSlide ? 'true' : undefined}
                onClick={() => showSlide(index)}
                className="rounded-full border-transparent bg-transparent text-art-ink hover:border-transparent hover:bg-transparent active:bg-transparent"
              >
                <span aria-hidden="true" data-active={index === activeSlide} className="hero-slide-indicator">
                  {index === activeSlide && !reducedMotion && (
                    <span key={rotationKey} className="hero-slide-progress" />
                  )}
                </span>
              </Button>
            ))}
          </div>
        </div>
        <div className="relative z-10 w-full px-6 pb-20 pt-40 sm:px-10 sm:pb-24 md:max-w-[42rem] md:py-16 lg:px-14">
          <p className="text-sm font-medium text-walnut-light">{t('catalog:home.kicker')}</p>
          <h1
            id="storefront-heading"
            className="mt-4 max-w-xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl lg:text-[3.5rem]"
            style={{ textShadow: 'var(--text-shadow-on-art)' }}
          >
            {t('catalog:home.title')}
          </h1>
          <p className="mt-5 max-w-md text-base leading-7 text-art-ink">{t('catalog:home.description')}</p>
          <Link
            to="/products"
            className="mt-8 inline-flex min-h-12 items-center gap-3 rounded-sm border border-art-ink bg-art-ink px-5 text-sm font-semibold text-art-shade transition-colors hover:bg-art-button-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-art-ink motion-reduce:transition-none"
          >
            {t('catalog:home.explore')}
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </section>

      {loading ? (
        <section aria-labelledby="storefront-products-heading" className="mt-16">
          <h2 id="storefront-products-heading" className="text-3xl font-semibold tracking-tight text-ink">
            {productsTitle}
          </h2>
          <CatalogLoading>{t('catalog:home.loading')}</CatalogLoading>
        </section>
      ) : error ? (
        <div className="mt-10">
          <CatalogError message={error} onRetry={() => setReload((value) => value + 1)} />
        </div>
      ) : (
        <>
          <section aria-labelledby="storefront-products-heading" className="mt-16 sm:mt-20">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
              <div>
                <p className="text-sm font-medium text-walnut">{t('catalog:home.productsKicker')}</p>
                <h2
                  id="storefront-products-heading"
                  className="mt-2 text-3xl font-semibold tracking-tight text-ink"
                >
                  {productsTitle}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Link
                  to="/products"
                  className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {t('catalog:home.viewAllProducts')} <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
                {productPageCount > 1 && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={t('catalog:detailParts.carouselPreviousAria', { title: productsTitle })}
                      aria-controls="storefront-product-cards"
                      title={t('catalog:detailParts.carouselPrevious')}
                      aria-disabled={productPage === 0}
                      className="aria-disabled:opacity-50"
                      onClick={() => setProductPage((page) => clampCarouselPage(page - 1, productPageCount))}
                    >
                      <ChevronLeft aria-hidden="true" />
                    </Button>
                    <span aria-hidden="true" className="text-sm tabular-nums text-secondary-text">
                      {productPage + 1}/{productPageCount}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={t('catalog:detailParts.carouselNextAria', { title: productsTitle })}
                      aria-controls="storefront-product-cards"
                      title={t('catalog:detailParts.carouselNext')}
                      aria-disabled={productPage === productPageCount - 1}
                      className="aria-disabled:opacity-50"
                      onClick={() => setProductPage((page) => clampCarouselPage(page + 1, productPageCount))}
                    >
                      <ChevronRight aria-hidden="true" />
                    </Button>
                    <p role="status" className="sr-only">
                      {t('catalog:detailParts.carouselPage', {
                        title: productsTitle,
                        page: productPage + 1,
                        total: productPageCount,
                      })}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {!products.length ? (
              <div className="mt-5">
                <CatalogEmpty>{t('catalog:home.emptyProducts')}</CatalogEmpty>
              </div>
            ) : (
              <ul id="storefront-product-cards" className="product-card-grid mt-7">
                {products.slice(firstProductIndex, firstProductIndex + PRODUCTS_PER_PAGE).map((product) => (
                  <ProductCard key={product.id} product={product} categories={categories} />
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="storefront-categories" className="mt-20 sm:mt-24">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
              <div>
                <p className="text-sm font-medium text-walnut">{t('catalog:home.categoriesKicker')}</p>
                <h2
                  id="storefront-categories"
                  className="mt-2 text-3xl font-semibold tracking-tight text-ink"
                >
                  {t('catalog:home.categoriesTitle')}
                </h2>
              </div>
              <Link
                to="/products"
                className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {t('catalog:home.viewAllCategories')} <ArrowUpRight aria-hidden="true" className="size-4" />
              </Link>
            </div>

            {!categories.length ? (
              <div className="mt-5">
                <CatalogEmpty>{t('catalog:home.emptyCategories')}</CatalogEmpty>
              </div>
            ) : (
              <ul className="mt-4 grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
                {categories.slice(0, HOME_CATEGORY_LIMIT).map((category) => (
                  <li key={category.id} className="min-w-0 border-b border-line">
                    <h3 className="text-lg font-semibold text-ink">
                      <Link
                        to={`/products?categoryId=${encodeURIComponent(category.id)}`}
                        className="flex min-h-20 items-center justify-between gap-3 rounded-sm text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {category.name}
                        <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
                      </Link>
                    </h3>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
