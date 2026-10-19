import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CATALOG_APP_URL || 'http://localhost:5174';
const adminEmail = process.env.AUTH_SMOKE_ADMIN_EMAIL;
const adminPassword = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
if (!adminEmail || !adminPassword) throw new Error('Set isolated AUTH_SMOKE_ADMIN_EMAIL and AUTH_SMOKE_ADMIN_PASSWORD.');
const browser = await connectCatalogChrome(applicationUrl);
const screenshotDirectory = process.env.ADMIN_CATALOG_SCREENSHOT_DIR;

async function captureScreenshot(name) {
  if (!screenshotDirectory) return;
  await mkdir(screenshotDirectory, { recursive: true });
  const screenshot = await browser.command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(resolve(screenshotDirectory, name), Buffer.from(screenshot.data, 'base64'));
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/login`);
  await browser.waitFor('Array.from(document.querySelectorAll("h1")).some(heading => heading.innerText.includes("mời đăng nhập"))', 'login form');
  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await browser.evaluate('Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email").control.form.requestSubmit()');
  await browser.waitFor('location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"', 'ADMIN dashboard authentication');
  await captureScreenshot('admin-dashboard-desktop.png');
  await browser.setViewport(360);
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-dashboard-mobile.png');
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/admin/accounts`);
  await browser.waitFor('document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên" && Array.from(document.querySelectorAll("h2")).some(heading => heading.innerText.trim() === "Tạo nhân viên")', 'ADMIN account management route');

  await browser.navigate(`${applicationUrl}/admin/catalog/categories`);
  await browser.waitFor('document.querySelector("h1")?.innerText === "Danh mục"', 'ADMIN category tree');
  const unique = `browser-${Date.now()}`;
  const rootName = `Danh mục ${unique}`;
  const childName = `Nhánh ${unique}`;
  await browser.clickText('button', 'Tạo danh mục gốc');
  await browser.waitFor('Boolean(document.getElementById("category-name"))', 'root category form');
  await browser.setField('Tên danh mục', rootName);
  await browser.evaluate('Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Tạo danh mục").form.requestSubmit()');
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(rootName)})`, 'new root category');
  await browser.waitFor(`Array.from(document.querySelectorAll('tr, li')).some(item => item.innerText.includes(${JSON.stringify(rootName)}))`, 'new root category row');
  await browser.evaluate('document.querySelector("#category-name").focus()');
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(await browser.evaluate('document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineStyle !== "none"'), true);
  await browser.evaluate(`(() => {
    const root = Array.from(document.querySelectorAll('tr, li')).find(item => item.innerText.includes(${JSON.stringify(rootName)}));
    const addChild = root && Array.from(root.querySelectorAll('button')).find(button => button.innerText.trim() === 'Thêm danh mục con');
    if (!addChild) throw new Error('Eligible root child action was not found.');
    addChild.click();
  })()`);
  await browser.waitFor('Boolean(document.getElementById("category-name"))', 'child category form');
  await browser.setField('Tên danh mục', childName);
  await browser.evaluate('Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Tạo danh mục").form.requestSubmit()');
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(childName)})`, 'new child category');
  assert.equal(await browser.evaluate('document.body.innerText.includes("Tối đa hai cấp")'), true);
  await browser.evaluate(`(() => {
    const root = Array.from(document.querySelectorAll('tr, li')).find(item => item.innerText.includes(${JSON.stringify(rootName)}));
    const toggle = root && Array.from(root.querySelectorAll('button')).find(button => button.innerText.trim() === 'Ẩn nhánh');
    if (!toggle) throw new Error('New root category status action was not found.');
    toggle.click();
  })()`);
  await browser.waitFor('document.body.innerText.includes("Đã ẩn nhánh này khỏi cửa hàng")', 'category branch status feedback');
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-categories-desktop.png');
  await browser.setViewport(360);
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-categories-mobile.png');
  await browser.setViewport(1280);

  await browser.navigate(`${applicationUrl}/admin/catalog/products`);
  await browser.waitFor('document.querySelector("h1")?.innerText === "Sản phẩm" && document.body.innerText.includes("Sofa kiểm thử Milano")', 'ADMIN product list');
  await captureScreenshot('admin-products-desktop.png');
  await browser.setViewport(360);
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-products-mobile.png');
  await browser.setViewport(1280);

  await browser.navigate(`${applicationUrl}/admin/catalog/products/new`);
  await browser.waitFor('document.querySelector("h1")?.innerText === "Tạo sản phẩm"', 'new product form');
  await browser.waitFor('Array.from(document.querySelectorAll("#product-category option")).some(option => option.textContent.trim() === "Sofa")', 'leaf category options');
  const leafValue = await browser.evaluate('Array.from(document.querySelectorAll("#product-category option")).find(option => option.textContent.trim() === "Sofa")?.value');
  if (!leafValue) throw new Error('Seeded leaf category option was not available.');
  await browser.setField('Tên sản phẩm', 'Sản phẩm admin browser test');
  await browser.setField('Mã sản phẩm', `BROWSER-${Date.now()}`);
  await browser.setField('Slug', `san-pham-browser-${Date.now()}`);
  await browser.setField('Danh mục lá', leafValue);
  await browser.setField('Mô tả', 'Mô tả thử nghiệm trong database riêng.');
  await browser.setField('URL ảnh mới', 'https://assets.example.invalid/browser-test.webp');
  await browser.setField('Mô tả ảnh', 'Ảnh nội thất kiểm thử');
  await browser.clickText('button', 'Thêm ảnh');
  await browser.evaluate('Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Lưu sản phẩm").form.requestSubmit()');
  await browser.waitFor('Array.from(document.querySelectorAll("h2")).some(heading => heading.innerText === "Biến thể SKU")', 'saved product and variant editor');

  const sku = `BROWSER-SKU-${Date.now()}`;
  await browser.setField('SKU', sku);
  await browser.setField('Giá (VND)', '0');
  await browser.evaluate('document.querySelector("#variant-attribute-value-0").value = "Gỗ sồi"; document.querySelector("#variant-attribute-value-0").dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#variant-attribute-value-0").dispatchEvent(new Event("change", { bubbles: true }))');
  await browser.clickText('button', 'Thêm biến thể');
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(sku)}) && document.body.innerText.includes("0 ₫")`, 'variant created at zero VND');
  await browser.clickText('button', 'Sửa');
  await browser.setField('SKU', `${sku}-UPDATED`);
  await browser.setField('Giá (VND)', '125000');
  await browser.clickText('button', 'Lưu biến thể');
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(`${sku}-UPDATED`)})`, 'variant update');
  await browser.evaluate('window.scrollTo(0, 0)');
  const desktop = await browser.evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })').then(JSON.parse);
  assert.equal(desktop.viewport, 1280);
  assert.ok(desktop.document <= desktop.viewport, `ADMIN desktop overflow: ${JSON.stringify(desktop)}`);
  await captureScreenshot('admin-product-editor-desktop.png');
  await browser.evaluate('document.getElementById("variant-editor-heading")?.scrollIntoView({ block: "start" })');
  await captureScreenshot('admin-skus-desktop.png');
  await browser.setViewport(360);
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-product-editor-mobile.png');
  await browser.evaluate('document.getElementById("variant-editor-heading")?.scrollIntoView({ block: "start" })');
  await captureScreenshot('admin-skus-mobile.png');

  const mobile = await browser.evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })').then(JSON.parse);
  assert.equal(mobile.viewport, 360);
  assert.ok(mobile.document <= mobile.viewport, `ADMIN mobile overflow: ${JSON.stringify(mobile)}`);
  const hasNoUpload = await browser.evaluate('Array.from(document.querySelectorAll("input[type=file]")).length === 0');
  assert.equal(hasNoUpload, true);

  console.log('ADMIN category tree, product/image-reference create, zero-price variant create/update, authorization-gated routes and desktop/mobile layout smoke passed.');
} finally {
  browser.close();
}
