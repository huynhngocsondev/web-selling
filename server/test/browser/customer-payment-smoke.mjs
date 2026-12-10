import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const orderId = '680000000000000000000001';
const customerCookie = 'TEST_ONLY_PAYMENT_CUSTOMER_SESSION';
const createdAt = new Date(Date.now() - 60_000);
const paymentDueAt = new Date(createdAt.getTime() + 15 * 60_000);
const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60_000);
let cancelled = false;
let sessionExpired = false;
let cancellationRequests = 0;

const orderDto = () => ({
  id: orderId,
  orderCode: 'TEST_ONLY-ORDER-001',
  status: cancelled ? 'CANCELLED' : 'PENDING_PAYMENT',
  version: cancelled ? 1 : 0,
  createdAt: createdAt.toISOString(),
  deadlinePolicyVersion: '008_V1',
  paymentExpiresAt: null,
  paymentDueAt: paymentDueAt.toISOString(),
  verificationEndsAt: verificationEndsAt.toISOString(),
  subtotalVnd: '100',
  shippingFeeVnd: '0',
  totalVnd: '100',
  shippingAddress: {
    recipientName: 'TEST_ONLY customer',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY address',
    localityId: '680000000000000000000002',
    localityCode: 'TEST_ONLY',
    localityName: 'TEST_ONLY',
    catalogVersionId: '680000000000000000000003',
  },
  shippingRateSnapshot: {
    localityId: '680000000000000000000002',
    localityCode: 'TEST_ONLY',
    localityName: 'TEST_ONLY',
    catalogVersionId: '680000000000000000000003',
    baseFeeVnd: '0',
    groupSurchargeVnd: '0',
    totalShippingFeeVnd: '0',
    rateRevision: 0,
    groupRevisions: [],
    assignmentRevisions: [],
  },
  items: [],
  statusHistory: cancelled
    ? [
        { status: 'PENDING_PAYMENT', at: createdAt.toISOString(), actorId: null, reason: null },
        {
          status: 'CANCELLED',
          at: new Date().toISOString(),
          actorId: '680000000000000000000004',
          reason: 'CUSTOMER_REQUEST',
        },
      ]
    : [{ status: 'PENDING_PAYMENT', at: createdAt.toISOString(), actorId: null, reason: null }],
  paymentSummary: {
    id: '680000000000000000000005',
    method: 'BANK_TRANSFER',
    status: 'PENDING',
    amountDueVnd: '100',
    verifiedReceivedAmountVnd: '100',
    deadlinePolicyVersion: '008_V1',
    paymentDueAt: paymentDueAt.toISOString(),
    verificationEndsAt: verificationEndsAt.toISOString(),
    settlementTiming: null,
    attempts: [
      {
        id: '680000000000000000000006',
        attemptId: 'TEST_ONLY-ATTEMPT-001',
        method: 'BANK_TRANSFER',
        status: 'UNKNOWN',
        createdAt: createdAt.toISOString(),
        submittedAt: createdAt.toISOString(),
        lastCheckedAt: null,
        resolvedAt: null,
        failureCode: 'HANDOFF_RESULT_UNKNOWN',
      },
    ],
    receipts: [
      {
        id: '680000000000000000000007',
        amountVnd: '100',
        currency: 'VND',
        receivedAt: paymentDueAt.toISOString(),
        notificationReceivedAt: new Date().toISOString(),
        verifiedAt: new Date().toISOString(),
        claimState: 'RECONCILIATION',
        reasonCode: 'RECEIPT_LATE',
      },
    ],
    reconciliations: [
      {
        id: '680000000000000000000008',
        status: 'OPEN',
        verifiedReceiptTotalVnd: '0',
        surplusVnd: '0',
        resolvedAt: null,
      },
    ],
  },
  refundSummary: {
    cases: [
      {
        id: '680000000000000000000009',
        status: 'PENDING_REVIEW',
        reason: 'PAYMENT_AFTER_CANCELLATION',
        targetAmountVnd: '100',
        amountRefundedVnd: '0',
        remainingAmountVnd: '100',
        refundedAt: null,
      },
    ],
    transfers: [],
  },
});

const response = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

