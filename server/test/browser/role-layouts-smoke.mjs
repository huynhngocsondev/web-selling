import assert from 'node:assert/strict';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.AUTH_APP_URL || 'http://localhost:5174';
const apiUrl = process.env.AUTH_API_URL || 'http://localhost:3001';
const scenario =
  process.env.ROLE_LAYOUT_SCENARIO || process.argv[2]?.replace(/^--scenario=/, '') || 'storefront';
const browser = await connectCatalogChrome(applicationUrl);
const apiResponses = [];
const networkFailures = [];
const networkRequests = new Map();
const networkMethods = new Map();
let liveApiResponses = [];
const browserExceptions = [];

browser.on('Runtime.exceptionThrown', (event) => {
  const detail = event.exceptionDetails?.exception?.description || event.exceptionDetails?.text;
  if (detail) browserExceptions.push(detail);
});

async function assertLiveCatalogFixtures() {
  const [categoriesResponse, productsResponse] = await Promise.all([
    fetch(`${apiUrl}/api/catalog/categories`),
    fetch(`${apiUrl}/api/catalog/products`),
  ]);
  assert.equal(categoriesResponse.status, 200, 'Live category API must return HTTP 200.');
  assert.equal(productsResponse.status, 200, 'Live product API must return HTTP 200.');
  const [categories, products] = await Promise.all([categoriesResponse.json(), productsResponse.json()]);
  assert.ok(
    JSON.stringify(categories).includes('Phòng khách'),
    'Dedicated test category fixture must come from the live API.',
  );
  assert.ok(
    JSON.stringify(products).includes('Sofa kiểm thử Milano'),
    'Dedicated test product fixture must come from the live API.',
  );
  return [
    { path: '/api/catalog/categories', status: categoriesResponse.status },
    { path: '/api/catalog/products', status: productsResponse.status },
  ];
}

browser.on('Network.responseReceived', (event) => {
  const url = new URL(event.response.url);
  if (url.pathname.startsWith('/api/')) {
    apiResponses.push({
      path: url.pathname,
      status: event.response.status,
      method: networkMethods.get(event.requestId),
    });
  }
});
browser.on('Network.requestWillBeSent', (event) => {
  networkRequests.set(event.requestId, event.request.url);
  networkMethods.set(event.requestId, event.request.method);
});
browser.on('Network.loadingFailed', (event) => {
  networkFailures.push({
    requestId: event.requestId,
    url: networkRequests.get(event.requestId),
    errorText: event.errorText,
    blockedReason: event.blockedReason,
  });
});

async function assertCatalogApiWasLive() {
  assert.ok(
    apiResponses.some((item) => item.path === '/api/catalog/categories' && item.status === 200),
    `Expected live categories API response; got ${JSON.stringify(apiResponses)}`,
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/catalog/products' && item.status === 200),
    `Expected live products API response; got ${JSON.stringify(apiResponses)}`,
  );
}

async function waitForPage(expression, label) {
  try {
    await browser.waitFor(expression, label);
  } catch (error) {
    const pageState = await browser.evaluate(`JSON.stringify({
      url: location.href,
      title: document.title,
      headings: Array.from(document.querySelectorAll('h1,h2')).slice(0, 8).map((node) => node.innerText.trim()),
      rootText: document.querySelector('#root')?.innerText.slice(0, 300) ?? '',
      exceptions: ${JSON.stringify(browserExceptions.slice(-5))},
      networkFailures: ${JSON.stringify(networkFailures.slice(-10))}
    })`);
    throw new Error(`${error instanceof Error ? error.message : String(error)}; page state ${pageState}`, {
      cause: error,
    });
  }
}

async function tabUntil(expression, label, maxTabs = 12) {
  for (let index = 0; index < maxTabs; index += 1) {
    if (await browser.evaluate(expression)) return;
    await browser.pressKey('Tab', 'Tab', 9);
  }
  throw new Error(`Keyboard Tab did not reach ${label}.`);
}

