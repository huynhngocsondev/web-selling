import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const devtoolsUrl = process.env.CHROME_DEVTOOLS_URL || 'http://localhost:9222';
const applicationUrl = process.env.AUTH_APP_URL || 'http://localhost:5173';
const adminEmail = process.env.AUTH_SMOKE_ADMIN_EMAIL;
const adminPassword = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
if (!adminEmail || !adminPassword) {
  throw new Error(
    'Set AUTH_SMOKE_ADMIN_EMAIL and AUTH_SMOKE_ADMIN_PASSWORD for the isolated browser fixture.',
  );
}

const targets = await fetch(`${devtoolsUrl}/json/list`).then((response) => response.json());
const page = targets.find((target) => target.type === 'page' && target.url.startsWith(applicationUrl));
if (!page) throw new Error('Open the auth application in the Chrome remote-debugging browser first.');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 0;
const pending = new Map();
const authResponses = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (
    message.method === 'Network.responseReceived' &&
    new URL(message.params.response.url).pathname.startsWith('/api/auth/')
  ) {
    authResponses.push({
      path: new URL(message.params.response.url).pathname,
      status: message.params.response.status,
    });
  }
  if (!message.id || !pending.has(message.id)) return;
  const task = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) task.reject(new Error(message.error.message));
  else task.resolve(message.result);
});

function command(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      reject(new Error(`Chrome command timed out: ${method}`));
    }, 10_000).unref();
  });
}

