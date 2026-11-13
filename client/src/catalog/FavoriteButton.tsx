import { Heart, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { AuthApiError } from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { useWishlist } from '../customer-products/WishlistProvider';
import { createLoginRedirect } from '../routes/safeReturnTo';

export default function FavoriteButton({ productId, productName, disabled = false, onChanged, iconOnly = false }: {
  productId: string;
  productName: string;
  disabled?: boolean;
  onChanged?: () => void;
  iconOnly?: boolean;
}) {
  const { status: authStatus, user } = useAuth();
  const wishlist = useWishlist();
  const location = useLocation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (authStatus !== 'signed-in' || user?.role !== 'CUSTOMER') return;
    wishlist.ensureProduct(productId);
    return () => wishlist.releaseProduct(productId);
  }, [authStatus, user?.id, user?.role, productId, wishlist.ensureProduct, wishlist.releaseProduct]);

  if (authStatus === 'signed-in' && user?.role !== 'CUSTOMER') return null;

  const isSaved = wishlist.productIds.has(productId);
  const isChecking = wishlist.isChecking(productId);
  const loginReturn = `${location.pathname}${location.search}${location.hash}`;
  const label = authStatus === 'signed-in'
    ? `${isSaved ? 'Bỏ yêu thích' : 'Thêm yêu thích'}: ${productName}`
    : `Đăng nhập để yêu thích ${productName}`;
  const iconClassName = iconOnly
    ? 'min-h-11 min-w-11 rounded-full border-line bg-surface shadow-popover hover:border-forest hover:bg-surface-muted'
    : 'min-h-11 gap-2 px-3';

  async function activate() {
    if (authStatus !== 'signed-in' || user?.role !== 'CUSTOMER') return;
    setPending(true);
    setError('');
    try {
      await wishlist.toggle(productId, isSaved);
      onChanged?.();
    } catch (reason) {
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa cập nhật được mục yêu thích. Hãy thử lại.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid justify-items-start gap-1">
      {authStatus === 'signed-out' ? (
        <Button asChild variant="outline" size={iconOnly ? 'icon' : 'default'} className={iconClassName}>
          <Link to={createLoginRedirect(loginReturn)} aria-label={label} title="Đăng nhập để lưu sản phẩm">
            <Heart aria-hidden="true" className="size-5" />
            {!iconOnly && <span>Yêu thích</span>}
          </Link>
        </Button>
      ) : (
      <Button
        type="button"
        variant={isSaved ? 'secondary' : 'outline'}
        size={iconOnly ? 'icon' : 'sm'}
        className={iconClassName}
        aria-label={pending || isChecking ? `Đang cập nhật yêu thích: ${productName}` : label}
        title={pending || isChecking ? 'Đang cập nhật yêu thích' : isSaved ? 'Bỏ yêu thích' : 'Thêm yêu thích'}
        aria-pressed={authStatus === 'signed-in' ? isSaved : undefined}
        aria-busy={pending || isChecking}
        disabled={disabled || authStatus !== 'signed-in' || pending || isChecking || wishlist.status === 'error'}
        onClick={() => void activate()}
      >
        {pending || isChecking
          ? <LoaderCircle aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" />
          : <Heart aria-hidden="true" className={isSaved ? 'size-5 fill-current' : 'size-5'} />}
        {!iconOnly && <span>{pending ? 'Đang lưu…' : isChecking ? 'Đang tải…' : isSaved ? 'Đã yêu thích' : 'Yêu thích'}</span>}
      </Button>
      )}
      {authStatus === 'signed-in' && wishlist.status === 'error' && (
        <span className="text-xs text-error-text">{wishlist.error} <button type="button" className="underline" onClick={() => void wishlist.refresh()}>Tải lại</button></span>
      )}
      {error && <FormMessage title="Chưa cập nhật được yêu thích" message={error} />}
    </div>
  );
}
