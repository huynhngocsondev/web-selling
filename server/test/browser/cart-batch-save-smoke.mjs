import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CART_APP_URL || 'http://localhost:5174';
const screenshotDirectory = process.env.CART_SCREENSHOT_DIR;
const mainSlug = process.env.CART_PRODUCT_SLUG;
const secondSlug = process.env.CART_SHORTAGE_PRODUCT_SLUG;
assert.ok(mainSlug && secondSlug, 'Set guarded cart fixture product slugs.');
if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });

const browser = await connectCatalogChrome(applicationUrl);
const cartWrites = [];
const javascriptDialogs = [];
let loadEventCount = 0;
browser.on('Network.requestWillBeSent', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'PUT' && url.pathname.startsWith('/api/cart/items')) {
    cartWrites.push({ path: url.pathname, postData: event.request.postData });
  }
});
browser.on('Page.javascriptDialogOpening', (event) => javascriptDialogs.push(event));
browser.on('Page.loadEventFired', () => {
  loadEventCount += 1;
});

async function addProduct(slug, quantity) {
  await browser.navigate(`${applicationUrl}/products/${encodeURIComponent(slug)}`);
  await browser.waitFor(
    'Boolean(document.getElementById("product-cart-quantity"))',
    'eligible product detail',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thêm vào giỏ" && !button.disabled)',
    'cart is ready',
  );
  await browser.evaluate(`(() => {
    const field = document.getElementById('product-cart-quantity');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, ${JSON.stringify(quantity)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await browser.clickText('button', 'Thêm vào giỏ');
  await browser.waitFor(
    'Boolean(document.querySelector("[data-slot=sheet-content]"))',
    'successful add opens drawer',
  );
  await browser.clickText('a', 'Xem giỏ hàng');
  await browser.waitFor(
    'location.pathname === "/cart" && !document.querySelector("[data-slot=sheet-content]")',
    'open cart page',
  );
}

async function waitForWriteCount(count) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (cartWrites.length >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for cart PUT count ${count}: ${JSON.stringify(cartWrites)}`);
}

async function waitForDialogCount(count, label) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (javascriptDialogs.length >= count) return javascriptDialogs[count - 1];
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Chrome did not open the expected native beforeunload confirmation (${label}).`);
}

async function waitForPageLoadCount(count, label) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (loadEventCount >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Chrome did not finish ${label}.`);
}

async function clickRealControl(selector, label) {
  const point = JSON.parse(
    await browser.evaluate(`JSON.stringify((() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element || element.disabled) return null;
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })())`),
  );
  assert.ok(point, `A real mouse target is required for ${label}.`);
  await browser.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await browser.command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
  await browser.command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
}

async function capture(name) {
  if (!screenshotDirectory) return;
  const screenshot = await browser.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(resolve(screenshotDirectory, name), Buffer.from(screenshot.data, 'base64'));
}

