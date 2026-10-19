import { Link, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import LoginRoute from './auth/LoginRoute';
import RegisterRoute from './auth/RegisterRoute';
import AccountPage from './pages/AccountPage';
import AdminAccountsPage from './pages/AdminAccountsPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import StorefrontHomePage from './pages/StorefrontHomePage';
import AuthLayout from './components/AuthLayout';
import AdminLayout from './layouts/AdminLayout';
import StorefrontLayout from './layouts/StorefrontLayout';
import RequireAuth from './routes/RequireAuth';
import RequireGuest from './routes/RequireGuest';
import RequireRole from './routes/RequireRole';
import RequireStorefront from './routes/RequireStorefront';
import CustomerCatalogPage from './catalog/CustomerCatalogPage';
import ProductDetailPage from './catalog/ProductDetailPage';
import AdminCatalogGate from './catalog/admin/AdminCatalogGate';
import CategoryManagementPage from './catalog/admin/CategoryManagementPage';
import ProductEditorPage from './catalog/admin/ProductEditorPage';
import ProductManagementPage from './catalog/admin/ProductManagementPage';

function NotFoundPage() {
  return (
    <section className="mx-auto max-w-screen-2xl px-4 py-16 sm:px-6 lg:px-8" aria-labelledby="not-found-heading">
      <p className="text-sm font-medium text-walnut">Trang không tồn tại</p>
      <h1 id="not-found-heading" className="mt-2 text-3xl font-semibold tracking-tight text-ink">Không tìm thấy trang bạn cần</h1>
      <p className="mt-3 max-w-xl text-sm leading-6 text-secondary-text">Đường dẫn có thể đã thay đổi. Bạn có thể quay lại cửa hàng để tiếp tục xem sản phẩm.</p>
      <Link to="/" className="mt-6 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Về cửa hàng</Link>
    </section>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<RequireStorefront />}>
          <Route element={<StorefrontLayout />}>
            <Route index element={<StorefrontHomePage />} />
            <Route path="products" element={<CustomerCatalogPage />} />
            <Route path="products/:slug" element={<ProductDetailPage />} />
            <Route element={<RequireAuth />}>
              <Route path="account" element={<AccountPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>

        <Route element={<RequireGuest />}>
          <Route element={<AuthLayout />}>
            <Route path="login" element={<LoginRoute />} />
            <Route path="register" element={<RegisterRoute />} />
          </Route>
        </Route>

        <Route path="admin" element={<RequireAuth />}>
          <Route element={<RequireRole roles={['ADMIN']} />}>
            <Route element={<AdminLayout />}>
              <Route index element={<AdminDashboardPage />} />
              <Route path="accounts" element={<AdminAccountsPage />} />
              <Route path="catalog" element={<AdminCatalogGate />}>
                <Route index element={<Navigate to="/admin/catalog/products" replace />} />
                <Route path="categories" element={<CategoryManagementPage />} />
                <Route path="products" element={<ProductManagementPage />} />
                <Route path="products/new" element={<ProductEditorPage />} />
                <Route path="products/:productId" element={<ProductEditorPage />} />
              </Route>
            </Route>
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  );
}