async function evaluate(expression) {
  const result = await command('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}

async function waitFor(expression, label) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (await evaluate(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const state = await evaluate(`JSON.stringify({
    login: Array.from(document.querySelectorAll('label')).some(label => label.innerText.trim() === 'Email'),
    account: Boolean(document.querySelector('section[aria-labelledby="auth-title"] h1')),
    admin: Array.from(document.querySelectorAll('h2')).some(heading => heading.innerText.trim() === 'Tạo nhân viên'),
    register: Array.from(document.querySelectorAll('label')).some(label => label.innerText.trim() === 'Tên hiển thị'),
    announcements: Array.from(document.querySelectorAll('[role="alert"],[role="status"]')).map(node => node.innerText.trim()),
    fieldErrors: Array.from(document.querySelectorAll('[aria-invalid="true"]')).map(input => ({ label: input.labels?.[0]?.innerText.trim(), messages: input.getAttribute('aria-describedby')?.split(' ').map(id => document.getElementById(id)?.innerText.trim()) })),
  })`);
  throw new Error(
    `Timed out waiting for ${label}; state ${state}; auth responses ${JSON.stringify(authResponses)}.`,
  );
}

async function setInput(labelText, value) {
  await evaluate(`(() => {
    const label = Array.from(document.querySelectorAll('label')).find((candidate) => candidate.innerText.trim() === ${JSON.stringify(labelText)});
    const element = label?.control;
    if (!element) throw new Error('Form field not found.');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function chooseSelect(selector, label) {
  await evaluate(
    `Array.from(document.querySelectorAll('[role="combobox"]')).find(element => element.getAttribute('aria-label') === ${JSON.stringify(selector)}).click()`,
  );
  await waitFor(
    `Array.from(document.querySelectorAll('[role="option"]')).some(option => option.textContent.trim() === ${JSON.stringify(label)})`,
    `${label} select option`,
  );
  await evaluate(
    `Array.from(document.querySelectorAll('[role="option"]')).find(option => option.textContent.trim() === ${JSON.stringify(label)}).click()`,
  );
}

async function pressKey(key, code, windowsVirtualKeyCode) {
  await command('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    windowsVirtualKeyCode,
    nativeVirtualKeyCode: windowsVirtualKeyCode,
  });
  await command('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode,
    nativeVirtualKeyCode: windowsVirtualKeyCode,
  });
}

async function verifyReducedMotionSelect() {
  await command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  try {
    await evaluate('document.getElementById("filter-role").focus()');
    await pressKey('Enter', 'Enter', 13);
    await waitFor(
      'Array.from(document.querySelectorAll("[data-slot=select-content] [role=option]")).some(option => option.getClientRects().length > 0)',
      'keyboard-opened role filter',
    );

    const popupMotion = JSON.parse(
      await evaluate(`(() => {
      const popup = document.querySelector('[data-slot="select-content"]');
      if (!popup) throw new Error('The keyboard-opened Select popup was not found.');
      const style = getComputedStyle(popup);
      const trigger = document.getElementById('filter-role');
      return JSON.stringify({ preference: matchMedia('(prefers-reduced-motion: reduce)').matches, animationName: style.animationName, animationDuration: style.animationDuration, transitionProperty: style.transitionProperty, transitionDuration: style.transitionDuration, triggerTransitionProperty: getComputedStyle(trigger).transitionProperty });
    })()`),
    );
    if (
      !popupMotion.preference ||
      popupMotion.animationName !== 'none' ||
      popupMotion.animationDuration !== '0s' ||
      popupMotion.transitionProperty !== 'none' ||
      popupMotion.triggerTransitionProperty !== 'none'
    ) {
      throw new Error(`Reduced-motion Select popup still animates: ${JSON.stringify(popupMotion)}`);
    }

    await pressKey('ArrowDown', 'ArrowDown', 40);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await pressKey('Enter', 'Enter', 13);
    const keyboardSelection = JSON.parse(
      await evaluate(`JSON.stringify({
      triggerText: document.getElementById('filter-role')?.innerText.trim(),
      activeElement: document.activeElement?.outerHTML.slice(0, 180),
      visibleOptions: Array.from(document.querySelectorAll('[role="option"]')).filter(option => option.getClientRects().length > 0).map(option => ({ text: option.innerText.trim(), selected: option.getAttribute('aria-selected') })),
    })`),
    );
    if (!['Khách hàng', 'Nhân viên'].includes(keyboardSelection.triggerText))
      throw new Error(
        `Keyboard selection did not change the role filter: ${JSON.stringify(keyboardSelection)}`,
      );
    const focusRestored = await evaluate(
      'document.activeElement.id === "filter-role" && document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).boxShadow !== "none"',
    );
    if (!focusRestored)
      throw new Error('Keyboard selection did not return visible focus to the Select trigger.');
  } finally {
    await command('Emulation.setEmulatedMedia', { features: [] });
  }
}

async function login(email, password, expectedPath = '/account') {
  await waitFor(
    'Array.from(document.querySelectorAll("h1")).some(heading => heading.innerText.trim() === "Chào bạn, mời đăng nhập")',
    'login form',
  );
  await setInput('Email', email);
  await setInput('Mật khẩu', password);
  const fieldsMatch = await evaluate(
    `(() => ({ email: Array.from(document.querySelectorAll('label')).find(label => label.innerText.trim() === 'Email').control.value === ${JSON.stringify(email)}, password: Array.from(document.querySelectorAll('label')).find(label => label.innerText.trim() === 'Mật khẩu').control.value === ${JSON.stringify(password)} }))()`,
  );
  if (!fieldsMatch.email || !fieldsMatch.password)
    throw new Error('Labeled login field values did not match the isolated fixture inputs.');
  await evaluate(
    'Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email").control.form.requestSubmit()',
  );
  await waitFor(`location.pathname === ${JSON.stringify(expectedPath)}`, `${expectedPath} role landing`);
  if (expectedPath === '/account')
    await waitFor('document.body.innerText.includes("Chào mừng trở lại")', 'personal account panel');
  if (expectedPath === '/admin')
    await waitFor('document.querySelector("h1")?.innerText === "Tổng quan quản trị"', 'Admin dashboard');
}

try {
  await command('Page.enable');
  await command('Runtime.enable');
  await command('Network.enable');
  await command('Network.clearBrowserCookies');
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await command('Page.navigate', { url: `${applicationUrl}/login` });
  await login(adminEmail, adminPassword, '/admin');
  await command('Page.navigate', { url: `${applicationUrl}/__unknown-admin-route` });
  await waitFor(
    'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
    'ADMIN unknown path replacement',
  );
  await command('Page.navigate', { url: `${applicationUrl}/admin/accounts` });
  await waitFor(
    'document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên"',
    'Admin accounts route',
  );
  await waitFor(
    'Boolean(Array.from(document.querySelectorAll("h2")).find(heading => heading.innerText.trim() === "Tài khoản khách hàng và nhân viên"))',
    'ADMIN controls',
  );

  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const staffEmail = `admin-ui-staff-${unique}@example.test`;
  const staffPassword = `Staff-initial-${unique}`;
  await evaluate(
    'Array.from(document.querySelectorAll("a")).find(link => link.innerText.trim() === "Tổng quan").click()',
  );
  await waitFor(
    'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
    'clean route to create STAFF-form history entry',
  );
  await evaluate(
    'Array.from(document.querySelectorAll("a")).find(link => link.innerText.trim() === "Tài khoản").click()',
  );
  await waitFor(
    'location.pathname === "/admin/accounts" && document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên"',
    'return to accounts through Admin navigation',
  );
  await evaluate(
    'Array.from(document.querySelectorAll("a")).find(link => link.innerText.trim() === "Danh mục").click()',
  );
  await waitFor(
    'location.pathname === "/admin/catalog/categories" && document.querySelector("h1")?.innerText === "Danh mục"',
    'clean route to create Forward history entry',
  );
  await evaluate('history.back()');
  await waitFor(
    'location.pathname === "/admin/accounts" && document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên"',
    'Back to clean account route before STAFF dialog',
  );
  await evaluate(
    'Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Tạo nhân viên").click()',
  );
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Tạo nhân viên"',
    'STAFF creation dialog',
  );
  const roleControl = await evaluate(
    'Array.from(document.querySelectorAll("[role=dialog] label")).some(label => label.innerText.trim() === "Vai trò")',
  );
  if (roleControl) throw new Error('STAFF role is exposed as a client-selectable control.');
  await evaluate(
    'Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Tên hiển thị").control.focus()',
  );
  await pressKey('Tab', 'Tab', 9);
  if ((await evaluate('document.activeElement.labels?.[0]?.innerText.trim()')) !== 'Email')
    throw new Error('Keyboard tab order skipped the email field.');
  const visibleFocus = await evaluate(
    'document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineWidth === "3px"',
  );
  if (!visibleFocus) throw new Error('Keyboard focus ring was not visible.');
  await pressKey('Tab', 'Tab', 9);
  if ((await evaluate('document.activeElement.labels?.[0]?.innerText.trim()')) !== 'Mật khẩu ban đầu')
    throw new Error('Keyboard tab order skipped the password field.');
  await setInput('Tên hiển thị', 'Bản nháp chưa lưu');
  await evaluate('history.forward()');
  await waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'browser Forward blocked while STAFF dialog has a draft',
  );
  assert.equal(
    await evaluate(
      'location.pathname === "/admin/accounts" && document.querySelector("#staff-name")?.value === "Bản nháp chưa lưu" && Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Tạo nhân viên")',
    ),
    true,
    'Forward interception must keep the STAFF dialog, route and draft.',
  );
  await evaluate(
    'Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Quay lại").click()',
  );
  await waitFor(
    '!Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?") && document.querySelector("#staff-name")?.value === "Bản nháp chưa lưu"',
    'continue editing after blocked STAFF Forward',
  );
  await evaluate('history.back()');
  await waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'browser Back blocked while STAFF dialog has a draft',
  );
  assert.equal(
    await evaluate(
      'location.pathname === "/admin/accounts" && document.querySelector("#staff-name")?.value === "Bản nháp chưa lưu"',
    ),
    true,
    'Back interception must keep the STAFF dialog draft.',
  );
  await evaluate(
    'Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Quay lại").click()',
  );
  await waitFor(
    '!Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'continue editing after blocked STAFF Back',
  );
  await evaluate('document.querySelector("[role=dialog] button[aria-label=\\"Đóng hộp thoại\\"]").click()');
  await waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Thay đổi chưa lưu")',
    'STAFF unsaved changes confirmation',
  );
  if ((await evaluate('document.querySelector("#staff-name")?.value')) !== 'Bản nháp chưa lưu')
    throw new Error('STAFF draft was lost after requesting dialog close.');
  await evaluate(
    'Array.from(document.querySelectorAll("[role=dialog] button")).find(button => button.innerText.trim() === "Tiếp tục chỉnh sửa").click()',
  );
  await setInput('Tên hiển thị', 'Nhân viên kiểm thử');
  await setInput('Email', staffEmail);
  await setInput('Mật khẩu ban đầu', staffPassword);
  await command('Network.enable');
  await command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 600,
    downloadThroughput: 1_000_000,
    uploadThroughput: 1_000_000,
  });
  await evaluate(
    'Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Mật khẩu ban đầu").control.form.requestSubmit()',
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  if (
    !(await evaluate(
      'Array.from(Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email").control.form.querySelectorAll("[role=status]")).some(status => status.innerText.includes("Đang tạo nhân viên"))',
    ))
  ) {
    throw new Error('STAFF creation loading state is missing its live-region announcement.');
  }
  await waitFor(
    '!document.querySelector("[role=dialog]") && document.body.innerText.includes("Đã tạo tài khoản nhân viên")',
    'STAFF creation success',
  );
  await command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  const secretVisible = await evaluate(`document.body.innerText.includes(${JSON.stringify(staffPassword)})`);
  if (secretVisible) throw new Error('Initial STAFF password appeared in rendered UI.');
  await waitFor(
    `Array.from(document.querySelectorAll('li')).some(row => row.innerText.includes(${JSON.stringify(staffEmail)}))`,
    'STAFF in account list',
  );

  const adminListed = await evaluate(
    `Array.from(document.querySelectorAll('h2')).find(heading => heading.innerText.trim() === 'Tài khoản khách hàng và nhân viên').closest('section').innerText.includes(${JSON.stringify(adminEmail)})`,
  );
  if (adminListed) throw new Error('ADMIN appeared in the managed account list.');

  await verifyReducedMotionSelect();
  await verifyReducedMotionSelect();
  await chooseSelect('Lọc theo vai trò', 'Khách hàng');
  await waitFor(
    'Array.from(document.querySelectorAll("li")).length > 0 || document.body.innerText.includes("Chưa có tài khoản phù hợp")',
    'CUSTOMER role filter',
  );
  const filteredRoles = await evaluate(
    'JSON.stringify(Array.from(document.querySelectorAll("li")).map(node => node.innerText))',
  );
  if (JSON.parse(filteredRoles).some((rowText) => !rowText.includes('Khách hàng'))) {
    throw new Error('Role filter returned a non-CUSTOMER account.');
  }
  await chooseSelect('Lọc theo vai trò', 'Nhân viên');
  await waitFor(
    `Array.from(document.querySelectorAll('li')).some(row => row.innerText.includes(${JSON.stringify(staffEmail)}))`,
    'STAFF role filter',
  );

  await evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('tr')).find(item => item.getClientRects().length > 0 && item.innerText.includes(${JSON.stringify(staffEmail)}));
    Array.from(row.querySelectorAll('button')).find(button => button.innerText.trim() === 'Vô hiệu hóa').click();
  })()`);
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Vô hiệu hóa tài khoản?"',
    'status confirmation dialog',
  );
  if (
    !(await evaluate(
      `document.querySelector('[role="dialog"]')?.innerText.includes(${JSON.stringify(staffEmail)}) && document.querySelector('[role="dialog"]')?.innerText.includes('phiên hiện tại')`,
    ))
  )
    throw new Error('Status confirmation did not identify the account and access impact.');
  await evaluate(
    'Array.from(document.querySelectorAll("[role=dialog] button")).find(button => button.innerText.trim() === "Vô hiệu hóa tài khoản").focus()',
  );
  const confirmFocusVisible = await evaluate(
    'document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineWidth === "3px"',
  );
  if (!confirmFocusVisible) throw new Error('Keyboard focus ring on status confirmation was not visible.');
  await evaluate('document.activeElement.click()');
  await waitFor(
    `Array.from(document.querySelectorAll('li')).some(row => row.innerText.includes(${JSON.stringify(staffEmail)}) && row.innerText.includes("Đã vô hiệu hóa"))`,
    'staff disabled',
  );
  if ((await evaluate('document.activeElement.innerText.trim()')) !== 'Kích hoạt')
    throw new Error('Focus did not return to the visible account action after disabling STAFF.');
  await chooseSelect('Lọc theo trạng thái', 'Đã vô hiệu hóa');
  await waitFor(
    `Array.from(document.querySelectorAll('li')).some(row => row.innerText.includes(${JSON.stringify(staffEmail)}))`,
    'disabled status filter',
  );
  await evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('tr')).find(item => item.getClientRects().length > 0 && item.innerText.includes(${JSON.stringify(staffEmail)}));
    Array.from(row.querySelectorAll('button')).find(button => button.innerText.trim() === 'Kích hoạt').click();
  })()`);
  await waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Kích hoạt tài khoản?"',
    'reactivation confirmation dialog',
  );
  await evaluate(
    'Array.from(document.querySelectorAll("[role=dialog] button")).find(button => button.innerText.trim() === "Kích hoạt tài khoản").click()',
  );
  await waitFor(
    `Array.from(document.querySelectorAll('li')).some(row => row.innerText.includes(${JSON.stringify(staffEmail)}) && row.innerText.includes("Đang hoạt động"))`,
    'staff reactivated',
  );
  await chooseSelect('Lọc theo trạng thái', 'Tất cả');
  await waitFor(
    `Array.from(document.querySelectorAll('li')).some(row => row.innerText.includes(${JSON.stringify(staffEmail)}))`,
    'all status filter',
  );

  const desktopWidth = await evaluate(
    'JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })',
  );
  const desktop = JSON.parse(desktopWidth);
  if (desktop.document > desktop.viewport) throw new Error('ADMIN desktop layout overflows horizontally.');
  const desktopGeometry = JSON.parse(
    await evaluate(`JSON.stringify({
    viewport: { width: innerWidth, height: innerHeight },
    document: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
    font: getComputedStyle(document.body).fontFamily,
    fields: Array.from(document.querySelectorAll('input,button,[role="combobox"]')).filter(element => element.getClientRects().length).map(element => {
      const rect = element.getBoundingClientRect();
      return { role: element.getAttribute('role') || element.tagName.toLowerCase(), name: element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height, clipped: Boolean(element.closest('[data-radix-portal]')) };
    })
  })`),
  );
  if (
    desktopGeometry.viewport.width !== 1280 ||
    desktopGeometry.document.width > desktopGeometry.viewport.width ||
    desktopGeometry.fields.some(
      (field) =>
        field.left < 0 ||
        field.right > desktopGeometry.viewport.width ||
        field.bottom > desktopGeometry.document.height,
    )
  ) {
    throw new Error(`ADMIN desktop control geometry failed: ${JSON.stringify(desktopGeometry)}`);
  }
  if (process.env.AUTH_ADMIN_DESKTOP_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_ADMIN_DESKTOP_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }

  await command('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 800,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await command('Page.reload', { ignoreCache: true });
  await waitFor(
    'Boolean(Array.from(document.querySelectorAll("h2")).find(heading => heading.innerText.trim() === "Tài khoản khách hàng và nhân viên"))',
    'ADMIN mobile layout',
  );
  await evaluate(
    'Array.from(document.querySelectorAll("h2")).find(heading => heading.innerText.trim() === "Tài khoản khách hàng và nhân viên")?.scrollIntoView({ block: "start" })',
  );
  const mobile = JSON.parse(
    await evaluate(
      'JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })',
    ),
  );
  if (mobile.viewport !== 360 || mobile.document > mobile.viewport)
    throw new Error('ADMIN mobile layout overflows horizontally.');
  const mobileGeometry = JSON.parse(
    await evaluate(`JSON.stringify({
    viewport: { width: innerWidth, height: innerHeight },
    document: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
    font: getComputedStyle(document.body).fontFamily,
    fields: Array.from(document.querySelectorAll('input,button,[role="combobox"]')).filter(element => element.getClientRects().length).map(element => {
      const rect = element.getBoundingClientRect();
      return { name: element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    })
  })`),
  );
  if (
    mobileGeometry.viewport.width !== 360 ||
    mobileGeometry.document.width > mobileGeometry.viewport.width ||
    mobileGeometry.fields.some(
      (field) =>
        field.left < 0 ||
        field.right > mobileGeometry.viewport.width ||
        field.bottom > mobileGeometry.document.height,
    )
  ) {
    throw new Error(`ADMIN mobile control geometry failed: ${JSON.stringify(mobileGeometry)}`);
  }
  if (process.env.AUTH_ADMIN_MOBILE_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_ADMIN_MOBILE_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }

  await waitFor(
    'location.pathname.startsWith("/admin") && Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Đăng xuất")',
    'ADMIN identity and logout in AdminLayout',
  );
  await evaluate(
    'Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Đăng xuất").click()',
  );
  await waitFor(
    'Array.from(document.querySelectorAll("h1")).some(heading => heading.innerText.trim() === "Chào bạn, mời đăng nhập")',
    'signed-out after ADMIN logout',
  );
  await login(staffEmail, staffPassword);
  if (
    await evaluate(
      'Boolean(Array.from(document.querySelectorAll("h2")).find(heading => heading.innerText.trim() === "Tạo nhân viên"))',
    )
  ) {
    throw new Error('STAFF saw ADMIN management controls.');
  }
  await evaluate(
    'Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Đăng xuất").click()',
  );
  await waitFor(
    'Array.from(document.querySelectorAll("h1")).some(heading => heading.innerText.trim() === "Chào bạn, mời đăng nhập")',
    'signed-out after STAFF logout',
  );

  await evaluate(
    'Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Tạo tài khoản").click()',
  );
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Tên hiển thị")',
    'CUSTOMER registration form',
  );
  const customerEmail = `admin-ui-customer-${unique}@example.test`;
  const customerPassword = `Customer-check-${unique}`;
  await setInput('Tên hiển thị', 'Khách hàng kiểm thử');
  await setInput('Email', customerEmail);
  await setInput('Mật khẩu', customerPassword);
  await setInput('Nhập lại mật khẩu', customerPassword);
  await evaluate(
    'Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email").control.form.requestSubmit()',
  );
  await waitFor('document.body.innerText.includes("Tài khoản đã được tạo")', 'CUSTOMER registration');
  await evaluate(
    'Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Đến trang đăng nhập").click()',
  );
  await login(customerEmail, customerPassword, '/account');
  if (
    await evaluate(
      'Boolean(Array.from(document.querySelectorAll("h2")).find(heading => heading.innerText.trim() === "Tạo nhân viên"))',
    )
  ) {
    throw new Error('CUSTOMER saw ADMIN management controls.');
  }
  if (
    await evaluate(
      'Array.from(document.querySelectorAll("a")).some(link => new URL(link.href).pathname === "/admin")',
    )
  ) {
    throw new Error('CUSTOMER Storefront navigation exposed the Admin entry.');
  }
  await command('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 800,
    deviceScaleFactor: 1,
    mobile: true,
  });
  const customerMobile = JSON.parse(
    await evaluate(
      'JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })',
    ),
  );
  if (customerMobile.viewport !== 360 || customerMobile.document > customerMobile.viewport) {
    throw new Error('CUSTOMER mobile layout overflows horizontally.');
  }

  console.log(
    'ADMIN UI STAFF provisioning/status/filter, role visibility, credential redaction, CUSTOMER/STAFF denial UI and desktop/mobile overflow checks passed.',
  );
} finally {
  socket.close();
}