const stub = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', new URL(applicationUrl).origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const authenticated =
    !sessionExpired && (req.headers.cookie?.includes(`auth.sid=${customerCookie}`) ?? false);
  if (req.url === '/api/auth/me') {
    response(
      res,
      authenticated ? 200 : 401,
      authenticated
        ? {
            user: {
              id: '680000000000000000000004',
              email: 'customer@example.test',
              displayName: 'TEST_ONLY customer',
              role: 'CUSTOMER',
            },
          }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (req.url === '/api/auth/csrf') {
    response(
      res,
      authenticated ? 200 : 401,
      authenticated
        ? { csrfToken: 'TEST_ONLY_csrf_payment_customer_001' }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (req.method === 'GET' && req.url === `/api/orders/${orderId}`) {
    response(
      res,
      authenticated ? 200 : 401,
      authenticated
        ? { order: orderDto() }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (req.method === 'GET' && req.url?.startsWith('/api/orders?')) {
    response(
      res,
      authenticated ? 200 : 401,
      authenticated
        ? { orders: [orderDto()], page: 1, limit: 20, totalItems: 1, totalPages: 1 }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (req.method === 'POST' && req.url === `/api/orders/${orderId}/cancel`) {
    cancellationRequests += 1;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    const csrfOk = req.headers['x-csrf-token'] === 'TEST_ONLY_csrf_payment_customer_001';
    if (!authenticated) {
      response(res, 401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } });
      return;
    }
    if (!csrfOk) {
      response(res, 403, { error: { code: 'CSRF_INVALID', message: 'Yêu cầu không hợp lệ.' } });
      return;
    }
    assert.equal(body.expectedVersion, cancelled ? 1 : 0);
    cancelled = true;
    response(res, 200, { status: 'CANCELLED', reason: 'CUSTOMER_REQUEST', idempotent: false });
    return;
  }
  if (req.method === 'POST' && req.url === '/api/auth/logout') {
    response(res, 204, {});
    return;
  }
  response(res, authenticated ? 404 : 401, {
    error: { code: authenticated ? 'NOT_FOUND' : 'AUTHENTICATION_REQUIRED', message: 'Không tìm thấy.' },
  });
});

await new Promise((resolve, reject) => {
  stub.once('error', reject);
  stub.listen(3001, '127.0.0.1', resolve);
});
const browser = await connectCatalogChrome(applicationUrl);

try {
  await browser.command('Network.enable');
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: customerCookie,
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/orders/${orderId}`);
  await browser.waitFor('document.body.innerText.includes("Thanh toán")', 'order detail payment section');
  let body = await browser.evaluate('document.body.innerText');
  assert.ok(body.includes('Chờ thanh toán'));
  assert.ok(body.includes('Chưa rõ kết quả'));
  assert.ok(body.includes('TEST_ONLY-ORDER-001'));
  assert.ok(body.includes('Chờ đối soát') || body.includes('Cần đối soát'));
  assert.ok(body.includes('Đang chờ đối soát'));
  assert.equal(body.includes('Đã thanh toán'), false);
  assert.equal(body.includes('Đã hoàn tiền'), false);

  await browser.clickText('button', 'Yêu cầu hủy đơn');
  await browser.waitFor('Boolean(document.querySelector("[role=dialog]"))', 'cancel warning dialog');
  await browser.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const reducedMotionDurations = await browser.evaluate(
    'Array.from(document.querySelectorAll("[role=dialog] button")).map((button) => getComputedStyle(button).transitionDuration.split(",").map((duration) => Number.parseFloat(duration) || 0)).flat()',
  );
  assert.ok(
    reducedMotionDurations.every((duration) => duration <= 0.001),
    `reduced-motion controls must not animate: ${JSON.stringify(reducedMotionDurations)}`,
  );
  body = await browser.evaluate('document.body.innerText');
  assert.ok(body.includes('Tiền vẫn có thể đến sau khi hủy'));
  assert.ok(body.includes('đối soát hoặc hoàn'));
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'cancel dialog Escape close');
  await browser.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  await browser.waitFor(
    'document.activeElement?.innerText.trim() === "Yêu cầu hủy đơn"',
    'focus returns to cancel trigger',
  );
  await browser.clickText('button', 'Yêu cầu hủy đơn');
  await browser.waitFor('Boolean(document.querySelector("[role=dialog]"))', 'cancel dialog reopened');
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(
    await browser.evaluate('document.querySelector("[role=dialog]")?.contains(document.activeElement)'),
    true,
    'keyboard focus stays in the modal.',
  );
  await browser.clickText('button', 'Hủy đơn hàng');
  await browser.waitFor('document.body.innerText.includes("Đã hủy")', 'cancelled order stays visible');
  body = await browser.evaluate('document.body.innerText');
  assert.ok(body.includes('Chờ thanh toán'));
  assert.ok(body.includes('Chờ đối soát') || body.includes('Cần đối soát'));
  assert.ok(body.includes('Đang chờ đối soát'));
  assert.equal(body.includes('Đã hoàn tiền'), false);

  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-ORDER-001")',
    'direct reload keeps order details',
  );
  await browser.setViewport(360, 800);
  await browser.waitFor(
    'document.body.innerText.includes("Đã hủy")',
    'cancelled order state at mobile viewport',
  );
  const mobile = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, body: document.body.innerText })',
    ),
  );
  assert.equal(mobile.width, 360);
  assert.ok(mobile.scrollWidth <= 360);
  assert.ok(mobile.body.includes('Đã hủy'));

  await browser.clickText('a', 'Đơn hàng của tôi');
  await browser.waitFor('location.pathname === "/orders"', 'return to customer order list');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'location.pathname === `/orders/${"' + orderId + '"}`',
    'browser Back to order detail',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor('location.pathname === "/orders"', 'browser Forward to order list');

  sessionExpired = true;
  await browser.navigate(`${applicationUrl}/orders/${orderId}`);
  await browser.waitFor('location.pathname === "/login"', 'expired session returns to login');
  assert.equal(cancellationRequests, 1);
  console.log(
    'Customer payment browser smoke passed with isolated TEST_ONLY presentation fixtures; no provider/payment success was simulated.',
  );
} finally {
  await browser.close();
  stub.closeAllConnections();
  await new Promise((resolve) => stub.close(resolve));
}
