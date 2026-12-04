import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Armchair, ChevronDown, Menu, Search, UserPlus, UserRound } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AuthApiError, getCatalogCategories, type CatalogCategory } from '../api';
import { CartProvider } from '../cart/CartProvider';
import { WishlistProvider } from '../customer-products/WishlistProvider';
import { RecentlyViewedSyncProvider } from '../recently-viewed/RecentlyViewedSyncProvider';
import CartHeaderLink from '../cart/CartHeaderLink';
import CartDrawer from '../cart/CartDrawer';
import useListFilterDraft from '../lib/useListFilterDraft';
import { createLoginRedirect, createRegisterRedirect } from '../routes/safeReturnTo';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/ui/dialog';

function DesktopCategoryMenu({
  categories,
  categoryId,
  categoryTarget,
}: {
  categories: CatalogCategory[];
  categoryId: string;
  categoryTarget: (id: string) => string;
}) {
  if (!categories.length) return null;
  return (
    <li>
      <details className="group relative">
        <summary
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              const details = event.currentTarget.closest('details');
              if (details) details.open = false;
              event.currentTarget.focus();
            }
          }}
          className={`flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-sm px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden ${categoryId ? 'font-semibold text-forest' : 'text-secondary-text hover:text-ink'}`}
        >
          <span>Danh mục</span>
          <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="absolute left-0 top-full z-40 mt-1 max-h-[min(70vh,36rem)] w-[min(56rem,calc(100vw-14rem))] overflow-y-auto border border-line bg-surface p-5 shadow-popover lg:p-6">
          <ul className="grid gap-x-7 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((category) => (
              <li key={category.id} className="min-w-0">
                <NavLink to={categoryTarget(category.id)} onClick={(event) => { const details = event.currentTarget.closest('details'); if (details) details.open = false; }} aria-current={categoryId === category.id ? 'page' : undefined} className="inline-flex min-h-11 items-center text-sm font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  {category.name}
                </NavLink>
                {category.children.length > 0 && (
                  <ul className="grid gap-1 border-l border-line-accent pl-3">
                    {category.children.map((child) => (
                      <li key={child.id}>
                        <NavLink to={categoryTarget(child.id)} onClick={(event) => { const details = event.currentTarget.closest('details'); if (details) details.open = false; }} aria-current={categoryId === child.id ? 'page' : undefined} className={`flex min-h-10 items-center rounded-sm px-3 text-sm underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${categoryId === child.id ? 'bg-surface-muted font-semibold text-forest' : 'text-secondary-text hover:bg-surface-muted hover:text-ink hover:decoration-forest'}`}>
                          {child.name}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      </details>
    </li>
  );
}

function MobileCategoryItems({
  categories,
  categoryId,
  categoryTarget,
}: {
  categories: CatalogCategory[];
  categoryId: string;
  categoryTarget: (id: string) => string;
}) {
  return categories.map((category) => (
    <li key={category.id}>
      {category.children.length > 0 ? (
        <details className="group border-b border-line/70">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <span>{category.name}</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-secondary-text transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="grid gap-1 pb-2 pl-3">
            <DialogClose asChild>
              <NavLink to={categoryTarget(category.id)} aria-current={categoryId === category.id ? 'page' : undefined} className="flex min-h-11 items-center rounded-sm px-3 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Tất cả {category.name}
              </NavLink>
            </DialogClose>
            <ul className="grid gap-1 border-l border-line-accent pl-2">
              {category.children.map((child) => (
                <li key={child.id}>
                  <DialogClose asChild>
                    <NavLink to={categoryTarget(child.id)} aria-current={categoryId === child.id ? 'page' : undefined} className={`flex min-h-11 items-center rounded-sm px-3 text-sm underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${categoryId === child.id ? 'bg-surface-muted font-semibold text-forest' : 'text-ink hover:bg-surface-muted hover:decoration-forest'}`}>
                      {child.name}
                    </NavLink>
                  </DialogClose>
                </li>
              ))}
            </ul>
          </div>
        </details>
      ) : (
        <DialogClose asChild>
              <NavLink to={categoryTarget(category.id)} aria-current={categoryId === category.id ? 'page' : undefined} className={`flex min-h-11 items-center rounded-sm px-3 text-sm underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${categoryId === category.id ? 'bg-surface-muted font-semibold text-forest' : 'text-ink hover:bg-surface-muted hover:decoration-forest'}`}>
            {category.name}
          </NavLink>
        </DialogClose>
      )}
    </li>
  ));
}

function StorefrontLayoutContent() {
  const { status, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryFromUrl = searchParams.get('q') ?? '';
  const categoryFromUrl = searchParams.get('categoryId') ?? '';
  const [searchDraft, setSearchDraft] = useListFilterDraft({ q: queryFromUrl });
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [categoryError, setCategoryError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const isSignedIn = status === 'signed-in' && Boolean(user);
  const currentPath = `${location.pathname}${location.search}${location.hash}`;
  const accountLabel = isSignedIn ? 'Tài khoản' : 'Đăng nhập';
  const currentAccountPath = isSignedIn ? '/account' : createLoginRedirect(currentPath);
  const currentRegisterPath = createRegisterRedirect(currentPath);
  useEffect(() => {
    let current = true;
    void getCatalogCategories().then((result) => {
      if (!current) return;
      setCategories(result);
      setCategoryError('');
    }).catch((error: unknown) => {
      if (!current) return;
      setCategoryError(error instanceof AuthApiError ? error.message : 'Chưa tải được danh mục.');
      setCategories([]);
    });
    return () => { current = false; };
  }, []);

  const categoryTarget = useCallback((categoryId: string) => {
    const params = new URLSearchParams();
    const query = searchParams.get('q');
    if (query) params.set('q', query);
    params.set('categoryId', categoryId);
    return `/products?${params.toString()}`;
  }, [searchParams]);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = searchDraft.q.trim();
    setSearchDraft({ q: query });
    if (!query) {
      navigate('/products');
      return;
    }
    const params = new URLSearchParams(searchParams);
    params.set('q', query);
    params.delete('page');
    const suffix = params.size ? `?${params.toString()}` : '';
    navigate(`/products${suffix}`);
  };

  const accountLink = isSignedIn ? (
    <Link
      to="/account"
      aria-label="Tài khoản"
      title="Tài khoản"
      aria-current={location.pathname === '/account' ? 'page' : undefined}
      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-sm px-2 text-sm text-secondary-text hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <UserRound aria-hidden="true" className="size-5" />
      <span className="hidden sm:inline">Tài khoản</span>
    </Link>
  ) : (
    <Button asChild variant="brandOutline" className="min-w-11 px-2 sm:px-3">
      <Link to={currentAccountPath} aria-label="Đăng nhập" title="Đăng nhập">
        <UserRound aria-hidden="true" />
        <span className="hidden sm:inline">Đăng nhập</span>
      </Link>
    </Button>
  );

  const registerLink = isSignedIn ? null : (
    <Button asChild className="min-w-11 px-2 sm:px-3">
      <Link to={currentRegisterPath} aria-label="Đăng ký" title="Đăng ký">
        <UserPlus aria-hidden="true" />
        <span className="hidden sm:inline">Đăng ký</span>
      </Link>
    </Button>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex min-h-16 max-w-screen-xl flex-wrap items-center gap-2 px-4 sm:min-h-[72px] sm:gap-4 lg:flex-nowrap lg:px-8">
          <Link to="/" aria-label="Nội thất — trang chủ" title="Trang chủ nội thất" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-sm font-semibold text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <Armchair aria-hidden="true" className="size-6" strokeWidth={1.6} />
            <span className="hidden sm:inline">Nội thất</span>
          </Link>

          <form onSubmit={submitSearch} role="search" className="order-3 mx-auto flex min-w-0 w-full max-w-xl flex-1 basis-full items-center gap-1.5 sm:order-none sm:basis-auto">
            <label htmlFor="storefront-search" className="sr-only">Tìm theo tên, mã sản phẩm hoặc SKU</label>
            <input
              id="storefront-search"
              type="search"
              value={searchDraft.q}
              onChange={(event) => setSearchDraft({ q: event.target.value })}
              placeholder="Tìm sản phẩm"
              maxLength={100}
              className="min-h-11 min-w-0 flex-1 rounded-md border border-input bg-canvas px-3 text-sm text-ink placeholder:text-secondary-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-4"
            />
            <Button type="submit" variant="outline" className="min-h-11 shrink-0 px-3" aria-label="Tìm kiếm sản phẩm">
              <Search aria-hidden="true" />
              <span>Tìm kiếm</span>
            </Button>
          </form>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <CartHeaderLink />
            {accountLink}
            {registerLink}
          </div>

          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11 shrink-0 lg:hidden"
                aria-label="Mở menu cửa hàng"
                title="Mở menu cửa hàng"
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
            <DialogContent className="inset-y-0 left-0 top-0 h-dvh max-h-dvh w-[min(24rem,calc(100vw-1rem))] translate-x-0 translate-y-0 content-start gap-5 overflow-y-auto rounded-none border-y-0 border-l-0 p-5 lg:hidden">
              <DialogHeader className="flex flex-row items-start justify-between gap-3 text-left">
                <div className="grid gap-1.5">
                  <DialogTitle>Điều hướng cửa hàng</DialogTitle>
                  <DialogDescription>Duyệt theo không gian và loại sản phẩm.</DialogDescription>
                </div>
                <DialogClose asChild>
                  <Button type="button" variant="outline" size="icon" className="min-h-11 min-w-11 shrink-0" aria-label="Đóng menu cửa hàng" title="Đóng menu cửa hàng">×</Button>
                </DialogClose>
              </DialogHeader>
              <nav aria-label="Menu cửa hàng trên thiết bị di động" className="grid gap-1 border-y border-border py-3">
                <ul className="grid gap-1">
                  <li>
                    <DialogClose asChild>
                      <NavLink to="/products" aria-current={location.pathname === '/products' && !categoryFromUrl ? 'page' : undefined} className={`flex min-h-11 items-center rounded-sm px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${location.pathname === '/products' && !categoryFromUrl ? 'bg-surface-muted font-semibold text-forest' : 'text-ink hover:bg-surface-muted'}`}>Tất cả sản phẩm</NavLink>
                    </DialogClose>
                  </li>
                  <MobileCategoryItems categories={categories} categoryId={categoryFromUrl} categoryTarget={categoryTarget} />
                </ul>
                {categoryError && <p role="status" className="px-3 py-2 text-sm text-secondary-text">Danh mục chưa tải được; bạn vẫn có thể xem tất cả sản phẩm.</p>}
                <div className="mt-2 border-t border-border pt-2">
                  <DialogClose asChild>
                    <NavLink to={currentAccountPath} aria-current={location.pathname === '/account' ? 'page' : undefined} className="flex min-h-11 items-center rounded-sm px-3 text-sm text-ink hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{accountLabel}</NavLink>
                  </DialogClose>
                  {!isSignedIn && (
                    <DialogClose asChild>
                      <NavLink to={currentRegisterPath} aria-current={location.pathname === '/register' ? 'page' : undefined} className="flex min-h-11 items-center rounded-sm px-3 text-sm font-semibold text-forest hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Đăng ký</NavLink>
                    </DialogClose>
                  )}
                </div>
              </nav>
            </DialogContent>
          </Dialog>
        </div>

        <nav aria-label="Danh mục sản phẩm" className="mx-auto hidden max-w-screen-xl items-center overflow-visible px-4 pb-2 lg:flex lg:px-8">
          <ul className="flex min-w-0 items-center gap-1 overflow-visible">
            <li>
            <NavLink to="/products" end aria-current={location.pathname === '/products' && !categoryFromUrl ? 'page' : undefined} className={`flex min-h-12 shrink-0 items-center rounded-sm px-3 text-sm underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${location.pathname === '/products' && !categoryFromUrl ? 'font-semibold text-forest' : 'text-secondary-text hover:text-ink hover:decoration-forest'}`}>Tất cả sản phẩm</NavLink>
            </li>
            <DesktopCategoryMenu categories={categories} categoryId={categoryFromUrl} categoryTarget={categoryTarget} />
          </ul>
          {categoryError && <span role="status" className="px-2 text-xs text-secondary-text">Danh mục chưa tải được.</span>}
        </nav>
      </header>
      <main><Outlet /></main>
      <footer className="mt-16 border-t border-border bg-surface">
        <div className="mx-auto max-w-screen-xl px-4 py-6 text-sm text-secondary-text sm:px-6 lg:px-8">Thông tin sản phẩm và giá được cập nhật theo từng biến thể.</div>
      </footer>
      <CartDrawer />
    </div>
  );
}

export default function StorefrontLayout() {
  return (
    <WishlistProvider>
      <RecentlyViewedSyncProvider>
        <CartProvider>
          <StorefrontLayoutContent />
        </CartProvider>
      </RecentlyViewedSyncProvider>
    </WishlistProvider>
  );
}
