import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Guarded Feature 012 browser smoke for the shared unsaved-navigation guard.
// Runs only on a fresh disposable webselling_auth_inventory_*_test database,
// with its own Vite/Chrome ports and profile. It never touches furniture_dev.
if (process.env.NODE_ENV !== 'test' || !process.env.AUTH_TEST_DATABASE?.endsWith('_test')) {
  throw new Error('Feature 012 guard smoke requires guarded NODE_ENV=test and a _test database.');
}

async function reservePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return port;
}

const appPort = await reservePort();
const apiPort = await reservePort();
const devtoolsPort = await reservePort();
const appUrl = `http://127.0.0.1:${appPort}`;
const apiUrl = `http://127.0.0.1:${apiPort}`;
const devtoolsUrl = `http://127.0.0.1:${devtoolsPort}`;
const chromeExecutable =
  process.env.CHROME_EXECUTABLE || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profileDirectory = await mkdtemp(join(tmpdir(), 'webselling-feature012-guard-'));

process.env.CLIENT_ORIGIN = appUrl;
process.env.CHROME_DEVTOOLS_URL = devtoolsUrl;
process.env.FEATURE_012_BROWSER_TEST_PORT = String(apiPort);
process.env.FEATURE_012_COST_STOCK_TEST = 'YES';

const helpers = await import('../helpers/inventory-api.js');
const {
  createInventoryUser,
  createInventoryVariant,
  inventoryApiRequest,
  loginInventoryUser,
  startInventoryApiTest,
  stopInventoryApiTest,
} = helpers;
const { connectCatalogChrome } = (await import('./catalog-browser-cdp.mjs')) as {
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

let apiStarted = false;
let vite: ChildProcess | undefined;
let chrome: ChildProcess | undefined;
let browser: Awaited<ReturnType<typeof connectCatalogChrome>> | undefined;
const dialogs: Array<{ type?: string; message?: string }> = [];
let loadCount = 0;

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

async function clickRealControl(
  selector: string,
  label: string,
  text?: string,
  rowSku?: string,
): Promise<void> {
  const point = JSON.parse(
    await browser!.evaluate(`JSON.stringify((() => {
    const scope = ${rowSku ? `Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(rowSku)}))` : 'document'};
    const candidates = Array.from(scope.querySelectorAll(${JSON.stringify(selector)}));
    const element = candidates.find((item) => !item.disabled && (!${JSON.stringify(text ?? null)} || item.innerText.trim() === ${JSON.stringify(text)}));
    if (!element) return null;
    element.scrollIntoView({ block: 'center' });
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })())`),
  ) as { x: number; y: number } | null;
  assert.ok(point, `A real mouse target is required for ${label}.`);
  await browser!.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
  await browser!.command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
}

async function typeRealInput(selector: string, text: string, label: string): Promise<void> {
  await browser!.evaluate(`document.querySelector(${JSON.stringify(selector)})?.focus()`);
  await browser!.command('Input.insertText', { text });
  await browser!.waitFor(
    `document.querySelector(${JSON.stringify(selector)})?.value === ${JSON.stringify(text)}`,
    label,
  );
}

async function waitForDialog(index: number, label: string) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (dialogs.length >= index) return dialogs[index - 1];
    await delay(100);
  }
  throw new Error(`Chrome did not open the expected native beforeunload dialog (${label}).`);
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