async function waitForApiResponse(path, status, previousCount, method) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (
      apiResponses.filter(
        (item) => item.path === path && item.status === status && (!method || item.method === method),
      ).length > previousCount
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for another live API response ${path} HTTP ${status}.`);
}

async function runStorefrontScenario() {
  liveApiResponses = await assertLiveCatalogFixtures();
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/`);
  await waitForPage(
    'document.querySelector("h1")?.innerText === "Tìm món đồ hợp với không gian sống"',
    'public storefront home',
  );
  await browser.navigate(`${applicationUrl}/__unknown-guest-route`);
  await waitForPage(
    'location.pathname === "/__unknown-guest-route" && document.querySelector("#not-found-heading")?.innerText === "Không tìm thấy trang bạn cần"',
    'guest unknown route Storefront not-found',
  );
  await browser.navigate(`${applicationUrl}/`);
  await waitForPage(
    'document.querySelector("h1")?.innerText === "Tìm món đồ hợp với không gian sống"',
    'guest returns to the Storefront after not-found',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Sofa kiểm thử Milano")',
    'real catalog fixture product',
  );
  await browser.waitFor('document.body.innerText.includes("Phòng khách")', 'real catalog fixture category');
  const desktop = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(desktop.viewport, 1280);
  assert.ok(desktop.document <= desktop.viewport, `Desktop storefront overflow: ${JSON.stringify(desktop)}`);
  await assertCatalogApiWasLive();
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Sản phẩm giả") || document.body.innerText.includes("Doanh thu hôm nay")',
    ),
    false,
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a,button")).some(node => /giỏ hàng|checkout|thanh toán/i.test(node.innerText))',
    ),
    false,
    'Storefront must not expose an unimplemented cart or checkout action.',
  );

  await browser.evaluate(`(() => {
    const link = Array.from(document.querySelectorAll('a')).find((item) => new URL(item.href).pathname === '/products/sofa-kiem-thu-milano');
    if (!link) throw new Error('Fixture product detail link is missing.');
    link.click();
  })()`);
  await browser.waitFor(
    'location.pathname === "/products/sofa-kiem-thu-milano" && document.querySelector("h1")?.innerText === "Sofa kiểm thử Milano"',
    'product detail route',
  );
  await browser.command('Page.reload', { ignoreCache: true });
  await browser.waitFor(
    'location.pathname === "/products/sofa-kiem-thu-milano" && document.querySelector("h1")?.innerText === "Sofa kiểm thử Milano"',
    'direct product detail reload',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'location.pathname === "/" && document.querySelector("h1")?.innerText === "Tìm món đồ hợp với không gian sống"',
    'browser Back to storefront home',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'location.pathname === "/products/sofa-kiem-thu-milano"',
    'browser Forward to product detail',
  );

  await browser.navigate(`${applicationUrl}/products`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText.includes("Tìm món đồ")',
    'public product list route',
  );
  await browser.setField('Tìm theo tên, mã sản phẩm hoặc SKU', 'Sofa kiểm thử');
  await browser.evaluate(`(() => {
    const input = Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === 'Tìm theo tên, mã sản phẩm hoặc SKU')?.control;
    if (!input?.form) throw new Error('Shared storefront search field is not connected to a form.');
    input.form.requestSubmit();
  })()`);
  await browser.waitFor(
    'new URL(location.href).searchParams.get("q") === "Sofa kiểm thử"',
    'search query URL state',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Sofa kiểm thử Milano")',
    'search results from the public API',
  );
  await browser.setViewport(360);
  const mobile = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(mobile.viewport, 360);
  assert.ok(mobile.document <= mobile.viewport, `Mobile storefront overflow: ${JSON.stringify(mobile)}`);

  assert.equal(
    await browser.evaluate('document.querySelector("#storefront-search")?.value'),
    'Sofa kiểm thử',
  );
  await browser.evaluate('document.querySelector("#storefront-search")?.focus()');
  await tabUntil(
    'document.activeElement.getAttribute("aria-label") === "Mở menu cửa hàng"',
    'Storefront menu trigger',
  );
  assert.equal(
    await browser.evaluate('document.activeElement.matches(":focus-visible")'),
    true,
    'Storefront menu trigger must show keyboard focus.',
  );
  assert.equal(await browser.evaluate('document.activeElement.getAttribute("aria-expanded")'), 'false');
  await browser.evaluate(`(() => {
    const trigger = document.querySelector('button[aria-label="Mở menu cửa hàng"]');
    trigger.dataset.keyboardClicks = '0';
    trigger.dataset.keyboardEvents = '';
    trigger.addEventListener('keydown', (event) => { trigger.dataset.keyboardEvents += ":down:" + event.key + ":trusted:" + event.isTrusted; });
    trigger.addEventListener('keyup', (event) => { trigger.dataset.keyboardEvents += ":up:" + event.key + ":trusted:" + event.isTrusted; });
    trigger.addEventListener('click', () => { trigger.dataset.keyboardClicks = String(Number(trigger.dataset.keyboardClicks) + 1); });
  })()`);
  await browser.pressKey('Enter', 'Enter', 13);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const enterState = JSON.parse(
    await browser.evaluate(`JSON.stringify({
    dialogCount: document.querySelectorAll('[role="dialog"]').length,
    triggerExpanded: document.querySelector('button[aria-label="Mở menu cửa hàng"]')?.getAttribute('aria-expanded'),
    clickCount: document.querySelector('button[aria-label="Mở menu cửa hàng"]')?.dataset.keyboardClicks,
    keyboardEvents: document.querySelector('button[aria-label="Mở menu cửa hàng"]')?.dataset.keyboardEvents,
    activeTag: document.activeElement?.tagName,
    activeName: document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim().slice(0, 60)
  })`),
  );
  if (enterState.dialogCount === 0)
    throw new Error(`Enter did not open the Storefront drawer: ${JSON.stringify(enterState)}`);
  await browser.waitFor(
    'Boolean(document.querySelector("[role=dialog]"))',
    'Storefront mobile drawer opened by keyboard',
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelector('button[aria-label="Mở menu cửa hàng"]')?.getAttribute('aria-expanded')`,
    ),
    'true',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("[role=dialog] [aria-current=page]")?.textContent.trim()'),
    'Tất cả sản phẩm',
  );
  await browser.waitFor(
    'Boolean(document.querySelector("[role=dialog]")?.contains(document.activeElement))',
    'initial modal focus',
  );
  for (let index = 0; index < 8; index += 1) {
    await browser.pressKey('Tab', 'Tab', 9);
    if (
      !(await browser.evaluate(
        'Boolean(document.querySelector("[role=dialog]")?.contains(document.activeElement))',
      ))
    ) {
      throw new Error('Storefront modal drawer allowed keyboard focus to escape.');
    }
  }
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'Storefront drawer Escape close');
  await browser.waitFor(
    'document.activeElement.getAttribute("aria-label") === "Mở menu cửa hàng"',
    'Escape returns focus to the Storefront trigger',
  );
  assert.equal(
    await browser.evaluate('document.activeElement.getAttribute("aria-label")'),
    'Mở menu cửa hàng',
    'Escape must return focus to the menu trigger.',
  );
  assert.equal(await browser.evaluate('document.activeElement.getAttribute("aria-expanded")'), 'false');

  await browser.pressKey(' ', 'Space', 32);
  await browser.waitFor(
    'Boolean(document.querySelector("[role=dialog]"))',
    'Storefront mobile drawer opened with Space',
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelector('button[aria-label="Mở menu cửa hàng"]')?.getAttribute('aria-expanded')`,
    ),
    'true',
  );
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor(
    '!document.querySelector("[role=dialog]")',
    'Storefront drawer closed after Space activation',
  );
  await browser.waitFor(
    'document.activeElement.getAttribute("aria-label") === "Mở menu cửa hàng"',
    'focus restored after Space-activated drawer closes',
  );
  assert.equal(
    await browser.evaluate('document.activeElement.getAttribute("aria-label")'),
    'Mở menu cửa hàng',
  );
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
}

