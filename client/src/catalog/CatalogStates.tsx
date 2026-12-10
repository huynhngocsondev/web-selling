import { ImageOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import { cn } from '../lib/utils';

export function CatalogLoading({ children }: { children?: string }) {
  const { t } = useTranslation('catalog');
  const text = children ?? t('states.loading');
  return (
    <div className="py-12 text-center text-sm text-secondary-text">
      <LoadingStatus>{text}</LoadingStatus>
      {text}
    </div>
  );
}

export function CatalogError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation('catalog');
  return (
    <div className="mx-auto max-w-xl rounded-lg border border-line-error bg-surface-error p-5">
      <FormMessage title={t('states.errorTitle')} message={message} />
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 min-h-11 rounded-md border border-forest px-4 text-sm font-semibold text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t('states.retry')}
      </button>
    </div>
  );
}

export function CatalogEmpty({ children }: { children: string }) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-surface p-10 text-center text-sm text-secondary-text">
      {children}
    </div>
  );
}

export function CatalogImage({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const { t } = useTranslation('catalog');
  if (!src) {
    return (
      <div
        role="img"
        aria-label={alt || t('states.noImage')}
        className={`grid aspect-[4/3] place-items-center bg-surface-muted text-secondary-text ${className}`}
      >
        <span className="flex flex-col items-center gap-2 text-sm">
          <ImageOff aria-hidden="true" className="size-6" />
          {t('states.noImage')}
        </span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={cn('aspect-[4/3] w-full bg-surface-muted object-cover', className)}
      onError={(event) => {
        event.currentTarget.hidden = true;
        const fallback = event.currentTarget.nextElementSibling;
        if (fallback instanceof HTMLElement) fallback.hidden = false;
      }}
    />
  );
}

export function BrokenImageFallback({ alt, className = '' }: { alt: string; className?: string }) {
  const { t } = useTranslation('catalog');
  return (
    <div
      hidden
      role="img"
      aria-label={t('states.brokenAlt', { alt })}
      className={`grid aspect-[4/3] place-items-center bg-surface-muted text-secondary-text ${className}`}
    >
      <span className="flex flex-col items-center gap-2 text-sm">
        <ImageOff aria-hidden="true" className="size-6" />
        {t('states.imageUnavailable')}
      </span>
    </div>
  );
}
