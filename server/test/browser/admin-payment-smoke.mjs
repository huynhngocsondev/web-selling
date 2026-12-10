import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const adminCookie = 'TEST_ONLY_ADMIN_PAYMENT_SESSION';
const staffCookie = 'TEST_ONLY_STAFF_PAYMENT_SESSION';
const requestLog = [];
const payment = {
  id: '680000000000000000000010',
  order: {
    id: '680000000000000000000011',
    orderCode: 'TEST_ONLY-ORDER-ADMIN-001',
    status: 'PENDING_PAYMENT',
    version: 0,
    customerId: 'TEST_ONLY-CUSTOMER',
    totalVnd: '100',
    createdAt: '2026-11-03T12:00:00.000Z',
    paymentDueAt: '2026-11-03T12:15:00.000Z',
    verificationEndsAt: '2026-11-03T12:20:00.000Z',
  },
  customerId: 'TEST_ONLY-CUSTOMER',
  method: 'BANK_TRANSFER',
  status: 'PENDING',
  amountDueVnd: '100',
  verifiedReceivedAmountVnd: '100',
  deadlinePolicyVersion: '008_V1',
  paymentDueAt: '2026-11-03T12:15:00.000Z',
  verificationEndsAt: '2026-11-03T12:20:00.000Z',
  settlementTiming: null,
  version: 0,
  attempts: [
    {
      id: '680000000000000000000012',
      attemptId: 'TEST_ONLY-ATTEMPT-001',
      method: 'BANK_TRANSFER',
      status: 'UNKNOWN',
      createdAt: '2026-11-03T12:00:00.000Z',
      submittedAt: null,
      failureCode: null,
    },
  ],
  receipts: [
    {
      id: '680000000000000000000013',
      eventKind: 'VERIFIED_RECEIPT',
      amountVnd: '50',
      currency: 'VND',
      receivedAt: '2026-11-03T12:10:00.000Z',
      notificationReceivedAt: '2026-11-03T12:10:01.000Z',
      verifiedAt: '2026-11-03T12:11:00.000Z',
      claimState: 'UNCLAIMED',
      reasonCode: null,
      orderMemo: 'TEST_ONLY-ORDER-ADMIN-001',
      receivingAccountScope: 'TEST_ONLY_ACCOUNT',
    },
    {
      id: '680000000000000000000015',
      eventKind: 'VERIFIED_RECEIPT',
      amountVnd: '50',
      currency: 'VND',
      receivedAt: '2026-11-03T12:12:00.000Z',
      notificationReceivedAt: '2026-11-03T12:12:01.000Z',
      verifiedAt: '2026-11-03T12:13:00.000Z',
      claimState: 'UNCLAIMED',
      reasonCode: null,
      orderMemo: 'TEST_ONLY-ORDER-ADMIN-001',
      receivingAccountScope: 'TEST_ONLY_ACCOUNT',
    },
    {
      id: '680000000000000000000016',
      eventKind: 'VERIFIED_RECEIPT',
      amountVnd: '25',
      currency: 'VND',
      receivedAt: '2026-11-03T12:14:00.000Z',
      notificationReceivedAt: '2026-11-03T12:14:01.000Z',
      verifiedAt: '2026-11-03T12:14:30.000Z',
      claimState: 'UNCLAIMED',
      reasonCode: null,
      orderMemo: 'TEST_ONLY-ORDER-ADMIN-001',
      receivingAccountScope: 'TEST_ONLY_ACCOUNT',
    },
  ],
  reconciliations: [
    {
      id: '680000000000000000000014',
      status: 'OPEN',
      receiptEventIds: ['680000000000000000000013'],
      amountDueVnd: '100',
      verifiedReceiptTotalVnd: '0',
      surplusVnd: '0',
      expectedOrderVersion: 0,
      createdAt: '2026-11-03T12:16:00.000Z',
      resolvedAt: null,
      version: 0,
    },
  ],
  refunds: [],
};
const refund = {
  id: '680000000000000000000020',
  status: 'PENDING_REVIEW',
  reason: 'PAYMENT_AFTER_CANCELLATION',
  demoOnly: false,
  targetAmountVnd: '100',
  amountRefundedVnd: '0',
  remainingAmountVnd: '100',
  version: 0,
  createdAt: '2026-11-03T12:17:00.000Z',
  refundedAt: null,
  order: {
    id: '680000000000000000000021',
    orderCode: 'TEST_ONLY-CANCELLED-ORDER',
    status: 'CANCELLED',
    version: 2,
  },
  payment: { id: '680000000000000000000022', method: 'BANK_TRANSFER', status: 'PENDING' },
  receiptEventIds: ['680000000000000000000023'],
  transfers: [],
};

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const api = createServer(async (req, res) => {
  requestLog.push(`${req.method} ${req.url}`);
  res.setHeader('Access-Control-Allow-Origin', new URL(applicationUrl).origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const cookie = req.headers.cookie ?? '';
  const admin = cookie.includes(`auth.sid=${adminCookie}`);
  const staff = cookie.includes(`auth.sid=${staffCookie}`);
  if (req.url === '/api/auth/me') {
    json(
      res,
      admin || staff ? 200 : 401,
      admin || staff
        ? {
            user: {
              id: admin ? 'TEST_ONLY_ADMIN' : 'TEST_ONLY_STAFF',
              email: 'fixture@example.test',
              displayName: 'TEST_ONLY',
              role: admin ? 'ADMIN' : 'STAFF',
            },
          }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (req.url === '/api/auth/csrf') {
    json(
      res,
      admin || staff ? 200 : 401,
      admin || staff
        ? { csrfToken: 'TEST_ONLY_ADMIN_CSRF_TOKEN_0123456789' }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (req.method === 'GET' && req.url === '/__test/state') {
    json(res, 200, { requests: requestLog });
    return;
  }
  if (!admin) {
    json(res, staff ? 403 : 401, {
      error: { code: staff ? 'FORBIDDEN' : 'AUTHENTICATION_REQUIRED', message: 'Không có quyền.' },
    });
    return;
  }
  if (req.method === 'GET' && req.url?.startsWith('/api/admin/payments')) {
    requestLog.push(req.url);
    const url = new URL(req.url, 'http://fixture.test');
    const filtered = Boolean(
      url.searchParams.get('q') || url.searchParams.get('status') || url.searchParams.get('method'),
    );
    const totalItems = filtered ? 1 : 25;
    json(
      res,
      200,
      req.url.startsWith('/api/admin/payments/')
        ? { payment }
        : {
            payments: [payment],
            page: Number(url.searchParams.get('page') ?? 1),
            limit: Number(url.searchParams.get('limit') ?? 20),
            totalItems,
            totalPages: Math.ceil(totalItems / Number(url.searchParams.get('limit') ?? 20)),
          },
    );
    return;
  }
  if (req.method === 'POST' && req.url === `/api/admin/payments/${payment.id}/reconciliations`) {
    requestLog.push(req.url);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    assert.deepEqual(payload.receiptEventIds, [
      '680000000000000000000013',
      '680000000000000000000015',
      '680000000000000000000016',
    ]);
    json(res, 200, {
      status: 'SURPLUS_REFUND_REQUIRED',
      reconciliationId: 'TEST_ONLY_RECONCILIATION',
      eligibleTotalVnd: '125',
      excludedReceiptEventIds: [],
      surplusVnd: '25',
    });
    return;
  }
  if (req.method === 'POST' && req.url === `/api/admin/refunds/${refund.id}/events`) {
    requestLog.push(req.url);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    const amount = BigInt(payload.amountVnd);
    const alreadyRefunded = BigInt(refund.amountRefundedVnd);
    const nextAmount = alreadyRefunded + amount;
    refund.amountRefundedVnd = nextAmount.toString();
    refund.remainingAmountVnd = (BigInt(refund.targetAmountVnd) - nextAmount).toString();
    refund.status = nextAmount === BigInt(refund.targetAmountVnd) ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    refund.version += 1;
    refund.refundedAt = refund.status === 'REFUNDED' ? new Date().toISOString() : null;
    refund.transfers.push({
      id: `TEST_ONLY_TRANSFER_EVENT_${refund.transfers.length + 1}`,
      refundCaseId: refund.id,
      amountVnd: amount.toString(),
      reference: payload.transferReference,
      confirmedAt: new Date().toISOString(),
      actorId: 'TEST_ONLY_ADMIN',
    });
    json(res, 200, {
      refundCase: {
        status: refund.status,
        refundCaseId: refund.id,
        amountRefundedVnd: refund.amountRefundedVnd,
        targetAmountVnd: refund.targetAmountVnd,
        version: refund.version,
      },
    });
    return;
  }
  if (req.method === 'GET' && req.url?.startsWith('/api/admin/refunds')) {
    requestLog.push(req.url);
    const url = new URL(req.url, 'http://fixture.test');
    const filtered = Boolean(
      url.searchParams.get('q') || url.searchParams.get('status') || url.searchParams.get('reason'),
    );
    const totalItems = filtered ? 1 : 25;
    const limit = Number(url.searchParams.get('limit') ?? 20);
    json(
      res,
      200,
      req.url.startsWith('/api/admin/refunds/')
        ? { refund }
        : {
            refunds: [refund],
            page: Number(url.searchParams.get('page') ?? 1),
            limit,
            totalItems,
            totalPages: Math.ceil(totalItems / limit),
          },
    );
    return;
  }
  json(res, 404, { error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } });
});

await new Promise((resolve, reject) => {
  api.once('error', reject);
  api.listen(3001, resolve);
});
const browser = await connectCatalogChrome(applicationUrl);

async function waitForRequest(fragment) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const state = await fetch('http://127.0.0.1:3001/__test/state').then((res) => res.json());
    if (state.requests.some((path) => path.includes(fragment))) return state.requests;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const body = await browser.evaluate('document.body.innerText');
  const state = await fetch('http://127.0.0.1:3001/__test/state').then((res) => res.json());
  throw new Error(
    `Timed out waiting for TEST_ONLY API request ${fragment}; requests=${JSON.stringify(state.requests)}; browser body: ${body}`,
  );
}

try {
  await browser.command('Network.enable');
  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: adminCookie,
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/admin/payments`);
  await browser.waitFor(
    '!document.body.innerText.includes("Đang kiểm tra phiên đăng nhập")',
    'Admin session check',
  );
  await browser.waitFor(
    'Boolean(document.querySelector("h1")) || location.pathname === "/admin" || location.pathname === "/login"',
    'Admin route resolution',
  );
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-ORDER-ADMIN-001")',
    'payment fixture load',
  );
  let state = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ path: location.pathname, url: location.search, body: document.body.innerText, width: innerWidth, scrollWidth: document.documentElement.scrollWidth })',
    ),
  );
  assert.ok(
    state.body.includes('Thanh toán'),
    `payment queue route should render; actual content: ${state.body}`,
  );
  assert.equal(state.path, '/admin/payments');
  assert.ok(
    state.body.includes('TEST_ONLY-ORDER-ADMIN-001'),
    `payment fixture was not rendered: ${state.body}`,
  );
  assert.ok(state.body.includes('Chờ xác minh'));
  const initialRequests = requestLog.length;
  const initialUrl = await browser.evaluate('location.href');

  await browser.clickText('button', 'Trang sau');
  await browser.waitFor(
    'location.search.includes("page=2")',
    'payment pagination uses current applied query',
  );
  await waitForRequest('page=2');

  await browser.setField('Tìm theo mã đơn', 'CANCELLED');
  const draftRequests = requestLog.length;
  const draftUrl = await browser.evaluate('location.href');
  assert.ok(draftRequests > initialRequests);
  assert.equal(requestLog.length, draftRequests, 'editing draft search must not send a request');
  assert.equal(await browser.evaluate('location.href'), draftUrl, 'editing draft search must not update URL');
  await browser.evaluate(
    'document.querySelector("#admin-payment-search")?.closest("form")?.querySelector("button[type=submit]")?.focus()',
  );
  await browser.clickText('button', 'Tìm kiếm');
  await browser.waitFor('location.search.includes("q=CANCELLED")', 'submitted payment filter in URL');
  assert.ok((await waitForRequest('q=CANCELLED')).some((path) => path.includes('q=CANCELLED')));
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-ORDER-ADMIN-001")',
    'payment results after applied filter',
  );
  await browser.clickText('button', 'Xóa bộ lọc');
  await browser.waitFor('location.search === ""', 'clear all applied payment filters');
  await waitForRequest('/api/admin/payments?page=1');
  await browser.clickText('a', 'Chi tiết');
  await browser.waitFor('location.pathname.startsWith("/admin/payments/")', 'payment detail');
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Khoản tiền đã nhận")',
    'direct payment detail reload',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor('location.pathname === "/admin/payments"', 'payment detail Back returns to queue');
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'location.pathname.startsWith("/admin/payments/")',
    'payment detail Forward restores detail',
  );
  await browser.waitFor('document.body.innerText.includes("Khoản tiền đã nhận")', 'receipt review list');
  assert.ok((await browser.evaluate('document.body.innerText')).includes('Chưa rõ kết quả'));
  const clickReceipt = async (receiptId) =>
    browser.evaluate(`(() => {
    const input = document.querySelector('input[aria-label="Chọn khoản nhận ${receiptId}"]');
    if (!input) throw new Error('TEST_ONLY receipt checkbox missing: ${receiptId}');
    input.click();
  })()`);
  await clickReceipt('680000000000000000000013');
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("[aria-live] dt")).find((item) => item.innerText.trim() === "Tổng khoản nhận được chọn")?.nextElementSibling?.innerText.trim()',
    ),
    '50 ₫',
  );
  await clickReceipt('680000000000000000000015');
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("[aria-live] dt")).find((item) => item.innerText.trim() === "Tổng khoản nhận được chọn")?.nextElementSibling?.innerText.trim()',
    ),
    '100 ₫',
  );
  await clickReceipt('680000000000000000000016');
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("[aria-live] dt")).find((item) => item.innerText.trim() === "Phần dư")?.nextElementSibling?.innerText.trim()',
    ),
    '25 ₫',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Gửi quyết định đối soát" && !button.disabled)',
    'reconciliation action enabled',
  );
  await browser.clickText('button', 'Gửi quyết định đối soát');
  await waitForRequest('/reconciliations');
  await browser.waitFor(
    'document.body.innerText.includes("Đã ghi nhận quyết định đối soát")',
    'surplus review response',
  );
  assert.equal(
    (await browser.evaluate('document.body.innerText')).includes('Đã thanh toán'),
    false,
    'TEST_ONLY review response is not provider evidence or a payment success display.',
  );
  await browser.navigate(`${applicationUrl}/admin/refunds`);
  await browser.waitFor('location.pathname === "/admin/refunds"', 'admin refund queue');
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-CANCELLED-ORDER")',
    'refund queue result',
  );
  assert.ok((await browser.evaluate('document.body.innerText')).includes('TEST_ONLY-CANCELLED-ORDER'));
  const refundQueueRequests = () =>
    requestLog.filter((entry) => entry.startsWith('GET /api/admin/refunds')).length;
  const initialRefundQueueRequests = refundQueueRequests();
  const initialRefundQueueUrl = await browser.evaluate('location.href');
  await browser.setField('Tìm theo mã đơn', 'CANCELLED');
  assert.equal(
    refundQueueRequests(),
    initialRefundQueueRequests,
    'refund draft search must not request before submit',
  );
  assert.equal(
    await browser.evaluate('location.href'),
    initialRefundQueueUrl,
    'refund draft search must not update URL before submit',
  );
  await browser.evaluate(
    'document.querySelector("#admin-refund-search")?.closest("form")?.querySelector("button[type=submit]")?.focus()',
  );
  await browser.clickText('button', 'Tìm kiếm');
  await browser.waitFor('location.search.includes("q=CANCELLED")', 'applied refund search in URL');
  await waitForRequest('q=CANCELLED');
  await browser.clickText('button', 'Xóa bộ lọc');
  await browser.waitFor('location.search === ""', 'clear applied refund filters');
  await waitForRequest('/api/admin/refunds?page=1');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Trang sau" && !button.disabled)',
    'refund pagination after clear',
  );
  await browser.clickText('button', 'Trang sau');
  await browser.waitFor('location.search.includes("page=2")', 'refund queue pagination');
  await waitForRequest('/api/admin/refunds?page=2');
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-CANCELLED-ORDER")',
    'refund queue page two result',
  );
  await browser.setViewport(360, 800);
  let mobileQueue = JSON.parse(
    await browser.evaluate(
      'JSON.stringify((() => { const table = document.querySelector("main table"); const container = table?.parentElement; return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, tableWidth: table?.getBoundingClientRect().width ?? 0, containerWidth: container?.clientWidth ?? 0, overflow: container ? getComputedStyle(container).overflowX : "", body: document.body.innerText }; })())',
    ),
  );
  assert.equal(mobileQueue.width, 360);
  assert.ok(mobileQueue.scrollWidth <= 360);
  assert.ok(
    mobileQueue.tableWidth > mobileQueue.containerWidth && /auto|scroll/.test(mobileQueue.overflow),
    `Refund queue keeps its table in a local horizontal scroller on mobile: ${JSON.stringify(mobileQueue)}`,
  );
  await browser.setViewport(1280, 800);
  const detailLink = await browser.evaluate(
    `Array.from(document.querySelectorAll("a")).find((item) => new URL(item.href).pathname === ${JSON.stringify(`/admin/refunds/${refund.id}`)})?.href ?? null`,
  );
  assert.ok(detailLink, 'refund detail navigation should be available.');
  await browser.navigate(detailLink);
  await browser.waitFor('location.pathname.startsWith("/admin/refunds/")', 'refund detail route');
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-CANCELLED-ORDER")',
    'refund detail content',
  );
  await browser.navigate(`${applicationUrl}/admin/refunds/${refund.id}`);
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-CANCELLED-ORDER")',
    'refund detail direct URL',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-CANCELLED-ORDER")',
    'refund detail direct reload',
  );
  assert.deepEqual(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).map((button) => button.innerText.trim()).filter((text) => /mở lại đơn|khôi phục tồn|hoàn tồn/i.test(text))',
    ),
    [],
    'refund UI must not offer cancelled-order reopening or stock restoration.',
  );
  await browser.navigate(`${applicationUrl}/admin/refunds`);
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-CANCELLED-ORDER")',
    'refund queue before history detail',
  );
  const historyDetailLink = await browser.evaluate(
    `Array.from(document.querySelectorAll("a")).find((item) => new URL(item.href).pathname === ${JSON.stringify(`/admin/refunds/${refund.id}`)})?.href ?? null`,
  );
  assert.ok(historyDetailLink);
  await browser.navigate(historyDetailLink);
  await browser.waitFor('location.pathname.startsWith("/admin/refunds/")', 'refund history detail');
  await browser.evaluate('history.back()');
  await browser.waitFor('location.pathname === "/admin/refunds"', 'refund detail Back returns to queue');
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'location.pathname.startsWith("/admin/refunds/")',
    'refund detail Forward restores detail',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Ghi nhận lần hoàn thủ công")',
    'refund detail data restored after history',
  );
  await browser.setField('Số tiền đã chuyển (VND)', '10');
  await browser.setField('Mã giao dịch hoàn', 'TEST_ONLY-REFUND-PARTIAL-01');
  await browser.clickText('button', 'Ghi nhận lần hoàn');
  await browser.waitFor(
    'Boolean(document.querySelector("[role=dialog]"))',
    'actual partial transfer confirmation',
  );
  await browser.clickText('button', 'Ghi nhận đã hoàn thành công');
  await browser.waitFor('document.body.innerText.includes("Hoàn một phần")', 'partial refund progress');
  assert.equal((await browser.evaluate('document.body.innerText')).includes('Đã hoàn đủ'), false);
  await browser.setField('Số tiền đã chuyển (VND)', '90');
  await browser.setField('Mã giao dịch hoàn', 'TEST_ONLY-REFUND-FINAL-02');
  await browser.clickText('button', 'Ghi nhận lần hoàn');
  await browser.waitFor('Boolean(document.querySelector("[role=dialog]"))', 'final transfer confirmation');
  await browser.clickText('button', 'Ghi nhận đã hoàn thành công');
  await browser.waitFor(
    'document.body.innerText.includes("Đã hoàn đủ")',
    'refund fully confirmed after target',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-CANCELLED-ORDER")',
    'direct refund detail reload',
  );
  await browser.setViewport(360, 800);
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-CANCELLED-ORDER")',
    'refund detail restored at mobile viewport',
  );
  state = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, body: document.body.innerText })',
    ),
  );
  assert.equal(state.width, 360);
  assert.ok(state.scrollWidth <= 360);
  assert.ok(state.body.includes('TEST_ONLY-CANCELLED-ORDER'));

  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/admin/payments`);
  await browser.waitFor(
    'document.body.innerText.includes("TEST_ONLY-ORDER-ADMIN-001")',
    'payment queue before mobile card check',
  );
  await browser.setViewport(360, 800);
  mobileQueue = JSON.parse(
    await browser.evaluate(
      'JSON.stringify((() => { const table = document.querySelector("main table"); const container = table?.parentElement; return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, tableWidth: table?.getBoundingClientRect().width ?? 0, containerWidth: container?.clientWidth ?? 0, overflow: container ? getComputedStyle(container).overflowX : "" }; })())',
    ),
  );
  assert.equal(mobileQueue.width, 360);
  assert.ok(mobileQueue.scrollWidth <= 360);
  assert.ok(
    mobileQueue.tableWidth > mobileQueue.containerWidth && /auto|scroll/.test(mobileQueue.overflow),
    `Payment table stays in a local horizontal scroller on mobile: ${JSON.stringify(mobileQueue)}`,
  );

  await browser.command('Network.deleteCookies', { name: 'auth.sid', url: applicationUrl });
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value: staffCookie,
    url: applicationUrl,
    sameSite: 'Lax',
  });
  await browser.navigate(`${applicationUrl}/admin/payments`);
  await browser.waitFor(
    '!document.body.innerText.includes("TEST_ONLY-ORDER-ADMIN-001") && !document.body.innerText.includes("Đang kiểm tra phiên đăng nhập")',
    'STAFF receives no protected payment data',
  );
  assert.equal(
    (await browser.evaluate('document.body.innerText')).includes('TEST_ONLY-CANCELLED-ORDER'),
    false,
  );
  assert.equal(requestLog.length > initialRequests, true);
  console.log(
    'Admin payment browser smoke passed with TEST_ONLY API fixtures; no bank/VNPAY/provider evidence was simulated as real.',
  );
} finally {
  await browser.close();
  api.closeAllConnections();
  await new Promise((resolve) => api.close(resolve));
}
