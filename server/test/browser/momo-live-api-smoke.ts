import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:net';

// TEST_ONLY browser/API fixture; it never sends a request to MoMo.
process.env.MOMO_SANDBOX_ENABLED = 'true'; process.env.MOMO_CONTRACT_VERIFIED = 'true'; process.env.MOMO_PARTNER_CODE = 'TESTPARTNER';
process.env.MOMO_ACCESS_KEY = 'TEST_ONLY_MOMO_ACCESS_KEY'; process.env.MOMO_SECRET_KEY = 'TEST_ONLY_MOMO_SECRET_KEY';
process.env.MOMO_RETURN_URL = 'https://merchant.example.test/payments/momo/return'; process.env.MOMO_IPN_URL = 'https://merchant.example.test/api/payments/momo/ipn';
async function reservePort() {
  const probe = createServer(); await new Promise<void>((resolvePromise, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolvePromise); });
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolvePromise, reject) => probe.close((error) => error ? reject(error) : resolvePromise())); return port;
}
const appPort = process.env.MOMO_BROWSER_PORT || String(await reservePort()); const appUrl = `http://localhost:${appPort}`;
const devtoolsPort = await reservePort();
const devtoolsUrl = `http://127.0.0.1:${devtoolsPort}`; const profile = await mkdtemp(join(tmpdir(), 'webselling-momo-browser-'));
process.env.CLIENT_ORIGIN = appUrl; process.env.CHROME_DEVTOOLS_URL = devtoolsUrl;
const helpers = await import('../helpers/checkout-api.js');
const { seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const Order = (await import('../../src/models/Order.js')).default;
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const InventoryReservation = (await import('../../src/models/InventoryReservation.js')).default;
const { MomoSandboxPaymentProvider } = await import('../../src/payments/providers/momo-provider.js');
const { setPaymentProviderTestOverride } = await import('../../src/payments/payment-provider.js');
const { canonicalizeMomoCaptureResponse, canonicalizeMomoIpn, signMomoCanonicalString } = await import('../../src/payments/providers/momo-contract.js');
const { connectCatalogChrome } = await import('./catalog-browser-cdp.mjs');
let vite: ChildProcess | undefined; let chrome: ChildProcess | undefined; let browser: any; let stopApi: (() => void) | undefined; let restoreProvider: (() => void) | undefined;
async function wait(check: () => Promise<boolean>, label: string) { for (let i = 0; i < 100; i++) { if (await check()) return; await delay(100); } throw new Error(`Timed out: ${label}`); }
function stop(child?: ChildProcess) { if (child?.pid && child.exitCode === null) { if (process.platform === 'win32') spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' }); else child.kill('SIGTERM'); } }
try {
  assert.ok(process.env.AUTH_TEST_DATABASE && process.env.MONGODB_TEST_URI, 'An explicit guarded _test database is required.');
  try { await fetch(appUrl); throw new Error(`Port ${appPort} is already used; refusing to attach to an unknown frontend.`); } catch (error) { if (error instanceof Error && error.message.includes('already used')) throw error; }
  await helpers.startCheckoutApiTest(); stopApi = helpers.stopCheckoutApiTest;
  const apiUrl = helpers.getCheckoutApiTestBaseUrl().replace('127.0.0.1', 'localhost');
  const [buyer, administrator] = await Promise.all([helpers.createCheckoutUser('CUSTOMER'), helpers.createCheckoutUser('ADMIN')]);
  const [customer, admin] = await Promise.all([helpers.loginCheckoutUser(buyer.email), helpers.loginCheckoutUser(administrator.email)]);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(administrator._id) });
  const variant = await helpers.createCheckoutVariant();
  assert.equal((await helpers.checkoutApiRequest(`/api/admin/catalog/variants/${variant.variantId}`, 'PATCH', { shippingGroupId: shipping.shippingGroupId }, admin)).status, 200);
  const cart = await helpers.addCheckoutCartLine(String(buyer._id), variant.variantId);
  const testTransport: typeof fetch = async (_url, options) => {
    const request = JSON.parse(String(options?.body ?? '{}')) as Record<string, unknown>;
    const response: Record<string, unknown> = { partnerCode: 'TESTPARTNER', requestId: request.requestId, orderId: request.orderId,
      amount: request.amount, orderInfo: request.orderInfo, extraData: request.extraData, message: 'TEST_ONLY created',
      payUrl: `https://test-payment.momo.vn/v2/gateway/pay?requestId=${encodeURIComponent(String(request.requestId))}`,
      responseTime: Date.now(), resultCode: 0 };
    const canonical = canonicalizeMomoCaptureResponse(response, 'TEST_ONLY_MOMO_ACCESS_KEY'); assert.ok(canonical);
    response.signature = signMomoCanonicalString(canonical, 'TEST_ONLY_MOMO_SECRET_KEY');
    return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  restoreProvider = setPaymentProviderTestOverride('MOMO', new MomoSandboxPaymentProvider(testTransport));
  const root = resolve(process.cwd(), '..');
  vite = spawn(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), '--host', 'localhost', '--port', appPort, '--strictPort'],
    { cwd: resolve(root, 'client'), env: { ...process.env, VITE_API_BASE_URL: apiUrl }, stdio: 'ignore' });
  await wait(async () => { try { return (await fetch(appUrl)).ok; } catch { return false; } }, 'Vite frontend');
  chrome = spawn(process.env.CHROME_EXECUTABLE || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-address=127.0.0.1', `--remote-debugging-port=${devtoolsPort}`,
      '--remote-allow-origins=*', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  await wait(async () => { try { return (await fetch(`${devtoolsUrl}/json/version`)).ok; } catch { return false; } }, 'Chrome');
  assert.equal((await fetch(`${devtoolsUrl}/json/new?${appUrl}/checkout`, { method: 'PUT' })).ok, true);
  browser = await connectCatalogChrome(appUrl, `${appUrl}/checkout`); await browser.command('Network.enable');
  const axeSource = await readFile(resolve(root, 'node_modules/axe-core/axe.min.js'), 'utf8');
  async function assertAccessible(label: string) {
    await browser.evaluate(axeSource);
    const violations = await browser.evaluate(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }).then(r => r.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })))`);
    assert.deepEqual(violations, [], `${label} axe violations: ${JSON.stringify(violations)}`);
  }
  const cookie = customer.cookie; const split = cookie.indexOf('=');
  await browser.command('Network.setCookie', { name: cookie.slice(0, split), value: cookie.slice(split + 1), url: apiUrl, httpOnly: true, sameSite: 'Lax' });
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(variant.sku)})`, 'customer cart at checkout');
  await browser.clickText('button', 'Chọn tỉnh/thành'); await browser.waitFor('document.body.innerText.includes("TEST_ONLY locality fixture")', 'locality option');
  await browser.pressKey('ArrowDown', 'ArrowDown', 40); await browser.pressKey('Enter', 'Enter', 13);
  await browser.setField('Tên người nhận', 'TEST_ONLY MoMo'); await browser.setField('Số liên hệ', '0000000000');
  await browser.setField('Địa chỉ cụ thể', 'TEST_ONLY MoMo street');
  await browser.waitFor('Boolean(document.getElementById("checkout-ward")) && !document.getElementById("checkout-ward").disabled', 'ward selection');
  await browser.evaluate('document.getElementById("checkout-ward").click()'); await browser.waitFor('Boolean(document.querySelector("[role=option]"))', 'ward options');
  await browser.pressKey('ArrowDown', 'ArrowDown', 40); await browser.pressKey('Enter', 'Enter', 13);
  await browser.clickText('button', 'Xem phí giao hàng');
  await browser.waitFor('document.body.innerText.includes("MoMo Sandbox") && !Array.from(document.querySelectorAll("button")).find(b => b.innerText.trim() === "Xác nhận đơn hàng")?.disabled', 'MoMo quote');
  await browser.evaluate('document.querySelector("input[value=MOMO]").click()'); await browser.clickText('button', 'Xác nhận đơn hàng');
  await browser.waitFor('document.body.innerText.includes("Mở MoMo Sandbox")', 'MoMo handoff status');
  for (const width of [1280, 768, 360]) { await browser.setViewport(width, 800); assert.ok(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth')); }
  await browser.setViewport(1280, 800); await assertAccessible('MoMo checkout handoff');
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(await browser.evaluate('document.activeElement !== document.body'), true, 'Keyboard focus enters a visible checkout control.');
  const order = await Order.findOne({ customerId: buyer._id }).sort({ createdAt: -1 }).lean(); assert.ok(order);
  const payment = await Payment.findOne({ orderId: order._id }).lean(); const attempt = await PaymentAttempt.findOne({ orderId: order._id }).lean(); assert.ok(payment && attempt);
  assert.equal(payment.method, 'MOMO'); assert.equal(attempt.status, 'PENDING');
  const callback: Record<string, unknown> = { partnerCode: 'TESTPARTNER', orderId: attempt.attemptId, requestId: attempt.attemptId,
    amount: Number(payment.amountDueVnd), orderInfo: order.orderCode, orderType: 'momo_wallet', transId: `TX-${attempt.attemptId}`,
    resultCode: 0, message: 'TEST_ONLY callback', payType: 'qr', responseTime: Date.now(), extraData: attempt.attemptId };
  const ipnCanonical = canonicalizeMomoIpn(callback, 'TEST_ONLY_MOMO_ACCESS_KEY'); assert.ok(ipnCanonical);
  callback.signature = signMomoCanonicalString(ipnCanonical, 'TEST_ONLY_MOMO_SECRET_KEY');
  const ipn = await fetch(`${apiUrl}/api/payments/momo/ipn`, { method: 'POST', headers: { Origin: appUrl, 'Content-Type': 'application/json' }, body: JSON.stringify(callback) });
  assert.equal(ipn.status, 200); assert.equal(((await ipn.json()) as { resultCode: number }).resultCode, 0);
  await browser.navigate(`${appUrl}/payments/momo/return?orderId=${encodeURIComponent(attempt.attemptId)}&requestId=${encodeURIComponent(attempt.attemptId)}&resultCode=0`);
  await browser.waitFor(`location.pathname === ${JSON.stringify(`/orders/${String(order._id)}`)} && document.body.innerText.includes("Đã xác nhận thanh toán")`, 'backend PAID after fixture IPN');
  await browser.command('Page.reload');
  await browser.waitFor('document.body.innerText.includes("Đã xác nhận thanh toán")', 'MoMo order status survives direct reload');
  await assertAccessible('MoMo order status after IPN');
  await browser.setViewport(360, 800); await assertAccessible('MoMo order status mobile');
  assert.equal((await Order.findById(order._id).lean())?.status, 'CONFIRMED');
  assert.equal((await Payment.findById(payment._id).lean())?.status, 'PAID');
  assert.equal(await InventoryReservation.countDocuments({ orderId: order._id, status: 'ALLOCATED' }), order.items.length);
  console.log(JSON.stringify({ orderCode: order.orderCode, environment: 'TEST_ONLY guarded _test; fake MoMo handoff and signed fixture IPN; no provider network or money' }));
} finally {
  browser?.close(); stop(chrome); stop(vite); restoreProvider?.(); if (stopApi) await stopApi();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
