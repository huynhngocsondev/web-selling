import { useEffect, useId, useState } from 'react';
import { Armchair, ChevronDown, LogOut, Menu } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/ui/button';
import FormMessage from '../components/FormMessage';
import LanguageSwitcher from '../components/LanguageSwitcher';
import ThemeToggle from '../components/ThemeToggle';
import {
  adminInventory,
  adminInventoryChildren,
  adminNavigation,
  isInventoryNavActive,
  type AdminNavItem,
} from './admin-navigation';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/ui/dialog';

function routeBreadcrumbs(pathname: string): Array<{ label: string; to?: string }> {
  if (pathname === '/admin') return [{ label: 'overview' }];
  if (pathname === '/admin/accounts') return [{ label: 'overview', to: '/admin' }, { label: 'accounts' }];
  if (pathname === '/admin/shipping') return [{ label: 'overview', to: '/admin' }, { label: 'shipping' }];
  if (pathname === '/admin/orders') return [{ label: 'overview', to: '/admin' }, { label: 'orders' }];
  if (/^\/admin\/orders\/[^/]+$/.test(pathname))
    return [
      { label: 'overview', to: '/admin' },
      { label: 'orders', to: '/admin/orders' },
      { label: 'orderDetail' },
    ];
  if (pathname === '/admin/payments') return [{ label: 'overview', to: '/admin' }, { label: 'payments' }];
  if (/^\/admin\/payments\/[^/]+$/.test(pathname))
    return [
      { label: 'overview', to: '/admin' },
      { label: 'payments', to: '/admin/payments' },
      { label: 'paymentDetail' },
    ];
  if (pathname === '/admin/refunds') return [{ label: 'overview', to: '/admin' }, { label: 'refunds' }];
  if (/^\/admin\/refunds\/returns\/[^/]+$/.test(pathname))
    return [
      { label: 'overview', to: '/admin' },
      { label: 'refunds', to: '/admin/refunds' },
      { label: 'returnDetail' },
    ];
  if (/^\/admin\/refunds\/orphan-obligations\/[^/]+$/.test(pathname))
    return [
      { label: 'overview', to: '/admin' },
      { label: 'refunds', to: '/admin/refunds' },
      { label: 'orphanObligation' },
    ];
  if (/^\/admin\/refunds\/[^/]+$/.test(pathname))
    return [
      { label: 'overview', to: '/admin' },
      { label: 'refunds', to: '/admin/refunds' },
      { label: 'refundDetail' },
    ];
  if (pathname === '/admin/catalog/categories')
    return [{ label: 'overview', to: '/admin' }, { label: 'categories' }];
  if (pathname === '/admin/catalog/products')
    return [{ label: 'overview', to: '/admin' }, { label: 'products' }];
  if (pathname === '/admin/inventory') return [{ label: 'overview', to: '/admin' }, { label: 'inventory' }];
  if (pathname === '/admin/inventory/costs')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'costs' },
    ];
  if (pathname === '/admin/inventory/in-transit')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'inTransit' },
    ];
  if (pathname === '/admin/reports/business')
    return [{ label: 'overview', to: '/admin' }, { label: 'businessReport' }];
  if (pathname === '/admin/inventory/returns')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'returns' },
    ];
  if (pathname === '/admin/inventory/movements')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'movements' },
    ];
  if (pathname === '/admin/inventory/opening')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'opening' },
    ];
  if (pathname === '/admin/inventory/receipts')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'receipts' },
    ];
  if (pathname === '/admin/inventory/receipts/new')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'receipts', to: '/admin/inventory/receipts' },
      { label: 'create' },
    ];
  if (/^\/admin\/inventory\/receipts\/[^/]+$/.test(pathname))
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'receipts', to: '/admin/inventory/receipts' },
      { label: 'detail' },
    ];
  if (pathname === '/admin/inventory/issues')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'issues' },
    ];
  if (pathname === '/admin/inventory/issues/new')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'issues', to: '/admin/inventory/issues' },
      { label: 'create' },
    ];
  if (/^\/admin\/inventory\/issues\/[^/]+$/.test(pathname))
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'issues', to: '/admin/inventory/issues' },
      { label: 'detail' },
    ];
  if (pathname === '/admin/inventory/adjustments')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'inventory', to: '/admin/inventory' },
      { label: 'adjustments' },
    ];
  if (pathname === '/admin/catalog/products/new')
    return [
      { label: 'overview', to: '/admin' },
      { label: 'products', to: '/admin/catalog/products' },
      { label: 'newProduct' },
    ];
  if (/^\/admin\/catalog\/products\/[^/]+$/.test(pathname))
    return [
      { label: 'overview', to: '/admin' },
      { label: 'products', to: '/admin/catalog/products' },
      { label: 'editProduct' },
    ];
  return [{ label: 'overview', to: '/admin' }, { label: 'adminPage' }];
}

