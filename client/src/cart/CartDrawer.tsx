import { Link } from 'react-router';
import { ShoppingBag, Trash2, X } from 'lucide-react';
import { Button } from '../components/ui/button';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../components/ui/sheet';
import { BrokenImageFallback, CatalogImage } from '../catalog/CatalogStates';
import { formatVariantAttributes } from '../catalog/variant-attributes';
import { catalogImageSrc } from '../api';
import { useCart } from './CartProvider';

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

export default function CartDrawer() {
  const { status, cart, error, drawerOpen, closeCartDrawer, openCartDrawer, restoreCartFocus, reload, removeItem, lineErrors } = useCart();
  const count = cart?.items.reduce((total, item) => total + BigInt(item.quantity), 0n) ?? 0n;

  const hasItems = status === 'ready' && Boolean(cart?.items.length);
  const isEmpty = status === 'ready' && cart?.items.length === 0;
  const subtotalHasNoPricedLines = Boolean(cart?.excludedUnavailableCount && !cart.items.some((item) => item.unitPriceVnd !== null));

  return (
    <Sheet open={drawerOpen} onOpenChange={(open) => { if (open) openCartDrawer(); else closeCartDrawer(); }}>
      <SheetContent
        aria-describedby="cart-drawer-description"
        className="gap-0 p-0"
        onCloseAutoFocus={(event) => { event.preventDefault(); requestAnimationFrame(restoreCartFocus); }}
      >
        <SheetHeader className="min-h-16">
          <div className="flex items-center gap-2">
            <SheetTitle>Giỏ hàng</SheetTitle>
            {count > 0n && <span className="text-sm text-secondary-text" aria-label={`${count.toString()} sản phẩm`}>({count.toString()})</span>}
            <SheetDescription id="cart-drawer-description" className="sr-only">Sản phẩm đã chọn và tạm tính hiện tại.</SheetDescription>
          </div>
          <SheetClose asChild>
            <Button type="button" variant="outline" size="icon" aria-label="Đóng giỏ hàng" title="Đóng giỏ hàng"><X aria-hidden="true" /></Button>
          </SheetClose>
        </SheetHeader>

        {status === 'loading' && (
          <div className="grid flex-1 place-content-center px-6" role="status" aria-live="polite">
            <LoadingStatus>Đang tải giỏ hàng…</LoadingStatus>
          </div>
        )}

        {status === 'error' && (
          <div className="grid flex-1 content-center gap-4 px-5 sm:px-6">
            <FormMessage title="Chưa tải được giỏ hàng" message={error || 'Kiểm tra kết nối rồi thử lại.'} action={<Button type="button" variant="outline" onClick={() => void reload()}>Thử lại</Button>} />
          </div>
        )}

        {isEmpty && (
          <div className="grid flex-1 content-center justify-items-center gap-4 px-6 text-center">
            <ShoppingBag aria-hidden="true" className="size-12 text-muted-text" strokeWidth={1.4} />
            <p className="max-w-xs text-base text-ink">Không có sản phẩm nào trong giỏ hàng</p>
            <Button asChild><Link to="/products" onClick={closeCartDrawer}>Quay lại cửa hàng</Link></Button>
          </div>
        )}

        {hasItems && cart && (
          <>
            <ul aria-label="Sản phẩm trong giỏ hàng" className="m-0 min-h-0 flex-1 list-none divide-y divide-line overflow-y-auto px-5 py-1 sm:px-6">
              {cart.items.map((item) => {
                const changedPrice = item.unitPriceVnd !== null && item.unitPriceVnd !== item.priceAtAddVnd;
                return (
                  <li key={item.variantId} className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.75rem] gap-3 py-4">
                    <div className="relative size-[4.5rem] overflow-hidden border border-line bg-surface-muted">
                      <CatalogImage src={item.image ? catalogImageSrc(item.image.url) : undefined} alt={item.image?.altText ?? `Chưa có ảnh cho ${item.productName}`} className="size-full object-cover" />
                      {item.image && <BrokenImageFallback alt={item.image.altText} className="absolute inset-0 size-full" />}
                    </div>
                    <div className="min-w-0">
                      <p className="line-clamp-2 text-sm font-semibold leading-5 text-ink">{item.productName}</p>
                      <p className="mt-1 text-xs text-secondary-text">SKU: {item.sku}</p>
                      {Object.values(item.variantAttributes).length > 0 && <p className="mt-1 text-xs text-secondary-text">{formatVariantAttributes(item.variantAttributes, item.variantAttributeLabels)}</p>}
                      <p className="mt-2 text-sm text-ink">{item.quantity} × {item.unitPriceVnd === null ? 'Chưa có giá hiện hành' : formatVnd(item.unitPriceVnd)}</p>
                      {changedPrice && <p className="mt-2 text-xs text-error-text">Giá hiện tại đã thay đổi so với lúc thêm vào giỏ.</p>}
                      {item.statusMessage && <p className="mt-1 text-xs text-error-text">{item.statusMessage}</p>}
                      {lineErrors[item.variantId] && <p className="mt-1 text-xs text-error-text">{lineErrors[item.variantId]}</p>}
                    </div>
                    <Button type="button" variant="outline" size="icon" aria-label={`Xóa ${item.productName} khỏi giỏ hàng`} title={`Xóa ${item.productName} khỏi giỏ hàng`} disabled={status !== 'ready'} onClick={() => void removeItem(item.variantId)}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>

            <footer className="grid shrink-0 gap-4 border-t border-line bg-surface px-5 py-4 sm:px-6">
              {cart.excludedUnavailableCount > 0 && <p className="text-xs leading-5 text-secondary-text">Tạm tính chưa đầy đủ; chưa bao gồm {cart.excludedUnavailableCount} sản phẩm chưa có giá hiện hành.</p>}
              <p className="flex items-center justify-between gap-3 text-sm">
                <span>Tạm tính</span>
                <strong className="text-base text-ink">{subtotalHasNoPricedLines ? 'Chưa đầy đủ' : formatVnd(cart.eligibleSubtotalVnd)}</strong>
              </p>
              <p className="text-xs leading-5 text-secondary-text">Chưa tính giao hàng. Giá và tồn có thể thay đổi; chưa tạo đơn hàng hoặc giữ sản phẩm.</p>
              <SheetClose asChild>
                <Button asChild className="w-full">
                  <Link to="/cart" onClick={closeCartDrawer}>Xem giỏ hàng</Link>
                </Button>
              </SheetClose>
            </footer>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
