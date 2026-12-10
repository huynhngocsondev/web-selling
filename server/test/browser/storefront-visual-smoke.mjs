import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CATALOG_APP_URL || 'http://localhost:5174';
const apiUrl = process.env.AUTH_API_URL || 'http://localhost:3001';
const screenshotDirectory = process.env.STOREFRONT_SCREENSHOT_DIR;
assert.ok(screenshotDirectory, 'Set STOREFRONT_SCREENSHOT_DIR to an external temporary directory.');
await mkdir(screenshotDirectory, { recursive: true });
const browser = await connectCatalogChrome(applicationUrl);
const apiResponses = [];

browser.on('Network.responseReceived', (event) => {
  const url = new URL(event.response.url);
  if (url.pathname.startsWith('/api/'))
    apiResponses.push({ path: url.pathname, status: event.response.status });
});

async function capture(name) {
  const result = await browser.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  const path = resolve(screenshotDirectory, name);
  await writeFile(path, Buffer.from(result.data, 'base64'));
  console.log(`Captured ${path}`);
}

async function assertNoOverflow(label, width) {
  const dimensions = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })',
    ),
  );
  assert.equal(dimensions.viewport, width, `${label} viewport width`);
  assert.ok(dimensions.document <= width, `${label} overflows horizontally: ${JSON.stringify(dimensions)}`);
}

async function assertRealCatalogFixtures() {
  const [categoryResponse, productResponse] = await Promise.all([
    fetch(`${apiUrl}/api/catalog/categories`),
    fetch(`${apiUrl}/api/catalog/products`),
  ]);
  assert.equal(categoryResponse.status, 200);
  assert.equal(productResponse.status, 200);
  const [{ categories }, { items }] = await Promise.all([categoryResponse.json(), productResponse.json()]);
  const livingRoom = categories.find((category) => category.name === 'Phòng khách');
  assert.ok(
    livingRoom?.children.some((category) => category.name === 'Sofa'),
    'Parent and child categories must come from the API.',
  );
  assert.ok(
    items.some((product) => product.name === 'Sofa kiểm thử Milano'),
    'Product fixture must come from the API.',
  );
  return [
    { path: '/api/catalog/categories', status: categoryResponse.status },
    { path: '/api/catalog/products', status: productResponse.status },
  ];
}

