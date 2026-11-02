import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const browserPageUrl = `${applicationUrl}/checkout`;
const customerCookie = 'checkout-browser-test-session';
let localitiesEnabled = false;
let conflictNextQuote = false;
let quoteRequests = 0;
const testCart = {
  owner: 'CUSTOMER',
  cartId: '670000000000000000000001',
  guestContext: null,
  version: 7,
  items: [{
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
  }],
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
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
  if (request.url === '/api/auth/me') {
    response.writeHead(customer ? 200 : 401);
    response.end(JSON.stringify(customer
      ? { user: { id: '670000000000000000000003', email: 'checkout-browser@example.test', displayName: 'Checkout test', role: 'CUSTOMER' } }
      : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }));
    return;
  }
  if (request.url === '/api/auth/csrf') {
    response.writeHead(customer ? 200 : 401);
    response.end(JSON.stringify(customer
      ? { csrfToken: 'checkout-browser-test-csrf-token-0123456789' }
      : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }));
    return;
  }
  if (request.url === '/api/cart') {
    response.writeHead(200);
    response.end(JSON.stringify(customer ? testCart : {
      ...testCart,
      owner: 'GUEST',
      cartId: '670000000000000000000004',
      guestContext: { state: 'ACTIVE', reason: null },
      items: [],
      eligibleSubtotalVnd: '0',
    }));
    return;
  }
  if (request.url === '/api/checkout/localities') {
    if (!customer) {
      response.writeHead(401);
      response.end(JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }));
      return;
    }
    response.writeHead(localitiesEnabled ? 200 : 503);
    response.end(JSON.stringify(localitiesEnabled
      ? {
        catalogVersion: { id: '670000000000000000000031', sourceVersion: 'TEST_ONLY', effectiveDate: '2026-10-29' },
        localities: [{ id: '670000000000000000000032', code: 'TEST_ONLY-CODE', name: 'TEST_ONLY locality', available: true, baseFeeVnd: '100000' }],
      }
      : { error: { code: 'LOCALITY_CATALOG_UNAVAILABLE', message: 'Danh sách tỉnh/thành hiện chưa sẵn sàng.' } }));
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
      response.end(JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }));
      return;
    }
    quoteRequests += 1;
    if (conflictNextQuote) {
      conflictNextQuote = false;
      response.writeHead(409);
      response.end(JSON.stringify({ error: { code: 'QUOTE_STALE', message: 'Giá, phí hoặc giỏ hàng đã thay đổi. Hãy xem lại báo giá mới trước khi tiếp tục.' } }));
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    response.writeHead(200);
    response.end(JSON.stringify({
      cartId: testCart.cartId,
      cartVersion: testCart.version,
      lines: [{
        lineId: '670000000000000000000041', variantId: testCart.items[0].variantId,
        sku: testCart.items[0].sku, productName: testCart.items[0].productName,
        productSlug: testCart.items[0].productSlug, attributes: testCart.items[0].variantAttributes,
        quantity: '2', unitPriceVnd: '12500000', lineTotalVnd: '25000000', availableQuantity: '8',
        shippingGroup: { id: '670000000000000000000042', code: 'TEST_ONLY-GROUP', name: 'TEST_ONLY group', perUnitSurchargeVnd: '5000', quantityCharged: '2', surchargeTotalVnd: '10000' },
      }],
      shippingAddress: { recipientName: 'Khách thử nghiệm', phone: '0000000000', streetAddress: 'TEST_ONLY street' },
      locality: { id: '670000000000000000000032', sourceLocalityCode: 'TEST_ONLY-CODE', name: 'TEST_ONLY locality', catalogVersionId: '670000000000000000000031' },
      baseFeeVnd: '100000', groupSurchargeVnd: '10000', shippingFeeVnd: '110000', subtotalVnd: '25000000', totalVnd: '25110000',
      revisions: {}, quoteFingerprint: 'a'.repeat(64),
    }));
    return;
  }
  response.writeHead(customer ? 404 : 401);
  response.end(JSON.stringify({ error: { code: customer ? 'NOT_FOUND' : 'AUTHENTICATION_REQUIRED', message: 'Không tìm thấy.' } }));
});

await new Promise((resolve, reject) => {
  authStub.once('error', reject);
  authStub.listen(3001, resolve);
});
const browser = await connectCatalogChrome(applicationUrl, browserPageUrl);

async function pageMetrics(expectedWidth) {
  const state = JSON.parse(await browser.evaluate(`JSON.stringify({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    path: location.pathname,
    heading: document.querySelector('h1')?.innerText.trim() ?? '',
    body: document.body.innerText,
    controls: Array.from(document.querySelectorAll('button')).map((button) => ({ text: button.innerText.trim(), disabled: button.disabled })),
    localityDisabled: document.getElementById('checkout-locality')?.disabled ?? null
  })`));
  assert.equal(state.width, expectedWidth);
  assert.ok(state.scrollWidth <= expectedWidth, `Horizontal overflow: ${JSON.stringify(state)}`);
  return state;
}

