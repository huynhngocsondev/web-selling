import { Heart, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AuthApiError } from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormMessage from '../components/FormMessage';
import LoginRequiredDialog from '../components/LoginRequiredDialog';
import { Button } from '../components/ui/button';
import { useToast } from '../components/ToastProvider';
import { useWishlist } from '../customer-products/WishlistProvider';

export default function FavoriteButton({
  productId,
  productName,
  disabled = false,
  onChanged,
  iconOnly = false,
}: {
  productId: string;
  productName: string;
  disabled?: boolean;
  onChanged?: () => void;
  iconOnly?: boolean;
}) {
  const { t } = useTranslation('catalog');
  const { status: authStatus, user } = useAuth();
  const wishlist = useWishlist();
  const toast = useToast();
  const location = useLocation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [loginOpen, setLoginOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const fallbackRef = useRef<HTMLDivElement>(null);
  const { ensureProduct, releaseProduct } = wishlist;
  useEffect(() => {
    if (authStatus !== 'signed-in' || user?.role !== 'CUSTOMER') return;
    ensureProduct(productId);
    return () => releaseProduct(productId);
  }, [authStatus, user?.id, user?.role, productId, ensureProduct, releaseProduct]);

  if (authStatus === 'signed-in' && user?.role !== 'CUSTOMER') return null;

  const isSaved = wishlist.productIds.has(productId);
  const isChecking = wishlist.isChecking(productId);
  const loginReturn = `${location.pathname}${location.search}${location.hash}`;
  const label =
    authStatus === 'signed-in'
      ? t(isSaved ? 'detailParts.favoriteRemoveLabel' : 'detailParts.favoriteAddLabel', { name: productName })
      : t('detailParts.favoriteLoginLabel', { name: productName });
  const iconClassName = iconOnly
    ? 'size-11 rounded-full border-line bg-surface shadow-none hover:border-forest hover:bg-surface-muted [@media(min-width:64rem)_and_(pointer:fine)]:size-10'
    : 'min-h-11 gap-2 px-3';

  async function activate() {
    if (authStatus !== 'signed-in' || user?.role !== 'CUSTOMER') return;
    setPending(true);
    setError('');
    try {
      await wishlist.toggle(productId, isSaved);
      toast.success(t(isSaved ? 'product.favoriteRemoved' : 'detailParts.favoriteSaved'), productName);
      onChanged?.();
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : t('detailParts.favoriteUpdateFallback'));
    } finally {
      setPending(false);
    }
  }

  return (
    <div ref={fallbackRef} className="grid justify-items-start gap-1">
      {authStatus === 'signed-out' ? (
        <>
          <Button
            ref={triggerRef}
            type="button"
            variant="outline"
            size={iconOnly ? 'icon' : 'default'}
            className={iconClassName}
            aria-label={label}
            title={t('detailParts.favoriteLoginTitle')}
            aria-haspopup="dialog"
            aria-expanded={loginOpen}
            onClick={() => setLoginOpen(true)}
          >
            <Heart aria-hidden="true" className="size-5" />
            {!iconOnly && <span>{t('detailParts.favorite')}</span>}
          </Button>
          <LoginRequiredDialog
            open={loginOpen}
            title={t('detailParts.favoriteDialogTitle')}
            description={t('detailParts.favoriteDialogDescription', { name: productName })}
            impact={t('detailParts.favoriteDialogImpact')}
            returnTo={loginReturn}
            triggerRef={triggerRef}
            fallbackFocusRef={fallbackRef}
            onOpenChange={setLoginOpen}
          />
        </>
      ) : (
        <Button
          type="button"
          variant={isSaved ? 'secondary' : 'outline'}
          size={iconOnly ? 'icon' : 'sm'}
          className={iconClassName}
          aria-label={
            pending || isChecking ? t('detailParts.favoriteUpdatingAria', { name: productName }) : label
          }
          title={
            pending || isChecking
              ? t('detailParts.favoriteUpdating')
              : isSaved
                ? t('detailParts.favoriteRemove')
                : t('detailParts.favoriteAdd')
          }
          aria-pressed={authStatus === 'signed-in' ? isSaved : undefined}
          aria-busy={pending || isChecking}
          disabled={
            disabled || authStatus !== 'signed-in' || pending || isChecking || wishlist.status === 'error'
          }
          onClick={() => void activate()}
        >
          {pending || isChecking ? (
            <LoaderCircle aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" />
          ) : (
            <Heart
              aria-hidden="true"
              className={`size-5 motion-safe:transition-[fill,transform] motion-safe:duration-200 ${isSaved ? 'scale-105 fill-current' : 'fill-transparent'}`}
            />
          )}
          {!iconOnly && (
            <span>
              {pending
                ? t('detailParts.saving')
                : isChecking
                  ? t('detailParts.loading')
                  : isSaved
                    ? t('detailParts.favoriteSaved')
                    : t('detailParts.favorite')}
            </span>
          )}
        </Button>
      )}
      {authStatus === 'signed-in' && wishlist.status === 'error' && (
        <span className="text-xs text-error-text">
          {wishlist.error}{' '}
          <button type="button" className="underline" onClick={() => void wishlist.refresh()}>
            {t('detailParts.favoriteReload')}
          </button>
        </span>
      )}
      {error && <FormMessage title={t('detailParts.favoriteError')} message={error} />}
    </div>
  );
}
