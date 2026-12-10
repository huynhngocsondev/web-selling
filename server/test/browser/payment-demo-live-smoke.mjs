import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import { resolvePaymentDemoSeedTarget } from '../../src/cli/payment-demo-seed-guard.ts';
import Payment from '../../src/models/Payment.ts';
import PaymentAttempt from '../../src/models/PaymentAttempt.ts';
import InventoryBalance from '../../src/models/InventoryBalance.ts';
import InventoryReservation from '../../src/models/InventoryReservation.ts';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const target = resolvePaymentDemoSeedTarget({
  explicitUri: process.env.PAYMENT_DEMO_MONGODB_URI,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  args: process.argv.slice(2),
});
if (target.mode !== 'LOCAL_DEMO' || target.databaseName !== 'furniture_payment_demo') {
  throw new Error('The live demo smoke may write only to furniture_payment_demo.');
}

const applicationUrl = process.env.PAYMENT_DEMO_APP_URL || 'http://127.0.0.1:5174';
const apiUrl = process.env.PAYMENT_DEMO_API_URL || 'http://127.0.0.1:3001';
const chromeExecutable =
  process.env.CHROME_EXECUTABLE || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const credentialsPath = resolve(serverDirectory, '.demo-seed/payment-demo-customer-credentials.local.json');
const customer = JSON.parse(await readFile(credentialsPath, 'utf8'));
if (customer.databaseName !== 'furniture_payment_demo' || customer.schemaVersion !== 1) {
  throw new Error('Demo customer credentials do not belong to furniture_payment_demo.');
}
const adminCredentialsPath = resolve(serverDirectory, '.demo-seed/payment-demo-admin-credentials.local.json');
const admin = JSON.parse(await readFile(adminCredentialsPath, 'utf8'));
if (admin.databaseName !== 'furniture_payment_demo' || admin.schemaVersion !== 1) {
  throw new Error('Demo ADMIN credentials do not belong to furniture_payment_demo.');
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const port = server.address().port;
  await new Promise((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose())),
  );
  return port;
}

const devtoolsPort = await reservePort();
const devtoolsUrl = `http://127.0.0.1:${devtoolsPort}`;
process.env.CHROME_DEVTOOLS_URL = devtoolsUrl;
const profile = await mkdtemp(join(tmpdir(), 'webselling-payment-demo-live-'));
let chrome;
let browser;
const nonLocalOrigins = new Set();

async function waitFor(check, label, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function assertNoOverflow(width) {
  await browser.setViewport(width, width === 768 ? 900 : 800);
  const layout = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth })',
    ),
  );
  assert.equal(layout.width, width);
  assert.ok(layout.scrollWidth <= width, `Demo page overflows at ${width}px: ${JSON.stringify(layout)}`);
}

