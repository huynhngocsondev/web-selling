import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const orderId = '670000000000000000000011';
const adminCookie = 'admin-order-browser-test';
const adminCsrf = 'admin-order-browser-csrf-test-token-012345';
let status = 'PROCESSING';
let version = 0;
let orderAvailable = false;
let delayNextOrderList = true;
let failNextOrderList = 0;
let conflictNextStatus = false;

const orderBase = {
  id: orderId,
  orderCode: 'TEST_ONLY-ADMIN-ORDER-01',
  status,
  version,
  createdAt: '2026-10-29T12:00:00.000Z',
  demoOnly: false,
  deadlinePolicyVersion: null,
  simulationProviderId: null,
  paymentExpiresAt: '2026-10-29T12:05:00.000Z',
  paymentDueAt: null,
  verificationEndsAt: null,
  subtotalVnd: '5000000',
  shippingFeeVnd: '110000',
  totalVnd: '5110000',
  shippingAddress: {
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY street',
    localityId: '670000000000000000000012',
    localityCode: 'TEST_ONLY',
    localityName: 'TEST_ONLY locality',
    catalogVersionId: '670000000000000000000013',
  },
  shippingRateSnapshot: {
    localityId: '670000000000000000000012',
    localityCode: 'TEST_ONLY',
    localityName: 'TEST_ONLY locality',
    catalogVersionId: '670000000000000000000013',
    baseFeeVnd: '100000',
    groupSurchargeVnd: '10000',
    totalShippingFeeVnd: '110000',
    rateRevision: 1,
    groupRevisions: [],
    assignmentRevisions: [],
  },
  items: [
    {
      id: '670000000000000000000014',
      variantId: '670000000000000000000015',
      productName: 'TEST_ONLY sofa',
      sku: 'TEST_ONLY-SKU',
      attributes: { material: 'TEST_ONLY' },
      unitPriceVnd: '5000000',
      quantity: '1',
      lineTotalVnd: '5000000',
      shippingGroup: {
        code: 'TEST_ONLY',
        name: 'TEST_ONLY group',
        perUnitSurchargeVnd: '10000',
        quantityCharged: '1',
        surchargeTotalVnd: '10000',
      },
    },
  ],
  statusHistory: [
    {
      status: 'CONFIRMED',
      at: '2026-10-29T12:01:00.000Z',
      actorId: null,
      reason: 'TEST_ONLY payment-confirmed fixture',
    },
    { status: 'PROCESSING', at: '2026-10-29T12:02:00.000Z', actorId: null, reason: 'TEST_ONLY' },
  ],
  paymentSummary: null,
  refundSummary: null,
};

function orderDto(adminDetail = false) {
  return {
    ...orderBase,
    status,
    version,
    shippingEligible: status === 'PROCESSING',
    completionEligible: status === 'SHIPPING',
    statusHistory:
      status === 'PROCESSING'
        ? orderBase.statusHistory
        : [
            ...orderBase.statusHistory,
            { status, at: new Date().toISOString(), actorId: null, reason: 'TEST_ONLY' },
          ],
    ...(adminDetail
      ? {
          financialSummary: {
            receivable: {
              subtotalVnd: orderBase.subtotalVnd,
              shippingFeeVnd: orderBase.shippingFeeVnd,
              totalVnd: orderBase.totalVnd,
            },
            collection: {
              paymentId: null,
              method: null,
              status: null,
              receivedAmountVnd: null,
              allocatedAmountVnd: null,
              providerId: null,
              demoOnly: false,
              dataState: 'INCOMPLETE',
            },
            refund: {
              dataState: 'NONE',
              targetAmountVnd: '0',
              refundedAmountVnd: '0',
              remainingAmountVnd: '0',
              records: [],
            },
          },
        }
      : {}),
  };
}

