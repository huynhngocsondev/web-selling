import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const browserPageUrl = `${applicationUrl}/checkout`;
const customerCookie = 'checkout-browser-test-session';
let localitiesEnabled = false;
let conflictNextQuote = false;
let quoteRequests = 0;
let paymentCapabilityRequests = 0;
let guestAuthMeRequests = 0;
let paymentReady = false;
let changeQuoteNext = false;
const orderPlacementRequests = [];
const testCart = {
  owner: 'CUSTOMER',
  cartId: '670000000000000000000001',
  guestContext: null,
  version: 7,
  items: [
    {
      variantId: '670000000000000000000002',
      image: null,
      sku: 'TEST_ONLY-SKU-01',
      productName: 'Ghế gỗ thử nghiệm',
      productSlug: 'test-only-chair',
      variantAttributes: { material: 'Gỗ' },
      quantity: '2',
      unitPriceVnd: '12500000',
      lineTotalVnd: '25000000',
      priceAtAddVnd: '12500000',
      availability: { state: 'AVAILABLE', availableQuantity: '8' },
      statusMessage: null,
    },
  ],
  eligibleSubtotalVnd: '25000000',
  excludedUnavailableCount: 0,
};

const authStub = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', new URL(applicationUrl).origin);
  response.setHeader('Access-Control-Allow-Credentials', 'true');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  response.setHeader('Vary', 'Origin');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json');
  const customer = request.headers.cookie?.includes(`auth.sid=${customerCookie}`) ?? false;
  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.url === '/api/auth/me') {
    if (!customer) guestAuthMeRequests += 1;
    response.writeHead(customer ? 200 : 401);
    response.end(
      JSON.stringify(
        customer
          ? {
              user: {
                id: '670000000000000000000003',
                email: 'checkout-browser@example.test',
                displayName: 'Checkout test',
                role: 'CUSTOMER',
              },
            }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (request.url === '/api/auth/csrf') {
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
  if (request.url === '/api/cart') {
    response.writeHead(200);
    response.end(
      JSON.stringify(
        customer
          ? testCart
          : {
              ...testCart,
              owner: 'GUEST',
              cartId: '670000000000000000000004',
              guestContext: { state: 'ACTIVE', reason: null },
            },
      ),
    );
    return;
  }
  if (request.method === 'GET' && request.url === '/api/catalog/categories') {
    if (!customer) {
      response.writeHead(401);
      response.end(
        JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }),
      );
      return;
    }
    response.writeHead(200);
    response.end(JSON.stringify({ categories: [] }));
    return;
  }
  if (request.url === '/api/checkout/localities') {
    if (!customer) {
      response.writeHead(401);
      response.end(
        JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }),
      );
      return;
    }
    response.writeHead(localitiesEnabled ? 200 : 503);
    response.end(
      JSON.stringify(
        localitiesEnabled
          ? {
              catalogVersion: {
                id: '670000000000000000000031',
                sourceVersion: 'TEST_ONLY',
                effectiveDate: '2026-10-29',
              },
              localities: [
                {
                  id: '670000000000000000000032',
                  code: '01',
                  name: 'TEST_ONLY locality',
                  available: true,
                  baseFeeVnd: '100000',
                },
              ],
            }
          : {
              error: {
                code: 'LOCALITY_CATALOG_UNAVAILABLE',
                message: 'Danh sách tỉnh/thành hiện chưa sẵn sàng.',
              },
            },
      ),
    );
    return;
  }
  if (request.method === 'GET' && request.url === '/api/checkout/wards?provinceCode=01') {
    if (!customer) {
      response.writeHead(401);
      response.end(
        JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }),
      );
      return;
    }
    response.writeHead(200);
    response.end(JSON.stringify({ provinceCode: '01', wards: [{ code: '00004', name: 'Phường Ba Đình' }] }));
    return;
  }
  if (request.url === '/api/checkout/payment-capabilities') {
    paymentCapabilityRequests += 1;
    if (!customer) {
      response.writeHead(401);
      response.end(
        JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }),
      );
      return;
    }
    response.writeHead(200);
    response.end(
      JSON.stringify({
        methods: [
          { method: 'COD', available: false, reasonCode: 'PAYMENT_CAPABILITY_UNAVAILABLE' },
          {
            method: 'VNPAY',
            available: paymentReady,
            reasonCode: paymentReady ? null : 'PAYMENT_CAPABILITY_UNAVAILABLE',
          },
        ],
      }),
    );
    return;
  }
  if (request.method === 'POST' && request.url === '/__test/payment-ready') {
    paymentReady = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && request.url === '/__test/quote-change') {
    changeQuoteNext = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && request.url === '/__test/localities') {
    localitiesEnabled = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && request.url === '/__test/quote-conflict') {
    conflictNextQuote = true;
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === 'POST' && request.url === '/api/checkout/quote') {
    if (!customer) {
      response.writeHead(401);
      response.end(
        JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }),
      );
      return;
    }
    quoteRequests += 1;
    if (conflictNextQuote) {
      conflictNextQuote = false;
      response.writeHead(409);
      response.end(
        JSON.stringify({
          error: {
            code: 'QUOTE_STALE',
            message: 'Giá, phí hoặc giỏ hàng đã thay đổi. Hãy xem lại báo giá mới trước khi tiếp tục.',
          },
        }),
      );
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    const changedQuote = changeQuoteNext;
    changeQuoteNext = false;
    response.writeHead(200);
    response.end(
      JSON.stringify({
        cartId: testCart.cartId,
        cartVersion: testCart.version,
        lines: [
          {
            lineId: '670000000000000000000041',
            variantId: testCart.items[0].variantId,
            sku: testCart.items[0].sku,
            productName: testCart.items[0].productName,
            productSlug: testCart.items[0].productSlug,
            attributes: testCart.items[0].variantAttributes,
            quantity: '2',
            unitPriceVnd: changedQuote ? '12600000' : '12500000',
            lineTotalVnd: changedQuote ? '25200000' : '25000000',
            availableQuantity: '8',
            shippingGroup: {
              id: '670000000000000000000042',
              code: 'TEST_ONLY-GROUP',
              name: 'TEST_ONLY group',
              perUnitSurchargeVnd: '5000',
              quantityCharged: '2',
              surchargeTotalVnd: '10000',
            },
          },
        ],
        shippingAddress: {
          recipientName: 'Khách thử nghiệm',
          phone: '0000000000',
          streetAddress: 'TEST_ONLY street',
          wardCode: '00004',
          wardName: 'Phường Ba Đình',
        },
        locality: {
          id: '670000000000000000000032',
          sourceLocalityCode: '01',
          name: 'TEST_ONLY locality',
          catalogVersionId: '670000000000000000000031',
        },
        baseFeeVnd: '100000',
        groupSurchargeVnd: '10000',
        shippingFeeVnd: '110000',
        subtotalVnd: changedQuote ? '25200000' : '25000000',
        totalVnd: changedQuote ? '25310000' : '25110000',
        revisions: {},
        quoteFingerprint: changedQuote ? 'b'.repeat(64) : 'a'.repeat(64),
      }),
    );
    return;
  }
  if (request.method === 'POST' && request.url === '/api/orders') {
    orderPlacementRequests.push({ method: request.method, path: request.url });
    const createdAt = '2026-11-03T12:00:00.000Z';
    const paymentDueAt = '2026-11-03T12:15:00.000Z';
    const verificationEndsAt = '2026-11-03T12:20:00.000Z';
    response.writeHead(201);
    response.end(
      JSON.stringify({
        order: {
          id: '670000000000000000000051',
          orderCode: 'TEST_ONLY-ORDER-PENDING',
          status: 'PENDING_PAYMENT',
          version: 0,
          createdAt,
          deadlinePolicyVersion: '008_V1',
          paymentExpiresAt: null,
          paymentDueAt,
          verificationEndsAt,
          subtotalVnd: '25200000',
          shippingFeeVnd: '110000',
          totalVnd: '25310000',
          shippingAddress: {
            recipientName: 'Khách thử nghiệm',
            phone: '0000000000',
            streetAddress: 'TEST_ONLY street',
            localityId: '670000000000000000000032',
            localityCode: '01',
            localityName: 'TEST_ONLY locality',
            wardCode: '00004',
            wardName: 'Phường Ba Đình',
            catalogVersionId: '670000000000000000000031',
          },
          shippingRateSnapshot: {
            localityId: '670000000000000000000032',
            localityCode: '01',
            localityName: 'TEST_ONLY locality',
            catalogVersionId: '670000000000000000000031',
            baseFeeVnd: '100000',
            groupSurchargeVnd: '10000',
            totalShippingFeeVnd: '110000',
            rateRevision: 1,
            groupRevisions: [],
            assignmentRevisions: [],
          },
          items: [
            {
              id: '670000000000000000000052',
              variantId: testCart.items[0].variantId,
              productName: 'Ghế gỗ thử nghiệm',
              sku: 'TEST_ONLY-SKU-01',
              attributes: { material: 'Gỗ' },
              unitPriceVnd: '12600000',
              quantity: '2',
              lineTotalVnd: '25200000',
              shippingGroup: {
                code: 'TEST_ONLY-GROUP',
                name: 'TEST_ONLY group',
                perUnitSurchargeVnd: '5000',
                quantityCharged: '2',
                surchargeTotalVnd: '10000',
              },
            },
          ],
          statusHistory: [
            { status: 'PENDING_PAYMENT', at: createdAt, actorId: null, reason: 'ORDER_CREATED' },
          ],
          paymentSummary: null,
          refundSummary: null,
        },
        payment: {
          id: '670000000000000000000053',
          method: 'VNPAY',
          status: 'PENDING',
          amountDueVnd: '25310000',
          verifiedReceivedAmountVnd: '0',
          deadlinePolicyVersion: '008_V1',
          paymentDueAt,
          verificationEndsAt,
          settlementTiming: null,
          attempts: [
            {
              id: '670000000000000000000054',
              attemptId: 'TEST_ONLY-ATTEMPT-PENDING',
              method: 'VNPAY',
              status: 'PENDING',
              createdAt,
              submittedAt: createdAt,
              lastCheckedAt: null,
              resolvedAt: null,
              failureCode: null,
            },
          ],
          receipts: [],
          reconciliations: [],
        },
        handoffStatus: 'HANDOFF_CREATED',
      }),
    );
    return;
  }
  response.writeHead(customer ? 404 : 401);
  response.end(
    JSON.stringify({
      error: { code: customer ? 'NOT_FOUND' : 'AUTHENTICATION_REQUIRED', message: 'Không tìm thấy.' },
    }),
  );
});

