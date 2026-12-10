import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const orderId = '670000000000000000000101';
const paymentId = '670000000000000000000102';
const caseId = '670000000000000000000103';
const returnId = '670000000000000000000104';
const requestId = '670000000000000000000105';
const adminCookie = 'admin-order-financial-admin-test';
const staffCookie = 'admin-order-financial-staff-test';
const adminCsrf = 'admin-order-financial-csrf-test-token-012345';
let state = 'AVAILABLE';
let failNextDetail = 0;

const baseOrder = {
  id: orderId,
  orderCode: 'TEST_ONLY-ADMIN-FINANCE-01',
  status: 'CONFIRMED',
  version: 0,
  createdAt: '2026-11-15T12:00:00.000Z',
  deliveredAt: null,
  deliveryFailure: null,
  deadlinePolicyVersion: 'COD_V1',
  simulationProviderId: null,
  paymentExpiresAt: null,
  paymentDueAt: null,
  verificationEndsAt: null,
  subtotalVnd: '1234567',
  shippingFeeVnd: '100000',
  totalVnd: '1334567',
  shippingAddress: {
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: orderId,
    localityCode: 'TEST_ONLY',
    localityName: 'TEST_ONLY',
    catalogVersionId: orderId,
  },
  shippingRateSnapshot: {
    localityId: orderId,
    localityCode: 'TEST_ONLY',
    localityName: 'TEST_ONLY',
    catalogVersionId: orderId,
    baseFeeVnd: '100000',
    groupSurchargeVnd: '0',
    totalShippingFeeVnd: '100000',
    rateRevision: 0,
    groupRevisions: [],
    assignmentRevisions: [],
  },
  items: [
    {
      id: caseId,
      variantId: caseId,
      productName: 'TEST_ONLY bàn',
      sku: 'TEST_ONLY-SKU',
      attributes: {},
      unitPriceVnd: '1000000',
      quantity: '1',
      lineTotalVnd: '1000000',
      shippingGroup: {
        code: 'TEST_ONLY',
        name: 'TEST_ONLY',
        perUnitSurchargeVnd: '0',
        quantityCharged: '1',
        surchargeTotalVnd: '0',
      },
    },
  ],
  statusHistory: [{ status: 'CONFIRMED', at: '2026-11-15T12:00:00.000Z', actorId: null, reason: null }],
  paymentSummary: {
    id: paymentId,
    method: 'COD',
    status: 'UNPAID',
    amountDueVnd: '1334567',
    verifiedReceivedAmountVnd: '0',
    deadlinePolicyVersion: 'COD_V1',
    paymentDueAt: null,
    verificationEndsAt: null,
    settlementTiming: null,
    attempts: [],
    receipts: [],
    reconciliations: [],
  },
  refundSummary: null,
  shippingEligible: false,
  paidCancellationPending: false,
  completionEligible: false,
};

function financialSummary() {
  const paid = state === 'PAID';
  const incomplete = state === 'INCOMPLETE';
  const empty = state === 'EMPTY';
  return {
    receivable: {
      subtotalVnd: incomplete ? null : '1234567',
      shippingFeeVnd: '100000',
      totalVnd: incomplete ? null : '1334567',
    },
    collection: {
      paymentId,
      method: 'COD',
      status: paid ? 'PAID' : 'UNPAID',
      receivedAmountVnd: paid ? '1334567' : '0',
      allocatedAmountVnd: paid ? '1334567' : '0',
      providerId: null,
      demoOnly: false,
      dataState: incomplete ? 'INCOMPLETE' : 'AVAILABLE',
    },
    refund: empty
      ? {
          dataState: 'NONE',
          targetAmountVnd: '0',
          refundedAmountVnd: '0',
          remainingAmountVnd: '0',
          records: [],
        }
      : incomplete
        ? {
            dataState: 'INCOMPLETE',
            targetAmountVnd: null,
            refundedAmountVnd: '0',
            remainingAmountVnd: null,
            records: [
              {
                kind: 'CASE',
                id: caseId,
                requestId: null,
                paymentId,
                status: 'PENDING_REVIEW',
                targetAmountVnd: null,
                refundedAmountVnd: '0',
                remainingAmountVnd: null,
                demoOnly: false,
              },
            ],
          }
        : {
            dataState: 'AVAILABLE',
            targetAmountVnd: '1500000',
            refundedAmountVnd: paid ? '400000' : '0',
            remainingAmountVnd: paid ? '1100000' : '1500000',
            records: [
              {
                kind: 'CASE',
                id: caseId,
                requestId: null,
                paymentId,
                status: paid ? 'PARTIALLY_REFUNDED' : 'PENDING_REVIEW',
                targetAmountVnd: '1000000',
                refundedAmountVnd: paid ? '400000' : '0',
                remainingAmountVnd: paid ? '600000' : '1000000',
                demoOnly: false,
              },
              {
                kind: 'RETURN',
                id: returnId,
                requestId,
                paymentId,
                status: 'PENDING',
                targetAmountVnd: '500000',
                refundedAmountVnd: '0',
                remainingAmountVnd: '500000',
                demoOnly: false,
              },
            ],
          },
  };
}

