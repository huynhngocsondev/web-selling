import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.AUTH_APP_URL || 'http://localhost:5174';
const adminEmail = process.env.AUTH_SMOKE_ADMIN_EMAIL;
const adminPassword = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
const staffEmail = process.env.AUTH_SMOKE_STAFF_EMAIL || `inventory-browser-${Date.now()}@example.test`;
const staffPassword = process.env.AUTH_SMOKE_STAFF_PASSWORD || `Inventory-Test-${Date.now()}!`;
const scenario =
  process.env.INVENTORY_SCENARIO ||
  process.argv.find((arg) => arg.startsWith('--scenario='))?.split('=')[1] ||
  'overview';
const screenshotDirectory = process.env.INVENTORY_SCREENSHOT_DIR;

if (!adminEmail || !adminPassword)
  throw new Error('Set isolated AUTH_SMOKE_ADMIN_EMAIL and AUTH_SMOKE_ADMIN_PASSWORD.');
if (!['overview', 'receipts', 'issues', 'adjustments', 'full'].includes(scenario))
  throw new Error(`Unsupported inventory smoke scenario: ${scenario}`);

const browser = await connectCatalogChrome(applicationUrl);
const sendBrowserNavigate = browser.navigate;
browser.navigate = async (url) => {
  console.log(`Inventory browser navigating: ${new URL(url).pathname}`);
  for (let attempt = 0; ; attempt += 1) {
    try {
      await sendBrowserNavigate(url);
      return;
    } catch (error) {
      if (
        attempt >= 2 ||
        !(error instanceof Error) ||
        !error.message.includes('Chrome command timed out: Page.navigate')
      )
        throw error;
      console.warn(`Retrying transient Chrome navigation timeout (${attempt + 1}/2).`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
};
const apiResponses = [];
const networkFailures = [];
const requests = new Map();
const methods = new Map();
const exceptions = [];

browser.on('Runtime.exceptionThrown', (event) => {
  const detail = event.exceptionDetails?.exception?.description || event.exceptionDetails?.text;
  if (detail) exceptions.push(detail);
});
browser.on('Network.requestWillBeSent', (event) => {
  requests.set(event.requestId, event.request.url);
  methods.set(event.requestId, event.request.method);
});
browser.on('Network.responseReceived', (event) => {
  const url = new URL(event.response.url);
  if (url.pathname.startsWith('/api/')) {
    apiResponses.push({
      path: url.pathname,
      status: event.response.status,
      method: methods.get(event.requestId),
    });
  }
});
browser.on('Network.loadingFailed', (event) => {
  const url = requests.get(event.requestId);
  if (url && new URL(url).pathname.startsWith('/api/')) {
    networkFailures.push({ path: new URL(url).pathname, error: event.errorText });
  }
});

async function waitFor(expression, label) {
  try {
    await browser.waitFor(expression, label);
  } catch (error) {
    const state = await browser.evaluate(`JSON.stringify({
      url: location.href,
      headings: Array.from(document.querySelectorAll('h1,h2')).map(node => node.innerText.trim()),
      text: document.querySelector('#root')?.innerText.slice(0, 400) ?? '',
      dialogState: Array.from(document.querySelectorAll('[role="dialog"]')).map(dialog => ({ title: dialog.querySelector('[data-slot="dialog-title"]')?.innerText, text: dialog.innerText.slice(0, 500), inputs: Array.from(dialog.querySelectorAll('input')).map(input => input.id) })),
      inputIds: Array.from(document.querySelectorAll('input')).map(input => input.id),
      activeElement: document.activeElement?.outerHTML.slice(0, 180),
      exceptions: ${JSON.stringify(exceptions.slice(-5))},
      apiResponses: ${JSON.stringify(apiResponses.slice(-12))},
      networkFailures: ${JSON.stringify(networkFailures.slice(-8))}
    })`);
    throw new Error(`${error instanceof Error ? error.message : String(error)}; state=${state}`);
  }
}

async function submitLabeledForm(label) {
  await browser.evaluate(`(() => {
    const input = Array.from(document.querySelectorAll('label')).find(node => node.innerText.trim() === ${JSON.stringify(label)})?.control;
    if (!input?.form) throw new Error('Form field not found: ' + ${JSON.stringify(label)});
    input.form.requestSubmit();
  })()`);
}

async function assertNoHorizontalOverflow(label) {
  const dimensions = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.ok(
    dimensions.document <= dimensions.viewport,
    `${label} horizontal overflow: ${JSON.stringify(dimensions)}`,
  );
}

async function captureScreenshot(name) {
  if (!screenshotDirectory) return;
  await mkdir(screenshotDirectory, { recursive: true });
  const screenshot = await browser.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(resolve(screenshotDirectory, name), Buffer.from(screenshot.data, 'base64'));
}

async function assertLiveInventoryApi() {
  assert.ok(
    apiResponses.some(
      (response) => response.path === '/api/staff/inventory/balances' && response.status === 200,
    ),
    `Expected a real STAFF balance API response: ${JSON.stringify(apiResponses)}`,
  );
  assert.ok(
    apiResponses.some(
      (response) => response.path === '/api/admin/inventory/balances' && response.status === 200,
    ),
    `Expected a real ADMIN balance API response: ${JSON.stringify(apiResponses)}`,
  );
}

async function waitForApiResponse(path, method, status) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (
      apiResponses.some(
        (response) => response.path === path && response.method === method && response.status === status,
      )
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `Timed out waiting for live API ${method} ${path} HTTP ${status}; recent API responses ${JSON.stringify(apiResponses.slice(-20))}; network failures ${JSON.stringify(networkFailures.slice(-8))}.`,
  );
}

async function authenticatedInventoryRequest(path, method = 'GET', payload) {
  const cookieResult = await browser.command('Network.getAllCookies');
  const cookie = cookieResult.cookies
    .filter((item) => item.domain.includes('localhost'))
    .map((item) => `${item.name}=${item.value}`)
    .join('; ');
  assert.ok(cookie, 'Expected an authenticated browser cookie for the test-only API request.');
  const origin = new URL(applicationUrl).origin;
  const apiUrl = process.env.AUTH_API_URL || 'http://localhost:3001';
  const csrfResponse = await fetch(`${apiUrl}/api/auth/csrf`, {
    headers: { Origin: origin, Cookie: cookie },
  });
  assert.equal(csrfResponse.status, 200, 'Test-only API request must obtain CSRF through the real API.');
  const { csrfToken } = await csrfResponse.json();
  const headers = { Origin: origin, Cookie: cookie };
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRF-Token'] = csrfToken;
  }
  return fetch(`${apiUrl}${path}`, {
    method,
    headers,
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}

async function selectReceiptSku(sku) {
  const selectedSku = await browser.evaluate(
    'document.querySelector("#receipt-variant")?.innerText.includes(' + JSON.stringify(sku) + ')',
  );
  if (selectedSku) return;
  await browser.evaluate('document.querySelector("#receipt-variant")?.click()');
  await waitFor(
    `Array.from(document.querySelectorAll('[data-slot="select-item"]')).some(option => option.innerText.includes(${JSON.stringify(sku)}))`,
    `receipt SKU option ${sku}`,
  );
  await browser.evaluate(
    `Array.from(document.querySelectorAll('[data-slot="select-item"]')).find(option => option.innerText.includes(${JSON.stringify(sku)}))?.click()`,
  );
}

async function selectIssueSku(sku) {
  const selectedSku = await browser.evaluate(
    'document.querySelector("#issue-variant")?.innerText.includes(' + JSON.stringify(sku) + ')',
  );
  if (selectedSku) return;
  await browser.evaluate('document.querySelector("#issue-variant")?.click()');
  await waitFor(
    `Array.from(document.querySelectorAll('[data-slot="select-item"]')).some(option => option.innerText.includes(${JSON.stringify(sku)}))`,
    `issue SKU option ${sku}`,
  );
  await browser.evaluate(
    `Array.from(document.querySelectorAll('[data-slot="select-item"]')).find(option => option.innerText.includes(${JSON.stringify(sku)}))?.click()`,
  );
}

async function createAndCancelReceiptDraft(scope, sku) {
  const root = `/${scope}/inventory/receipts`;
  await browser.navigate(`${applicationUrl}${root}`);
  await waitFor('document.querySelector("h1")?.innerText === "Phiếu nhập kho"', `${scope} receipt list`);
  await browser.clickText('a,button', 'Tạo phiếu nhập');
  await waitFor(
    `location.pathname === ${JSON.stringify(`${root}/new`)} && document.querySelector("h1")?.innerText === "Tạo phiếu nhập"`,
    `${scope} receipt editor`,
  );
  await waitForApiResponse(`/api/${scope}/inventory/balances`, 'GET', 200);
  await waitFor(
    `document.querySelector("#receipt-variant")?.innerText.includes(${JSON.stringify(sku)})`,
    `${scope} receipt SKU preselected`,
  );
  await selectReceiptSku(sku);
  await browser.setField('Số lượng nhập', '2');
  await browser.clickText('button', 'Thêm vào phiếu');
  await waitFor(`document.body.innerText.includes(${JSON.stringify(sku)})`, `${scope} receipt line added`);
  await browser.clickText('button', 'Lưu bản nháp');
  await waitFor('document.body.innerText.includes("Bản nháp")', `${scope} receipt draft saved`);
  await waitForApiResponse(`/api/${scope}/inventory/receipts`, 'POST', 201);
  await waitFor(
    `location.pathname.startsWith(${JSON.stringify(`${root}/`)}) && location.pathname !== ${JSON.stringify(`${root}/new`)}`,
    `${scope} receipt detail route`,
  );
  const detailPath = await browser.evaluate('location.pathname');
  await browser.navigate(`${applicationUrl}/${scope}/inventory`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Quản lý kho"',
    `${scope} balance screen before receipt post`,
  );
  await browser.setField('Tìm SKU, tên hoặc mã sản phẩm', sku);
  await submitLabeledForm('Tìm SKU, tên hoặc mã sản phẩm');
  await waitFor('document.body.innerText.includes("Tồn thực tế")', `${scope} balances after draft creation`);
  const quantities = await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('tbody tr')).find(item => item.innerText.includes(${JSON.stringify(sku)}));
    return row ? Array.from(row.querySelectorAll('td')).slice(1, 4).map(cell => cell.innerText.trim()) : [];
  })()`);
  assert.deepEqual(
    quantities,
    ['0', '0', '0'],
    `${scope} receipt draft must leave physical, held and sellable quantities unchanged.`,
  );
  await browser.navigate(`${applicationUrl}${detailPath}`);
  await waitFor(
    'document.body.innerText.includes("Bản nháp")',
    `${scope} receipt draft detail after balance check`,
  );
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Hủy bản nháp")',
    `${scope} draft cancellation action`,
  );
  await captureScreenshot(`${scope}-receipt-draft-desktop.png`);
  await browser.clickText('button', 'Hủy bản nháp');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Hủy bản nháp phiếu nhập?"',
    `${scope} receipt cancel confirmation`,
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelector('[role="dialog"]')?.innerText.includes(${JSON.stringify('Hủy bản nháp phiếu nhập')}) && document.querySelector('[role="dialog"]')?.innerText.includes(${JSON.stringify(sku)})`,
    ),
    true,
    'Receipt cancellation confirmation must name the voucher and stock impact.',
  );
  await browser.clickText('button', 'Xác nhận hủy phiếu nhập');
  await waitFor('document.body.innerText.includes("Đã hủy phiếu nhập")', `${scope} receipt draft cancelled`);
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path.startsWith(`/api/${scope}/inventory/receipts/`) &&
        response.path.endsWith('/cancel') &&
        response.method === 'POST' &&
        response.status === 200,
    ),
    `${scope} cancellation must use the real API.`,
  );
}