async function runCustomerScenario() {
  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const email = `role-layouts-customer-${unique}@example.test`;
  const password = `Only-Test-Customer-${unique}!`;
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/register`);
  await waitForPage(
    'document.querySelector("h1")?.innerText === "Tạo tài khoản mới"',
    'separate CUSTOMER registration route',
  );
  await browser.setField('Tên hiển thị', 'Khách hàng kiểm thử');
  await browser.setField('Email', email);
  await browser.setField('Mật khẩu', password);
  await browser.setField('Nhập lại mật khẩu', password);
  await browser.evaluate(`(() => {
    const input = Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === 'Email')?.control;
    if (!input?.form) throw new Error('Registration form not found.');
    input.form.requestSubmit();
  })()`);
  await browser.waitFor(
    'document.body.innerText.includes("Tài khoản đã được tạo")',
    'CUSTOMER registration success',
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/auth/register' && item.status === 201),
    'Registration must reach the real API.',
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/auth/me' && item.status === 401),
    'Registration success must not establish a session.',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Đăng xuất")'),
    false,
    'CUSTOMER registration must not log in automatically.',
  );

  await browser.clickText('button', 'Đến trang đăng nhập');
  await waitForPage(
    'location.pathname === "/login" && document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'separate login route',
  );
  await browser.setField('Email', email);
  await browser.setField('Mật khẩu', password);
  await browser.evaluate(`(() => {
    const input = Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === 'Email')?.control;
    if (!input?.form) throw new Error('Login form not found.');
    input.form.requestSubmit();
  })()`);
  await browser.waitFor(
    'location.pathname === "/" && document.querySelector("h1")?.innerText === "Tìm món đồ hợp với không gian sống"',
    'CUSTOMER default landing',
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/auth/login' && item.status === 200),
    'Login must reach the real API.',
  );

  await browser.navigate(`${applicationUrl}/__unknown-customer-route`);
  await waitForPage(
    'location.pathname === "/__unknown-customer-route" && document.querySelector("#not-found-heading")?.innerText === "Không tìm thấy trang bạn cần"',
    'CUSTOMER unknown route Storefront not-found',
  );
  await browser.navigate(`${applicationUrl}/`);
  await waitForPage(
    'location.pathname === "/" && document.querySelector("h1")?.innerText === "Tìm món đồ hợp với không gian sống"',
    'CUSTOMER returns to the Storefront after not-found',
  );

  await browser.navigate(`${applicationUrl}/account`);
  await waitForPage(
    'location.pathname === "/account" && document.body.innerText.includes("Chào mừng trở lại")',
    'personal account route',
  );
  assert.equal(
    await browser.evaluate(
      'document.body.innerText.includes("Tạo nhân viên") || document.body.innerText.includes("Tài khoản khách hàng và nhân viên")',
    ),
    false,
  );
  const accountMeResponsesBeforeReload = apiResponses.filter(
    (item) => item.path === '/api/auth/me' && item.status === 200,
  ).length;
  await browser.command('Page.reload', { ignoreCache: true });
  await waitForPage(
    'location.pathname === "/account" && document.body.innerText.includes("Chào mừng trở lại")',
    'direct CUSTOMER account reload',
  );
  await waitForApiResponse('/api/auth/me', 200, accountMeResponsesBeforeReload);
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Đăng xuất")',
    'reloaded CUSTOMER account controls',
  );
  await browser.setViewport(360);
  const accountMobile = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(accountMobile.viewport, 360);
  assert.ok(
    accountMobile.document <= accountMobile.viewport,
    `CUSTOMER account overflows on mobile: ${JSON.stringify(accountMobile)}`,
  );

  const accountState = await browser
    .evaluate(
      `JSON.stringify({
    headings: Array.from(document.querySelectorAll('h1,h2')).map((item) => item.innerText.trim()),
    buttons: Array.from(document.querySelectorAll('button')).map((item) => item.innerText.trim()),
    route: location.pathname
  })`,
    )
    .then(JSON.parse);
  if (!accountState.buttons.includes('Đăng xuất'))
    throw new Error(
      `CUSTOMER account does not expose the existing logout action: ${JSON.stringify(accountState)}`,
    );
  await browser.clickText('button', 'Đăng xuất');
  await browser.waitFor('location.pathname === "/login"', 'logout redirects to login for protected account');
  assert.equal(
    await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(email)})`),
    false,
    'Logged-out CUSTOMER data must not remain visible.',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor('location.pathname === "/"', 'Back after logout returns to public storefront');
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'location.pathname === "/login"',
    'Forward after logout does not restore protected account',
  );
  assert.equal(await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(email)})`), false);
}

async function runRoleAccessScenario() {
  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const customerEmail = `role-access-customer-${unique}@example.test`;
  const customerPassword = `Only-Test-Customer-${unique}!`;
  const staffEmail = `role-access-staff-${unique}@example.test`;
  const staffPassword = `Only-Test-Staff-${unique}!`;
  const adminEmail = process.env.AUTH_SMOKE_ADMIN_EMAIL;
  const adminPassword = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
  assert.ok(adminEmail && adminPassword, 'Set isolated test ADMIN credentials in process environment.');
  const protectedEndpoints = [
    { method: 'GET', path: '/api/auth/admin/accounts' },
    {
      method: 'POST',
      path: '/api/auth/admin/staff',
      body: {
        email: 'forbidden-role-access@example.test',
        displayName: 'Should not be created',
        password: 'Forbidden-Only-Test-Password!',
      },
    },
    { method: 'PATCH', path: null, body: { isActive: false } },
    { method: 'GET', path: '/api/admin/catalog/categories' },
    { method: 'GET', path: '/api/admin/catalog/products' },
    {
      method: 'POST',
      path: '/api/admin/catalog/categories',
      body: { name: 'Should not be created', parentId: null, isActive: true },
    },
  ];

  async function assertApiStatuses(expectedStatus, userId) {
    const endpoints = protectedEndpoints.map((endpoint) => ({
      ...endpoint,
      path: endpoint.path ?? `/api/auth/admin/accounts/${userId}/status`,
    }));
    const results = await browser.evaluate(`Promise.all(${JSON.stringify(endpoints)}.map(async (endpoint) => {
      const response = await fetch(${JSON.stringify(apiUrl)} + endpoint.path, {
        method: endpoint.method,
        credentials: 'include',
        ...(endpoint.body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(endpoint.body) } : {}),
      });
      return { method: endpoint.method, path: endpoint.path, status: response.status };
    }))`);
    for (const result of results) {
      assert.equal(
        result.status,
        expectedStatus,
        `${result.method} ${result.path} must return ${expectedStatus}; got ${JSON.stringify(results)}`,
      );
      assert.ok(
        apiResponses.some((item) => item.path === result.path && item.status === expectedStatus),
        `Expected a live API response for ${result.method} ${result.path}.`,
      );
    }
  }

  async function assertAdminRoutesForbidden(identityEmail) {
    for (const width of [1280, 360]) {
      await browser.setViewport(width);
      for (const path of [
        '/admin',
        '/admin/accounts',
        '/admin/catalog/categories',
        '/admin/catalog/products',
        '/admin/catalog/products/new',
      ]) {
        await browser.navigate(`${applicationUrl}${path}`);
        await browser.waitFor(
          'document.querySelector("[role=alert]")?.innerText.includes("Bạn không có quyền mở trang này")',
          `${identityEmail} forbidden UI at ${path}`,
        );
        assert.equal(
          await browser.evaluate(
            'Array.from(document.querySelectorAll("nav")).some((nav) => nav.getAttribute("aria-label") === "Điều hướng quản trị")',
          ),
          false,
          'Non-admin role must not receive Admin navigation.',
        );
        assert.equal(
          await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(identityEmail)})`),
          false,
          'Forbidden route must not expose account data.',
        );
        assert.equal(
          await browser.evaluate('document.documentElement.scrollWidth <= innerWidth'),
          true,
          `${identityEmail} forbidden page overflows at ${width}px.`,
        );
        await browser.command('Page.reload', { ignoreCache: true });
        await browser.waitFor(
          'document.querySelector("[role=alert]")?.innerText.includes("Bạn không có quyền mở trang này")',
          `${identityEmail} forbidden route reload at ${path}`,
        );
      }
    }
  }

  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280);
  const adminReturnTarget = '/admin/catalog/products?businessStatus=ACTIVE#list';
  await browser.navigate(`${applicationUrl}${adminReturnTarget}`);
  await waitForPage(
    'location.pathname === "/login" && document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'guest state before role access checks',
  );
  assert.equal(
    await browser.evaluate('new URLSearchParams(location.search).get("returnTo")'),
    adminReturnTarget,
    'Protected Admin path should be carried to login for post-auth role validation.',
  );
  await assertApiStatuses(401, '000000000000000000000000');

  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await browser.evaluate(`(() => {
    const input = Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === 'Email')?.control;
    if (!input?.form) throw new Error('ADMIN login form not found.');
    input.form.requestSubmit();
  })()`);
  await browser.waitFor(
    `location.pathname === "/admin/catalog/products" && location.search === "?businessStatus=ACTIVE" && location.hash === "#list" && document.querySelector("h1")?.innerText === "Sản phẩm"`,
    'ADMIN permitted internal return preserves pathname, search and hash',
  );
  await browser.navigate(`${applicationUrl}/__unknown-admin-route`);
  await waitForPage(
    'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
    'ADMIN unknown route replaces to the Admin landing',
  );
  await browser.navigate(`${applicationUrl}/admin/accounts`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên"',
    'ADMIN account management before STAFF creation',
  );
  await browser.waitFor('Boolean(document.getElementById("staff-name"))', 'STAFF form rendered');
  await browser.setField('Tên hiển thị', 'Nhân viên kiểm thử boundary');
  await browser.setField('Email', staffEmail);
  await browser.setField('Mật khẩu ban đầu', staffPassword);
  await browser.evaluate(`document.getElementById('staff-name')?.form?.requestSubmit()`);
  await browser.waitFor(
    'document.body.innerText.includes("Đã tạo tài khoản nhân viên")',
    'STAFF fixture created through existing Admin account flow',
  );
  const staffFixture = await browser.evaluate(
    `fetch(${JSON.stringify(apiUrl + '/api/auth/admin/accounts?role=STAFF')}, { credentials: 'include' }).then((response) => response.json())`,
  );
  const staffUserId = staffFixture.accounts?.find((account) => account.email === staffEmail)?.id;
  assert.ok(staffUserId, 'Capture STAFF userId from live Admin accounts API.');
  assert.ok(apiResponses.some((item) => item.path === '/api/auth/admin/accounts' && item.status === 200));

  await browser.navigate(`${applicationUrl}/admin/accounts`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên"',
    'ADMIN identity/logout location before CUSTOMER fixture',
  );
  await browser.clickText('button', 'Đăng xuất');
  await browser.waitFor('location.pathname === "/login"', 'ADMIN logged out before CUSTOMER fixture');
  await browser.navigate(`${applicationUrl}/register`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tạo tài khoản mới"',
    'CUSTOMER registration for role boundary',
  );
  await browser.setField('Tên hiển thị', 'Khách hàng kiểm thử boundary');
  await browser.setField('Email', customerEmail);
  await browser.setField('Mật khẩu', customerPassword);
  await browser.setField('Nhập lại mật khẩu', customerPassword);
  await browser.evaluate(`document.querySelector('input[type="email"]')?.form?.requestSubmit()`);
  await browser.waitFor(
    'document.body.innerText.includes("Tài khoản đã được tạo")',
    'CUSTOMER registered for role boundary',
  );
  await browser.navigate(`${applicationUrl}/account?tab=profile#details`);
  await waitForPage(
    'location.pathname === "/login" && document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'CUSTOMER login after requested account route',
  );
  assert.equal(
    await browser.evaluate('new URLSearchParams(location.search).get("returnTo")'),
    '/account?tab=profile#details',
  );
  await browser.setField('Email', customerEmail);
  await browser.setField('Mật khẩu', customerPassword);
  await browser.evaluate(`document.querySelector('input[type="email"]')?.form?.requestSubmit()`);
  await browser.waitFor(
    'location.pathname === "/account" && location.search === "?tab=profile" && location.hash === "#details" && document.body.innerText.includes("Chào mừng trở lại")',
    'CUSTOMER permitted internal return preserves pathname, search and hash',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some((link) => new URL(link.href).pathname.startsWith("/admin"))',
    ),
    false,
    'CUSTOMER Storefront navigation must not expose Admin entry.',
  );
  await browser.command('Network.setBlockedURLs', { urls: [`${apiUrl}/api/auth/me*`] });
  await browser.command('Page.reload', { ignoreCache: true });
  await browser.waitFor(
    'document.body.innerText.includes("Dịch vụ tài khoản hiện chưa sẵn sàng") && Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thử kết nối lại")',
    'transient /api/auth/me error with a retry action',
  );
  await browser.command('Network.setBlockedURLs', { urls: [] });
  await browser.clickText('button', 'Thử kết nối lại');
  await browser.waitFor(
    'location.pathname === "/account" && document.body.innerText.includes("Chào mừng trở lại")',
    'retry restores the existing CUSTOMER account after service recovery',
  );
  await assertAdminRoutesForbidden(customerEmail);
  await assertApiStatuses(403, staffUserId);

  await browser.navigate(`${applicationUrl}/account`);
  await browser.waitFor(
    'document.body.innerText.includes("Chào mừng trở lại")',
    'CUSTOMER logout before STAFF login',
  );
  await browser.clickText('button', 'Đăng xuất');
  await waitForPage(
    'location.pathname === "/login" && document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'CUSTOMER logged out',
  );
  await browser.navigate(`${applicationUrl}/login?returnTo=%2Fadmin%2Faccounts`);
  await waitForPage(
    'location.pathname === "/login" && new URLSearchParams(location.search).get("returnTo") === "/admin/accounts" && document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'STAFF login with forbidden CUSTOMER-targeted Admin return',
  );
  await browser.setField('Email', staffEmail);
  await browser.setField('Mật khẩu', staffPassword);
  await browser.evaluate(`document.querySelector('input[type="email"]')?.form?.requestSubmit()`);
  await browser.waitFor(
    'location.pathname === "/account" && document.body.innerText.includes("Chào mừng trở lại")',
    'STAFF role default account',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some((link) => new URL(link.href).pathname.startsWith("/admin"))',
    ),
    false,
    'STAFF Storefront navigation must not expose Admin entry.',
  );
  await browser.navigate(`${applicationUrl}/__unknown-staff-route`);
  await waitForPage(
    'location.pathname === "/__unknown-staff-route" && document.querySelector("#not-found-heading")?.innerText === "Không tìm thấy trang bạn cần"',
    'STAFF unknown route Storefront not-found',
  );
  await browser.navigate(`${applicationUrl}/account`);
  await waitForPage(
    'location.pathname === "/account" && document.body.innerText.includes("Chào mừng trở lại")',
    'STAFF returns to personal account after not-found',
  );
  const historyBeforeSignedInAuthRoute = await browser.command('Page.getNavigationHistory');
  await browser.navigate(`${applicationUrl}/login?returnTo=%2Fregister`);
  await browser.waitFor(
    'location.pathname === "/account" && document.body.innerText.includes("Chào mừng trở lại")',
    'signed-in STAFF redirected away from auth routes',
  );
  const historyAfterSignedInAuthRoute = await browser.command('Page.getNavigationHistory');
  assert.equal(
    historyAfterSignedInAuthRoute.entries.length,
    historyBeforeSignedInAuthRoute.entries.length + 1,
    'Authenticated login redirect must replace the auth history entry.',
  );
  await assertAdminRoutesForbidden(staffEmail);
  await assertApiStatuses(403, staffUserId);

  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/account`);
  await browser.waitFor(
    'document.body.innerText.includes("Chào mừng trở lại")',
    'active STAFF account before Admin disables it',
  );
  const csrfResponse = await fetch(`${apiUrl}/api/auth/csrf`, { headers: { Origin: applicationUrl } });
  assert.equal(csrfResponse.status, 200, 'Separate Admin API session must obtain a real CSRF token.');
  const csrfCookie = csrfResponse.headers
    .getSetCookie()
    .map((value) => value.split(';', 1)[0])
    .find((value) => value.startsWith('auth.sid='));
  assert.ok(csrfCookie, 'Capture only the temporary Admin session cookie for the isolated API request.');
  const initialCsrf = (await csrfResponse.json()).csrfToken;
  const adminLogin = await fetch(`${apiUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      Origin: applicationUrl,
      Cookie: csrfCookie,
      'Content-Type': 'application/json',
      'X-CSRF-Token': initialCsrf,
    },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(adminLogin.status, 200, 'Separate test ADMIN session must authenticate through the real API.');
  const adminSessionCookie = adminLogin.headers
    .getSetCookie()
    .map((value) => value.split(';', 1)[0])
    .reverse()
    .find((value) => value.startsWith('auth.sid=') && value !== csrfCookie);
  assert.ok(adminSessionCookie, 'Capture the newly authenticated temporary Admin session cookie.');
  const adminCsrf = (await adminLogin.json()).csrfToken;
  const disabledResponse = await fetch(`${apiUrl}/api/auth/admin/accounts/${staffUserId}/status`, {
    method: 'PATCH',
    headers: {
      Origin: applicationUrl,
      Cookie: adminSessionCookie,
      'Content-Type': 'application/json',
      'X-CSRF-Token': adminCsrf,
    },
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(disabledResponse.status, 200, 'Admin must disable STAFF through the existing status API.');
  apiResponses.push({
    path: `/api/auth/admin/accounts/${staffUserId}/status`,
    status: disabledResponse.status,
  });

  await browser.command('Page.reload', { ignoreCache: true });
  await browser.waitFor(
    'location.pathname === "/login" && new URLSearchParams(location.search).get("returnTo") === "/account"',
    'disabled STAFF session rejected at the next protected request',
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/auth/me' && item.status === 401),
    'Disabled STAFF session must be invalidated by the real /me API.',
  );
  assert.equal(
    await browser.evaluate(
      `document.body.innerText.includes(${JSON.stringify(staffEmail)}) || document.body.innerText.includes("Nhân viên kiểm thử boundary")`,
    ),
    false,
    'Disabled STAFF data must not remain in the account route.',
  );
  const beforeBackHref = await browser.evaluate('location.href');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    `location.href !== ${JSON.stringify(beforeBackHref)}`,
    'Back traverses history after account disable',
  );
  await browser.waitFor(
    'location.pathname !== "/account"',
    'Back after account disable does not restore protected account route',
  );
  const afterDisableBack = await browser
    .evaluate('JSON.stringify({ url: location.href, text: document.body.innerText.slice(0, 600) })')
    .then(JSON.parse);
  assert.equal(
    afterDisableBack.text.includes(staffEmail) ||
      afterDisableBack.text.includes('Nhân viên kiểm thử boundary'),
    false,
    `Back after account disable exposed STAFF details: ${JSON.stringify(afterDisableBack)}`,
  );
  const beforeForwardHref = await browser.evaluate('location.href');
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    `location.href !== ${JSON.stringify(beforeForwardHref)}`,
    'Forward traverses history after account disable',
  );
  await browser.waitFor(
    'location.pathname === "/login"',
    'Forward after account disable keeps authentication boundary',
  );
  assert.equal(
    await browser.evaluate(
      `document.body.innerText.includes(${JSON.stringify(staffEmail)}) || document.body.innerText.includes("Nhân viên kiểm thử boundary")`,
    ),
    false,
  );
}

