import { ImageOff } from 'lucide-react';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';

export function CatalogLoading({ children = 'Đang tải danh mục…' }: { children?: string }) {
  return <div className="py-12 text-center text-sm text-secondary-text"><LoadingStatus>{children}</LoadingStatus>{children}</div>;
}

export function CatalogError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mx-auto max-w-xl rounded-lg border border-line-error bg-surface-error p-5">
      <FormMessage title="Chưa tải được danh mục" message={message} />
      <button type="button" onClick={onRetry} className="mt-4 min-h-11 rounded-md border border-forest px-4 text-sm font-semibold text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        Tải lại
      </button>
    </div>
  );
}

export function CatalogEmpty({ children }: { children: string }) {
  return <div className="rounded-lg border border-dashed border-line bg-surface p-10 text-center text-sm text-secondary-text">{children}</div>;
}

export function CatalogImage({ src, alt, className = '' }: { src?: string; alt: string; className?: string }) {
  if (!src) {
    return (
      <div role="img" aria-label={alt || 'Chưa có ảnh sản phẩm'} className={`grid aspect-[4/3] place-items-center bg-surface-muted text-secondary-text ${className}`}>
        <span className="flex flex-col items-center gap-2 text-sm"><ImageOff aria-hidden="true" className="size-6" />Chưa có ảnh sản phẩm</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={`aspect-[4/3] w-full bg-surface-muted object-cover ${className}`}
      onError={(event) => {
        event.currentTarget.hidden = true;
        const fallback = event.currentTarget.nextElementSibling;
        if (fallback instanceof HTMLElement) fallback.hidden = false;
      }}
    />
  );
}

export function BrokenImageFallback({ alt, className = '' }: { alt: string; className?: string }) {
  return (
    <div hidden role="img" aria-label={`${alt}. Ảnh không tải được.`} className={`grid aspect-[4/3] place-items-center bg-surface-muted text-secondary-text ${className}`}>
      <span className="flex flex-col items-center gap-2 text-sm"><ImageOff aria-hidden="true" className="size-6" />Ảnh không tải được</span>
    </div>
  );
}
