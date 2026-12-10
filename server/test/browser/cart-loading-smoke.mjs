import assert from 'node:assert/strict';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CART_APP_URL || 'http://localhost:5174';
const productSlug = process.env.CART_PRODUCT_SLUG;
assert.ok(productSlug, 'Set CART_PRODUCT_SLUG from the guarded cart fixture.');
const browser = await connectCatalogChrome(applicationUrl);
const pausedRequestIds = [];
let released = false;

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280, 800);
  browser.on('Fetch.requestPaused', (event) => {
    if (!released && new URL(event.request.url).pathname === '/api/cart' && event.request.method === 'GET') {
      pausedRequestIds.push(event.requestId);
      return;
    }
    void browser.command('Fetch.continueRequest', { requestId: event.requestId }).catch(() => undefined);
  });
  await browser.command('Fetch.enable', {
    patterns: [{ urlPattern: '*://*/api/cart', requestStage: 'Request' }],
  });
  await browser.navigate(`${applicationUrl}/products/${encodeURIComponent(productSlug)}`);
  await browser.waitFor(
    'document.querySelector("h1") && Boolean(document.getElementById("product-cart-quantity"))',
    'eligible product detail',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Đang tải giỏ hàng…")',
    'guest cart loading state',
  );
  assert.ok(
    pausedRequestIds.length > 0,
    'The real cart API request must be held while the loading state is asserted.',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Đang tải giỏ hàng…" && button.disabled)',
    ),
    true,
  );

  released = true;
  await Promise.all(
    pausedRequestIds.map((requestId) =>
      browser.command('Fetch.continueRequest', { requestId }).catch(() => undefined),
    ),
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thêm vào giỏ" && !button.disabled)',
    'cart ready after API response',
  );
  await browser.command('Fetch.disable');
  console.log(
    'Cart loading state and disabled add action were verified before the live API response was released.',
  );
} finally {
  released = true;
  await browser.command('Fetch.disable').catch(() => undefined);
  browser.close();
}
