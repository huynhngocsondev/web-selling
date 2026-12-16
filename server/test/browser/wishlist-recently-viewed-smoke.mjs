import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CUSTOMER_PRODUCTS_APP_URL || 'http://localhost:5173';
const chromePath = process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const customerA = '6700000000000000000000a1';
const customerB = '6700000000000000000000b2';
const productIds = ['6700000000000000000000c1', '6700000000000000000000c2', '6700000000000000000000c3'];
const productSlug = ['sofa-smoke-a', 'sofa-smoke-b', 'sofa-smoke-c'];
const users = new Map([
  ['a', { id: customerA, email: 'wishlist-a@example.test', displayName: 'Khách hàng A', role: 'CUSTOMER' }],
  ['b', { id: customerB, email: 'wishlist-b@example.test', displayName: 'Khách hàng B', role: 'CUSTOMER' }],
]);
const products = productIds.map((id, index) => ({
  id,
  name: `Ghế thử ${index + 1}`,
  productCode: `SMOKE-${index + 1}`,
  slug: productSlug[index],
  categoryId: '6700000000000000000000cc',
  businessStatus: 'ACTIVE',
  description: 'Sản phẩm chỉ dùng trong smoke test.',
  images: [],
  startingPriceVnd: '12500000',
  hasPriceRange: false,
  variants: [
    {
      id: `6700000000000000000000d${index + 1}`,
      sku: `SMOKE-SKU-${index + 1}`,
      attributes: {},
      priceVnd: '12500000',
      isActive: true,
    },
  ],
}));
const customerOrder = {
  id: '6700000000000000000000e1',
  orderCode: 'TEST_ONLY-CUSTOMER-ORDER-01',
  status: 'PROCESSING',
  version: 1,
  createdAt: '2026-11-12T09:30:00.000Z',
  deadlinePolicyVersion: 'COD_V1',
  paymentExpiresAt: null,
  paymentDueAt: null,
  verificationEndsAt: null,
  subtotalVnd: '12500000',
  shippingFeeVnd: '100000',
  discountVnd: '0',
  totalVnd: '12600000',
  shippingAddress: {
    recipientName: 'Khách hàng A nhận',
    phone: '0900000000',
    streetAddress: '12 Đường Gỗ',
    wardCode: '00001',
    wardName: 'Phường Mẫu',
    localityId: '6700000000000000000000e2',
    localityCode: 'TEST-01',
    localityName: 'Tỉnh Mẫu',
    catalogVersionId: '6700000000000000000000e3',
  },
  shippingRateSnapshot: {
    localityId: '6700000000000000000000e2',
    localityCode: 'TEST-01',
    localityName: 'Tỉnh Mẫu',
    catalogVersionId: '6700000000000000000000e3',
    baseFeeVnd: '100000',
    groupSurchargeVnd: '0',
    totalShippingFeeVnd: '100000',
    rateRevision: 1,
    groupRevisions: [],
    assignmentRevisions: [],
  },
  items: [
    {
      id: '6700000000000000000000e4',
      variantId: products[0].variants[0].id,
      productName: products[0].name,
      sku: products[0].variants[0].sku,
      attributes: {},
      unitPriceVnd: '12500000',
      quantity: '1',
      lineTotalVnd: '12500000',
      shippingGroup: {
        code: 'TEST',
        name: 'Giao thường',
        perUnitSurchargeVnd: '0',
        quantityCharged: '1',
        surchargeTotalVnd: '0',
      },
    },
  ],
  statusHistory: [
    { status: 'PROCESSING', at: '2026-11-12T09:30:00.000Z', actorId: null, reason: 'TEST_ONLY' },
  ],
  paymentSummary: null,
  refundSummary: null,
};
const wishlists = new Map([
  [customerA, new Set()],
  [customerB, new Set()],
]);
const histories = new Map([
  [customerA, new Map()],
  [customerB, new Map()],
]);
const mergeAttempts = new Map();
const mergeRequests = [];
const seenRequests = [];
let allowMergeCommit = false;
let lostResponseAfterCommit = true;

