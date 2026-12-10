import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CART_APP_URL || 'http://localhost:5174';
const apiBase = process.env.VITE_API_BASE_URL || 'http://localhost:3001';
const mainSlug = process.env.CART_PRODUCT_SLUG;
const shortageSlug = process.env.CART_SHORTAGE_PRODUCT_SLUG;
const pendingSlug = process.env.CART_PENDING_PRODUCT_SLUG;
const suffix = process.env.CART_FIXTURE_SUFFIX;
const shortageSku = `CART-SHORTAGE-${suffix?.toUpperCase()}-01`;
const pendingSku = `CART-PENDING-${suffix?.toUpperCase()}-01`;
const fixturePassword = process.env.CART_FIXTURE_PASSWORD;
const customerEmail = process.env.CART_CUSTOMER_A_EMAIL;
const staffEmail = process.env.CART_STAFF_EMAIL;
const adminEmail = process.env.CART_ADMIN_EMAIL;
const screenshotDirectory = process.env.CART_SCREENSHOT_DIR;
assert.ok(mainSlug && shortageSlug && pendingSlug && suffix, 'Set guarded cart fixture slugs and suffix.');
assert.ok(
  fixturePassword && customerEmail && staffEmail && adminEmail,
  'Set test-only CUSTOMER, STAFF and ADMIN fixture identities.',
);
if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });

const browser = await connectCatalogChrome(applicationUrl);
const apiResponses = [];
const requestMethods = new Map();
browser.on('Network.requestWillBeSent', (event) => requestMethods.set(event.requestId, event.request.method));
browser.on('Network.responseReceived', (event) => {
  const url = new URL(event.response.url);
  if (url.pathname === '/api/cart' || url.pathname.startsWith('/api/cart/items')) {
    apiResponses.push({
      method: requestMethods.get(event.requestId),
      path: url.pathname,
      status: event.response.status,
    });
  }
});

async function capture(name) {
  if (!screenshotDirectory) return;
  await browser.command('Page.bringToFront');
  const result = await browser.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(resolve(screenshotDirectory, name), Buffer.from(result.data, 'base64'));
}

async function assertNoOverflow(label, width) {
  const viewport = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scroll: document.documentElement.scrollWidth })',
    ),
  );
  assert.equal(viewport.width, width);
  assert.ok(viewport.scroll <= width, `${label} has horizontal overflow: ${JSON.stringify(viewport)}`);
}