function setStock(kind, onHand, status = 'OPENING_RECORDED') {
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
    {
      cwd: process.cwd(),
      env: { ...process.env, CART_STOCK_KIND: kind, CART_STOCK_ON_HAND: onHand, CART_STOCK_STATUS: status },
      encoding: 'utf8',
    },
  );
  assert.equal(
    result.status,
    0,
    `Guarded cart stock fixture update failed (${kind}/${status}): ${result.stderr}`,
  );
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280, 800);
  await addProduct(mainSlug, '2');
  await addProduct(secondSlug, '1');
  await browser.waitFor(
    `document.querySelectorAll('form[aria-label^="Số lượng"] input').length === 2`,
    'two saved rows',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Cập nhật giỏ hàng")?.disabled',
    ),
    true,
    'Save is disabled when the cart has no drafts.',
  );
  const stepperGeometry = JSON.parse(
    await browser.evaluate(`JSON.stringify((() => {
    const group = document.querySelector('form[aria-label^="Số lượng"] [role="group"]');
    return Array.from(group?.querySelectorAll('button, input') ?? []).map((control) => {
      const rect = control.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
  })())`),
  );
  assert.deepEqual(
    stepperGeometry,
    [
      { width: 44, height: 44 },
      { width: 44, height: 44 },
      { width: 44, height: 44 },
    ],
    'The shared quantity stepper has three joined, equal 44px controls.',
  );
  assert.equal(
    await browser.evaluate(`document.querySelector('form[aria-label^="Số lượng"] input')?.type === 'text'`),
    true,
    'Direct quantity entry uses a text input without native number spinners.',
  );
  await browser.evaluate(`(() => {
    const field = document.querySelector('form[aria-label^="Số lượng"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, '12345');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === '12345'`,
    'five-digit quantity remains visible in the input value',
  );
  await browser.evaluate('window.scrollTo(0, 0)');
  await capture('cart-quantity-multidigit-desktop.png');
  await browser.evaluate(`(() => {
    const field = document.querySelector('form[aria-label^="Số lượng"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, '2');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Cập nhật giỏ hàng")?.disabled',
    'restored quantity clears the temporary display check',
  );

  const writesBeforeDraft = cartWrites.length;
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-T049BASE-01'));
    row?.querySelector('button[aria-label="Tăng số lượng"]')?.click();
  })()`);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-T049BASE-01'))?.querySelector('input')?.value === '3'`,
    'first quantity draft',
  );
  assert.equal(
    cartWrites.length,
    writesBeforeDraft,
    `Editing quantity must not send a PUT before explicit batch save. Current writes: ${JSON.stringify(cartWrites.slice(writesBeforeDraft))}`,
  );

  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-SHORTAGE-T049BASE-01'));
    const field = row?.querySelector('input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, '0');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    if (!document.querySelector('button') || !Array.from(document.querySelectorAll('button')).find((button) => button.innerText.trim() === 'Cập nhật giỏ hàng')?.disabled) {
      throw new Error('Save must be disabled while any quantity draft is invalid.');
    }
    setter.call(field, '2');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    field.focus();
  })()`);
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.evaluate(
    `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-SHORTAGE-T049BASE-01'))?.querySelector('input')?.blur()`,
  );
  assert.equal(cartWrites.length, writesBeforeDraft, 'Typing, Enter and blur do not autosave.');
  assert.equal(await browser.evaluate('document.body.innerText.includes("Có thay đổi chưa lưu")'), true);
  await browser.clickText('button', 'Cập nhật giỏ hàng');
  await waitForWriteCount(writesBeforeDraft + 1);
  const batchWrites = cartWrites.slice(writesBeforeDraft);
  assert.equal(batchWrites.length, 1);
  assert.equal(batchWrites[0]?.path, '/api/cart/items');
  assert.equal(
    JSON.parse(batchWrites[0]?.postData ?? '{}').items.length,
    2,
    'One Save submits both changed cart lines.',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Đã cập nhật giỏ hàng")',
    'successful batch save confirmation',
  );
  await browser.evaluate('window.scrollTo(0, 0)');
  await capture('cart-batch-saved-desktop.png');

  setStock('shortage', '2');
  const beforeRejectedBatch = cartWrites.length;
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-SHORTAGE-T049BASE-01'));
    row?.querySelector('button[aria-label="Tăng số lượng"]')?.click();
  })()`);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-SHORTAGE-T049BASE-01'))?.querySelector('input')?.value === '3'`,
    'over-stock quantity remains an editable draft',
  );
  assert.equal(cartWrites.length, beforeRejectedBatch, 'A stock-limited draft does not write until Save.');
  await browser.clickText('button', 'Cập nhật giỏ hàng');
  await waitForWriteCount(beforeRejectedBatch + 1);
  await browser.waitFor(
    'document.body.innerText.includes("Không thể cập nhật số lượng")',
    'stock rejection keeps the draft and reports its row',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-SHORTAGE-T049BASE-01'))?.querySelector('input')?.value === '3'`,
    ),
    true,
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Có thay đổi chưa lưu")'),
    true,
    'Failed batch preserves dirty state.',
  );

  setStock('shortage', '10');
  const beforeRetry = cartWrites.length;
  await browser.clickText('button', 'Cập nhật giỏ hàng');
  await waitForWriteCount(beforeRetry + 1);
  await browser.waitFor(
    'document.body.innerText.includes("Đã cập nhật giỏ hàng")',
    'retry succeeds after stock is restored',
  );

  await browser.evaluate(`(() => {
    const first = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-T049BASE-01'));
    const second = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-SHORTAGE-T049BASE-01'));
    first?.querySelector('button[aria-label="Tăng số lượng"]')?.click();
    const field = second?.querySelector('input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(field, '4');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await browser.setViewport(360, 800);
  const multiLineMobile = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scroll: document.documentElement.scrollWidth })',
    ),
  );
  assert.deepEqual(
    multiLineMobile,
    { width: 360, scroll: 360 },
    'Multiple dirty cart lines fit on mobile without horizontal overflow.',
  );
  await browser.evaluate('window.scrollTo(0, 0)');
  await capture('cart-batch-dirty-mobile.png');
  await browser.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await capture('cart-batch-dirty-mobile-bottom.png');
  await browser.setViewport(1280, 800);
  await browser.evaluate('window.scrollTo(0, 0)');
  await capture('cart-batch-dirty-desktop.png');
  await browser.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await capture('cart-batch-dirty-desktop-bottom.png');
  await browser.evaluate('window.scrollTo(0, 0)');
  const beforeDelete = cartWrites.length;
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('CART-T049BASE-01'));
    row?.querySelector('button[aria-label^="Xóa "]')?.click();
  })()`);
  await browser.waitFor(
    `document.querySelectorAll('form[aria-label^="Số lượng"] input').length === 1`,
    'delete removes only the selected saved row',
  );
  assert.equal(
    await browser.evaluate(`document.querySelector('form[aria-label^="Số lượng"] input')?.value === '4'`),
    true,
    'Deleting another row preserves this unsaved quantity draft.',
  );
  assert.equal(cartWrites.length, beforeDelete, 'Deleting a row does not auto-save other quantity drafts.');
  await browser.setViewport(360, 800);
  const mobileViewport = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scroll: document.documentElement.scrollWidth })',
    ),
  );
  assert.deepEqual(
    mobileViewport,
    { width: 360, scroll: 360 },
    'Dirty cart fits the mobile viewport without horizontal overflow.',
  );
  assert.equal(
    await browser.evaluate(
      `(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })()`,
    ),
    true,
    'Dirty drafts activate the beforeunload guard.',
  );
  await clickRealControl(
    'form[aria-label^="Số lượng"] button[aria-label="Tăng số lượng"]',
    'user activation before native reload prompt',
  );
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === '5'`,
    'real input changes before native reload prompt',
  );
  const cancelDialogIndex = javascriptDialogs.length + 1;
  await browser.command('Page.reload');
  const cancelDialog = await waitForDialogCount(cancelDialogIndex, 'cancel reload');
  assert.equal(
    cancelDialog.type,
    'beforeunload',
    'The real browser must expose its native beforeunload dialog.',
  );
  await browser.command('Page.handleJavaScriptDialog', { accept: false });
  await browser.waitFor(
    `location.pathname === "/cart" && document.querySelector('form[aria-label^="Số lượng"] input')?.value === '5' && document.body.innerText.includes("Có thay đổi chưa lưu")`,
    'canceling native reload keeps route and dirty draft',
  );
  await browser.clickText('a', 'Tiếp tục xem sản phẩm');
  await browser.waitFor(
    'document.body.innerText.includes("Rời trang khi còn thay đổi?")',
    'internal link is guarded while draft is dirty',
  );
  await browser.clickText('button', 'Quay lại');
  assert.equal(
    await browser.evaluate(
      'location.pathname === "/cart" && document.body.innerText.includes("Có thay đổi chưa lưu")',
    ),
    true,
    'Staying preserves the draft.',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'document.body.innerText.includes("Rời trang khi còn thay đổi?")',
    'browser Back is guarded while draft is dirty',
  );
  await browser.clickText('button', 'Bỏ thay đổi và rời trang');
  await browser.waitFor(
    'location.pathname.startsWith("/products/")',
    'discarding draft follows browser Back',
  );

  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    `location.pathname === "/cart" && document.querySelector('form[aria-label^="Số lượng"] input')?.value === '3' && !document.body.innerText.includes("Có thay đổi chưa lưu")`,
    'discarded draft is absent after direct cart navigation',
  );
  await clickRealControl(
    'form[aria-label^="Số lượng"] button[aria-label="Tăng số lượng"]',
    'real user edit before accepting reload',
  );
  await browser.waitFor(
    `document.querySelector('form[aria-label^="Số lượng"] input')?.value === '4' && document.body.innerText.includes("Có thay đổi chưa lưu")`,
    'new dirty draft before accepting reload',
  );
  const acceptDialogIndex = javascriptDialogs.length + 1;
  const loadsBeforeAcceptedReload = loadEventCount;
  await browser.command('Page.reload');
  const acceptDialog = await waitForDialogCount(acceptDialogIndex, 'accept reload');
  assert.equal(acceptDialog.type, 'beforeunload', 'Accept path must use the real browser prompt.');
  await browser.command('Page.handleJavaScriptDialog', { accept: true });
  await waitForPageLoadCount(loadsBeforeAcceptedReload + 1, 'accepted reload');
  await browser.waitFor(
    `location.pathname === "/cart" && document.querySelector('form[aria-label^="Số lượng"] input')?.value === '3' && !document.body.innerText.includes("Có thay đổi chưa lưu")`,
    'accepting native reload discards only the local draft',
  );

  const cleanDialogCount = javascriptDialogs.length;
  const loadsBeforeCleanReload = loadEventCount;
  await browser.command('Page.reload');
  await waitForPageLoadCount(loadsBeforeCleanReload + 1, 'clean reload');
  assert.equal(
    javascriptDialogs.length,
    cleanDialogCount,
    'A clean cart reload must not open a beforeunload dialog.',
  );
  await browser.waitFor(
    `location.pathname === "/cart" && document.querySelector('form[aria-label^="Số lượng"] input')?.value === '3'`,
    'clean reload restores saved cart',
  );
} finally {
  await browser.close();
}
