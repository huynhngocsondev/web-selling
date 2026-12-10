import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

async function reservePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return port;
}

const appPort = await reservePort();
const devtoolsPort = await reservePort();
const appUrl = `http://127.0.0.1:${appPort}`;
const devtoolsUrl = `http://127.0.0.1:${devtoolsPort}`;
const chromeExecutable =
  process.env.CHROME_EXECUTABLE || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profileDirectory = await mkdtemp(join(tmpdir(), 'webselling-checkout-live-api-'));

process.env.CLIENT_ORIGIN = appUrl;
process.env.CHROME_DEVTOOLS_URL = devtoolsUrl;

const {
  addCheckoutCartLine,
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  getCheckoutApiTestBaseUrl,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
} = await import('../helpers/checkout-api.js');
const { seedTestOnlyOrder, seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const { createCheckoutQuote } = await import('../../src/checkout/quote-service.js');
const { createInternalOrder } = await import('../../src/orders/order-service.js');
const Order = (await import('../../src/models/Order.js')).default;
const User = (await import('../../src/models/User.js')).default;
const ShippingRate = (await import('../../src/models/ShippingRate.js')).default;
const Variant = (await import('../../src/models/Variant.js')).default;
const InventoryBalance = (await import('../../src/models/InventoryBalance.js')).default;
const InventoryIssue = (await import('../../src/models/InventoryIssue.js')).default;
const InventoryReservation = (await import('../../src/models/InventoryReservation.js')).default;
const { connectCatalogChrome } = (await import('./catalog-browser-cdp.mjs')) as {
  connectCatalogChrome(
    applicationUrl: string,
    exactTargetUrl: string,
  ): Promise<{
    command(method: string, params?: Record<string, unknown>): Promise<any>;
    evaluate(expression: string): Promise<any>;
    waitFor(expression: string, label: string): Promise<void>;
    setField(label: string, value: string): Promise<void>;
    clickText(selector: string, text: string): Promise<void>;
    navigate(url: string): Promise<void>;
    setViewport(width: number, height?: number): Promise<void>;
    pressKey(key: string, code: string, windowsVirtualKeyCode: number): Promise<void>;
    on(method: string, handler: (params: any) => void): void;
    close(): void;
  }>;
};

let apiStarted = false;
let vite: ChildProcess | undefined;
let chrome: ChildProcess | undefined;
let browser: Awaited<ReturnType<typeof connectCatalogChrome>> | undefined;

async function waitFor(check: () => Promise<boolean>, label: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function stopOwnedChild(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
  await Promise.race([
    new Promise<void>((resolveExit) => child.once('exit', () => resolveExit())),
    delay(5_000),
  ]);
}

async function assertNoOverflow(width: number): Promise<void> {
  await browser!.setViewport(width, width === 768 ? 900 : 800);
  const result = JSON.parse(
    await browser!.evaluate(
      'JSON.stringify({ width: innerWidth, scroll: document.documentElement.scrollWidth })',
    ),
  );
  assert.equal(result.width, width);
  assert.ok(result.scroll <= width, `Horizontal overflow at ${width}px: ${JSON.stringify(result)}`);
}

async function setSessionCookie(cookie: string): Promise<void> {
  const separator = cookie.indexOf('=');
  assert.ok(separator > 0, 'Test auth session must have a cookie pair.');
  await browser!.command('Network.deleteCookies', { name: 'auth.sid', url: getCheckoutApiTestBaseUrl() });
  await browser!.command('Network.setCookie', {
    name: cookie.slice(0, separator),
    value: cookie.slice(separator + 1),
    url: getCheckoutApiTestBaseUrl(),
    httpOnly: true,
    sameSite: 'Lax',
  });
}

async function selectDefaultWard(): Promise<void> {
  await browser!.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Chọn phường/xã" && !button.disabled)',
    'ward selector ready',
  );
  await browser!.clickText('button', 'Chọn phường/xã');
  await browser!.waitFor(
    `Array.from(document.querySelectorAll('[role="option"]')).some((option) => option.innerText.trim() === "Phường Ba Đình")`,
    'TEST_ONLY ward option',
  );
  await browser!.clickText('[role="option"]', 'Phường Ba Đình');
  await browser!.waitFor('document.body.innerText.includes("Phường Ba Đình")', 'TEST_ONLY ward selection');
}

async function clickDialogButton(text: string): Promise<void> {
  await browser!.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const button = dialog && Array.from(dialog.querySelectorAll('button')).find((item) => item.innerText.trim() === ${JSON.stringify(text)});
    if (!button) throw new Error('Confirmation action not found: ' + ${JSON.stringify(text)});
    button.click();
  })()`);
}

async function chooseFilterOption(triggerId: string, optionText: string): Promise<void> {
  await browser!.evaluate(`document.getElementById(${JSON.stringify(triggerId)})?.click()`);
  await browser!.waitFor(
    `Array.from(document.querySelectorAll('[role="option"]')).some((option) => option.innerText.trim() === ${JSON.stringify(optionText)})`,
    `${triggerId} option`,
  );
  await browser!.clickText('[role="option"]', optionText);
}

async function clickSearchSubmit(inputId: string): Promise<void> {
  const point = JSON.parse(
    await browser!.evaluate(
      `JSON.stringify((() => { const button = document.getElementById(${JSON.stringify(inputId)})?.form?.querySelector('button[type=submit]'); if (!button) throw new Error('Search submit button is missing.'); const rect = button.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; })())`,
    ),
  ) as { x: number; y: number };
  await browser!.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
}

async function startIsolatedClientAndBrowser(apiUrl: string): Promise<void> {
  if (!existsSync(chromeExecutable))
    throw new Error('Chrome executable is not available for the isolated live-API smoke.');
  const repoRoot = resolve(process.cwd(), '..');
  const clientDirectory = resolve(repoRoot, 'client');
  const viteEntry = resolve(repoRoot, 'node_modules/vite/bin/vite.js');
  vite = spawn(
    process.execPath,
    [viteEntry, '--host', '127.0.0.1', '--port', String(appPort), '--strictPort'],
    {
      cwd: clientDirectory,
      env: { ...process.env, VITE_API_BASE_URL: apiUrl },
      stdio: 'ignore',
    },
  );
  await waitFor(async () => {
    try {
      return (await fetch(`${appUrl}/`)).status === 200;
    } catch {
      return false;
    }
  }, 'isolated Vite client');

  chrome = spawn(
    chromeExecutable,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${devtoolsPort}`,
      '--remote-allow-origins=*',
      `--user-data-dir=${profileDirectory}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  await waitFor(async () => {
    try {
      return Boolean(
        (
          await fetch(`${devtoolsUrl}/json/version`).then(
            (response) => response.json() as Promise<{ Browser?: string }>,
          )
        ).Browser,
      );
    } catch {
      return false;
    }
  }, 'isolated Chrome DevTools');
  const response = await fetch(`${devtoolsUrl}/json/new?${appUrl}/checkout`, { method: 'PUT' });
  assert.equal(response.ok, true, 'Chrome must open a page for the isolated client.');
  browser = await connectCatalogChrome(appUrl, `${appUrl}/checkout`);
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
}

async function openIsolatedPage(url: string): Promise<void> {
  browser?.close();
  const response = await fetch(`${devtoolsUrl}/json/new?${url}`, { method: 'PUT' });
  assert.equal(response.ok, true, `Chrome must open the isolated route ${url}.`);
  browser = await connectCatalogChrome(appUrl, url);
  await browser.command('Network.enable');
}

try {
  assert.ok(
    process.env.MONGODB_TEST_URI && process.env.AUTH_TEST_DATABASE,
    'Provide the guarded checkout _test database environment.',
  );
  await startCheckoutApiTest();
  apiStarted = true;
  const apiUrl = getCheckoutApiTestBaseUrl();
  await startIsolatedClientAndBrowser(apiUrl);

  const [customer, staff, admin] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('ADMIN'),
  ]);
  const [customerSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email),
    loginCheckoutUser(staff.email),
    loginCheckoutUser(admin.email),
  ]);
  const shipping = await seedTestOnlyShippingFixture({
    actorId: String(admin._id),
    localityCode: '01',
    baseFeeVnd: 100_000n,
    groupSurchargeVnd: 5_000n,
  });
  const variant = await createCheckoutVariant();
  const unassignedVariant = await createCheckoutVariant();
  const unassignedVariantDocument = await Variant.findById(unassignedVariant.variantId).exec();
  assert.ok(unassignedVariantDocument);
  assert.equal(unassignedVariantDocument.shippingGroupId, null);
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}`,
    'PATCH',
    {
      shippingGroupId: shipping.shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  const cart = await addCheckoutCartLine(String(customer._id), variant.variantId);

  await browser!.waitFor('location.pathname === "/login"', 'guest checkout safe return');
  assert.match(
    await browser!.evaluate('location.pathname + location.search'),
    /returnTo=%2Fcheckout|returnTo=\/checkout/,
  );

  await browser!.command('Network.setCookie', {
    name: 'auth.sid',
    value: customerSession.cookie.slice(customerSession.cookie.indexOf('=') + 1),
    url: apiUrl,
    httpOnly: true,
    sameSite: 'Lax',
  });
  await browser!.setViewport(1280, 800);
  await browser!.navigate(`${appUrl}/checkout`);
  await browser!.waitFor(
    'document.querySelector("h1")?.innerText.trim() === "Rà soát đơn hàng"',
    'real CUSTOMER checkout route',
  );
  await browser!.waitFor(
    `document.body.innerText.includes(${JSON.stringify(variant.sku)})`,
    'real customer cart DTO',
  );
  await browser!.waitFor(
    'document.getElementById("checkout-save-default-address") !== null',
    'default-address opt-in',
  );
  assert.equal(await browser!.evaluate('document.getElementById("checkout-recipient-name")?.value'), '');
  assert.equal(
    await browser!.evaluate('document.getElementById("checkout-save-default-address")?.checked'),
    false,
  );
  await browser!.clickText('button', 'Chọn tỉnh/thành');
  const localityName = 'TEST_ONLY locality fixture';
  await browser!.waitFor(
    `Array.from(document.querySelectorAll('[role="option"]')).some((option) => option.innerText.trim() === ${JSON.stringify(localityName)})`,
    'TEST_ONLY locality option',
  );
  await browser!.pressKey('ArrowDown', 'ArrowDown', 40);
  await browser!.pressKey('Enter', 'Enter', 13);
  await browser!.waitFor(
    `document.body.innerText.includes(${JSON.stringify(localityName)})`,
    'keyboard locality selection',
  );
  await selectDefaultWard();
  await browser!.setField('Tên người nhận', 'TEST_ONLY browser recipient');
  await browser!.setField('Số liên hệ', '0000000000');
  await browser!.setField('Địa chỉ cụ thể', 'TEST_ONLY browser street');
  await browser!.clickText('button', 'Xem phí giao hàng');
  await browser!.waitFor(
    'document.body.innerText.includes("251.100.000 ₫") || document.body.innerText.includes("25.110.000 ₫")',
    'real quote total',
  );
  const quoteBody = await browser!.evaluate('document.body.innerText');
  assert.ok(quoteBody.includes('100.000 ₫'));
  assert.ok(quoteBody.includes('10.000 ₫'));
  assert.ok(quoteBody.includes('Thanh toán khi nhận hàng'));
  assert.ok(quoteBody.includes('Xác nhận đơn hàng'));
  await assertNoOverflow(1280);
  await assertNoOverflow(768);
  await assertNoOverflow(360);
  console.log(
    'Live API browser: CUSTOMER checkout → verified TEST_ONLY locality → backend quote; no public order/payment action.',
  );

  await setSessionCookie(customerSession.cookie);
  await openIsolatedPage(`${appUrl}/orders`);
  await browser!.waitFor(
    'document.body.innerText.includes("Chưa có đơn hàng")',
    'real empty CUSTOMER order list',
  );
  await assertNoOverflow(1280);
  await assertNoOverflow(768);
  await assertNoOverflow(360);

  let interceptedOrderList = false;
  const unavailableResponse = Buffer.from(
    JSON.stringify({ error: { code: 'TEMPORARY_FAILURE', message: 'Thử lại sau.' } }),
  ).toString('base64');
  const pausedOrderListRequest = new Promise<any>((resolveRequest) => {
    browser!.on('Fetch.requestPaused', (params) => {
      const requestPath = new URL(params.request.url).pathname;
      if (params.request.method === 'GET' && requestPath === '/api/orders') {
        if (!interceptedOrderList) {
          interceptedOrderList = true;
          resolveRequest(params);
        }
        void browser!.command('Fetch.fulfillRequest', {
          requestId: params.requestId,
          responseCode: 503,
          responseHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Access-Control-Allow-Origin', value: appUrl },
            { name: 'Access-Control-Allow-Credentials', value: 'true' },
            { name: 'Vary', value: 'Origin' },
          ],
          body: unavailableResponse,
        });
      } else {
        void browser!.command('Fetch.continueRequest', { requestId: params.requestId });
      }
    });
  });
  await browser!.command('Fetch.enable', {
    patterns: [{ urlPattern: `${apiUrl}/api/orders*`, requestStage: 'Request' }],
  });
  await browser!.command('Page.reload');
  await pausedOrderListRequest;
  await browser!.waitFor(
    'document.body.innerText.includes("Đang tải đơn hàng")',
    'real order-list loading state',
  );
  try {
    await browser!.waitFor(
      'document.body.innerText.includes("Chưa tải được đơn hàng")',
      'real order-list retryable error state',
    );
  } catch (error) {
    console.error(
      'Real order-list retry debug:',
      await browser!.evaluate(
        'JSON.stringify({ url: location.pathname + location.search, body: document.body?.innerText, search: location.search, listRequests: performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => name.includes("/api/orders")) })',
      ),
    );
    throw error;
  }
  await browser!.command('Fetch.disable');
  await browser!.clickText('button', 'Thử lại');
  await browser!.waitFor(
    'document.body.innerText.includes("Chưa có đơn hàng")',
    'order-list retry recovers through real API',
  );

  await runDefaultShippingAddressBrowserChecks();

  const quoteInput = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY browser recipient',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY browser street',
    localityId: shipping.localityId,
    wardCode: '00004',
  };
  const quote = await createCheckoutQuote(String(customer._id), quoteInput);
  console.log('Live API browser: internal order fixture is ready; moving to CUSTOMER order history.');
  const customerOrder = await createInternalOrder(
    String(customer._id),
    quoteInput,
    quote.quoteFingerprint,
    'live-api-browser-order-key-001',
  );
  console.log(`Live API browser: internal order committed (${customerOrder.status}).`);
  await setSessionCookie(customerSession.cookie);
  await openIsolatedPage(`${appUrl}/orders`);
  await browser!.waitFor(
    `document.body.innerText.includes(${JSON.stringify(customerOrder.orderCode)})`,
    'real owner-scoped order list',
  );
  await assertNoOverflow(1280);
  await assertNoOverflow(768);
  await assertNoOverflow(360);
  await browser!.clickText('a', 'Xem đơn hàng');
  await browser!.waitFor(
    'document.body.innerText.includes("Địa chỉ giao hàng")',
    'real customer order detail',
  );
  await browser!.command('Page.reload');
  await browser!.waitFor(
    `document.body.innerText.includes(${JSON.stringify(customerOrder.orderCode)})`,
    'real customer detail reload',
  );
  await assertNoOverflow(1280);
  await assertNoOverflow(768);
  await assertNoOverflow(360);

  const cancelOrder = await Order.findById(customerOrder.id).exec();
  const cancelReservation = await InventoryReservation.findOne({ orderId: customerOrder.id }).exec();
  const cancelBalance = await InventoryBalance.findOne({ variantId: variant.variantId }).exec();
  assert.ok(cancelOrder && cancelReservation && cancelBalance);
  await Order.updateOne({ _id: cancelOrder._id, status: 'PENDING_PAYMENT' }, { $inc: { version: 1 } }).exec();
  await browser!.clickText('button', 'Yêu cầu hủy đơn');
  await browser!.waitFor(
    'document.body.innerText.includes("Yêu cầu hủy đơn?")',
    'real cancellation confirmation',
  );
  await browser!.clickText('button', 'Hủy đơn hàng');
  await browser!.waitFor(
    'document.body.innerText.includes("Đơn hàng đã thay đổi hoặc hết hạn")',
    'stale cancellation error is announced',
  );
  assert.equal((await Order.findById(cancelOrder._id).exec())?.status, 'PENDING_PAYMENT');
  assert.equal(await InventoryIssue.countDocuments({ orderId: cancelOrder._id }), 0);
  assert.equal((await InventoryReservation.findById(cancelReservation._id).exec())?.status, 'HELD');
  const unchangedBalance = await InventoryBalance.findOne({ variantId: variant.variantId }).exec();
  assert.equal(unchangedBalance?.onHand, cancelBalance.onHand);
  assert.equal(unchangedBalance?.reserved, cancelBalance.reserved);

  await browser!.waitFor(
    'document.body.innerText.includes("Yêu cầu hủy đơn")',
    'cancellation action restored after conflict reload',
  );
  await browser!.clickText('button', 'Yêu cầu hủy đơn');
  await browser!.waitFor(
    'document.body.innerText.includes("Yêu cầu hủy đơn?")',
    'retry cancellation confirmation',
  );
  await browser!.clickText('button', 'Hủy đơn hàng');
  await browser!.waitFor(
    'document.body.innerText.includes("Đã hủy đơn hàng") || document.body.innerText.includes("Đã hủy")',
    'real cancellation result',
  );
  console.log(
    'Live API browser: internal TEST_ONLY order visible through real owner APIs; cancellation UI calls real API.',
  );

  await setSessionCookie(staffSession.cookie);
  await openIsolatedPage(`${appUrl}/orders`);
  await browser!.waitFor(
    'document.body.innerText.includes("Bạn không có quyền")',
    'STAFF order-route denial',
  );
  console.log('Live API browser: STAFF is denied the CUSTOMER order route.');

  await setSessionCookie('auth.sid=expired-checkout-browser-session');
  await openIsolatedPage(`${appUrl}/orders`);
  await browser!.waitFor('location.pathname === "/login"', 'expired/unknown session returns to login');
  assert.match(
    await browser!.evaluate('location.pathname + location.search'),
    /returnTo=%2Forders|returnTo=\/orders/,
  );

  await setSessionCookie(adminSession.cookie);
  const liveAdminLocalitiesResponse = await checkoutApiRequest(
    '/api/admin/shipping/localities',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(liveAdminLocalitiesResponse.status, 200);
  const liveAdminLocalitiesBody = (await liveAdminLocalitiesResponse.json()) as {
    available: boolean;
    localities: unknown[];
  };
  assert.equal(
    liveAdminLocalitiesBody.available,
    true,
    'Guarded TEST_ONLY catalogue should be available to the test ADMIN.',
  );
  assert.ok(liveAdminLocalitiesBody.localities.length > 0);
  await openIsolatedPage(`${appUrl}/admin/shipping`);
  try {
    await browser!.waitFor(
      'document.body.innerText.includes("TEST_ONLY locality fixture")',
      'real Admin shipping catalogue/rate list',
    );
  } catch (error) {
    console.error(
      'Admin shipping live-browser debug:',
      await browser!.evaluate(
        'JSON.stringify({ url: location.pathname + location.search, body: document.body?.innerText, apiRequests: performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => name.includes("/api/admin/shipping")) })',
      ),
    );
    throw error;
  }
  await browser!.waitFor(
    'document.body.innerText.includes("TEST_ONLY shipping group fixture")',
    'real Admin shipping group list',
  );
  await assertNoOverflow(1280);
  await assertNoOverflow(768);
  await assertNoOverflow(360);
  await browser!.setViewport(1280, 800);
  await browser!.clickText('button', 'Sửa phí');
  await browser!.waitFor('document.body.innerText.includes("Sửa phí giao hàng")', 'Admin rate editor dialog');
  await browser!.setField('Phí nền (VND)', '125000');
  await browser!.clickText('button', 'Lưu cấu hình');
  await browser!.waitFor(
    'document.body.innerText.includes("Đã cập nhật phí giao hàng")',
    'Admin rate saved through the API',
  );
  assert.equal((await ShippingRate.findById(shipping.shippingRateId).exec())?.baseFeeVnd, 125_000n);
  assert.equal(
    (await Order.findById(customerOrder.id).exec())?.shippingFeeVnd,
    110_000n,
    'Existing order shipping snapshots are immutable after a rate change.',
  );

  await openIsolatedPage(`${appUrl}/admin/catalog/products/${unassignedVariantDocument.productId}`);
  await browser!.waitFor(
    `document.body.innerText.includes(${JSON.stringify(unassignedVariant.sku)})`,
    'real SKU editor with unassigned shipping group',
  );
  assert.equal(
    await browser!.evaluate('document.body.innerText.includes("Chưa chọn nhóm vận chuyển")'),
    true,
  );
  await browser!.clickText('button', 'Sửa');
  await browser!.waitFor(
    'document.body.innerText.includes("Sửa biến thể SKU")',
    'unassigned SKU edit dialog',
  );
  await browser!.clickText('button', 'Chưa chọn nhóm vận chuyển');
  await browser!.waitFor(
    'Array.from(document.querySelectorAll("[role=option]")).some((option) => option.innerText.includes("TEST_ONLY shipping group fixture"))',
    'real shipping group option',
  );
  await browser!.clickText('[role="option"]', 'TEST_ONLY shipping group fixture');
  await browser!.clickText('button', 'Lưu biến thể');
  await browser!.waitFor(
    'document.body.innerText.includes("Đã cập nhật biến thể.")',
    'SKU shipping group assignment saved through API',
  );
  assert.equal(
    String((await Variant.findById(unassignedVariant.variantId).exec())?.shippingGroupId),
    shipping.shippingGroupId,
  );

  const now = new Date();
  const fulfillmentFixture = await seedTestOnlyOrder({
    customerId: String(customer._id),
    orderCode: 'BROWSER-D06-001',
    idempotencyKey: 'browser-d06-fixture-key',
    status: 'PROCESSING',
    reservationStatus: 'ALLOCATED',
    items: [
      {
        variantId: variant.variantId,
        sku: variant.sku,
        productName: variant.productName,
        unitPriceVnd: 12_500_000n,
        quantity: 2n,
        groupCode: 'TEST_ONLY',
        groupName: 'TEST_ONLY group',
        perUnitSurchargeVnd: 5_000n,
      },
    ],
    shippingAddress: {
      recipientName: 'customer',
      phone: '0000000000',
      streetAddress: 'street',
      localityId: shipping.localityId,
      catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 25_000_000n,
    baseFeeVnd: 100_000n,
    groupSurchargeVnd: 10_000n,
    now,
  });
  await Order.updateOne(
    { _id: fulfillmentFixture.orderId },
    {
      $set: {
        statusHistory: [
          {
            status: 'CONFIRMED',
            at: new Date(now.getTime() - 60_000),
            actorId: customer._id,
            reason: 'TEST_ONLY payment-confirmed fixture',
          },
          { status: 'PROCESSING', at: now, actorId: admin._id, reason: 'TEST_ONLY fulfillment fixture' },
        ],
      },
    },
  ).exec();
  const d06Detail = await checkoutApiRequest(
    `/api/admin/orders/${fulfillmentFixture.orderId}`,
    'GET',
    undefined,
    adminSession,
  );
  const d06Snapshot = (await d06Detail.json()) as {
    order: {
      status: string;
      shippingEligible: boolean;
      statusHistory: Array<{ status: string }>;
      items: Array<{ id: string; quantity: string }>;
    };
  };
  assert.equal(d06Detail.status, 200);
  assert.equal(
    d06Snapshot.order.shippingEligible,
    true,
    'D-06 fixture must represent a PROCESSING order with valid allocated reservations.',
  );
  await browser!.setViewport(1280, 800);
  await openIsolatedPage(`${appUrl}/admin/orders`);
  await browser!.waitFor(
    'document.body.innerText.includes("TEST_ONLY-BROWSER-D06-001")',
    'real Admin order list',
  );
  const adminOrderListRequests: string[] = [];
  browser!.on('Network.requestWillBeSent', (params: any) => {
    if (params.request.method !== 'GET') return;
    const requestUrl = new URL(params.request.url);
    if (requestUrl.pathname === '/api/admin/orders') adminOrderListRequests.push(requestUrl.href);
  });
  const orderRowsBeforeDraft = await browser!.evaluate('document.querySelectorAll("tbody tr").length');
  const orderUrlBeforeDraft = await browser!.evaluate('location.search');
  const orderRequestsBeforeDraft = adminOrderListRequests.length;
  await browser!.setField('Tìm theo mã đơn', 'BROWSER-D06-001');
  await chooseFilterOption('admin-order-status', 'Đang chuẩn bị');
  const fixtureDate = now.toISOString().slice(0, 10);
  await browser!.setField('Tạo từ ngày', fixtureDate);
  await browser!.setField('Tạo đến ngày', fixtureDate);
  await delay(350);
  assert.equal(
    await browser!.evaluate('location.search'),
    orderUrlBeforeDraft,
    'Editing live Admin order filter fields does not update the URL.',
  );
  assert.equal(
    await browser!.evaluate('document.querySelectorAll("tbody tr").length'),
    orderRowsBeforeDraft,
    'Editing live Admin order filter fields does not filter the list.',
  );
  assert.equal(
    adminOrderListRequests.length,
    orderRequestsBeforeDraft,
    'Editing live Admin order filter fields makes no search request.',
  );
  const orderSearchButton = JSON.parse(
    await browser!.evaluate(
      'JSON.stringify((() => { const button = document.getElementById("admin-order-search")?.form?.querySelector("button[type=submit]"); if (!button) throw new Error("Admin order Search button is missing."); const rect = button.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; })())',
    ),
  ) as { x: number; y: number };
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: orderSearchButton.x,
    y: orderSearchButton.y,
  });
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: orderSearchButton.x,
    y: orderSearchButton.y,
    button: 'left',
    clickCount: 1,
  });
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: orderSearchButton.x,
    y: orderSearchButton.y,
    button: 'left',
    clickCount: 1,
  });
  await waitFor(
    async () => adminOrderListRequests.length === orderRequestsBeforeDraft + 1,
    'one real Admin order list query after full-form submit',
  );
  await browser!.waitFor(
    'new URLSearchParams(location.search).get("q") === "BROWSER-D06-001" && new URLSearchParams(location.search).get("status") === "PROCESSING" && document.querySelectorAll("tbody tr").length === 1',
    'live Admin order full-form search result',
  );
  const appliedAdminOrderRequest = new URL(adminOrderListRequests.at(-1)!);
  assert.equal(appliedAdminOrderRequest.searchParams.get('q'), 'BROWSER-D06-001');
  assert.equal(appliedAdminOrderRequest.searchParams.get('status'), 'PROCESSING');
  assert.equal(appliedAdminOrderRequest.searchParams.get('from'), fixtureDate);
  assert.equal(appliedAdminOrderRequest.searchParams.get('to'), fixtureDate);
  console.log(
    'Live API browser: Admin order text/status/date filters apply together in one real API request.',
  );
  await assertNoOverflow(1280);
  await assertNoOverflow(768);
  await assertNoOverflow(360);
  await browser!.clickText('a', 'Mở đơn');
  try {
    await browser!.waitFor(
      'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Xác nhận giao hàng")',
      'real eligible Admin fulfillment detail',
    );
  } catch (error) {
    console.error(
      'Admin D-06 detail debug:',
      await browser!.evaluate(
        'JSON.stringify({ url: location.pathname + location.search, body: document.body?.innerText })',
      ),
    );
    throw error;
  }
  await browser!.command('Page.reload');
  await browser!.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Xác nhận giao hàng")',
    'direct Admin fulfillment detail reload',
  );
  await assertNoOverflow(1280);
  await assertNoOverflow(768);
  await assertNoOverflow(360);
  await browser!.setViewport(1280, 800);

  const balanceBeforeConflict = await InventoryBalance.findOne({ variantId: variant.variantId }).exec();
  const reservationBeforeConflict = await InventoryReservation.findOne({
    orderId: fulfillmentFixture.orderId,
  }).exec();
  assert.ok(balanceBeforeConflict && reservationBeforeConflict);
  await Order.updateOne(
    { _id: fulfillmentFixture.orderId, status: 'PROCESSING' },
    { $inc: { version: 1 } },
  ).exec();
  await browser!.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Xác nhận giao hàng")',
    'D-06 action before stale confirmation',
  );
  await browser!.clickText('button', 'Xác nhận giao hàng');
  await browser!.waitFor(
    'document.body.innerText.includes("Ghi sổ xuất kho và xác nhận giao hàng?")',
    'stale D-06 confirmation',
  );
  await clickDialogButton('Ghi sổ và xác nhận giao hàng');
  try {
    await browser!.waitFor(
      'document.body.innerText.includes("Đơn hàng đã thay đổi")',
      'stale D-06 conflict is announced',
    );
  } catch (error) {
    console.error('D-06 conflict page:', await browser!.evaluate('document.body.innerText'));
    throw error;
  }
  const orderAfterConflict = await Order.findById(fulfillmentFixture.orderId).exec();
  const balanceAfterConflict = await InventoryBalance.findOne({ variantId: variant.variantId }).exec();
  const reservationAfterConflict = await InventoryReservation.findById(reservationBeforeConflict._id).exec();
  assert.equal(orderAfterConflict?.status, 'PROCESSING');
  assert.equal(await InventoryIssue.countDocuments({ orderId: fulfillmentFixture.orderId }), 0);
  assert.equal(balanceAfterConflict?.onHand, balanceBeforeConflict.onHand);
  assert.equal(balanceAfterConflict?.reserved, balanceBeforeConflict.reserved);
  assert.equal(reservationAfterConflict?.status, reservationBeforeConflict.status);

  await browser!.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Xác nhận giao hàng")',
    'D-06 action remains available after conflict reload',
  );
  await browser!.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await browser!.clickText('button', 'Xác nhận giao hàng');
  await browser!.waitFor(
    'document.body.innerText.includes("Ghi sổ xuất kho và xác nhận giao hàng?")',
    'D-06 stock confirmation dialog',
  );
  assert.equal(await browser!.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'), true);
  assert.equal(
    await browser!.evaluate('document.querySelector("[role=dialog]")?.contains(document.activeElement)'),
    true,
    'D-06 confirmation keeps keyboard focus inside the dialog.',
  );
  await browser!.evaluate('new Promise((resolve) => setTimeout(resolve, 100))');
  const activeDialogAnimations = await browser!.evaluate(
    'JSON.stringify(document.querySelector("[role=dialog]")?.getAnimations({ subtree: true }).map((animation) => ({ tag: animation.effect?.target?.tagName, className: animation.effect?.target?.className, duration: animation.effect?.getComputedTiming().duration, state: animation.playState })) ?? [])',
  );
  assert.equal(
    JSON.parse(activeDialogAnimations).length,
    0,
    `Confirmation has no motion under reduced-motion preference: ${activeDialogAnimations}`,
  );
  await browser!.pressKey('Escape', 'Escape', 27);
  await browser!.waitFor('!document.querySelector("[role=dialog]")', 'Escape closes D-06 confirmation');
  await browser!.waitFor(
    'document.activeElement?.innerText.trim() === "Xác nhận giao hàng"',
    'D-06 focus restoration',
  );
  assert.equal(
    await browser!.evaluate('document.activeElement?.innerText.trim() === "Xác nhận giao hàng"'),
    true,
    'Closing the D-06 dialog restores focus to its trigger.',
  );
  await browser!.clickText('button', 'Xác nhận giao hàng');
  await browser!.waitFor(
    'document.body.innerText.includes("Ghi sổ xuất kho và xác nhận giao hàng?")',
    'D-06 confirmation reopened',
  );
  await clickDialogButton('Ghi sổ và xác nhận giao hàng');
  await browser!.waitFor(
    'document.body.innerText.includes("Xác nhận đã giao")',
    'real D-06 transaction response',
  );
  await browser!.clickText('button', 'Xác nhận đã giao');
  await browser!.waitFor(
    'document.body.innerText.includes("Xác nhận giao hoàn tất?")',
    'completion confirmation',
  );
  await clickDialogButton('Xác nhận đã giao');
  await browser!.waitFor('document.body.innerText.includes("Đã hoàn tất")', 'completed order status');
  console.log(
    'Live API browser: CUSTOMER quote/order/cancel, STAFF denial, Admin shipping, and D-06 fulfillment use the real isolated Express API.',
  );

  async function runDefaultShippingAddressBrowserChecks(): Promise<void> {
    const uncheckedCustomer = await createCheckoutUser('CUSTOMER');
    const uncheckedSession = await loginCheckoutUser(uncheckedCustomer.email);
    await addCheckoutCartLine(String(uncheckedCustomer._id), variant.variantId);
    await setSessionCookie(uncheckedSession.cookie);
    await openIsolatedPage(`${appUrl}/checkout`);
    await browser!.setViewport(1280, 800);
    await browser!.waitFor(
      'document.getElementById("checkout-save-default-address") !== null',
      'empty default-address checkout',
    );
    assert.equal(await browser!.evaluate('document.getElementById("checkout-recipient-name")?.value'), '');
    assert.equal(
      await browser!.evaluate('document.getElementById("checkout-save-default-address")?.checked'),
      false,
    );
    const uncheckedBrowserRequests: Array<{ method: string; path: string; postData?: string }> = [];
    browser!.on('Network.requestWillBeSent', (event) => {
      const url = new URL(event.request.url);
      if (url.pathname === '/api/auth/customer/default-shipping-address' || url.pathname === '/api/orders') {
        uncheckedBrowserRequests.push({
          method: event.request.method,
          path: url.pathname,
          postData: event.request.postData,
        });
      }
    });
    await browser!.clickText('button', 'Chọn tỉnh/thành');
    await browser!.waitFor(
      `Array.from(document.querySelectorAll('[role="option"]')).some((option) => option.innerText.trim() === ${JSON.stringify(localityName)})`,
      'unchecked customer locality option',
    );
    await browser!.pressKey('ArrowDown', 'ArrowDown', 40);
    await browser!.pressKey('Enter', 'Enter', 13);
    await selectDefaultWard();
    await browser!.setField('Tên người nhận', 'TEST_ONLY unchecked recipient');
    await browser!.setField('Số liên hệ', '0000000000');
    await browser!.setField('Địa chỉ cụ thể', 'TEST_ONLY unchecked street');
    await browser!.clickText('button', 'Xem phí giao hàng');
    await browser!.waitFor(
      'document.body.innerText.includes("Xác nhận đơn hàng")',
      'unchecked customer quote',
    );
    await browser!.waitFor(
      'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Xác nhận đơn hàng" && !button.disabled)',
      'enabled COD placement action',
    );
    await browser!.clickText('button', 'Xác nhận đơn hàng');
    await browser!.waitFor(
      'document.body.innerText.includes("Đơn hàng đã được xác nhận")',
      'COD order without default-address opt-in',
    );
    const uncheckedOrderRequest = uncheckedBrowserRequests.find(
      (request) => request.path === '/api/orders' && request.method === 'POST',
    );
    assert.ok(uncheckedOrderRequest, 'The CUSTOMER order must be created through the real checkout API.');
    assert.equal(
      JSON.parse(uncheckedOrderRequest.postData ?? '{}').streetAddress,
      'TEST_ONLY unchecked street',
    );
    assert.equal(
      uncheckedBrowserRequests.some(
        (request) =>
          request.path === '/api/auth/customer/default-shipping-address' && request.method === 'PUT',
      ),
      false,
      'Unchecked default-address opt-in must not issue a save request.',
    );
    const uncheckedAddressResponse = await checkoutApiRequest(
      '/api/auth/customer/default-shipping-address',
      'GET',
      undefined,
      uncheckedSession,
    );
    assert.equal(uncheckedAddressResponse.status, 200);
    assert.deepEqual(await uncheckedAddressResponse.json(), { address: null });
    const uncheckedStoredAddress = await browser!.evaluate(
      'JSON.stringify([localStorage, sessionStorage].map((storage) => Object.values(storage)))',
    );
    assert.equal(uncheckedStoredAddress.includes('TEST_ONLY unchecked street'), false);
    const uncheckedOrder = await Order.findOne({ customerId: uncheckedCustomer._id }).exec();
    assert.equal(uncheckedOrder?.shippingAddress.streetAddress, 'TEST_ONLY unchecked street');
    await assertNoOverflow(1280);
    await assertNoOverflow(768);
    await assertNoOverflow(360);
    console.log(
      'Live API browser: COD order succeeds without saving an unchecked default address; address remains order-local and absent from Web Storage.',
    );

    const saveCustomer = await createCheckoutUser('CUSTOMER');
    const saveSession = await loginCheckoutUser(saveCustomer.email);
    await addCheckoutCartLine(String(saveCustomer._id), variant.variantId);
    const staleDefaultAddress = {
      recipientName: 'TEST_ONLY saved recipient',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY saved street',
      localityId: '670000000000000000000099',
      wardCode: '00004',
    };
    await User.updateOne(
      { _id: saveCustomer._id },
      { $set: { defaultShippingAddress: staleDefaultAddress } },
    ).exec();
    await setSessionCookie(saveSession.cookie);
    await openIsolatedPage(`${appUrl}/checkout`);
    await browser!.setViewport(1280, 800);
    await browser!.waitFor(
      'document.getElementById("checkout-recipient-name")?.value === "TEST_ONLY saved recipient" && document.body.innerText.includes("Cần chọn lại tỉnh/thành")',
      'saved address preload with stale locality',
    );
    assert.equal(
      await browser!.evaluate('document.getElementById("checkout-phone")?.value'),
      staleDefaultAddress.phone,
    );
    assert.equal(
      await browser!.evaluate('document.getElementById("checkout-street")?.value'),
      staleDefaultAddress.streetAddress,
    );
    assert.equal(
      await browser!.evaluate('document.getElementById("checkout-save-default-address")?.checked'),
      false,
    );
    await browser!.command('Page.reload');
    await browser!.waitFor(
      'document.getElementById("checkout-recipient-name")?.value === "TEST_ONLY saved recipient" && document.body.innerText.includes("Cần chọn lại tỉnh/thành")',
      'saved default address survives checkout reload',
    );
    const addressBrowserRequests: Array<{ method: string; path: string; postData?: string }> = [];
    browser!.on('Network.requestWillBeSent', (event) => {
      const url = new URL(event.request.url);
      if (url.pathname === '/api/auth/customer/default-shipping-address' || url.pathname === '/api/orders') {
        addressBrowserRequests.push({
          method: event.request.method,
          path: url.pathname,
          postData: event.request.postData,
        });
      }
    });
    await browser!.setField('Tên người nhận', 'TEST_ONLY edited recipient');
    await browser!.setField('Số liên hệ', '0912345678');
    await browser!.setField('Địa chỉ cụ thể', 'TEST_ONLY edited street');
    await browser!.clickText('button', 'Chọn tỉnh/thành');
    await browser!.waitFor(
      `Array.from(document.querySelectorAll('[role="option"]')).some((option) => option.innerText.trim() === ${JSON.stringify(localityName)})`,
      'available locality replacing stale default',
    );
    await browser!.pressKey('ArrowDown', 'ArrowDown', 40);
    await browser!.pressKey('Enter', 'Enter', 13);
    await selectDefaultWard();
    await browser!.evaluate('document.getElementById("checkout-save-default-address")?.click()');
    assert.equal(
      await browser!.evaluate('document.getElementById("checkout-save-default-address")?.checked'),
      true,
    );
    await browser!.clickText('button', 'Xem phí giao hàng');
    await browser!.waitFor(
      'document.body.innerText.includes("Xác nhận đơn hàng")',
      'opted-in customer quote',
    );
    await browser!.waitFor(
      'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Xác nhận đơn hàng" && !button.disabled)',
      'enabled opted-in COD placement action',
    );
    let interceptedAddressPutCount = 0;
    const failedAddressResponse = Buffer.from(
      JSON.stringify({
        error: { code: 'TEMPORARY_FAILURE', message: 'Tạm thời chưa lưu được địa chỉ. Hãy thử lại.' },
      }),
    ).toString('base64');
    browser!.on('Fetch.requestPaused', (event) => {
      const requestUrl = new URL(event.request.url);
      if (
        event.request.method === 'PUT' &&
        requestUrl.pathname === '/api/auth/customer/default-shipping-address'
      ) {
        interceptedAddressPutCount += 1;
        if (interceptedAddressPutCount === 1) {
          void browser!.command('Fetch.fulfillRequest', {
            requestId: event.requestId,
            responseCode: 503,
            responseHeaders: [
              { name: 'Content-Type', value: 'application/json' },
              { name: 'Access-Control-Allow-Origin', value: appUrl },
              { name: 'Access-Control-Allow-Credentials', value: 'true' },
              { name: 'Vary', value: 'Origin' },
            ],
            body: failedAddressResponse,
          });
        } else {
          void browser!.command('Fetch.continueRequest', { requestId: event.requestId });
        }
      } else {
        void browser!.command('Fetch.continueRequest', { requestId: event.requestId });
      }
    });
    await browser!.command('Fetch.enable', {
      patterns: [
        { urlPattern: `${apiUrl}/api/auth/customer/default-shipping-address*`, requestStage: 'Request' },
      ],
    });
    await browser!.clickText('button', 'Xác nhận đơn hàng');
    await browser!.waitFor(
      'document.body.innerText.includes("Đơn hàng đã được xác nhận") && document.body.innerText.includes("Đơn hàng đã tạo nhưng chưa lưu được địa chỉ mặc định")',
      'order success is separate from failed default-address save',
    );
    assert.equal(interceptedAddressPutCount, 1);
    assert.equal(
      addressBrowserRequests.filter((request) => request.path === '/api/orders' && request.method === 'POST')
        .length,
      1,
    );
    const orderRequestBody = JSON.parse(
      addressBrowserRequests.find((request) => request.path === '/api/orders' && request.method === 'POST')
        ?.postData ?? '{}',
    );
    assert.equal(orderRequestBody.streetAddress, 'TEST_ONLY edited street');
    const unchangedDefault = await User.findById(saveCustomer._id).lean().exec();
    assert.equal(unchangedDefault?.defaultShippingAddress?.streetAddress, staleDefaultAddress.streetAddress);
    await assertNoOverflow(1280);
    await assertNoOverflow(768);
    await assertNoOverflow(360);
    await browser!.clickText('button', 'Thử lưu lại');
    await browser!.waitFor(
      'document.body.innerText.includes("Đã lưu địa chỉ mặc định")',
      'default-address retry success',
    );
    assert.equal(interceptedAddressPutCount, 2);
    const updatedDefault = await User.findById(saveCustomer._id).lean().exec();
    assert.equal(updatedDefault?.defaultShippingAddress?.recipientName, 'TEST_ONLY edited recipient');
    assert.equal(updatedDefault?.defaultShippingAddress?.phone, '0912345678');
    assert.equal(updatedDefault?.defaultShippingAddress?.streetAddress, 'TEST_ONLY edited street');
    const storedAddress = await browser!.evaluate(
      'JSON.stringify([localStorage, sessionStorage].map((storage) => Object.values(storage)))',
    );
    assert.equal(storedAddress.includes('TEST_ONLY edited street'), false);
    await browser!.command('Fetch.disable');
    await assertNoOverflow(1280);
    await assertNoOverflow(768);
    await assertNoOverflow(360);
    console.log(
      'Live API browser: stale locality is cleared, opted-in address saves only after COD success, save failure is retryable, and order/address state stays distinct.',
    );
  }
} finally {
  browser?.close();
  await stopOwnedChild(chrome);
  await stopOwnedChild(vite);
  if (apiStarted) await stopCheckoutApiTest();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rm(profileDirectory, { recursive: true, force: true });
      break;
    } catch (error) {
      if (attempt === 4) throw error;
      await delay(500);
    }
  }
}
