import { ShoppingBag } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/ui/button';
import { useCart } from './CartProvider';

function cartCount(items: Array<{ quantity: string }> | undefined): string {
  if (!items?.length) return '';
  const count = items.reduce((total, item) => total + BigInt(item.quantity), 0n);
  return count > 99n ? '99+' : count.toString();
}

export default function CartHeaderLink() {
  const { status: authStatus, user } = useAuth();
  const { cart, drawerOpen, openCartDrawer } = useCart();
  if (authStatus === 'signed-in' && user?.role !== 'CUSTOMER') return null;
  const count = cartCount(cart?.items);

  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={count ? `Giỏ hàng ${count} sản phẩm` : 'Giỏ hàng'}
      title="Giỏ hàng"
      aria-haspopup="dialog"
      aria-expanded={drawerOpen}
      onClick={(event) => openCartDrawer(event.currentTarget)}
      className="relative min-h-11 min-w-11 gap-2 px-2 text-sm text-secondary-text hover:text-forest sm:min-w-0"
    >
      <ShoppingBag aria-hidden="true" className="size-5" />
      <span className="hidden sm:inline">Giỏ hàng</span>
      {' '}
      {count && <span aria-hidden="true" className="min-w-5 rounded-full bg-primary px-1.5 text-center text-xs font-semibold leading-5 text-primary-foreground">{count}</span>}
    </Button>
  );
}
