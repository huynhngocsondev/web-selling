import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.LIST_APP_URL || 'http://localhost:5174';
const apiPort = Number(process.env.LIST_API_PORT || 3002);
const apiUrl = process.env.LIST_API_URL || `http://localhost:${apiPort}`;

let writes = 0;
let legacyProductPagination = false;
const searchRequests = [];
const listRequests = [];
const baseDate = '2026-11-02T10:00:00.000Z';
const id = (number) => number.toString(16).padStart(24, '0');
const categories = [
  {
    id: id(800),
    name: 'Phòng ngủ',
    parentId: null,
    isActive: true,
    canReceiveChild: true,
    children: [{ id: id(801), name: 'Giường ngủ', parentId: id(800), isActive: true, children: [] }],
  },
  ...Array.from({ length: 15 }, (_, index) => ({
    id: id(820 + index),
    name: `Danh mục TEST_ONLY ${index + 1}`,
    parentId: null,
    isActive: true,
    canReceiveChild: true,
    children: [],
  })),
];
const products = Array.from({ length: 23 }, (_, index) => {
  const needle = index === 22;
  return {
    id: id(1000 + index),
    name: needle ? 'Needle Sofa' : `Sofa thử nghiệm ${String(index + 1).padStart(2, '0')}`,
    productCode: needle ? 'NEEDLE-PRODUCT' : `TEST-PRODUCT-${String(index + 1).padStart(2, '0')}`,
    slug: needle ? 'needle-sofa' : `test-sofa-${index + 1}`,
    categoryId: id(801),
    businessStatus: needle ? 'ACTIVE' : index % 2 ? 'ACTIVE' : 'DISCONTINUED',
    images: [],
    startingPriceVnd: '10000',
    hasPriceRange: false,
    description: 'TEST_ONLY',
    variants: [
      {
        id: id(2000 + index),
        sku: needle ? 'NEEDLE-SKU' : `TEST-SKU-${index + 1}`,
        attributes: {},
        priceVnd: '10000',
        isActive: true,
        shippingGroupId: null,
      },
    ],
  };
});
const accounts = Array.from({ length: 23 }, (_, index) => ({
  id: id(3000 + index),
  email: index === 22 ? 'needle@example.test' : `account-${index + 1}@example.test`,
  displayName: index === 22 ? 'Needle Account' : `Tài khoản ${String(index + 1).padStart(2, '0')}`,
  role: index % 2 ? 'CUSTOMER' : 'STAFF',
  isActive: index % 3 !== 0,
  createdAt: baseDate,
}));
const balances = Array.from({ length: 23 }, (_, index) => ({
  variantId: id(4000 + index),
  sku: index === 22 ? 'NEEDLE-STOCK-SKU' : `STOCK-SKU-${index + 1}`,
  productName: index === 22 ? 'Needle stock product' : `Sản phẩm kho ${index + 1}`,
  attributes: {},
  variantActive: index % 2 === 0,
  openingStatus: 'OPENING_RECORDED',
  onHand: '10',
  reserved: '2',
  available: '8',
}));
const pendingBalances = Array.from({ length: 23 }, (_, index) => ({
  variantId: id(15000 + index),
  sku: index === 22 ? 'NEEDLE-PENDING-SKU' : `PENDING-SKU-${index + 1}`,
  productName: index === 22 ? 'Needle pending product' : `Sản phẩm chờ tồn ${index + 1}`,
  attributes: {},
  variantActive: true,
  openingStatus: 'OPENING_PENDING',
  onHand: null,
  reserved: null,
  available: null,
}));
function voucherLines(index) {
  return [
    {
      id: id(5000 + index),
      variantId: id(4000 + index),
      skuSnapshot: index === 22 ? 'NEEDLE-VOUCHER-SKU' : `VOUCHER-SKU-${index + 1}`,
      quantity: '1',
      countSource: '',
      note: '',
    },
  ];
}
const receipts = Array.from({ length: 23 }, (_, index) => ({
  id: id(6000 + index),
  version: 0,
  receiptCode: index === 22 ? 'NEEDLE-RECEIPT' : `REC-TEST-${index + 1}`,
  kind: 'RECEIPT',
  status: index % 2 ? 'POSTED' : 'DRAFT',
  receivedAt: baseDate,
  createdBy: id(900),
  postedBy: null,
  postedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  note: '',
  lines: voucherLines(index),
  createdAt: baseDate,
  updatedAt: baseDate,
}));
const openings = Array.from({ length: 23 }, (_, index) => ({
  id: id(16000 + index),
  version: 0,
  receiptCode: index === 22 ? 'NEEDLE-OPENING' : `OPEN-TEST-${index + 1}`,
  kind: 'OPENING_BALANCE',
  status: 'DRAFT',
  receivedAt: baseDate,
  createdBy: id(900),
  postedBy: null,
  postedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  note: '',
  lines: [
    {
      id: id(16100 + index),
      variantId: id(15000 + index),
      skuSnapshot: index === 22 ? 'NEEDLE-OPENING-SKU' : `OPENING-SKU-${index + 1}`,
      quantity: '1',
      countSource: 'TEST_ONLY',
      note: '',
    },
  ],
  createdAt: baseDate,
  updatedAt: baseDate,
}));
const issues = receipts.map((receipt, index) => ({
  id: id(7000 + index),
  version: 0,
  issueCode: index === 22 ? 'NEEDLE-ISSUE' : `ISS-TEST-${index + 1}`,
  status: index % 2 ? 'POSTED' : 'DRAFT',
  issuedAt: baseDate,
  createdBy: id(900),
  postedBy: null,
  postedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  note: '',
  lines: [
    {
      id: id(7100 + index),
      variantId: id(4000 + index),
      skuSnapshot: index === 22 ? 'NEEDLE-ISSUE-SKU' : `ISSUE-SKU-${index + 1}`,
      quantity: '1',
      note: '',
    },
  ],
  createdAt: baseDate,
  updatedAt: baseDate,
}));
const movements = Array.from({ length: 23 }, (_, index) => ({
  id: id(8000 + index),
  sku: index === 22 ? 'NEEDLE-MOVEMENT-SKU' : `MOVEMENT-SKU-${index + 1}`,
  kind: 'RECEIPT',
  deltaOnHand: '1',
  deltaReserved: '0',
  onHandAfter: '10',
  reservedAfter: '0',
  voucherId: id(9000 + index),
  voucherLineId: id(9100 + index),
  actor: { id: id(900), displayName: 'Nhân viên kiểm thử' },
  createdAt: baseDate,
  reason: null,
}));
const adjustments = Array.from({ length: 23 }, (_, index) => ({
  id: id(10000 + index),
  version: 0,
  adjustmentCode: index === 22 ? 'NEEDLE-ADJUSTMENT' : `ADJ-TEST-${index + 1}`,
  kind: index % 2 ? 'COUNT_ADJUSTMENT' : 'REVERSAL',
  status: index % 2 ? 'POSTED' : 'DRAFT',
  reason: 'TEST_ONLY',
  sourceVoucherId: null,
  sourceLineId: null,
  createdBy: id(900),
  postedBy: null,
  postedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  lines: [
    {
      id: id(11000 + index),
      variantId: id(4000 + index),
      skuSnapshot: index === 22 ? 'NEEDLE-ADJUSTMENT-SKU' : `ADJUSTMENT-SKU-${index + 1}`,
      quantity: '1',
      direction: 'INCREASE',
      physicalGoodsConfirmed: false,
    },
  ],
  createdAt: baseDate,
  updatedAt: baseDate,
}));