const apiStub = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', new URL(applicationUrl).origin);
  response.setHeader('Access-Control-Allow-Credentials', 'true');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  response.setHeader('Vary', 'Origin');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json');
  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }
  const admin = request.headers.cookie?.includes(`auth.sid=${adminCookie}`) ?? false;
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (request.method === 'POST' && pathname === '/__test/orders/enable') {
    orderAvailable = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && pathname === '/__test/orders/fail-next-list') {
    failNextOrderList = 2;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && pathname === '/__test/orders/conflict-next-status') {
    conflictNextStatus = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (pathname === '/api/auth/me') {
    response.writeHead(admin ? 200 : 401);
    response.end(
      JSON.stringify(
        admin
          ? {
              user: {
                id: '670000000000000000000016',
                email: 'admin@example.test',
                displayName: 'Admin test',
                role: 'ADMIN',
              },
            }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (pathname === '/api/auth/csrf') {
    response.writeHead(admin ? 200 : 401);
    response.end(
      JSON.stringify(
        admin
          ? { csrfToken: adminCsrf }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (pathname === '/api/admin/orders') {
    if (!admin) {
      response.writeHead(401);
      response.end(
        JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }),
      );
      return;
    }
    if (failNextOrderList > 0) {
      failNextOrderList -= 1;
      response.writeHead(503);
      response.end(JSON.stringify({ error: { code: 'ORDERING_UNAVAILABLE', message: 'Thử lại sau.' } }));
      return;
    }
    if (delayNextOrderList) {
      delayNextOrderList = false;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    response.end(
      JSON.stringify({
        orders: orderAvailable ? [orderDto()] : [],
        page: 1,
        limit: 20,
        totalItems: orderAvailable ? 1 : 0,
        totalPages: orderAvailable ? 1 : 0,
      }),
    );
    return;
  }
  if (pathname === `/api/admin/orders/${orderId}` && request.method === 'GET') {
    response.writeHead(admin ? 200 : 401);
    response.end(
      JSON.stringify(
        admin
          ? { order: orderDto(true) }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (pathname === `/api/admin/orders/${orderId}/status` && request.method === 'PATCH' && admin) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (conflictNextStatus) {
      conflictNextStatus = false;
      response.writeHead(409);
      response.end(JSON.stringify({ error: { code: 'ORDER_STATE_CHANGED', message: 'Đơn vừa thay đổi.' } }));
      return;
    }
    if (payload.expectedVersion !== version) {
      response.writeHead(409);
      response.end(JSON.stringify({ error: { code: 'ORDER_STATE_CHANGED', message: 'Đơn vừa thay đổi.' } }));
      return;
    }
    status = payload.toStatus;
    version += 1;
    response.writeHead(200);
    response.end(JSON.stringify({ order: orderDto(true) }));
    return;
  }
  response.writeHead(admin ? 404 : 401);
  response.end(
    JSON.stringify({
      error: { code: admin ? 'NOT_FOUND' : 'AUTHENTICATION_REQUIRED', message: 'Không tìm thấy.' },
    }),
  );
});

await new Promise((resolve, reject) => {
  apiStub.once('error', reject);
  apiStub.listen(3001, resolve);
});
const browser = await connectCatalogChrome(applicationUrl);

async function clickDialogButton(text) {
  await browser.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const button = dialog && Array.from(dialog.querySelectorAll('button')).find((item) => item.innerText.trim() === ${JSON.stringify(text)});
    if (!button) throw new Error('Dialog action not found: ' + ${JSON.stringify(text)});
    button.click();
  })()`);
}

async function assertNoOverflow(width) {
  const result = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scroll: document.documentElement.scrollWidth })',
    ),
  );
  assert.equal(result.width, width);
  assert.ok(result.scroll <= width, `Admin order page overflows: ${JSON.stringify(result)}`);
}

try {
  await browser.command('Network.enable');
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: adminCookie,
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/admin/orders`);
  await browser.waitFor('document.body.innerText.includes("Đang tải đơn hàng")', 'Admin order loading state');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa có đơn hàng để hiển thị")',
    'empty Admin order state',
  );
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await fetch('http://localhost:3001/__test/orders/fail-next-list', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa tải được đơn hàng")',
    'Admin order retryable error state',
  );
  await browser.clickText('button', 'Thử lại');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa có đơn hàng để hiển thị")',
    'Admin order empty state after retry',
  );
  await fetch('http://localhost:3001/__test/orders/enable', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor('document.body.innerText.includes("TEST_ONLY-ADMIN-ORDER-01")', 'Admin order list');
  await assertNoOverflow(1280);
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("nav a")).some((link) => link.innerText.trim() === "Đơn hàng")',
    ),
    true,
  );

  await browser.clickText('a', 'Chi tiết');
  await browser.waitFor(
    'location.pathname === ' + JSON.stringify(`/admin/orders/${orderId}`),
    'Admin order detail route',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-ADMIN-ORDER-01")',
    'direct Admin order detail reload',
  );
  await browser.waitFor('document.body.innerText.includes("Xác nhận giao hàng")', 'eligible D-06 action');
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("mark-paid") || document.body.innerText.includes("Đánh dấu đã thanh toán")',
    ),
    false,
  );
  await browser.clickText('button', 'Xác nhận giao hàng');
  await browser.waitFor(
    'document.body.innerText.includes("Ghi sổ xuất kho và xác nhận giao hàng?")',
    'D-06 confirmation',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Tồn thực tế và lượng đang giữ sẽ cùng giảm")'),
    true,
  );
  await clickDialogButton('Ghi sổ và xác nhận giao hàng');
  await browser.waitFor(
    'document.body.innerText.includes("Xác nhận đã giao")',
    'post-shipping status response',
  );
  await fetch('http://localhost:3001/__test/orders/conflict-next-status', { method: 'POST' });
  await browser.clickText('button', 'Xác nhận đã giao');
  await browser.waitFor(
    'document.body.innerText.includes("Xác nhận giao hoàn tất?")',
    'completion confirmation',
  );
  await clickDialogButton('Xác nhận đã giao');
  await browser.waitFor(
    'document.body.innerText.includes("Đơn vừa thay đổi.")',
    'Admin status conflict remains visible after refresh',
  );
  assert.equal(await browser.evaluate('document.body.innerText.includes("Đang giao")'), true);
  await browser.clickText('button', 'Xác nhận đã giao');
  await browser.waitFor(
    'document.body.innerText.includes("Xác nhận giao hoàn tất?")',
    'completion retry confirmation',
  );
  await clickDialogButton('Xác nhận đã giao');
  await browser.waitFor('document.body.innerText.includes("Đã hoàn tất")', 'completed status response');

  await browser.setViewport(360, 800);
  await assertNoOverflow(360);
  await browser.setViewport(768, 900);
  await assertNoOverflow(768);
  console.log(
    'Admin order browser smoke passed with isolated fixture API responses: list/detail/reload, D-06 confirmation, completion, no payment control, and 1280/768/360 widths.',
  );
} finally {
  await browser.close();
  apiStub.closeAllConnections();
  await new Promise((resolve) => apiStub.close(resolve));
}