async function balanceQuantities(scope, sku) {
  await browser.navigate(`${applicationUrl}/${scope}/inventory`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Quản lý kho"',
    `${scope} balance screen`,
  );
  await browser.setField('Tìm SKU, tên hoặc mã sản phẩm', sku);
  await submitLabeledForm('Tìm SKU, tên hoặc mã sản phẩm');
  await waitFor('document.body.innerText.includes("Tồn thực tế")', `${scope} balance query`);
  return browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('tbody tr')).find(item => item.innerText.includes(${JSON.stringify(sku)}));
    return row ? Array.from(row.querySelectorAll('td')).slice(1, 4).map(cell => cell.innerText.trim()) : [];
  })()`);
}

async function createAndPostReceipt(sku) {
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/admin/inventory/receipts/new`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Tạo phiếu nhập"',
    'ADMIN receipt editor for posting',
  );
  await waitForApiResponse('/api/admin/inventory/balances', 'GET', 200);
  await waitFor(
    `document.querySelector("#receipt-variant")?.innerText.includes(${JSON.stringify(sku)})`,
    'ADMIN receipt SKU preselected',
  );
  await selectReceiptSku(sku);
  await browser.setField('Số lượng nhập', '3');
  await browser.clickText('button', 'Thêm vào phiếu');
  await browser.setField('Ghi chú chung', 'Phiếu nhập T029 browser');
  await browser.clickText('a', 'Quay lại phiếu nhập');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Rời trang khi còn thay đổi?"',
    'receipt unsaved navigation confirmation',
  );
  await browser.clickText('button', 'Quay lại');
  assert.equal(
    await browser.evaluate('location.pathname'),
    '/admin/inventory/receipts/new',
    'Receipt editor should remain open when the user keeps editing.',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#receipt-note")?.value'),
    'Phiếu nhập T029 browser',
    'Receipt fields must remain after a blocked navigation.',
  );
  await browser.clickText('button', 'Lưu bản nháp');
  await waitFor('document.body.innerText.includes("Bản nháp")', 'ADMIN receipt posting draft saved');
  await waitForApiResponse('/api/admin/inventory/receipts', 'POST', 201);
  await waitFor(
    'location.pathname.startsWith("/admin/inventory/receipts/") && location.pathname !== "/admin/inventory/receipts/new"',
    'ADMIN receipt posting detail route',
  );
  const detailPath = await browser.evaluate('location.pathname');
  const receiptId = detailPath.split('/').at(-1);
  const currentReceiptResponse = await authenticatedInventoryRequest(
    `/api/admin/inventory/receipts/${receiptId}`,
  );
  assert.equal(currentReceiptResponse.status, 200);
  const { voucher: currentReceipt } = await currentReceiptResponse.json();
  const concurrentEditResponse = await authenticatedInventoryRequest(
    `/api/admin/inventory/receipts/${receiptId}`,
    'PATCH',
    {
      version: currentReceipt.version,
      receivedAt: currentReceipt.receivedAt,
      note: 'Bản sửa đồng thời mới nhất',
      lines: currentReceipt.lines.map((line) => ({
        variantId: line.variantId,
        quantity: line.quantity,
        note: line.note,
      })),
    },
  );
  assert.equal(
    concurrentEditResponse.status,
    200,
    'A newer draft revision must be accepted by the real API.',
  );
  const { voucher: newerReceipt } = await concurrentEditResponse.json();
  assert.ok(newerReceipt.version > currentReceipt.version);
  await browser.setField('Ghi chú chung', 'Thay đổi cũ trên biểu mẫu');
  await browser.clickText('button', 'Lưu bản nháp');
  await waitFor(
    'document.body.innerText.includes("Phiếu nhập đã được cập nhật")',
    'stale draft revision conflict feedback',
  );
  await waitForApiResponse(`/api/admin/inventory/receipts/${receiptId}`, 'PATCH', 409);
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Đã lưu bản nháp phiếu nhập")'),
    false,
    'A stale form must not display success.',
  );
  await browser.navigate(`${applicationUrl}${detailPath}`);
  await waitFor(
    'document.querySelector("#receipt-note")?.value === "Bản sửa đồng thời mới nhất"',
    'latest receipt revision reload',
  );
  await assertNoHorizontalOverflow('ADMIN desktop receipt editor');
  const beforePost = await balanceQuantities('admin', sku);
  assert.deepEqual(beforePost, ['0', '0', '0'], 'Receipt draft must not change inventory before posting.');
  await browser.navigate(`${applicationUrl}${detailPath}`);
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Ghi sổ")',
    'receipt draft posting action',
  );
  await browser.evaluate(
    `Array.from(document.querySelectorAll('button')).find(button => button.innerText.trim() === 'Ghi sổ')?.focus()`,
  );
  assert.equal(
    await browser.evaluate('document.activeElement.matches(":focus-visible")'),
    true,
    'Receipt post action must show keyboard focus.',
  );
  await browser.clickText('button', 'Ghi sổ');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Ghi sổ phiếu nhập?"',
    'receipt post confirmation opened by keyboard',
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelector('[role="dialog"]')?.innerText.includes(${JSON.stringify(sku)})`,
    ),
    true,
    'Receipt post confirmation must identify its SKU.',
  );
  await browser.clickText('button', 'Ghi sổ phiếu nhập');
  await waitFor(
    'document.body.innerText.includes("Đã ghi sổ phiếu nhập")',
    'receipt posted through real API',
  );
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path.endsWith('/post') &&
        response.path.startsWith('/api/admin/inventory/receipts/') &&
        response.method === 'POST' &&
        response.status === 200,
    ),
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some(button => ["Ghi sổ", "Hủy bản nháp"].includes(button.innerText.trim()))',
    ),
    false,
    'Posted receipt must expose no post/cancel controls.',
  );

  const afterPost = await balanceQuantities('admin', sku);
  assert.deepEqual(
    afterPost,
    ['3', '0', '3'],
    'Receipt posting increases physical/sellable stock once and leaves held stock unchanged.',
  );
  await browser.navigate(`${applicationUrl}/admin/inventory/movements`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Lịch sử kho" && document.body.innerText.includes("Nhập kho")',
    'receipt movement visible in history',
  );
  await waitFor(
    `document.body.innerText.includes(${JSON.stringify(sku)})`,
    'receipt movement SKU in history',
  );
  assert.equal(await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(sku)})`), true);
  await browser.setViewport(360);
  await browser.navigate(`${applicationUrl}/admin/inventory/receipts`);
  await waitFor('document.querySelector("h1")?.innerText === "Phiếu nhập kho"', 'mobile receipt list');
  await assertNoHorizontalOverflow('ADMIN mobile receipt list');
  await browser.navigate(`${applicationUrl}/admin/inventory/receipts/new`);
  await waitFor('document.querySelector("h1")?.innerText === "Tạo phiếu nhập"', 'mobile receipt editor');
  await assertNoHorizontalOverflow('ADMIN mobile receipt editor');
}