try {
  assert.ok(existsSync(chromeExecutable), 'Chrome executable is required for the native dialog smoke.');
  const repoRoot = resolve(process.cwd(), '..');
  await startInventoryApiTest();
  apiStarted = true;
  const modelImports = await Promise.all([
    import('../../src/models/InventoryCostBalance.js'),
    import('../../src/models/InventoryCostEvent.js'),
    import('../../src/models/CostValuationDeclaration.js'),
  ]);
  await Promise.all(modelImports.map((module) => (module.default as { init(): Promise<unknown> }).init()));
  const admin = await createInventoryUser('ADMIN');
  const session = await loginInventoryUser(admin.email);
  const draftVariant = await createInventoryVariant({ sku: 'GUARD-FEATURE012-DRAFT', priceVnd: '1000000' });
  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: draftVariant.id, quantity: '4', countSource: 'Kiểm thử guard _test' }],
    },
    session,
  );
  assert.equal(opening.status, 201);
  const openingBody = (await opening.json()) as { voucher: { id: string } };
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${openingBody.voucher.id}/post`,
        'POST',
        {},
        session,
      )
    ).status,
    200,
  );

  // A KNOWN/ESTIMATED zero-stock balance: ESTIMATED provenance must survive exhaustion.
  const zeroVariant = await createInventoryVariant({ sku: 'GUARD-FEATURE012-ZERO', priceVnd: '1000000' });
  const InventoryBalance = (await import('../../src/models/InventoryBalance.js')).default;
  const InventoryCostBalance = (await import('../../src/models/InventoryCostBalance.js')).default;
  await InventoryBalance.updateOne(
    { variantId: zeroVariant.id },
    { $set: { onHand: 0n, reserved: 0n, openingStatus: 'OPENING_RECORDED' } },
    { upsert: true },
  );
  await InventoryCostBalance.updateOne(
    { variantId: zeroVariant.id },
    {
      $setOnInsert: {
        variantId: zeroVariant.id,
        onHandQuantitySnapshot: 0n,
        costState: 'KNOWN',
        onHandCostVnd: 0n,
        costSource: 'ESTIMATED',
        version: 1,
      },
    },
    { upsert: true },
  );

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

  const target = `${appUrl}/admin/inventory/costs`;
  await fetch(`${devtoolsUrl}/json/new?about:blank`, { method: 'PUT' });
  browser = await connectCatalogChrome(appUrl, 'about:blank');
  // Register before any reload/navigation that can trigger a native dialog.
  browser.on('Page.javascriptDialogOpening', (event) => {
    dialogs.push({ type: event.type, message: event.message });
  });
  browser.on('Page.loadEventFired', () => {
    loadCount += 1;
  });
  await Promise.all([
    browser.command('Page.enable'),
    browser.command('Runtime.enable'),
    browser.command('Network.enable'),
  ]);
  await setSessionCookie(session.cookie);
  await browser.navigate(target);
  await browser.waitFor('document.body.innerText.includes("Giá vốn tồn kho")', 'ADMIN cost page');
  await browser.waitFor('document.body.innerText.includes("GUARD-FEATURE012-ZERO")', 'zero-stock variant');
  const zeroRow = JSON.parse(
    await browser.evaluate(`JSON.stringify((() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes('GUARD-FEATURE012-ZERO'));
    return { text: row?.innerText ?? '', hasDeclare: Boolean(row?.querySelector('button')) };
  })())`),
  ) as { text: string; hasDeclare: boolean };
  assert.match(zeroRow.text, /Tồn: 0/);
  assert.match(zeroRow.text, /Nguồn giá: Ước tính/);
  assert.equal(
    zeroRow.hasDeclare,
    false,
    'A KNOWN/ESTIMATED balance must not expose the grounded declaration form.',
  );

  const illegal = await inventoryApiRequest(
    '/api/admin/inventory/cost-valuations',
    'POST',
    {
      variantId: zeroVariant.id,
      expectedOnHand: '1',
      expectedReserved: '0',
      expectedVersion: 1,
      totalCostVnd: '99000',
      reason: 'Không được đổi nguồn giá',
      sourceNote: 'probe',
      costSource: 'GROUNDED',
      confirmIncludesPricedReceipts: true,
      idempotencyKey: `illegal-source-${Date.now()}`,
    },
    session,
  );
  assert.ok(
    [400, 409].includes(illegal.status),
    `Illegal provenance change must be rejected: ${illegal.status}`,
  );
  const afterIllegal = await inventoryApiRequest(
    `/api/admin/inventory/cost-balances?q=GUARD-FEATURE012-ZERO`,
    'GET',
    undefined,
    session,
  );
  assert.equal(afterIllegal.status, 200);
  const zeroAfter = (
    (await afterIllegal.json()) as {
      items: Array<{ costState: string; costSource: string; onHandCostVnd: string }>;
    }
  ).items[0];
  assert.deepEqual(
    { state: zeroAfter.costState, source: zeroAfter.costSource, cost: zeroAfter.onHandCostVnd },
    { state: 'KNOWN', source: 'ESTIMATED', cost: '0' },
    'Rejected provenance change must leave the ESTIMATED balance untouched.',
  );

  // Real user action: click the declaration control on the INCOMPLETE draft row,
  // then type into the amount field.
  await clickRealControl('button', 'Khai báo giá vốn', 'Khai báo giá vốn', 'GUARD-FEATURE012-DRAFT');
  await browser.waitFor('Boolean(document.getElementById("cost-total"))', 'declaration form');
  await typeRealInput('#cost-total', '400000', 'real amount draft');
  assert.equal(
    await browser.evaluate(`document.body.innerText.includes("Rời trang khi còn thay đổi?")`),
    false,
  );

  // Internal navigation guard stays on the form before native reload is exercised.
  await browser.evaluate(
    `Array.from(document.querySelectorAll('a')).find((item) => item.innerText.trim() === 'Báo cáo kinh doanh')?.click()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Rời trang khi còn thay đổi?")',
    'internal navigation dialog',
  );
  await browser.clickText('button', 'Quay lại');
  await browser.waitFor(
    `location.pathname === '/admin/inventory/costs' && document.getElementById('cost-total')?.value === '400000'`,
    'stay keeps the draft',
  );

  await browser.setField('Lý do khai báo', 'Đối chiếu phiếu nhập');
  await browser.setField('Nguồn chứng từ', 'Chứng từ kho');
  await browser.evaluate(`(() => {
    const checkbox = document.querySelector('input[type="checkbox"]');
    if (!checkbox) throw new Error('Confirmation checkbox missing');
    if (!checkbox.checked) checkbox.click();
  })()`);
  const submitState = JSON.parse(
    await browser.evaluate(`JSON.stringify({
    total: document.getElementById('cost-total')?.value,
    reason: document.getElementById('cost-reason')?.value,
    source: document.getElementById('cost-source')?.value,
    confirmed: document.querySelector('input[type="checkbox"]')?.checked,
  })`),
  ) as Record<string, unknown>;
  assert.deepEqual(
    submitState,
    {
      total: '400000',
      reason: 'Đối chiếu phiếu nhập',
      source: 'Chứng từ kho',
      confirmed: true,
    },
    'Submit must be enabled only after a complete confirmed draft.',
  );
  const buttons = JSON.parse(
    await browser.evaluate(
      `JSON.stringify(Array.from(document.querySelectorAll('button[type="submit"]')).map((item) => ({ text: item.innerText.trim(), disabled: item.disabled })))`,
    ),
  ) as Array<{ text: string; disabled: boolean }>;
  assert.ok(
    buttons.some((item) => !item.disabled && item.text === 'Ghi nhận giá vốn'),
    `Submit state: ${JSON.stringify(buttons)}`,
  );
  await browser.waitFor(
    `Array.from(document.querySelectorAll('button[type="submit"]')).some((item) => !item.disabled && item.innerText.trim() === 'Ghi nhận giá vốn')`,
    'submit enabled after confirmation',
  );

  // Native beforeunload: Cancel preserves the draft, Leave discards it.
  await clickRealControl('#cost-total', 'fresh user activation before reload');
  const cancelIndex = dialogs.length + 1;
  await browser.command('Page.reload');
  const cancelDialog = await waitForDialog(cancelIndex, 'cancel reload');
  assert.equal(cancelDialog.type, 'beforeunload', 'Chrome must expose the native beforeunload dialog.');
  await browser.command('Page.handleJavaScriptDialog', { accept: false });
  await browser.waitFor(
    `location.pathname === '/admin/inventory/costs' && document.getElementById('cost-total')?.value === '400000'`,
    'Cancel keeps route and draft',
  );

  const acceptIndex = dialogs.length + 1;
  const loadsBeforeAccept = loadCount;
  await browser.command('Page.reload');
  const acceptDialog = await waitForDialog(acceptIndex, 'accept reload');
  assert.equal(acceptDialog.type, 'beforeunload');
  await browser.command('Page.handleJavaScriptDialog', { accept: true });
  await waitFor(() => Promise.resolve(loadCount > loadsBeforeAccept), 'accepted reload load event');
  await browser.waitFor(
    `location.pathname === '/admin/inventory/costs' && !document.getElementById('cost-total')`,
    'Leave discards the draft',
  );

  const cleanDialogCount = dialogs.length;
  const loadsBeforeClean = loadCount;
  await browser.command('Page.reload');
  await waitFor(() => Promise.resolve(loadCount > loadsBeforeClean), 'clean reload load event');
  assert.equal(dialogs.length, cleanDialogCount, 'Clean reload must not open a beforeunload dialog.');

  // Submit success resets dirty state; a following reload must not warn falsely.
  await clickRealControl('button', 'Khai báo giá vốn', 'Khai báo giá vốn', 'GUARD-FEATURE012-DRAFT');
  await browser.waitFor('Boolean(document.getElementById("cost-total"))', 'second declaration form');
  await typeRealInput('#cost-total', '400000', 'amount before submit');
  await browser.setField('Lý do khai báo', 'Đối chiếu phiếu nhập');
  await browser.setField('Nguồn chứng từ', 'Chứng từ kho');
  await browser.evaluate(`(() => {
    const checkbox = document.querySelector('input[type="checkbox"]');
    if (!checkbox) throw new Error('Confirmation checkbox missing');
    if (!checkbox.checked) checkbox.click();
  })()`);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('button[type="submit"]')).some((item) => !item.disabled && item.innerText.trim() === 'Ghi nhận giá vốn')`,
    'submit ready',
  );
  await clickRealControl('button[type="submit"]', 'submit declaration', 'Ghi nhận giá vốn');
  await browser.waitFor(
    'document.body.innerText.includes("Đã khai báo giá vốn toàn bộ tồn")',
    'successful declaration',
  );
  await browser.waitFor('!document.getElementById("cost-total")', 'form closed after submit');
  const afterSubmitDialogCount = dialogs.length;
  const loadsAfterSubmit = loadCount;
  await browser.command('Page.reload');
  await waitFor(() => Promise.resolve(loadCount > loadsAfterSubmit), 'reload after successful submit');
  assert.equal(
    dialogs.length,
    afterSubmitDialogCount,
    'Successful submit must reset dirty state; no false beforeunload.',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Đã khai báo giá vốn toàn bộ tồn") === false || document.body.innerText.includes("Giá vốn tồn kho")',
    'post-submit reload stable',
  );

  // Full clean journey across the report route: direct query load, Back to cost,
  // Forward restores the report query. No dirty draft may open a guard dialog.
  const beforeJourney = dialogs.length;
  await browser.navigate(`${appUrl}/admin/reports/business?from=2026-11-01&to=2026-11-28&page=2`);
  await browser.waitFor(
    'location.pathname === "/admin/reports/business" && document.body.innerText.includes("Báo cáo kinh doanh")',
    'report route with query',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor('location.pathname === "/admin/inventory/costs"', 'Back to cost page');
  await browser.evaluate('history.forward()');
  await browser.waitFor('location.pathname === "/admin/reports/business"', 'Forward to report route');
  const restoredReportUrl = (await browser.evaluate('location.href')) as string;
  assert.ok(
    restoredReportUrl.includes('from=2026-11-01') &&
      !restoredReportUrl.includes('scope=') &&
      restoredReportUrl.includes('missingPage=1'),
    `Forward must restore and clamp the report query, got ${restoredReportUrl}`,
  );
  assert.equal(
    dialogs.length,
    beforeJourney,
    'Clean Back/Forward across the report journey must not open a guard dialog.',
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        database: process.env.AUTH_TEST_DATABASE,
        appUrl,
        apiUrl,
        devtoolsUrl,
        nativeDialogs: dialogs,
        zeroStockEstimatedLabel: zeroRow.text.includes('Nguồn giá: Ước tính'),
        illegalSourceStatus: illegal.status,
        cancelKeepsDraft: true,
        leaveDiscardsDraft: true,
        cleanReloadNoDialog: true,
        submitResetsDirty: true,
        reportBackForwardRestoresClampedQuery: true,
        restoredReportUrl,
      },
      null,
      2,
    ),
  );
} finally {
  browser?.close();
  await stopOwnedChild(chrome);
  await stopOwnedChild(vite);
  if (apiStarted) await stopInventoryApiTest();
  await rm(profileDirectory, { recursive: true, force: true });
}
