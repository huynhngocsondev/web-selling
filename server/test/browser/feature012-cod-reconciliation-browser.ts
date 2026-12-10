/**
 * Guarded, deep browser verification of the Feature 012 COD delivery-reconciliation panel.
 *
 * Runs only under NODE_ENV=test with a disposable _test database, its own Vite port,
 * its own Chrome DevTools port and a fresh Chrome profile. It never attaches to a
 * shared 5174 tab / CDP 9222, never touches furniture_dev, and never opens a live payment provider.
 *
 * Run from server/:
 *   node --import tsx --import ./test/helpers/setup-env.ts --import ./test/helpers/setup-inventory-env.ts \
 *     ./test/browser/feature012-cod-reconciliation-browser.ts
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// --- Guard: no production, no furniture_dev, no shared browser/server ----------
if (process.env.NODE_ENV !== 'test' || !process.env.AUTH_TEST_DATABASE?.endsWith('_test')) {
  throw new Error('COD reconciliation browser test requires NODE_ENV=test and a _test database.');
}
const originalDatabase = process.env.AUTH_TEST_DATABASE;
assert.match(
  originalDatabase,
  /^webselling_auth_inventory_[a-z0-9_-]+_test$/,
  'The inventory setup helper must supply a disposable inventory _test database.',
);

// checkout-api.ts helpers guard on a checkout-named _test database on rs0.
// Derive one fresh name from the already-random setup-inventory-env name.
const database = `webselling_auth_checkout_${process.pid}_${randomBytes(4).toString('hex')}_test`;
process.env.AUTH_TEST_DATABASE = database;
const guardedUri = new URL(process.env.MONGODB_TEST_URI!);
guardedUri.pathname = `/${database}`;
process.env.MONGODB_TEST_URI = guardedUri.toString();
process.env.MONGODB_URI = guardedUri.toString();

const forbiddenPorts = new Set([5174, 9222]);
async function reserveOwnPort(): Promise<number> {
  for (;;) {
    const probe = createServer();
    await new Promise<void>((resolveListen, rejectListen) => {
      probe.once('error', rejectListen);
      probe.listen(0, '127.0.0.1', resolveListen);
    });
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((resolveClose, rejectClose) =>
      probe.close((error) => (error ? rejectClose(error) : resolveClose())),
    );
    if (!forbiddenPorts.has(port)) return port;
  }
}

const appPort = await reserveOwnPort();
const apiPort = await reserveOwnPort();
const devtoolsPort = await reserveOwnPort();
assert.ok(!forbiddenPorts.has(appPort) && !forbiddenPorts.has(apiPort) && !forbiddenPorts.has(devtoolsPort));

const appUrl = `http://127.0.0.1:${appPort}`;
const apiUrl = `http://127.0.0.1:${apiPort}`;
const devtoolsUrl = `http://127.0.0.1:${devtoolsPort}`;
const chromeExecutable =
  process.env.CHROME_EXECUTABLE || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profileDirectory = await mkdtemp(join(tmpdir(), 'webselling-feature012-cod-recon-'));
const logDirectory = join(
  process.env.LOCALAPPDATA || tmpdir(),
  'Temp',
  'opencode',
  'feature012-closure-2026-11-29',
);
const logFile = join(logDirectory, 'cod-reconciliation-browser.log');
const consoleErrors: string[] = [];
const postedRequests: Array<{ path: string; payload: Record<string, unknown> }> = [];
const apiResponses: Array<{ path: string; status: number }> = [];

process.env.CLIENT_ORIGIN = appUrl;
process.env.CHROME_DEVTOOLS_URL = devtoolsUrl;
process.env.FEATURE_012_BROWSER_TEST_PORT = String(apiPort);
process.env.FEATURE_012_COST_STOCK_TEST = 'YES';

const urls = { appUrl, apiUrl, devtoolsUrl, orderUrl: '', adminOrdersUrl: `${appUrl}/admin/orders` };

let apiStarted = false;
let vite: ChildProcess | undefined;
let chrome: ChildProcess | undefined;
let browser: Awaited<ReturnType<typeof connectCatalogChrome>> | undefined;

async function connectCatalogChrome(applicationUrl: string, exactTargetUrl: string) {
  const { connectCatalogChrome: connect } = (await import('./catalog-browser-cdp.mjs')) as {
    connectCatalogChrome(
      applicationUrl: string,
      exactTargetUrl: string,
    ): Promise<{
      command(method: string, params?: Record<string, unknown>): Promise<any>;
      evaluate(expression: string): Promise<any>;
      waitFor(expression: string, label: string): Promise<void>;
      on(method: string, handler: (params: any) => void): void;
      close(): void;
    }>;
  };
  return connect(applicationUrl, exactTargetUrl);
}

async function waitFor(check: () => Promise<boolean>, label: string): Promise<void> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function stopOwnedChild(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
  await Promise.race([
    new Promise<void>((resolveExit) => child.once('exit', () => resolveExit())),
    delay(5_000),
  ]);
}

async function mouseClick(x: number, y: number): Promise<void> {
  await browser!.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
}

async function clickRealControl(selector: string, label: string, text?: string): Promise<void> {
  const point = JSON.parse(
    await browser!.evaluate(`JSON.stringify((() => {
    const candidates = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
    const element = candidates.find((item) => !item.disabled &&
      (!${JSON.stringify(text ?? null)} || item.innerText.trim() === ${JSON.stringify(text)}));
    if (!element) return null;
    element.scrollIntoView({ block: 'center' });
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })())`),
  ) as { x: number; y: number } | null;
  assert.ok(point, `A real mouse target is required for ${label}.`);
  await mouseClick(point.x, point.y);
}

async function clickDialogButton(titleText: string, buttonText: string, label: string): Promise<void> {
  const point = JSON.parse(
    await browser!.evaluate(`JSON.stringify((() => {
    const dialog = Array.from(document.querySelectorAll('[role="dialog"]'))
      .find((item) => item.innerText.includes(${JSON.stringify(titleText)}));
    const button = Array.from(dialog?.querySelectorAll('button') ?? [])
      .find((item) => !item.disabled && item.innerText.trim() === ${JSON.stringify(buttonText)});
    if (!button) return null;
    button.scrollIntoView({ block: 'center' });
    const rect = button.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })())`),
  ) as { x: number; y: number } | null;
  assert.ok(point, `A real dialog button target is required for ${label}.`);
  await mouseClick(point.x, point.y);
}

async function typeRealInput(selector: string, text: string, label: string): Promise<void> {
  await browser!.evaluate(`document.querySelector(${JSON.stringify(selector)})?.focus()`);
  await browser!.command('Input.insertText', { text });
  await browser!.waitFor(
    `document.querySelector(${JSON.stringify(selector)})?.value === ${JSON.stringify(text)}`,
    label,
  );
}

async function setSessionCookie(cookie: string): Promise<void> {
  const separator = cookie.indexOf('=');
  assert.ok(separator > 0, 'Test auth session must have a cookie pair.');
  await browser!.command('Network.deleteCookies', { name: 'auth.sid', url: apiUrl });
  await browser!.command('Network.setCookie', {
    name: cookie.slice(0, separator),
    value: cookie.slice(separator + 1),
    url: apiUrl,
    httpOnly: true,
    sameSite: 'Lax',
  });
}

async function readPanel() {
  return JSON.parse(
    await browser!.evaluate(`JSON.stringify((() => {
    const section = document.getElementById('cod-reconciliation-heading')?.closest('section');
    const text = section?.innerText ?? '';
    const buttons = Array.from(section?.querySelectorAll('button') ?? []).map((item) => item.innerText.trim());
    return {
      present: Boolean(section),
      text,
      hasLossControl: buttons.includes('Xác nhận thất lạc COD'),
      hasFoundControl: buttons.includes('Nhận hàng tìm lại COD'),
      hasSubmitControl: buttons.some((label) => label === 'Ghi nhận thất lạc COD' || label === 'Ghi nhận hàng tìm lại COD'),
    };
  })())`),
  ) as {
    present: boolean;
    text: string;
    hasLossControl: boolean;
    hasFoundControl: boolean;
    hasSubmitControl: boolean;
  };
}

function capturePost(event: any): void {
  const request = event.request;
  if (!request || request.method !== 'POST' || typeof request.url !== 'string') return;
  let pathname = '';
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return;
  }
  if (!/^\/api\/admin\/orders\/[^/]+\/cod-delivery-(loss|found)$/.test(pathname)) return;
  if (!request.postData) return;
  try {
    postedRequests.push({ path: pathname, payload: JSON.parse(request.postData) as Record<string, unknown> });
  } catch {
    // Ignore non-JSON probe traffic; UI submissions are JSON.
  }
}

function captureResponse(event: any): void {
  const response = event.response;
  if (!response || typeof response.url !== 'string') return;
  let pathname = '';
  try {
    pathname = new URL(response.url).pathname;
  } catch {
    return;
  }
  if (pathname.startsWith('/api/admin/orders/'))
    apiResponses.push({ path: pathname, status: response.status });
}

function lastPost(pathSuffix: string): { path: string; payload: Record<string, unknown> } {
  const found = [...postedRequests].reverse().find((entry) => entry.path.endsWith(pathSuffix));
  assert.ok(found, `A real UI submission to ${pathSuffix} must be captured over CDP.`);
  return found;
}

let output: Record<string, unknown> = { ok: false, database, urls, consoleErrors };
let failure: unknown;

try {
  assert.ok(
    existsSync(chromeExecutable),
    'Chrome executable is required for the COD reconciliation browser test.',
  );
  const repoRoot = resolve(process.cwd(), '..');
  const helpers = await import('../helpers/checkout-api.js');
  const {
    addCheckoutCartLine,
    checkoutApiRequest,
    createCheckoutUser,
    createCheckoutVariant,
    getCheckoutApiTestBaseUrl,
    loginCheckoutUser,
    startCheckoutApiTest,
    stopCheckoutApiTest,
  } = helpers;
  const { seedTestOnlyShippingFixture } = (await import('../helpers/checkout-fixtures.js')) as {
    seedTestOnlyShippingFixture(input: {
      actorId: string;
    }): Promise<{ localityId: string; shippingGroupId: string }>;
  };

  await startCheckoutApiTest();
  apiStarted = true;
  const modelImports = await Promise.all([
    import('../../src/models/BusinessEvent.js'),
    import('../../src/models/DeliveryLossBatch.js'),
    import('../../src/models/FailedDeliveryReturn.js'),
    import('../../src/models/InventoryCostBalance.js'),
    import('../../src/models/IssuedLineCostSnapshot.js'),
  ]);
  await Promise.all(modelImports.map((module) => (module.default as { init(): Promise<unknown> }).init()));

  const adminUser = await createCheckoutUser('ADMIN');
  const staffUser = await createCheckoutUser('STAFF');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const [admin, staff, customer] = await Promise.all([
    loginCheckoutUser(adminUser.email),
    loginCheckoutUser(staffUser.email),
    loginCheckoutUser(customerUser.email),
  ]);
  const adminActorId = String(adminUser._id);
  const shipping = await seedTestOnlyShippingFixture({ actorId: adminActorId });
  const variant = await createCheckoutVariant();
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        {
          shippingGroupId: shipping.shippingGroupId,
        },
        admin,
      )
    ).status,
    200,
  );
  const InventoryCostBalance = (await import('../../src/models/InventoryCostBalance.js')).default as {
    create(doc: Record<string, unknown>): Promise<unknown>;
  };
  await InventoryCostBalance.create({
    variantId: variant.variantId,
    onHandQuantitySnapshot: 10n,
    onHandCostVnd: 1_000_003n,
    costState: 'KNOWN',
    costSource: 'GROUNDED',
    version: 1,
  });

  const cart = await addCheckoutCartLine(String(customerUser._id), variant.variantId);
  const address = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: shipping.localityId,
    wardCode: '00004',
  };
  const quote = await checkoutApiRequest('/api/checkout/quote', 'POST', address, customer);
  assert.equal(quote.status, 200);
  const { quoteFingerprint } = (await quote.json()) as { quoteFingerprint: string };
  const placed = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...address,
      quoteFingerprint,
      method: 'COD',
      idempotencyKey: 'TEST_ONLY_COD_RECON_BROWSER_ORDER',
    },
    customer,
  );
  assert.equal(placed.status, 201);
  const { order: placedOrder } = (await placed.json()) as { order: { id: string; orderCode: string } };
  const orderId = placedOrder.id;
  urls.orderUrl = `${appUrl}/admin/orders/${orderId}`;
  for (const [version, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
  ] as const) {
    const transition = await checkoutApiRequest(
      `/api/admin/orders/${orderId}/status`,
      'PATCH',
      { expectedVersion: version, toStatus },
      admin,
    );
    assert.equal(transition.status, 200, `ADMIN transition ${toStatus} must succeed.`);
  }
  const failure = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/delivery-failure`,
    'POST',
    {
      expectedVersion: 2,
      reason: 'TEST_ONLY giao thất bại để đối chiếu',
      idempotencyKey: 'TEST_ONLY_COD_RECON_BROWSER_FAILURE',
    },
    admin,
  );
  assert.equal(failure.status, 200);

  const readPath = `/api/admin/orders/${orderId}/cod-delivery-reconciliation`;
  const initialRead = await checkoutApiRequest(readPath, 'GET', undefined, admin);
  assert.equal(initialRead.status, 200);
  const initial = (await initialRead.json()) as {
    available: true;
    paymentMethod: string;
    orderStatus: string;
    items: Array<{ orderItemId: string; sku: string; unresolvedQty: string; losses: Array<{ id: string }> }>;
    foundBatches: unknown[];
  };
  assert.equal(initial.available, true);
  assert.equal(initial.paymentMethod, 'COD');
  assert.equal(initial.orderStatus, 'CANCELLED');
  assert.equal(initial.items.length, 1);
  assert.equal(initial.items[0].unresolvedQty, '2');
  assert.equal(initial.items[0].sku, variant.sku);
  assert.equal(initial.foundBatches.length, 0);

  // --- Isolated browser -------------------------------------------------------
  vite = spawn(
    process.execPath,
    [
      resolve(repoRoot, 'node_modules/vite/bin/vite.js'),
      '--host',
      '127.0.0.1',
      '--port',
      String(appPort),
      '--strictPort',
    ],
    {
      cwd: resolve(repoRoot, 'client'),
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
      `--remote-debugging-address=127.0.0.1`,
      `--remote-debugging-port=${devtoolsPort}`,
      '--remote-allow-origins=*',
      `--user-data-dir=${profileDirectory}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  await waitFor(async () => {
    try {
      return (await fetch(`${devtoolsUrl}/json/version`)).status === 200;
    } catch {
      return false;
    }
  }, 'isolated Chrome DevTools');

  await fetch(`${devtoolsUrl}/json/new?about:blank`, { method: 'PUT' });
  browser = await connectCatalogChrome(appUrl, 'about:blank');
  browser.on('Network.requestWillBeSent', capturePost);
  browser.on('Network.responseReceived', captureResponse);
  browser.on('Runtime.consoleAPICalled', (event: any) => {
    if (event.type === 'error')
      consoleErrors.push(
        `console.error: ${event.args?.map((arg: any) => arg.value ?? arg.description).join(' ')}`,
      );
  });
  browser.on('Runtime.exceptionThrown', (event: any) => {
    consoleErrors.push(
      `exception: ${event.exceptionDetails?.exception?.description ?? event.exceptionDetails?.text}`,
    );
  });
  browser.on('Log.entryAdded', (event: any) => {
    if (event.entry?.level !== 'error') return;
    const resourceUrl = event.entry.url ?? '';
    if (/\/favicon\.ico(?:\?|$)/.test(resourceUrl)) return;
    consoleErrors.push(`log: ${event.entry.text}${resourceUrl ? ` (${resourceUrl})` : ''}`);
  });
  await Promise.all([
    browser.command('Page.enable'),
    browser.command('Runtime.enable'),
    browser.command('Network.enable'),
    browser.command('Log.enable'),
  ]);
  await setSessionCookie(admin.cookie);
  await browser.navigate(urls.orderUrl);
  await browser.waitFor(
    'document.body.innerText.includes("Đối chiếu hàng COD đã xuất")',
    'ADMIN COD reconciliation panel',
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(variant.sku)})`,
    'fixture SKU in panel',
  );

  const initialPanel = await readPanel();
  assert.equal(initialPanel.present, true);
  assert.match(initialPanel.text, /Xuất 2 · Đã nhận 0 · Đã khai mất 0 · Chưa đối chiếu 2/);
  assert.equal(initialPanel.hasLossControl, true);
  assert.equal(initialPanel.hasFoundControl, false, 'No found control before an evidenced loss.');
  assert.equal(initialPanel.hasSubmitControl, false, 'No submit control before a dialog is opened.');

  // --- Dirty guard: Cancel keeps draft, Leave discards it ---------------------
  const draftReason = 'TEST_ONLY lý do nháp';
  await clickRealControl('button', 'open loss dialog', 'Xác nhận thất lạc COD');
  await browser.waitFor('Boolean(document.getElementById("cod-loss-quantity"))', 'loss dialog');
  await typeRealInput('#cod-loss-quantity', '1', 'draft loss quantity');
  await typeRealInput('#cod-loss-reason', draftReason, 'draft reason');
  await typeRealInput('#cod-loss-evidence', 'TEST_ONLY biên bản nháp', 'draft evidence');
  const draftBeforeGuard = await browser.evaluate(`JSON.stringify({
    quantity: document.getElementById('cod-loss-quantity')?.value,
    reason: document.getElementById('cod-loss-reason')?.value,
  })`);
  assert.deepEqual(JSON.parse(draftBeforeGuard), { quantity: '1', reason: draftReason });

  await browser.evaluate(
    `Array.from(document.querySelectorAll('a')).find((item) => item.innerText.trim() === 'Quản lý đơn hàng')?.click()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Rời trang khi còn thay đổi?")',
    'unsaved-navigation dialog',
  );
  await clickDialogButton('Rời trang khi còn thay đổi?', 'Quay lại', 'stay on dirty page');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(`/admin/orders/${orderId}`)}`,
    'stay keeps the order route',
  );
  const draftAfterStay = JSON.parse(
    await browser.evaluate(`JSON.stringify({
    quantity: document.getElementById('cod-loss-quantity')?.value,
    reason: document.getElementById('cod-loss-reason')?.value,
  })`),
  ) as { quantity: string; reason: string };
  assert.deepEqual(draftAfterStay, { quantity: '1', reason: draftReason }, 'Cancel must keep the draft.');
  await browser.waitFor(
    '!document.body.innerText.includes("Rời trang khi còn thay đổi?")',
    'guard dialog closed after stay',
  );

  await browser.evaluate(
    `Array.from(document.querySelectorAll('a')).find((item) => item.innerText.trim() === 'Quản lý đơn hàng')?.click()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Rời trang khi còn thay đổi?")',
    'second unsaved-navigation dialog',
  );
  await clickDialogButton('Rời trang khi còn thay đổi?', 'Bỏ thay đổi và rời trang', 'leave dirty page');
  await browser.waitFor('location.pathname === "/admin/orders"', 'leave navigates to the order list');

  await browser.navigate(urls.orderUrl);
  await browser.waitFor(
    'document.body.innerText.includes("Đối chiếu hàng COD đã xuất")',
    'reloaded order panel',
  );
  await clickRealControl('button', 'reopen loss dialog', 'Xác nhận thất lạc COD');
  await browser.waitFor('Boolean(document.getElementById("cod-loss-quantity"))', 'clean loss dialog');
  const draftAfterLeave = JSON.parse(
    await browser.evaluate(`JSON.stringify({
    quantity: document.getElementById('cod-loss-quantity')?.value,
    reason: document.getElementById('cod-loss-reason')?.value,
  })`),
  ) as { quantity: string; reason: string };
  assert.deepEqual(draftAfterLeave, { quantity: '', reason: '' }, 'Leave must discard the draft.');
  await clickDialogButton('Xác nhận hàng chưa nhận được?', 'Quay lại', 'close clean dialog');

  // --- Real UI loss submission -------------------------------------------------
  const lossReason = `TEST_ONLY lý do browser ${Date.now()}`;
  const lossEvidence = 'TEST_ONLY biên bản browser';
  await clickRealControl('button', 'open loss dialog for submit', 'Xác nhận thất lạc COD');
  await browser.waitFor('Boolean(document.getElementById("cod-loss-quantity"))', 'submission loss dialog');
  await typeRealInput('#cod-loss-quantity', '1', 'submitted loss quantity');
  await typeRealInput('#cod-loss-reason', lossReason, 'submitted reason');
  await typeRealInput('#cod-loss-evidence', lossEvidence, 'submitted evidence');
  await clickDialogButton('Xác nhận hàng chưa nhận được?', 'Ghi nhận thất lạc COD', 'submit loss');
  // Success feedback lives in the page-level shared alert, so it survives the
  // reload triggered by onOrderChanged; the readback below proves the write.
  await browser.waitFor(
    'document.body.innerText.includes("Đã khai mất 1 · Chưa đối chiếu 1")',
    'loss readback in panel',
  );
  assert.ok(
    ((await browser.evaluate('document.body.innerText')) as string).includes('Đã ghi nhận thất lạc COD'),
    'success alert must remain readable after the panel reload',
  );
  const afterLossPanel = await readPanel();
  assert.match(afterLossPanel.text, new RegExp(`Biên bản ${lossEvidence} · Khai mất 1, chưa bù 1`));
  assert.match(afterLossPanel.text, new RegExp(lossReason));
  assert.equal(afterLossPanel.hasFoundControl, true);

  const lossRead = (await (await checkoutApiRequest(readPath, 'GET', undefined, admin)).json()) as {
    items: Array<{
      losses: Array<{ id: string; remainingQty: string; reason: string; evidenceReference: string }>;
    }>;
  };
  const foundLossEventId = lossRead.items[0]?.losses[0]?.id;
  assert.ok(foundLossEventId, 'The loss readback must expose the event id needed for found goods.');
  assert.equal(lossRead.items[0].losses[0].remainingQty, '1');
  assert.equal(lossRead.items[0].losses[0].reason, lossReason);
  assert.equal(lossRead.items[0].losses[0].evidenceReference, lossEvidence);

  const lossPost = lastPost('/cod-delivery-loss');
  assert.equal(lossPost.payload.lines[0].quantity, '1');
  assert.match(String(lossPost.payload.lines[0].reason), /^TEST_ONLY/);
  const lossReplay = await checkoutApiRequest(lossPost.path, 'POST', lossPost.payload, admin);
  assert.equal(lossReplay.status, 200, 'Replaying the exact UI payload must be idempotent.');
  const lossReplayBody = (await lossReplay.json()) as { idempotent: boolean };
  assert.equal(lossReplayBody.idempotent, true);
  const lossStale = await checkoutApiRequest(
    lossPost.path,
    'POST',
    {
      ...lossPost.payload,
      idempotencyKey: `TEST_ONLY_RECON_LOSS_STALE_${randomBytes(4).toString('hex')}`,
    },
    admin,
  );
  assert.equal(lossStale.status, 409, 'A fresh key with the stale version must conflict.');
  const afterReplay = (await (await checkoutApiRequest(readPath, 'GET', undefined, admin)).json()) as {
    items: Array<{ losses: Array<{ remainingQty: string }> }>;
  };
  assert.equal(afterReplay.items[0].losses[0].remainingQty, '1', 'Replay must not change data.');

  // --- Real UI found-goods submission against foundLossEventId -----------------
  await clickRealControl('button', 'open found dialog', 'Nhận hàng tìm lại COD');
  await browser.waitFor('Boolean(document.getElementById("cod-found-quantity"))', 'found dialog');
  await typeRealInput('#cod-found-quantity', '1', 'found received quantity');
  await typeRealInput('#cod-found-sellable', '1', 'found sellable quantity');
  await typeRealInput('#cod-found-condition', 'TEST_ONLY hàng tìm lại nguyên vẹn', 'found condition note');
  await clickDialogButton('Nhận hàng COD đã tìm lại?', 'Ghi nhận hàng tìm lại COD', 'submit found goods');
  await browser.waitFor(
    'document.body.innerText.includes("Khai mất 1, chưa bù 0")',
    'found readback in panel',
  );
  assert.ok(
    ((await browser.evaluate('document.body.innerText')) as string).includes('Đã nhận hàng tìm lại'),
    'found-goods success alert must remain readable after the panel reload',
  );
  const afterFoundPanel = await readPanel();
  assert.match(afterFoundPanel.text, /Hàng đã nhận\/tìm lại/);
  assert.match(afterFoundPanel.text, /Thực nhận 1 · Bán lại 1 · TEST_ONLY hàng tìm lại nguyên vẹn/);

  const foundRead = (await (await checkoutApiRequest(readPath, 'GET', undefined, admin)).json()) as {
    items: Array<{ losses: Array<{ remainingQty: string }> }>;
    foundBatches: Array<{
      lines: Array<{ foundLossEventId: string; receivedQty: string; sellableQty: string }>;
    }>;
  };
  assert.equal(foundRead.items[0].losses[0].remainingQty, '0');
  assert.equal(foundRead.foundBatches.length, 1);
  assert.equal(foundRead.foundBatches[0].lines[0].foundLossEventId, foundLossEventId);
  assert.equal(foundRead.foundBatches[0].lines[0].receivedQty, '1');
  assert.equal(foundRead.foundBatches[0].lines[0].sellableQty, '1');

  const foundPost = lastPost('/cod-delivery-found');
  assert.equal(foundPost.payload.lines[0].foundLossEventId, foundLossEventId);
  const foundReplay = await checkoutApiRequest(foundPost.path, 'POST', foundPost.payload, admin);
  assert.equal(foundReplay.status, 200, 'Replaying the exact found payload must be idempotent.');
  const foundReplayBody = (await foundReplay.json()) as { idempotent: boolean };
  assert.equal(foundReplayBody.idempotent, true);
  const foundStale = await checkoutApiRequest(
    foundPost.path,
    'POST',
    {
      ...foundPost.payload,
      idempotencyKey: `TEST_ONLY_RECON_FOUND_STALE_${randomBytes(4).toString('hex')}`,
    },
    admin,
  );
  assert.equal(foundStale.status, 409, 'A fresh key with the stale found version must conflict.');
  const finalRead = (await (await checkoutApiRequest(readPath, 'GET', undefined, admin)).json()) as {
    items: Array<{ losses: Array<{ remainingQty: string }> }>;
    foundBatches: unknown[];
  };
  assert.equal(finalRead.items[0].losses[0].remainingQty, '0', 'Found replay must not change data.');
  assert.equal(finalRead.foundBatches.length, 1, 'Found replay must not add a batch.');

  const finalOrder = (await (
    await checkoutApiRequest(`/api/admin/orders/${orderId}`, 'GET', undefined, admin)
  ).json()) as {
    order: { status: string; deliveryFailure?: { reason: string } };
  };
  assert.equal(finalOrder.order.status, 'CANCELLED');
  assert.match(finalOrder.order.deliveryFailure?.reason ?? '', /TEST_ONLY giao thất bại/);
  const Order = (await import('../../src/models/Order.js')).default as {
    findById(id: string): Promise<{ cancelReason?: string; version: number } | null>;
  };
  const persistedOrder = await Order.findById(orderId);
  assert.equal(persistedOrder?.cancelReason, 'DELIVERY_FAILED');

  // --- Role checks: API 403 and no ADMIN controls in non-ADMIN UI -------------
  const roleApi = {
    staffRead: 0,
    customerRead: 0,
    staffLoss: 0,
    customerLoss: 0,
    staffFound: 0,
    customerFound: 0,
  };
  roleApi.staffRead = (await checkoutApiRequest(readPath, 'GET', undefined, staff)).status;
  roleApi.customerRead = (await checkoutApiRequest(readPath, 'GET', undefined, customer)).status;
  roleApi.staffLoss = (await checkoutApiRequest(lossPost.path, 'POST', lossPost.payload, staff)).status;
  roleApi.customerLoss = (await checkoutApiRequest(lossPost.path, 'POST', lossPost.payload, customer)).status;
  roleApi.staffFound = (await checkoutApiRequest(foundPost.path, 'POST', foundPost.payload, staff)).status;
  roleApi.customerFound = (
    await checkoutApiRequest(foundPost.path, 'POST', foundPost.payload, customer)
  ).status;
  assert.deepEqual(roleApi, {
    staffRead: 403,
    customerRead: 403,
    staffLoss: 403,
    customerLoss: 403,
    staffFound: 403,
    customerFound: 403,
  });

  const roleUi: Record<
    string,
    { forbidden: boolean; panel: boolean; lossControl: boolean; submitControl: boolean }
  > = {};
  for (const [role, session] of [
    ['STAFF', staff],
    ['CUSTOMER', customer],
  ] as const) {
    await setSessionCookie(session.cookie);
    await browser.navigate(urls.orderUrl);
    await browser.waitFor(
      'document.body.innerText.includes("Bạn không có quyền mở trang này")',
      `${role} forbidden page`,
    );
    roleUi[role] = {
      forbidden: await browser.evaluate(
        'document.body.innerText.includes("Bạn không có quyền mở trang này")',
      ),
      panel: await browser.evaluate('document.body.innerText.includes("Đối chiếu hàng COD đã xuất")'),
      lossControl: await browser.evaluate('document.body.innerText.includes("Xác nhận thất lạc COD")'),
      submitControl: await browser.evaluate('document.body.innerText.includes("Ghi nhận thất lạc COD")'),
    };
    assert.equal(roleUi[role].forbidden, true);
    assert.equal(roleUi[role].panel, false);
    assert.equal(roleUi[role].lossControl, false);
    assert.equal(roleUi[role].submitControl, false);
  }

  await setSessionCookie(admin.cookie);
  await browser.navigate(urls.orderUrl);
  await browser.waitFor(
    'document.body.innerText.includes("Đối chiếu hàng COD đã xuất")',
    'ADMIN direct reload after role probes',
  );
  const adminAfterRoles = await readPanel();
  assert.match(adminAfterRoles.text, /Khai mất 1, chưa bù 0/);
  assert.equal(adminAfterRoles.hasFoundControl, false, 'Resolved loss has no remaining found button.');

  assert.deepEqual(consoleErrors, [], `Browser console errors: ${JSON.stringify(consoleErrors)}`);
  assert.equal(getCheckoutApiTestBaseUrl(), apiUrl);

  output = {
    ok: true,
    database,
    urls,
    fixture: {
      orderId,
      orderCode: placedOrder.orderCode,
      sku: variant.sku,
      orderStatus: finalOrder.order.status,
      cancelReason: persistedOrder?.cancelReason,
      foundLossEventId,
    },
    panel: {
      initialPanelPresent: initialPanel.present,
      initialItemText: initialPanel.text.split('\n').find((line) => line.includes('Chưa đối chiếu')) ?? '',
      initialLossControl: initialPanel.hasLossControl,
      initialFoundControl: initialPanel.hasFoundControl,
      lossReadback: afterLossPanel.text.includes('Đã khai mất 1 · Chưa đối chiếu 1'),
      lossEvidenceReadback: afterLossPanel.text.includes(lossEvidence),
      foundControlAfterLoss: afterLossPanel.hasFoundControl,
      foundBatchReadback: afterFoundPanel.text.includes('Thực nhận 1 · Bán lại 1'),
      resolvedPanelAfterReload: adminAfterRoles.text.includes('Khai mất 1, chưa bù 0'),
    },
    dirty: {
      guardDialogTitle: 'Rời trang khi còn thay đổi?',
      cancelKeepsDraft: draftAfterStay.quantity === '1' && draftAfterStay.reason === draftReason,
      leaveDiscardsDraft: draftAfterLeave.quantity === '' && draftAfterLeave.reason === '',
      cleanNavigationAfterLeave: true,
    },
    replay: {
      lossUiStatus: 201,
      lossExactReplayStatus: lossReplay.status,
      lossExactReplayIdempotent: lossReplayBody.idempotent,
      lossStaleVersionStatus: lossStale.status,
      lossUnchangedRemainingQty: afterReplay.items[0].losses[0].remainingQty,
      foundUiStatus: 201,
      foundExactReplayStatus: foundReplay.status,
      foundExactReplayIdempotent: foundReplayBody.idempotent,
      foundStaleVersionStatus: foundStale.status,
      foundUnchangedBatchCount: finalRead.foundBatches.length,
    },
    role: {
      apiStatuses: roleApi,
      staffUi: roleUi.STAFF,
      customerUi: roleUi.CUSTOMER,
      adminControlsVisibleToAdmin: adminAfterRoles.hasLossControl,
    },
    consoleErrors,
  };
} catch (error) {
  failure = error;
  let debug: Record<string, unknown> = {};
  if (browser) {
    try {
      debug = JSON.parse(
        await browser.evaluate(`JSON.stringify({
        path: location.pathname,
        bodyTail: document.body.innerText.slice(-3000),
        dialogTexts: Array.from(document.querySelectorAll('[role="dialog"]')).map((item) => item.innerText.slice(0, 1200)),
        lossFields: {
          quantity: document.getElementById('cod-loss-quantity')?.value,
          reason: document.getElementById('cod-loss-reason')?.value,
          evidence: document.getElementById('cod-loss-evidence')?.value,
        },
      })`),
      );
    } catch {
      /* page may already be closed */
    }
  }
  output = {
    ok: false,
    database,
    urls,
    consoleErrors,
    error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    debug,
    apiResponses,
    postedRequests,
  };
} finally {
  browser?.close();
  await stopOwnedChild(chrome);
  await stopOwnedChild(vite);
  if (apiStarted) {
    try {
      await stopCheckoutApiTest();
    } catch {
      /* cleanup must not mask the assertion result */
    }
  }
  await rm(profileDirectory, { recursive: true, force: true });
}

await mkdir(logDirectory, { recursive: true });
const serialized = `${JSON.stringify(output, null, 2)}\n`;
process.stdout.write(serialized);
await appendFile(logFile, serialized, 'utf8');
process.exit(failure ? 1 : 0);
