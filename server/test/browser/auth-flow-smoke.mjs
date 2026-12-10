import { writeFile } from 'node:fs/promises';

const devtoolsUrl = process.env.CHROME_DEVTOOLS_URL || 'http://localhost:9222';
const applicationUrl = process.env.AUTH_APP_URL || 'http://localhost:5173';
const applicationOrigin = new URL(applicationUrl).origin;
const apiOrigin = new URL(process.env.AUTH_API_URL || 'http://localhost:3000').origin;

const targetsResponse = await fetch(`${devtoolsUrl}/json/list`);
if (!targetsResponse.ok) throw new Error('Chrome DevTools endpoint is unavailable.');
const targets = await targetsResponse.json();
const page = targets.find((target) => target.type === 'page' && target.url.startsWith(applicationUrl));
if (!page) throw new Error('Open the auth application in the Chrome remote-debugging browser first.');

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 0;
const pending = new Map();
let nextAuthResponse = null;
const pausedAuthPaths = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.method === 'Fetch.requestPaused') {
    pausedAuthPaths.push(new URL(message.params.request.url).pathname);
    const payload = nextAuthResponse ?? {
      status: 401,
      code: 'ACCOUNT_UNAVAILABLE',
      message: 'Phiên đã hết hạn hoặc tài khoản không còn hoạt động. Vui lòng đăng nhập lại.',
    };
    const responseBody = Buffer.from(
      JSON.stringify({
        error: { code: payload.code, message: payload.message },
      }),
    ).toString('base64');
    void command('Fetch.fulfillRequest', {
      requestId: message.params.requestId,
      responseCode: payload.status,
      responseHeaders: [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'Access-Control-Allow-Origin', value: applicationOrigin },
        { name: 'Access-Control-Allow-Credentials', value: 'true' },
        { name: 'Vary', value: 'Origin' },
      ],
      body: responseBody,
    }).catch(() => undefined);
    return;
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
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await evaluate(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const state = await evaluate(`JSON.stringify({
    title: document.title,
    login: Array.from(document.querySelectorAll('label')).some(label => label.innerText.trim() === 'Email'),
    register: Array.from(document.querySelectorAll('label')).some(label => label.innerText.trim() === 'Tên hiển thị'),
    account: Boolean(document.querySelector('section[aria-labelledby="auth-title"] h1')),
    announcements: Array.from(document.querySelectorAll('[role="alert"],[role="status"]')).map(node => node.innerText.trim()),
    rootHasContent: Boolean(document.querySelector('#root')?.children.length),
  })`);
  throw new Error(
    `Timed out waiting for ${label}; browser state ${state}; intercepted auth paths ${pausedAuthPaths.join(',') || '(none)'}.`,
  );
}

async function fill(selector, value) {
  const expression = `(() => {
    const label = Array.from(document.querySelectorAll('label')).find((candidate) => candidate.innerText.trim() === ${JSON.stringify(selector)});
    const element = label?.control;
    if (!element) throw new Error('Expected form field was not found.');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  })()`;
  await evaluate(expression);
}

async function clickButton(name) {
  await evaluate(`(() => {
    const expected = ${JSON.stringify(name)};
    const button = Array.from(document.querySelectorAll('button,[role="button"]')).find((element) =>
      (element.getAttribute('aria-label') || element.innerText).trim() === expected
    );
    if (!button) throw new Error('Expected button was not found: ' + expected);
    button.click();
  })()`);
}

async function submitFormFor(labelText) {
  await evaluate(`(() => {
    const label = Array.from(document.querySelectorAll('label')).find((candidate) => candidate.innerText.trim() === ${JSON.stringify(labelText)});
    if (!label?.control?.form) throw new Error('Expected labeled form was not found.');
    label.control.form.requestSubmit();
  })()`);
}