async function runReceiptBrowserScenario(staffEmail, staffPassword) {
  await browser.setViewport(1280);
  await createAndCancelReceiptDraft('admin', 'INVENTORY-TEST-SOFA-01');
  await browser.navigate(`${applicationUrl}/admin/inventory`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Quản lý kho"',
    'ADMIN balance after draft cancellation',
  );
  await browser.setField('Tìm SKU, tên hoặc mã sản phẩm', 'INVENTORY-TEST-SOFA-01');
  await submitLabeledForm('Tìm SKU, tên hoặc mã sản phẩm');
  await waitFor(
    'document.body.innerText.includes("Tồn thực tế")',
    'ADMIN inventory query after cancelled draft',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("INVENTORY-TEST-SOFA-01") && row.innerText.includes("0"))',
    ),
    true,
    'Draft creation and cancellation must not change stock.',
  );

  await browser.clickText('button', 'Đăng xuất');
  await waitFor('location.pathname === "/login"', 'ADMIN logout before STAFF receipt check');
  await browser.setField('Email', staffEmail);
  await browser.setField('Mật khẩu', staffPassword);
  await submitLabeledForm('Email');
  await waitFor('location.pathname === "/account"', 'STAFF account before receipt check');
  await browser.clickText('a', 'Quản lý kho');
  await waitFor('location.pathname === "/staff/inventory"', 'STAFF inventory entry before receipt check');
  await createAndCancelReceiptDraft('staff', 'INVENTORY-TEST-SOFA-01');
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some(link => new URL(link.href).pathname.startsWith("/admin"))',
    ),
    false,
    'STAFF receipt workspace must not expose Admin navigation.',
  );
  await browser.clickText('button', 'Đăng xuất');
  await waitFor('location.pathname === "/login"', 'STAFF logout after draft cancellation');
  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await submitLabeledForm('Email');
  await waitFor('location.pathname === "/admin"', 'ADMIN login before receipt posting');
  await createAndPostReceipt('INVENTORY-TEST-SOFA-01');
  console.log(
    'Inventory browser: ADMIN/STAFF receipt drafts, cancellation, real posting/history and responsive keyboard actions passed.',
  );
}

