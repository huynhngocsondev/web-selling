import { useEffect } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AuthProvider } from './auth/AuthProvider';
import { ToastProvider } from './components/ToastProvider';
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
import StaffInventoryLayout from './layouts/StaffInventoryLayout';
import InventoryBalancePage from './inventory/InventoryBalancePage';
import InventoryMovementPage from './inventory/InventoryMovementPage';
import InventoryOpeningPage from './inventory/InventoryOpeningPage';
import InventoryReceiptListPage from './inventory/InventoryReceiptListPage';
import InventoryReceiptEditorPage from './inventory/InventoryReceiptEditorPage';
import InventoryCostPage from './inventory/InventoryCostPage';
import InventoryInTransitPage from './inventory/InventoryInTransitPage';
import BusinessReportPage from './reports/BusinessReportPage';
import InventoryIssueListPage from './inventory/InventoryIssueListPage';
import InventoryIssueEditorPage from './inventory/InventoryIssueEditorPage';
import InventoryAdjustmentPage from './inventory/InventoryAdjustmentPage';
import ReturnHandlingPage from './inventory/ReturnHandlingPage';
import RequireCartAccess from './cart/RequireCartAccess';
import CartPage from './cart/CartPage';
import CheckoutPage from './checkout/CheckoutPage';
import AdminShippingPage from './shipping/AdminShippingPage';
import AdminVouchersPage from './admin/AdminVouchersPage';
import OrderListPage from './orders/OrderListPage';
import OrderDetailPage from './orders/OrderDetailPage';
import AdminOrderListPage from './orders/AdminOrderListPage';
import AdminOrderDetailPage from './orders/AdminOrderDetailPage';
import AdminPaymentsPage from './payments/AdminPaymentsPage';
import AdminRefundsPage from './payments/AdminRefundsPage';
import AdminReturnsPage from './payments/AdminReturnsPage';
import AdminUnlinkedRefundObligationPage from './payments/AdminUnlinkedRefundObligationPage';
import AdminReviewModerationPage from './catalog/admin/AdminReviewModerationPage';

function LegacyAdminRefundListRoute() {
  const location = useLocation();
  const next = new URLSearchParams(location.search);
  for (const field of ['q', 'status', 'from', 'to', 'page', 'limit']) {
    const oldValue = next.get(`returns_${field}`);
    if (oldValue && !next.has(`refunds_${field}`)) next.set(`refunds_${field}`, oldValue);
    next.delete(`returns_${field}`);
  }
  next.delete('tab');
  return <Navigate to={`/admin/refunds${next.size ? `?${next.toString()}` : ''}`} replace />;
}
import LocalPaymentSimulatorPage from './payments/LocalPaymentSimulatorPage';
import VnpayReturnPage from './payments/VnpayReturnPage';
import WishlistPage from './pages/WishlistPage';
import RecentlyViewedPage from './pages/RecentlyViewedPage';

function NotFoundPage() {
  const { t } = useTranslation(['layout', 'common']);
  return (
    <section
      className="mx-auto max-w-screen-2xl px-4 py-16 sm:px-6 lg:px-8"
      aria-labelledby="not-found-heading"
    >
      <p className="text-sm font-medium text-walnut">{t('layout:notFound.code')}</p>
      <h1 id="not-found-heading" className="mt-2 text-3xl font-semibold tracking-tight text-ink">
        {t('layout:notFound.title')}
      </h1>
      <p className="mt-3 max-w-xl text-sm leading-6 text-secondary-text">{t('layout:notFound.message')}</p>
      <Link
        to="/"
        className="mt-6 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t('common:actions.backToStore')}
      </Link>
    </section>
  );
}

