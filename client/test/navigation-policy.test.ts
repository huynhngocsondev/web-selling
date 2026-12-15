import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adminInventory,
  adminInventoryChildren,
  adminSections,
  isInventoryNavActive,
} from '../src/layouts/admin-navigation.ts';
import {
  canAccessPath,
  createLoginRedirect,
  createRegisterRedirect,
  getRoleLanding,
  getSafeReturnCandidate,
  sanitizeReturnTo,
} from '../src/routes/safeReturnTo.ts';

test('role landing defaults match the owner-confirmed destinations', () => {
  assert.equal(getRoleLanding('ADMIN'), '/admin');
  assert.equal(getRoleLanding('CUSTOMER'), '/');
  assert.equal(getRoleLanding('STAFF'), '/account');
});

test('public storefront routes are allowed to CUSTOMER and STAFF but excluded for ADMIN', () => {
  for (const role of ['CUSTOMER', 'STAFF'] as const) {
    assert.equal(canAccessPath('/', role), true);
    assert.equal(canAccessPath('/products', role), true);
    assert.equal(canAccessPath('/products/sofa-milano', role), true);
  }
  for (const path of ['/', '/products', '/products/sofa-milano']) {
    assert.equal(canAccessPath(path, 'ADMIN'), false, `ADMIN must stay in the Admin workspace at ${path}`);
  }
});

test('the personal account route is only available to CUSTOMER and STAFF', () => {
  for (const role of ['CUSTOMER', 'STAFF'] as const) {
    assert.equal(canAccessPath('/account', role), true);
  }
  assert.equal(
    canAccessPath('/account', 'ADMIN'),
    false,
    'ADMIN account information belongs in AdminLayout.',
  );
});

test('Wishlist login return is CUSTOMER-only and Recently Viewed is a CUSTOMER/guest storefront route', () => {
  assert.equal(getSafeReturnCandidate('/wishlist'), '/wishlist');
  assert.equal(createLoginRedirect('/wishlist'), '/login?returnTo=%2Fwishlist');
  assert.equal(sanitizeReturnTo('/wishlist', 'CUSTOMER'), '/wishlist');
  assert.equal(sanitizeReturnTo('/wishlist', 'STAFF'), null);
  assert.equal(sanitizeReturnTo('/wishlist', 'ADMIN'), null);
  assert.equal(getSafeReturnCandidate('/recently-viewed'), '/recently-viewed');
  assert.equal(sanitizeReturnTo('/recently-viewed', 'CUSTOMER'), '/recently-viewed');
  assert.equal(sanitizeReturnTo('/recently-viewed', 'STAFF'), null);
  assert.equal(sanitizeReturnTo('/recently-viewed', 'ADMIN'), null);
});

test('checkout safe return is CUSTOMER-only and does not redirect STAFF into a disabled purchase flow', () => {
  assert.equal(getSafeReturnCandidate('/checkout'), '/checkout');
  assert.equal(createLoginRedirect('/checkout'), '/login?returnTo=%2Fcheckout');
  assert.equal(sanitizeReturnTo('/checkout', 'CUSTOMER'), '/checkout');
  assert.equal(canAccessPath('/checkout', 'CUSTOMER'), true);
  assert.equal(sanitizeReturnTo('/checkout', 'STAFF'), null);
  assert.equal(canAccessPath('/checkout', 'STAFF'), false);
  assert.equal(sanitizeReturnTo('/checkout', 'ADMIN'), null);
  assert.equal(canAccessPath('/checkout', 'ADMIN'), false);
});

test('customer order history and detail are safe return routes only for CUSTOMER', () => {
  for (const path of ['/orders', '/orders/670000000000000000000001']) {
    assert.equal(getSafeReturnCandidate(path), path);
    assert.equal(sanitizeReturnTo(path, 'CUSTOMER'), path);
    assert.equal(canAccessPath(path, 'CUSTOMER'), true);
    assert.equal(sanitizeReturnTo(path, 'STAFF'), null);
    assert.equal(canAccessPath(path, 'STAFF'), false);
    assert.equal(sanitizeReturnTo(path, 'ADMIN'), null);
    assert.equal(canAccessPath(path, 'ADMIN'), false);
  }
});

