import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  Fragment,
  type ReactNode,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CatalogEmpty } from './CatalogStates';
import {
  chunkForCarousel,
  clampCarouselPage,
  pageSizeForWidth,
  prefersReducedMotion,
} from './product-carousel';

interface ProductCarouselProps<T> {
  title: string;
  description: string;
  labelId: string;
  items: readonly T[];
  emptyMessage: string;
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
}

/**
 * Shared page-based carousel for product strips. Each page is a full-width grid,
 * so card dimensions stay identical to the previous static grid and Next/Previous
 * always move one complete group of cards.
 */
export default function ProductCarousel<T>({
  title,
  description,
  labelId,
  items,
  emptyMessage,
  getKey,
  renderItem,
}: ProductCarouselProps<T>) {
  const { t } = useTranslation('catalog');
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef(0);
  const [page, setPage] = useState(0);
  const [width, setWidth] = useState(() => typeof window === 'undefined' ? 1280 : window.innerWidth);
  const viewportId = `${useId()}-viewport`;

  const pageSize = pageSizeForWidth(width);
  const pages = useMemo(() => chunkForCarousel(items, pageSize), [items, pageSize]);
  const pageCount = pages.length;

  const setActivePage = useCallback((next: number) => {
    pageRef.current = next;
    setPage(next);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => setWidth(window.innerWidth);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const clamped = clampCarouselPage(pageRef.current, pageCount);
    if (clamped !== pageRef.current) setActivePage(clamped);
    viewport.scrollTo({ left: clamped * viewport.clientWidth, behavior: 'auto' });

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      viewport.scrollTo({ left: pageRef.current * viewport.clientWidth, behavior: 'auto' });
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [pageCount, pageSize, setActivePage]);

  const syncPageFromScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport || viewport.clientWidth === 0) return;
    const nearest = clampCarouselPage(Math.round(viewport.scrollLeft / viewport.clientWidth), pageCount);
    if (nearest !== pageRef.current) setActivePage(nearest);
  }, [pageCount, setActivePage]);

  const goToPage = useCallback((target: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const next = clampCarouselPage(target, pageCount);
    if (next === pageRef.current) return;
    setActivePage(next);
    viewport.scrollTo({
      left: next * viewport.clientWidth,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [pageCount, setActivePage]);

  return (
    <section aria-labelledby={labelId} className="mt-12 border-t border-line-accent pt-8">
      <div className="min-w-0">
        <h2 id={labelId} className="text-xl font-semibold tracking-tight text-ink">{title}</h2>
        <p className="mt-1 text-sm text-secondary-text">{description}</p>
      </div>

      {pageCount === 0 ? (
        <div className="mt-5"><CatalogEmpty>{emptyMessage}</CatalogEmpty></div>
      ) : (
        <div className="group relative mt-5">
          <div
            ref={viewportRef}
            id={viewportId}
            role="region"
             aria-label={t('detailParts.carouselRegion', { title })}
            tabIndex={0}
            onScroll={syncPageFromScroll}
            className="product-carousel-viewport flex snap-x snap-mandatory overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {pages.map((pageItems, index) => (
              <div key={index} className="w-full flex-none snap-start">
                <ul
                  className="grid gap-4"
                  style={{ gridTemplateColumns: `repeat(${pageSize}, minmax(0, 1fr))` }}
                >
                  {pageItems.map((item) => <Fragment key={getKey(item)}>{renderItem(item)}</Fragment>)}
                </ul>
              </div>
            ))}
          </div>

          {pageCount > 1 && page > 0 && (
            <button
              type="button"
               aria-label={t('detailParts.carouselPreviousAria', { title })}
              aria-controls={viewportId}
               title={t('detailParts.carouselPrevious')}
              onClick={() => goToPage(pageRef.current - 1)}
              className="absolute left-2 top-1/2 z-20 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white shadow-lg backdrop-blur-sm transition-all duration-150 hover:bg-black/65 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-95 lg:opacity-0 lg:pointer-events-none lg:group-hover:opacity-100 lg:group-hover:pointer-events-auto lg:focus-within:opacity-100 lg:focus-within:pointer-events-auto"
            >
              <ChevronLeft aria-hidden="true" className="size-6" />
            </button>
          )}

          {pageCount > 1 && page < pageCount - 1 && (
            <button
              type="button"
               aria-label={t('detailParts.carouselNextAria', { title })}
              aria-controls={viewportId}
               title={t('detailParts.carouselNext')}
              onClick={() => goToPage(pageRef.current + 1)}
              className="absolute right-2 top-1/2 z-20 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white shadow-lg backdrop-blur-sm transition-all duration-150 hover:bg-black/65 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-95 lg:opacity-0 lg:pointer-events-none lg:group-hover:opacity-100 lg:group-hover:pointer-events-auto lg:focus-within:opacity-100 lg:focus-within:pointer-events-auto"
            >
              <ChevronRight aria-hidden="true" className="size-6" />
            </button>
          )}
        </div>
      )}
      {pageCount > 1 && (
        <p role="status" aria-live="polite" className="sr-only">
           {t('detailParts.carouselPage', { title, page: page + 1, total: pageCount })}
        </p>
      )}
    </section>
  );
}
