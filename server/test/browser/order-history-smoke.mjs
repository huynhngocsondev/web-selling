import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const orderId = '670000000000000000000001';
const customerCookie = 'order-history-browser-test';
let orderAvailable = false;
let cancelled = false;
let delayNextOrderList = false;
let failNextOrderList = false;
const order = {
  id: orderId,
  orderCode: 'TEST_ONLY-ORDER-001',
  status: 'PENDING_PAYMENT',
  version: 0,
  createdAt: '2026-10-30T12:00:00.000Z',
  paymentExpiresAt: '2026-10-30T12:05:00.000Z',
  subtotalVnd: '25000000',
  shippingFeeVnd: '110000',
  totalVnd: '25110000',
  shippingAddress: {
    recipientName: 'TEST_ONLY customer',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY street',
    localityId: '670000000000000000000002',
    localityCode: 'TEST_ONLY-CODE',
    localityName: 'TEST_ONLY locality',
    catalogVersionId: '670000000000000000000003',
  },
  shippingRateSnapshot: {
    localityId: '670000000000000000000002',
    localityCode: 'TEST_ONLY-CODE',
    localityName: 'TEST_ONLY locality',
    catalogVersionId: '670000000000000000000003',
    baseFeeVnd: '100000',
    groupSurchargeVnd: '10000',
    totalShippingFeeVnd: '110000',
    rateRevision: 1,
    groupRevisions: [],
    assignmentRevisions: [],
  },
  items: [
    {
      id: '670000000000000000000004',
      variantId: '670000000000000000000005',
      productName: 'TEST_ONLY chair',
      sku: 'TEST_ONLY-SKU',
      attributes: { material: 'TEST_ONLY' },
      unitPriceVnd: '12500000',
      quantity: '2',
      lineTotalVnd: '25000000',
      shippingGroup: {
        code: 'TEST_ONLY',
        name: 'TEST_ONLY group',
        perUnitSurchargeVnd: '5000',
        quantityCharged: '2',
        surchargeTotalVnd: '10000',
      },
    },
  ],
  statusHistory: [{ status: 'PENDING_PAYMENT', at: '2026-10-30T12:00:00.000Z', actorId: null, reason: null }],
  paymentSummary: null,
  refundSummary: null,
};

const apiStub = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', new URL(applicationUrl).origin);
  response.setHeader('Access-Control-Allow-Credentials', 'true');
  response.setHeader('Vary', 'Origin');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json');
  const customer = request.headers.cookie?.includes(`auth.sid=${customerCookie}`) ?? false;
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (request.method === 'OPTIONS') {
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && pathname === '/__test/orders') {
    orderAvailable = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && pathname === '/__test/orders/delay-next-list') {
    delayNextOrderList = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && pathname === '/__test/orders/fail-next-list') {
    failNextOrderList = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (pathname === '/api/auth/me') {
    response.writeHead(customer ? 200 : 401);
    response.end(
      JSON.stringify(
        customer
          ? {
              user: {
                id: '670000000000000000000006',
                email: 'order-browser@example.test',
                displayName: 'Order test',
                role: 'CUSTOMER',
              },
            }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (pathname === '/api/auth/csrf') {
    response.writeHead(customer ? 200 : 401);
    response.end(
      JSON.stringify(
        customer
          ? { csrfToken: 'checkout-browser-test-csrf-token-0123456789' }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (pathname === '/api/cart') {
    response.writeHead(customer ? 200 : 401);
    response.end(
      JSON.stringify(
        customer
          ? {
              owner: 'CUSTOMER',
              cartId: '670000000000000000000007',
              guestContext: null,
              version: 0,
              items: [],
              eligibleSubtotalVnd: '0',
              excludedUnavailableCount: 0,
            }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (pathname.startsWith('/api/orders')) {
    if (!customer) {
      response.writeHead(401);
      response.end(
        JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }),
      );
      return;
    }
    if (pathname === '/api/orders') {
      if (failNextOrderList) {
        failNextOrderList = false;
        response.writeHead(503);
        response.end(JSON.stringify({ error: { code: 'ORDERS_UNAVAILABLE', message: 'Thử lại sau.' } }));
        return;
      }
      if (delayNextOrderList) {
        delayNextOrderList = false;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      response.writeHead(200);
      response.end(
        JSON.stringify({
          orders: orderAvailable ? [{ ...order, status: cancelled ? 'CANCELLED' : 'PENDING_PAYMENT' }] : [],
          page: 1,
          limit: 10,
          totalItems: orderAvailable ? 1 : 0,
          totalPages: orderAvailable ? 1 : 0,
        }),
      );
      return;
    }
    if (pathname === `/api/orders/${orderId}`) {
      response.writeHead(orderAvailable ? 200 : 404);
      response.end(
        JSON.stringify(
          orderAvailable
            ? { order: { ...order, status: cancelled ? 'CANCELLED' : 'PENDING_PAYMENT' } }
            : { error: { code: 'ORDER_NOT_FOUND', message: 'Không tìm thấy đơn hàng.' } },
        ),
      );
      return;
    }
    if (request.method === 'POST' && pathname === `/api/orders/${orderId}/cancel`) {
      cancelled = true;
      response.writeHead(200);
      response.end(JSON.stringify({ status: 'CANCELLED', reason: 'CUSTOMER_REQUEST', idempotent: false }));
      return;
    }
  }
  response.writeHead(404);
  response.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } }));
});

await new Promise((resolve, reject) => {
  apiStub.once('error', reject);
  apiStub.listen(3001, resolve);
});
const browser = await connectCatalogChrome(applicationUrl, `${applicationUrl}/orders`);

async function assertViewport(width) {
  await browser.setViewport(width, 800);
  const state = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scroll: document.documentElement.scrollWidth, body: document.body.innerText })',
    ),
  );
  assert.equal(state.width, width);
  assert.ok(state.scroll <= width, `Order page overflows at ${width}px: ${JSON.stringify(state)}`);
  return state;
}