async function waitForPutCount(count, label, includeFailures = false) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (
      apiResponses.filter((item) => item.method === 'PUT' && (includeFailures || item.status === 200))
        .length >= count
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${label}; responses ${JSON.stringify(apiResponses)}.`);
}

async function setStock(kind, onHand, status = 'OPENING_RECORDED') {
  const env = {
    ...process.env,
    CART_STOCK_KIND: kind,
    CART_STOCK_ON_HAND: onHand,
    CART_STOCK_STATUS: status,
  };
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './server/test/helpers/setup-env.ts',
      '--import',
      './server/test/helpers/setup-cart-env.ts',
      'server/test/browser/cart-fixtures.mjs',
      'set-stock',
    ],
    { cwd: process.cwd(), env, encoding: 'utf8' },
  );
  assert.equal(
    result.status,
    0,
    `Guarded cart stock fixture update failed (${kind}/${status}): ${result.stderr}`,
  );
}

function changeMainFixture(mode) {
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './server/test/helpers/setup-env.ts',
      '--import',
      './server/test/helpers/setup-cart-env.ts',
      'server/test/browser/cart-fixtures.mjs',
      mode,
    ],
    { cwd: process.cwd(), env: process.env, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `Guarded main cart fixture update failed (${mode}): ${result.stderr}`);
}

async function setQuantityOnProduct(quantity) {
  await browser.evaluate(`(() => {
    const field = document.getElementById('product-cart-quantity');
    if (!(field instanceof HTMLInputElement)) throw new Error('Product quantity field is missing.');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, ${JSON.stringify(quantity)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function productAdd(slug, quantity, expectedFailure) {
  await browser.navigate(`${applicationUrl}/products/${encodeURIComponent(slug)}`);
  await browser.waitFor(
    'Boolean(document.querySelector("h1") && document.getElementById("product-cart-quantity"))',
    `product detail ${slug}`,
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thêm vào giỏ" && !button.disabled)',
    'product add action ready',
  );
  await setQuantityOnProduct(quantity);
  const before = apiResponses.length;
  await browser.clickText('button', 'Thêm vào giỏ');
  if (expectedFailure) {
    await browser.waitFor(
      `document.body.innerText.includes(${JSON.stringify(expectedFailure)})`,
      `product add rejection ${expectedFailure}`,
    );
    assert.equal(
      await browser.evaluate('Boolean(document.querySelector("[data-slot=sheet-content]"))'),
      false,
      'Rejected product add must keep the drawer closed.',
    );
    const response = apiResponses
      .slice(before)
      .find((item) => item.method === 'PUT' && item.path.startsWith('/api/cart/items/'));
    assert.equal(response?.status, 409, 'Add rejection comes from the real cart API.');
    return;
  }
  await browser.waitFor(
    'Boolean(document.querySelector("[data-slot=sheet-content]")) && document.body.innerText.includes("Đã thêm sản phẩm")',
    'successful product add opens shared drawer',
  );
  assert.equal(
    await browser.evaluate('location.pathname === ' + JSON.stringify(`/products/${slug}`)),
    true,
    'Successful add does not change the product URL.',
  );
  const response = apiResponses
    .slice(before)
    .find((item) => item.method === 'PUT' && item.path.startsWith('/api/cart/items/'));
  assert.equal(response?.status, 200, 'Product add uses the real cart API.');
}

async function openHeaderDrawer() {
  const currentUrl = await browser.evaluate('location.href');
  await browser.evaluate(`(() => {
    const trigger = Array.from(document.querySelectorAll('button')).find((button) => button.getAttribute('aria-label')?.startsWith('Giỏ hàng'));
    if (!trigger) throw new Error('Header cart trigger is missing.');
    trigger.click();
  })()`);
  await browser.waitFor(
    'Boolean(document.querySelector("[data-slot=sheet-content]"))',
    'header opens cart drawer',
  );
  assert.equal(await browser.evaluate('location.href'), currentUrl, 'Header cart drawer does not navigate.');
}

async function closeDrawerWithEscape(expectedLabelPrefix) {
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor('!document.querySelector("[data-slot=sheet-content]")', 'Escape closes cart drawer');
  if (expectedLabelPrefix) {
    await browser.waitFor(
      `document.activeElement?.getAttribute("aria-label")?.startsWith(${JSON.stringify(expectedLabelPrefix)}) || document.activeElement?.innerText.trim() === ${JSON.stringify(expectedLabelPrefix)}`,
      'focus returns to drawer trigger',
    );
  }
}

async function loginAs(email, role) {
  const result = await browser.evaluate(`(async () => {
    const csrfResponse = await fetch(${JSON.stringify(apiBase)} + '/api/auth/csrf', { credentials: 'include' });
    const csrf = await csrfResponse.json();
    const response = await fetch(${JSON.stringify(apiBase)} + '/api/auth/login', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.csrfToken },
      body: JSON.stringify({ email: ${JSON.stringify(email)}, password: ${JSON.stringify(fixturePassword)} }),
    });
    const body = await response.json();
    if (response.ok) {
      const channel = new BroadcastChannel('webselling-auth-state');
      channel.postMessage({ type: 'AUTH_CHANGED' });
      channel.close();
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    return { status: response.status, role: body.user?.role };
  })()`);
  assert.deepEqual(result, { status: 200, role });
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Page.bringToFront');
  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280, 800);

  await browser.navigate(`${applicationUrl}/products/${encodeURIComponent(mainSlug)}`);
  await browser.waitFor(
    'Boolean(document.getElementById("product-cart-quantity"))',
    'initial eligible product detail',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thêm vào giỏ" && !button.disabled)',
    'guest cart loaded',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelector("label[for=product-cart-quantity]")?.innerText === "Số lượng muốn thêm"',
    ),
    true,
  );
  assert.equal(
    await browser.evaluate(`document.querySelector('button[aria-label="Giảm số lượng"]')?.disabled`),
    true,
    'Quantity decrement is disabled at one.',
  );
  await browser.evaluate(`document.querySelector('button[aria-label="Tăng số lượng"]')?.click()`);
  await browser.waitFor(
    'document.getElementById("product-cart-quantity")?.value === "2"',
    'product stepper is local before add',
  );
  assert.equal(
    apiResponses.some((item) => item.path.startsWith('/api/cart/items/')),
    false,
    'Product stepper alone does not write the cart.',
  );

  await setStock('shortage', '1');
  await productAdd(shortageSlug, '3', 'Hiện có thể bán 1');
  await browser.waitFor(
    'document.body.innerText.includes("Trong giỏ đã có 0") && document.body.innerText.includes("hiện có thể thêm tối đa 1")',
    'structured stock details show current cart and addable amount',
  );
  await capture('cart-add-stock-rejected.png');

  await productAdd(pendingSlug, '2', 'Tồn kho chưa được xác nhận');
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Trong giỏ hiện có 0")'),
    true,
    'Unknown stock rejection includes current cart quantity.',
  );

  await productAdd(mainSlug, '2');
  const drawerSize = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: document.querySelector("[data-slot=sheet-content]")?.getBoundingClientRect().width, overflow: getComputedStyle(document.body).overflow })',
    ),
  );
  assert.ok(
    drawerSize.width > 0 && drawerSize.width <= 440,
    `Desktop drawer width is in range: ${JSON.stringify(drawerSize)}`,
  );
  assert.equal(drawerSize.overflow, 'hidden', 'Modal drawer locks background scroll.');
  assert.equal(
    await browser.evaluate('document.querySelector("[data-slot=sheet-content]")?.innerText.includes("SKU:")'),
    true,
    'Drawer displays SKU/line information.',
  );
  await capture('cart-drawer-populated.png');
  await closeDrawerWithEscape('');

  await openHeaderDrawer();
  await closeDrawerWithEscape('Giỏ hàng');
  await openHeaderDrawer();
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
  await browser.waitFor(
    '!document.querySelector("[data-slot=sheet-content]")',
    'overlay closes header drawer',
  );
  await browser.waitFor(
    'document.activeElement?.getAttribute("aria-label")?.startsWith("Giỏ hàng")',
    'overlay close restores header focus',
  );
  await openHeaderDrawer();
  await browser.clickText('a', 'Xem giỏ hàng');
  await browser.waitFor(
    'location.pathname === "/cart" && !document.querySelector("[data-slot=sheet-content]")',
    'view cart closes drawer and navigates',
  );
  await browser.waitFor(
    'document.querySelector("aside h2")?.innerText === "Tóm tắt giỏ hàng"',
    'two-column cart summary',
  );
  await assertNoOverflow('desktop /cart', 1280);
  await browser.command('Page.reload');
  await browser.waitFor(
    `document.readyState === "complete" && document.querySelector("h1")?.innerText === "Giỏ hàng" && document.querySelectorAll('form[aria-label^="Số lượng"] input').length === 1`,
    'direct cart reload keeps cart accessible',
  );
  changeMainFixture('missing-price');
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.readyState === "complete" && document.body.innerText.includes("Tổng chưa đầy đủ")',
    'summary explains missing current price',
  );
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Chưa đầy đủ") && !document.body.innerText.includes("0 ₫")',
    ),
    true,
    'Missing price is not rendered as zero.',
  );
  await capture('cart-missing-price.png');
  await openHeaderDrawer();
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Chưa đầy đủ") && !document.querySelector("[data-slot=sheet-content]")?.innerText.includes("0 ₫")',
    ),
    true,
    'Drawer also discloses incomplete subtotal without a zero-price claim.',
  );
  await closeDrawerWithEscape('Giỏ hàng');
  changeMainFixture('restore-price');
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.readyState === "complete" && document.body.innerText.includes("12.500.000 ₫")',
    'restore valid current price for the stepper test',
  );
  const beforeDraft = apiResponses.filter((item) => item.method === 'PUT').length;
  await browser.evaluate(`(() => {
    const field = document.querySelector('form[aria-label^="Số lượng"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, '3');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    field.focus();
    field.blur();
  })()`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "3"`,
    'direct quantity remains a draft on blur',
  );
  assert.equal(
    apiResponses.filter((item) => item.method === 'PUT').length,
    beforeDraft,
    'Blur does not save a cart draft.',
  );
  assert.equal(await browser.evaluate('document.body.innerText.includes("Có thay đổi chưa lưu")'), true);

  const beforeEnter = apiResponses.filter((item) => item.method === 'PUT').length;
  await browser.evaluate(`(() => {
    const field = document.querySelector('form[aria-label^="Số lượng"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, '4');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    field.focus();
  })()`);
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.evaluate(`document.querySelector('form[aria-label^="Số lượng"] input')?.blur()`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === "4"`,
    'direct quantity remains a draft on Enter',
  );
  assert.equal(
    apiResponses.filter((item) => item.method === 'PUT').length,
    beforeEnter,
    'Enter and blur do not save a cart draft.',
  );
  const successfulBeforeExplicitSave = apiResponses.filter(
    (item) => item.method === 'PUT' && item.status === 200,
  ).length;
  await browser.clickText('button', 'Cập nhật giỏ hàng');
  await waitForPutCount(successfulBeforeExplicitSave + 1, 'explicit batch save');
  await browser.waitFor(
    'document.body.innerText.includes("Đã cập nhật giỏ hàng")',
    'batch save confirmation',
  );
  assert.equal(
    apiResponses.filter((item) => item.method === 'PUT' && item.status === 200).length,
    successfulBeforeExplicitSave + 1,
    'Enter/blur followed by one Save sends one batch request.',
  );
  await capture('cart-desktop.png');

  await openHeaderDrawer();
  await browser.evaluate(`document.querySelector('button[aria-label^="Xóa "]')?.click()`);
  await browser.waitFor(
    'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Không có sản phẩm nào trong giỏ hàng")',
    'removing last line changes drawer to empty',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Tạm tính") || document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Xem giỏ hàng")',
    ),
    false,
    'Empty drawer omits total and view-cart CTA.',
  );
  await capture('cart-drawer-empty.png');
  await closeDrawerWithEscape('Giỏ hàng');

  const pausedRead = new Promise((resolve) =>
    browser.on('Fetch.requestPaused', (event) => {
      if (new URL(event.request.url).pathname === '/api/cart' && event.request.method === 'GET')
        resolve(event);
    }),
  );
  await browser.command('Fetch.enable', {
    patterns: [{ urlPattern: '*://localhost:3001/api/cart', requestStage: 'Request' }],
  });
  await openHeaderDrawer();
  const readRequest = await pausedRead;
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Đang tải giỏ hàng")',
    ),
    true,
    'Drawer read shows loading while the real request is paused.',
  );
  await browser.command('Fetch.failRequest', { requestId: readRequest.requestId, errorReason: 'Failed' });
  await browser.waitFor(
    'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Chưa tải được giỏ hàng")',
    'drawer distinguishes API error',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Không có sản phẩm nào trong giỏ hàng")',
    ),
    false,
    'Cart read error is not mistaken for empty.',
  );
  await browser.command('Fetch.disable');
  await browser.clickText('button', 'Thử lại');
  await browser.waitFor(
    'document.querySelector("[data-slot=sheet-content]")?.innerText.includes("Không có sản phẩm nào trong giỏ hàng")',
    'drawer retry returns to actual empty cart',
  );
  await closeDrawerWithEscape('Giỏ hàng');

  await productAdd(mainSlug, '2');
  await browser.clickText('a', 'Xem giỏ hàng');
  await browser.waitFor(
    `location.pathname === "/cart" && document.querySelector('form[aria-label^="Số lượng"] input')?.value === "2"`,
    're-add for stock-state test',
  );
  await setStock('shortage', '10');
  await productAdd(shortageSlug, '3');
  await browser.clickText('a', 'Xem giỏ hàng');
  await browser.waitFor(
    `document.querySelectorAll('form[aria-label^="Số lượng"] input').length === 2`,
    'available shortage fixture added before stock drop',
  );
  await setStock('shortage', '1');
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.readyState === "complete" && document.body.innerText.includes("Vượt lượng hiện có")',
    'stock drop preserves selected quantity with warning',
  );
  const shortageRow = await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(shortageSku)}));
    return row ? { quantity: row.querySelector('input')?.value, warning: row.innerText.includes('Vượt lượng hiện có') } : null;
  })()`);
  assert.deepEqual(shortageRow, { quantity: '3', warning: true });
  await browser.setViewport(360, 800);
  await assertNoOverflow('mobile /cart', 360);
  await capture('cart-mobile.png');
  await openHeaderDrawer();
  const mobileDrawerWidth = await browser.evaluate(
    'document.querySelector("[data-slot=sheet-content]")?.getBoundingClientRect().width',
  );
  assert.equal(mobileDrawerWidth, 360, 'Mobile cart drawer fills the available viewport width.');
  await assertNoOverflow('mobile cart drawer', 360);
  await capture('cart-drawer-mobile.png');
  await closeDrawerWithEscape('Giỏ hàng');
  await browser.setViewport(1280, 800);

  const beforeOverStockIncrease = apiResponses.filter((response) => response.method === 'PUT').length;
  const successfulBeforeOverStockIncrease = apiResponses.filter(
    (response) => response.method === 'PUT' && response.status === 200,
  ).length;
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(shortageSku)}));
    row?.querySelector('button[aria-label="Tăng số lượng"]')?.click();
  })()`);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(shortageSku)}))?.querySelector('input')?.value === '4'`,
    'stock-limited increase remains a local draft',
  );
  assert.equal(
    apiResponses.filter((response) => response.method === 'PUT').length,
    beforeOverStockIncrease,
    'Stock validation waits for explicit batch save.',
  );
  await browser.clickText('button', 'Cập nhật giỏ hàng');
  await waitForPutCount(beforeOverStockIncrease + 1, 'stock-limited batch request', true);
  await browser.waitFor(
    'document.body.innerText.includes("Số lượng muốn thêm vượt lượng có thể bán hiện tại")',
    'batch stock gate reports shortage',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(shortageSku)}))?.querySelector('input')?.value === '4'`,
    ),
    true,
    'Failed batch retains the unsaved quantity draft.',
  );
  assert.equal(
    apiResponses.filter((response) => response.method === 'PUT' && response.status === 200).length,
    successfulBeforeOverStockIncrease,
    'Failed batch does not commit a partial cart update.',
  );
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(shortageSku)}));
    row?.querySelector('button[aria-label="Giảm số lượng"]')?.click();
  })()`);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(shortageSku)}))?.querySelector('input')?.value === '3'`,
    'over-stock quantity can be reduced locally',
  );
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(shortageSku)}));
    row?.querySelector('button[aria-label="Giảm số lượng"]')?.click();
  })()`);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(shortageSku)}))?.querySelector('input')?.value === '2'`,
    'over-stock quantity can be reduced locally',
  );
  await browser.clickText('button', 'Cập nhật giỏ hàng');
  await waitForPutCount(successfulBeforeOverStockIncrease + 1, 'over-stock decrease batch');
  await browser.waitFor(
    'document.body.innerText.includes("Đã cập nhật giỏ hàng")',
    'over-stock decrease saves successfully',
  );

  await setStock('pending', '10');
  await productAdd(pendingSlug, '2');
  await browser.clickText('a', 'Xem giỏ hàng');
  await browser.waitFor(
    `document.querySelectorAll('form[aria-label^="Số lượng"] input').length === 3`,
    'pending fixture added while stock is recorded',
  );
  await setStock('pending', '0', 'OPENING_PENDING');
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.readyState === "complete" && document.body.innerText.includes("Chưa xác nhận tồn")',
    'existing line distinguishes pending stock from zero',
  );
  await capture('cart-stock-states.png');
  const pendingWriteCount = apiResponses.filter((response) => response.method === 'PUT').length;
  const pendingSuccessfulWriteCount = apiResponses.filter(
    (response) => response.method === 'PUT' && response.status === 200,
  ).length;
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(pendingSku)}));
    row?.querySelector('button[aria-label="Tăng số lượng"]')?.click();
  })()`);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(pendingSku)}))?.querySelector('input')?.value === '3'`,
    'unknown-stock increase remains a local draft',
  );
  assert.equal(
    apiResponses.filter((response) => response.method === 'PUT').length,
    pendingWriteCount,
    'Unknown-stock draft does not write before Save.',
  );
  await browser.clickText('button', 'Cập nhật giỏ hàng');
  await waitForPutCount(pendingWriteCount + 1, 'unknown-stock batch request', true);
  await browser.waitFor(
    'document.body.innerText.includes("Không thể cập nhật số lượng")',
    'unknown-stock batch rejection is visible',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(pendingSku)}))?.querySelector('input')?.value === '3'`,
    ),
    true,
    'Unknown-stock failure retains the draft.',
  );
  assert.equal(
    apiResponses.filter((response) => response.method === 'PUT' && response.status === 200).length,
    pendingSuccessfulWriteCount,
    'Unknown-stock failure leaves every saved cart line untouched.',
  );
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(pendingSku)}));
    row?.querySelector('button[aria-label="Giảm số lượng"]')?.click();
  })()`);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(pendingSku)}))?.querySelector('input')?.value === '2'`,
    'unknown-stock quantity returns to its saved value without a write',
  );

  await browser.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await openHeaderDrawer();
  const reducedSheet = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ panel: getComputedStyle(document.querySelector("[data-slot=sheet-content]")).transitionProperty, overlay: getComputedStyle(document.querySelector("[data-slot=sheet-overlay]")).transitionProperty })',
    ),
  );
  assert.deepEqual(reducedSheet, { panel: 'none', overlay: 'none' });
  await browser.command('Emulation.setEmulatedMedia', { features: [] });
  await closeDrawerWithEscape('Giỏ hàng');

  await loginAs(customerEmail, 'CUSTOMER');
  await browser.waitFor(
    `location.pathname === "/cart" && document.querySelectorAll('form[aria-label^="Số lượng"] input').length === 3`,
    'guest-to-CUSTOMER merge remains visible through cart provider',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some((button) => button.getAttribute("aria-label")?.startsWith("Giỏ hàng"))',
    ),
    true,
    'CUSTOMER sees the cart trigger.',
  );
  await loginAs(staffEmail, 'STAFF');
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Bạn không có quyền mở trang này"',
    'STAFF cannot render /cart',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some((button) => button.getAttribute("aria-label")?.startsWith("Giỏ hàng"))',
    ),
    false,
    'STAFF has no cart trigger.',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Sofa kiểm thử cart")'),
    false,
    'STAFF cannot see prior guest/CUSTOMER cart content.',
  );
  await loginAs(adminEmail, 'ADMIN');
  await browser.waitFor('location.pathname === "/admin"', 'ADMIN stays in Admin layout');
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some((button) => button.getAttribute("aria-label")?.startsWith("Giỏ hàng"))',
    ),
    false,
    'ADMIN has no Storefront cart trigger.',
  );
} finally {
  await browser.close();
}
