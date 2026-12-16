import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:net';

// TEST_ONLY browser/API fixture; it never sends a request to VNPAY.
process.env.VNPAY_SANDBOX_ENABLED = 'true';
process.env.VNPAY_TMN_CODE = 'TEST1234';
process.env.VNPAY_HASH_SECRET = 'TEST_ONLY_VNPAY_SECRET';
process.env.VNPAY_RETURN_URL = 'https://merchant.example.test/payments/vnpay/return';
process.env.VNPAY_IPN_URL = 'https://merchant.example.test/api/payments/vnpay/ipn';
process.env.VNPAY_SERVER_IP = '127.0.0.1';
async function reservePort() {
  const probe = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolvePromise);
  });
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolvePromise, reject) =>
    probe.close((error) => (error ? reject(error) : resolvePromise())),
  );
  return port;
}
const appPort = process.env.VNPAY_BROWSER_PORT || String(await reservePort());
const appUrl = `http://localhost:${appPort}`;
const devtoolsPort = await reservePort();
const devtoolsUrl = `http://127.0.0.1:${devtoolsPort}`;
const profile = await mkdtemp(join(tmpdir(), 'webselling-vnpay-browser-'));
process.env.CLIENT_ORIGIN = appUrl;
process.env.CHROME_DEVTOOLS_URL = devtoolsUrl;
const helpers = await import('../helpers/checkout-api.js');
const { seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const Order = (await import('../../src/models/Order.js')).default;
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const InventoryReservation = (await import('../../src/models/InventoryReservation.js')).default;
const { signVnpayParams } = await import('../../src/payments/providers/vnpay-codec.js');
const { connectCatalogChrome } = await import('./catalog-browser-cdp.mjs');
let vite: ChildProcess | undefined;
let chrome: ChildProcess | undefined;
let browser: import('./catalog-browser-cdp.mjs').CatalogBrowser | undefined;
let stopApi: (() => void) | undefined;
async function wait(check: () => Promise<boolean>, label: string) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`);
}
function stop(child?: ChildProcess) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    const stopped = spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], {
      stdio: 'ignore',
      timeout: 5_000,
    });
    if (stopped.status === 0) return;
  }
  child.kill('SIGTERM');
}
try {
  assert.ok(
    process.env.AUTH_TEST_DATABASE && process.env.MONGODB_TEST_URI,
    'An explicit guarded _test database is required.',
  );
  try {
    await fetch(appUrl);
    throw new Error(`Port ${appPort} is already used; refusing to attach to an unknown frontend.`);
  } catch (error) {
    if (error instanceof Error && error.message.includes('already used')) throw error;
  }
  await helpers.startCheckoutApiTest();
  stopApi = helpers.stopCheckoutApiTest;
  const apiUrl = helpers.getCheckoutApiTestBaseUrl().replace('127.0.0.1', 'localhost');
  const [buyer, administrator] = await Promise.all([
    helpers.createCheckoutUser('CUSTOMER'),
    helpers.createCheckoutUser('ADMIN'),
  ]);
  const [customer, admin] = await Promise.all([
    helpers.loginCheckoutUser(buyer.email),
    helpers.loginCheckoutUser(administrator.email),
  ]);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(administrator._id) });
  const variant = await helpers.createCheckoutVariant();
  assert.equal(
    (
      await helpers.checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        { shippingGroupId: shipping.shippingGroupId },
        admin,
      )
    ).status,
    200,
  );
  await helpers.addCheckoutCartLine(String(buyer._id), variant.variantId);
  const root = resolve(process.cwd(), '..');
  vite = spawn(
    process.execPath,
    [
      resolve(root, 'node_modules/vite/bin/vite.js'),
      '--host',
      'localhost',
      '--port',
      appPort,
      '--strictPort',
    ],
    { cwd: resolve(root, 'client'), env: { ...process.env, VITE_API_BASE_URL: apiUrl }, stdio: 'ignore' },
  );
  await wait(async () => {
    try {
      return (await fetch(appUrl)).ok;
    } catch {
      return false;
    }
  }, 'Vite frontend');
  chrome = spawn(
    process.env.CHROME_EXECUTABLE || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-breakpad',
      '--disable-crash-reporter',
      '--no-first-run',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${devtoolsPort}`,
      '--remote-allow-origins=*',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  await wait(async () => {
    try {
      return (await fetch(`${devtoolsUrl}/json/version`)).ok;
    } catch {
      return false;
    }
  }, 'Chrome');
  assert.equal((await fetch(`${devtoolsUrl}/json/new?${appUrl}/checkout`, { method: 'PUT' })).ok, true);
  browser = await connectCatalogChrome(appUrl, `${appUrl}/checkout`);
  await browser.command('Network.enable');
  const axeSource = await readFile(resolve(root, 'node_modules/axe-core/axe.min.js'), 'utf8');
  async function assertAccessible(label: string) {
    await browser!.evaluate(axeSource);
    const violations = await browser!.evaluate(
      `axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }).then(r => r.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })))`,
    );
    assert.deepEqual(violations, [], `${label} axe violations: ${JSON.stringify(violations)}`);
  }
  const cookie = customer.cookie;
  const split = cookie.indexOf('=');
  await browser.command('Network.setCookie', {
    name: cookie.slice(0, split),
    value: cookie.slice(split + 1),
    url: apiUrl,
    httpOnly: true,
    sameSite: 'Lax',
  });
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(variant.sku)})`,
    'customer cart at checkout',
  );
  await browser.clickText('button', 'Chọn tỉnh/thành');
  await browser.waitFor('document.body.innerText.includes("TEST_ONLY locality fixture")', 'locality option');
  await browser.pressKey('ArrowDown', 'ArrowDown', 40);
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.setField('Tên người nhận', 'TEST_ONLY VNPAY');
  await browser.setField('Số liên hệ', '0000000000');
  await browser.setField('Địa chỉ cụ thể', 'TEST_ONLY VNPAY street');
  await browser.waitFor(
    'Boolean(document.getElementById("checkout-ward")) && !document.getElementById("checkout-ward").disabled',
    'ward selection',
  );
  await browser.evaluate('document.getElementById("checkout-ward").click()');
  await browser.waitFor('Boolean(document.querySelector("[role=option]"))', 'ward options');
  await browser.pressKey('ArrowDown', 'ArrowDown', 40);
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.clickText('button', 'Xem phí giao hàng');
  await browser.waitFor(
    'document.body.innerText.includes("VNPAY Sandbox") && !Array.from(document.querySelectorAll("button")).find(b => b.innerText.trim() === "Xác nhận đơn hàng")?.disabled',
    'VNPAY quote',
  );
  for (const width of [1280, 768, 360]) {
    await browser.setViewport(width, 800);
    assert.ok(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth'));
  }
  await browser.setViewport(1280, 800);
  await assertAccessible('VNPAY checkout');
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(
    await browser.evaluate('document.activeElement !== document.body'),
    true,
    'Keyboard focus enters a visible checkout control.',
  );

  // Fulfill the checkout redirect locally; this fixture must never contact the payment provider.
  const payUrl = 'https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html';
  await browser.command('Fetch.enable', {
    patterns: [{ urlPattern: `${payUrl}*`, resourceType: 'Document' }],
  });
  browser.on('Fetch.requestPaused', ({ requestId }: { requestId: string }) =>
    browser!.command('Fetch.fulfillRequest', {
      requestId,
      responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
      body: Buffer.from(
        '<!doctype html><title>TEST_ONLY VNPAY payment page</title><p>TEST_ONLY VNPAY payment page</p>',
      ).toString('base64'),
    }),
  );
  await browser.evaluate('document.querySelector("input[value=VNPAY]").click()');
  await browser.clickText('button', 'Xác nhận đơn hàng');
  await browser.waitFor(
    'document.title === "TEST_ONLY VNPAY payment page"',
    'automatic VNPAY navigation after confirming the order',
  );
  const redirectedUrl = new URL(await browser.evaluate('location.href'));
  const order = await Order.findOne({ customerId: buyer._id }).sort({ createdAt: -1 }).lean();
  assert.ok(order);
  const payment = await Payment.findOne({ orderId: order._id }).lean();
  const attempt = await PaymentAttempt.findOne({ orderId: order._id }).lean();
  assert.ok(payment && attempt);
  assert.equal(payment.method, 'VNPAY');
  assert.equal(attempt.status, 'PENDING');
  assert.equal(`${redirectedUrl.origin}${redirectedUrl.pathname}`, payUrl);
  assert.equal(redirectedUrl.searchParams.get('vnp_TxnRef'), attempt.vnpTxnRef);
  const callback: Record<string, unknown> = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: 'TEST1234',
    vnp_TxnRef: String(attempt.vnpTxnRef),
    vnp_Amount: (BigInt(String(payment.amountDueVnd)) * 100n).toString(),
    vnp_OrderInfo: `Thanh toan ${attempt.vnpTxnRef}`,
    vnp_ResponseCode: '00',
    vnp_TransactionStatus: '00',
    vnp_TransactionNo: '100000001',
    vnp_BankCode: 'NCB',
    vnp_PayDate: '20260101120000',
    vnp_Locale: 'vn',
    vnp_CurrCode: 'VND',
  };
  callback.vnp_SecureHash = signVnpayParams(callback, 'TEST_ONLY_VNPAY_SECRET');
  const ipn = await fetch(
    `${apiUrl}/api/payments/vnpay/ipn?${new URLSearchParams(callback as Record<string, string>)}`,
    { method: 'GET', headers: { Origin: appUrl } },
  );
  assert.equal(ipn.status, 200);
  assert.equal(((await ipn.json()) as { RspCode: string }).RspCode, '00');
  await browser.navigate(
    `${appUrl}/payments/vnpay/return?vnp_TxnRef=${encodeURIComponent(String(attempt.vnpTxnRef))}`,
  );
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/orders/${String(order._id)}`)} && document.body.innerText.includes("Đã xác nhận thanh toán")`,
    'backend PAID after fixture IPN',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Đã xác nhận thanh toán")',
    'VNPAY order status survives direct reload',
  );
  await assertAccessible('VNPAY order status after IPN');
  await browser.setViewport(360, 800);
  await assertAccessible('VNPAY order status mobile');
  assert.equal((await Order.findById(order._id).lean())?.status, 'CONFIRMED');
  assert.equal((await Payment.findById(payment._id).lean())?.status, 'PAID');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: order._id, status: 'ALLOCATED' }),
    order.items.length,
  );
  console.log(
    JSON.stringify({
      orderCode: order.orderCode,
      environment:
        'TEST_ONLY guarded _test; fake VNPAY handoff and signed fixture IPN; no provider network or money',
    }),
  );
} finally {
  browser?.close();
  stop(chrome);
  stop(vite);
  if (stopApi) await stopApi();
  await removeTestProfile();
}

async function removeTestProfile() {
  try {
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EBUSY') throw error;
    console.warn(`Chrome still holds a file in its isolated test profile: ${profile}`);
  }
}