try {
  const liveResponses = await assertRealCatalogFixtures();
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');

  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tìm món đồ hợp với không gian sống"',
    'Storefront home',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Sofa kiểm thử Milano")',
    'real home product fixture',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=img]")).some((image) => !image.hidden && image.innerText.includes("Ảnh không tải được"))',
    'honest fallback for the non-image test fixture',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("#storefront-hero-image img[data-hero-slide]").length === 3 && document.querySelector("#storefront-hero-image img[data-hero-slide=\\"0\\"]")?.getAttribute("src") === "/home-dining-room.webp" && document.querySelector("#storefront-hero-image img[data-hero-slide=\\"0\\"]")?.dataset.active === "true"',
    ),
    true,
    'Home must show the first owner-supplied interior photo in a three-image carousel.',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("#storefront-hero-image button").length === 3 && Array.from(document.querySelectorAll("#storefront-hero-image button")).every((button, index) => button.getAttribute("aria-label") === `Hiển thị ảnh ${index + 1}`)',
    ),
    true,
    'The carousel must expose exactly one selection button per image, with no arrows.',
  );
  assert.equal(
    await browser.evaluate(`(() => {
    const active = document.querySelector('#storefront-hero-image .hero-slide-indicator[data-active="true"]');
    const inactive = document.querySelector('#storefront-hero-image .hero-slide-indicator[data-active="false"]');
    const progress = document.querySelector('#storefront-hero-image .hero-slide-progress');
    const button = active?.parentElement;
    return active?.getBoundingClientRect().width > inactive?.getBoundingClientRect().width &&
      getComputedStyle(progress).animationDuration === '5s' &&
      getComputedStyle(button).backgroundColor === 'rgba(0, 0, 0, 0)';
  })()`),
    true,
    'Only the active indicator must expand and fill over five seconds on a transparent control surface.',
  );
  await browser.waitFor(
    'document.querySelector("#storefront-hero-image img[data-hero-slide=\\"1\\"]")?.dataset.active === "true"',
    'hero advances to the second photo after five seconds',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some((link) => link.innerText.trim() === "Khám phá sản phẩm" && new URL(link.href).pathname === "/products")',
    ),
    true,
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("nav")).find((nav) => nav.getAttribute("aria-label") === "Danh mục sản phẩm")?.querySelector("details summary")?.innerText.trim() === "Danh mục"',
    ),
    true,
    'Desktop category navigation must use a dedicated menu trigger.',
  );
  const menuHierarchy = JSON.parse(
    await browser.evaluate(`JSON.stringify(Array.from(document.querySelectorAll('nav[aria-label="Danh mục sản phẩm"] details > div > ul > li')).map((item) => ({
    parent: item.querySelector(':scope > a')?.textContent.trim(),
    children: Array.from(item.querySelectorAll(':scope > ul > li > a')).map((child) => child.textContent.trim()),
  })))`),
  );
  assert.ok(
    menuHierarchy.some((item) => item.parent === 'Phòng khách' && item.children.includes('Sofa')),
    `Desktop mega-menu must preserve parent/child hierarchy: ${JSON.stringify(menuHierarchy)}`,
  );
  const searchWidth = await browser.evaluate(
    'document.getElementById("storefront-search")?.getBoundingClientRect().width',
  );
  assert.ok(
    searchWidth > 0 && searchWidth <= 640,
    `Desktop search must stay bounded inside the centered header; got ${searchWidth}px.`,
  );
  const categoryHierarchy = JSON.parse(
    await browser.evaluate(`JSON.stringify(Array.from(document.querySelectorAll('section[aria-labelledby="storefront-categories"] > ul > li')).map((item) => ({
    parent: item.querySelector('h3')?.textContent.trim(),
    children: Array.from(item.querySelectorAll(':scope > ul > li')).map((child) => child.innerText.trim()),
  })))`),
  );
  assert.ok(
    categoryHierarchy.some((item) => item.parent === 'Phòng khách' && item.children.includes('Sofa')),
    `Home category links must preserve parent/child hierarchy: ${JSON.stringify(categoryHierarchy)}`,
  );
  await assertNoOverflow('Storefront home desktop', 1280);
  await capture('storefront-home-desktop.png');
  await browser.evaluate(
    'Array.from(document.querySelectorAll("nav")).find((nav) => nav.getAttribute("aria-label") === "Danh mục sản phẩm")?.querySelector("details summary")?.click()',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("nav")).find((nav) => nav.getAttribute("aria-label") === "Danh mục sản phẩm")?.querySelector("details")?.open',
    'desktop category mega-menu opens',
  );
  await capture('storefront-category-menu-desktop.png');
  await browser.evaluate(
    'Array.from(document.querySelectorAll("nav")).find((nav) => nav.getAttribute("aria-label") === "Danh mục sản phẩm")?.querySelector("details summary")?.click()',
  );

  await browser.setViewport(360, 800);
  await browser.waitFor('innerWidth === 360', 'mobile home viewport');
  await assertNoOverflow('Storefront home mobile', 360);
  await capture('storefront-home-mobile.png');
  await browser.evaluate(
    'Array.from(document.querySelectorAll("button")).find((button) => button.getAttribute("aria-label") === "Mở menu cửa hàng")?.focus()',
  );
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.waitFor(
    'Boolean(document.querySelector("[role=dialog]"))',
    'mobile category drawer opens by keyboard',
  );
  await browser.clickText('summary', 'Phòng khách');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=dialog] a")).some((link) => link.innerText.trim() === "Sofa")',
    'nested mobile child category',
  );
  await capture('storefront-category-menu-mobile.png');
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor(
    '!document.querySelector("[role=dialog]")',
    'mobile category drawer closes by keyboard',
  );

  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/products`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.includes("Tìm món đồ")',
    'Storefront product listing',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Sofa kiểm thử Milano")',
    'real listing product fixture',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=img]")).some((image) => !image.hidden && image.innerText.includes("Ảnh không tải được"))',
    'listing fallback for the non-image test fixture',
  );
  assert.equal(
    await browser.evaluate(
      `Array.from(document.querySelectorAll('nav[aria-label="Cây danh mục sản phẩm"] > ul > li')).some((item) => item.innerText.includes('Phòng khách') && Array.from(item.querySelectorAll(':scope > ul > li')).some((child) => child.innerText.includes('Sofa')))`,
    ),
    true,
    'Listing filters must expose the API category hierarchy.',
  );
  await assertNoOverflow('Storefront listing desktop', 1280);
  await capture('storefront-listing-desktop.png');

  await browser.setViewport(360, 800);
  await browser.waitFor('innerWidth === 360', 'mobile listing viewport');
  await assertNoOverflow('Storefront listing mobile', 360);
  await capture('storefront-listing-mobile.png');

  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/products/sofa-kiem-thu-milano`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Sofa kiểm thử Milano"',
    'Storefront product detail',
  );
  await browser.waitFor('Boolean(document.querySelector("fieldset"))', 'real product variant data');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=img]")).some((image) => !image.hidden && image.innerText.includes("Ảnh không tải được"))',
    'detail gallery fallback for the non-image test fixture',
  );
  await assertNoOverflow('Storefront detail desktop', 1280);
  await capture('storefront-detail-desktop.png');

  await browser.setViewport(360, 800);
  await browser.waitFor('innerWidth === 360', 'mobile product detail viewport');
  await assertNoOverflow('Storefront detail mobile', 360);
  await capture('storefront-detail-mobile.png');

  for (const response of liveResponses)
    assert.ok(apiResponses.some((item) => item.path === response.path && item.status === response.status));
  assert.ok(
    apiResponses.some(
      (item) => item.path === '/api/catalog/products/sofa-kiem-thu-milano' && item.status === 200,
    ),
    'Product detail must call the live API.',
  );
  console.log(
    `Storefront desktop/mobile screenshots captured using live catalog API responses: ${JSON.stringify([...liveResponses, ...apiResponses])}`,
  );
} finally {
  browser.close();
}
