import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CART_APP_URL || 'http://localhost:5174';
const variantSlug = process.env.CART_PRODUCT_SLUG;
const shortageProductSlug = process.env.CART_SHORTAGE_PRODUCT_SLUG;
const pendingProductSlug = process.env.CART_PENDING_PRODUCT_SLUG;
assert.ok(variantSlug, 'Set CART_PRODUCT_SLUG from the guarded cart fixture.');
assert.ok(
  shortageProductSlug && pendingProductSlug,
  'Set stock-state product slugs from the guarded cart fixture.',
);
const customerAEmail = process.env.CART_CUSTOMER_A_EMAIL;
const customerBEmail = process.env.CART_CUSTOMER_B_EMAIL;
const staffEmail = process.env.CART_STAFF_EMAIL;
const adminEmail = process.env.CART_ADMIN_EMAIL;
const customerPassword = process.env.CART_FIXTURE_PASSWORD;
assert.ok(
  customerAEmail?.endsWith('@example.test') &&
    customerBEmail?.endsWith('@example.test') &&
    staffEmail?.endsWith('@example.test') &&
    adminEmail?.endsWith('@example.test') &&
    customerPassword,
  'Set test-only CUSTOMER A/B, STAFF and ADMIN credentials from the guarded cart fixture.',
);
const screenshotDirectory = process.env.CART_SCREENSHOT_DIR;
if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });
const browser = await connectCatalogChrome(applicationUrl);
const apiResponses = [];
const requestMethods = new Map();
let secondBrowser;

async function capture(name) {
  if (!screenshotDirectory) return;
  try {
    await browser.command('Page.bringToFront');
    const result = await browser.command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    const path = resolve(screenshotDirectory, name);
    await writeFile(path, Buffer.from(result.data, 'base64'));
  } catch (error) {
    console.error(
      `Screenshot capture failed (${name}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

browser.on('Network.requestWillBeSent', (event) => {
  requestMethods.set(event.requestId, event.request.method);
});

browser.on('Network.responseReceived', (event) => {
  const url = new URL(event.response.url);
  if (url.pathname === '/api/cart' || url.pathname.startsWith('/api/cart/items/')) {
    apiResponses.push({
      method: requestMethods.get(event.requestId),
      path: url.pathname,
      status: event.response.status,
    });
  }
});

async function changeStockFixture(kind, onHand, openingStatus) {
  process.env.CART_STOCK_KIND = kind;
  process.env.CART_STOCK_ON_HAND = onHand;
  process.env.CART_STOCK_STATUS = openingStatus;
  changeMainFixture('set-stock');
  delete process.env.CART_STOCK_KIND;
  delete process.env.CART_STOCK_ON_HAND;
  delete process.env.CART_STOCK_STATUS;
}

async function clickHeaderCart(page = browser) {
  const before = await page.evaluate('location.pathname + location.search');
  await page.evaluate(`(() => {
    const button = Array.from(document.querySelectorAll('button')).find((item) => item.getAttribute('aria-label')?.startsWith('Giỏ hàng'));
    if (!button) throw new Error('Header cart trigger was not found at ' + location.href + '; buttons=' + JSON.stringify(Array.from(document.querySelectorAll('button')).map((item) => ({ text: item.innerText, label: item.getAttribute('aria-label') }))));
    button.click();
  })()`);
  await page.waitFor('Boolean(document.querySelector("[data-slot=sheet-content]"))', 'cart drawer opens');
  assert.equal(
    await page.evaluate('location.pathname + location.search'),
    before,
    'Opening the header cart does not navigate.',
  );
}

async function closeCartDrawer(page = browser) {
  await page.evaluate(`document.querySelector('button[aria-label="Đóng giỏ hàng"]')?.click()`);
  await page.waitFor('!document.querySelector("[data-slot=sheet-content]")', 'cart drawer closes');
}

async function assertNoOverflow(label, expectedWidth) {
  const size = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })',
    ),
  );
  assert.equal(size.viewport, expectedWidth);
  assert.ok(size.document <= expectedWidth, `${label} overflows horizontally: ${JSON.stringify(size)}`);
}

async function waitForSuccessfulCartPutCount(count, label) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (
      apiResponses.filter((response) => response.method === 'PUT' && response.status === 200).length >= count
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${label}; cart responses ${JSON.stringify(apiResponses)}.`);
}

async function openSecondTab(url) {
  const devtoolsUrl = process.env.CHROME_DEVTOOLS_URL || 'http://localhost:9222';
  const version = await fetch(`${devtoolsUrl}/json/version`).then((response) => response.json());
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const target = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('Timed out creating a second isolated cart tab.')),
      10_000,
    );
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== 1) return;
      clearTimeout(timeout);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result.targetId);
    });
    socket.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url } }));
  });
  socket.close();
  return connectCatalogChrome(applicationUrl, url);
}

