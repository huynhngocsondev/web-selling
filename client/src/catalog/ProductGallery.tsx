import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { catalogImageSrc, type CatalogImage } from '../api';
import { Dialog, DialogContent, DialogTitle } from '../components/ui/dialog';
import { BrokenImageFallback, CatalogImage as CatalogImageDisplay } from './CatalogStates';

export default function ProductGallery({
  images,
  activeIndex,
  onSelect,
  productName,
  variantLabel,
}: {
  images: CatalogImage[];
  activeIndex: number;
  onSelect: (index: number) => void;
  productName: string;
  variantLabel?: string;
}) {
  const { t } = useTranslation('catalog');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const selected = images[activeIndex] ?? images[0];
  const imageAlt = selected?.altText ?? t('product.missingImageAlt', { name: productName });

  useEffect(() => {
    if (wasOpen.current && !lightboxOpen) {
      const trigger = triggerRef.current;
      window.requestAnimationFrame(() => {
        if (trigger?.isConnected && trigger.getClientRects().length > 0) trigger.focus();
      });
    }
    wasOpen.current = lightboxOpen;
  }, [lightboxOpen]);

  function move(direction: -1 | 1) {
    if (images.length < 2) return;
    onSelect((activeIndex + direction + images.length) % images.length);
  }

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        move(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        move(1);
      } else if (event.key === 'Escape') {
        setLightboxOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  return (
    <section aria-label={t('detailParts.galleryLabel')} className="min-w-0">
      <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
        <CatalogImageDisplay
          key={selected?.url}
          src={selected ? catalogImageSrc(selected.url) : undefined}
          alt={imageAlt}
          className="aspect-[4/3]"
        />
        {selected && (
          <BrokenImageFallback
            key={`fallback-${selected.url}`}
            alt={selected.altText}
            className="absolute inset-0 w-full"
          />
        )}
        {selected && (
          <button
            ref={triggerRef}
            type="button"
            aria-label={t('detailParts.zoomAria', { alt: imageAlt })}
            title={t('detailParts.zoom')}
            aria-haspopup="dialog"
            aria-expanded={lightboxOpen}
            onClick={() => setLightboxOpen(true)}
            className="absolute inset-0 size-full rounded-none border-0 bg-transparent focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring"
          />
        )}
        {selected && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 right-3 grid size-11 place-items-center rounded-full border border-line bg-surface/90 text-forest"
          >
            <Maximize2 className="size-5" />
          </span>
        )}
      </div>

      {images.length > 1 && (
        <div className="mt-4 flex gap-3 overflow-x-auto pb-2" aria-label={t('detailParts.chooseImage')}>
          {images.map((image, index) => (
            <button
              key={`${image.url}-${index}`}
              type="button"
              aria-label={t('detailParts.viewImage', { number: index + 1, alt: image.altText })}
              title={t('detailParts.viewImage', { number: index + 1, alt: image.altText })}
              aria-pressed={activeIndex === index}
              onClick={() => onSelect(index)}
              className={`w-24 shrink-0 overflow-hidden border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${activeIndex === index ? 'border-forest' : 'border-transparent'}`}
            >
              <img
                src={catalogImageSrc(image.url)}
                alt=""
                loading="lazy"
                className="aspect-square w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}

      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent className="w-[min(56rem,calc(100vw-2rem))] max-w-none gap-4 p-4 sm:p-6">
          <DialogTitle className="text-base font-semibold text-ink">
            {variantLabel
              ? t('detailParts.variantImageTitle', { name: variantLabel })
              : t('detailParts.productImageTitle', { name: productName })}
          </DialogTitle>
          {selected && (
            <div className="relative aspect-[4/3] overflow-hidden bg-surface-muted">
              <CatalogImageDisplay
                src={catalogImageSrc(selected.url)}
                alt={imageAlt}
                className="aspect-[4/3]"
              />
              <BrokenImageFallback alt={selected.altText} className="absolute inset-0 w-full" />
            </div>
          )}
          <p className="text-sm text-secondary-text" role="status" aria-live="polite">
            {images.length > 0
              ? t('detailParts.imageCount', { index: activeIndex + 1, total: images.length })
              : t('detailParts.noImages')}
          </p>
          {images.length > 1 && (
            <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
              <button
                type="button"
                aria-label={t('detailParts.previousImage')}
                title={t('detailParts.previousImageTitle')}
                onClick={() => move(-1)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line-hover bg-surface text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <ChevronLeft aria-hidden="true" className="size-5" />
              </button>
              <span className="text-sm text-secondary-text">{t('detailParts.galleryKeys')}</span>
              <button
                type="button"
                aria-label={t('detailParts.nextImage')}
                title={t('detailParts.nextImageTitle')}
                onClick={() => move(1)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line-hover bg-surface text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <ChevronRight aria-hidden="true" className="size-5" />
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