async function assertFootnoteContrast(viewportLabel) {
  const result = await evaluate(`(() => {
    const footnote = Array.from(document.querySelectorAll('p')).find((paragraph) =>
      paragraph.innerText.trim() === 'Một không gian được sắp đặt theo cách của bạn.'
    );
    if (!footnote) throw new Error('Auth footnote is not present for contrast verification.');

    const parseColor = (value) => {
      const channels = value.match(/[\\d.]+/g)?.map(Number);
      if (!channels || channels.length < 3) throw new Error('Unsupported computed CSS color: ' + value);
      return { r: channels[0], g: channels[1], b: channels[2], a: channels.length > 3 ? channels[3] : 1 };
    };
    const over = (top, bottom) => {
      const alpha = top.a + bottom.a * (1 - top.a);
      if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
        g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
        b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
        a: alpha,
      };
    };
    const ancestors = [];
    for (let element = footnote; element; element = element.parentElement) ancestors.unshift(element);
    let background = { r: 255, g: 255, b: 255, a: 1 };
    for (const element of ancestors) background = over(parseColor(getComputedStyle(element).backgroundColor), background);

    const foreground = parseColor(getComputedStyle(footnote).color);
    const luminance = ({ r, g, b }) => {
      const linear = (channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    };
    const foregroundLuminance = luminance(foreground);
    const backgroundLuminance = luminance(background);
    const contrast = (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
      (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
    const cssColor = ({ r, g, b }) => 'rgb(' + Math.round(r) + ', ' + Math.round(g) + ', ' + Math.round(b) + ')';
    return {
      textColor: cssColor(foreground),
      backgroundColor: cssColor(background),
      contrast,
      fontSize: getComputedStyle(footnote).fontSize,
    };
  })()`);

  if (result.contrast < 4.5) {
    throw new Error(
      `Auth footnote contrast failed at ${viewportLabel}: ${JSON.stringify(result)}; required at least 4.5:1.`,
    );
  }
  console.log(
    `Auth footnote contrast ${viewportLabel}: ${result.textColor} on ${result.backgroundColor} = ${result.contrast.toFixed(2)}:1 (${result.fontSize}).`,
  );
  return result;
}