async function fillLoginForm(page, email, password) {
  await page.evaluate(`(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [id, value] of [["login-email", ${JSON.stringify(email)}], ["login-password", ${JSON.stringify(password)}]]) {
      const field = document.getElementById(id);
      if (!(field instanceof HTMLInputElement)) throw new Error('Login input is not available: ' + id);
      setter.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
}

async function loginThroughForm(page, email, failFirst = false, expectedLanding = '/') {
  await page.navigate(`${applicationUrl}/login`);
  await page.waitFor('Boolean(document.getElementById("login-email"))', 'login form for cart identity test');
  if (failFirst) {
    const apiBase = process.env.VITE_API_BASE_URL || 'http://localhost:3001';
    const failedLogin = await page.evaluate(`(async () => {
      const csrfResponse = await fetch(${JSON.stringify(apiBase)} + '/api/auth/csrf', { credentials: 'include' });
      const csrf = await csrfResponse.json();
      const loginResponse = await fetch(${JSON.stringify(apiBase)} + '/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.csrfToken },
        body: JSON.stringify({ email: ${JSON.stringify(email)}, password: 'intentionally incorrect cart-test password' }),
      });
      const response = await fetch(${JSON.stringify(apiBase)} + '/api/cart', { credentials: 'include' });
      const cart = await response.json();
      return { loginStatus: loginResponse.status, cartStatus: response.status, owner: cart.owner, count: cart.items?.length };
    })()`);
    assert.deepEqual(failedLogin, { loginStatus: 401, cartStatus: 200, owner: 'GUEST', count: 1 });
  }
  await fillLoginForm(page, email, customerPassword);
  await page.evaluate('document.querySelector("form")?.requestSubmit()');
  try {
    await page.waitFor(
      `location.pathname === ${JSON.stringify(expectedLanding)}`,
      'successful role login return',
    );
  } catch (error) {
    const state = await page.evaluate(
      'JSON.stringify({ location: location.href, text: document.body.innerText })',
    );
    console.error(state);
    throw error;
  }
}

async function addProductToCurrentCart(page, quantity = '1', productSlug = variantSlug) {
  await page.navigate(`${applicationUrl}/products/${encodeURIComponent(productSlug)}`);
  await page.waitFor(
    'Boolean(document.getElementById("product-cart-quantity"))',
    'cart-enabled product detail',
  );
  await page.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thêm vào giỏ" && !button.disabled)',
    'current identity cart readiness',
  );
  await page.evaluate(`(() => {
    const quantity = document.getElementById('product-cart-quantity');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(quantity, ${JSON.stringify(quantity)});
    quantity.dispatchEvent(new Event('input', { bubbles: true }));
    quantity.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await page.clickText('button', 'Thêm vào giỏ');
  await page.waitFor('document.body.innerText.includes("Đã thêm sản phẩm")', 'cart product addition');
  if (await page.evaluate('Boolean(document.querySelector("[data-slot=sheet-content]"))'))
    await closeCartDrawer(page);
}

function changeMainFixture(mode) {
  const scriptPath = resolve(process.cwd(), 'server/test/browser/cart-fixtures.mjs');
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './server/test/helpers/setup-env.ts',
      '--import',
      './server/test/helpers/setup-cart-env.ts',
      scriptPath,
      mode,
    ],
    { cwd: process.cwd(), env: process.env, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `Guarded cart fixture update failed (${mode}): ${result.stderr}`);
}

async function loginAccountAndBroadcast(page, email, expectedRole = 'CUSTOMER') {
  const apiBaseUrl = process.env.VITE_API_BASE_URL || 'http://localhost:3001';
  const result = await page.evaluate(`(async () => {
    const apiBase = ${JSON.stringify(apiBaseUrl)};
    const csrfResponse = await fetch(apiBase + '/api/auth/csrf', { credentials: 'include' });
    const csrfBody = await csrfResponse.json();
    const loginResponse = await fetch(apiBase + '/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfBody.csrfToken },
      body: JSON.stringify({ email: ${JSON.stringify(email)}, password: ${JSON.stringify(customerPassword)} }),
    });
    const loginBody = await loginResponse.json();
    if (loginResponse.ok) {
      const channel = new BroadcastChannel('webselling-auth-state');
      channel.postMessage({ type: 'AUTH_CHANGED' });
      channel.close();
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    return { status: loginResponse.status, role: loginBody.user?.role };
  })()`);
  assert.deepEqual(result, { status: 200, role: expectedRole });
}

async function setCartQuantityFromTab(page, quantity) {
  const apiBaseUrl = process.env.VITE_API_BASE_URL || 'http://localhost:3001';
  return page.evaluate(`(async () => {
    const apiBase = ${JSON.stringify(apiBaseUrl)};
    const csrfResponse = await fetch(apiBase + '/api/auth/csrf', { credentials: 'include' });
    const csrfBody = await csrfResponse.json();
    const cartResponse = await fetch(apiBase + '/api/cart', { credentials: 'include' });
    const cart = await cartResponse.json();
    const line = cart.items?.[0];
    if (!line) throw new Error('Guest cart has no line to update from the second tab.');
    const response = await fetch(apiBase + '/api/cart/items/' + encodeURIComponent(line.variantId), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfBody.csrfToken },
      body: JSON.stringify({ expectedOwner: cart.owner, expectedCartId: cart.cartId, expectedVersion: cart.version, quantity: ${JSON.stringify(quantity)} }),
    });
    return { status: response.status, body: response.ok ? undefined : await response.json() };
  })()`);
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/products/${encodeURIComponent(variantSlug)}`);
  await browser.waitFor(
    'document.querySelector("h1") && Boolean(document.getElementById("product-cart-quantity"))',
    'eligible product detail',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thêm vào giỏ" && !button.disabled)',
    'guest cart provider readiness',
  );
  await browser.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const reducedMotion = JSON.parse(
    await browser.evaluate(`JSON.stringify({
    enabled: matchMedia('(prefers-reduced-motion: reduce)').matches,
    buttonDuration: getComputedStyle(Array.from(document.querySelectorAll('button')).find((button) => button.innerText.trim() === 'Thêm vào giỏ')).transitionDuration,
    inputDuration: getComputedStyle(document.getElementById('product-cart-quantity')).transitionDuration,
  })`),
  );
  assert.equal(reducedMotion.enabled, true);
  const durationsInMilliseconds = [
    ...reducedMotion.buttonDuration.split(', '),
    ...reducedMotion.inputDuration.split(', '),
  ].map((duration) => {
    const value = Number.parseFloat(duration);
    return duration.trim().endsWith('ms') ? value : value * 1_000;
  });
  assert.equal(
    durationsInMilliseconds.every((duration) => duration <= 0.02),
    true,
    `Buttons and quantity fields do not animate transitions when reduced motion is requested: ${JSON.stringify(reducedMotion)}`,
  );
  await browser.command('Emulation.setEmulatedMedia', { features: [] });
  assert.equal(
    await browser.evaluate(
      'document.querySelector("label[for=product-cart-quantity]")?.innerText === "Số lượng muốn thêm"',
    ),
    true,
  );
  await browser.evaluate(`document.querySelector('button[aria-label="Giảm số lượng"]')?.click()`);
  await browser.waitFor(
    'document.getElementById("product-cart-quantity")?.value === "1"',
    'product quantity stepper decrements locally',
  );
  assert.equal(
    await browser.evaluate(`document.querySelector('button[aria-label="Giảm số lượng"]')?.disabled`),
    true,
    'Decrease is disabled at one.',
  );
  await browser.evaluate(`document.querySelector('button[aria-label="Tăng số lượng"]')?.click()`);
  await browser.waitFor(
    'document.getElementById("product-cart-quantity")?.value === "2"',
    'product quantity stepper increments locally',
  );
  assert.equal(
    apiResponses.some((item) => item.path.startsWith('/api/cart/items/')),
    false,
    'Product detail stepper changes the add quantity locally without writing until the add button is pressed.',
  );
  await browser.clickText('button', 'Thêm vào giỏ');
  try {
    await browser.waitFor(
      `document.body.innerText.includes("Đã thêm sản phẩm") && Array.from(document.querySelectorAll("button")).some((button) => button.getAttribute("aria-label")?.includes("2 sản phẩm")) && Boolean(document.querySelector("[data-slot=sheet-content]"))`,
      'cart mutation success opens shared drawer and updates count',
    );
  } catch (error) {
    const state = await browser.evaluate(
      'JSON.stringify({ text: document.body.innerText, links: Array.from(document.querySelectorAll("a")).map((link) => ({ text: link.innerText, label: link.getAttribute("aria-label") })), buttons: Array.from(document.querySelectorAll("button")).map((button) => ({ text: button.innerText, disabled: button.disabled })) })',
    );
    console.error(JSON.stringify({ apiResponses, state }));
    throw error;
  }
  const productPath = await browser.evaluate('location.pathname');
  assert.equal(
    productPath,
    `/products/${variantSlug}`,
    'Successful add leaves the product route unchanged behind the drawer.',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("CART-")',
    ),
    true,
    'Drawer shows the newly added SKU.',
  );
  const drawerMetrics = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: document.querySelector("[data-slot=sheet-content]")?.getBoundingClientRect().width, bodyOverflow: getComputedStyle(document.body).overflow })',
    ),
  );
  assert.ok(
    drawerMetrics.width <= 440 && drawerMetrics.width > 0,
    `Desktop drawer width follows the 380–440px target: ${JSON.stringify(drawerMetrics)}`,
  );
  assert.equal(drawerMetrics.bodyOverflow, 'hidden', 'Open modal drawer locks background scrolling.');
  await capture('cart-drawer-populated.png');
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor('!document.querySelector("[data-slot=sheet-content]")', 'Escape closes cart drawer');
  await browser.waitFor(
    'document.activeElement?.innerText.trim() === "Thêm vào giỏ"',
    'focus returns to the product add trigger',
  );
  assert.equal(
    await browser.evaluate('document.activeElement?.innerText.trim() === "Thêm vào giỏ"'),
    true,
    'After a successful add, closing returns focus to the product add trigger.',
  );
  await browser.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await clickHeaderCart();
  const sheetMotion = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ panel: getComputedStyle(document.querySelector("[data-slot=sheet-content]")).transitionProperty, overlay: getComputedStyle(document.querySelector("[data-slot=sheet-overlay]")).transitionProperty })',
    ),
  );
  assert.equal(await browser.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'), true);
  assert.deepEqual(
    sheetMotion,
    { panel: 'none', overlay: 'none' },
    `Sheet and overlay disable transitions for reduced motion: ${JSON.stringify(sheetMotion)}`,
  );
  await browser.command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: 10,
    y: 400,
    button: 'left',
    clickCount: 1,
  });
  await browser.command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: 10,
    y: 400,
    button: 'left',
    clickCount: 1,
  });
  await browser.waitFor('!document.querySelector("[data-slot=sheet-content]")', 'overlay closes cart drawer');
  await browser.waitFor(
    'document.activeElement?.getAttribute("aria-label")?.startsWith("Giỏ hàng")',
    'focus returns to header cart trigger',
  );
  assert.equal(
    await browser.evaluate('document.activeElement?.getAttribute("aria-label")?.startsWith("Giỏ hàng")'),
    true,
    'Header-opened drawer returns focus to its header trigger.',
  );
  await browser.command('Emulation.setEmulatedMedia', { features: [] });
  await clickHeaderCart();
  await browser.clickText('a', 'Xem giỏ hàng');
  await browser.waitFor(
    'location.pathname === "/cart" && document.querySelector("h1")?.innerText === "Giỏ hàng"',
    'cart route from header',
  );
  await browser.waitFor(
    `document.body.innerText.includes("2") && document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    'cart quantity and reload persistence',
  );
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Thanh toán") || document.body.innerText.includes("Tạo đơn hàng")',
    ),
    false,
    'Cart must not imply checkout exists.',
  );
  await assertNoOverflow('Cart desktop', 1280);
  assert.equal(
    await browser.evaluate('document.querySelector("aside h2")?.innerText === "Tóm tắt giỏ hàng"'),
    true,
    'Cart page uses the named backend summary panel.',
  );

  await browser.command('Page.reload');
  await browser.waitFor(
    `location.pathname === "/cart" && document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    'direct cart reload persistence',
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/cart' && item.status === 200),
    'Cart screen must load through the live API.',
  );
  assert.ok(
    apiResponses.some((item) => item.path.startsWith('/api/cart/items/') && item.status === 200),
    'Add action must mutate through the live API.',
  );
  await capture('cart-desktop.png');

  await clickHeaderCart();
  await browser.evaluate(`document.querySelector('button[aria-label^="Xóa "]')?.click()`);
  await browser.waitFor(
    'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Không có sản phẩm nào trong giỏ hàng")',
    'deleting the final line updates drawer to empty',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some((button) => button.getAttribute("aria-label")?.startsWith("Giỏ hàng,"))',
    ),
    false,
    'Deleting the final row also clears the shared header count.',
  );
  await closeCartDrawer();
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.readyState === "complete" && document.querySelector("h1")?.innerText === "Giỏ hàng" && document.body.innerText.includes("Giỏ hàng đang trống") && Array.from(document.querySelectorAll("button")).some((button) => button.getAttribute("aria-label")?.startsWith("Giỏ hàng"))',
    'last-row removal persists to direct cart reload and header is ready',
  );
  let pausedCartRead;
  const cartReadPaused = new Promise((resolve) => {
    pausedCartRead = resolve;
  });
  browser.on('Fetch.requestPaused', (event) => {
    if (new URL(event.request.url).pathname === '/api/cart' && event.request.method === 'GET')
      pausedCartRead(event);
  });
  await browser.command('Fetch.enable', {
    patterns: [{ urlPattern: '*://localhost:3001/api/cart', requestStage: 'Request' }],
  });
  await clickHeaderCart();
  const cartReadRequest = await cartReadPaused;
  await browser.command('Fetch.failRequest', { requestId: cartReadRequest.requestId, errorReason: 'Failed' });
  try {
    await browser.waitFor(
      'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Chưa tải được giỏ hàng")',
      'drawer API error state',
    );
  } catch (error) {
    console.error(
      'Drawer error state:',
      await browser.evaluate(
        'JSON.stringify({ text: document.body.innerText, requests: ' + JSON.stringify(apiResponses) + ' })',
      ),
    );
    throw error;
  }
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Không có sản phẩm nào trong giỏ hàng")',
    ),
    false,
    'A cart read error is not rendered as empty.',
  );
  await browser.command('Fetch.disable');
  await browser.clickText('button', 'Thử lại');
  await browser.waitFor(
    'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Không có sản phẩm nào trong giỏ hàng")',
    'drawer retry restores empty context',
  );
  await closeCartDrawer();

  await addProductToCurrentCart(browser, '2');
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    'restore guest line for cross-tab concurrency checks',
  );

  const secondTabUrl = `${applicationUrl}/cart?cart-smoke-tab=second`;
  secondBrowser = await openSecondTab(secondTabUrl);
  await secondBrowser.command('Page.enable');
  await secondBrowser.command('Runtime.enable');
  await secondBrowser.command('Network.enable');
  try {
    await secondBrowser.waitFor(
      `location.pathname === "/cart" && document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
      'guest cart in a second tab',
    );
  } catch (error) {
    console.error(
      'Second-tab cart state:',
      await secondBrowser.evaluate(
        'JSON.stringify({ url: location.href, text: document.body.innerText, inputs: Array.from(document.querySelectorAll("input")).map((input) => ({ value: input.value, label: input.getAttribute("aria-label") })) })',
      ),
    );
    throw error;
  }
  const secondTabWrite = await setCartQuantityFromTab(secondBrowser, '3');
  assert.equal(
    secondTabWrite.status,
    200,
    `Second tab saves the competing guest quantity through the real API: ${JSON.stringify(secondTabWrite.body)}`,
  );
  await browser.command('Page.bringToFront');
  assert.equal(
    await browser.evaluate(
      `Boolean(document.querySelector('form[aria-label^="Số lượng"] input') && document.querySelector('form[aria-label^="Số lượng"] input').tabIndex === 0)`,
    ),
    true,
    'Quantity input is a tab-order control associated with the form label.',
  );
  assert.equal(
    await browser.evaluate(
      `Boolean(document.querySelector('button[aria-label="Tăng số lượng"]') && !document.querySelector('button[aria-label="Tăng số lượng"]').disabled && document.querySelector('button[aria-label="Tăng số lượng"]').tabIndex === 0)`,
    ),
    true,
    'Quantity increment is an enabled, tab-order button with an accessible name.',
  );
  await browser.evaluate(`document.querySelector('button[aria-label="Tăng số lượng"]')?.click()`);
  try {
    await browser.waitFor(
      'document.body.innerText.includes("Không thể cập nhật số lượng")',
      'stale cart version conflict',
    );
  } catch (error) {
    console.error(
      'Stale-version UI state:',
      await browser.evaluate(
        `JSON.stringify({ text: document.body.innerText, quantity: document.querySelector('form[aria-label^="Số lượng"] input')?.value, active: document.activeElement?.outerHTML, cartRequests: ${JSON.stringify(apiResponses)} })`,
      ),
    );
    throw error;
  }
  assert.equal(
    await browser.evaluate(`document.querySelector('form[aria-label^="Số lượng"] input')?.value === "3"`),
    true,
    "Conflict preserves the user's draft.",
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Đã cập nhật giỏ hàng")'),
    false,
    'Conflict must not appear as success.',
  );
  await browser.clickText('button', 'Tải lại giỏ');
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "3"`,
    'explicit reload after conflict',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "3"`,
    'server quantity confirmed after conflict reload',
  );

  await browser.setViewport(360, 800);
  await browser.waitFor('innerWidth === 360', 'mobile cart viewport');
  await assertNoOverflow('Cart mobile', 360);
  const cartTriggerLabels = await browser.evaluate(
    'JSON.stringify(Array.from(document.querySelectorAll("button")).map((button) => ({ text: button.innerText, label: button.getAttribute("aria-label"), title: button.title })))',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some((button) => button.getAttribute("aria-label")?.startsWith("Giỏ hàng"))',
    ),
    true,
    `Icon-only cart trigger remains accessible on mobile: ${cartTriggerLabels}`,
  );
  await capture('cart-mobile.png');

  let pausedCartWrite;
  const cartWritePaused = new Promise((resolve) => {
    pausedCartWrite = resolve;
  });
  browser.on('Fetch.requestPaused', (event) => {
    if (new URL(event.request.url).pathname.startsWith('/api/cart/items/')) pausedCartWrite(event);
  });
  await browser.command('Fetch.enable', {
    patterns: [{ urlPattern: '*://localhost:3001/api/cart/items/*', requestStage: 'Request' }],
  });
  await browser.evaluate(`document.querySelector('button[aria-label="Tăng số lượng"]')?.click()`);
  const cartWriteRequest = await cartWritePaused;
  await browser.command('Fetch.failRequest', {
    requestId: cartWriteRequest.requestId,
    errorReason: 'Failed',
  });
  await browser.waitFor(
    'document.body.innerText.includes("Không thể cập nhật số lượng")',
    'cart request error state',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Đã cập nhật giỏ hàng")'),
    false,
    'A failed request must not show success.',
  );
  assert.equal(
    await browser.evaluate(`document.querySelector('form[aria-label^="Số lượng"] input')?.value === "4"`),
    true,
    'A failed network write keeps the requested draft until reload.',
  );
  await browser.command('Fetch.disable');
  await browser.clickText('button', 'Tải lại giỏ');
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "3"`,
    'cart retry after network recovery',
  );

  const writesBeforeInvalidQuantity = apiResponses.filter(
    (response) => response.method === 'PUT' && response.status === 200,
  ).length;
  await browser.evaluate(`(() => {
    const quantity = document.querySelector('form[aria-label^="Số lượng"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(quantity, '2.5');
    quantity.dispatchEvent(new Event('input', { bubbles: true }));
    quantity.dispatchEvent(new Event('change', { bubbles: true }));
    quantity.focus();
    quantity.blur();
  })()`);
  await browser.waitFor(
    'document.body.innerText.includes("Nhập số lượng là số nguyên dương")',
    'fractional direct quantity rejected locally',
  );
  assert.equal(
    apiResponses.filter((response) => response.method === 'PUT' && response.status === 200).length,
    writesBeforeInvalidQuantity,
    'Malformed direct quantity is not sent to the API.',
  );
  await browser.evaluate(`(() => {
    const quantity = document.querySelector('form[aria-label^="Số lượng"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(quantity, '3');
    quantity.dispatchEvent(new Event('input', { bubbles: true }));
    quantity.dispatchEvent(new Event('change', { bubbles: true }));
    quantity.focus();
    quantity.blur();
  })()`);
  assert.equal(
    apiResponses.filter((response) => response.method === 'PUT' && response.status === 200).length,
    writesBeforeInvalidQuantity,
    'Returning to the saved quantity does not send a no-op mutation.',
  );

  await browser.evaluate(`(() => {
    document.querySelector('form[aria-label^="Số lượng"] input')?.focus();
  })()`);
  assert.equal(
    await browser.evaluate(`document.querySelector('form[aria-label^="Số lượng"] input')?.tabIndex === 0`),
    true,
    'Cart quantity input participates in keyboard tab order.',
  );
  await browser.evaluate(`document.querySelector('button[aria-label="Tăng số lượng"]')?.click()`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "4"`,
    'stepper saves the keyboard increment',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Đã cập nhật giỏ hàng")',
    'stepper API save response',
  );

  const successfulWritesBeforeEnter = apiResponses.filter(
    (response) => response.method === 'PUT' && response.status === 200,
  ).length;
  await browser.evaluate(`(() => {
    const quantity = document.querySelector('form[aria-label^="Số lượng"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(quantity, '5');
    quantity.dispatchEvent(new Event('input', { bubbles: true }));
    quantity.dispatchEvent(new Event('change', { bubbles: true }));
    quantity.focus();
  })()`);
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.evaluate(`document.querySelector('form[aria-label^="Số lượng"] input')?.blur()`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "5"`,
    'direct entry saves on Enter',
  );
  await waitForSuccessfulCartPutCount(successfulWritesBeforeEnter + 1, 'Enter quantity update');
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(
    apiResponses.filter((response) => response.method === 'PUT' && response.status === 200).length,
    successfulWritesBeforeEnter + 1,
    'Enter followed by blur sends only one desired-state write.',
  );

  const successfulWritesBeforeBlur = apiResponses.filter(
    (response) => response.method === 'PUT' && response.status === 200,
  ).length;
  await browser.evaluate(`(() => {
    const quantity = document.querySelector('form[aria-label^="Số lượng"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(quantity, '6');
    quantity.dispatchEvent(new Event('input', { bubbles: true }));
    quantity.dispatchEvent(new Event('change', { bubbles: true }));
    quantity.focus();
    quantity.blur();
  })()`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "6"`,
    'direct entry saves on blur',
  );
  await waitForSuccessfulCartPutCount(successfulWritesBeforeBlur + 1, 'blur quantity update');
  await browser.command('Page.reload');
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "6"`,
    'blur-saved quantity persists',
  );
  assert.equal(
    apiResponses.filter((response) => response.method === 'PUT' && response.status === 200).length,
    successfulWritesBeforeBlur + 1,
    'A blur save sends one desired-state write.',
  );
  await browser.evaluate(`document.querySelector('button[aria-label^="Xóa "]')?.click()`);
  try {
    await browser.waitFor(
      'document.body.innerText.includes("Giỏ hàng đang trống") && Array.from(document.querySelectorAll("a")).some((link) => link.innerText.trim() === "Khám phá sản phẩm")',
      'guest empty-cart state',
    );
  } catch (error) {
    console.error(
      'Cart state after final line removal:',
      await browser.evaluate(
        'JSON.stringify({ text: document.body.innerText, inputs: Array.from(document.querySelectorAll("input")).map((input) => input.value), buttons: Array.from(document.querySelectorAll("button")).map((button) => ({ text: button.innerText, label: button.getAttribute("aria-label"), disabled: button.disabled })), requests: ' +
          JSON.stringify(apiResponses) +
          ' })',
      ),
    );
    throw error;
  }
  await capture('cart-empty.png');
  await clickHeaderCart();
  await browser.waitFor(
    'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Không có sản phẩm nào trong giỏ hàng")',
    'empty drawer state',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Tạm tính") || document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Xem giỏ hàng")',
    ),
    false,
    'Empty drawer omits subtotal and view-cart action.',
  );
  await capture('cart-drawer-empty.png');
  await closeCartDrawer();

  await browser.setViewport(1280, 800);
  await addProductToCurrentCart(browser, '2');
  changeMainFixture('change-price');
  await browser.command('Page.reload');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thêm vào giỏ" && !button.disabled)',
    'product detail after price fixture change',
  );
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    'document.body.innerText.includes("Giá hiện tại đã thay đổi")',
    'current-price change explanation',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("13.000.000 ₫")'),
    true,
    'Current server price is shown after it changes.',
  );

  changeMainFixture('deactivate-main');
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Biến thể này hiện không khả dụng")',
    'unavailable line reason',
  );
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Tạm tính chưa bao gồm 1 sản phẩm không còn khả dụng")',
    ),
    true,
    'Unavailable rows are excluded explicitly from subtotal.',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("13.000.000 ₫")'),
    false,
    'Unavailable variant does not show a current price.',
  );
  changeMainFixture('activate-main');
  await browser.command('Page.reload');
  await browser.waitFor('document.body.innerText.includes("13.000.000 ₫")', 'restored public line price');

  await changeStockFixture('shortage', '1', 'OPENING_RECORDED');
  await browser.navigate(`${applicationUrl}/products/${encodeURIComponent(shortageProductSlug)}`);
  await browser.waitFor(
    'Boolean(document.getElementById("product-cart-quantity"))',
    'shortage product detail',
  );
  await browser.evaluate(
    `(() => { const field = document.getElementById('product-cart-quantity'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(field, '3'); field.dispatchEvent(new Event('input', { bubbles: true })); })()`,
  );
  await browser.clickText('button', 'Thêm vào giỏ');
  await browser.waitFor(
    'document.body.innerText.includes("Hiện có thể bán 1") && document.body.innerText.includes("Trong giỏ đã có 0") && document.body.innerText.includes("hiện có thể thêm tối đa 1")',
    'stock rejection details beside product add',
  );
  assert.equal(
    await browser.evaluate('Boolean(document.querySelector("[data-slot=sheet-content]"))'),
    false,
    'Rejected add does not open the cart drawer.',
  );
  assert.equal(apiResponses.at(-1)?.status, 409, 'Stock gate rejects through the real API.');
  await capture('cart-add-stock-rejected.png');
  await changeStockFixture('shortage', '10', 'OPENING_RECORDED');
  await addProductToCurrentCart(browser, '3', shortageProductSlug);

  await browser.navigate(`${applicationUrl}/products/${encodeURIComponent(pendingProductSlug)}`);
  await browser.waitFor(
    'Boolean(document.getElementById("product-cart-quantity"))',
    'pending-stock product detail',
  );
  await browser.evaluate(
    `(() => { const field = document.getElementById('product-cart-quantity'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(field, '2'); field.dispatchEvent(new Event('input', { bubbles: true })); })()`,
  );
  await browser.clickText('button', 'Thêm vào giỏ');
  await browser.waitFor(
    'document.body.innerText.includes("Tồn kho chưa được xác nhận")',
    'unknown stock rejection details',
  );
  assert.equal(
    await browser.evaluate('Boolean(document.querySelector("[data-slot=sheet-content]"))'),
    false,
    'Unknown stock does not open the cart drawer.',
  );
  assert.equal(apiResponses.at(-1)?.status, 409, 'Uninitialized stock rejects through the real API.');
  await changeStockFixture('pending', '10', 'OPENING_RECORDED');
  await addProductToCurrentCart(browser, '2', pendingProductSlug);
  await changeStockFixture('pending', '0', 'OPENING_PENDING');
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `document.querySelectorAll('form[aria-label^="Số lượng"] input').length === 3`,
    'current-price and stock-state cart lines',
  );
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Vượt lượng hiện có") && document.body.innerText.includes("Hiện có 1")',
    ),
    true,
    'Insufficient stock preserves the selected quantity and reports the available count.',
  );
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Chưa xác nhận tồn") && document.body.innerText.includes("Số lượng tồn kho chưa được xác nhận")',
    ),
    true,
    'Pending opening balance is shown as unknown rather than zero.',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("29.700.000 ₫")'),
    true,
    'Subtotal is derived from current prices for public lines.',
  );
  await browser.evaluate(
    `(() => { const forms = Array.from(document.querySelectorAll('form[aria-label^="Số lượng"]')); const input = forms.find((form) => form.querySelector('input')?.value === '3')?.querySelector('input'); input?.parentElement?.querySelector('button[aria-label="Tăng số lượng"]')?.click(); })()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Số lượng muốn thêm vượt lượng có thể bán hiện tại")',
    'cart increase over stock error',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('form[aria-label^="Số lượng"] input')).some((input) => input.value === "3")`,
    ),
    true,
    'Rejected cart increase restores the saved quantity.',
  );
  await browser.evaluate(
    `(() => { const forms = Array.from(document.querySelectorAll('form[aria-label^="Số lượng"]')); const input = forms.find((form) => form.querySelector('input')?.value === '3')?.querySelector('input'); input?.parentElement?.querySelector('button[aria-label="Giảm số lượng"]')?.click(); })()`,
  );
  await browser.waitFor(
    `Array.from(document.querySelectorAll('form[aria-label^="Số lượng"] input')).some((input) => input.value === "2")`,
    'over-stock line reduction remains allowed',
  );
  await browser.evaluate(
    `(() => { const forms = Array.from(document.querySelectorAll('form[aria-label^="Số lượng"]')); const input = forms.find((form) => form.querySelector('input')?.value === '2')?.querySelector('input'); input?.parentElement?.querySelector('button[aria-label="Tăng số lượng"]')?.click(); })()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Tồn kho chưa được xác nhận")',
    'unknown stock increase rejected',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('form[aria-label^="Số lượng"] input')).some((input) => input.value === "2")`,
    ),
    true,
    'Unknown stock increase restores saved quantity.',
  );
  await browser.setViewport(360, 800);
  await browser.waitFor('innerWidth === 360', 'mobile cart stock-state viewport');
  await assertNoOverflow('Cart stock states mobile', 360);
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Vượt lượng hiện có") && document.body.innerText.includes("Chưa xác nhận tồn")',
    ),
    true,
    'Unavailable stock states remain readable on mobile.',
  );
  await browser.setViewport(1280, 800);
  for (const remainingLines of [2, 1, 0]) {
    await browser.evaluate(`document.querySelector('button[aria-label^="Xóa "]')?.click()`);
    await browser.waitFor(
      `document.querySelectorAll('form[aria-label^="Số lượng"] input').length === ${remainingLines}`,
      `remove cart line; ${remainingLines} remaining`,
    );
  }

  await addProductToCurrentCart(browser);
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "1"`,
    'guest cart before login merge',
  );
  await loginThroughForm(browser, customerAEmail, true);
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "1"`,
    'guest line appears in CUSTOMER cart after merge',
  );
  await addProductToCurrentCart(browser);
  await browser.waitFor(
    'Array.from(document.querySelectorAll("a")).some((link) => link.getAttribute("aria-label")?.includes("2 sản phẩm"))',
    'CUSTOMER cart header count after merge and repeat add',
  );
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    'CUSTOMER cart contains merged guest line and repeat add',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    'CUSTOMER cart persistence after reload',
  );

  await secondBrowser.waitFor(
    `location.pathname === "/cart" && document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    'second tab revalidates the CUSTOMER cart after guest merge',
  );

  await loginAccountAndBroadcast(secondBrowser, customerBEmail);
  await browser.waitFor(
    'document.body.innerText.includes("Giỏ hàng đang trống")',
    'first tab clears CUSTOMER A cart after account switch',
  );
  await secondBrowser.waitFor(
    'document.body.innerText.includes("Giỏ hàng đang trống")',
    'second tab clears CUSTOMER A cart after account switch',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Sofa kiểm thử cart")'),
    false,
    'A cart line must not remain visible after switching to CUSTOMER B.',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'location.pathname.startsWith("/products/")',
    'Back navigation after customer switch',
  );
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.includes("Sofa kiểm thử cart")',
    'Back navigation revalidates the active CUSTOMER',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'location.pathname === "/cart" && document.body.innerText.includes("Giỏ hàng đang trống")',
    'Forward navigation keeps the current CUSTOMER cart context',
  );

  await addProductToCurrentCart(browser);
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "1"`,
    'CUSTOMER B cart line',
  );
  await secondBrowser.command('Page.reload');
  await secondBrowser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "1"`,
    'second tab revalidates CUSTOMER B cart',
  );

  await browser.navigate(`${applicationUrl}/account`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.includes("Chào mừng trở lại")',
    'CUSTOMER account before logout',
  );
  await browser.clickText('button', 'Đăng xuất');
  await browser.waitFor('location.pathname === "/login"', 'CUSTOMER logout route');
  await secondBrowser.waitFor(
    'document.body.innerText.includes("Giỏ hàng đang trống")',
    'logout clears the other tab customer cart',
  );

  await loginAccountAndBroadcast(browser, customerAEmail);
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    'CUSTOMER A cart remains persisted after logout/login',
  );
  await secondBrowser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    'other tab revalidates CUSTOMER A after login',
  );

  await secondBrowser.command('Network.clearBrowserCookies');
  await secondBrowser.command('Page.reload');
  await secondBrowser.waitFor(
    'document.body.innerText.includes("Giỏ hàng đang trống")',
    'session expiry clears cart in the reloaded tab',
  );
  await browser.evaluate('window.dispatchEvent(new PopStateEvent("popstate"))');
  await browser.waitFor(
    'document.body.innerText.includes("Giỏ hàng đang trống")',
    'session expiry clears cart in the current tab',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Sofa kiểm thử cart")'),
    false,
    'Expired session must not reveal the previous CUSTOMER cart.',
  );

  await addProductToCurrentCart(browser);
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "1"`,
    'guest cart before STAFF login',
  );
  await loginAccountAndBroadcast(browser, staffEmail, 'STAFF');
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Bạn không có quyền mở trang này"',
    'STAFF is denied on the current cart route',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some((button) => button.getAttribute("aria-label")?.startsWith("Giỏ hàng"))',
    ),
    false,
    'STAFF storefront must not show a cart header entry.',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Sofa kiểm thử cart")'),
    false,
    'STAFF must not see guest cart lines after login.',
  );

  await loginAccountAndBroadcast(browser, adminEmail, 'ADMIN');
  await browser.waitFor('location.pathname === "/admin"', 'ADMIN login landing');
  assert.equal(
    await browser.evaluate('location.pathname === "/admin"'),
    true,
    'ADMIN storefront access remains redirected to the Admin shell.',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some((link) => link.getAttribute("aria-label")?.startsWith("Giỏ hàng"))',
    ),
    false,
    'ADMIN shell must not contain a Storefront cart entry.',
  );

  console.log(`Cart browser smoke passed with live API responses: ${JSON.stringify(apiResponses)}`);
} finally {
  secondBrowser?.close();
  browser.close();
}
