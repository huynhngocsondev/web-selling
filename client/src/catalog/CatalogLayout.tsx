import { Link, NavLink } from 'react-router';
import { useAuth } from '../auth/AuthProvider';

export default function CatalogLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex min-h-16 max-w-screen-2xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/products" className="text-lg font-semibold tracking-tight text-forest focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">Nội thất</Link>
          <nav aria-label="Điều hướng cửa hàng" className="flex items-center gap-3 text-sm sm:gap-6">
            <NavLink to="/products" className={({ isActive }) => `min-h-11 content-center rounded-sm px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActive ? 'font-semibold text-forest' : 'text-secondary-text hover:text-foreground'}`}>
              Sản phẩm
            </NavLink>
            {user?.role === 'ADMIN' && (
              <NavLink to="/admin/catalog/products" className={({ isActive }) => `min-h-11 content-center rounded-sm px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActive ? 'font-semibold text-forest' : 'text-secondary-text hover:text-foreground'}`}>
                Quản lý
              </NavLink>
            )}
            <Link to="/" className="min-h-11 content-center rounded-sm px-2 text-secondary-text hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              Tài khoản
            </Link>
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="mt-16 border-t border-border bg-surface">
        <div className="mx-auto max-w-screen-2xl px-4 py-6 text-sm text-secondary-text sm:px-6 lg:px-8">Thông tin sản phẩm và giá được cập nhật theo từng biến thể.</div>
      </footer>
    </div>
  );
}