async function runAdminScenario() {
  const adminEmail = process.env.AUTH_SMOKE_ADMIN_EMAIL;
  const adminPassword = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
  assert.ok(adminEmail && adminPassword, 'Set isolated test ADMIN credentials in process environment.');
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/login`);
  await waitForPage(
    'document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'ADMIN login route',
  );
  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await browser.evaluate(`(() => {
    const input = Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === 'Email')?.control;
    if (!input?.form) throw new Error('Login form not found.');
    input.form.requestSubmit();
  })()`);
  await waitForPage(
    'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
    'ADMIN dashboard and default landing',
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/auth/login' && item.status === 200),
    'ADMIN login must use the real auth API.',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("h1,h2,h3")).some((heading) => /doanh thu|đơn hàng hôm nay|tồn kho|biểu đồ/i.test(heading.innerText))',
    ),
    false,
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).some((link) => ["/", "/products", "/account", "/login", "/register"].includes(new URL(link.href).pathname))',
    ),
    false,
    'Admin navigation must not link to Storefront or Auth.',
  );
  assert.equal(
    await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(adminEmail)})`),
    true,
    'ADMIN identity must be visible inside AdminLayout.',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("a")).find((link) => link.getAttribute("aria-label") === "Nội thất — tổng quan quản trị")?.pathname',
    ),
    '/admin',
    'Admin brand must remain in the Admin workspace.',
  );
  for (const href of ['/admin/catalog/categories', '/admin/catalog/products', '/admin/accounts']) {
    assert.equal(
      await browser.evaluate(
        `Array.from(document.querySelectorAll('a')).some((link) => new URL(link.href).pathname === ${JSON.stringify(href)})`,
      ),
      true,
      `Dashboard/sidebar must link to ${href}.`,
    );
  }
  assert.equal(
    await browser.evaluate(
      `document.querySelector('nav[aria-label="Đường dẫn"] [aria-current="page"]')?.textContent.trim()`,
    ),
    'Tổng quan',
  );
  for (const path of [
    '/',
    '/products',
    '/products/sofa-kiem-thu-milano',
    '/account',
    '/login',
    '/register',
  ]) {
    await browser.navigate(`${applicationUrl}${path}`);
    await waitForPage(
      'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
      `ADMIN route isolation for ${path}`,
    );
    await browser.command('Page.reload', { ignoreCache: true });
    await waitForPage(
      'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
      `ADMIN route isolation after reload for ${path}`,
    );
  }
  await browser.waitFor(
    'Array.from(document.querySelectorAll("a")).some((link) => new URL(link.href).pathname === "/admin/catalog/categories")',
    'Admin navigation restored after direct-route checks',
  );
  for (const href of ['/admin/catalog/categories', '/admin/catalog/products', '/admin/accounts']) {
    assert.equal(
      await browser.evaluate(
        `Array.from(document.querySelectorAll('a')).some((link) => new URL(link.href).pathname === ${JSON.stringify(href)})`,
      ),
      true,
      `Dashboard/sidebar must link to ${href} after Admin route restoration.`,
    );
  }
  assert.equal(
    await browser.evaluate(
      `document.querySelector('nav[aria-label="Đường dẫn"] [aria-current="page"]')?.textContent.trim()`,
    ),
    'Tổng quan',
  );

  await browser.navigate(`${applicationUrl}/admin/catalog/categories`);
  await browser.waitFor('document.querySelector("h1")?.innerText === "Danh mục"', 'Admin categories route');
  await browser.command('Page.reload', { ignoreCache: true });
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Danh mục"',
    'direct category route reload',
  );
  await browser.waitFor('document.body.innerText.includes("Phòng khách")', 'live Admin category fixture');
  assert.ok(
    apiResponses.some((item) => item.path === '/api/admin/catalog/categories' && item.status === 200),
  );
  await browser.navigate(`${applicationUrl}/admin/catalog/products`);
  await browser.waitFor('document.querySelector("h1")?.innerText === "Sản phẩm"', 'Admin product list route');
  await browser.command('Page.reload', { ignoreCache: true });
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Sản phẩm"',
    'direct product list reload',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Sofa kiểm thử Milano")',
    'live Admin product fixture',
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/admin/catalog/products' && item.status === 200),
    `Admin product list must use the real API: ${JSON.stringify(apiResponses)}`,
  );
  await browser.evaluate(`(() => {
    const link = Array.from(document.querySelectorAll('a')).find((item) => item.innerText.trim() === 'Sửa');
    if (!link) throw new Error('Existing product editor link is missing.');
    link.click();
  })()`);
  await browser.waitFor(
    'location.pathname.startsWith("/admin/catalog/products/") && location.pathname !== "/admin/catalog/products/new" && document.querySelector("h1")?.innerText === "Sửa sản phẩm"',
    'existing product editor route',
  );
  await browser.command('Page.reload', { ignoreCache: true });
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Sửa sản phẩm"',
    'direct product editor reload',
  );
  await browser.navigate(`${applicationUrl}/admin/catalog/products/new`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tạo sản phẩm"',
    'Admin product editor route',
  );
  await browser.command('Page.reload', { ignoreCache: true });
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tạo sản phẩm"',
    'direct new product editor reload',
  );
  await browser.navigate(`${applicationUrl}/admin/accounts`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên"',
    'Admin account management route',
  );
  await browser.command('Page.reload', { ignoreCache: true });
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên"',
    'direct Admin accounts reload',
  );
  assert.ok(apiResponses.some((item) => item.path === '/api/auth/admin/accounts' && item.status === 200));

  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const staffEmail = `role-layouts-staff-${unique}@example.test`;
  const staffPassword = `Only-Test-Staff-${unique}!`;
  await browser.waitFor(
    'Boolean(document.getElementById("staff-name"))',
    'STAFF creation form after direct account route reload',
  );
  await browser.evaluate(`(() => {
    const fields = [
      ['staff-name', 'Tên hiển thị', 'Nhân viên kiểm thử'],
      ['staff-email', 'Email', ${JSON.stringify(staffEmail)}],
      ['staff-password', 'Mật khẩu ban đầu', ${JSON.stringify(staffPassword)}],
    ];
    for (const [id, labelText] of fields) {
      const field = document.getElementById(id);
      const label = document.querySelector('label[for="' + id + '"]');
      if (!field || label?.innerText.trim() !== labelText) throw new Error('Expected labeled STAFF field: ' + labelText + '; url=' + location.href + '; body=' + document.body.innerText.slice(0, 500) + '; input=' + Boolean(field) + '; label=' + (label?.outerHTML ?? 'missing') + '; labels=' + JSON.stringify(Array.from(document.querySelectorAll('label')).map((item) => item.outerHTML)));
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(field, fields.find((item) => item[0] === id)[2]);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  await browser.evaluate(`(() => {
    const input = Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === 'Mật khẩu ban đầu')?.control;
    if (!input?.form) throw new Error('STAFF creation form not found.');
    input.form.requestSubmit();
  })()`);
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify('Đã tạo tài khoản nhân viên')})`,
    'STAFF creation through the existing form',
  );
  assert.ok(
    apiResponses.some((item) => item.path === '/api/auth/admin/staff' && item.status === 201),
    'STAFF creation must reach the real API.',
  );
  assert.equal(
    await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(staffPassword)})`),
    false,
    'Initial STAFF password must not appear in rendered UI.',
  );
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).some((row) => row.innerText.includes(${JSON.stringify(staffEmail)}))`,
    'STAFF appears in managed account list',
  );
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(staffEmail)}));
    const action = Array.from(row?.querySelectorAll('button') ?? []).find((button) => button.innerText.trim() === 'Vô hiệu hóa');
    if (!action) throw new Error('STAFF status action is missing.');
    action.click();
  })()`);
  await browser.waitFor(
    'Boolean(document.querySelector("[role=group] button"))',
    'STAFF status confirmation',
  );
  await browser.clickText('[role="group"] button', 'Xác nhận vô hiệu hóa');
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).some((row) => row.innerText.includes(${JSON.stringify(staffEmail)}) && row.innerText.includes('Đã vô hiệu hóa'))`,
    'STAFF disabled through existing API',
  );
  assert.ok(
    apiResponses.some(
      (item) =>
        item.path.startsWith('/api/auth/admin/accounts/') &&
        item.path.endsWith('/status') &&
        item.status === 200,
    ),
    'STAFF status change must reach the real API.',
  );
  await browser.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('li')).find((item) => item.innerText.includes(${JSON.stringify(staffEmail)}));
    const action = Array.from(row?.querySelectorAll('button') ?? []).find((button) => button.innerText.trim() === 'Kích hoạt');
    if (!action) throw new Error('STAFF activation action is missing.');
    action.click();
  })()`);
  await browser.waitFor(
    'Boolean(document.querySelector("[role=group] button"))',
    'STAFF activation confirmation',
  );
  await browser.clickText('[role="group"] button', 'Xác nhận kích hoạt');
  await browser.waitFor(
    `Array.from(document.querySelectorAll('li')).some((row) => row.innerText.includes(${JSON.stringify(staffEmail)}) && row.innerText.includes('Đang hoạt động'))`,
    'STAFF reactivated through existing API',
  );

  await browser.setViewport(360);
  const mobile = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(mobile.viewport, 360);
  assert.ok(
    mobile.document <= mobile.viewport,
    `Admin account page overflows on mobile: ${JSON.stringify(mobile)}`,
  );
  await browser.evaluate(`document.querySelector('button[aria-label="Mở menu quản trị"]')?.focus()`);
  assert.equal(
    await browser.evaluate('document.activeElement.matches(":focus-visible")'),
    true,
    'Admin menu trigger must show keyboard focus.',
  );
  await browser.pressKey('Enter', 'Enter', 13);
  await browser.waitFor(
    'Boolean(document.querySelector("[role=dialog]"))',
    'Admin drawer opened by keyboard',
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelector('button[aria-label="Mở menu quản trị"]')?.getAttribute('aria-expanded')`,
    ),
    'true',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("[role=dialog] [aria-current=page]")?.textContent.trim()'),
    'Tài khoản',
  );
  for (let index = 0; index < 8; index += 1) {
    await browser.pressKey('Tab', 'Tab', 9);
    if (
      !(await browser.evaluate(
        'Boolean(document.querySelector("[role=dialog]")?.contains(document.activeElement))',
      ))
    ) {
      throw new Error('Admin modal drawer allowed keyboard focus to escape.');
    }
  }
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'Admin drawer Escape close');
  await browser.waitFor(
    'document.activeElement.getAttribute("aria-label") === "Mở menu quản trị"',
    'Admin trigger focus restored',
  );
  await browser.pressKey(' ', 'Space', 32);
  await browser.waitFor('Boolean(document.querySelector("[role=dialog]"))', 'Admin drawer opened with Space');
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).find((button) => button.getAttribute("aria-label") === "Mở menu quản trị")?.getAttribute("aria-expanded")',
    ),
    'true',
  );
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor(
    '!document.querySelector("[role=dialog]")',
    'Admin drawer closed after Space activation',
  );
  await browser.waitFor(
    'document.activeElement.getAttribute("aria-label") === "Mở menu quản trị"',
    'Admin trigger focus restored after Space activation',
  );
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);

  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/admin`);
  await waitForPage(
    'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
    'ADMIN logout workspace',
  );
  const priorSuccessfulLogoutCount = apiResponses.filter(
    (item) => item.path === '/api/auth/logout' && item.method === 'POST' && item.status === 204,
  ).length;
  await browser.command('Network.setBlockedURLs', { urls: [`${apiUrl}/api/auth/logout*`] });
  await browser.clickText('button', 'Đăng xuất');
  await browser.waitFor(
    'document.querySelector("[role=alert]")?.innerText.includes("Chưa đăng xuất được") && Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Thử lại")',
    'retryable Admin logout network failure',
  );
  assert.equal(
    await browser.evaluate('location.pathname === "/admin"'),
    true,
    'Failed logout must keep ADMIN in the Admin workspace.',
  );
  assert.equal(
    await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(adminEmail)})`),
    true,
    'Failed logout must not clear the authenticated Admin UI.',
  );
  await browser.command('Network.setBlockedURLs', { urls: [] });
  await browser.clickText('button', 'Thử lại');
  await waitForPage(
    'location.pathname === "/login" && document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'Admin logout success replaces to login',
  );
  await waitForApiResponse('/api/auth/logout', 204, priorSuccessfulLogoutCount, 'POST');
  assert.equal(
    await browser.evaluate(
      `document.body.innerText.includes(${JSON.stringify(adminEmail)}) || document.body.innerText.includes("Tổng quan quản trị")`,
    ),
    false,
    'Successful logout must clear Admin identity and content.',
  );

  const beforeAdminLogoutBack = await browser.evaluate('location.href');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    `location.href !== ${JSON.stringify(beforeAdminLogoutBack)}`,
    'Back traverses history after ADMIN logout',
  );
  await waitForPage(
    'location.pathname === "/login" && document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'Back after ADMIN logout cannot restore Admin route',
  );
  assert.equal(
    await browser.evaluate(
      `document.body.innerText.includes(${JSON.stringify(adminEmail)}) || document.body.innerText.includes("Tổng quan quản trị")`,
    ),
    false,
  );
  const beforeAdminLogoutForward = await browser.evaluate('location.href');
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    `location.href !== ${JSON.stringify(beforeAdminLogoutForward)}`,
    'Forward traverses history after ADMIN logout',
  );
  await waitForPage('location.pathname === "/login"', 'Forward after ADMIN logout remains signed out');
  assert.equal(
    await browser.evaluate(
      `document.body.innerText.includes(${JSON.stringify(adminEmail)}) || document.body.innerText.includes("Tổng quan quản trị")`,
    ),
    false,
  );

  await browser.navigate(`${applicationUrl}/admin`);
  await waitForPage(
    'location.pathname === "/login" && new URLSearchParams(location.search).get("returnTo") === "/admin"',
    'guest direct Admin route after logout',
  );
  await browser.navigate(`${applicationUrl}/login?returnTo=%2Fproducts`);
  await waitForPage(
    'location.pathname === "/login" && new URLSearchParams(location.search).get("returnTo") === "/products" && document.querySelector("h1")?.innerText === "Chào bạn, mời đăng nhập"',
    'guest Admin login carrying a forbidden Storefront return target',
  );
  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await browser.evaluate(`document.querySelector('input[type="email"]')?.form?.requestSubmit()`);
  await browser.waitFor(
    'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
    'ADMIN login ignores a Storefront return target',
  );
  assert.ok(apiResponses.some((item) => item.path === '/api/auth/login' && item.status === 200));
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  if (scenario === 'storefront' || scenario === 'full') {
    await runStorefrontScenario();
  }
  if (scenario === 'customer' || scenario === 'full') {
    await runCustomerScenario();
  }
  if (scenario === 'admin' || scenario === 'full') {
    await runAdminScenario();
  }
  if (scenario === 'role-access' || scenario === 'full') {
    await runRoleAccessScenario();
  }
  if (!['storefront', 'customer', 'admin', 'role-access', 'full'].includes(scenario)) {
    throw new Error(`Unknown or not-yet-implemented role-layout scenario: ${scenario}`);
  }
  console.log(
    `Role-layout ${scenario} scenario passed with live API responses: ${JSON.stringify([...liveApiResponses, ...apiResponses])}`,
  );
} finally {
  browser.close();
}
