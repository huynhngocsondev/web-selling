import { useEffect, useState, type RefObject } from 'react';
import { ArrowUp } from 'lucide-react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/ui/button';

export default function BackToTopButton({
  focusTarget,
}: {
  focusTarget: RefObject<HTMLAnchorElement | null>;
}) {
  const { t } = useTranslation('layout');
  const { pathname } = useLocation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const update = () => setVisible(window.scrollY > 320);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  if (!visible) return null;

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={t('storefront.backToTop')}
      title={t('storefront.backToTop')}
      className={`fixed right-4 z-20 size-11 rounded-full border-forest bg-surface text-forest shadow-popover sm:bottom-6 sm:right-6 ${pathname.startsWith('/products/') ? 'bottom-[calc(10rem+env(safe-area-inset-bottom))]' : 'bottom-[max(1rem,env(safe-area-inset-bottom))]'}`}
      onClick={() => {
        focusTarget.current?.focus({ preventScroll: true });
        window.scrollTo({
          top: 0,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        });
      }}
    >
      <ArrowUp aria-hidden="true" className="size-5" />
    </Button>
  );
}