function NavigationItems({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const location = useLocation();
  const { t } = useTranslation('layout');
  const inventoryActive = isInventoryNavActive(location.pathname);
  const [inventoryOpen, setInventoryOpen] = useState(() => isInventoryNavActive(location.pathname));
  const inventoryGroupId = useId();

  useEffect(() => {
    setInventoryOpen(isInventoryNavActive(location.pathname));
  }, [location.pathname]);

  function navLink(item: AdminNavItem, nested = false) {
    const isInventoryParent = item === adminInventory;
    const isCurrent =
      location.pathname === item.to ||
      (item.to === '/admin/catalog/products' && location.pathname.startsWith('/admin/catalog/products/')) ||
      (isInventoryParent &&
        location.pathname.startsWith('/admin/inventory/') &&
        !adminInventoryChildren.some(
          (child) => location.pathname === child.to || location.pathname.startsWith(`${child.to}/`),
        )) ||
      (item.to === '/admin/orders' && location.pathname.startsWith('/admin/orders/')) ||
      (item.to === '/admin/payments' && location.pathname.startsWith('/admin/payments/')) ||
      (item.to === '/admin/refunds' && location.pathname.startsWith('/admin/refunds/'));
    const isHighlighted = isCurrent || (isInventoryParent && inventoryActive);
    const link = (
      <NavLink
        to={item.to}
        end={item.end ?? isInventoryParent}
        aria-current={isCurrent ? 'page' : undefined}
        onClick={() => {
          if (isInventoryParent) setInventoryOpen(true);
          onNavigate?.();
        }}
        className={`flex min-h-11 items-center gap-3 rounded-sm px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${nested ? 'flex-1 pl-8' : isInventoryParent ? 'min-w-0 flex-1' : ''} ${isInventoryParent ? `hover:text-forest ${isHighlighted ? 'font-semibold text-forest' : 'text-ink'}` : isHighlighted ? 'bg-surface-muted font-semibold text-forest' : 'text-ink hover:bg-surface-muted'}`}
      >
        <item.icon aria-hidden="true" className={nested ? 'size-4 shrink-0' : 'size-5 shrink-0'} />
        <span>{t(`admin.nav.${item.labelKey}` as never)}</span>
      </NavLink>
    );
    return mobile ? (
      <DialogClose asChild key={item.to}>
        {link}
      </DialogClose>
    ) : (
      link
    );
  }

  return (
    <nav aria-label={mobile ? t('admin.mobileNavLabel') : t('admin.navLabel')} className="grid gap-1">
      {adminNavigation.map((item) => {
        if (adminInventoryChildren.includes(item)) return null;
        if (item === adminInventory)
          return (
            <div key={item.to} className="grid gap-1">
              <div
                className={`flex items-center rounded-sm ${inventoryActive ? 'bg-surface-muted' : 'hover:bg-surface-muted'}`}
              >
                {navLink(item)}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="min-h-11 min-w-11 shrink-0 rounded-none border-0 bg-transparent text-forest hover:border-transparent hover:bg-transparent active:bg-transparent aria-expanded:border-transparent aria-expanded:bg-transparent"
                  aria-label={t(`admin.nav.${inventoryOpen ? 'collapseInventory' : 'expandInventory'}`)}
                  title={t(`admin.nav.${inventoryOpen ? 'collapseInventory' : 'expandInventory'}`)}
                  aria-expanded={inventoryOpen}
                  aria-controls={inventoryGroupId}
                  onClick={() => setInventoryOpen((open) => !open)}
                >
                  <ChevronDown aria-hidden="true" className={`size-4 ${inventoryOpen ? 'rotate-180' : ''}`} />
                </Button>
              </div>
              <div
                id={inventoryGroupId}
                className={`${inventoryOpen ? 'grid' : 'hidden'} ml-5 gap-1 border-l border-line`}
              >
                {adminInventoryChildren.map((child) => (
                  <div key={child.to}>{navLink(child, true)}</div>
                ))}
              </div>
            </div>
          );
        return <div key={item.to}>{navLink(item)}</div>;
      })}
    </nav>
  );
}

export default function AdminLayout() {
  const { t } = useTranslation(['layout', 'common']);
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const breadcrumbs = routeBreadcrumbs(location.pathname);

  async function signOut() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError('');
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : t('admin.logoutError'));
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="admin-workspace min-h-screen bg-background text-foreground lg:flex">
      {user?.role === 'ADMIN' && (
        <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-surface lg:flex">
          <Link
            to="/admin"
            aria-label={t('admin.homeAria')}
            className="flex min-h-16 items-center gap-3 border-b border-border px-6 font-semibold text-forest focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-ring"
          >
            <Armchair aria-hidden="true" className="size-5" strokeWidth={1.6} />
            <span>{t('common:appName')}</span>
          </Link>
          <p className="px-6 pb-2 pt-6 text-xs font-medium text-secondary-text">{t('admin.area')}</p>
          <div className="px-3">
            <NavigationItems />
          </div>
        </aside>
      )}

      <div className="min-w-0 flex-1">
        <header className="border-b border-border bg-surface">
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              {user?.role === 'ADMIN' && (
                <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
                  <DialogTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="min-h-11 min-w-11 shrink-0 lg:hidden"
                      aria-label={t('admin.openMenu')}
                      title={t('admin.openMenu')}
                      aria-expanded={menuOpen}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setMenuOpen(true);
                        }
                      }}
                    >
                      <Menu aria-hidden="true" />
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="inset-y-0 left-0 top-0 h-dvh max-h-dvh w-[min(22rem,calc(100vw-1rem))] translate-x-0 translate-y-0 gap-5 overflow-y-auto rounded-none border-y-0 border-l-0 p-5 sm:w-80 lg:hidden">
                    <DialogHeader className="flex flex-row items-start justify-between gap-3 text-left">
                      <div className="grid gap-1.5">
                        <DialogTitle>{t('admin.menuTitle')}</DialogTitle>
                        <DialogDescription>{t('admin.menuDescription')}</DialogDescription>
                      </div>
                      <DialogClose asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="min-h-11 min-w-11 shrink-0"
                          aria-label={t('admin.closeMenu')}
                          title={t('admin.closeMenu')}
                        >
                          ×
                        </Button>
                      </DialogClose>
                    </DialogHeader>
                    <NavigationItems mobile onNavigate={() => setMenuOpen(false)} />
                  </DialogContent>
                </Dialog>
              )}
              <div className="min-w-0">
                <nav
                  aria-label={t('admin.breadcrumb')}
                  className="flex min-w-0 flex-wrap items-center gap-2 text-sm"
                >
                  {breadcrumbs.map((item, index) => (
                    <span key={`${item.label}-${index}`} className="flex min-w-0 items-center gap-2">
                      {index > 0 && (
                        <span aria-hidden="true" className="text-line-hover">
                          /
                        </span>
                      )}
                      {item.to ? (
                        <Link
                          to={item.to}
                          className="truncate text-secondary-text underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {t(`admin.crumbs.${item.label}` as never)}
                        </Link>
                      ) : (
                        <span aria-current="page" className="truncate font-semibold text-ink">
                          {t(`admin.crumbs.${item.label}` as never)}
                        </span>
                      )}
                    </span>
                  ))}
                </nav>
                <p className="mt-1 max-w-[38vw] truncate text-xs text-secondary-text sm:max-w-[32rem]">
                  {user ? `${user.displayName} · ${user.email}` : t('admin.adminAreaFallback')}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <LanguageSwitcher compact />
              <ThemeToggle compact />
              <Button
                type="button"
                variant="ghost"
                disabled={loggingOut}
                onClick={() => void signOut()}
                className="min-h-11 shrink-0 gap-2 px-2 text-sm font-medium text-forest hover:bg-surface-muted sm:px-3"
              >
                <LogOut aria-hidden="true" className="size-4" />
                <span>{loggingOut ? t('common:actions.loggingOut') : t('common:actions.logout')}</span>
              </Button>
            </div>
          </div>
          {logoutError && (
            <FormMessage
              title={t('admin.logoutErrorTitle')}
              message={logoutError}
              className="mx-4 my-3 sm:mx-6 lg:mx-8"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void signOut()}
                  disabled={loggingOut}
                  className="min-h-11 shrink-0"
                >
                  {t('common:actions.retry')}
                </Button>
              }
            />
          )}
        </header>

        <main className="min-w-0 px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
          {location.state?.storefrontDenied === true && (
            <FormMessage
              title={t('admin.adminAreaFallback')}
              message={t('admin.storefrontDenied')}
              className="mb-4"
            />
          )}
          <div className="mx-auto w-full max-w-screen-2xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
