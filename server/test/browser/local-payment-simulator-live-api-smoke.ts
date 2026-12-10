import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

async function reservePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolvePort, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePort);
  });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose())),
  );
  return port;
}

const appPort = await reservePort();
const devtoolsPort = await reservePort();
const appUrl = `http://127.0.0.1:${appPort}`;
const devtoolsUrl = `http://127.0.0.1:${devtoolsPort}`;
const chromeExecutable =
  process.env.CHROME_EXECUTABLE || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profileDirectory = await mkdtemp(join(tmpdir(), 'webselling-local-simulator-'));
process.env.CLIENT_ORIGIN = appUrl;
process.env.CHROME_DEVTOOLS_URL = devtoolsUrl;
process.env.LOCAL_PAYMENT_SIMULATOR_ENABLED = 'true';

const {
  addCheckoutCartLine,
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  getCheckoutApiTestBaseUrl,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
} = await import('../helpers/checkout-api.js');
const { seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const Payment = (await import('../../src/models/Payment.js')).default;
const Order = (await import('../../src/models/Order.js')).default;
const { connectCatalogChrome } = (await import('./catalog-browser-cdp.mjs')) as {
  connectCatalogChrome(
    applicationUrl: string,
    exactTargetUrl: string,
  ): Promise<{
    command(method: string, params?: Record<string, unknown>): Promise<any>;
    evaluate(expression: string): Promise<any>;
    waitFor(expression: string, label: string): Promise<void>;
    navigate(url: string): Promise<void>;
    setField(label: string, value: string): Promise<void>;
    clickText(selector: string, text: string): Promise<void>;
    pressKey(key: string, code: string, windowsVirtualKeyCode: number): Promise<void>;
    setViewport(width: number, height?: number): Promise<void>;
    close(): void;
  }>;
};

let apiStarted = false;
let vite: ChildProcess | undefined;
let chrome: ChildProcess | undefined;
let browser: Awaited<ReturnType<typeof connectCatalogChrome>> | undefined;

async function waitFor(check: () => Promise<boolean>, label: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function stopOwnedChild(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid)
    spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
  else child.kill('SIGTERM');
  await Promise.race([
    new Promise<void>((resolveExit) => child.once('exit', () => resolveExit())),
    delay(5_000),
  ]);
}

try {
  assert.ok(
    process.env.MONGODB_TEST_URI && process.env.AUTH_TEST_DATABASE,
    'Provide the guarded checkout _test database environment.',
  );
  assert.ok(
    existsSync(chromeExecutable),
    'Chrome executable is required for the local simulator browser smoke.',
  );
  await startCheckoutApiTest();
  apiStarted = true;

  const admin = await createCheckoutUser('ADMIN');
  const customer = await createCheckoutUser('CUSTOMER');
  const adminSession = await loginCheckoutUser(admin.email);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
  const variant = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}`,
    'PATCH',
    {
      shippingGroupId: shipping.shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  await addCheckoutCartLine(String(customer._id), variant.variantId);

  const apiUrl = getCheckoutApiTestBaseUrl();
  const root = resolve(process.cwd(), '..');
  vite = spawn(
    process.execPath,
    [
      resolve(root, 'node_modules/vite/bin/vite.js'),
      '--host',
      '127.0.0.1',
      '--port',
      String(appPort),
      '--strictPort',
    ],
    {
      cwd: resolve(root, 'client'),
      env: { ...process.env, VITE_API_BASE_URL: apiUrl },
      stdio: 'ignore',
    },
  );
  await waitFor(async () => {
    try {
      return (await fetch(`${appUrl}/`)).status === 200;
    } catch {
      return false;
    }
  }, 'isolated Vite client');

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
      `--user-data-dir=${profileDirectory}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  await waitFor(async () => {
    try {
      return Boolean(
        (
          await fetch(`${devtoolsUrl}/json/version`).then(
            (response) => response.json() as Promise<{ Browser?: string }>,
          )
        ).Browser,
      );
    } catch {
      return false;
    }
  }, 'isolated Chrome DevTools');
  browser = await connectCatalogChrome(appUrl, 'about:blank');
  await browser.command('Network.enable');
  await browser.navigate(`${appUrl}/checkout`);
  await browser.waitFor('location.pathname === "/login"', 'guest checkout safe return');
  await browser.setField('Email', customer.email);
  await browser.setField('Mật khẩu', 'Checkout-Test-Only-7391!');
  await browser.clickText('button', 'Đăng nhập');
  await browser.waitFor('location.pathname === "/checkout"', 'customer login safe return to checkout');
  await browser.navigate(`${appUrl}/cart`);
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(variant.sku)})`,
    'customer cart loaded from live API',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("a")).some((link) => link.innerText.trim() === "Tiến hành đặt hàng")',
    'cart checkout entry',
  );
  await browser.clickText('a', 'Tiến hành đặt hàng');
  await browser.waitFor('location.pathname === "/checkout"', 'cart checkout entry');
  await browser.waitFor(
    'document.body.innerText.includes("Chọn tỉnh/thành")',
    'checkout locality control ready',
  );
  await browser.clickText('button', 'Chọn tỉnh/thành');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=option]")).some((option) => option.innerText.trim() === "TEST_ONLY locality fixture")',
    'TEST_ONLY locality option',
  );
  await browser.pressKey('ArrowDown', 'ArrowDown', 40);
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.setField('Tên người nhận', 'TEST_ONLY browser customer');
  await browser.setField('Số liên hệ', '0000000000');
  await browser.setField('Địa chỉ cụ thể', 'TEST_ONLY browser address');
  await browser.clickText('button', 'Xem phí giao hàng');
  await browser.waitFor('document.body.innerText.includes("Phí nền")', 'live backend shipping quote');
  await browser.clickText('label', 'Thanh toán mô phỏng — không dùng tiền thật');
  await browser.clickText('button', 'Xác nhận đơn hàng');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("a")).some((link) => link.innerText.trim() === "Mở thanh toán mô phỏng")',
    'local simulator handoff entry',
  );
  const simulatorHref = await browser.evaluate(
    'Array.from(document.querySelectorAll("a")).find((link) => link.innerText.trim() === "Mở thanh toán mô phỏng")?.getAttribute("href")',
  );
  assert.equal(typeof simulatorHref, 'string');
  const orderId = new URL(simulatorHref as string, appUrl).pathname.split('/').at(-1)!;
  const simulatorPath = `/payments/simulator/${orderId}`;
  assert.equal((await Order.findById(orderId).lean().exec())?.simulationProviderId, 'LOCAL_SIMULATOR');
  await browser.clickText('a', 'Mở thanh toán mô phỏng');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(simulatorPath)}`,
    'checkout to simulator route',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Thanh toán mô phỏng — không dùng tiền thật")',
    'simulator order and demo marker',
  );
  const pageText = await browser.evaluate('document.body.innerText');
  assert.ok(
    pageText.includes('Thanh toán mô phỏng — không dùng tiền thật'),
    `simulator route must render its explicit no-real-money label; got: ${pageText}`,
  );
  assert.ok(pageText.includes('Kết quả mô phỏng'));

  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Để ở trạng thái chờ" && !button.disabled)',
    'pending scenario control ready',
  );
  await browser.evaluate(
    'Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Để ở trạng thái chờ")?.focus()',
  );
  assert.equal(await browser.evaluate('document.activeElement?.innerText.trim()'), 'Để ở trạng thái chờ');
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.waitFor('document.body.innerText.includes("Đang xác minh")', 'simulated pending state');

  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Mô phỏng chưa rõ kết quả" && !button.disabled)',
    'unknown scenario control ready',
  );
  await browser.clickText('button', 'Mô phỏng chưa rõ kết quả');
  await browser.waitFor('document.body.innerText.includes("Chưa rõ kết quả")', 'simulated unknown state');
  let liveText = await browser.evaluate('document.body.innerText');
  assert.ok(liveText.includes('không tạo lần thu mới'));
  assert.equal(liveText.includes('Đã xác nhận thanh toán'), false);

  const attemptCountBeforeQuery = await PaymentAttempt.countDocuments({ orderId });
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Kiểm tra lần thử hiện tại" && !button.disabled)',
    'same-attempt query control ready',
  );
  await browser.clickText('button', 'Kiểm tra lần thử hiện tại');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Kiểm tra lần thử hiện tại" && !button.disabled)',
    'same-attempt simulator query completion',
  );
  assert.ok((await browser.evaluate('document.body.innerText')).includes('Chưa rõ kết quả'));
  assert.equal(await PaymentAttempt.countDocuments({ orderId }), attemptCountBeforeQuery);

  await browser.clickText('button', 'Mô phỏng tiền về muộn');
  await browser.waitFor(
    'document.body.innerText.includes("cần đối soát")',
    'late receipt reconciliation state',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Mô phỏng thất bại" && !button.disabled)',
    'failure scenario control ready',
  );
  await browser.clickText('button', 'Mô phỏng thất bại');
  await waitFor(
    async () => (await Payment.findOne({ orderId }).lean().exec())?.status === 'FAILED',
    'server-side definitive failure state',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Thanh toán thất bại")',
    'definitive failure state',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thử lại thanh toán mô phỏng" && !button.disabled)',
    'same-method simulator retry control',
  );
  await browser.clickText('button', 'Thử lại thanh toán mô phỏng');
  await waitFor(
    async () => (await PaymentAttempt.countDocuments({ orderId })) === attemptCountBeforeQuery + 1,
    'new same-method simulator attempt',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Đã bắt đầu một lần thử mô phỏng mới")',
    'retry result status',
  );

  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Gửi kết quả trễ" && !button.disabled)',
    'delayed receipt control ready',
  );
  await browser.clickText('button', 'Gửi kết quả trễ');
  await waitFor(
    async () => (await Payment.findOne({ orderId }).lean().exec())?.status === 'PAID',
    'simulated backend settlement',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Đã xác nhận thanh toán")',
    'backend-confirmed simulated settlement',
  );
  liveText = await browser.evaluate('document.body.innerText');
  assert.ok(liveText.includes('Thanh toán mô phỏng — không dùng tiền thật'));
  assert.ok(liveText.includes('Sự kiện mô phỏng đã được xử lý'));

  await browser.clickText('button', 'Gửi lại callback');
  await browser.waitFor(
    'document.body.innerText.includes("Sự kiện trùng đã được bỏ qua")',
    'duplicate callback dedup',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Đã xác nhận thanh toán")',
    'direct simulator reload shows backend payment state',
  );
  await browser.clickText('a', 'Quay lại đơn hàng');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/orders/${orderId}`)}`,
    'simulator returns to order detail',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(simulatorPath)}`,
    'Back returns to simulator',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/orders/${orderId}`)}`,
    'Forward returns to order detail',
  );

  await browser.navigate(`${appUrl}${simulatorPath}`);
  await browser.waitFor(
    'document.body.innerText.includes("Thanh toán mô phỏng — không dùng tiền thật")',
    'simulator direct route after history',
  );
  for (const width of [1280, 768, 360]) {
    await browser.setViewport(width, width === 768 ? 900 : 800);
    const geometry = JSON.parse(
      await browser.evaluate(
        'JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth })',
      ),
    ) as { width: number; scrollWidth: number };
    assert.equal(geometry.width, width);
    assert.ok(
      geometry.scrollWidth <= width,
      `Simulator page overflows at ${width}px: ${JSON.stringify(geometry)}`,
    );
  }

  const browserCookies = (await browser.command('Network.getAllCookies')) as {
    cookies: Array<{ name: string; value: string; domain: string; httpOnly: boolean }>;
  };
  const authCookie = browserCookies.cookies.find(
    (cookie) => cookie.httpOnly && cookie.domain.includes('127.0.0.1'),
  );
  assert.ok(authCookie, 'customer session must remain an HttpOnly cookie');
  const session = { cookie: `${authCookie.name}=${authCookie.value}`, csrfToken: '' };
  const csrfResponse = await checkoutApiRequest('/api/auth/csrf', 'GET', undefined, session);
  assert.equal(csrfResponse.status, 200);
  session.csrfToken = ((await csrfResponse.json()) as { csrfToken: string }).csrfToken;
  const logout = await checkoutApiRequest('/api/auth/logout', 'POST', undefined, session);
  assert.equal(logout.status, 204);
  await browser.navigate(`${appUrl}${simulatorPath}`);
  await browser.waitFor('location.pathname === "/login"', 'expired session returns to login from simulator');
  assert.equal(await browser.evaluate('document.body.innerText.includes("Kết quả mô phỏng")'), false);
  console.log(
    'Local simulator CUSTOMER browser smoke passed with the guarded live API and TEST_ONLY shipping fixtures; no provider call or real payment.',
  );
} finally {
  browser?.close();
  await stopOwnedChild(chrome);
  await stopOwnedChild(vite);
  if (apiStarted) await stopCheckoutApiTest();
  await rm(profileDirectory, { recursive: true, force: true });
}