function setTestReserved(sku, reserved) {
  const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const source = `
    import mongoose from 'mongoose';
    import Variant from './src/models/Variant.ts';
    import InventoryBalance from './src/models/InventoryBalance.ts';
    import { connectInventoryTestMongo } from './test/helpers/inventory-mongo.ts';
    await connectInventoryTestMongo();
    try {
      const variant = await Variant.findOne({ sku: process.env.INVENTORY_FIXTURE_SKU }).select('_id').exec();
      if (!variant) throw new Error('Guarded fixture SKU is missing.');
      const balance = await InventoryBalance.findOne({ variantId: variant._id }).exec();
      if (!balance || balance.openingStatus !== 'OPENING_RECORDED' || balance.onHand < BigInt(process.env.INVENTORY_FIXTURE_RESERVED)) throw new Error('Held-quantity fixture would violate the recorded balance invariant.');
      const result = await InventoryBalance.updateOne({ _id: balance._id, onHand: balance.onHand, reserved: balance.reserved }, { $set: { reserved: BigInt(process.env.INVENTORY_FIXTURE_RESERVED) } }).exec();
      if (result.modifiedCount !== 1 && balance.reserved !== BigInt(process.env.INVENTORY_FIXTURE_RESERVED)) throw new Error('Could not set guarded held-quantity fixture.');
    } finally { await mongoose.disconnect(); }
  `;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--import', './test/helpers/setup-env.ts', '--input-type=module', '-e', source],
    {
      cwd: serverDirectory,
      env: { ...process.env, INVENTORY_FIXTURE_SKU: sku, INVENTORY_FIXTURE_RESERVED: String(reserved) },
      encoding: 'utf8',
    },
  );
  if (result.status !== 0)
    throw new Error(`Guarded held-quantity test fixture failed (exit ${result.status ?? 'unknown'}).`);
}

async function runIssueBrowserScenario(staffEmail, staffPassword) {
  const sku = 'INVENTORY-TEST-SOFA-01';
  await browser.setViewport(1280);
  setTestReserved(sku, 1);
  await browser.navigate(`${applicationUrl}/admin/inventory/issues`);
  await waitFor('document.querySelector("h1")?.innerText === "Phiếu xuất kho"', 'ADMIN issue list');
  await browser.clickText('a,button', 'Tạo phiếu xuất');
  await waitFor(
    'location.pathname === "/admin/inventory/issues/new" && document.querySelector("h1")?.innerText === "Tạo phiếu xuất"',
    'ADMIN issue editor',
  );
  await waitFor('document.body.innerText.includes("Có thể bán")', 'ADMIN sellable balances loaded');
  await waitFor(
    `document.querySelector("#issue-variant")?.innerText.includes(${JSON.stringify(sku)})`,
    'ADMIN issue SKU preselected',
  );
  await selectIssueSku(sku);
  await waitFor('document.body.innerText.includes("Có thể bán")', 'available quantity displayed');
  await browser.setField('Số lượng xuất', '3');
  await browser.clickText('button', 'Thêm vào phiếu');
  await waitFor(
    'document.body.innerText.includes("Chỉ còn 2 chiếc có thể bán")',
    'client blocks issue beyond available stock',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("3 chiếc")'),
    false,
    'Over-available issue must not enter the draft lines.',
  );

  await browser.setField('Số lượng xuất', '2');
  await browser.clickText('button', 'Thêm vào phiếu');
  await waitFor('document.body.innerText.includes("2 chiếc")', 'exact available issue line added');
  await browser.clickText('button', 'Lưu bản nháp');
  await waitFor('document.body.innerText.includes("Bản nháp")', 'ADMIN issue draft saved');
  await waitForApiResponse('/api/admin/inventory/issues', 'POST', 201);
  await waitFor(
    'location.pathname.startsWith("/admin/inventory/issues/") && location.pathname !== "/admin/inventory/issues/new"',
    'ADMIN issue detail route',
  );
  const detailPath = await browser.evaluate('location.pathname');
  assert.deepEqual(
    await balanceQuantities('admin', sku),
    ['3', '1', '2'],
    'Issue draft must not change physical, held or sellable quantity.',
  );

  setTestReserved(sku, 2);
  await browser.navigate(`${applicationUrl}${detailPath}`);
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Ghi sổ")',
    'ADMIN issue post action',
  );
  await browser.clickText('button', 'Ghi sổ');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Ghi sổ phiếu xuất?"',
    'issue post confirmation',
  );
  await browser.clickText('button', 'Ghi sổ phiếu xuất');
  await waitFor(
    'document.body.innerText.includes("không còn đủ lượng có thể xuất")',
    'server rejects a stale issue after held quantity changes',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Đã ghi sổ phiếu xuất")'),
    false,
    'Insufficient available stock must not appear successful.',
  );
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path.endsWith('/post') &&
        response.path.startsWith('/api/admin/inventory/issues/') &&
        response.status === 409,
    ),
    'Stale issue conflict must come from the real API.',
  );
  await browser.clickText('button', 'Quay lại');
  await browser.clickText('button', 'Hủy bản nháp');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Hủy bản nháp phiếu xuất?"',
    'issue cancellation confirmation',
  );
  await browser.clickText('button', 'Xác nhận hủy phiếu xuất');
  await waitFor('document.body.innerText.includes("Đã hủy phiếu xuất")', 'stale issue draft cancelled');

  setTestReserved(sku, 1);
  await browser.navigate(`${applicationUrl}/admin/inventory/issues/new`);
  await waitFor('document.querySelector("h1")?.innerText === "Tạo phiếu xuất"', 'valid issue form');
  await waitFor('document.body.innerText.includes("Có thể bán")', 'valid issue balances loaded');
  await waitFor(
    `document.querySelector("#issue-variant")?.innerText.includes(${JSON.stringify(sku)})`,
    'valid issue SKU selected',
  );
  await browser.setField('Số lượng xuất', '2');
  await browser.clickText('button', 'Thêm vào phiếu');
  await waitFor('document.body.innerText.includes("2 chiếc")', 'valid issue line added');
  await browser.clickText('a', 'Quay lại phiếu xuất');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Rời trang khi còn thay đổi?"',
    'issue unsaved navigation confirmation',
  );
  await browser.clickText('button', 'Quay lại');
  assert.equal(
    await browser.evaluate('location.pathname'),
    '/admin/inventory/issues/new',
    'Issue editor should remain open when the user keeps editing.',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("2 chiếc")'),
    true,
    'Issue line must remain after a blocked navigation.',
  );
  await browser.clickText('button', 'Lưu bản nháp');
  await waitFor('document.body.innerText.includes("Bản nháp")', 'valid issue draft saved');
  await waitForApiResponse('/api/admin/inventory/issues', 'POST', 201);
  await browser.waitFor(
    'location.pathname.startsWith("/admin/inventory/issues/") && location.pathname !== "/admin/inventory/issues/new"',
    'valid issue detail route',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Ghi sổ")',
    'valid issue post control',
  );
  await browser.clickText('button', 'Ghi sổ');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Ghi sổ phiếu xuất?"',
    'valid issue confirmation',
  );
  await browser.clickText('button', 'Ghi sổ phiếu xuất');
  await waitFor(
    'document.body.innerText.includes("Đã ghi sổ phiếu xuất")',
    'valid issue posted through real API',
  );
  assert.deepEqual(
    await balanceQuantities('admin', sku),
    ['1', '1', '0'],
    'Issue posting decrements onHand only and preserves reserved.',
  );
  await browser.navigate(`${applicationUrl}/admin/inventory/movements`);
  await waitFor(
    'document.body.innerText.includes("Xuất kho") && document.body.innerText.includes("INVENTORY-TEST-SOFA-01")',
    'issue movement in history',
  );
  await assertNoHorizontalOverflow('ADMIN desktop issue/movement flow');
  await browser.setViewport(360);
  await browser.navigate(`${applicationUrl}/admin/inventory/issues`);
  await waitFor('document.querySelector("h1")?.innerText === "Phiếu xuất kho"', 'mobile ADMIN issue list');
  await assertNoHorizontalOverflow('ADMIN mobile issue list cards');
  await browser.navigate(`${applicationUrl}/admin/inventory/issues/new`);
  await waitFor('document.querySelector("h1")?.innerText === "Tạo phiếu xuất"', 'mobile ADMIN issue editor');
  await assertNoHorizontalOverflow('ADMIN mobile issue editor');

  await setTestReserved(sku, 0);
  await browser.clickText('button', 'Đăng xuất');
  await waitFor('location.pathname === "/login"', 'ADMIN logout before STAFF issue flow');
  await browser.setField('Email', staffEmail);
  await browser.setField('Mật khẩu', staffPassword);
  await submitLabeledForm('Email');
  await waitFor('location.pathname === "/account"', 'STAFF landing before issue flow');
  await browser.clickText('a', 'Quản lý kho');
  await waitFor('location.pathname === "/staff/inventory"', 'STAFF inventory entry for issue flow');
  await browser.navigate(`${applicationUrl}/staff/inventory/issues`);
  await waitFor('document.querySelector("h1")?.innerText === "Phiếu xuất kho"', 'STAFF issue list');
  await browser.clickText('a,button', 'Tạo phiếu xuất');
  await waitFor('location.pathname === "/staff/inventory/issues/new"', 'STAFF issue editor');
  await waitFor('document.body.innerText.includes("Có thể bán")', 'STAFF sellable balances loaded');
  await waitFor(
    `document.querySelector("#issue-variant")?.innerText.includes(${JSON.stringify(sku)})`,
    'STAFF issue SKU preselected',
  );
  await selectIssueSku(sku);
  await browser.setField('Số lượng xuất', '1');
  await browser.clickText('button', 'Thêm vào phiếu');
  await browser.clickText('button', 'Lưu bản nháp');
  await waitFor('document.body.innerText.includes("Bản nháp")', 'STAFF issue draft saved');
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path === '/api/staff/inventory/issues' &&
        response.method === 'POST' &&
        response.status === 201,
    ),
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some(link => new URL(link.href).pathname.startsWith("/admin"))',
    ),
    false,
    'Staff issue workspace must not show Admin navigation.',
  );
  await browser.setViewport(360);
  await assertNoHorizontalOverflow('STAFF mobile issue editor');
  await browser.evaluate('document.querySelector("input#issue-line-quantity")?.focus()');
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(
    await browser.evaluate('document.activeElement.matches(":focus-visible")'),
    true,
    'Issue form must preserve visible keyboard focus.',
  );
  console.log(
    'Inventory browser: held-stock validation, stale conflict, real issue posting/history, Staff draft actions and mobile keyboard checks passed.',
  );
}