try {
  await mongoose.connect(target.uri);
  const dbName = mongoose.connection.name;
  assert.equal(dbName, 'furniture_payment_demo');
  const adminHello = await mongoose.connection.db.admin().command({ hello: 1 });
  assert.equal(adminHello.setName, 'rs0');
  assert.equal(adminHello.isWritablePrimary, true);

  const demoVariant = await mongoose.connection
    .collection('variants')
    .findOne({ sku: 'DEMO-PAYMENT-SIM-001-V1' });
  assert.ok(demoVariant, 'demo SKU must be seeded before the live browser smoke.');
  const stockBefore = await InventoryBalance.findOne({ variantId: demoVariant._id }).lean().exec();
  assert.ok(stockBefore);

  if (
    !(await fetch(`${apiUrl}/api/health`)
      .then((response) => response.ok)
      .catch(() => false))
  ) {
    throw new Error('The isolated demo API is not responding at PAYMENT_DEMO_API_URL.');
  }
  const databaseHealth = await fetch(`${apiUrl}/api/health/database`).then((response) => response.json());
  assert.equal(databaseHealth.status, 'connected');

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
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  await waitFor(async () => {
    try {
      return Boolean(
        (await fetch(`${devtoolsUrl}/json/version`).then((response) => response.json())).Browser,
      );
    } catch {
      return false;
    }
  }, 'isolated Chrome');
  browser = await connectCatalogChrome(applicationUrl, 'about:blank');
  await browser.command('Network.enable');
  browser.on('Network.requestWillBeSent', (event) => {
    try {
      const url = new URL(event.request.url);
      if (['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1')
        nonLocalOrigins.add(url.origin);
    } catch {
      /* Non-HTTP browser resources are not payment-provider traffic. */
    }
  });
  await browser.navigate(`${applicationUrl}/login`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.toLowerCase().includes("đăng nhập")',
    'demo customer login page',
  );
  await browser.setField('Email', customer.email);
  await browser.setField('Mật khẩu', customer.password);
  await browser.clickText('button', 'Đăng nhập');
  await browser.waitFor('location.pathname === "/"', 'demo CUSTOMER session');

  await browser.navigate(`${applicationUrl}/products/demo-thanh-toan-mo-phong-sofa`);
  await browser.waitFor('document.body.innerText.includes("DEMO-PAYMENT-SIM-001")', 'seeded demo product');
  assert.ok((await browser.evaluate('document.body.innerText')).includes('(Demo)'));
  await browser.clickText('button', 'Thêm vào giỏ');
  await browser.waitFor('document.body.innerText.includes("Đã thêm sản phẩm")', 'demo SKU added to cart');
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor('document.body.innerText.includes("DEMO-PAYMENT-SIM-001-V1")', 'demo cart line');
  await browser.clickText('a', 'Tiến hành đặt hàng');
  await browser.waitFor('location.pathname === "/checkout"', 'demo checkout');
  await browser.waitFor('document.body.innerText.includes("Chọn tỉnh/thành")', 'demo locality selector');
  await browser.clickText('button', 'Chọn tỉnh/thành');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=option]")).some((option) => option.innerText.includes("Thành phố Cần Thơ"))',
    'sample locality option',
  );
  await browser.clickText('[role=option]', 'Thành phố Cần Thơ');
  await browser.setField('Tên người nhận', 'Khách demo nội thất');
  await browser.setField('Số liên hệ', '0000000000');
  await browser.setField('Địa chỉ cụ thể', 'Địa chỉ mẫu trong môi trường demo');
  await browser.clickText('button', 'Xem phí giao hàng');
  await browser.waitFor('document.body.innerText.includes("Phụ phí nhóm")', 'visible shipping fee rows');
  assert.ok(
    !(await browser.evaluate('document.body.innerText')).includes('Phí mẫu dùng cho demo'),
    'legacy demo-fee banner is absent',
  );
  await browser.clickText('label', 'Thanh toán mô phỏng — không dùng tiền thật');
  await browser.clickText('button', 'Xác nhận đơn hàng');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("a")).some((link) => link.innerText.trim() === "Mở thanh toán mô phỏng")',
    'demo order handoff',
  );
  const simulatorHref = await browser.evaluate(
    'Array.from(document.querySelectorAll("a")).find((link) => link.innerText.trim() === "Mở thanh toán mô phỏng")?.getAttribute("href")',
  );
  const orderId = new URL(simulatorHref, applicationUrl).pathname.split('/').at(-1);
  assert.ok(orderId);
  const paymentBefore = await Payment.findOne({ orderId }).lean().exec();
  assert.equal(paymentBefore?.method, 'LOCAL_SIMULATOR');
  assert.equal(paymentBefore?.providerId, 'LOCAL_SIMULATOR');
  assert.equal(
    (await mongoose.connection.collection('orders').findOne({ _id: paymentBefore.orderId }))
      ?.simulationProviderId,
    'LOCAL_SIMULATOR',
  );

  await browser.clickText('a', 'Mở thanh toán mô phỏng');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/payments/simulator/${orderId}`)}`,
    'checkout to demo simulator route',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Mô phỏng thất bại" && !button.disabled)',
    'demo simulator scenarios',
  );
  await browser.clickText('button', 'Mô phỏng thất bại');
  await browser.waitFor('document.body.innerText.includes("Thanh toán thất bại")', 'demo failure scenario');
  await browser.clickText('button', 'Thử lại thanh toán mô phỏng');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Xác nhận mô phỏng" && !button.disabled)',
    'demo retry completion',
  );
  await browser.clickText('button', 'Xác nhận mô phỏng');
  await waitFor(
    async () => (await Payment.findOne({ orderId }).lean().exec())?.status === 'PAID',
    'demo simulated settlement',
  );
  await browser.waitFor('document.body.innerText.includes("Đã xác nhận thanh toán")', 'demo PAID display');
  const paymentAfter = await Payment.findOne({ orderId }).lean().exec();
  const stockAfter = await InventoryBalance.findOne({ variantId: demoVariant._id }).lean().exec();
  assert.equal(paymentAfter?.status, 'PAID');
  assert.equal(String(stockAfter?.onHand), String(stockBefore.onHand));
  assert.equal(String(stockAfter?.reserved), (BigInt(String(stockBefore.reserved)) + 1n).toString());
  assert.deepEqual(await InventoryReservation.find({ orderId }).distinct('status'), ['ALLOCATED']);
  for (const width of [1280, 768, 360]) await assertNoOverflow(width);
  assert.deepEqual([...nonLocalOrigins], [], 'demo journey must make no external HTTP request.');

  await browser.command('Network.clearBrowserCookies');
  await browser.navigate(`${applicationUrl}/login`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.toLowerCase().includes("đăng nhập")',
    'demo ADMIN login page',
  );
  await browser.setField('Email', admin.email);
  await browser.setField('Mật khẩu', admin.password);
  await browser.clickText('button', 'Đăng nhập');
  await browser.waitFor('location.pathname === "/admin"', 'demo ADMIN dashboard');
  await browser.navigate(`${applicationUrl}/admin/shipping`);
  await browser.waitFor('document.body.innerText.includes("Nhóm vận chuyển")', 'demo shipping configuration');
  const shippingText = await browser.evaluate('document.body.innerText');
  assert.ok(shippingText.includes('Mẫu demo'));
  assert.ok(shippingText.includes('chưa phải mức phí kinh doanh'));
  assert.deepEqual([...nonLocalOrigins], [], 'demo login/shipping view must make no external HTTP request.');
  console.log(
    JSON.stringify({
      result: 'PASS',
      database: dbName,
      app: applicationUrl,
      api: apiUrl,
      orderId,
      providerId: 'LOCAL_SIMULATOR',
      paymentStatus: paymentAfter.status,
      realMoney: false,
    }),
  );
} finally {
  browser?.close();
  if (chrome?.pid) spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(chrome.pid)], { stdio: 'ignore' });
  if (chrome && chrome.exitCode === null) {
    chrome.kill();
    await Promise.race([new Promise((resolveExit) => chrome.once('exit', resolveExit)), delay(5_000)]);
  }
  await mongoose.disconnect();
  await rm(profile, { recursive: true, force: true });
}
