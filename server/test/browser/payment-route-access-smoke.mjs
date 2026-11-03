import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const customerCookie = 'TEST_ONLY_PAYMENT_ACCESS_CUSTOMER';
const secondCustomerCookie = 'TEST_ONLY_PAYMENT_ACCESS_OTHER_CUSTOMER';
const adminCookie = 'TEST_ONLY_PAYMENT_ACCESS_ADMIN';
const staffCookie = 'TEST_ONLY_PAYMENT_ACCESS_STAFF';
const orderId = '690000000000000000000001';
let adminSessionRevoked = false;
let customerSessionExpired = false;
const protectedRequests = [];
const customerOrderRequests = [];

const order = {
  id: orderId, orderCode: 'TEST_ONLY-ACCESS-ORDER', status: 'CANCELLED', version: 1,
  createdAt: '2026-11-03T12:00:00.000Z', deadlinePolicyVersion: '008_V1', paymentExpiresAt: null,
  paymentDueAt: '2026-11-03T12:15:00.000Z', verificationEndsAt: '2026-11-03T12:20:00.000Z',
  subtotalVnd: '100', shippingFeeVnd: '0', totalVnd: '100',
  shippingAddress: { recipientName: 'TEST_ONLY customer', phone: '0000000000', streetAddress: 'TEST_ONLY address', localityId: '690000000000000000000002', localityCode: 'TEST_ONLY', localityName: 'TEST_ONLY', catalogVersionId: '690000000000000000000003' },
  shippingRateSnapshot: { localityId: '690000000000000000000002', localityCode: 'TEST_ONLY', localityName: 'TEST_ONLY', catalogVersionId: '690000000000000000000003', baseFeeVnd: '0', groupSurchargeVnd: '0', totalShippingFeeVnd: '0', rateRevision: 0, groupRevisions: [], assignmentRevisions: [] },
  items: [], statusHistory: [{ status: 'CANCELLED', at: '2026-11-03T12:01:00.000Z', actorId: null, reason: 'CUSTOMER_REQUEST' }],
  paymentSummary: { id: '690000000000000000000004', method: 'BANK_TRANSFER', status: 'PENDING', amountDueVnd: '100', verifiedReceivedAmountVnd: '100', deadlinePolicyVersion: '008_V1', paymentDueAt: '2026-11-03T12:15:00.000Z', verificationEndsAt: '2026-11-03T12:20:00.000Z', settlementTiming: null, attempts: [], receipts: [{ id: '690000000000000000000005', amountVnd: '100', currency: 'VND', receivedAt: '2026-11-03T12:15:00.000Z', notificationReceivedAt: '2026-11-03T12:15:01.000Z', verifiedAt: '2026-11-03T12:16:00.000Z', claimState: 'RECONCILIATION', reasonCode: 'RECEIPT_LATE' }], reconciliations: [] },
  refundSummary: { cases: [{ id: '690000000000000000000006', status: 'PENDING_REVIEW', reason: 'PAYMENT_AFTER_CANCELLATION', targetAmountVnd: '100', amountRefundedVnd: '0', remainingAmountVnd: '100', refundedAt: null }], transfers: [] },
};

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const api = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', new URL(applicationUrl).origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const cookie = req.headers.cookie ?? '';
  const customer = cookie.includes(`auth.sid=${customerCookie}`);
  const secondCustomer = cookie.includes(`auth.sid=${secondCustomerCookie}`);
  const staff = cookie.includes(`auth.sid=${staffCookie}`);
  const admin = !adminSessionRevoked && cookie.includes(`auth.sid=${adminCookie}`);
  if (req.url === '/api/auth/me') {
    if (admin) { json(res, 200, { user: { id: 'TEST_ONLY_ADMIN', email: 'admin@example.test', displayName: 'TEST_ONLY admin', role: 'ADMIN' } }); return; }
    if ((customer || secondCustomer) && customerSessionExpired) { json(res, 401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Phiên đã hết hạn.' } }); return; }
    if (customer || secondCustomer) { json(res, 200, { user: { id: secondCustomer ? 'TEST_ONLY_OTHER_CUSTOMER' : 'TEST_ONLY_CUSTOMER', email: secondCustomer ? 'other-customer@example.test' : 'customer@example.test', displayName: 'TEST_ONLY customer', role: 'CUSTOMER' } }); return; }
    if (staff) { json(res, 200, { user: { id: 'TEST_ONLY_STAFF', email: 'staff@example.test', displayName: 'TEST_ONLY staff', role: 'STAFF' } }); return; }
    json(res, 401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } });
    return;
  }
  if (req.url === '/api/auth/csrf') {
    json(res, admin || customer || staff ? 200 : 401, admin || customer || staff
      ? { csrfToken: 'TEST_ONLY_PAYMENT_ACCESS_CSRF_0123456789' }
      : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } });
    return;
  }
  if (req.method === 'POST' && req.url === '/api/auth/logout') {
    if (admin) adminSessionRevoked = true;
    res.writeHead(204); res.end(); return;
  }
  if (req.url === `/api/orders/${orderId}`) {
    customerOrderRequests.push(req.url);
    if (customerSessionExpired && customer) { json(res, 401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Phiên đã hết hạn.' } }); return; }
    if (secondCustomer) { json(res, 404, { error: { code: 'NOT_FOUND', message: 'Không tìm thấy đơn hàng.' } }); return; }
    if (!customer) { json(res, admin ? 403 : 401, { error: { code: admin ? 'FORBIDDEN' : 'AUTHENTICATION_REQUIRED', message: 'Không có quyền.' } }); return; }
    json(res, 200, { order });
    return;
  }
  if (req.url === '/api/orders') {
    if (!customer && !secondCustomer) { json(res, admin ? 403 : 401, { error: { code: admin ? 'FORBIDDEN' : 'AUTHENTICATION_REQUIRED', message: 'Không có quyền.' } }); return; }
    json(res, 200, { orders: [order], page: 1, limit: 10, totalItems: 1, totalPages: 1 });
    return;
  }
  if (req.url.startsWith('/api/admin/payments') || req.url.startsWith('/api/admin/refunds')) {
    protectedRequests.push(req.url);
    if (!admin) { json(res, 403, { error: { code: 'FORBIDDEN', message: 'Không có quyền.' } }); return; }
    json(res, 200, { payments: [], refunds: [], page: 1, limit: 20, totalItems: 0, totalPages: 0 });
    return;
  }
  json(res, 404, { error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } });
});

