import { Heart, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { AuthApiError } from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormMessage from '../components/FormMessage';
import LoginRequiredDialog from '../components/LoginRequiredDialog';
import { Button } from '../components/ui/button';
import { useWishlist } from '../customer-products/WishlistProvider';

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
  const [loginOpen, setLoginOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const fallbackRef = useRef<HTMLDivElement>(null);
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
            title="Đăng nhập để lưu sản phẩm"
            aria-haspopup="dialog"
            aria-expanded={loginOpen}
            onClick={() => setLoginOpen(true)}
          >
            <Heart aria-hidden="true" className="size-5" />
            {!iconOnly && <span>Yêu thích</span>}
          </Button>
          <LoginRequiredDialog
            open={loginOpen}
            title="Cần đăng nhập để lưu yêu thích"
            description={`Đăng nhập để lưu “${productName}” vào danh sách yêu thích.`}
            impact="Sau khi đăng nhập, bạn quay lại sản phẩm và bấm yêu thích lại. Chưa có mục nào được lưu trước đó."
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