await new Promise((resolve, reject) => {
  authStub.once('error', reject);
  authStub.listen(3001, resolve);
});
const browser = await connectCatalogChrome(applicationUrl);
const paymentMutationRequests = [];

async function pageMetrics(expectedWidth) {
  const state = JSON.parse(
    await browser.evaluate(`JSON.stringify({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    path: location.pathname,
    heading: document.querySelector('h1')?.innerText.trim() ?? '',
    body: document.body.innerText,
    controls: Array.from(document.querySelectorAll('button')).map((button) => ({ text: button.innerText.trim(), disabled: button.disabled })),
    localityDisabled: document.getElementById('checkout-locality')?.disabled ?? null
  })`),
  );
  assert.equal(state.width, expectedWidth);
  assert.ok(state.scrollWidth <= expectedWidth, `Horizontal overflow: ${JSON.stringify(state)}`);
  return state;
}

async function selectTestWard() {
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Chọn phường/xã" && !button.disabled)',
    'ward selector ready',
  );
  await browser.clickText('button', 'Chọn phường/xã');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=option]")).some((option) => option.innerText.trim() === "Phường Ba Đình")',
    'TEST_ONLY ward option',
  );
  await browser.clickText('[role="option"]', 'Phường Ba Đình');
  await browser.waitFor('document.body.innerText.includes("Phường Ba Đình")', 'TEST_ONLY ward selection');
}