function normalized(value) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function paginated(items, url, size = 12) {
  size = Number(url.searchParams.get('limit') || size);
  const totalItems = items.length;
  const totalPages = Math.ceil(totalItems / size);
  const requestedPage = Number(url.searchParams.get('page') || 1);
  const page = totalPages === 0 ? 1 : Math.min(requestedPage, totalPages);
  return { items: items.slice((page - 1) * size, page * size), page, pageSize: size, totalItems, totalPages };
}

function filterText(items, url, key, textOf, size = 12) {
  const query = normalized(url.searchParams.get(key) || '');
  return paginated(
    query ? items.filter((item) => normalized(textOf(item)).includes(query)) : items,
    url,
    size,
  );
}

function orderRow(index) {
  const status = ['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING', 'SHIPPING', 'COMPLETED', 'CANCELLED'][
    index % 6
  ];
  return {
    id: id(12000 + index),
    orderCode: index === 22 ? 'NEEDLE-ORDER' : `ORD-TEST-${index + 1}`,
    status,
    version: 1,
    createdAt: baseDate,
    deadlinePolicyVersion: null,
    simulationProviderId: null,
    paymentExpiresAt: baseDate,
    paymentDueAt: null,
    verificationEndsAt: null,
    subtotalVnd: '10000',
    shippingFeeVnd: '0',
    totalVnd: '10000',
    shippingAddress: {
      recipientName: 'TEST_ONLY Customer',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY',
      localityId: id(13000),
      localityCode: '01',
      localityName: 'TEST_ONLY',
      catalogVersionId: id(14000),
    },
    shippingRateSnapshot: {
      localityId: id(13000),
      localityCode: '01',
      localityName: 'TEST_ONLY',
      catalogVersionId: id(14000),
      baseFeeVnd: '0',
      groupSurchargeVnd: '0',
      totalShippingFeeVnd: '0',
      rateRevision: 0,
      groupRevisions: [],
      assignmentRevisions: [],
    },
    items: [],
    statusHistory: [{ status, at: baseDate, actorId: null, reason: null }],
    paymentSummary: null,
    refundSummary: null,
    financialSummary: {
      receivable: { subtotalVnd: '10000', shippingFeeVnd: '0', totalVnd: '10000' },
      collection: {
        paymentId: null,
        method: null,
        status: null,
        receivedAmountVnd: null,
        allocatedAmountVnd: null,
        providerId: null,
        demoOnly: false,
        dataState: 'AVAILABLE',
      },
      refund: {
        dataState: 'NONE',
        targetAmountVnd: '0',
        refundedAmountVnd: '0',
        remainingAmountVnd: '0',
        records: [],
      },
    },
  };
}
const orders = Array.from({ length: 23 }, (_, index) => orderRow(index));