try {
  await command('Page.enable');
  await command('Runtime.enable');
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await command('Network.enable');
  await command('Network.clearBrowserCookies');
  nextAuthResponse = {
    status: 503,
    code: 'AUTH_CONFIGURATION_REQUIRED',
    message:
      'Backend chưa có hai session secret độc lập. Chạy npm run setup:auth --workspace=server rồi khởi động lại backend.',
  };
  await command('Fetch.enable', {
    patterns: [{ urlPattern: `${apiOrigin}/api/auth/me*`, requestStage: 'Request' }],
  });
  await command('Page.navigate', { url: `${applicationUrl}/login` });
  await waitFor(
    'Array.from(document.querySelectorAll("[role=alert]")).some(alert => alert.innerText.includes("Dịch vụ tài khoản hiện chưa sẵn sàng"))',
    'service configuration alert',
  );
  const serviceAlert = await evaluate(
    'Array.from(document.querySelectorAll("[role=alert]")).find(alert => alert.innerText.includes("Dịch vụ tài khoản hiện chưa sẵn sàng")).innerText',
  );
  if (!serviceAlert.includes('setup:auth'))
    throw new Error('Service alert omitted the actionable configuration cause.');
  if (process.env.AUTH_SERVICE_ALERT_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_SERVICE_ALERT_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }
  if (process.env.AUTH_SERVICE_ALERT_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_SERVICE_ALERT_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }
  await command('Fetch.disable');
  nextAuthResponse = null;
  await command('Network.clearBrowserCookies');
  await command('Page.reload', { ignoreCache: true });
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Email") || Boolean(document.querySelector("section[aria-labelledby=auth-title] h1"))',
    'auth shell',
  );
  if (
    await evaluate(
      'Boolean(document.querySelector("section[aria-labelledby=auth-title] h1") && document.querySelector("section[aria-labelledby=auth-title]").innerText.includes("Chào mừng trở lại"))',
    )
  ) {
    await clickButton('Đăng xuất');
  }
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Email")',
    'login screen',
  );
  if (
    await evaluate(
      'Array.from(document.querySelectorAll("[role=alert]")).some(alert => alert.innerText.includes("Dịch vụ tài khoản hiện chưa sẵn sàng"))',
    )
  ) {
    throw new Error('Auth service alert remained after the backend became ready.');
  }
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Tạo tài khoản")',
    'registration navigation',
  );
  await waitFor('document.fonts.check("16px \'Be Vietnam Pro\'")', 'self-hosted Vietnamese font');
  const loginAppearance = JSON.parse(
    await evaluate(`JSON.stringify({
    viewport: { width: innerWidth, height: innerHeight },
    document: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
    font: getComputedStyle(document.body).fontFamily,
    emailHeight: Array.from(document.querySelectorAll('label')).find(label => label.innerText.trim() === 'Email').control.getBoundingClientRect().height,
    submitHeight: Array.from(document.querySelectorAll('button')).find(button => button.innerText.trim() === 'Đăng nhập').getBoundingClientRect().height,
    inputRadius: getComputedStyle(Array.from(document.querySelectorAll('label')).find(label => label.innerText.trim() === 'Email').control).borderRadius,
    primaryColor: getComputedStyle(Array.from(document.querySelectorAll('button')).find(button => button.innerText.trim() === 'Đăng nhập')).backgroundColor
  })`),
  );
  if (
    loginAppearance.viewport.width !== 1280 ||
    loginAppearance.document.width > loginAppearance.viewport.width ||
    !loginAppearance.font.includes('Be Vietnam Pro') ||
    loginAppearance.emailHeight !== 48 ||
    loginAppearance.submitHeight !== 48 ||
    loginAppearance.inputRadius !== '8px' ||
    loginAppearance.primaryColor !== 'rgb(36, 89, 77)'
  ) {
    throw new Error(`Desktop login appearance/token geometry failed: ${JSON.stringify(loginAppearance)}`);
  }
  await assertFootnoteContrast('desktop login');
  if (process.env.AUTH_SMOKE_DESKTOP_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_SMOKE_DESKTOP_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }
  await fill('Email', 'viewer@example.test');
  await clickButton('Hiện mật khẩu');
  const revealed = await evaluate(
    'JSON.stringify({ type: Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Mật khẩu").control.type, label: Array.from(document.querySelectorAll("button")).find(button => button.getAttribute("aria-controls") === Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Mật khẩu").control.id).getAttribute("aria-label"), pressed: Array.from(document.querySelectorAll("button")).find(button => button.getAttribute("aria-controls") === Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Mật khẩu").control.id).getAttribute("aria-pressed") })',
  );
  if (revealed !== JSON.stringify({ type: 'text', label: 'Ẩn mật khẩu', pressed: 'true' })) {
    throw new Error('Password reveal control has no accessible state.');
  }
  await clickButton('Ẩn mật khẩu');
  await fill('Email', '');

  await clickButton('Tạo tài khoản');
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Tên hiển thị")',
    'registration screen',
  );
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 560,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const lowViewport = JSON.parse(
    await evaluate(
      'JSON.stringify({ width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth, documentHeight: document.documentElement.scrollHeight, submitBottom: Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Tạo tài khoản").getBoundingClientRect().bottom })',
    ),
  );
  if (
    lowViewport.width !== 1280 ||
    lowViewport.documentWidth > lowViewport.width ||
    (lowViewport.submitBottom > lowViewport.height && lowViewport.documentHeight <= lowViewport.height)
  ) {
    throw new Error(
      'Short desktop viewport clips the registration action instead of allowing natural scroll.',
    );
  }
  await evaluate('window.scrollTo(0, 0)');
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await clickButton('Hiện mật khẩu');
  const registrationReveal = await evaluate(
    'JSON.stringify({ type: Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Mật khẩu").control.type, label: Array.from(document.querySelectorAll("button")).find(button => button.getAttribute("aria-controls") === Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Mật khẩu").control.id).getAttribute("aria-label"), pressed: Array.from(document.querySelectorAll("button")).find(button => button.getAttribute("aria-controls") === Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Mật khẩu").control.id).getAttribute("aria-pressed") })',
  );
  if (registrationReveal !== JSON.stringify({ type: 'text', label: 'Ẩn mật khẩu', pressed: 'true' })) {
    throw new Error('Registration password reveal control has no accessible state.');
  }
  await clickButton('Ẩn mật khẩu');
  if (process.env.AUTH_REGISTER_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_REGISTER_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }
  await submitFormFor('Tên hiển thị');
  await waitFor(
    'Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email")?.control.getAttribute("aria-invalid") === "true"',
    'registration field validation',
  );

  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const email = `browser-${unique}@example.test`;
  const password = `Browser-check-${unique}`;
  await fill('Tên hiển thị', 'Khách kiểm thử');
  await fill('Email', email);
  await fill('Mật khẩu', password);
  await fill('Nhập lại mật khẩu', password);
  await command('Network.enable');
  await command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 600,
    downloadThroughput: 1_000_000,
    uploadThroughput: 1_000_000,
  });
  await submitFormFor('Email');
  await new Promise((resolve) => setTimeout(resolve, 100));
  if (
    !(await evaluate(
      'Array.from(Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email").control.form.querySelectorAll("[role=status]")).some(status => status.innerText.includes("Đang tạo tài khoản"))',
    ))
  ) {
    throw new Error('Registration loading state is missing its live-region announcement.');
  }
  await waitFor('document.body.innerText.includes("Tài khoản đã được tạo")', 'registration success');
  await command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });

  await clickButton('Đến trang đăng nhập');
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Email")',
    'login screen after registration',
  );

  await clickButton('Tạo tài khoản');
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Tên hiển thị")',
    'duplicate registration screen',
  );
  await fill('Tên hiển thị', 'Khách kiểm thử');
  await fill('Email', email);
  await fill('Mật khẩu', password);
  await fill('Nhập lại mật khẩu', password);
  await submitFormFor('Email');
  await waitFor(
    'Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email")?.control.getAttribute("aria-invalid") === "true" && document.body.innerText.includes("Email này đã được đăng ký.")',
    'duplicate email error',
  );
  const duplicateMessage = await evaluate(
    '(() => { const input = Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email").control; return input.getAttribute("aria-describedby").split(" ").map(id => document.getElementById(id)?.innerText.trim()).find(text => text?.startsWith("Email này đã được đăng ký.")); })()',
  );
  if (duplicateMessage !== 'Email này đã được đăng ký.')
    throw new Error('Duplicate registration message was not shown.');

  await clickButton('Đăng nhập');
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Email")',
    'login screen after duplicate check',
  );
  await fill('Email', email);
  await fill('Mật khẩu', 'incorrect-password');
  await command('Network.enable');
  await command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 600,
    downloadThroughput: 1_000_000,
    uploadThroughput: 1_000_000,
  });
  await submitFormFor('Email');
  await new Promise((resolve) => setTimeout(resolve, 100));
  const loadingVisible = await evaluate(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.includes("Đang đăng nhập"))',
  );
  if (!loadingVisible) throw new Error('Login loading state was not announced.');
  const liveLoadingAnnouncement = await evaluate(
    'Array.from(document.querySelectorAll("[role=status]")).some(status => status.innerText.includes("Đang đăng nhập"))',
  );
  if (!liveLoadingAnnouncement)
    throw new Error('Login loading state is missing its live-region announcement.');
  await waitFor(
    'Array.from(document.querySelectorAll("[role=alert]")).some(alert => alert.innerText.includes("Email hoặc mật khẩu không đúng."))',
    'generic credential error',
  );
  const credentialMessage = await evaluate(
    'Array.from(document.querySelectorAll("[role=alert]")).find(alert => alert.innerText.includes("Email hoặc mật khẩu không đúng.")).querySelector("[data-slot=alert-description]").innerText',
  );
  if (credentialMessage !== 'Email hoặc mật khẩu không đúng.')
    throw new Error('Login error disclosed non-generic details.');

  await command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await fill('Mật khẩu', password);
  await submitFormFor('Email');
  await waitFor(
    'Array.from(document.querySelectorAll("[role=alert]")).some(alert => alert.innerText.includes("Chưa kết nối được"))',
    'network error state',
  );
  await command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Đăng nhập")',
    'network request completion',
  );
  await fill('Mật khẩu', password);
  await submitFormFor('Email');
  await waitFor('location.pathname === "/"', 'CUSTOMER login landing');
  await command('Page.navigate', { url: `${applicationUrl}/account` });
  await waitFor(
    'Boolean(document.querySelector("section[aria-labelledby=auth-title] h1"))',
    'login success account route',
  );
  if (process.env.AUTH_ACCOUNT_DESKTOP_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_ACCOUNT_DESKTOP_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }

  const accountCheck = await evaluate(`JSON.stringify({
    role: Array.from(document.querySelectorAll('dt')).find(element => element.innerText.trim() === 'Vai trò')?.nextElementSibling?.innerText,
    secretVisible: document.body.innerText.includes(${JSON.stringify(password)}),
  })`);
  const account = JSON.parse(accountCheck);
  if (account.role !== 'CUSTOMER' || account.secretVisible) {
    throw new Error('Authenticated browser state failed safe-output checks.');
  }

  await command('Page.reload', { ignoreCache: true });
  await waitFor(
    'Boolean(document.querySelector("section[aria-labelledby=auth-title] h1"))',
    'current account after reload',
  );
  await waitFor(
    'Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Đăng xuất")',
    'logout action after account reload',
  );
  await clickButton('Đăng xuất');
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Email")',
    'signed-out screen after logout',
  );
  const logoutMessage = await evaluate('document.body.innerText.includes("Bạn đã đăng xuất.")');
  if (!logoutMessage) throw new Error('Logout confirmation was not shown.');

  await fill('Email', email);
  await fill('Mật khẩu', password);
  await submitFormFor('Email');
  await waitFor(
    'location.pathname === "/account"',
    'second CUSTOMER login returns to protected account route',
  );
  await waitFor(
    'Boolean(document.querySelector("section[aria-labelledby=auth-title] h1"))',
    'second login for expiry UI check',
  );
  nextAuthResponse = {
    status: 401,
    code: 'ACCOUNT_UNAVAILABLE',
    message: 'Phiên đã hết hạn hoặc tài khoản không còn hoạt động. Vui lòng đăng nhập lại.',
  };
  await command('Fetch.enable', {
    patterns: [{ urlPattern: `${apiOrigin}/api/auth/me*`, requestStage: 'Request' }],
  });
  await command('Page.reload', { ignoreCache: true });
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Email") && Array.from(document.querySelectorAll("[role=status]")).some(status => status.innerText.includes("Phiên đã hết hạn"))',
    'expired session guidance',
  );
  await command('Fetch.disable');
  nextAuthResponse = null;

  await command('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 800,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await command('Network.clearBrowserCookies');
  await command('Page.reload', { ignoreCache: true });
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Email") && !Array.from(document.querySelectorAll("[role=status]")).some(status => status.innerText.includes("Phiên đã hết hạn"))',
    'mobile signed-out auth screen',
  );
  const mobileCheck = JSON.parse(
    await evaluate(`JSON.stringify({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    documentHeight: document.documentElement.scrollHeight,
    controls: Array.from(document.querySelectorAll('input,button')).filter(element => element.getClientRects().length).map(element => {
      const rect = element.getBoundingClientRect();
      return { name: element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText, left: rect.left, right: rect.right, bottom: rect.bottom };
    }),
    formOrder: Number(getComputedStyle(document.querySelector('.auth-panel')).order),
    artOrder: Number(getComputedStyle(document.querySelector('.interior-art')).order),
  })`),
  );
  if (
    mobileCheck.viewport !== 360 ||
    mobileCheck.document > mobileCheck.viewport ||
    mobileCheck.controls.some(
      (control) =>
        control.left < 0 ||
        control.right > mobileCheck.viewport ||
        control.bottom > mobileCheck.documentHeight,
    ) ||
    mobileCheck.formOrder >= mobileCheck.artOrder
  ) {
    throw new Error('Mobile layout check failed.');
  }
  if (process.env.AUTH_SMOKE_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_SMOKE_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }

  await fill('Email', email);
  await fill('Mật khẩu', password);
  await submitFormFor('Email');
  await waitFor(
    'location.pathname === "/account"',
    'mobile CUSTOMER login returns to protected account route',
  );
  await waitFor(
    'Boolean(document.querySelector("section[aria-labelledby=auth-title] h1")?.innerText.includes("Chào mừng trở lại"))',
    'mobile current account',
  );
  const mobileAccount = JSON.parse(
    await evaluate(`JSON.stringify({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    controls: Array.from(document.querySelectorAll('input,button')).filter(element => element.getClientRects().length).map(element => {
      const rect = element.getBoundingClientRect();
      return { name: element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText, left: rect.left, right: rect.right, bottom: rect.bottom };
    })
  })`),
  );
  if (
    mobileAccount.viewport !== 360 ||
    mobileAccount.document > mobileAccount.viewport ||
    mobileAccount.controls.some(
      (control) =>
        control.left < 0 || control.right > mobileAccount.viewport || control.bottom > mobileAccount.height,
    )
  ) {
    throw new Error(`Mobile account control geometry failed: ${JSON.stringify(mobileAccount)}`);
  }
  if (process.env.AUTH_ACCOUNT_MOBILE_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_ACCOUNT_MOBILE_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }
  await clickButton('Đăng xuất');
  await waitFor(
    'Array.from(document.querySelectorAll("h1")).some(heading => heading.innerText.trim() === "Chào bạn, mời đăng nhập")',
    'mobile signed-out after logout',
  );
  await clickButton('Tạo tài khoản');
  await waitFor(
    'Array.from(document.querySelectorAll("label")).some(label => label.innerText.trim() === "Tên hiển thị")',
    'mobile registration screen',
  );
  const mobileRegistration = JSON.parse(
    await evaluate(`JSON.stringify({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    font: getComputedStyle(document.body).fontFamily,
    controls: Array.from(document.querySelectorAll('input,button')).filter(element => element.getClientRects().length).map(element => {
      const rect = element.getBoundingClientRect();
      return { name: element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText, left: rect.left, right: rect.right, bottom: rect.bottom };
    }),
    formOrder: Number(getComputedStyle(document.querySelector('.auth-panel')).order),
    artOrder: Number(getComputedStyle(document.querySelector('.interior-art')).order)
  })`),
  );
  if (
    mobileRegistration.viewport !== 360 ||
    mobileRegistration.document > mobileRegistration.viewport ||
    !mobileRegistration.font.includes('Be Vietnam Pro') ||
    mobileRegistration.controls.some(
      (control) =>
        control.left < 0 ||
        control.right > mobileRegistration.viewport ||
        control.bottom > mobileRegistration.height,
    ) ||
    mobileRegistration.formOrder >= mobileRegistration.artOrder
  ) {
    throw new Error(`Mobile registration layout failed: ${JSON.stringify(mobileRegistration)}`);
  }
  await assertFootnoteContrast('mobile registration');
  if (process.env.AUTH_REGISTER_MOBILE_SCREENSHOT) {
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    await writeFile(process.env.AUTH_REGISTER_MOBILE_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }

  console.log(
    `Browser validation, register/duplicate/login/wrong-password/network/loading/current-account/logout/expired-session guidance, safe CUSTOMER output and desktop/mobile layouts passed (1280px desktop; mobile viewport/document width 360px). Expiry UI response was simulated via Chrome DevTools; backend expiry is covered by MongoDB integration tests.`,
  );
} finally {
  socket.close();
}