try {
  await browser.command('Network.enable');
  browser.on('Network.requestWillBeSent', (event) => {
    const url = new URL(event.request.url);
    if (/^\/api\/orders(?:\/|$)/.test(url.pathname) && event.request.method !== 'GET') {
      paymentMutationRequests.push({ method: event.request.method, path: url.pathname });
    }
  });
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor('location.pathname === "/cart"', 'guest cart URL');
  await browser.waitFor(
    '!document.body.innerText.includes("Đang kiểm tra phiên đăng nhập")',
    'guest cart auth resolution',
  );
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Giỏ hàng"',
    'guest cart before checkout',
  );
  await browser.evaluate('new Promise((resolve) => setTimeout(resolve, 500))');
  assert.ok(
    guestAuthMeRequests <= 4,
    `guest cart should settle after auth resolution, but auth was revalidated ${guestAuthMeRequests} times.`,
  );
  await browser.evaluate(`(async () => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const button = Array.from(document.querySelectorAll('button')).find((item) => item.innerText.trim() === 'Đăng nhập để đặt hàng');
      if (button) { button.click(); return; }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('A populated guest cart must show a clear login entry point.');
  })()`);
  await browser.waitFor(
    'document.body.innerText.includes("Cần đăng nhập để đặt hàng")',
    'guest cart login prompt',
  );
  assert.equal(
    await browser.evaluate('location.pathname'),
    '/cart',
    'Guest cart prompt must not navigate before confirmation.',
  );
  await browser.setViewport(360, 800);
  assert.equal(
    await browser.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),
    true,
    'Guest cart login prompt must fit a 360px viewport.',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Cần đăng nhập để đặt hàng")'),
    true,
    'Guest cart login prompt stays visible at 360px.',
  );
  await browser.setViewport(1280, 800);
  await browser.evaluate(
    `Array.from(document.querySelectorAll('a')).find((link) => link.innerText.trim() === 'Đăng nhập')?.click()`,
  );
  await browser.waitFor('location.pathname === "/login"', 'guest cart checkout entry requires login');
  const cartLoginUrl = await browser.evaluate('location.pathname + location.search');
  assert.match(cartLoginUrl, /returnTo=%2Fcheckout|returnTo=\/checkout/);
  console.log(
    'Cart entry baseline passed: guest cart explains login, then routes with a safe checkout return.',
  );

  await browser.navigate(browserPageUrl);
  await browser.waitFor('location.pathname === "/login"', 'guest safe-return to login');
  const guestUrl = await browser.evaluate('location.pathname + location.search');
  assert.match(guestUrl, /returnTo=%2Fcheckout|returnTo=\/checkout/);
  console.log('Browser baseline passed: guest safe return.');

  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: customerCookie,
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.navigate(`${applicationUrl}${cartLoginUrl}`);
  await browser.waitFor('location.pathname === "/checkout"', 'login safe return from guest cart');
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Rà soát đơn hàng"',
    'checkout review page after login return',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Chưa thể chọn tỉnh/thành")',
    'truthful unavailable-locality state',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Phương thức thanh toán chưa khả dụng")',
    'unavailable payment capability state',
  );
  const desktop = await pageMetrics(1280);
  assert.equal(desktop.path, '/checkout');
  assert.ok(desktop.body.includes('Ghế gỗ thử nghiệm'));
  assert.ok(desktop.body.includes('Phương thức thanh toán chưa khả dụng'));
  assert.equal(desktop.localityDisabled, true);
  assert.equal(
    desktop.controls.some((control) => /đặt hàng|thanh toán/i.test(control.text)),
    false,
  );
  console.log('Browser smoke passed: CUSTOMER unavailable-catalogue desktop state.');

  await browser.setViewport(768, 900);
  const tablet = await pageMetrics(768);
  assert.ok(tablet.body.includes('Chưa thể chọn tỉnh/thành'));
  console.log('Browser smoke passed: tablet layout.');

  await browser.command('Page.reload');
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Rà soát đơn hàng"',
    'checkout direct reload',
  );
  await browser.setViewport(360, 800);
  await browser.waitFor(
    'document.body.innerText.includes("Chưa thể chọn tỉnh/thành")',
    'mobile unavailable-locality state',
  );
  const mobile = await pageMetrics(360);
  assert.ok(mobile.body.includes('Chưa thể chọn tỉnh/thành'));
  console.log('Browser smoke passed: mobile layout.');

  await fetch('http://localhost:3001/__test/localities', { method: 'POST' });
  await browser.setViewport(1280, 800);
  await browser.command('Page.reload');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Chọn tỉnh/thành")',
    'TEST_ONLY locality selector enabled',
  );
  await browser.clickText('button', 'Chọn tỉnh/thành');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=option]")).some((option) => option.innerText.trim() === "TEST_ONLY locality")',
    'TEST_ONLY locality option',
  );
  await browser.clickText('[role="option"]', 'TEST_ONLY locality');
  await selectTestWard();
  await browser.setField('Tên người nhận', 'Khách thử nghiệm');
  await browser.setField('Số liên hệ', '0000000000');
  await browser.setField('Địa chỉ cụ thể', 'TEST_ONLY street');
  await browser.clickText('button', 'Xem phí giao hàng');
  try {
    await browser.waitFor('document.body.innerText.includes("Đang tính phí…")', 'quote loading state');
  } catch (error) {
    console.log(
      'Quote stub diagnostics:',
      JSON.stringify({
        quoteRequests,
        state: await browser.evaluate(
          'JSON.stringify({ locality: document.querySelector("#checkout-locality")?.innerText, buttons: Array.from(document.querySelectorAll("button")).map((button) => ({ text: button.innerText, disabled: button.disabled })), body: document.body.innerText })',
        ),
      }),
    );
    throw error;
  }
  try {
    await browser.waitFor('document.body.innerText.includes("25.110.000 ₫")', 'complete quote breakdown');
  } catch (error) {
    console.log(
      'Quote response diagnostics:',
      JSON.stringify({ quoteRequests, state: await browser.evaluate('document.body.innerText') }),
    );
    throw error;
  }
  assert.equal(quoteRequests, 1);
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Phí nền") && document.body.innerText.includes("Phụ phí nhóm")',
    ),
    true,
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Phương thức thanh toán chưa khả dụng")'),
    true,
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some((button) => /đặt hàng|thanh toán/i.test(button.innerText))',
    ),
    false,
  );
  assert.ok(
    paymentCapabilityRequests > 0,
    'checkout must display payment capability readiness from the backend API.',
  );
  assert.deepEqual(
    paymentMutationRequests,
    [],
    'unavailable capability must not submit an order or charge attempt.',
  );

  await fetch('http://localhost:3001/__test/quote-conflict', { method: 'POST' });
  await browser.clickText('button', 'Xem phí giao hàng');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa tạo được báo giá")',
    'stale quote conflict state',
  );
  assert.equal(
    await browser.evaluate(
      'document.getElementById("checkout-recipient-name")?.value === "Khách thử nghiệm"',
    ),
    true,
    'Quote conflict retains the address draft.',
  );
  assert.equal(quoteRequests, 2);
  console.log(
    'Browser smoke passed: quote loading, payment unavailable state, no order/charge POST, full D-05 breakdown, stale-quote conflict and retained address (responses are TEST_ONLY stubs).',
  );

  await fetch('http://localhost:3001/__test/payment-ready', { method: 'POST' });
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Rà soát đơn hàng"',
    'ready-capability checkout reload',
  );
  await browser.waitFor(
    'document.getElementById("checkout-locality")?.disabled === false',
    'ready-capability locality control',
  );
  await browser.evaluate('document.getElementById("checkout-locality")?.click()');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=option]")).some((option) => option.innerText.trim() === "TEST_ONLY locality")',
    'ready-capability locality option',
  );
  await browser.clickText('[role="option"]', 'TEST_ONLY locality');
  await selectTestWard();
  await browser.setField('Tên người nhận', 'Khách thử nghiệm');
  await browser.setField('Số liên hệ', '0000000000');
  await browser.setField('Địa chỉ cụ thể', 'TEST_ONLY street');
  await browser.clickText('button', 'Xem phí giao hàng');
  await browser.waitFor('document.body.innerText.includes("25.110.000 ₫")', 'initial ready-capability quote');
  await fetch('http://localhost:3001/__test/quote-change', { method: 'POST' });
  await browser.clickText('button', 'Xem phí giao hàng');
  await browser.waitFor('document.body.innerText.includes("25.310.000 ₫")', 'changed ready-capability quote');
  assert.ok(
    (await browser.evaluate('document.body.innerText')).includes('Giá hoặc phí giao hàng đã thay đổi'),
    'changed quote must require an explicit customer review before placement.',
  );
  await browser.clickText('button', 'Xác nhận đơn hàng');
  assert.equal(
    orderPlacementRequests.length,
    0,
    'placement must wait for confirmation of the changed quote.',
  );
  await browser.clickText('button', 'Xác nhận báo giá mới');
  await browser.clickText('button', 'Xác nhận đơn hàng');
  await new Promise((resolve) => setTimeout(resolve, 500));
  await browser.waitFor(
    'document.body.innerText.includes("Lần thử thanh toán đang chờ xác minh")',
    'PENDING handoff display',
  );
  assert.equal(orderPlacementRequests.length, 1);
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("[role=status]")).some((status) => status.innerText.includes("Lần thử thanh toán đang chờ xác minh"))',
    ),
    true,
    'created/pending handoff feedback is announced as an informational status.',
  );
  assert.equal((await browser.evaluate('document.body.innerText')).includes('Đã thanh toán'), false);
  console.log(
    'Browser smoke passed: TEST_ONLY capability-ready changed-quote confirmation, one placement request and explicit pending handoff state.',
  );

  await browser.setField('Tên người nhận', 'Khách thử nghiệm đã sửa');
  await browser.evaluate('new Promise((resolve) => setTimeout(resolve, 200))');
  await browser.clickText('a', 'Quay lại giỏ hàng');
  await browser.waitFor(
    'document.body.innerText.includes("Rời trang khi còn thay đổi?")',
    'dirty address navigation guard',
  );
  assert.equal(await browser.evaluate('Boolean(document.querySelector("[role=dialog]"))'), true);
  console.log('Browser smoke passed: dirty-address navigation guard.');

  console.log(
    'Checkout smoke passed: guest safe return, CUSTOMER quote review, fail-closed catalogue, no fake order/payment actions, responsive layout, and unsaved-address guard (auth/cart/catalogue responses are test stubs).',
  );
} finally {
  await browser.close();
  authStub.closeAllConnections();
  await new Promise((resolve) => authStub.close(resolve));
}