async function selectAdjustmentSource(sku, kind) {
  const expected = `${sku} · ${kind}`;
  await waitFor('Boolean(document.querySelector("#adjustment-source"))', `${kind} source selector rendered`);
  const trigger = await browser.evaluate(`(() => {
    const trigger = document.querySelector('#adjustment-source');
    if (!trigger) return null;
    trigger.scrollIntoView({ block: 'center' });
    const bounds = trigger.getBoundingClientRect();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  })()`);
  assert.ok(trigger, 'Adjustment source trigger must be present.');
  await browser.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: trigger.x, y: trigger.y });
  await browser.command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: trigger.x,
    y: trigger.y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await browser.command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: trigger.x,
    y: trigger.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await waitFor(
    'document.querySelector("#adjustment-source")?.getAttribute("aria-expanded") === "true"',
    `${kind} source selector opened`,
  );
  await waitFor(
    `Array.from(document.querySelectorAll('[data-slot="select-item"]')).some(option => option.innerText.includes(${JSON.stringify(expected)}))`,
    `${kind} source movement option`,
  );
  const option = await browser.evaluate(`(() => {
    const element = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find(item => item.innerText.includes(${JSON.stringify(expected)}));
    if (!element) return null;
    const bounds = element.getBoundingClientRect();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  })()`);
  assert.ok(option, `${kind} source movement must be a selectable menu option.`);
  await browser.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: option.x, y: option.y });
  await browser.command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: option.x,
    y: option.y,
    button: 'left',
    clickCount: 1,
  });
  await browser.command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: option.x,
    y: option.y,
    button: 'left',
    clickCount: 1,
  });
}