function orderDto() {
  const paid = state === 'PAID';
  return {
    ...baseOrder,
    ...(state === 'INCOMPLETE' ? { subtotalVnd: null, totalVnd: null, shippingRateSnapshot: null } : {}),
    paymentSummary: {
      ...baseOrder.paymentSummary,
      status: paid ? 'PAID' : 'UNPAID',
      verifiedReceivedAmountVnd: paid ? '1334567' : '0',
    },
    financialSummary: financialSummary(),
  };
}

const apiStub = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const cookie = request.headers.cookie ?? '';
  const admin = cookie.includes(`auth.sid=${adminCookie}`);
  const staff = cookie.includes(`auth.sid=${staffCookie}`);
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

  if (request.method === 'POST' && pathname === '/__test/orders/fail-next-detail') {
    failNextDetail = 2;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && pathname === '/__test/orders/empty-refunds') {
    state = 'EMPTY';
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && pathname === '/__test/orders/incomplete-history') {
    state = 'INCOMPLETE';
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && pathname === '/__test/orders/paid') {
    state = 'PAID';
    response.writeHead(204);
    response.end();
    return;
  }

  if (pathname === '/api/auth/me') {
    const user = admin
      ? {
          id: '670000000000000000000106',
          email: 'admin@example.test',
          displayName: 'Admin test',
          role: 'ADMIN',
        }
      : staff
        ? {
            id: '670000000000000000000107',
            email: 'staff@example.test',
            displayName: 'Staff test',
            role: 'STAFF',
          }
        : null;
    response.writeHead(user ? 200 : 401);
    response.end(
      JSON.stringify(
        user ? { user } : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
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
  if (pathname === `/api/admin/orders/${orderId}` && request.method === 'GET') {
    if (!admin) {
      response.writeHead(staff ? 403 : 401);
      response.end(
        JSON.stringify({
          error: {
            code: staff ? 'FORBIDDEN' : 'AUTHENTICATION_REQUIRED',
            message: 'Bạn không có quyền xem dữ liệu này.',
          },
        }),
      );
      return;
    }
    if (failNextDetail > 0) {
      failNextDetail -= 1;
      response.writeHead(503);
      response.end(JSON.stringify({ error: { code: 'ORDERING_UNAVAILABLE', message: 'Thử lại sau.' } }));
      return;
    }
    response.writeHead(200);
    response.end(JSON.stringify({ order: orderDto() }));
    return;
  }
  if (pathname === '/api/admin/refunds/workspace' && request.method === 'GET') {
    response.writeHead(admin ? 200 : staff ? 403 : 401);
    response.end(
      JSON.stringify(
        admin
          ? {
              records: [
                {
                  kind: 'CASE',
                  id: caseId,
                  requestId: null,
                  obligationId: null,
                  status: 'PENDING_REVIEW',
                  reason: 'PD05_SURPLUS',
                  demoOnly: false,
                  targetAmountVnd: '1000000',
                  amountRefundedVnd: '0',
                  remainingAmountVnd: '1000000',
                  createdAt: baseOrder.createdAt,
                  order: { id: orderId, orderCode: baseOrder.orderCode, status: baseOrder.status },
                  customerName: 'TEST_ONLY Customer',
                },
                {
                  kind: 'RETURN',
                  id: requestId,
                  requestId,
                  obligationId: returnId,
                  status: 'REFUND_PENDING',
                  reason: 'DEFECTIVE_PRODUCT',
                  demoOnly: false,
                  targetAmountVnd: '500000',
                  amountRefundedVnd: '0',
                  remainingAmountVnd: '500000',
                  createdAt: baseOrder.createdAt,
                  order: { id: orderId, orderCode: baseOrder.orderCode, status: baseOrder.status },
                  customerName: 'TEST_ONLY Customer',
                },
                {
                  kind: 'UNLINKED_RETURN_OBLIGATION',
                  id: returnId,
                  requestId: null,
                  obligationId: returnId,
                  status: 'PENDING',
                  reason: 'Không tìm thấy yêu cầu trả hàng được liên kết',
                  demoOnly: false,
                  targetAmountVnd: null,
                  amountRefundedVnd: null,
                  remainingAmountVnd: null,
                  createdAt: baseOrder.createdAt,
                  order: null,
                  customerName: null,
                },
              ],
              page: 1,
              limit: 10,
              totalItems: 3,
              totalPages: 1,
            }
          : {
              error: {
                code: admin ? 'FORBIDDEN' : 'AUTHENTICATION_REQUIRED',
                message: 'Bạn không có quyền xem dữ liệu này.',
              },
            },
      ),
    );
    return;
  }
  if (pathname === `/api/admin/refunds/${caseId}` && request.method === 'GET') {
    response.writeHead(admin ? 200 : 403);
    response.end(
      JSON.stringify({
        refund: {
          id: caseId,
          status: 'PENDING_REVIEW',
          reason: 'PD05_SURPLUS',
          demoOnly: false,
          targetAmountVnd: '1000000',
          amountRefundedVnd: '0',
          remainingAmountVnd: '1000000',
          version: 0,
          order: {
            id: orderId,
            orderCode: baseOrder.orderCode,
            status: baseOrder.status,
            version: baseOrder.version,
          },
          payment: { id: paymentId, method: 'COD', providerId: null, demoOnly: false, status: 'UNPAID' },
          receiptEventIds: [],
          transfers: [],
          workflowStages: [
            { state: 'not-applicable' },
            { state: 'not-applicable' },
            { state: 'complete' },
            { state: 'pending' },
          ],
        },
      }),
    );
    return;
  }
  if (pathname === `/api/admin/return-requests/${requestId}` && request.method === 'GET') {
    response.writeHead(admin ? 200 : 403);
    response.end(
      JSON.stringify({
        request: {
          id: requestId,
          orderId,
          orderCode: baseOrder.orderCode,
          customerId: '670000000000000000000108',
          type: 'RETURN_DELIVERED',
          paymentMethod: 'COD',
          reason: null,
          status: 'REFUND_PENDING',
          version: 0,
          createdAt: baseOrder.createdAt,
          lines: [],
          history: [],
          stockReceipt: null,
          refund: null,
          workflowStages: [
            { state: 'complete' },
            { state: 'complete' },
            { state: 'complete' },
            { state: 'pending' },
          ],
        },
      }),
    );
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

async function setCookie(value) {
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value,
    url: applicationUrl,
    sameSite: 'Lax',
  });
}

async function assertNoOverflow(width) {
  const result = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ viewport: innerWidth, scroll: document.documentElement.scrollWidth })',
    ),
  );
  assert.equal(result.viewport, width);
  assert.ok(result.scroll <= width, `Admin financial detail overflowed: ${JSON.stringify(result)}`);
}

