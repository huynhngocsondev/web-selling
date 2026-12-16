export type AppRole = 'CUSTOMER' | 'STAFF' | 'ADMIN';

const roleLandings: Record<AppRole, string> = {
  ADMIN: '/admin',
  CUSTOMER: '/',
  STAFF: '/account',
};

const storefrontPaths = new Set(['/', '/products', '/account', '/recently-viewed']);
const customerOnlyPaths = new Set(['/checkout', '/orders', '/wishlist', '/payments/vnpay/return']);
const customerSimulatorPath = /^\/payments\/simulator\/[^/]+$/;
const adminPaths = new Set([
  '/admin',
  '/admin/accounts',
  '/admin/catalog/categories',
  '/admin/catalog/products',
  '/admin/catalog/products/new',
  '/admin/inventory',
  '/admin/inventory/returns',
  '/admin/inventory/costs',
  '/admin/inventory/in-transit',
  '/admin/inventory/opening',
  '/admin/inventory/receipts/new',
  '/admin/reports/business',
  '/admin/payments',
  '/admin/refunds',
]);
const adminPaymentDetailPath = /^\/admin\/(?:payments|refunds)\/[^/]+$/;
const adminReturnDetailPath = /^\/admin\/refunds\/returns\/[^/]+$/;
const adminCostDetailPath = /^\/admin\/inventory\/receipts\/[^/]+$/;
const adminOrderDetailPath = /^\/admin\/orders\/[^/]+$/;
const internalOrigin = 'https://webselling.invalid';

export function getRoleLanding(role: AppRole): string {
  return roleLandings[role];
}

function isKnownPath(pathname: string): boolean {
  if (storefrontPaths.has(pathname) || customerOnlyPaths.has(pathname) || adminPaths.has(pathname))
    return true;
  if (pathname === '/recently-viewed') return true;
  if (/^\/products\/[^/]+$/.test(pathname)) return true;
  if (/^\/orders\/[^/]+$/.test(pathname)) return true;
  if (customerSimulatorPath.test(pathname)) return true;
  if (/^\/staff\/inventory(?:\/.*)?$/.test(pathname)) return true;
  return (
    /^\/admin\/catalog\/products\/[^/]+$/.test(pathname) ||
    adminPaymentDetailPath.test(pathname) ||
    adminReturnDetailPath.test(pathname) ||
    adminCostDetailPath.test(pathname) ||
    adminOrderDetailPath.test(pathname)
  );
}

export function canAccessPath(pathname: string, role: AppRole): boolean {
  if (!isKnownPath(pathname)) return false;
  if (pathname === '/recently-viewed') return role === 'CUSTOMER';
  if (
    customerOnlyPaths.has(pathname) ||
    /^\/orders\/[^/]+$/.test(pathname) ||
    customerSimulatorPath.test(pathname)
  )
    return role === 'CUSTOMER';
  if (/^\/staff\/inventory(?:\/.*)?$/.test(pathname)) return role === 'STAFF';
  if (
    adminPaths.has(pathname) ||
    /^\/admin\/catalog\/products\/[^/]+$/.test(pathname) ||
    adminPaymentDetailPath.test(pathname) ||
    adminReturnDetailPath.test(pathname) ||
    adminCostDetailPath.test(pathname) ||
    adminOrderDetailPath.test(pathname)
  )
    return role === 'ADMIN';
  return role !== 'ADMIN';
}

export function getSafeReturnCandidate(candidate: string | null | undefined): string | null {
  if (!candidate || candidate.length > 2048) return null;
  if (!candidate.startsWith('/') || candidate.startsWith('//')) return null;
  if (/\\|[^\u0020-\u007e\u0080-\uffff]/.test(candidate)) return null;
  if (/%(?![0-9a-f]{2})/i.test(candidate)) return null;

  const rawPath = candidate.split(/[?#]/, 1)[0];
  if (/%(?:2f|5c|00)/i.test(rawPath)) return null;

  try {
    const url = new URL(candidate, internalOrigin);
    if (url.origin !== internalOrigin) return null;
    if (url.username || url.password) return null;
    if (url.pathname !== rawPath) return null;
    if (url.pathname === '/login' || url.pathname === '/register') return null;
    if (!isKnownPath(url.pathname)) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function sanitizeReturnTo(candidate: string | null | undefined, role: AppRole): string | null {
  const safeCandidate = getSafeReturnCandidate(candidate);
  if (!safeCandidate) return null;
  const pathname = new URL(safeCandidate, internalOrigin).pathname;
  return canAccessPath(pathname, role) ? safeCandidate : null;
}

export function createLoginRedirect(candidate: string | null | undefined): string {
  const safeCandidate = getSafeReturnCandidate(candidate);
  if (!safeCandidate) return '/login';
  const search = new URLSearchParams({ returnTo: safeCandidate });
  return `/login?${search.toString()}`;
}

export function createRegisterRedirect(candidate: string | null | undefined): string {
  const safeCandidate = getSafeReturnCandidate(candidate);
  if (!safeCandidate) return '/register';
  const search = new URLSearchParams({ returnTo: safeCandidate });
  return `/register?${search.toString()}`;
}