async function clickAdjustmentAction(reason, action) {
  await waitFor(
    `Array.from(document.querySelectorAll('li')).some(item => item.innerText.includes(${JSON.stringify(reason)}) && Array.from(item.querySelectorAll('button')).some(button => button.innerText.trim() === ${JSON.stringify(action)}))`,
    `${action} action for ${reason}`,
  );
  const clicked = await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find(item => item.innerText.includes(${JSON.stringify(reason)}));
    const button = row && Array.from(row.querySelectorAll('button')).find(item => item.innerText.trim() === ${JSON.stringify(action)});
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Could not find ${action} for adjustment reason ${reason}.`);
}

async function runAdjustmentBrowserScenario(staffEmail, staffPassword) {
  await browser.clickText('button', 'Đăng xuất');
  await waitFor('location.pathname === "/login"', 'STAFF logout before Admin adjustments');
  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await submitLabeledForm('Email');
  await waitFor('location.pathname === "/admin"', 'ADMIN login for adjustments');
  const sku = 'INVENTORY-TEST-SOFA-01';

  await browser.navigate(`${applicationUrl}/admin/inventory/adjustments`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Điều chỉnh và đảo phiếu"',
    'Admin adjustment page',
  );
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Điều chỉnh theo kiểm kê" && !button.disabled)',
    'adjustment action ready after balance/history load',
  );
  await browser.clickText('button', 'Điều chỉnh theo kiểm kê');
  await waitFor(
    `document.querySelector("[role=dialog] #adjustment-variant")?.innerText.includes(${JSON.stringify(sku)})`,
    'adjustment SKU selection loaded',
  );
  await assertNoHorizontalOverflow('Admin adjustment desktop form');
  await captureScreenshot('admin-adjustment-desktop.png');
  await browser.setField('Số lượng điều chỉnh', '1');
  await browser.setField('Lý do', 'Kiểm kê bổ sung qua browser test');
  await browser.evaluate(
    'document.querySelector("[role=dialog] button[aria-label=\\"Đóng hộp thoại\\"]").click()',
  );
  await waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Thay đổi chưa lưu")',
    'adjustment unsaved changes confirmation',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#adjustment-reason")?.value'),
    'Kiểm kê bổ sung qua browser test',
  );
  await browser.clickText('button', 'Tiếp tục chỉnh sửa');
  await browser.clickText('button', 'Tạo bản nháp điều chỉnh');
  await waitFor('document.body.innerText.includes("Đã tạo bản nháp")', 'count adjustment draft created');
  await waitForApiResponse('/api/admin/inventory/adjustments', 'POST', 201);
  await clickAdjustmentAction('Kiểm kê bổ sung qua browser test', 'Hủy bản nháp');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Hủy điều chỉnh kiểm kê?"',
    'adjustment cancellation confirmation dialog',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[role=dialog]")?.innerText.includes("Kiểm kê bổ sung qua browser test") && document.querySelector("[role=dialog]")?.innerText.includes("không làm thay đổi số dư kho")',
    ),
    true,
    'Adjustment cancellation must identify its subject and stock effect.',
  );
  await browser.clickText('button', 'Xác nhận hủy phiếu điều chỉnh');
  await waitFor(
    'document.body.innerText.includes("Đã hủy bản nháp điều chỉnh")',
    'adjustment draft cancelled',
  );

  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Điều chỉnh theo kiểm kê" && !button.disabled)',
    'count adjustment action ready after cancellation refresh',
  );
  await browser.clickText('button', 'Điều chỉnh theo kiểm kê');
  await waitFor(
    `document.querySelector("[role=dialog] #adjustment-variant")?.innerText.includes(${JSON.stringify(sku)})`,
    'count adjustment form reopened',
  );
  await browser.setField('Số lượng điều chỉnh', '1');
  const postedAdjustmentReason = 'Kiểm kê tăng tồn qua browser test';
  await browser.setField('Lý do', postedAdjustmentReason);
  await browser.clickText('button', 'Tạo bản nháp điều chỉnh');
  await waitFor(
    `document.body.innerText.includes(${JSON.stringify(`Đã tạo bản nháp`)}) && document.body.innerText.includes(${JSON.stringify(postedAdjustmentReason)})`,
    'second count adjustment draft created',
  );
  await waitForApiResponse('/api/admin/inventory/adjustments', 'POST', 201);
  await clickAdjustmentAction(postedAdjustmentReason, 'Ghi sổ');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText.includes("Ghi sổ")',
    'count adjustment confirmation',
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelector('[role="dialog"]')?.innerText.includes(${JSON.stringify(postedAdjustmentReason)}) && document.querySelector('[role="dialog"]')?.innerText.includes(${JSON.stringify(sku)})`,
    ),
    true,
    'Adjustment posting confirmation must identify the draft and SKU.',
  );
  await browser.clickText('button', 'Ghi sổ phiếu');
  await waitFor(
    'document.body.innerText.includes("Đã ghi sổ điều chỉnh kiểm kê")',
    'count adjustment posted',
  );
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path.endsWith('/post') &&
        response.path.startsWith('/api/admin/inventory/adjustments/') &&
        response.status === 200,
    ),
  );
  assert.deepEqual(
    await balanceQuantities('admin', sku),
    ['2', '0', '2'],
    'Count adjustment changes onHand only and leaves reserved unchanged.',
  );

  await browser.navigate(`${applicationUrl}/admin/inventory/adjustments`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Điều chỉnh và đảo phiếu"',
    'reload adjustment history/source options',
  );
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Đảo dòng đã ghi sổ" && !button.disabled)',
    'reversal action ready after movement history load',
  );
  await browser.clickText('button', 'Đảo dòng đã ghi sổ');
  await selectAdjustmentSource(sku, 'RECEIPT');
  await browser.setField('Lý do đảo', 'Đảo phiếu nhập sau khi hàng đã xuất');
  await browser.clickText('button', 'Tạo bản nháp đảo');
  await waitFor('document.body.innerText.includes("Đã tạo bản nháp đảo")', 'receipt reversal draft created');
  await waitForApiResponse('/api/admin/inventory/adjustments', 'POST', 201);
  await clickAdjustmentAction('Đảo phiếu nhập sau khi hàng đã xuất', 'Ghi sổ');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText.includes("Ghi sổ")',
    'receipt reversal confirmation',
  );
  await browser.clickText('button', 'Ghi sổ phiếu');
  await waitFor(
    'document.body.innerText.includes("Không đủ lượng có thể bán")',
    'receipt reversal conflict announced',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Đã ghi sổ phiếu đảo")'),
    false,
    'Rejected receipt reversal must not appear successful.',
  );
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path.endsWith('/post') &&
        response.path.startsWith('/api/admin/inventory/adjustments/') &&
        response.status === 409,
    ),
  );
  await browser.clickText('button', 'Quay lại');
  assert.deepEqual(
    await balanceQuantities('admin', sku),
    ['2', '0', '2'],
    'Rejected reversal must leave all balances unchanged.',
  );

  await browser.navigate(`${applicationUrl}/admin/inventory/adjustments`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Điều chỉnh và đảo phiếu"',
    'reload issue reversal source options',
  );
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Đảo dòng đã ghi sổ" && !button.disabled)',
    'issue reversal action ready after movement history load',
  );
  await browser.clickText('button', 'Đảo dòng đã ghi sổ');
  await selectAdjustmentSource(sku, 'ISSUE');
  await waitFor(
    'Boolean(document.querySelector("#reversal-physical-confirmation"))',
    'issue reversal physical-goods confirmation control',
  );
  await browser.setField('Lý do đảo', 'Hàng xuất đã quay lại kho');
  assert.equal(
    await browser.evaluate(
      'document.querySelector("#reversal-reason")?.form?.querySelector("button[type=submit]")?.disabled',
    ),
    true,
    'Issue reversal cannot be created without the physical confirmation.',
  );
  await browser.evaluate('document.querySelector("#reversal-physical-confirmation")?.click()');
  await waitFor(
    'document.querySelector("#reversal-reason")?.form?.querySelector("button[type=submit]")?.disabled === false',
    'issue reversal enabled after physical-goods confirmation',
  );
  await browser.clickText('button', 'Tạo bản nháp đảo');
  await waitFor(
    'document.body.innerText.includes("Đã tạo bản nháp đảo")',
    'physically confirmed issue reversal draft',
  );
  await waitForApiResponse('/api/admin/inventory/adjustments', 'POST', 201);
  await clickAdjustmentAction('Hàng xuất đã quay lại kho', 'Ghi sổ');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText.includes("Ghi sổ")',
    'issue reversal confirmation',
  );
  await browser.clickText('button', 'Ghi sổ phiếu');
  await waitFor(
    'document.body.innerText.includes("Đã ghi sổ phiếu đảo")',
    'physically confirmed issue reversal posted',
  );
  assert.deepEqual(
    await balanceQuantities('admin', sku),
    ['4', '0', '4'],
    'Issue reversal restores physical goods without changing reserved.',
  );
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path.endsWith('/post') &&
        response.path.startsWith('/api/admin/inventory/adjustments/') &&
        response.status === 200,
    ),
  );
  await browser.navigate(`${applicationUrl}/admin/inventory/movements`);
  await waitFor(
    `document.body.innerText.includes(${JSON.stringify('Hàng xuất đã quay lại kho')})`,
    'issue reversal reason visible in movement history',
  );
  await assertNoHorizontalOverflow('Admin adjustments desktop');
  await browser.setViewport(360);
  await browser.navigate(`${applicationUrl}/admin/inventory/adjustments`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Điều chỉnh và đảo phiếu"',
    'mobile Admin adjustment page',
  );
  await assertNoHorizontalOverflow('Admin adjustment forms mobile');
  await captureScreenshot('admin-adjustment-mobile.png');
  await browser.setViewport(1280);
  console.log(
    'Inventory browser: Admin adjustment/reversal audit, held-stock conflict, physical confirmation and responsive checks passed.',
  );
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280);

  await browser.navigate(`${applicationUrl}/login`);
  await waitFor('document.querySelector("h1")?.innerText.includes("mời đăng nhập")', 'ADMIN login page');
  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await submitLabeledForm('Email');
  await waitFor(
    'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
    'ADMIN landing',
  );
  assert.ok(
    apiResponses.some((response) => response.path === '/api/auth/login' && response.status === 200),
    'ADMIN login must use the real API.',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some(link => link.innerText.includes("Kho") && new URL(link.href).pathname === "/admin/inventory")',
    ),
    true,
    'Admin dashboard must link to inventory.',
  );
  console.log('Inventory browser: ADMIN login and dashboard entry passed.');

  await browser.navigate(`${applicationUrl}/admin/inventory`);
  await waitFor(
    'location.pathname === "/admin/inventory" && document.querySelector("h1")?.innerText === "Quản lý kho"',
    'direct ADMIN inventory route',
  );
  await browser.command('Page.reload', { ignoreCache: true });
  await waitFor(
    'location.pathname === "/admin/inventory" && document.querySelector("h1")?.innerText === "Quản lý kho"',
    'reloaded ADMIN inventory route',
  );
  await waitFor(
    'document.body.innerText.includes("Chưa ghi nhận tồn đầu kỳ")',
    'pending inventory data loaded',
  );
  await assertNoHorizontalOverflow('ADMIN desktop inventory');
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Chưa ghi nhận tồn đầu kỳ")'),
    true,
    'Legacy fixture SKU must be shown as opening-pending, not known zero stock.',
  );
  await captureScreenshot('admin-balance-desktop.png');
  await browser.setViewport(360);
  await assertNoHorizontalOverflow('ADMIN mobile inventory');
  await captureScreenshot('admin-balance-mobile.png');
  await browser.setViewport(1280);
  console.log('Inventory browser: ADMIN direct/reload inventory route passed.');

  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const staffEmail = `inventory-browser-${unique}@example.test`;
  const staffPassword = `Inventory-Test-${unique}!`;
  await browser.navigate(`${applicationUrl}/admin/accounts`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên"',
    'ADMIN account route',
  );
  await browser.clickText('button', 'Tạo nhân viên');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Tạo nhân viên"',
    'STAFF creation dialog',
  );
  await browser.setField('Tên hiển thị', 'Nhân viên kho kiểm thử');
  await browser.setField('Email', staffEmail);
  await browser.setField('Mật khẩu ban đầu', staffPassword);
  await submitLabeledForm('Email');
  await waitFor(
    'document.body.innerText.includes("Đã tạo tài khoản nhân viên")',
    'STAFF fixture created through Admin API',
  );
  assert.ok(
    apiResponses.some((response) => response.path === '/api/auth/admin/staff' && response.status === 201),
    'STAFF fixture creation must use the real Admin API.',
  );
  console.log('Inventory browser: STAFF account created through the real Admin API.');
  await browser.clickText('button', 'Đăng xuất');
  await waitFor('location.pathname === "/login"', 'ADMIN logout');

  await browser.setField('Email', staffEmail);
  await browser.setField('Mật khẩu', staffPassword);
  await submitLabeledForm('Email');
  await waitFor(
    'location.pathname === "/account" && document.body.innerText.includes("Chào mừng trở lại")',
    'normal STAFF login remains at account',
  );
  const staffEntry = await browser.evaluate(
    `Array.from(document.querySelectorAll('a')).some(link => link.innerText.trim() === 'Quản lý kho' && new URL(link.href).pathname === '/staff/inventory')`,
  );
  assert.equal(staffEntry, true, 'STAFF must have an inventory entry from /account.');
  await browser.clickText('a', 'Quản lý kho');
  await waitFor(
    'location.pathname === "/staff/inventory" && document.querySelector("h1")?.innerText === "Quản lý kho"',
    'STAFF inventory route from account',
  );
  await waitFor('document.body.innerText.includes("Chưa ghi nhận tồn đầu kỳ")', 'STAFF balance list loaded');
  console.log('Inventory browser: STAFF login landing and account inventory entry passed.');
  assert.ok(
    apiResponses.some(
      (response) => response.path === '/api/staff/inventory/balances' && response.status === 200,
    ),
    'STAFF inventory reads must use the real API.',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some(link => new URL(link.href).pathname.startsWith("/admin"))',
    ),
    false,
    'Staff workspace must not expose Admin links.',
  );
  await browser.navigate(`${applicationUrl}/staff/inventory`);
  await waitFor(
    'location.pathname === "/staff/inventory" && document.querySelector("h1")?.innerText === "Quản lý kho"',
    'direct STAFF inventory route',
  );
  await browser.command('Page.reload', { ignoreCache: true });
  await waitFor(
    'location.pathname === "/staff/inventory" && document.querySelector("h1")?.innerText === "Quản lý kho"',
    'reloaded STAFF inventory route',
  );
  console.log('Inventory browser: STAFF direct/reload route passed.');

  await browser.navigate(`${applicationUrl}/admin/inventory`);
  await waitFor(
    'document.querySelector("h1")?.innerText.includes("không có quyền") || document.body.innerText.includes("Bạn không có quyền")',
    'STAFF denied from Admin route',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Chưa ghi nhận tồn đầu kỳ")'),
    false,
    'Forbidden Admin route must not expose inventory data.',
  );
  console.log('Inventory browser: STAFF denial from Admin route passed.');

  await browser.navigate(`${applicationUrl}/staff/inventory`);
  await waitFor(
    'location.pathname === "/staff/inventory" && document.querySelector("h1")?.innerText === "Quản lý kho"',
    'STAFF returns to its permitted inventory route',
  );
  await browser.setField('Tìm SKU, tên hoặc mã sản phẩm', 'NO-SUCH-INVENTORY-SKU');
  await submitLabeledForm('Tìm SKU, tên hoặc mã sản phẩm');
  await waitFor('document.body.innerText.includes("Không tìm thấy SKU phù hợp")', 'inventory empty state');

  await browser.setField('Tìm SKU, tên hoặc mã sản phẩm', 'INVENTORY-TEST-SOFA-01');
  await submitLabeledForm('Tìm SKU, tên hoặc mã sản phẩm');
  await waitFor(
    'document.body.innerText.includes("Chưa ghi nhận tồn đầu kỳ")',
    'pending opening state after SKU search',
  );
  await browser.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
    connectionType: 'none',
  });
  await browser.setField('Tìm SKU, tên hoặc mã sản phẩm', 'INVENTORY-TEST-SOFA-01');
  await submitLabeledForm('Tìm SKU, tên hoặc mã sản phẩm');
  await waitFor('document.body.innerText.includes("Chưa tải được số dư kho")', 'real network-failure state');
  await browser.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
    connectionType: 'wifi',
  });
  await browser.clickText('button', 'Thử lại');
  await waitFor(
    'document.body.innerText.includes("Chưa ghi nhận tồn đầu kỳ")',
    'inventory retry on real API',
  );
  assert.ok(
    networkFailures.some((failure) => failure.path === '/api/staff/inventory/balances'),
    'Offline scenario must fail an actual API request rather than use a mocked response.',
  );
  console.log('Inventory browser: search, empty, pending, real network failure and retry passed.');

  await browser.setViewport(360);
  await browser.navigate(`${applicationUrl}/staff/inventory`);
  await waitFor(
    'location.pathname === "/staff/inventory" && document.querySelector("h1")?.innerText === "Quản lý kho"',
    'mobile STAFF inventory route',
  );
  await waitFor(
    'document.body.innerText.includes("Chưa ghi nhận tồn đầu kỳ")',
    'mobile STAFF balance data loaded',
  );
  await assertNoHorizontalOverflow('STAFF mobile inventory');
  await captureScreenshot('staff-balance-mobile.png');
  await browser.evaluate('document.querySelector("input[type=search]")?.focus()');
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(
    await browser.evaluate('document.activeElement.matches(":focus-visible")'),
    true,
    'Mobile inventory controls must show keyboard focus.',
  );
  console.log('Inventory browser: mobile overflow and keyboard focus passed.');

  await browser.clickText('button', 'Đăng xuất');
  await waitFor('location.pathname === "/login"', 'STAFF logout');
  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await submitLabeledForm('Email');
  await waitFor('location.pathname === "/admin"', 'ADMIN restored for route policy check');
  await browser.navigate(`${applicationUrl}/staff/inventory`);
  await waitFor(
    'location.pathname === "/admin/inventory"',
    'ADMIN is redirected to own inventory workspace from Staff route',
  );
  await browser.setViewport(360);
  await waitFor(
    'document.body.innerText.includes("Chưa ghi nhận tồn đầu kỳ")',
    'ADMIN pending balance after role redirect',
  );
  await assertNoHorizontalOverflow('ADMIN mobile inventory after role redirect');
  await browser.clickText('a', 'Ghi số đếm');
  await waitFor(
    'location.pathname === "/admin/inventory/opening" && document.querySelector("h1")?.innerText === "Ghi tồn đầu kỳ"',
    'ADMIN opening-count form for pending SKU',
  );
  await waitFor('Boolean(document.querySelector("#opening-quantity"))', 'opening-count inputs loaded');
  await captureScreenshot('admin-opening-mobile.png');
  assert.equal(
    await browser.evaluate('document.querySelector("#opening-quantity")?.value'),
    '0',
    'Opening count form must allow a physical count of zero.',
  );
  await browser.setField('Nguồn kiểm kê', 'Kiểm kê tồn đầu kỳ trong kiểm thử');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'browser Back guard while opening-count dialog is dirty',
  );
  assert.equal(
    await browser.evaluate(
      'location.pathname === "/admin/inventory/opening" && document.querySelector("#opening-source")?.value === "Kiểm kê tồn đầu kỳ trong kiểm thử" && Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Ghi số đếm tồn đầu kỳ")',
    ),
    true,
    'Back must preserve the opening-count dialog and its source text.',
  );
  await browser.clickText('button', 'Quay lại');
  await waitFor(
    '!Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?") && document.querySelector("#opening-source")?.value === "Kiểm kê tồn đầu kỳ trong kiểm thử"',
    'continue editing in opening-count dialog',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'repeat Back before discarding opening-count dialog',
  );
  await browser.clickText('button', 'Bỏ thay đổi và rời trang');
  await browser.waitFor(
    'location.pathname === "/admin/inventory" && document.querySelector("h1")?.innerText === "Quản lý kho"',
    'discard opening-count draft and perform requested Back',
  );
  await browser.clickText('a', 'Ghi số đếm');
  await waitFor(
    'location.pathname === "/admin/inventory/opening" && Boolean(document.querySelector("#opening-quantity"))',
    'reopen clean opening-count dialog after discard',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#opening-source")?.value'),
    '',
    'Discarding the dialog must clear its unsaved draft.',
  );
  await browser.setField('Nguồn kiểm kê', 'Kiểm kê tồn đầu kỳ trong kiểm thử');
  await submitLabeledForm('Nguồn kiểm kê');
  await waitFor(
    'document.body.innerText.includes("Đã tạo bản nháp tồn đầu kỳ")',
    'opening voucher draft created through real API',
  );
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Ghi sổ")',
    'opening draft row loaded',
  );
  await browser.clickText('button', 'Ghi sổ');
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Ghi sổ tồn đầu kỳ?"',
    'opening post confirmation',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[role=dialog]")?.innerText.includes("INVENTORY-TEST-SOFA-01")',
    ),
    true,
    'Opening confirmation must identify the SKU and counted quantity.',
  );
  await browser.clickText('button', 'Ghi sổ tồn đầu kỳ');
  await waitFor(
    'document.body.innerText.includes("Đã ghi sổ tồn đầu kỳ")',
    'opening voucher posted through real API',
  );
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path === '/api/admin/inventory/opening-balances' &&
        response.method === 'POST' &&
        response.status === 201,
    ),
  );
  assert.ok(
    apiResponses.some(
      (response) =>
        response.path.endsWith('/post') &&
        response.path.startsWith('/api/admin/inventory/opening-balances/') &&
        response.method === 'POST' &&
        response.status === 200,
    ),
  );
  await browser.navigate(`${applicationUrl}/admin/inventory`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Quản lý kho" && document.body.innerText.includes("Đã ghi nhận")',
    'opening-recorded balance after posting',
  );
  await assertNoHorizontalOverflow('ADMIN mobile balance cards');
  await browser.navigate(`${applicationUrl}/admin/inventory/movements`);
  await waitFor(
    'document.querySelector("h1")?.innerText === "Lịch sử kho" && document.body.innerText.includes("Tồn đầu kỳ")',
    'opening movement history source',
  );
  await assertLiveInventoryApi();
  console.log(
    'Inventory overview browser journey used real API responses; tested ADMIN/STAFF routes, account entry, pending/empty/error/retry states and desktop/mobile layouts.',
  );
  if (scenario === 'receipts' || scenario === 'full')
    await runReceiptBrowserScenario(staffEmail, staffPassword);
  if (scenario === 'issues' || scenario === 'full') {
    if (scenario === 'issues') await runReceiptBrowserScenario(staffEmail, staffPassword);
    await runIssueBrowserScenario(staffEmail, staffPassword);
  }
  if (scenario === 'adjustments' || scenario === 'full') {
    if (scenario === 'adjustments') {
      await runReceiptBrowserScenario(staffEmail, staffPassword);
      await runIssueBrowserScenario(staffEmail, staffPassword);
    }
    await runAdjustmentBrowserScenario(staffEmail, staffPassword);
  }
} finally {
  browser.close();
}