const apiStub = createServer(async (request, response) => {
  const origin = new URL(applicationUrl).origin;
  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Access-Control-Allow-Credentials', 'true');
  response.setHeader('Vary', 'Origin');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json');
  if (request.method === 'OPTIONS') {
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
    response.writeHead(204);
    response.end();
    return;
  }
  const url = new URL(request.url || '/', apiUrl);
  const customer = request.headers.cookie?.includes('auth.sid=list-customer') ?? false;
  if (request.method !== 'GET') {
    writes += 1;
    response.writeHead(405);
    response.end(JSON.stringify({ error: { code: 'NOT_ALLOWED', message: 'UI smoke blocks writes.' } }));
    return;
  }
  if (
    /^\/api\/(?:admin\/)?(?:catalog\/(?:categories|products)|auth\/admin\/accounts|admin\/inventory\/(?:balances|opening-balances|receipts|issues|movements|adjustments)|admin\/orders|orders)$/.test(
      url.pathname,
    )
  ) {
    listRequests.push({ path: url.pathname, params: Object.fromEntries(url.searchParams) });
  }
  if (url.searchParams.has('q') || url.searchParams.has('sku'))
    searchRequests.push({
      path: url.pathname,
      query: url.searchParams.get('q') ?? url.searchParams.get('sku'),
    });
  if (url.pathname === '/api/auth/me') {
    response.writeHead(200);
    response.end(
      JSON.stringify({
        user: {
          id: id(900),
          email: customer ? 'customer@example.test' : 'admin@example.test',
          displayName: customer ? 'Customer test' : 'Admin test',
          role: customer ? 'CUSTOMER' : 'ADMIN',
        },
      }),
    );
    return;
  }
  if (url.pathname === '/api/auth/csrf') {
    response.writeHead(200);
    response.end(JSON.stringify({ csrfToken: 'list-search-pagination-test-csrf-token' }));
    return;
  }
  if (url.pathname === '/api/cart') {
    response.writeHead(503);
    response.end(
      JSON.stringify({ error: { code: 'CART_UNAVAILABLE', message: 'TEST_ONLY cart response.' } }),
    );
    return;
  }
  if (url.pathname === '/api/admin/catalog/categories') {
    response.writeHead(200);
    response.end(JSON.stringify({ categories }));
    return;
  }
  if (url.pathname === '/api/catalog/categories') {
    response.writeHead(200);
    response.end(JSON.stringify({ categories }));
    return;
  }
  if (url.pathname === '/api/admin/catalog/products') {
    if (legacyProductPagination) url.searchParams.delete('limit');
    let rows = products;
    if (url.searchParams.has('businessStatus'))
      rows = rows.filter((item) => item.businessStatus === url.searchParams.get('businessStatus'));
    if (url.searchParams.has('categoryId'))
      rows = rows.filter((item) => item.categoryId === url.searchParams.get('categoryId'));
    if (url.searchParams.has('variantActive'))
      rows = rows.filter((item) =>
        item.variants.some(
          (variant) => variant.isActive === (url.searchParams.get('variantActive') === 'true'),
        ),
      );
    response.writeHead(200);
    response.end(
      JSON.stringify(
        filterText(
          rows,
          url,
          'q',
          (item) => `${item.name} ${item.productCode} ${item.variants.map((v) => v.sku).join(' ')}`,
        ),
      ),
    );
    return;
  }
  if (url.pathname === '/api/catalog/products') {
    let rows = products.filter((item) => item.businessStatus === 'ACTIVE');
    if (url.searchParams.has('categoryId'))
      rows = rows.filter(
        (item) =>
          item.categoryId === url.searchParams.get('categoryId') ||
          url.searchParams.get('categoryId') === id(800),
      );
    const page = filterText(
      rows,
      url,
      'q',
      (item) => `${item.name} ${item.productCode} ${item.variants.map((v) => v.sku).join(' ')}`,
    );
    response.writeHead(200);
    response.end(
      JSON.stringify({
        ...page,
        items: page.items.map((item) => {
          const summary = { ...item };
          delete summary.description;
          delete summary.variants;
          return summary;
        }),
      }),
    );
    return;
  }
  if (url.pathname === '/api/auth/admin/accounts') {
    let rows = accounts;
    if (url.searchParams.has('role'))
      rows = rows.filter((item) => item.role === url.searchParams.get('role'));
    if (url.searchParams.has('isActive'))
      rows = rows.filter((item) => item.isActive === (url.searchParams.get('isActive') === 'true'));
    const page = filterText(
      rows,
      url,
      'q',
      (item) => `${item.displayName} ${item.email}`,
      Number(url.searchParams.get('limit') || 20),
    );
    response.writeHead(200);
    response.end(
      JSON.stringify({
        accounts: page.items,
        page: page.page,
        limit: page.pageSize,
        totalItems: page.totalItems,
        totalPages: page.totalPages,
      }),
    );
    return;
  }
  if (url.pathname === '/api/admin/inventory/balances') {
    let rows = url.searchParams.get('openingStatus') === 'OPENING_PENDING' ? pendingBalances : balances;
    if (url.searchParams.has('openingStatus'))
      rows = rows.filter((item) => item.openingStatus === url.searchParams.get('openingStatus'));
    if (url.searchParams.has('variantActive'))
      rows = rows.filter((item) => item.variantActive === (url.searchParams.get('variantActive') === 'true'));
    response.writeHead(200);
    response.end(JSON.stringify(filterText(rows, url, 'q', (item) => `${item.sku} ${item.productName}`, 12)));
    return;
  }
  if (url.pathname === '/api/admin/inventory/opening-balances') {
    response.writeHead(200);
    response.end(
      JSON.stringify(
        filterText(
          openings,
          url,
          'q',
          (item) => `${item.receiptCode} ${item.lines.map((line) => line.skuSnapshot).join(' ')}`,
          12,
        ),
      ),
    );
    return;
  }
  if (url.pathname === '/api/admin/inventory/receipts') {
    response.writeHead(200);
    response.end(
      JSON.stringify(
        filterText(
          receipts,
          url,
          'q',
          (item) => `${item.receiptCode} ${item.lines.map((line) => line.skuSnapshot).join(' ')}`,
          12,
        ),
      ),
    );
    return;
  }
  if (url.pathname === '/api/admin/inventory/issues') {
    response.writeHead(200);
    response.end(
      JSON.stringify(
        filterText(
          issues,
          url,
          'q',
          (item) => `${item.issueCode} ${item.lines.map((line) => line.skuSnapshot).join(' ')}`,
          12,
        ),
      ),
    );
    return;
  }
  if (url.pathname === '/api/admin/inventory/movements') {
    response.writeHead(200);
    response.end(JSON.stringify(filterText(movements, url, 'sku', (item) => item.sku, 12)));
    return;
  }
  if (url.pathname === '/api/admin/inventory/adjustments') {
    response.writeHead(200);
    response.end(
      JSON.stringify(
        filterText(
          adjustments,
          url,
          'q',
          (item) => `${item.adjustmentCode} ${item.lines.map((line) => line.skuSnapshot).join(' ')}`,
          12,
        ),
      ),
    );
    return;
  }
  if (/^\/api\/admin\/orders\/[a-f0-9]{24}$/.test(url.pathname)) {
    const order = orders.find((entry) => url.pathname.endsWith(entry.id));
    response.writeHead(order ? 200 : 404);
    response.end(
      JSON.stringify(order ? { order } : { error: { code: 'NOT_FOUND', message: 'Không tìm thấy đơn.' } }),
    );
    return;
  }
  if (url.pathname === '/api/admin/orders' || url.pathname === '/api/orders') {
    let rows = orders;
    if (url.searchParams.has('status'))
      rows = rows.filter((item) => item.status === url.searchParams.get('status'));
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (from) rows = rows.filter((item) => item.createdAt.slice(0, 10) >= from);
    if (to) rows = rows.filter((item) => item.createdAt.slice(0, 10) <= to);
    const page = filterText(
      rows,
      url,
      'q',
      (item) => item.orderCode,
      Number(url.searchParams.get('limit') || (customer ? 10 : 20)),
    );
    response.writeHead(200);
    response.end(
      JSON.stringify({
        orders: page.items,
        page: page.page,
        limit: page.pageSize,
        totalItems: page.totalItems,
        totalPages: page.totalPages,
      }),
    );
    return;
  }
  response.writeHead(404);
  response.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'TEST_ONLY endpoint not found.' } }));
});
await new Promise((resolve, reject) => {
  apiStub.once('error', reject);
  apiStub.listen(apiPort, resolve);
});
const browser = await connectCatalogChrome(applicationUrl);

async function setRole(role) {
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: apiUrl });
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: role === 'CUSTOMER' ? 'list-customer' : 'list-admin',
    url: apiUrl,
    sameSite: 'Lax',
  });
}

async function inspect(route, heading, width = 1280) {
  await browser.setViewport(width, 800);
  await browser.navigate(`${applicationUrl}${route}`);
  await browser.waitFor(`document.body?.innerText.includes(${JSON.stringify(heading)})`, `${route} heading`);
  await browser.waitFor(
    'document.querySelectorAll("input[type=search]").length > 0',
    `${route} search controls`,
  );
  return JSON.parse(
    await browser.evaluate(
      'JSON.stringify({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,body:document.body.innerText})',
    ),
  );
}

async function submitSearch(label, viaEnter = false) {
  if (viaEnter) {
    await browser.evaluate(
      `(() => { const field = Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === ${JSON.stringify(label)})?.control; if (!field) throw new Error('Search field not found: ' + ${JSON.stringify(label)}); field.focus(); field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })); })()`,
    );
  } else {
    await browser.evaluate(
      `(() => { const field = Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === ${JSON.stringify(label)})?.control; const button = field?.form?.querySelector('button[type=submit]'); if (!button) throw new Error('Search button not found for ' + ${JSON.stringify(label)}); button.focus(); button.click(); })()`,
    );
  }
}

async function chooseOption(triggerId, label) {
  await browser.evaluate(`document.getElementById(${JSON.stringify(triggerId)})?.click()`);
  await browser.waitFor('Boolean(document.querySelector("[role=option]"))', `${triggerId} options`);
  await browser.clickText('[role=option]', label);
  await browser.waitFor(
    `document.getElementById(${JSON.stringify(triggerId)})?.innerText.includes(${JSON.stringify(label)})`,
    `${triggerId} selection`,
  );
}

async function openAdminRowMenu(recordLabel) {
  const accessibleName = `Thao tác khác cho ${recordLabel}`;
  await browser.evaluate(
    `(() => { const button = Array.from(document.querySelectorAll('button')).find(item => item.getAttribute('aria-label') === ${JSON.stringify(accessibleName)} && item.getClientRects().length > 0); if (!button) throw new Error('Admin row menu not found: ' + ${JSON.stringify(accessibleName)}); button.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const options = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true }; button.dispatchEvent(new PointerEvent('pointerdown', options)); button.dispatchEvent(new PointerEvent('pointerup', options)); button.dispatchEvent(new MouseEvent('click', options)); })()`,
  );
  await browser.waitFor('Boolean(document.querySelector("[role=menu]"))', `open menu for ${recordLabel}`);
}