test('Staff inventory routes are safe return targets only for STAFF', () => {
  for (const path of [
    '/staff/inventory',
    '/staff/inventory/receipts/receipt-123',
    '/staff/inventory/issues',
  ]) {
    assert.equal(getSafeReturnCandidate(path), path);
    assert.equal(canAccessPath(path, 'STAFF'), true);
    assert.equal(sanitizeReturnTo(path, 'STAFF'), path);
    assert.equal(canAccessPath(path, 'CUSTOMER'), false);
    assert.equal(sanitizeReturnTo(path, 'CUSTOMER'), null);
    assert.equal(canAccessPath(path, 'ADMIN'), false);
    assert.equal(sanitizeReturnTo(path, 'ADMIN'), null);
  }
  assert.equal(getRoleLanding('STAFF'), '/account');
});

test('Admin routes are only allowed for ADMIN', () => {
  const paths = [
    '/admin',
    '/admin/accounts',
    '/admin/catalog/categories',
    '/admin/catalog/products',
    '/admin/catalog/products/new',
    '/admin/catalog/products/product-123',
  ];
  for (const path of paths) {
    assert.equal(canAccessPath(path, 'ADMIN'), true, `ADMIN should access ${path}`);
    assert.equal(canAccessPath(path, 'CUSTOMER'), false, `CUSTOMER must not access ${path}`);
    assert.equal(canAccessPath(path, 'STAFF'), false, `STAFF must not access ${path}`);
  }
});

test('local simulator route is a CUSTOMER-only safe return target', () => {
  const path = '/payments/simulator/670000000000000000000001';
  assert.equal(getSafeReturnCandidate(path), path);
  assert.equal(
    createLoginRedirect(path),
    '/login?returnTo=%2Fpayments%2Fsimulator%2F670000000000000000000001',
  );
  assert.equal(sanitizeReturnTo(path, 'CUSTOMER'), path);
  assert.equal(canAccessPath(path, 'CUSTOMER'), true);
  assert.equal(sanitizeReturnTo(path, 'STAFF'), null);
  assert.equal(canAccessPath(path, 'STAFF'), false);
  assert.equal(sanitizeReturnTo(path, 'ADMIN'), null);
  assert.equal(canAccessPath(path, 'ADMIN'), false);
});

test('payment and refund Admin routes survive guest login return and remain ADMIN-only', () => {
  const paths = [
    '/admin/payments',
    '/admin/payments/670000000000000000000001',
    '/admin/refunds',
    '/admin/refunds/670000000000000000000002',
  ];
  for (const path of paths) {
    assert.equal(getSafeReturnCandidate(path), path);
    assert.equal(createLoginRedirect(path), `/login?returnTo=${encodeURIComponent(path)}`);
    assert.equal(sanitizeReturnTo(path, 'ADMIN'), path);
    assert.equal(sanitizeReturnTo(path, 'CUSTOMER'), null);
    assert.equal(sanitizeReturnTo(path, 'STAFF'), null);
  }
});

test('Feature 012 Admin cost/report routes are safe return targets only for ADMIN', () => {
  const paths = [
    '/admin/inventory/costs',
    '/admin/inventory/in-transit',
    '/admin/inventory/opening',
    '/admin/inventory/receipts/new',
    '/admin/inventory/receipts/receipt-123',
    '/admin/orders/OD-123',
    '/admin/reports/business',
  ];
  for (const path of paths) {
    assert.equal(getSafeReturnCandidate(path), path);
    assert.equal(sanitizeReturnTo(path, 'ADMIN'), path);
    assert.equal(canAccessPath(path, 'ADMIN'), true, `ADMIN should access ${path}`);
    assert.equal(sanitizeReturnTo(path, 'CUSTOMER'), null);
    assert.equal(sanitizeReturnTo(path, 'STAFF'), null);
  }
});

test('ADMIN navigation exposes the enabled COD cost and business report workspaces', () => {
  const paths = adminSections.map((section) => section.to);
  assert.ok(paths.includes('/admin/inventory/costs'), `missing cost link: ${paths.join(',')}`);
  assert.ok(paths.includes('/admin/reports/business'), `missing report link: ${paths.join(',')}`);
});

test('ADMIN inventory keeps its landing and groups exactly the three requested pages', () => {
  assert.equal(adminInventory.to, '/admin/inventory');
  assert.deepEqual(
    adminInventoryChildren.map((item) => item.to),
    ['/admin/inventory/returns', '/admin/inventory/in-transit', '/admin/inventory/costs'],
  );
  for (const item of [adminInventory, ...adminInventoryChildren]) {
    assert.ok(adminSections.includes(item));
    assert.equal(getSafeReturnCandidate(item.to), item.to);
    assert.equal(sanitizeReturnTo(item.to, 'ADMIN'), item.to);
    assert.equal(canAccessPath(item.to, 'ADMIN'), true);
    assert.equal(canAccessPath(item.to, 'STAFF'), false);
    assert.equal(canAccessPath(item.to, 'CUSTOMER'), false);
  }
});