function send(response, status, body, origin) {
  response.setHeader('Access-Control-Allow-Origin', origin || new URL(applicationUrl).origin);
  response.setHeader('Access-Control-Allow-Credentials', 'true');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Vary', 'Origin');
  response.setHeader('Content-Type', 'application/json');
  response.writeHead(status);
  response.end(body === undefined ? '' : JSON.stringify(body));
}

function userFromRequest(request) {
  const cookie = request.headers.cookie || '';
  const key = cookie.includes('auth.sid=customer-a-smoke')
    ? 'a'
    : cookie.includes('auth.sid=customer-b-smoke')
      ? 'b'
      : null;
  return key ? { key, user: users.get(key) } : null;
}

function productById(id) {
  return products.find((product) => product.id === id);
}
function productBySlug(slug) {
  return products.find((product) => product.slug === slug);
}
async function openRecentlyViewed(browser) {
  await browser.waitFor(
    'Array.from(document.querySelectorAll("a")).some(link => new URL(link.href).pathname === "/account")',
    'account navigation link',
  );
  await browser.evaluate(
    `Array.from(document.querySelectorAll('a')).find(link => new URL(link.href).pathname === '/account')?.click()`,
  );
  await browser.waitFor('location.pathname === "/account"', 'customer account dashboard navigation');
  await browser.waitFor(
    'Boolean(document.querySelector(`nav[aria-label="Điều hướng tài khoản"] a[href="/recently-viewed"]`))',
    'account Recently Viewed link',
  );
  await browser.evaluate(
    `document.querySelector('nav[aria-label="Điều hướng tài khoản"] a[href="/recently-viewed"]')?.click()`,
  );
  await browser.waitFor('location.pathname === "/recently-viewed"', 'Recently Viewed internal navigation');
}
function currentHistory(customerId) {
  return [...(histories.get(customerId)?.entries() ?? [])]
    .map(([productId, lastViewedAt]) => ({
      productId,
      lastViewedAt,
      product: productById(productId),
      unavailable: false,
    }))
    .filter((item) => item.product)
    .sort((left, right) => Date.parse(right.lastViewedAt) - Date.parse(left.lastViewedAt))
    .slice(0, 20);
}

