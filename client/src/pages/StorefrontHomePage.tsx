import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowUpRight } from 'lucide-react';
import { AuthApiError, getCatalogCategories, getCatalogProducts, type CatalogCategory, type CatalogPage, type CatalogProductSummary } from '../api';
import { CatalogEmpty, CatalogError, CatalogLoading } from '../catalog/CatalogStates';
import { Button } from '../components/ui/button';
import ProductCard from '../catalog/ProductCard';

const heroSlides = [
  { src: '/home-dining-room.webp', alt: 'Phòng ăn gỗ sáng với bàn ghế và cửa sổ lớn' },
  { src: '/home-living-room.webp', alt: 'Góc làm việc và thư giãn cạnh cửa sổ với bàn gỗ, ghế mây và cây xanh' },
  { src: '/home-bedroom.webp', alt: 'Phòng ngủ sáng với giường màu xanh olive và nội thất gỗ' },
] as const;
const HOME_CATEGORY_LIMIT = 6;

export default function StorefrontHomePage() {
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [products, setProducts] = useState<CatalogPage<CatalogProductSummary> | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [activeSlide, setActiveSlide] = useState(0);
  const [rotationKey, setRotationKey] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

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
    void Promise.all([getCatalogCategories(), getCatalogProducts({ page: 1 })])
      .then(([nextCategories, nextProducts]) => {
        if (!active) return;
        setCategories(nextCategories);
        setProducts(nextProducts);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setCategories([]);
        setProducts(null);
        setError(reason instanceof AuthApiError ? reason.message : 'Chưa kết nối được. Kiểm tra kết nối rồi thử lại.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  return (
    <div className="mx-auto max-w-screen-xl px-4 pb-12 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8">
      <section aria-labelledby="storefront-heading" className="relative isolate flex min-h-[32rem] items-end overflow-hidden bg-forest text-surface sm:min-h-[36rem] lg:min-h-[34rem]">
        <div
          id="storefront-hero-image"
          role="region"
          aria-label="Không gian nội thất"
          aria-roledescription="trình chiếu"
          className="absolute inset-0 bg-art-surface"
        >
          {heroSlides.map((slide, index) => (
            <img
              key={slide.src}
              src={slide.src}
              alt={index === activeSlide ? slide.alt : ''}
              aria-hidden={index !== activeSlide}
              data-hero-slide={index}
              data-active={index === activeSlide}
              className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700 motion-reduce:transition-none ${index === activeSlide ? 'opacity-100' : 'opacity-0'}`}
            />
          ))}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-linear-to-t from-forest/95 via-forest/60 to-transparent md:bg-linear-to-r md:from-forest/95 md:via-forest/65 md:to-transparent" />
          <div className="absolute bottom-4 right-4 z-20 flex items-center gap-0.5 sm:bottom-6 sm:right-6">
            {heroSlides.map((slide, index) => (
              <Button
                key={slide.src}
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Hiển thị ảnh ${index + 1}`}
                aria-current={index === activeSlide ? 'true' : undefined}
                onClick={() => showSlide(index)}
                className="rounded-full border-transparent bg-transparent text-surface hover:border-transparent hover:bg-transparent active:bg-transparent"
              >
                <span
                  aria-hidden="true"
                  data-active={index === activeSlide}
                  className="hero-slide-indicator"
                >
                  {index === activeSlide && !reducedMotion && <span key={rotationKey} className="hero-slide-progress" />}
                </span>
              </Button>
            ))}
          </div>
        </div>
        <div className="relative z-10 w-full px-6 pb-20 pt-40 sm:px-10 sm:pb-24 md:max-w-[42rem] md:py-16 lg:px-14">
          <p className="text-sm font-medium text-walnut-light">Nội thất cho nhịp sống thường ngày</p>
          <h1 id="storefront-heading" className="mt-4 max-w-xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl lg:text-[3.5rem]" style={{ textShadow: 'var(--text-shadow-on-art)' }}>
            Tìm món đồ hợp với không gian sống
          </h1>
          <p className="mt-5 max-w-md text-base leading-7 text-surface">
            Khám phá danh mục và sản phẩm đang có trong cửa hàng.
          </p>
          <Link to="/products" className="mt-8 inline-flex min-h-12 items-center gap-3 rounded-sm border border-surface bg-surface px-5 text-sm font-semibold text-forest transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-surface motion-reduce:transition-none">
            Khám phá sản phẩm
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </section>

      {loading ? (
        <section aria-labelledby="storefront-products-heading" className="mt-16">
          <h2 id="storefront-products-heading" className="text-3xl font-semibold tracking-tight text-ink">Một vài sản phẩm để bắt đầu</h2>
          <CatalogLoading>Đang tải sản phẩm cửa hàng…</CatalogLoading>
        </section>
      ) : error ? (
        <div className="mt-10"><CatalogError message={error} onRetry={() => setReload((value) => value + 1)} /></div>
      ) : (
        <>
          <section aria-labelledby="storefront-products-heading" className="mt-16 sm:mt-20">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
              <div>
                <p className="text-sm font-medium text-walnut">Khám phá cửa hàng</p>
                <h2 id="storefront-products-heading" className="mt-2 text-3xl font-semibold tracking-tight text-ink">Một vài sản phẩm để bắt đầu</h2>
              </div>
              <Link to="/products" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Xem tất cả sản phẩm <ArrowUpRight aria-hidden="true" className="size-4" /></Link>
            </div>

            {!products?.items.length ? (
              <div className="mt-5"><CatalogEmpty>Hiện chưa có sản phẩm phù hợp để hiển thị.</CatalogEmpty></div>
            ) : (
              <ul className="mt-7 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                {products.items.slice(0, 6).map((product) => <ProductCard key={product.id} product={product} />)}
              </ul>
            )}
          </section>

          <section aria-labelledby="storefront-categories" className="mt-20 sm:mt-24">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
              <div>
                <p className="text-sm font-medium text-walnut">Duyệt theo loại sản phẩm</p>
                <h2 id="storefront-categories" className="mt-2 text-3xl font-semibold tracking-tight text-ink">Khám phá danh mục</h2>
              </div>
              <Link to="/products" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Xem toàn bộ danh mục <ArrowUpRight aria-hidden="true" className="size-4" /></Link>
            </div>

            {!categories.length ? (
              <div className="mt-5"><CatalogEmpty>Hiện chưa có danh mục để hiển thị.</CatalogEmpty></div>
            ) : (
              <ul className="mt-4 grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
                {categories.slice(0, HOME_CATEGORY_LIMIT).map((category) => (
                  <li key={category.id} className="min-w-0 border-b border-line">
                    <h3 className="text-lg font-semibold text-ink">
                      <Link to={`/products?categoryId=${encodeURIComponent(category.id)}`} className="flex min-h-20 items-center justify-between gap-3 rounded-sm text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                        {category.name}<ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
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
