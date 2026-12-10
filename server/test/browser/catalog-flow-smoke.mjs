import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CATALOG_APP_URL || 'http://localhost:5174';
const browser = await connectCatalogChrome(applicationUrl);

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/products`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.includes("Tìm món đồ")',
    'customer catalog page',
  );
  await browser.waitFor('document.body.innerText.includes("Sofa kiểm thử Milano")', 'seed catalog product');
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Sofa kiểm thử ngừng kinh doanh")'),
    false,
  );
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Còn hàng") || document.body.innerText.includes("Tồn kho")',
    ),
    false,
  );
  assert.equal(await browser.evaluate('document.body.innerText.includes("Từ 8.500.000 ₫")'), true);

  const desktop = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(desktop.viewport, 1280);
  assert.ok(desktop.document <= desktop.viewport, `Desktop catalog overflow: ${JSON.stringify(desktop)}`);
  await browser.evaluate(
    'Array.from(document.querySelectorAll("a")).find(link => link.innerText.includes("Sofa kiểm thử Milano")).click()',
  );
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Sofa kiểm thử Milano"',
    'product detail page',
  );
  await browser.waitFor(
    'Boolean(document.querySelector("input[type=radio][disabled]"))',
    'disabled inactive variant',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("input[type=radio]")).some(input => input.checked && !input.disabled)',
    ),
    true,
  );
  assert.equal(await browser.evaluate('document.body.innerText.includes("10.500.000 ₫")'), true);
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=img]")).some(element => !element.hidden && element.innerText.includes("Ảnh không tải được"))',
    'broken-image fallback',
  );

  await browser.setViewport(360);
  await browser.waitFor('innerWidth === 360', 'mobile viewport');
  const mobile = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(mobile.viewport, 360);
  assert.ok(mobile.document <= mobile.viewport, `Mobile detail overflow: ${JSON.stringify(mobile)}`);

  await browser.navigate(`${applicationUrl}/products/sofa-kiem-thu-ngung`);
  await browser.waitFor(
    'document.body.innerText.includes("Sofa kiểm thử ngừng kinh doanh")',
    'direct discontinued product detail',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Sản phẩm đã ngừng kinh doanh")'),
    true,
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some(button => /mua|giỏ|đặt hàng/i.test(button.innerText))',
    ),
    false,
  );

  if (process.env.CATALOG_DESKTOP_SCREENSHOT) {
    await browser.navigate(`${applicationUrl}/products`);
    await browser.waitFor(
      'document.querySelector("h1")?.innerText.includes("Tìm món đồ")',
      'catalog screenshot page',
    );
    await browser.setViewport(1280);
    const screenshot = await browser.command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.CATALOG_DESKTOP_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }

  console.log(
    'Customer catalog, category data, direct discontinued detail, inactive variant, image fallback and desktop/mobile overflow smoke passed.',
  );
} finally {
  browser.close();
}