async function assertFinancialRows() {
  const rows = JSON.parse(
    await browser.evaluate(`JSON.stringify(
    ['Phải thu theo snapshot lúc đặt', 'Tổng hoàn tiền đơn hàng'].map((label) => {
      const list = document.querySelector('[aria-label="' + label + '"]');
      return { count: list?.children.length ?? 0, styles: Array.from(list?.children ?? []).map((row) => ({
        display: getComputedStyle(row).display,
        valueWhiteSpace: getComputedStyle(row.querySelector('dd')).whiteSpace,
      })) };
    })
  )`),
  );
  for (const group of rows) {
    assert.equal(group.count, 3, 'each order financial total group contains three label/value rows');
    assert.ok(
      group.styles.every((row) => row.display === 'flex' && row.valueWhiteSpace === 'nowrap'),
      'financial labels and unbroken VND amounts use aligned rows',
    );
  }
}

async function assertOrderDetailLoaded() {
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/admin/orders/${orderId}`)} && document.body.innerText.includes('Phải thu')`,
    'Admin financial order detail',
  );
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await setCookie(adminCookie);
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/admin/orders/${orderId}`);
  await assertOrderDetailLoaded();
  await browser.waitFor(
    'document.body.innerText.includes("Tiền mặt khi nhận hàng") && document.body.innerText.includes("Chưa thu") && document.body.innerText.includes("0 ₫")',
    'COD unpaid received state',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Mở hồ sơ hoàn tiền") && document.body.innerText.includes("Mở yêu cầu trả hàng")',
    'CASE and RETURN refund record links',
  );
  await assertFinancialRows();
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(
    await browser.evaluate(
      'document.activeElement !== document.body && document.activeElement.matches(":focus-visible")',
    ),
    true,
    'Admin detail exposes visible keyboard focus',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('a')).some(link => link.getAttribute('href') === ${JSON.stringify(`/admin/refunds/${caseId}?q=${baseOrder.orderCode}`)})`,
    ),
    true,
    'CASE record link remains Admin-only and preserves order query',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('a')).some(link => link.getAttribute('href') === ${JSON.stringify(`/admin/refunds/returns/${requestId}?q=${baseOrder.orderCode}`)})`,
    ),
    true,
    'RETURN record links to its existing Admin return detail',
  );
  await browser.clickText('a', 'Mở hồ sơ hoàn tiền');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/admin/refunds/${caseId}`)}`,
    'CASE refund detail navigation',
  );
  await browser.navigate(`${applicationUrl}/admin/orders/${orderId}`);
  await assertOrderDetailLoaded();
  await browser.clickText('a', 'Mở yêu cầu trả hàng');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/admin/refunds/returns/${requestId}`)}`,
    'RETURN request detail navigation',
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(`Đơn: ${baseOrder.orderCode}`)})`,
    'RETURN detail data and link back to the order',
  );
  await browser.clickText('a', baseOrder.orderCode);
  await assertOrderDetailLoaded();
  await browser.navigate(`${applicationUrl}/admin/refunds`);
  await browser.waitFor(
    'document.body.innerText.includes("Trả hàng và hoàn tiền") && document.body.innerText.includes("Nghĩa vụ hoàn thiếu liên kết")',
    'unified refund/return register',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Còn lại") && document.body.innerText.includes("Đã hoàn")',
    'refund money columns',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('a')).some(link => link.getAttribute('href')?.startsWith(${JSON.stringify(`/admin/refunds/returns/${requestId}`)}))`,
    ),
    true,
    'RETURN row links to the request detail',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('a')).some(link => link.getAttribute('href')?.startsWith(${JSON.stringify(`/admin/refunds/orphan-obligations/${returnId}`)}))`,
    ),
    true,
    'dangling obligation row opens its read-only detail',
  );
  await browser.navigate(
    `${applicationUrl}/admin/refunds?refunds_kind=RETURN&refunds_page=1&refunds_limit=10`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Mở hồ sơ")',
    'URL-backed applied filter state on the unified register',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Trả hàng và hoàn tiền")',
    'direct/reload of the unified register',
  );
  await assertNoOverflow(1280);
  await browser.setViewport(768, 900);
  await assertNoOverflow(768);
  await browser.setViewport(360, 800);
  await assertNoOverflow(360);
  await assertFinancialRows();

  await fetch('http://127.0.0.1:3001/__test/orders/fail-next-detail', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa tải được dữ liệu đơn hàng") && document.body.innerText.includes("Tải lại")',
    'retryable detail query error',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("1.234.567 ₫")'),
    false,
    'failed reload must not retain stale finance amounts',
  );
  await browser.clickText('button', 'Tải lại');
  await assertOrderDetailLoaded();

  await fetch('http://127.0.0.1:3001/__test/orders/empty-refunds', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa có hồ sơ hoàn tiền")',
    'known empty refund source state',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("0 ₫")'),
    true,
    'known-empty aggregate uses explicit zero values',
  );

  await fetch('http://127.0.0.1:3001/__test/orders/incomplete-history', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa có dữ liệu")',
    'incomplete historical finance state',
  );

  await fetch('http://127.0.0.1:3001/__test/orders/paid', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.querySelector("#admin-order-payment-heading")?.parentElement?.innerText.includes("Đã xác nhận") && document.body.innerText.includes("1.334.567 ₫")',
    'COD paid collection state',
  );

  await browser.command('Network.clearBrowserCookies');
  await setCookie(staffCookie);
  await browser.navigate(`${applicationUrl}/admin/orders/${orderId}`);
  await browser.waitFor(
    'document.body.innerText.includes("Bạn không có quyền mở trang này")',
    'STAFF blocked from Admin order detail route',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Phải thu")'),
    false,
    'financial block is not shown to STAFF',
  );
  console.log(
    'Admin financial browser smoke passed with API TEST_ONLY stubs: direct/reload, COD unpaid/paid, empty/incomplete/error+retry, CASE/RETURN paths, STAFF route guard, aligned financial rows, and 1280/768/360 widths.',
  );
} finally {
  await browser.close();
  apiStub.closeAllConnections();
  await new Promise((resolve) => apiStub.close(resolve));
}