async function selectAdminRowMenuAction(recordLabel, actionLabel) {
  await openAdminRowMenu(recordLabel);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('[role="menuitem"]')).some(item => item.innerText.trim() === ${JSON.stringify(actionLabel)})`,
    `menu action ${actionLabel}`,
  );
  await browser.clickText('[role="menuitem"]', actionLabel);
  await browser.waitFor('!document.querySelector("[role=menu]")', 'row menu closes after action');
}

async function pressEnterOn(id) {
  await browser.evaluate(`document.getElementById(${JSON.stringify(id)})?.focus()`);
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await browser.command('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
  await browser.command('Input.dispatchKeyEvent', { type: 'char', text: '\r', unmodifiedText: '\r', ...key });
  await browser.command('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}

async function waitForListRequest(path, expectedCount, label) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (listRequests.filter((item) => item.path === path).length >= expectedCount) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${label}; list requests ${JSON.stringify(listRequests.slice(-8))}.`);
}

try {
  await browser.command('Network.enable');
  await setRole('ADMIN');
  const categoryDesktop = await inspect('/admin/catalog/categories', 'Danh mục');
  assert.ok(categoryDesktop.scrollWidth <= categoryDesktop.width);
  await browser.waitFor('document.querySelectorAll("tbody tr").length === 10', 'category first page');
  await browser.clickText('button', 'Trang sau');
  await browser.waitFor(
    'new URLSearchParams(location.search).get("page") === "2" && document.querySelectorAll("tbody tr").length === 7',
    'category second page',
  );
  await browser.clickText('button', 'Trang trước');
  await browser.waitFor(
    'new URLSearchParams(location.search).get("page") === "1" && document.querySelectorAll("tbody tr").length === 10',
    'category first page restored',
  );
  const categoryRequestsBeforeDraft = listRequests.length;
  const categoryRowsBeforeDraft = await browser.evaluate('document.querySelectorAll("tbody tr").length');
  await browser.setField('Tìm theo tên danh mục', 'not-a-category');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.ok(
    (await browser.evaluate('document.body.innerText')).includes('Giường ngủ'),
    'Typing a category term leaves the applied full tree visible.',
  );
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("q")'), null);
  assert.equal(
    listRequests.length,
    categoryRequestsBeforeDraft,
    'Category draft is client-side only until submit.',
  );
  assert.equal(
    await browser.evaluate('document.querySelectorAll("tbody tr").length'),
    categoryRowsBeforeDraft,
    'Category draft does not filter the table client-side.',
  );
  await submitSearch('Tìm theo tên danh mục', true);
  await browser.waitFor(
    'new URLSearchParams(location.search).get("q") === "not-a-category"',
    'category search via Enter',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Không tìm thấy danh mục phù hợp")',
    'category no-match',
  );
  await browser.evaluate(
    '(() => { const url = new URL(location.href); url.searchParams.delete("q"); history.pushState({}, "", url); dispatchEvent(new PopStateEvent("popstate")); })()',
  );
  await browser.waitFor(
    'new URLSearchParams(location.search).get("q") === null',
    'category history state clears applied search',
  );
  await browser.waitFor(
    'document.getElementById("category-search")?.value === ""',
    'category history state resets draft',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'new URLSearchParams(location.search).get("q") === "not-a-category"',
    'category Back restores URL search',
  );
  await browser.waitFor(
    'document.getElementById("category-search")?.value === "not-a-category"',
    'category Back restores draft',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'new URLSearchParams(location.search).get("q") === null',
    'category Forward restores unfiltered URL',
  );
  await browser.waitFor(
    'document.getElementById("category-search")?.value === ""',
    'category Forward resets draft',
  );
  await browser.clickText('button', 'Xóa bộ lọc');
  await browser.waitFor('new URLSearchParams(location.search).get("q") === null', 'category clear search');

  for (const [route, heading, label, queryKey, expected] of [
    ['/admin/catalog/products', 'Sản phẩm', 'Tìm theo tên, mã hoặc SKU', 'q', 'Needle Sofa'],
    [
      '/admin/accounts',
      'Tài khoản khách hàng và nhân viên',
      'Tìm theo tên hoặc email',
      'q',
      'Needle Account',
    ],
    ['/admin/inventory', 'Quản lý kho', 'Tìm SKU, tên hoặc mã sản phẩm', 'q', 'Needle stock product'],
    [
      '/admin/inventory/opening',
      'Ghi tồn đầu kỳ',
      'Tìm theo SKU, tên hoặc mã sản phẩm',
      'pendingQ',
      'Needle pending product',
    ],
    ['/admin/inventory/receipts', 'Phiếu nhập kho', 'Tìm mã phiếu hoặc SKU', 'q', 'NEEDLE-RECEIPT'],
    ['/admin/inventory/issues', 'Phiếu xuất kho', 'Tìm mã phiếu hoặc SKU', 'q', 'NEEDLE-ISSUE'],
    ['/admin/inventory/movements', 'Lịch sử kho', 'Lọc theo SKU', 'sku', 'NEEDLE-MOVEMENT-SKU'],
    [
      '/admin/inventory/adjustments',
      'Điều chỉnh và đảo phiếu',
      'Tìm mã phiếu hoặc SKU',
      'q',
      'NEEDLE-ADJUSTMENT',
    ],
    ['/admin/orders', 'Quản lý đơn hàng', 'Tìm theo mã đơn', 'q', 'NEEDLE-ORDER'],
  ]) {
    console.log(`Checking ${route}`);
    const desktop = await inspect(route, heading);
    await browser.waitFor('document.querySelectorAll("tbody tr").length > 2', `${route} initial table rows`);
    assert.ok(desktop.scrollWidth <= desktop.width, `${route} desktop overflow`);
    const searchCountBefore = searchRequests.length;
    const listCountBeforeDraft = listRequests.length;
    const rowsBeforeDraft = await browser.evaluate('document.querySelectorAll("tbody tr").length');
    await browser.setField(label, 'needle');
    if (route === '/admin/catalog/products') {
      await browser.setField('Danh mục', id(801));
      await browser.setField('Trạng thái sản phẩm', 'ACTIVE');
      await browser.setField('Trạng thái biến thể', 'true');
    } else if (route === '/admin/accounts') {
      await chooseOption('filter-role', 'Nhân viên');
      await chooseOption('filter-status', 'Đang hoạt động');
    } else if (route === '/admin/orders') {
      await chooseOption('admin-order-status', 'Đã hoàn tất');
      await browser.setField('Tạo từ ngày', '2026-11-02');
      await browser.setField('Tạo đến ngày', '2026-11-02');
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(
      await browser.evaluate(`new URLSearchParams(location.search).get(${JSON.stringify(queryKey)})`),
      null,
      `${route} draft does not change URL before Search`,
    );
    assert.equal(
      searchRequests.length,
      searchCountBefore,
      `${route} draft does not issue a search request before Search`,
    );
    assert.equal(
      listRequests.length,
      listCountBeforeDraft,
      `${route} editing text and filters does not fetch or filter before Search`,
    );
    assert.equal(
      await browser.evaluate('document.querySelectorAll("tbody tr").length'),
      rowsBeforeDraft,
      `${route} draft does not filter the visible list before Search`,
    );

    const endpointForRoute = {
      '/admin/catalog/products': '/api/admin/catalog/products',
      '/admin/accounts': '/api/auth/admin/accounts',
      '/admin/inventory': '/api/admin/inventory/balances',
      '/admin/inventory/opening': '/api/admin/inventory/balances',
      '/admin/inventory/receipts': '/api/admin/inventory/receipts',
      '/admin/inventory/issues': '/api/admin/inventory/issues',
      '/admin/inventory/movements': '/api/admin/inventory/movements',
      '/admin/inventory/adjustments': '/api/admin/inventory/adjustments',
      '/admin/orders': '/api/admin/orders',
    }[route];
    if (route === '/admin/accounts') {
      await browser.clickText('button', 'Trang sau');
      await browser.waitFor(
        'new URLSearchParams(location.search).get("page") === "2" && document.querySelectorAll("tbody tr").length === 10',
        'accounts pagination uses applied filters while draft is pending',
      );
      await waitForListRequest(
        endpointForRoute,
        listRequests.filter((item) => item.path === endpointForRoute && item.params.page !== '2').length + 1,
        'accounts second page request',
      );
      const pagedRequest = [...listRequests].reverse().find((item) => item.path === endpointForRoute);
      assert.equal(pagedRequest?.params.page, '2');
      assert.equal(pagedRequest?.params.q, undefined);
      assert.equal(pagedRequest?.params.role, undefined);
      assert.equal(pagedRequest?.params.isActive, undefined);
      assert.equal(
        await browser.evaluate('document.getElementById("accounts-search")?.value'),
        'needle',
        'Changing page leaves search draft untouched.',
      );
      assert.ok(
        await browser.evaluate('document.getElementById("filter-role")?.innerText.includes("Nhân viên")'),
        'Changing page leaves role draft untouched.',
      );
    }
    if (route === '/admin/orders') {
      const beforeDateEnter = listRequests.length;
      const beforeDateEnterUrl = await browser.evaluate('location.search');
      await pressEnterOn('admin-order-from');
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(
        listRequests.length,
        beforeDateEnter,
        'Enter on a date field does not submit the filter form.',
      );
      assert.equal(
        await browser.evaluate('location.search'),
        beforeDateEnterUrl,
        'Enter on a date field leaves the URL unchanged.',
      );
    }

    const endpointCountBeforeSubmit = listRequests.filter((item) => item.path === endpointForRoute).length;
    await submitSearch(label, route === '/admin/catalog/products');
    await browser.waitFor(
      `new URLSearchParams(location.search).get(${JSON.stringify(queryKey)}) === "needle"`,
      `${route} applied query URL`,
    );
    await waitForListRequest(endpointForRoute, endpointCountBeforeSubmit + 1, `${route} list request`);
    if (route === '/admin/inventory/opening') {
      await browser.waitFor(
        'document.querySelectorAll("section[aria-labelledby=opening-pending-heading] tbody tr").length === 1',
        `${route} applied result count`,
      );
    } else if (route === '/admin/inventory/adjustments') {
      await browser.waitFor(
        'document.querySelectorAll("section[aria-labelledby=adjustments-list-heading] tbody tr").length === 1',
        `${route} applied result count`,
      );
    } else {
      await browser.waitFor(
        'document.querySelectorAll("tbody tr").length === 1',
        `${route} applied result count`,
      );
    }
    await browser.waitFor(
      `document.body.innerText.includes(${JSON.stringify(expected)})`,
      `${route} server search result`,
    );
    const current = JSON.parse(
      await browser.evaluate(
        `JSON.stringify({query:new URLSearchParams(location.search).get(${JSON.stringify(queryKey)}),body:document.body.innerText})`,
      ),
    );
    assert.equal(current.query, 'needle', `${route} query is kept in URL`);
    assert.ok(current.body.includes(expected));
    assert.equal(
      searchRequests.length,
      searchCountBefore + 1,
      `${route} Search submits exactly one query request`,
    );
    assert.equal(
      listRequests.filter((item) => item.path === endpointForRoute).length,
      endpointCountBeforeSubmit + 1,
      `${route} applies the full form in one list request`,
    );
    const appliedRequest = [...listRequests].reverse().find((item) => item.path === endpointForRoute);
    if (route === '/admin/catalog/products') {
      assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("categoryId")'), id(801));
      assert.equal(
        await browser.evaluate('new URLSearchParams(location.search).get("businessStatus")'),
        'ACTIVE',
      );
      assert.equal(
        await browser.evaluate('new URLSearchParams(location.search).get("variantActive")'),
        'true',
      );
      assert.equal(appliedRequest?.params.categoryId, id(801));
      assert.equal(appliedRequest?.params.businessStatus, 'ACTIVE');
      assert.equal(appliedRequest?.params.variantActive, 'true');
      const beforeInputClear = listRequests.filter((item) => item.path === endpointForRoute).length;
      await browser.setField(label, '');
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.equal(
        await browser.evaluate('new URLSearchParams(location.search).get("q")'),
        'needle',
        'Clearing the search input edits only the draft query.',
      );
      assert.equal(
        await browser.evaluate('document.querySelectorAll("tbody tr").length'),
        1,
        'Clearing the search input leaves the applied result visible.',
      );
      assert.equal(
        listRequests.filter((item) => item.path === endpointForRoute).length,
        beforeInputClear,
        'Clearing the search input does not request the API.',
      );
      await browser.evaluate(
        '(() => { history.pushState({}, "", location.pathname); dispatchEvent(new PopStateEvent("popstate")); })()',
      );
      await browser.waitFor(
        'new URLSearchParams(location.search).get("q") === null && document.getElementById("admin-product-search")?.value === ""',
        'product history entry resets all form drafts from its URL',
      );
      await browser.waitFor(
        'document.querySelectorAll("tbody tr").length === 10',
        'product history entry loads default applied filters',
      );
      await browser.evaluate('history.back()');
      await browser.waitFor(
        'new URLSearchParams(location.search).get("q") === "needle" && document.getElementById("admin-product-search")?.value === "needle"',
        'product Back restores applied query and draft',
      );
      await browser.waitFor(
        'new URLSearchParams(location.search).get("categoryId") !== null && document.querySelectorAll("tbody tr").length === 1',
        'product Back restores applied filters and list',
      );
      await browser.evaluate('history.forward()');
      await browser.waitFor(
        'new URLSearchParams(location.search).get("q") === null && document.getElementById("admin-product-search")?.value === ""',
        'product Forward resets the draft to the URL',
      );
      await browser.waitFor(
        'document.querySelectorAll("tbody tr").length === 10',
        'product Forward restores the default applied list',
      );
      await browser.evaluate('history.back()');
      await browser.waitFor(
        'new URLSearchParams(location.search).get("q") === "needle" && document.querySelectorAll("tbody tr").length === 1',
        'product Back restores the filtered list before clear',
      );
      const beforeClear = listRequests.filter((item) => item.path === endpointForRoute).length;
      await browser.clickText('button', 'Xóa bộ lọc');
      await browser.waitFor(
        'new URLSearchParams(location.search).get("q") === null && new URLSearchParams(location.search).get("categoryId") === null && new URLSearchParams(location.search).get("businessStatus") === null && new URLSearchParams(location.search).get("variantActive") === null',
        'clear resets all product filter URL fields',
      );
      await waitForListRequest(endpointForRoute, beforeClear + 1, 'clear product filter request');
      await browser.waitFor(
        'document.querySelectorAll("tbody tr").length === 10',
        'clear restores the first page of products',
      );
      assert.equal(
        listRequests.filter((item) => item.path === endpointForRoute).length,
        beforeClear + 1,
        'Clear submits one default product query.',
      );
    } else if (route === '/admin/accounts') {
      assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("role")'), 'STAFF');
      assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("isActive")'), 'true');
      assert.equal(appliedRequest?.params.role, 'STAFF');
      assert.equal(appliedRequest?.params.isActive, 'true');
      const beforeClear = listRequests.filter((item) => item.path === endpointForRoute).length;
      await browser.clickText('button', 'Xóa bộ lọc');
      await browser.waitFor(
        'new URLSearchParams(location.search).get("q") === null && new URLSearchParams(location.search).get("role") === null && new URLSearchParams(location.search).get("isActive") === null && document.querySelectorAll("tbody tr").length === 10',
        'clear resets account filters and returns to first page',
      );
      assert.equal(
        listRequests.filter((item) => item.path === endpointForRoute).length,
        beforeClear + 1,
        'Clear applies one default account query.',
      );
      assert.equal(
        await browser.evaluate('document.getElementById("accounts-search")?.value'),
        '',
        'Clear resets account text draft.',
      );
      assert.equal(
        await browser.evaluate('document.getElementById("filter-role")?.innerText.includes("Tất cả")'),
        true,
        'Clear resets role draft.',
      );
    } else if (route === '/admin/orders') {
      for (const [key, value] of [
        ['status', 'COMPLETED'],
        ['from', '2026-11-02'],
        ['to', '2026-11-02'],
      ]) {
        assert.equal(
          await browser.evaluate(`new URLSearchParams(location.search).get(${JSON.stringify(key)})`),
          value,
          `Order ${key} filter is applied in the URL.`,
        );
        assert.equal(appliedRequest?.params[key], value, `Order ${key} filter is sent in the same request.`);
      }
      const beforeNoMatch = listRequests.filter((item) => item.path === endpointForRoute).length;
      await browser.setField(label, 'no-such-order');
      await new Promise((resolve) => setTimeout(resolve, 250));
      assert.equal(
        await browser.evaluate('document.body.innerText.includes("NEEDLE-ORDER")'),
        true,
        'Order no-match text remains draft until submitted.',
      );
      assert.equal(
        listRequests.filter((item) => item.path === endpointForRoute).length,
        beforeNoMatch,
        'Order no-match draft does not request the API.',
      );
      await submitSearch(label, false);
      await browser.waitFor(
        'document.body.innerText.includes("Không tìm thấy đơn hàng phù hợp.")',
        'submitted Admin order no-match',
      );
      await waitForListRequest(endpointForRoute, beforeNoMatch + 1, 'Admin order no-match request');
      assert.equal(
        await browser.evaluate(
          'Array.from(document.querySelectorAll("button")).filter((button) => button.innerText.trim() === "Xóa bộ lọc").length',
        ),
        1,
        'The applied filter form is the only clear action when orders are empty.',
      );
      const beforeClear = listRequests.filter((item) => item.path === endpointForRoute).length;
      await browser.clickText('button', 'Xóa bộ lọc');
      await browser.waitFor(
        'new URLSearchParams(location.search).get("q") === null && new URLSearchParams(location.search).get("status") === null && document.querySelectorAll("tbody tr").length === 10',
        'clear Admin order filters and return to page one',
      );
      assert.equal(
        listRequests.filter((item) => item.path === endpointForRoute).length,
        beforeClear + 1,
        'Admin order clear issues one reset request.',
      );
    }
    const mobile = await inspect(`${route}?${queryKey}=needle`, heading, 360);
    assert.equal(mobile.width, 360);
    assert.ok(mobile.scrollWidth <= 360, `${route} mobile overflow`);
    if (route === '/admin/catalog/products') {
      const mobileProductActions = JSON.parse(
        await browser.evaluate(
          `JSON.stringify((() => { const group = Array.from(document.querySelectorAll('[role="group"]')).find(item => item.getAttribute('aria-label') === 'Thao tác Needle Sofa' && item.getClientRects().length > 0); const buttons = group ? Array.from(group.querySelectorAll('a,button')).map(button => { const rect = button.getBoundingClientRect(); return { label: button.getAttribute('aria-label') ?? button.innerText.trim(), left: rect.left, right: rect.right, top: rect.top, width: rect.width, height: rect.height }; }) : []; return { visible: !!group, buttons, viewportWidth: innerWidth }; })())`,
        ),
      );
      assert.equal(
        mobileProductActions.visible,
        true,
        'Product management renders its mobile card action group.',
      );
      assert.equal(
        mobileProductActions.buttons.length,
        2,
        `Mobile active product row shows a primary action and ellipsis menu: ${JSON.stringify(mobileProductActions)}`,
      );
      assert.equal(
        new Set(mobileProductActions.buttons.map((button) => button.top)).size,
        1,
        'Mobile primary action and menu stay on the same row.',
      );
      assert.ok(
        mobileProductActions.buttons.every(
          (button) =>
            button.left >= 0 && button.right <= mobileProductActions.viewportWidth && button.height >= 40,
        ),
        `Mobile product actions fit and have usable hit targets: ${JSON.stringify(mobileProductActions)}`,
      );
    } else {
      const mobileTable = await browser.evaluate(
        `(() => { const table = document.querySelector('main table'); const container = table?.parentElement; return { visible: !!table && table.getBoundingClientRect().width > 0, scrollable: !!container && container.scrollWidth > container.clientWidth, overflow: container ? getComputedStyle(container).overflowX : '' }; })()`,
      );
      assert.ok(
        mobileTable.visible && mobileTable.scrollable && /auto|scroll/.test(mobileTable.overflow),
        `${route} must show a horizontally scrollable table on mobile: ${JSON.stringify(mobileTable)}`,
      );
    }
    assert.equal(
      await browser.evaluate(
        `Array.from(document.querySelectorAll('label')).find((item) => item.innerText.trim() === ${JSON.stringify(label)})?.control?.value`,
      ),
      'needle',
      `${route} loads the applied search into its draft from the URL`,
    );
  }

  await setRole('ADMIN');
  await inspect('/admin/orders?q=ORD-TEST', 'Quản lý đơn hàng');
  await browser.waitFor('document.querySelectorAll("tbody tr").length === 10', 'filtered order first page');
  assert.equal(
    await browser.evaluate(
      'getComputedStyle(document.querySelector("main table").parentElement.parentElement).backgroundColor',
    ),
    'rgb(255, 255, 255)',
    'Order table and footer have a visible surface.',
  );
  await browser.clickText('button', 'Trang sau');
  await browser.waitFor(
    'new URLSearchParams(location.search).get("page") === "2" && document.querySelectorAll("tbody tr").length === 10 && document.querySelector("tbody")?.innerText.includes("ORD-TEST-11")',
    'filtered order second page',
  );
  await browser.evaluate(
    "Array.from(document.querySelectorAll('tbody a')).find(a => a.getAttribute('href')?.startsWith('/admin/orders/')).click()",
  );
  await browser.waitFor(
    'location.pathname.startsWith("/admin/orders/") && document.querySelector("main h1")?.innerText.includes("ORD-TEST-") && Array.from(document.querySelectorAll("main a")).some(a => a.innerText.trim() === "Quản lý đơn hàng")',
    'order detail from filtered page',
  );
  await browser.clickText('a', 'Quản lý đơn hàng');
  await browser.waitFor(
    'location.pathname === "/admin/orders" && new URLSearchParams(location.search).get("q") === "ORD-TEST" && new URLSearchParams(location.search).get("page") === "2" && document.querySelectorAll("tbody tr").length === 10',
    'return to filtered order second page',
  );
  await chooseOption('list-page-size-don-hang-quan-tri', '20');
  await browser.waitFor(
    'new URLSearchParams(location.search).get("limit") === "20" && new URLSearchParams(location.search).get("q") === "ORD-TEST" && !new URLSearchParams(location.search).has("page") && document.querySelectorAll("tbody tr").length === 20',
    'order page size preserves filter and resets page',
  );
  assert.ok(
    listRequests.some(
      (item) =>
        item.path === '/api/admin/orders' && item.params.q === 'ORD-TEST' && item.params.limit === '20',
    ),
  );

  for (const [route, heading, selectId, queryKey, endpoint] of [
    ['/admin/catalog/categories', 'Danh mục', 'list-page-size-danh-muc', 'limit', null],
    [
      '/admin/catalog/products',
      'Sản phẩm',
      'list-page-size-san-pham',
      'limit',
      '/api/admin/catalog/products',
    ],
    ['/admin/inventory', 'Quản lý kho', 'list-page-size-so-du-kho', 'limit', '/api/admin/inventory/balances'],
    [
      '/admin/inventory/receipts',
      'Phiếu nhập kho',
      'list-page-size-phieu-nhap',
      'limit',
      '/api/admin/inventory/receipts',
    ],
    [
      '/admin/inventory/issues',
      'Phiếu xuất kho',
      'list-page-size-phieu-xuat',
      'limit',
      '/api/admin/inventory/issues',
    ],
    [
      '/admin/inventory/movements',
      'Lịch sử kho',
      'list-page-size-lich-su-kho',
      'limit',
      '/api/admin/inventory/movements',
    ],
    [
      '/admin/inventory/adjustments',
      'Điều chỉnh và đảo phiếu',
      'list-page-size-phieu-dieu-chinh',
      'limit',
      '/api/admin/inventory/adjustments',
    ],
    [
      '/admin/inventory/opening',
      'Ghi tồn đầu kỳ',
      'list-page-size-sku-cho-ton-dau-ky',
      'pendingSize',
      '/api/admin/inventory/balances',
    ],
  ]) {
    await inspect(route, heading);
    await browser.waitFor(
      `document.getElementById(${JSON.stringify(selectId)})?.innerText.trim() === '10'`,
      `${route} default page size`,
    );
    const requestStart = listRequests.length;
    await chooseOption(selectId, '20');
    await browser.waitFor(
      `new URLSearchParams(location.search).get(${JSON.stringify(queryKey)}) === '20'`,
      `${route} changed page size`,
    );
    if (endpoint) {
      for (
        let attempt = 0;
        attempt < 100 &&
        !listRequests
          .slice(requestStart)
          .some((item) => item.path === endpoint && item.params.limit === '20');
        attempt += 1
      )
        await new Promise((resolve) => setTimeout(resolve, 25));
      assert.ok(
        listRequests.slice(requestStart).some((item) => item.path === endpoint && item.params.limit === '20'),
        `${route} sends limit to API`,
      );
    }
    if (route === '/admin/inventory/opening') {
      assert.equal(
        await browser.evaluate(
          'document.getElementById("list-page-size-phieu-ton-dau-ky")?.innerText.trim()',
        ),
        '10',
        'Opening list sizes are independent.',
      );
      await chooseOption('list-page-size-phieu-ton-dau-ky', '20');
      await browser.waitFor(
        'new URLSearchParams(location.search).get("pendingSize") === "20" && new URLSearchParams(location.search).get("draftSize") === "20"',
        'independent opening list sizes',
      );
      for (
        let attempt = 0;
        attempt < 100 &&
        !listRequests
          .slice(requestStart)
          .some(
            (item) => item.path === '/api/admin/inventory/opening-balances' && item.params.limit === '20',
          );
        attempt += 1
      )
        await new Promise((resolve) => setTimeout(resolve, 25));
      assert.ok(
        listRequests
          .slice(requestStart)
          .some(
            (item) => item.path === '/api/admin/inventory/opening-balances' && item.params.limit === '20',
          ),
      );
      await browser.navigate(`${applicationUrl}/admin/inventory/opening`);
      await browser.waitFor(
        'document.body.innerText.includes("OPEN-TEST-1")',
        'opening draft row for menu action',
      );
      await selectAdminRowMenuAction('Phiếu OPEN-TEST-1', 'Hủy bản nháp');
      await browser.waitFor(
        'document.body.innerText.includes("Hủy bản nháp tồn đầu kỳ?")',
        'opening cancel menu opens existing confirmation',
      );
      await browser.clickText('button', 'Quay lại');
      await browser.waitFor(
        '!document.body.innerText.includes("Hủy bản nháp tồn đầu kỳ?")',
        'opening cancel confirmation dismisses without mutation',
      );
    } else if (route === '/admin/inventory/adjustments') {
      await browser.navigate(`${applicationUrl}/admin/inventory/adjustments`);
      await browser.waitFor(
        'document.body.innerText.includes("ADJ-TEST-1")',
        'adjustment draft row for menu action',
      );
      await selectAdminRowMenuAction('Phiếu ADJ-TEST-1', 'Hủy bản nháp');
      await browser.waitFor(
        'document.body.innerText.includes("Hủy phiếu đảo?")',
        'adjustment cancel menu opens existing confirmation',
      );
      await browser.clickText('button', 'Quay lại');
      await browser.waitFor(
        '!document.body.innerText.includes("Hủy phiếu đảo?")',
        'adjustment cancel confirmation dismisses without mutation',
      );
    }
  }

  legacyProductPagination = true;
  await inspect('/admin/catalog/products', 'Sản phẩm');
  await browser.waitFor(
    'document.querySelectorAll("tbody tr").length === 12 && document.getElementById("list-page-size-san-pham")?.innerText.trim() === "12"',
    'legacy API page size remains visible',
  );
  assert.ok((await browser.evaluate('document.body.innerText')).includes('Hiển thị 1–12 trên 23 kết quả'));
  legacyProductPagination = false;

  await setRole('ADMIN');
  await inspect('/admin/catalog/products', 'Sản phẩm');
  const productRequestsBeforeRace = listRequests.filter(
    (item) => item.path === '/api/admin/catalog/products',
  ).length;
  const productSearchRequestsBeforeRace = searchRequests.length;
  let delayedProductRequestId = '';
  let resolveDelayedProductRequest;
  const delayedProductRequest = new Promise((resolve) => {
    resolveDelayedProductRequest = resolve;
  });
  browser.on('Fetch.requestPaused', (params) => {
    const requestUrl = new URL(params.request.url);
    if (
      params.request.method === 'GET' &&
      requestUrl.pathname === '/api/admin/catalog/products' &&
      requestUrl.searchParams.get('q') === 'slow-product-query'
    ) {
      delayedProductRequestId = params.requestId;
      resolveDelayedProductRequest(params.requestId);
      return;
    }
    void browser.command('Fetch.continueRequest', { requestId: params.requestId });
  });
  await browser.command('Fetch.enable', {
    patterns: [{ urlPattern: `${apiUrl}/api/admin/catalog/products*`, requestStage: 'Request' }],
  });
  await browser.setField('Tìm theo tên, mã hoặc SKU', 'slow-product-query');
  await submitSearch('Tìm theo tên, mã hoặc SKU', false);
  await delayedProductRequest;
  await browser.setField('Tìm theo tên, mã hoặc SKU', 'needle');
  await submitSearch('Tìm theo tên, mã hoặc SKU', false);
  await browser.waitFor(
    'new URLSearchParams(location.search).get("q") === "needle"',
    'newer product search applied while previous request is paused',
  );
  await browser.waitFor(
    'document.querySelectorAll("tbody tr").length === 1 && document.body.innerText.includes("Needle Sofa")',
    'newer product response displayed',
  );
  await browser.command('Fetch.continueRequest', { requestId: delayedProductRequestId });
  await waitForListRequest(
    '/api/admin/catalog/products',
    productRequestsBeforeRace + 2,
    'both product search requests',
  );
  for (let attempt = 0; attempt < 20; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(
    searchRequests.length,
    productSearchRequestsBeforeRace + 2,
    'Each submitted product query issues one request, with no duplicate.',
  );
  assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("q")'), 'needle');
  assert.equal(
    await browser.evaluate('document.querySelectorAll("tbody tr").length'),
    1,
    'The delayed stale response cannot overwrite the newer list.',
  );
  assert.ok((await browser.evaluate('document.body.innerText')).includes('Needle Sofa'));
  await browser.command('Fetch.disable');

  if (process.env.LIST_ADMIN_ONLY !== '1') {
    await setRole('CUSTOMER');
    const customer = await inspect('/orders', 'Đơn hàng của tôi');
    assert.ok(customer.scrollWidth <= customer.width);
    const customerRequestsBeforeDraft = searchRequests.length;
    await browser.setField('Tìm theo mã đơn', 'needle');
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(
      await browser.evaluate('new URLSearchParams(location.search).get("q")'),
      null,
      'CUSTOMER order draft does not update the URL before Search.',
    );
    assert.equal(
      searchRequests.length,
      customerRequestsBeforeDraft,
      'CUSTOMER order draft does not issue a search request before Search.',
    );
    await submitSearch('Tìm theo mã đơn', false);
    await browser.waitFor('document.body.innerText.includes("NEEDLE-ORDER")', 'CUSTOMER order search');
    const customerQuery = await browser.evaluate('new URLSearchParams(location.search).get("q")');
    assert.equal(customerQuery, 'needle');
    const customerMobile = await inspect('/orders?q=needle', 'Đơn hàng của tôi', 360);
    assert.equal(customerMobile.scrollWidth, 360);
    assert.equal(
      await browser.evaluate('document.getElementById("customer-order-search")?.value'),
      'needle',
      'CUSTOMER order draft follows its URL on direct navigation.',
    );
    const storefront = await inspect('/products', 'Tìm món đồ hợp với không gian sống');
    assert.ok(storefront.scrollWidth <= storefront.width);
    const storefrontRequestsBeforeDraft = searchRequests.length;
    const storefrontListRequestsBeforeDraft = listRequests.filter(
      (item) => item.path === '/api/catalog/products',
    ).length;
    await browser.setField('Tìm theo tên, mã sản phẩm hoặc SKU', 'needle');
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(
      await browser.evaluate('new URLSearchParams(location.search).get("q")'),
      null,
      'Public catalog draft does not update the URL before Search.',
    );
    assert.equal(
      searchRequests.length,
      storefrontRequestsBeforeDraft,
      'Public catalog draft does not issue a search request before Search.',
    );
    assert.equal(
      listRequests.filter((item) => item.path === '/api/catalog/products').length,
      storefrontListRequestsBeforeDraft,
      'Typing public catalog search does not fetch or client-filter results.',
    );
    await browser.setField('Sắp xếp theo', 'price');
    await browser.waitFor(
      'new URLSearchParams(location.search).get("sort") === "price" && new URLSearchParams(location.search).get("q") === null',
      'sort applies independently of a pending search draft',
    );
    await waitForListRequest(
      '/api/catalog/products',
      storefrontListRequestsBeforeDraft + 1,
      'sort-only catalog request',
    );
    const sortRequest = [...listRequests].reverse().find((item) => item.path === '/api/catalog/products');
    assert.equal(sortRequest?.params.sort, 'price');
    assert.equal(sortRequest?.params.q, undefined, 'Changing sort uses the applied query, not pending text.');
    assert.equal(
      searchRequests.length,
      storefrontRequestsBeforeDraft,
      'Sorting does not submit the pending text query.',
    );
    assert.equal(
      await browser.evaluate('Array.from(document.querySelectorAll("input[type=search]"))[0]?.value'),
      'needle',
      'Changing sort preserves the pending text draft.',
    );
    await submitSearch('Tìm theo tên, mã sản phẩm hoặc SKU', false);
    await browser.waitFor(
      'new URLSearchParams(location.search).get("q") === "needle"',
      'public catalog submitted search query',
    );
    await browser.waitFor(
      'document.body.innerText.includes("Needle Sofa")',
      'public catalog submitted search',
    );
    assert.equal(await browser.evaluate('new URLSearchParams(location.search).get("q")'), 'needle');
    assert.equal(
      await browser.evaluate('new URLSearchParams(location.search).get("sort")'),
      'price',
      'Submitting search preserves the separately applied sort.',
    );
    const storefrontRequestsBeforeClear = listRequests.filter(
      (item) => item.path === '/api/catalog/products',
    ).length;
    assert.equal(
      await browser.evaluate(
        'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Xóa bộ lọc")',
      ),
      false,
      'Storefront header has no redundant reset button.',
    );
    await browser.setField('Tìm theo tên, mã sản phẩm hoặc SKU', '  ');
    await submitSearch('Tìm theo tên, mã sản phẩm hoặc SKU', true);
    await browser.waitFor(
      'new URLSearchParams(location.search).get("q") === null && new URLSearchParams(location.search).get("sort") === null && new URLSearchParams(location.search).get("direction") === null && new URLSearchParams(location.search).get("categoryId") === null',
      'public catalog clear resets all applied filters',
    );
    await waitForListRequest(
      '/api/catalog/products',
      storefrontRequestsBeforeClear + 1,
      'clear public catalog filters',
    );
    await browser.waitFor(
      'Array.from(document.querySelectorAll("input[type=search]"))[0]?.value === ""',
      'public catalog clear resets header search draft',
    );
    const storefrontMobile = await inspect('/products?q=needle', 'Tìm món đồ hợp với không gian sống', 360);
    assert.equal(storefrontMobile.scrollWidth, 360);
    assert.equal(
      await browser.evaluate('Array.from(document.querySelectorAll("input[type=search]"))[0]?.value'),
      'needle',
      'Storefront draft follows its URL on direct navigation.',
    );
  }
  assert.equal(writes, 0, 'List browser smoke does not call application mutation APIs.');
  console.log(
    `${process.env.LIST_ADMIN_ONLY === '1' ? 'Admin' : 'Admin/CUSTOMER'} list browser smoke passed at 1280px and 360px with TEST_ONLY API fixtures; request method writes were blocked.`,
  );
} finally {
  await browser.close();
  apiStub.closeAllConnections();
  await new Promise((resolve) => apiStub.close(resolve));
}