const stub = createServer(async (request, response) => {
  seenRequests.push({ method: request.method, url: request.url, cookie: request.headers.cookie || '' });
  const origin = request.headers.origin;
  if (request.method === 'OPTIONS') {
    send(response, 204, undefined, origin);
    return;
  }
  const auth = userFromRequest(request);
  const url = new URL(request.url || '/', 'http://localhost:3001');
  const sendError = (status, code, message) => send(response, status, { error: { code, message } }, origin);

  if (url.pathname === '/api/auth/me') {
    if (!auth) {
      sendError(401, 'AUTHENTICATION_REQUIRED', 'Vui lòng đăng nhập.');
      return;
    }
    send(response, 200, { user: auth.user }, origin);
    return;
  }
  if (url.pathname === '/api/auth/csrf') {
    if (!auth) {
      sendError(401, 'AUTHENTICATION_REQUIRED', 'Vui lòng đăng nhập.');
      return;
    }
    send(response, 200, { csrfToken: 'wishlist-smoke-csrf-token-0123456789' }, origin);
    return;
  }
  if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
    send(response, 204, undefined, origin);
    return;
  }
  if (url.pathname === '/api/cart') {
    sendError(503, 'CART_UNAVAILABLE', 'Giỏ hàng chưa được cấu hình trong smoke test.');
    return;
  }
  if (url.pathname === '/api/orders' && request.method === 'GET') {
    send(
      response,
      200,
      { orders: [customerOrder], page: 1, limit: 10, totalItems: 1, totalPages: 1 },
      origin,
    );
    return;
  }
  if (url.pathname === `/api/orders/${customerOrder.id}` && request.method === 'GET') {
    send(response, 200, { order: customerOrder }, origin);
    return;
  }
  if (url.pathname === '/api/catalog/categories') {
    send(response, 200, { categories: [] }, origin);
    return;
  }
  if (url.pathname === '/api/catalog/products') {
    send(
      response,
      200,
      {
        items: products.map((item) => {
          const summary = { ...item };
          delete summary.description;
          delete summary.variants;
          return summary;
        }),
        page: 1,
        pageSize: 12,
        totalItems: products.length,
        totalPages: 1,
      },
      origin,
    );
    return;
  }
  if (url.pathname.startsWith('/api/catalog/products/by-id/')) {
    const product = productById(url.pathname.split('/').at(-1));
    if (!product) {
      sendError(404, 'CATALOG_NOT_FOUND', 'Không tìm thấy sản phẩm.');
      return;
    }
    send(response, 200, { product }, origin);
    return;
  }
  if (url.pathname.startsWith('/api/catalog/products/')) {
    const product = productBySlug(decodeURIComponent(url.pathname.split('/').at(-1)));
    if (!product) {
      sendError(404, 'CATALOG_NOT_FOUND', 'Không tìm thấy sản phẩm.');
      return;
    }
    send(response, 200, { product }, origin);
    return;
  }
  if (!auth) {
    sendError(401, 'AUTHENTICATION_REQUIRED', 'Vui lòng đăng nhập.');
    return;
  }
  if (
    request.method !== 'GET' &&
    request.headers['x-csrf-token'] !== 'wishlist-smoke-csrf-token-0123456789'
  ) {
    sendError(403, 'CSRF_INVALID', 'Yêu cầu không hợp lệ.');
    return;
  }
  const wishlist = wishlists.get(auth.user.id);
  const history = histories.get(auth.user.id);
  if (url.pathname === '/api/customer/wishlist/status' && request.method === 'GET') {
    const ids = (url.searchParams.get('productIds') || '').split(',').filter(Boolean);
    send(
      response,
      200,
      { items: ids.map((productId) => ({ productId, saved: wishlist.has(productId) })) },
      origin,
    );
    return;
  }
  if (url.pathname === '/api/customer/wishlist' && request.method === 'GET') {
    const items = [...wishlist].map((productId) => ({
      id: productId,
      productId,
      createdAt: new Date().toISOString(),
      product: productById(productId),
      unavailable: false,
    }));
    send(
      response,
      200,
      { items, page: 1, pageSize: 20, totalItems: items.length, totalPages: Math.ceil(items.length / 20) },
      origin,
    );
    return;
  }
  if (url.pathname.startsWith('/api/customer/wishlist/') && request.method === 'PUT') {
    const productId = url.pathname.split('/').at(-1);
    if (!productById(productId)) {
      sendError(404, 'CATALOG_NOT_FOUND', 'Không tìm thấy sản phẩm.');
      return;
    }
    wishlist.add(productId);
    send(response, 200, { productId, product: productById(productId), unavailable: false }, origin);
    return;
  }
  if (url.pathname.startsWith('/api/customer/wishlist/') && request.method === 'DELETE') {
    wishlist.delete(url.pathname.split('/').at(-1));
    send(response, 200, { removed: true }, origin);
    return;
  }
  if (url.pathname === '/api/customer/recently-viewed' && request.method === 'GET') {
    send(response, 200, { items: currentHistory(auth.user.id), version: history.size }, origin);
    return;
  }
  if (url.pathname === '/api/customer/recently-viewed/view' && request.method === 'POST') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { productId } = JSON.parse(body || '{}');
    if (!productById(productId)) {
      sendError(404, 'CATALOG_NOT_FOUND', 'Không tìm thấy sản phẩm.');
      return;
    }
    history.set(productId, new Date().toISOString());
    send(response, 200, { productId, product: productById(productId), unavailable: false }, origin);
    return;
  }
  if (url.pathname === '/api/customer/recently-viewed' && request.method === 'DELETE') {
    history.clear();
    send(response, 200, { cleared: true }, origin);
    return;
  }
  if (url.pathname.startsWith('/api/customer/recently-viewed/') && request.method === 'DELETE') {
    history.delete(url.pathname.split('/').at(-1));
    send(response, 200, { removed: true }, origin);
    return;
  }
  if (url.pathname === '/api/customer/recently-viewed/merge' && request.method === 'POST') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const payload = JSON.parse(body || '{}');
    mergeRequests.push({ owner: auth.user.id, ...payload });
    let attempt = mergeAttempts.get(payload.syncAttemptId);
    const fingerprint = JSON.stringify(payload.items);
    if (!attempt) {
      attempt = { owner: auth.user.id, fingerprint, status: 'PENDING' };
      mergeAttempts.set(payload.syncAttemptId, attempt);
    }
    if (
      attempt.owner !== auth.user.id ||
      attempt.fingerprint !== fingerprint ||
      payload.targetCustomerId !== auth.user.id
    ) {
      sendError(409, 'RECENT_HISTORY_SYNC_CONFLICT', 'Lần đồng bộ không khớp tài khoản.');
      return;
    }
    if (!allowMergeCommit) {
      sendError(503, 'CUSTOMER_PRODUCTS_UNAVAILABLE', 'Lỗi thử nghiệm sau khi gắn chủ sở hữu.');
      return;
    }
    if (attempt.status !== 'COMPLETED') {
      for (const item of payload.items) {
        const old = history.get(item.productId);
        if (!old || Date.parse(item.lastViewedAt) > Date.parse(old))
          history.set(item.productId, item.lastViewedAt);
      }
      attempt.status = 'COMPLETED';
    }
    if (lostResponseAfterCommit) {
      lostResponseAfterCommit = false;
      sendError(503, 'NETWORK_ERROR', 'Phản hồi thử nghiệm bị mất sau commit.');
      return;
    }
    send(
      response,
      200,
      {
        items: currentHistory(auth.user.id),
        version: history.size,
        syncAttemptId: payload.syncAttemptId,
        targetCustomerId: auth.user.id,
      },
      origin,
    );
    return;
  }
  sendError(404, 'NOT_FOUND', `No test fixture for ${request.method} ${url.pathname}`);
});