test('inventory navigation is highlighted only while viewing inventory routes', () => {
  for (const path of ['/admin/inventory', '/admin/inventory/returns', '/admin/inventory/costs']) {
    assert.equal(isInventoryNavActive(path), true);
  }
  for (const path of ['/admin', '/admin/shipping', '/admin/reports/business', '/admin/inventory-extra']) {
    assert.equal(isInventoryNavActive(path), false);
  }
});

test('safe return retains query and hash for known permitted internal routes', () => {
  assert.equal(
    sanitizeReturnTo('/products?q=sofa%20xam#results', 'CUSTOMER'),
    '/products?q=sofa%20xam#results',
  );
  assert.equal(
    sanitizeReturnTo('/admin/catalog/products/product-123?tab=variants#sku', 'ADMIN'),
    '/admin/catalog/products/product-123?tab=variants#sku',
  );
});

test('ADMIN return targets are restricted to Admin routes, excluding storefront, account and auth', () => {
  assert.equal(
    sanitizeReturnTo('/admin/catalog/products?businessStatus=ACTIVE#list', 'ADMIN'),
    '/admin/catalog/products?businessStatus=ACTIVE#list',
  );
  for (const target of ['/', '/products', '/products/sofa-milano', '/account', '/login', '/register']) {
    assert.equal(sanitizeReturnTo(target, 'ADMIN'), null, `ADMIN must not return to ${target}`);
  }
});

test('safe return rejects absolute, protocol-relative and backslash paths', () => {
  for (const target of [
    'https://outside.example/path',
    '//outside.example/path',
    '/\\outside.example/path',
    '/admin\\accounts',
  ]) {
    assert.equal(sanitizeReturnTo(target, 'ADMIN'), null, `must reject ${target}`);
  }
});

test('safe return rejects malformed, encoded separator and control-character paths', () => {
  for (const target of [
    '/products/%2f%2fevil',
    '/products/%5cadmin',
    '/products/%ZZ',
    '/products/sofa\u0000milano',
  ]) {
    assert.equal(sanitizeReturnTo(target, 'CUSTOMER'), null, 'must reject malformed internal target');
  }
});

test('safe return rejects unknown and authentication routes to prevent loops', () => {
  for (const target of ['/unknown', '/login', '/register', '/admin/catalog/unknown/extra']) {
    assert.equal(sanitizeReturnTo(target, 'ADMIN'), null, `must reject ${target}`);
  }
});

test('safe return rejects known Admin targets for CUSTOMER and STAFF', () => {
  assert.equal(sanitizeReturnTo('/admin/accounts', 'CUSTOMER'), null);
  assert.equal(sanitizeReturnTo('/admin/catalog/products', 'STAFF'), null);
});

test('a protected Admin path can be captured before role is known and validated after login', () => {
  const candidate = getSafeReturnCandidate('/admin/catalog/products?businessStatus=ACTIVE#list');
  assert.equal(candidate, '/admin/catalog/products?businessStatus=ACTIVE#list');
  assert.equal(sanitizeReturnTo(candidate, 'ADMIN'), candidate);
  assert.equal(sanitizeReturnTo(candidate, 'CUSTOMER'), null);
  assert.equal(
    createLoginRedirect(candidate),
    '/login?returnTo=%2Fadmin%2Fcatalog%2Fproducts%3FbusinessStatus%3DACTIVE%23list',
  );
});

test('login redirect contains only a safe known internal route', () => {
  assert.equal(createLoginRedirect('https://outside.example/path'), '/login');
  assert.equal(createLoginRedirect('/unknown'), '/login');
});

test('register redirect mirrors login safe return without targeting auth routes', () => {
  assert.equal(createRegisterRedirect('/products'), '/register?returnTo=%2Fproducts');
  assert.equal(
    createRegisterRedirect('/products?q=sofa#list'),
    '/register?returnTo=%2Fproducts%3Fq%3Dsofa%23list',
  );
  assert.equal(createRegisterRedirect('/login'), '/register');
  assert.equal(createRegisterRedirect('/register'), '/register');
  assert.equal(createRegisterRedirect('https://outside.example/path'), '/register');
  assert.equal(createRegisterRedirect('/unknown'), '/register');
});

test('empty return target falls back to role landing', () => {
  assert.equal(sanitizeReturnTo('', 'ADMIN'), null);
  assert.equal(sanitizeReturnTo(undefined, 'STAFF'), null);
});
