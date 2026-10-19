import assert from 'node:assert/strict';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CATALOG_APP_URL || 'http://localhost:5173';
const origin = new URL(applicationUrl).origin;
const browser = await connectCatalogChrome(applicationUrl);
const categoryId = '660000000000000000000001';
const leafId = '660000000000000000000002';
const productId = '660000000000000000000003';
const product = {
  id: productId,
  name: 'Sofa điều hướng kiểm thử',
  productCode: 'NAV-SOFA-001',
  slug: 'sofa-dieu-huong-kiem-thu',
  categoryId: leafId,
  businessStatus: 'ACTIVE',
  images: [],
  startingPriceVnd: '8500000',
  hasPriceRange: true,
  description: 'Dữ liệu trình bày giả chỉ dùng để kiểm tra điều hướng UI.',
  variants: [{ id: '660000000000000000000004', sku: 'NAV-SOFA-SKU', attributes: { material: 'Vải', color: 'Xám' }, priceVnd: '8500000', isActive: true }],
};

function fulfilledJson(value) {
  return {
    responseCode: 200,
    responseHeaders: [
      { name: 'Content-Type', value: 'application/json; charset=utf-8' },
      { name: 'Access-Control-Allow-Origin', value: origin },
      { name: 'Access-Control-Allow-Credentials', value: 'true' },
      { name: 'Vary', value: 'Origin' },
    ],
    body: Buffer.from(JSON.stringify(value)).toString('base64'),
  };
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280);
  browser.on('Fetch.requestPaused', async (params) => {
    const url = new URL(params.request.url);
    const path = url.pathname;
    let body;
    if (path === '/api/auth/me') {
      body = { user: { id: '660000000000000000000099', email: 'nav-smoke@example.invalid', displayName: 'ADMIN browser smoke', role: 'ADMIN' } };
    } else if (path === '/api/auth/admin/accounts') {
      body = { accounts: [] };
    } else if (path === '/api/admin/catalog/categories') {
      body = { categories: [{ id: categoryId, name: 'Phòng khách', parentId: null, isActive: true, canReceiveChild: true, children: [{ id: leafId, name: 'Sofa', parentId: categoryId, isActive: true, canReceiveChild: false, children: [] }] }] };
    } else if (path === '/api/admin/catalog/products') {
      body = { items: [product], page: 1, pageSize: 12, totalItems: 1, totalPages: 1 };
    } else if (path === `/api/admin/catalog/products/${productId}`) {
      body = { product };
    }

    if (body) await browser.command('Fetch.fulfillRequest', { requestId: params.requestId, ...fulfilledJson(body) });
    else await browser.command('Fetch.continueRequest', { requestId: params.requestId });
  });
  await browser.command('Fetch.enable', {
    patterns: [{ urlPattern: '*://*/api/*', requestStage: 'Request' }],
  });

  await browser.navigate(applicationUrl);
  await browser.waitFor('Array.from(document.querySelectorAll("a")).some(link => link.innerText.trim() === "Quản lý danh mục")', 'ADMIN catalog links in the current account screen');
  const rootLinks = JSON.parse(await browser.evaluate('JSON.stringify(Array.from(Array.from(document.querySelectorAll("nav")).find(nav=>nav.getAttribute("aria-label")==="Điều hướng cửa hàng và catalog").querySelectorAll("a")).map(link=>({text:link.innerText.trim(),path:new URL(link.href).pathname})))'));
  assert.ok(rootLinks.some((link) => link.path === '/products'), `Public catalog link missing: ${JSON.stringify(rootLinks)}`);
  assert.ok(rootLinks.some((link) => link.path === '/admin/catalog/categories'), `Category link missing: ${JSON.stringify(rootLinks)}`);
  assert.ok(rootLinks.some((link) => link.path === '/admin/catalog/products'), `Product/SKU link missing: ${JSON.stringify(rootLinks)}`);
  const desktop = await browser.evaluate('JSON.stringify({viewport:innerWidth,document:document.documentElement.scrollWidth})').then(JSON.parse);
  assert.ok(desktop.document <= desktop.viewport, `Desktop account navigation overflow: ${JSON.stringify(desktop)}`);
  await browser.evaluate('Array.from(Array.from(document.querySelectorAll("nav")).find(nav=>nav.getAttribute("aria-label")==="Điều hướng cửa hàng và catalog").querySelectorAll("a"))[0].focus()');
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(await browser.evaluate('document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineStyle !== "none"'), true);

  await browser.clickText('a', 'Quản lý danh mục');
  await browser.waitFor('location.pathname === "/admin/catalog/categories" && document.querySelector("h1")?.innerText === "Danh mục"', 'category management via account navigation');
  await browser.waitFor('document.body.innerText.includes("Cây danh mục")', 'category tree content');
  assert.equal(await browser.evaluate('document.body.innerText.includes("Cây danh mục")'), true);

  await browser.evaluate('Array.from(Array.from(document.querySelectorAll("nav")).find(nav=>nav.getAttribute("aria-label")==="Điều hướng catalog quản trị").querySelectorAll("a")).find(link=>link.innerText.trim()==="Sản phẩm").click()');
  await browser.waitFor('location.pathname === "/admin/catalog/products" && document.querySelector("h1")?.innerText === "Sản phẩm"', 'product and SKU management page');
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(product.name)})`, 'catalog product row');
  await browser.clickText('a', 'Sửa');
  await browser.waitFor('location.pathname === "/admin/catalog/products/660000000000000000000003" && Array.from(document.querySelectorAll("h2")).some(heading=>heading.innerText==="Biến thể SKU")', 'variant editor route');
  assert.equal(await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(product.variants[0].sku)})`), true);

  await browser.clickText('a', 'Quay lại sản phẩm');
  await browser.waitFor('location.pathname === "/admin/catalog/products"', 'return to Admin product list');
  await browser.clickText('a', 'Quản lý');
  await browser.waitFor('location.pathname === "/admin/catalog/products"', 'catalog top navigation');
  await browser.clickText('a', 'Tài khoản');
  await browser.waitFor('location.pathname === "/" && Array.from(document.querySelectorAll("a")).some(link=>link.innerText.trim()==="Sản phẩm công khai")', 'return to account screen');
  await browser.clickText('a', 'Sản phẩm công khai');
  await browser.waitFor('location.pathname === "/products" && document.querySelector("h1")?.innerText.includes("Tìm món đồ")', 'public product browse route');

  await browser.setViewport(360);
  const mobile = await browser.evaluate('JSON.stringify({viewport:innerWidth,document:document.documentElement.scrollWidth})').then(JSON.parse);
  assert.equal(mobile.viewport, 360);
  assert.ok(mobile.document <= mobile.viewport, `Mobile account/catalog navigation overflow: ${JSON.stringify(mobile)}`);

  console.log('Live localhost:5173 React app exposed account-to-category/product/SKU and public browse paths; admin identity and admin GET DTOs were mocked in Chrome only, with no database writes.');
} finally {
  await browser.command('Fetch.disable').catch(() => undefined);
  browser.close();
}