await new Promise((resolve, reject) => {
  stub.once('error', reject);
  stub.listen(3001, '127.0.0.1', resolve);
});
console.log('Customer-products browser smoke: TEST_ONLY API fixture listening on 3001.');
const userData = await mkdtemp(join(tmpdir(), 'webselling-customer-products-chrome-'));
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--no-first-run',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=9222',
    '--remote-allow-origins=*',
    `--user-data-dir=${userData}`,
    `--app=${applicationUrl}/products`,
  ],
  { stdio: 'ignore', windowsHide: true },
);
console.log('Customer-products browser smoke: launched isolated headless Chrome.');
let browser;

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await fetch('http://localhost:9222/json/version')).ok) {
        ready = true;
        break;
      }
    } catch {
      /* Chrome is starting. */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!ready) throw new Error('Chrome DevTools did not start.');
  console.log('Customer-products browser smoke: Chrome DevTools ready.');
  const targets = await fetch('http://localhost:9222/json/list').then((response) => response.json());
  if (!targets.some((target) => target.type === 'page' && target.url.startsWith(applicationUrl))) {
    await fetch(`http://localhost:9222/json/new?${encodeURIComponent(`${applicationUrl}/products`)}`, {
      method: 'PUT',
    });
  }
  console.log('Customer-products browser smoke: connecting to application tab.');
  browser = await connectCatalogChrome(applicationUrl);
  console.log('Customer-products browser smoke: connected to application tab.');
  await browser.command('Network.enable');
  browser.on('Fetch.requestPaused', async (event) => {
    const url = new URL(event.request.url);
    if (url.port === '3000') url.port = '3001';
    await browser.command('Fetch.continueRequest', { requestId: event.requestId, url: url.toString() });
  });
  await browser.command('Fetch.enable', {
    patterns: [{ urlPattern: '*://localhost:3000/api/*', requestStage: 'Request' }],
  });
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.setViewport(1280, 800);
  await browser.command('Page.reload');
  console.log('Customer-products browser smoke: opening guest product list.');
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Tìm món đồ hợp với không gian sống"',
    'guest product catalog',
  );
  await browser.waitFor(
    'Boolean(document.querySelector(`button[aria-label^="Đăng nhập để yêu thích"]`))',
    'guest authentication resolution',
  );
  assert.equal(
    await browser.evaluate(
      `(() => { const button = document.querySelector('button[aria-label="Đăng nhập để yêu thích Ghế thử 1"]'); return Boolean(button && !button.textContent.trim() && button.querySelector('svg') && button.getAttribute('aria-haspopup') === 'dialog'); })()`,
    ),
    true,
    'Guest product card uses only a heart control that opens a login prompt, without a text row.',
  );
  console.log('Customer-products browser smoke: guest catalog loaded.');
  const guestFavoriteControl = await browser.evaluate(
    `(() => { const button = document.querySelector('button[aria-label^="Đăng nhập để yêu thích"]'); return button ? { label: button.getAttribute('aria-label'), opensDialog: button.getAttribute('aria-haspopup') === 'dialog' } : null; })()`,
  );
  if (!guestFavoriteControl?.opensDialog)
    throw new Error(
      `Guest favorite control missing. Requests: ${JSON.stringify(seenRequests)} DOM: ${await browser.evaluate('document.body.innerText')}`,
    );
  console.log('Customer-products browser smoke: guest favorite control', guestFavoriteControl);
  await browser.evaluate(`document.querySelector('button[aria-label^="Đăng nhập để yêu thích"]')?.click()`);
  await browser.waitFor(
    'document.body.innerText.includes("Cần đăng nhập để lưu yêu thích")',
    'guest favorite login prompt',
  );
  assert.equal(
    await browser.evaluate('location.pathname'),
    '/products',
    'Guest favorite prompt must not navigate away before confirmation.',
  );
  await browser.setViewport(360, 800);
  assert.equal(
    await browser.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),
    true,
    'Guest favorite login prompt must fit a 360px viewport.',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Cần đăng nhập để lưu yêu thích")'),
    true,
    'Guest favorite login prompt stays visible at 360px.',
  );
  await browser.setViewport(1280, 800);
  await browser.evaluate(
    `Array.from(document.querySelectorAll('a')).find((link) => link.innerText.trim() === 'Đăng nhập')?.click()`,
  );
  await browser.waitFor('location.pathname === "/login"', 'guest favorite login guidance');
  assert.match(await browser.evaluate('location.search'), /returnTo=/);
  console.log('Customer-products browser smoke: safe return after favorite prompt passed.');
  await browser.navigate(`${applicationUrl}/wishlist`);
  await browser.waitFor('location.pathname === "/login"', 'guest direct Wishlist route');
  assert.match(await browser.evaluate('location.search'), /wishlist/);
  console.log('Customer-products browser smoke: direct guest Wishlist route passed.');

  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: 'customer-a-smoke',
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.navigate(`${applicationUrl}/products/${productSlug[0]}`);
  await browser.waitFor(
    `document.querySelector('h1')?.innerText.trim() === ${JSON.stringify(products[0].name)}`,
    'customer product detail',
  );
  console.log('Customer-products browser smoke: customer detail loaded.');
  try {
    await browser.waitFor(
      `Array.from(document.querySelectorAll('button')).some(button => button.getAttribute('aria-label') === ${JSON.stringify(`Thêm yêu thích: ${products[0].name}`)} && !button.disabled)`,
      'loaded Wishlist membership',
    );
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; seen API requests: ${JSON.stringify(seenRequests)}; favorite buttons: ${await browser.evaluate('JSON.stringify(Array.from(document.querySelectorAll("button")).map(button => ({ label: button.getAttribute("aria-label"), text: button.innerText, disabled: button.disabled })))')}`,
      { cause: error },
    );
  }
  console.log('Customer-products browser smoke: favorite membership loaded.');
  await browser.clickText('button', 'Yêu thích');
  await browser.waitFor(
    `Array.from(document.querySelectorAll('button')).some(button => button.getAttribute('aria-label') === ${JSON.stringify(`Bỏ yêu thích: ${products[0].name}`)})`,
    'favorite added',
  );
  await browser.navigate(`${applicationUrl}/wishlist`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Sản phẩm yêu thích"',
    'direct Wishlist route',
  );
  assert.equal(
    await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(products[0].name)})`),
    true,
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some(link => new URL(link.href).pathname === "/recently-viewed")',
    ),
    false,
    'Wishlist page does not add a cross-switch link to Recently Viewed.',
  );
  await browser.evaluate(
    `Array.from(document.querySelectorAll('button')).find(button => button.getAttribute('aria-label') === ${JSON.stringify(`Bỏ yêu thích: ${products[0].name}`)})?.click()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Bạn chưa lưu sản phẩm nào")',
    'Wishlist empty state after remove',
  );
  await browser.clickText('a', 'Khám phá sản phẩm');
  await browser.waitFor('location.pathname === "/products"', 'return to catalog from empty Wishlist');
  await browser.waitFor(
    `Array.from(document.querySelectorAll('button')).some(button => button.getAttribute('aria-label') === ${JSON.stringify(`Thêm yêu thích: ${products[0].name}`)} && !button.disabled)`,
    'catalog card favorite action',
  );
  assert.equal(
    await browser.evaluate(
      `(() => { const button = Array.from(document.querySelectorAll('button')).find(item => item.getAttribute('aria-label') === ${JSON.stringify(`Thêm yêu thích: ${products[0].name}`)}); return Boolean(button && !button.textContent.trim() && button.querySelector('svg')); })()`,
    ),
    true,
    'Catalog card has no separate text favorite row.',
  );
  await browser.evaluate(
    `Array.from(document.querySelectorAll('button')).find(button => button.getAttribute('aria-label') === ${JSON.stringify(`Thêm yêu thích: ${products[0].name}`)})?.click()`,
  );
  await browser.waitFor(
    `Array.from(document.querySelectorAll('button')).some(button => button.getAttribute('aria-label') === ${JSON.stringify(`Bỏ yêu thích: ${products[0].name}`)})`,
    'favorite saved from catalog card',
  );
  await browser.navigate(`${applicationUrl}/wishlist`);
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(products[0].name)})`,
    'saved card after reload',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Sản phẩm yêu thích"',
    'Wishlist reload',
  );
  await browser.navigate(`${applicationUrl}/account`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Tài khoản của tôi"',
    'personal account hub',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('nav[aria-label="Điều hướng tài khoản"] a')).some(link => link.innerText.includes('Sản phẩm vừa xem'))`,
    ),
    true,
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('nav[aria-label="Điều hướng tài khoản"] a')).some(link => link.innerText.includes('Sản phẩm yêu thích'))`,
    ),
    true,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Danh sách yêu thích") && document.body.innerText.includes("Sản phẩm vừa xem")',
    'account saved-product previews',
  );

  await browser.navigate(`${applicationUrl}/orders`);
  try {
    await browser.waitFor(
      `document.body.innerText.includes(${JSON.stringify(customerOrder.orderCode)})`,
      'customer order list',
    );
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; seen API requests: ${JSON.stringify(seenRequests.slice(-20))}; body: ${await browser.evaluate('document.body.innerText')}`,
      { cause: error },
    );
  }
  const ordersBody = await browser.evaluate('document.body.innerText');
  for (const field of [customerOrder.orderCode, 'Ngày tạo', 'Trạng thái', 'Tổng tiền', 'Xem đơn hàng'])
    assert.ok(ordersBody.includes(field), `Customer order list must retain ${field}.`);
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('a')).some(link => link.innerText.trim() === 'Quay lại tài khoản' && new URL(link.href).pathname === '/account')`,
    ),
    true,
  );
  const orderListMetrics = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth })',
    ),
  );
  assert.ok(orderListMetrics.scrollWidth <= orderListMetrics.width);
  await browser.navigate(`${applicationUrl}/orders/${customerOrder.id}`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.includes("Đơn hàng TEST_ONLY-CUSTOMER-ORDER-01")',
    'customer order detail',
  );
  const detailBody = await browser.evaluate('document.body.innerText');
  for (const field of [
    customerOrder.shippingAddress.recipientName,
    customerOrder.shippingAddress.phone,
    customerOrder.shippingAddress.streetAddress,
    'SKU:',
    'Địa chỉ giao hàng',
    'Lịch sử đơn hàng',
    'Thanh toán',
  ])
    assert.ok(detailBody.includes(field), `Customer order detail must retain ${field}.`);
  await browser.command('Page.reload');
  await browser.waitFor('document.body.innerText.includes("12 Đường Gỗ")', 'customer order detail reload');
  await browser.setViewport(360, 800);
  const orderMobile = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth })',
    ),
  );
  assert.ok(
    orderMobile.scrollWidth <= orderMobile.width,
    `Customer order detail overflows: ${JSON.stringify(orderMobile)}`,
  );

  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.navigate(`${applicationUrl}/products/${productSlug[0]}`);
  await browser.waitFor(
    `Boolean(localStorage.getItem('webselling:recently-viewed:v1')?.includes(${JSON.stringify(productIds[0])}))`,
    'guest history stored locally',
  );
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: 'customer-a-smoke',
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.command('Page.reload');
  await browser.waitFor(
    `document.querySelector('h1')?.innerText.trim() === ${JSON.stringify(products[0].name)}`,
    'customer session ready',
  );
  for (let attempt = 0; attempt < 100 && mergeRequests.length < 1; attempt += 1)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(mergeRequests.length >= 1);
  const originalAttempt = mergeRequests[0];
  assert.ok(
    mergeRequests.every(
      (request) =>
        request.syncAttemptId === originalAttempt.syncAttemptId &&
        JSON.stringify(request.items) === JSON.stringify(originalAttempt.items),
    ),
  );
  await openRecentlyViewed(browser);
  await browser.waitFor(
    'document.body.innerText.includes("Lịch sử trên thiết bị chưa được đồng bộ")',
    'owner-bound merge failure message',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some(link => new URL(link.href).pathname === "/wishlist")',
    ),
    false,
    'Recently Viewed page does not add a cross-switch link to Wishlist.',
  );

  const requestsBeforeBReturns = mergeRequests.length;
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: 'customer-b-smoke',
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Sản phẩm vừa xem"',
    'Account B Recently Viewed page',
  );
  const customerBPage = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ path: location.pathname, heading: document.querySelector("h1")?.innerText.trim(), body: document.body.innerText })',
    ),
  );
  assert.equal(
    customerBPage.path,
    '/recently-viewed',
    `Account B route changed: ${JSON.stringify(customerBPage)}`,
  );
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(requestsBeforeBReturns, mergeRequests.length, 'B must not submit A pending snapshot.');

  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.navigate(`${applicationUrl}/products/${productSlug[1]}`);
  await browser.waitFor(
    `Boolean(localStorage.getItem('webselling:recently-viewed:v1')?.includes(${JSON.stringify(productIds[1])}))`,
    'new guest view stays outside A snapshot',
  );
  allowMergeCommit = true;
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: 'customer-a-smoke',
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.command('Page.reload');
  await browser.waitFor(
    `document.querySelector('h1')?.innerText.trim() === ${JSON.stringify(products[1].name)}`,
    'A session restored on new detail',
  );
  for (let attempt = 0; attempt < 100 && mergeRequests.length <= requestsBeforeBReturns; attempt += 1)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(mergeRequests.length > requestsBeforeBReturns);
  assert.ok(
    mergeRequests
      .slice(requestsBeforeBReturns)
      .every(
        (request) =>
          request.syncAttemptId === originalAttempt.syncAttemptId &&
          JSON.stringify(request.items) === JSON.stringify(originalAttempt.items),
      ),
  );
  await openRecentlyViewed(browser);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const retryErrorBody = await browser.evaluate('document.body.innerText');
  assert.match(
    retryErrorBody,
    /Lịch sử trên thiết bị chưa được đồng bộ/,
    `Expected the retryable merge message. Body: ${retryErrorBody}; requests: ${JSON.stringify(mergeRequests)}`,
  );
  assert.equal(mergeAttempts.get(originalAttempt.syncAttemptId)?.status, 'COMPLETED');

  await browser.command('Page.reload');
  for (
    let attempt = 0;
    attempt < 100 &&
    !mergeRequests.some((request) => request.syncAttemptId !== originalAttempt.syncAttemptId);
    attempt += 1
  )
    await new Promise((resolve) => setTimeout(resolve, 50));
  const followUp = mergeRequests.find((request) => request.syncAttemptId !== originalAttempt.syncAttemptId);
  assert.ok(followUp, 'A replays the committed attempt then sends a separate follow-up snapshot.');
  assert.deepEqual(
    followUp.items.map((item) => item.productId),
    [productIds[1]],
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(products[0].name)}) && document.body.innerText.includes(${JSON.stringify(products[1].name)})`,
    'merged account history',
  );
  const cardActions = JSON.parse(
    await browser.evaluate(`JSON.stringify((() => {
    const heart = document.querySelector('button[aria-label="Thêm yêu thích: ${products[1].name}"]');
    const remove = document.querySelector('button[aria-label="Bỏ khỏi lịch sử xem: ${products[1].name}"]');
    if (!heart || !remove) return null;
    const heartRect = heart.getBoundingClientRect(); const removeRect = remove.getBoundingClientRect();
    return { sameRow: Math.abs(heartRect.top - removeRect.top) < 2, opposite: removeRect.left < heartRect.left,
      iconOnly: !heart.textContent.trim() && !remove.textContent.trim(), heartX: heartRect.x, heartY: heartRect.y, removeX: removeRect.x, removeY: removeRect.y };
  })())`),
  );
  assert.ok(
    cardActions?.sameRow && cardActions.opposite && cardActions.iconOnly,
    `Heart and remove-X actions must share one row at opposite sides: ${JSON.stringify(cardActions)}`,
  );
  await browser.evaluate(
    `document.querySelector('button[aria-label="Bỏ khỏi lịch sử xem: ${products[1].name}"]')?.click()`,
  );
  await browser.waitFor(
    `!document.body.innerText.includes(${JSON.stringify(products[1].name)})`,
    'remove Recently Viewed item with X action',
  );
  const responsive = [];
  for (const width of [1280, 768, 360]) {
    await browser.setViewport(width, 800);
    responsive.push(
      JSON.parse(
        await browser.evaluate(
          'JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth })',
        ),
      ),
    );
  }
  assert.deepEqual(
    responsive.map((state) => state.width),
    [1280, 768, 360],
  );
  assert.ok(
    responsive.every((state) => state.scrollWidth <= state.width),
    `Unexpected horizontal overflow: ${JSON.stringify(responsive)}`,
  );
  await browser.evaluate('document.querySelector(\'a[href^="/products/"]\')?.focus()');
  assert.equal(
    await browser.evaluate('document.activeElement?.matches(":focus-visible")'),
    true,
    'Product links keep a visible keyboard focus state.',
  );
  console.log(
    'Wishlist/Recently Viewed smoke passed: guest login return, owner-scoped Wishlist, A→failure→B isolation→A retry, lost-ack replay, separate follow-up snapshot, direct routes and responsive focus checks (API fixtures are TEST_ONLY).',
  );
} finally {
  if (browser) await browser.close();
  if (process.platform === 'win32' && chrome.pid) {
    spawnSync('taskkill.exe', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    chrome.kill();
  }
  stub.closeAllConnections();
  await new Promise((resolve) => stub.close(resolve));
  await new Promise((resolve) => setTimeout(resolve, 500));
  try {
    await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.warn(
      'Could not remove isolated Chrome profile:',
      error instanceof Error ? error.message : String(error),
    );
  }
}