function PageTitle() {
  const { pathname } = useLocation();
  const { t } = useTranslation('layout');
  useEffect(() => {
    const [, section, detail] = pathname.split('/');
    if (section === 'products' && detail) return;
    const titles = t('titles', { returnObjects: true }) as Record<string, string>;
    const key = section || 'home';
    document.title = Object.hasOwn(titles, key) ? titles[key] + ' | ' + titles.brand : titles.brand;
  }, [pathname, t]);
  return null;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <PageTitle />
        <Routes>
          <Route element={<RequireStorefront />}>
            <Route element={<StorefrontLayout />}>
              <Route index element={<StorefrontHomePage />} />
              <Route path="products" element={<CustomerCatalogPage />} />
              <Route path="products/:slug" element={<ProductDetailPage />} />
              <Route path="recently-viewed" element={<RecentlyViewedPage />} />
              <Route element={<RequireRole roles={['CUSTOMER']} adminRedirectTo="/admin" />}>
                <Route path="wishlist" element={<WishlistPage />} />
              </Route>
              <Route element={<RequireCartAccess />}>
                <Route path="cart" element={<CartPage />} />
              </Route>
              <Route element={<RequireAuth />}>
                <Route path="account" element={<AccountPage />} />
              </Route>
              <Route element={<RequireRole roles={['CUSTOMER']} adminRedirectTo="/admin" />}>
                <Route path="checkout" element={<CheckoutPage />} />
                <Route path="orders" element={<OrderListPage />} />
                <Route path="orders/:orderId" element={<OrderDetailPage />} />
                <Route path="payments/simulator/:orderId" element={<LocalPaymentSimulatorPage />} />
                <Route path="payments/vnpay/return" element={<VnpayReturnPage />} />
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

          <Route path="staff/inventory" element={<RequireAuth />}>
            <Route element={<RequireRole roles={['STAFF']} adminRedirectTo="/admin/inventory" />}>
              <Route element={<StaffInventoryLayout />}>
                <Route index element={<InventoryBalancePage />} />
                <Route path="receipts" element={<InventoryReceiptListPage />} />
                <Route path="receipts/new" element={<InventoryReceiptEditorPage />} />
                <Route path="receipts/:receiptId" element={<InventoryReceiptEditorPage />} />
                <Route path="issues" element={<InventoryIssueListPage />} />
                <Route path="issues/new" element={<InventoryIssueEditorPage />} />
                <Route path="issues/:issueId" element={<InventoryIssueEditorPage />} />
                <Route path="movements" element={<InventoryMovementPage />} />
                <Route path="returns" element={<ReturnHandlingPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="admin" element={<RequireAuth />}>
            <Route element={<RequireRole roles={['ADMIN']} />}>
              <Route element={<AdminLayout />}>
                <Route index element={<AdminDashboardPage />} />
                <Route path="accounts" element={<AdminAccountsPage />} />
                <Route path="reviews" element={<AdminReviewModerationPage />} />
                <Route path="shipping" element={<AdminShippingPage />} />
                <Route path="vouchers" element={<AdminVouchersPage />} />
                <Route path="orders" element={<AdminOrderListPage />} />
                <Route path="orders/:orderId" element={<AdminOrderDetailPage />} />
                <Route path="payments" element={<AdminPaymentsPage />} />
                <Route path="payments/:paymentId" element={<AdminPaymentsPage />} />
                <Route path="refunds" element={<AdminRefundsPage />} />
                <Route path="refunds/returns" element={<LegacyAdminRefundListRoute />} />
                <Route path="refunds/returns/:returnId" element={<AdminReturnsPage />} />
                <Route
                  path="refunds/orphan-obligations/:obligationId"
                  element={<AdminUnlinkedRefundObligationPage />}
                />
                <Route path="refunds/:refundCaseId" element={<AdminRefundsPage />} />
                <Route path="inventory" element={<InventoryBalancePage />} />
                <Route path="inventory/receipts" element={<InventoryReceiptListPage />} />
                <Route path="inventory/receipts/new" element={<InventoryReceiptEditorPage />} />
                <Route path="inventory/receipts/:receiptId" element={<InventoryReceiptEditorPage />} />
                <Route path="inventory/costs" element={<InventoryCostPage />} />
                <Route path="inventory/in-transit" element={<InventoryInTransitPage />} />
                <Route path="reports/business" element={<BusinessReportPage />} />
                <Route path="inventory/issues" element={<InventoryIssueListPage />} />
                <Route path="inventory/issues/new" element={<InventoryIssueEditorPage />} />
                <Route path="inventory/issues/:issueId" element={<InventoryIssueEditorPage />} />
                <Route path="inventory/movements" element={<InventoryMovementPage />} />
                <Route path="inventory/returns" element={<ReturnHandlingPage />} />
                <Route path="inventory/opening" element={<InventoryOpeningPage />} />
                <Route path="inventory/adjustments" element={<InventoryAdjustmentPage />} />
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
    </ToastProvider>
  );
}