try {
  await browser.command('Network.enable');
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/orders`);
  await browser.waitFor('location.pathname === "/login"', 'guest safe return to order history login');
  assert.match(
    await browser.evaluate('location.pathname + location.search'),
    /returnTo=%2Forders|returnTo=\/orders/,
  );

  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: customerCookie,
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.navigate(`${applicationUrl}/orders`);
  await browser.waitFor('document.body.innerText.includes("Chưa có đơn hàng")', 'empty customer order state');
  const emptyDesktop = await assertViewport(1280);
  assert.match(emptyDesktop.body.toLowerCase(), /tính năng đặt hàng/);

  await fetch('http://localhost:3001/__test/orders/delay-next-list', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor('document.body.innerText.includes("Đang tải đơn hàng")', 'loading order-list state');
  await browser.waitFor('document.body.innerText.includes("Chưa có đơn hàng")', 'delayed empty list settles');
  await fetch('http://localhost:3001/__test/orders/fail-next-list', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa tải được đơn hàng")',
    'order-list API error state',
  );
  assert.equal(await browser.evaluate('document.body.innerText.includes("Thử lại")'), true);
  await browser.clickText('button', 'Thử lại');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa có đơn hàng")',
    'order-list retry returns to empty state',
  );

  await fetch('http://localhost:3001/__test/orders', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor('document.body.innerText.includes("TEST_ONLY-ORDER-001")', 'populated order history');
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('a')).some((link) => link.getAttribute('href') === '/orders/${orderId}')`,
    ),
    true,
  );
  await browser.navigate(`${applicationUrl}/orders/${orderId}`);
  await browser.waitFor('document.body.innerText.includes("Địa chỉ giao hàng")', 'order detail snapshot');
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Chưa có dữ liệu thanh toán")'),
    true,
  );
  assert.equal(await browser.evaluate('document.body.innerText.includes("Chưa có dữ liệu hoàn tiền")'), true);
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Đếm ngược") || document.body.innerText.includes("giây còn lại")',
    ),
    false,
    'Client does not present a countdown as deadline authority.',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor('location.pathname === "/orders"', 'browser history back to customer order list');
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/orders/${orderId}`)}`,
    'browser history forward to order detail',
  );
  await assertViewport(768);
  await browser.command('Page.reload');
  await browser.waitFor('document.body.innerText.includes("TEST_ONLY-ORDER-001")', 'direct detail reload');
  await assertViewport(360);

  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Yêu cầu hủy đơn")',
    'eligible cancellation action',
  );
  await browser.clickText('button', 'Yêu cầu hủy đơn');
  await browser.waitFor('document.body.innerText.includes("Yêu cầu hủy đơn?")', 'cancel confirmation');
  await browser.clickText('button', 'Hủy đơn hàng');
  await browser.waitFor(
    'document.body.innerText.includes("Đơn hàng đã hủy") || document.body.innerText.includes("Đã hủy")',
    'cancellation state refresh',
  );
  assert.equal(await browser.evaluate('document.body.innerText.includes("Đã cập nhật đơn hàng")'), true);

  console.log(
    'Order history smoke passed with an isolated API stub: guest return, empty/populated list, direct/reload/history detail, separate payment/refund states, cancel confirmation, and 1280/768/360 widths.',
  );
} finally {
  await browser.close();
  apiStub.closeAllConnections();
  await new Promise((resolve) => apiStub.close(resolve));
}
