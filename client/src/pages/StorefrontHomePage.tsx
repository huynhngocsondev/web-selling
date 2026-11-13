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
    <div className="mx-auto max-w-screen-xl px-4 pb-12 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pt-10">
      <section aria-labelledby="storefront-heading" className="grid overflow-hidden border border-line bg-forest text-primary-foreground md:min-h-[30rem] md:grid-cols-[minmax(18rem,0.84fr)_minmax(0,1.16fr)]">
        <div className="relative z-10 flex flex-col items-start justify-center px-6 py-10 sm:px-10 sm:py-12 lg:px-14">
          <p className="text-sm font-medium text-walnut-light">Nội thất cho nhịp sống thường ngày</p>
          <h1 id="storefront-heading" className="mt-4 max-w-xl text-3xl font-semibold leading-tight tracking-tight text-surface sm:text-4xl lg:text-[2.75rem]">
            Tìm món đồ hợp với không gian sống
          </h1>
          <p className="mt-4 max-w-lg text-base leading-7 text-surface/85">
            Khám phá danh mục và sản phẩm đang có trong cửa hàng.
          </p>
          <Link to="/products" className="mt-7 inline-flex min-h-12 items-center gap-3 rounded-sm bg-surface px-5 text-sm font-semibold text-forest transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-surface motion-reduce:transition-none">
            Khám phá sản phẩm
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
        <div
          id="storefront-hero-image"
          role="region"
          aria-label="Không gian nội thất"
          aria-roledescription="trình chiếu"
          className="relative min-h-64 overflow-hidden bg-art-surface sm:min-h-80 md:min-h-0"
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
          <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5">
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
      </section>

      {loading ? (
        <section aria-labelledby="storefront-products-heading" className="mt-12">
          <h2 id="storefront-products-heading" className="text-2xl font-semibold tracking-tight text-ink">Sản phẩm</h2>
          <CatalogLoading>Đang tải sản phẩm cửa hàng…</CatalogLoading>
        </section>
      ) : error ? (
        <div className="mt-10"><CatalogError message={error} onRetry={() => setReload((value) => value + 1)} /></div>
      ) : (
        <>
          <section aria-labelledby="storefront-categories" className="mt-12">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="text-sm font-medium text-walnut">Chọn theo không gian</p>
                <h2 id="storefront-categories" className="mt-1 text-2xl font-semibold tracking-tight text-ink">Danh mục nội thất</h2>
              </div>
              <Link to="/products" className="inline-flex min-h-11 items-center text-sm font-medium text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Tất cả sản phẩm</Link>
            </div>

            {!categories.length ? (
              <div className="mt-5"><CatalogEmpty>Hiện chưa có danh mục để hiển thị.</CatalogEmpty></div>
            ) : (
              <ul className="mt-2 grid gap-x-8 lg:grid-cols-2">
                {categories.map((category) => (
                  <li key={category.id} className="border-b border-line py-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <h3 className="text-lg font-semibold text-ink">
                        <Link to={`/products?categoryId=${encodeURIComponent(category.id)}`} className="rounded-sm underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                          {category.name}
                        </Link>
                      </h3>
                      {category.children.length > 0 && (
                        <Link to={`/products?categoryId=${encodeURIComponent(category.id)}`} className="text-sm font-medium text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Xem danh mục</Link>
                      )}
                    </div>
                    {category.children.length > 0 ? (
                      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-l border-line-accent pl-4">
                        {category.children.map((child) => (
                          <li key={child.id}>
                            <Link to={`/products?categoryId=${encodeURIComponent(child.id)}`} className="inline-flex min-h-10 items-center text-sm text-secondary-text underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                              {child.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-secondary-text">Xem các sản phẩm thuộc danh mục này.</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="storefront-products-heading" className="mt-14">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
              <div>
                <p className="text-sm font-medium text-walnut">Từ cửa hàng</p>
                <h2 id="storefront-products-heading" className="mt-1 text-2xl font-semibold tracking-tight text-ink">Sản phẩm</h2>
              </div>
              <Link to="/products" className="inline-flex min-h-11 items-center text-sm font-medium text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Xem tất cả sản phẩm</Link>
            </div>

            {!products?.items.length ? (
              <div className="mt-5"><CatalogEmpty>Hiện chưa có sản phẩm phù hợp để hiển thị.</CatalogEmpty></div>
            ) : (
              <ul className="mt-6 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                {products.items.slice(0, 6).map((product) => <ProductCard key={product.id} product={product} />)}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
