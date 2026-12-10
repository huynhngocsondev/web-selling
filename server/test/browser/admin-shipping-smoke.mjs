import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const targetUrl = `${applicationUrl}/admin/shipping`;
const apiPort = Number(process.env.ADMIN_SHIPPING_API_PORT || 3001);
const testCookie = 'admin-shipping-browser-test';
const testCsrf = 'admin-shipping-browser-csrf-0123456789';
const officialNames = [
  'Thành phố Hà Nội',
  ...Array.from(
    { length: 33 },
    (_, index) => `TEST_ONLY Tỉnh thử nghiệm ${String(index + 2).padStart(2, '0')}`,
  ),
];
const localities = officialNames.map((name, index) => ({
  id: `67000000000000000000${String(index + 1).padStart(4, '0')}`,
  sourceLocalityCode: String(index + 1).padStart(2, '0'),
  name,
  level: index === 0 ? 'CITY' : 'PROVINCE',
  rate:
    index % 2 === 0
      ? {
          id: `68000000000000000000${String(index + 1).padStart(4, '0')}`,
          baseFeeVnd: '25000',
          isServed: index % 4 === 0,
          revision: 0,
        }
      : null,
}));
const groups = Array.from({ length: 23 }, (_, index) => ({
  id: `69000000000000000000${String(index + 1).padStart(4, '0')}`,
  code: `test-group-${String(index + 1).padStart(2, '0')}`,
  name: `Nhóm vận chuyển ${String(index + 1).padStart(2, '0')}`,
  description: null,
  perUnitSurchargeVnd: String(index * 1000),
  isActive: index % 2 === 0,
  revision: 0,
}));
const groupListQueries = [];
let localityReadCount = 0;
const apiStub = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', new URL(applicationUrl).origin);
  response.setHeader('Access-Control-Allow-Credentials', 'true');
  response.setHeader('Vary', 'Origin');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json');
  const admin = request.headers.cookie?.includes(`auth.sid=${testCookie}`) ?? false;
  const url = new URL(request.url || '/', 'http://localhost');
  if (url.pathname === '/api/auth/me') {
    response.writeHead(admin ? 200 : 401);
    response.end(
      JSON.stringify(
        admin
          ? {
              user: {
                id: '670000000000000000000003',
                email: 'admin-shipping@example.test',
                displayName: 'Admin test',
                role: 'ADMIN',
              },
            }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (request.method === 'OPTIONS') {
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
    response.writeHead(204);
    response.end();
    return;
  }
  if (url.pathname === '/api/auth/csrf') {
    response.writeHead(admin ? 200 : 401);
    response.end(
      JSON.stringify(
        admin
          ? { csrfToken: testCsrf }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  if (url.pathname === '/api/admin/shipping/groups' && request.method === 'GET') {
    if (!admin) {
      response.writeHead(401);
      response.end(
        JSON.stringify({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } }),
      );
      return;
    }
    if (
      !url.searchParams.has('page') &&
      !url.searchParams.has('limit') &&
      !url.searchParams.has('q') &&
      !url.searchParams.has('isActive')
    ) {
      response.writeHead(200);
      response.end(JSON.stringify({ groups }));
      return;
    }
    groupListQueries.push({
      q: url.searchParams.get('q'),
      isActive: url.searchParams.get('isActive'),
      page: url.searchParams.get('page'),
      limit: url.searchParams.get('limit'),
    });
    const query = (url.searchParams.get('q') || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLocaleLowerCase('vi-VN');
    const active = url.searchParams.get('isActive');
    const matches = groups.filter((group) => {
      const text = `${group.code} ${group.name}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toLocaleLowerCase('vi-VN');
      return (!query || text.includes(query)) && (active === null || group.isActive === (active === 'true'));
    });
    const pageSize = Number(url.searchParams.get('limit') || 10);
    const totalPages = Math.ceil(matches.length / pageSize);
    const page = totalPages === 0 ? 1 : Math.min(Number(url.searchParams.get('page') || 1), totalPages);
    response.writeHead(200);
    response.end(
      JSON.stringify({
        groups: matches.slice((page - 1) * pageSize, page * pageSize),
        page,
        pageSize,
        totalItems: matches.length,
        totalPages,
      }),
    );
    return;
  }
  if (url.pathname === '/api/admin/shipping/groups' && request.method === 'POST' && admin) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const group = { id: '670000000000000000000021', ...payload, revision: 0 };
    groups.unshift(group);
    response.writeHead(201);
    response.end(JSON.stringify({ group }));
    return;
  }
  if (url.pathname === '/api/admin/shipping/localities') {
    localityReadCount += 1;
    response.writeHead(admin ? 200 : 401);
    response.end(
      JSON.stringify(
        admin
          ? {
              available: true,
              catalogVersion: {
                id: 'catalog-test-only',
                publisher: 'TEST_ONLY',
                version: 'fixture',
                effectiveDate: '2026-01-01T00:00:00.000Z',
                checksumSha256: '0'.repeat(64),
              },
              localities,
            }
          : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
      ),
    );
    return;
  }
  response.writeHead(admin ? 404 : 401);
  response.end(
    JSON.stringify({
      error: { code: admin ? 'NOT_FOUND' : 'AUTHENTICATION_REQUIRED', message: 'Không tìm thấy.' },
    }),
  );
});
await new Promise((resolve, reject) => {
  apiStub.once('error', reject);
  apiStub.listen(apiPort, resolve);
});
const browser = await connectCatalogChrome(applicationUrl);

async function clickOption(triggerId, optionText) {
  await browser.waitFor(
    `Boolean(document.getElementById(${JSON.stringify(triggerId)}))`,
    `${triggerId} is available`,
  );
  await browser.evaluate(`document.getElementById(${JSON.stringify(triggerId)})?.click()`);
  await browser.waitFor('Boolean(document.querySelector("[role=option]"))', `${triggerId} options`);
  await browser.clickText('[role="option"]', optionText);
  await browser.waitFor(
    `document.getElementById(${JSON.stringify(triggerId)})?.innerText.includes(${JSON.stringify(optionText)})`,
    `${triggerId} selection`,
  );
}

async function clickSectionButton(sectionLabel, text) {
  await browser.evaluate(`(() => {
    const section = document.getElementById(${JSON.stringify(sectionLabel)})?.closest('section');
    const button = section && Array.from(section.querySelectorAll('button')).find((item) => item.innerText.trim() === ${JSON.stringify(text)});
    if (!button || button.disabled) throw new Error('Section action is unavailable: ' + ${JSON.stringify(text)} + '; candidates=' + JSON.stringify(Array.from(section?.querySelectorAll('button') ?? []).map((item) => ({ text: item.innerText.trim(), disabled: item.disabled }))));
    button.click();
  })()`);
}

async function submitSearch(inputId, viaKeyboard = false) {
  if (viaKeyboard) {
    await browser.evaluate(`document.getElementById(${JSON.stringify(inputId)})?.focus()`);
    const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await browser.command('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
    await browser.command('Input.dispatchKeyEvent', {
      type: 'char',
      text: '\r',
      unmodifiedText: '\r',
      ...key,
    });
    await browser.command('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  } else {
    const point = JSON.parse(
      await browser.evaluate(
        `JSON.stringify((() => { const button = document.getElementById(${JSON.stringify(inputId)})?.form?.querySelector('button[type=submit]'); if (!button) throw new Error('Search button not found for ' + ${JSON.stringify(inputId)}); const rect = button.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; })())`,
      ),
    );
    await browser.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
    await browser.command('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: point.x,
      y: point.y,
      button: 'left',
      clickCount: 1,
    });
    await browser.command('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: point.x,
      y: point.y,
      button: 'left',
      clickCount: 1,
    });
  }
}

async function inspect(width) {
  await browser.setViewport(width, 800);
  await browser.navigate(targetUrl);
  await browser.waitFor(
    'Boolean(document.body?.innerText.includes("Đăng xuất"))',
    'Admin shell session resolution',
  );
  try {
    await browser.waitFor(
      'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 10 && document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length === 10',
      'locality and group list render',
    );
  } catch (error) {
    console.log(
      'Admin shipping render debug',
      await browser.evaluate(
        'JSON.stringify({ url: location.href, body: document.body?.innerText, api: performance.getEntriesByType("resource").map((item) => item.name).filter((name) => name.includes("/api/")) })',
      ),
    );
    throw error;
  }
  return JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, path: location.pathname, localityRows: document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length, localityCards: document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] ul > li").length, groupRows: document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length, groupCards: document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] ul > li").length, body: document.body.innerText })',
    ),
  );
}

try {
  await browser.command('Network.enable');
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: testCookie,
    url: applicationUrl,
    sameSite: 'Lax',
  });

  const desktop = await inspect(1280);
  assert.equal(desktop.path, '/admin/shipping');
  assert.equal(desktop.localityRows, 10);
  assert.equal(desktop.groupRows, 10);
  assert.ok(desktop.scrollWidth <= desktop.width);
  assert.ok(desktop.body.includes('Khu vực giao hàng'));
  assert.ok(desktop.body.includes('Nhóm vận chuyển'));

  const localityReadsBeforeDraft = localityReadCount;
  const localityUrlBeforeDraft = await browser.evaluate('location.search');
  await browser.setField('Tìm tỉnh/thành hoặc mã', 'ha noi');
  await clickOption('shipping-locality-service-filter', 'Đang phục vụ');
  await clickOption('shipping-locality-rate-filter', 'Đã cấu hình');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length',
    ),
    10,
    'Editing locality text and filters leaves the applied list unchanged.',
  );
  assert.equal(
    await browser.evaluate('location.search'),
    localityUrlBeforeDraft,
    'Editing locality text and filters does not update the URL.',
  );
  assert.equal(
    localityReadCount,
    localityReadsBeforeDraft,
    'Editing locality draft does not request the API.',
  );
  assert.ok(
    await browser.evaluate(
      'document.querySelector("#shipping-locality-search")?.form?.querySelector("button[type=submit]")?.innerText.includes("Tìm kiếm")',
    ),
  );
  await submitSearch('shipping-locality-search', true);
  try {
    await browser.waitFor(
      'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 1',
      'accent-insensitive locality filter after Enter',
    );
  } catch (error) {
    console.log(
      'Enter search debug',
      await browser.evaluate(
        'JSON.stringify({input:document.getElementById("shipping-locality-search")?.value,url:location.search,rows:document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length,body:document.querySelector("section[aria-labelledby=shipping-locality-heading]")?.innerText.slice(0,250)})',
      ),
    );
    throw error;
  }
  const localityState = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ query: new URLSearchParams(location.search).get("localityQ"), hasHanoi: document.body.innerText.includes("Hà Nội") })',
    ),
  );
  assert.equal(localityState.hasHanoi, true);
  assert.equal(localityState.query, 'ha noi');
  assert.equal(
    await browser.evaluate('new URLSearchParams(location.search).get("localityService")'),
    'served',
  );
  assert.equal(
    await browser.evaluate('new URLSearchParams(location.search).get("localityRate")'),
    'configured',
  );

  await clickSectionButton('shipping-locality-heading', 'Xóa bộ lọc');
  try {
    await browser.waitFor(
      'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 10',
      'locality filters cleared',
    );
  } catch (error) {
    console.log(
      'Locality clear debug',
      await browser.evaluate(
        'JSON.stringify({ rows: document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length, search: document.getElementById("shipping-locality-search")?.value, url: location.search, text: document.querySelector("section[aria-labelledby=shipping-locality-heading]")?.innerText })',
      ),
    );
    throw error;
  }

  await clickOption('shipping-locality-rate-filter', 'Đã cấu hình');
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length',
    ),
    10,
    'Selecting configured rate remains a draft.',
  );
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("localityRate")'), null);
  await submitSearch('shipping-locality-search', false);
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 10 && document.querySelector("section[aria-labelledby=shipping-locality-heading]")?.innerText.includes("trên 17")',
    'configured locality filter applied by Search',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] button")).some((button) => button.innerText.trim() === "Trang sau")',
    'configured locality next-page action',
  );
  await browser.clickText('button', 'Trang sau');
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 7',
    'locality second page',
  );
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("localityPage")'), '2');

  await clickOption('shipping-locality-service-filter', 'Đang phục vụ');
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length',
    ),
    7,
    'A draft service filter leaves the applied second page unchanged.',
  );
  assert.equal(
    await browser.evaluate('new URLSearchParams(location.search).get("localityPage")'),
    '2',
    'Draft filter selection does not reset the applied page.',
  );
  await clickSectionButton('shipping-locality-heading', 'Trang trước');
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 10 && new URLSearchParams(location.search).get("localityPage") === String(1)',
    'paging uses only the applied locality filter',
  );
  assert.equal(
    await browser.evaluate(
      'document.getElementById("shipping-locality-service-filter")?.innerText.includes("Đang phục vụ")',
    ),
    true,
    'Paging does not discard the service draft.',
  );
  await submitSearch('shipping-locality-search', false);
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 9',
    'combined locality search and filters apply together',
  );
  assert.equal(
    await browser.evaluate('new URLSearchParams(location.search).get("localityPage")'),
    null,
    'Submitting changed filters resets the affected table to page one.',
  );
  await browser.navigate(`${targetUrl}?localityService=served&localityRate=configured&localitySize=20`);
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 9',
    'locality page-size change',
  );
  const localityPageSizeQuery = new URLSearchParams(await browser.evaluate('location.search')).get(
    'localitySize',
  );
  assert.equal(localityPageSizeQuery, '20');

  await browser.setField('Tìm tỉnh/thành hoặc mã', 'not-a-locality');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length',
    ),
    9,
    'Unsubmitted no-match text leaves the applied locality list visible.',
  );
  assert.equal(
    await browser.evaluate('new URLSearchParams(location.search).get("localityQ")'),
    null,
    'Unsubmitted locality text leaves the applied query in the URL.',
  );
  await submitSearch('shipping-locality-search', false);
  await browser.waitFor(
    'document.body.innerText.includes("Không tìm thấy tỉnh/thành phù hợp")',
    'submitted locality no-match',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] button")).some((button) => button.innerText.trim() === "Xóa bộ lọc")',
    'locality clear action restored',
  );
  await clickSectionButton('shipping-locality-heading', 'Xóa bộ lọc');
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 20',
    'locality filters reset after empty search',
  );

  await browser.evaluate(
    '(() => { const s = document.querySelector("section[aria-labelledby=shipping-groups-heading]"); Array.from(s.querySelectorAll("button")).find((b) => b.innerText.trim() === "Trang sau")?.click(); })()',
  );
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length === 10',
    'group second page',
  );
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("groupPage")'), '2');
  await new Promise((resolve) => setTimeout(resolve, 500));
  const groupQueriesBeforeDraft = groupListQueries.length;
  await browser.setField('Tìm mã hoặc tên nhóm', 'test-group-23');
  await clickOption('shipping-group-active-filter', 'Đang hoạt động');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length',
    ),
    10,
    'Typing group search leaves the applied page unchanged.',
  );
  assert.equal(
    new URLSearchParams(await browser.evaluate('location.search')).get('groupQ'),
    null,
    'Typing group search does not update the URL.',
  );
  assert.equal(
    new URLSearchParams(await browser.evaluate('location.search')).get('groupActive'),
    null,
    'Selecting a group status does not update the URL.',
  );
  assert.equal(
    new URLSearchParams(await browser.evaluate('location.search')).get('groupPage'),
    '2',
    'Draft filters do not reset the applied page.',
  );
  assert.equal(
    groupListQueries.length,
    groupQueriesBeforeDraft,
    'Typing group search does not request the API.',
  );
  await submitSearch('shipping-group-search', false);
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length === 1',
    'group search clamps after the result count shrinks',
  );
  assert.equal(
    groupListQueries.length,
    groupQueriesBeforeDraft + 1,
    'Clicking Search makes exactly one group list request.',
  );
  assert.equal(groupListQueries.at(-1)?.q, 'test-group-23');
  assert.equal(
    groupListQueries.at(-1)?.isActive,
    'true',
    'Search submits the draft status filter together with the query.',
  );
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("groupPage")'), null);
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("localitySize")'), '20');
  await browser.setField('Tìm mã hoặc tên nhóm', 'no-such-group');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length',
    ),
    1,
    'Unsubmitted no-match text leaves the applied group visible.',
  );
  const groupRequestsBeforeClick = groupListQueries.length;
  await clickOption('shipping-group-active-filter', 'Ngừng hoạt động');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    groupListQueries.length,
    groupRequestsBeforeClick,
    'Changing a second group draft filter does not request the API.',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length',
    ),
    1,
    'Draft group status leaves the applied result visible.',
  );
  await submitSearch('shipping-group-search');
  await browser.waitFor(
    'document.body.innerText.includes("Không tìm thấy nhóm vận chuyển phù hợp")',
    'submitted group no-match',
  );
  assert.equal(groupListQueries.length, groupRequestsBeforeClick + 1);
  await clickSectionButton('shipping-groups-heading', 'Xóa bộ lọc');
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length === 10',
    'group filters cleared',
  );

  await browser.navigate(`${targetUrl}?localitySize=20&groupSize=20`);
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 20',
    'locality list state remains independent',
  );
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length === 20',
    'group page-size change',
  );
  assert.equal(
    await browser.evaluate('new URLSearchParams(location.search).get("localitySize")'),
    '20',
    'Group page-size state does not modify locality state.',
  );
  await browser.setField('Tìm mã hoặc tên nhóm', 'no-such-group');
  await clickOption('shipping-group-active-filter', 'Đang hoạt động');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length',
    ),
    20,
    'Unsubmitted no-match text does not filter the applied table.',
  );
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("groupQ")'), null);
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("groupActive")'), null);
  await submitSearch('shipping-group-search');
  await browser.waitFor(
    'document.body.innerText.includes("Không tìm thấy nhóm vận chuyển phù hợp")',
    'submitted group no-match',
  );
  await clickSectionButton('shipping-groups-heading', 'Xóa bộ lọc');
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length === 20',
    'clear group search',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length',
    ),
    20,
    'Clearing group search leaves locality page state unchanged.',
  );
  await browser.navigate(`${targetUrl}?localitySize=20&groupSize=20&groupQ=test-group-23&groupActive=active`);
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length === 1',
    'group active filter',
  );
  const stillIndependent = await browser.evaluate(
    'new URLSearchParams(location.search).get("localitySize") === "20"',
  );
  assert.equal(stillIndependent, true);

  await clickSectionButton('shipping-groups-heading', 'Xóa bộ lọc');
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-groups-heading] tbody tr").length === 20',
    'group filters cleared before resizing',
  );
  await browser.waitFor(
    'document.querySelectorAll("section[aria-labelledby=shipping-locality-heading] tbody tr").length === 20',
    'locality filters cleared before resizing',
  );
  await browser.navigate(targetUrl);
  const mobile = await inspect(360);
  assert.equal(mobile.localityRows, 10);
  assert.equal(mobile.groupRows, 10);
  assert.equal(mobile.localityCards, 0);
  assert.equal(mobile.groupCards, 0);
  const mobileTables = await browser.evaluate(
    `Array.from(document.querySelectorAll('main section table')).map(table => { const container=table.parentElement; return {visible:table.getBoundingClientRect().width>0,scrollable:container.scrollWidth>container.clientWidth,overflow:getComputedStyle(container).overflowX}; })`,
  );
  assert.ok(
    mobileTables.length >= 2 &&
      mobileTables.every((table) => table.visible && table.scrollable && /auto|scroll/.test(table.overflow)),
  );
  assert.equal(mobile.scrollWidth, mobile.width);
  const tablet = await inspect(768);
  assert.equal(tablet.width, 768);
  assert.ok(tablet.scrollWidth <= tablet.width);
  console.log(
    'Admin shipping browser smoke passed: independent table queries, client locality pages (34 TEST_ONLY fixtures), server group pagination mock, combined search/status/rate filters, page reset, empty states and desktop/tablet/mobile layouts. No application DB writes.',
  );
} finally {
  await browser.close();
  apiStub.closeAllConnections();
  await new Promise((resolve) => apiStub.close(resolve));
}