try {
  await browser.command('Network.enable');
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.setViewport(1280, 800);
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
  await browser.navigate(browserPageUrl);
  await browser.waitFor('document.querySelector("h1")?.innerText.trim() === "Rà soát đơn hàng"', 'checkout review page');
  await browser.waitFor('document.body.innerText.includes("Chưa thể chọn tỉnh/thành")', 'truthful unavailable-locality state');
  const desktop = await pageMetrics(1280);
  assert.equal(desktop.path, '/checkout');
  assert.ok(desktop.body.includes('Ghế gỗ thử nghiệm'));
  assert.ok(desktop.body.includes('Tính năng đặt hàng và thanh toán chưa khả dụng.'));
  assert.equal(desktop.localityDisabled, true);
  assert.equal(desktop.controls.some((control) => /đặt hàng|thanh toán/i.test(control.text)), false);
  console.log('Browser smoke passed: CUSTOMER unavailable-catalogue desktop state.');

  await browser.setViewport(768, 900);
  const tablet = await pageMetrics(768);
  assert.ok(tablet.body.includes('Chưa thể chọn tỉnh/thành'));
  console.log('Browser smoke passed: tablet layout.');

  await browser.command('Page.reload');
  await browser.waitFor('document.querySelector("h1")?.innerText.trim() === "Rà soát đơn hàng"', 'checkout direct reload');
  await browser.setViewport(360, 800);
  await browser.waitFor('document.body.innerText.includes("Chưa thể chọn tỉnh/thành")', 'mobile unavailable-locality state');
  const mobile = await pageMetrics(360);
  assert.ok(mobile.body.includes('Chưa thể chọn tỉnh/thành'));
  console.log('Browser smoke passed: mobile layout.');

  await fetch('http://localhost:3001/__test/localities', { method: 'POST' });
  await browser.setViewport(1280, 800);
  await browser.command('Page.reload');
  await browser.waitFor('Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Chọn tỉnh/thành")', 'TEST_ONLY locality selector enabled');
  await browser.clickText('button', 'Chọn tỉnh/thành');
  await browser.waitFor('Array.from(document.querySelectorAll("[role=option]")).some((option) => option.innerText.trim() === "TEST_ONLY locality")', 'TEST_ONLY locality option');
  await browser.clickText('[role="option"]', 'TEST_ONLY locality');
  await browser.setField('Tên người nhận', 'Khách thử nghiệm');
  await browser.setField('Số liên hệ', '0000000000');
  await browser.setField('Địa chỉ cụ thể', 'TEST_ONLY street');
  await browser.clickText('button', 'Xem phí giao hàng');
  try {
    await browser.waitFor('document.body.innerText.includes("Đang tính phí…")', 'quote loading state');
  } catch (error) {
    console.log('Quote stub diagnostics:', JSON.stringify({ quoteRequests, state: await browser.evaluate('JSON.stringify({ locality: document.querySelector("#checkout-locality")?.innerText, buttons: Array.from(document.querySelectorAll("button")).map((button) => ({ text: button.innerText, disabled: button.disabled })), body: document.body.innerText })') }));
    throw error;
  }
  try {
    await browser.waitFor('document.body.innerText.includes("25.110.000 ₫")', 'complete quote breakdown');
  } catch (error) {
    console.log('Quote response diagnostics:', JSON.stringify({ quoteRequests, state: await browser.evaluate('document.body.innerText') }));
    throw error;
  }
  assert.equal(quoteRequests, 1);
  assert.equal(await browser.evaluate('document.body.innerText.includes("Phí nền") && document.body.innerText.includes("Phụ phí nhóm")'), true);
  assert.equal(await browser.evaluate('Array.from(document.querySelectorAll("button")).some((button) => /đặt hàng|thanh toán/i.test(button.innerText))'), false);

  await fetch('http://localhost:3001/__test/quote-conflict', { method: 'POST' });
  await browser.clickText('button', 'Xem phí giao hàng');
  await browser.waitFor('document.body.innerText.includes("Chưa tạo được báo giá")', 'stale quote conflict state');
  assert.equal(await browser.evaluate('document.getElementById("checkout-recipient-name")?.value === "Khách thử nghiệm"'), true, 'Quote conflict retains the address draft.');
  assert.equal(quoteRequests, 2);
  console.log('Browser smoke passed: quote loading, full D-05 breakdown, stale-quote conflict and retained address (responses are test stubs).');

  await browser.setField('Tên người nhận', 'Khách thử nghiệm');
  await browser.clickText('a', 'Quay lại giỏ hàng');
  await browser.waitFor('document.body.innerText.includes("Rời trang khi còn thay đổi?")', 'dirty address navigation guard');
  assert.equal(await browser.evaluate('Boolean(document.querySelector("[role=dialog]"))'), true);
  console.log('Browser smoke passed: dirty-address navigation guard.');

  console.log('Checkout smoke passed: guest safe return, CUSTOMER quote review, fail-closed catalogue, no fake order/payment actions, responsive layout, and unsaved-address guard (auth/cart/catalogue responses are test stubs).');
} finally {
  await browser.close();
  authStub.closeAllConnections();
  await new Promise((resolve) => authStub.close(resolve));
}