await new Promise((resolve, reject) => { api.once('error', reject); api.listen(3001, resolve); });
const browser = await connectCatalogChrome(applicationUrl);

try {
  await browser.command('Network.enable');
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/admin/payments`);
  await browser.waitFor('location.pathname === "/login"', 'guest Admin payment route denied');
  const guestAdminLoginUrl = await browser.evaluate('location.pathname + location.search');
  assert.match(guestAdminLoginUrl, /returnTo=%2Fadmin%2Fpayments|returnTo=\/admin\/payments/);
  assert.equal(protectedRequests.length, 0, 'guest must not fetch protected Admin payment DTOs.');
  await browser.command('Network.setCookie', { name: 'auth.sid', value: adminCookie, url: applicationUrl, sameSite: 'Lax' });
  await browser.navigate(`${applicationUrl}${guestAdminLoginUrl}`);
  await browser.waitFor('location.pathname === "/admin/payments"', 'ADMIN login safe return to requested queue');
  await browser.waitFor('document.body.innerText.includes("Thanh toán và đối soát")', 'Admin payment queue after safe return');
  protectedRequests.length = 0;

  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.navigate(`${applicationUrl}/orders/${orderId}`);
  await browser.waitFor('location.pathname === "/login"', 'guest safe login return');
  const safeReturn = await browser.evaluate('location.search');
  assert.match(safeReturn, /returnTo=%2Forders%2F690000000000000000000001|returnTo=\/orders\/690000000000000000000001/);

  await browser.command('Network.setCookie', { name: 'auth.sid', value: customerCookie, url: applicationUrl, sameSite: 'Lax' });
  await browser.navigate(`${applicationUrl}/orders/${orderId}`);
  await browser.waitFor('document.body.innerText.includes("TEST_ONLY-ACCESS-ORDER")', 'CUSTOMER owns order route');
  await browser.clickText('a', 'Đơn hàng của tôi');
  await browser.waitFor('location.pathname === "/orders"', 'CUSTOMER order history route');
  await browser.evaluate('history.back()');
  await browser.waitFor(`location.pathname === "/orders/${orderId}"`, 'browser Back restores owned order detail');
  await browser.evaluate('history.forward()');
  await browser.waitFor('location.pathname === "/orders"', 'browser Forward restores order history');
  for (const width of [1280, 768, 360]) {
    await browser.setViewport(width, 800);
    const layout = JSON.parse(await browser.evaluate('JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth })'));
    assert.equal(layout.width, width);
    assert.ok(layout.scrollWidth <= width, `Customer order route overflows at ${width}px.`);
  }
  await browser.navigate(`${applicationUrl}/admin/payments`);
  await browser.waitFor('document.body.innerText.includes("Bạn không có quyền")', 'CUSTOMER denied payment Admin route');
  assert.equal(protectedRequests.length, 0, 'CUSTOMER must not receive protected payment DTOs.');

  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.command('Network.setCookie', { name: 'auth.sid', value: secondCustomerCookie, url: applicationUrl, sameSite: 'Lax' });
  await browser.navigate(`${applicationUrl}/orders/${orderId}`);
  await browser.waitFor('!document.body.innerText.includes("Đang kiểm tra phiên đăng nhập")', 'second CUSTOMER owner check');
  assert.equal((await browser.evaluate('document.body.innerText')).includes('TEST_ONLY-ACCESS-ORDER'), false,
    'a different CUSTOMER must not see another account\'s order or payment data.');

  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.command('Network.setCookie', { name: 'auth.sid', value: customerCookie, url: applicationUrl, sameSite: 'Lax' });
  customerSessionExpired = false;
  await browser.navigate(`${applicationUrl}/orders/${orderId}`);
  await browser.waitFor('document.body.innerText.includes("TEST_ONLY-ACCESS-ORDER")', 'CUSTOMER session restored before expiry case');
  customerSessionExpired = true;
  await browser.command('Page.reload');
  await browser.waitFor('location.pathname === "/login"', 'expired CUSTOMER session returns to login');
  assert.equal((await browser.evaluate('document.body.innerText')).includes('TEST_ONLY-ACCESS-ORDER'), false);
  customerSessionExpired = false;

  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.command('Network.setCookie', { name: 'auth.sid', value: staffCookie, url: applicationUrl, sameSite: 'Lax' });
  await browser.navigate(`${applicationUrl}/admin/refunds`);
  await browser.waitFor('document.body.innerText.includes("Bạn không có quyền")', 'STAFF denied payment/refund Admin route');
  assert.equal(protectedRequests.length, 0, 'STAFF must not receive protected payment/refund DTOs.');

  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.command('Network.setCookie', { name: 'auth.sid', value: adminCookie, url: applicationUrl, sameSite: 'Lax' });
  await browser.navigate(`${applicationUrl}/admin/refunds`);
  await browser.waitFor('document.body.innerText.includes("Hồ sơ hoàn tiền")', 'ADMIN refund route');
  assert.ok(protectedRequests.length > 0, 'ADMIN must request its protected DTO after authorization.');
  for (const route of ['/admin/payments', '/admin/refunds']) {
    await browser.navigate(`${applicationUrl}${route}`);
    await browser.waitFor(`location.pathname === ${JSON.stringify(route)}`, `ADMIN direct route ${route}`);
    const expectedHeading = route === '/admin/payments' ? 'Thanh toán và đối soát' : 'Hồ sơ hoàn tiền';
    await browser.waitFor(`document.body?.innerText.includes(${JSON.stringify(expectedHeading)})`, `ADMIN page loaded ${route}`);
    for (const width of [360, 768, 1280]) {
      await browser.setViewport(width, 800);
      const layout = JSON.parse(await browser.evaluate('JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, body: document.body.innerText })'));
      assert.equal(layout.width, width);
      assert.ok(layout.scrollWidth <= width, `${route} overflows at ${width}px.`);
      assert.ok(!layout.body.includes('Bạn không có quyền'));
    }
  }
  const authorizedRequestCount = protectedRequests.length;
  await browser.clickText('button', 'Đăng xuất');
  await browser.waitFor('location.pathname === "/login"', 'ADMIN logout returns to login');
  await browser.navigate(`${applicationUrl}/admin/payments`);
  await browser.waitFor('location.pathname === "/login"', 'revoked Admin session cannot reopen payment route');
  assert.equal(protectedRequests.length, authorizedRequestCount, 'revoked ADMIN session must not fetch more payment data.');

  await browser.command('Network.setCookie', { name: 'auth.sid', value: customerCookie, url: applicationUrl, sameSite: 'Lax' });
  await browser.setViewport(360, 800);
  await browser.navigate(`${applicationUrl}/orders/${orderId}`);
  await browser.waitFor('document.body.innerText.includes("TEST_ONLY-ACCESS-ORDER")', 'mobile Customer order route');
  const mobile = JSON.parse(await browser.evaluate('JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth })'));
  assert.equal(mobile.width, 360);
  assert.ok(mobile.scrollWidth <= 360);
  console.log('Payment route-access smoke passed with TEST_ONLY API responses; unauthorized sessions received no payment data.');
} finally {
  await browser.close();
  api.closeAllConnections();
  await new Promise((resolve) => api.close(resolve));
}
