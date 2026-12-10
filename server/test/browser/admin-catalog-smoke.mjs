import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CATALOG_APP_URL || 'http://localhost:5174';
const adminEmail = process.env.AUTH_SMOKE_ADMIN_EMAIL;
const adminPassword = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
if (!adminEmail || !adminPassword)
  throw new Error('Set isolated AUTH_SMOKE_ADMIN_EMAIL and AUTH_SMOKE_ADMIN_PASSWORD.');
const browser = await connectCatalogChrome(applicationUrl);
const screenshotDirectory = process.env.ADMIN_CATALOG_SCREENSHOT_DIR;
const imageTestDirectory = await mkdtemp(join(tmpdir(), 'webselling-admin-catalog-smoke-'));
const imageTestPath = resolve(imageTestDirectory, 'product-image.png');

async function captureScreenshot(name) {
  if (!screenshotDirectory) return;
  await mkdir(screenshotDirectory, { recursive: true });
  const screenshot = await browser.command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(resolve(screenshotDirectory, name), Buffer.from(screenshot.data, 'base64'));
}

async function authenticatedCatalogRequest(path, method = 'GET', payload) {
  const { cookies } = await browser.command('Network.getAllCookies');
  const cookie = cookies
    .filter((item) => item.domain.includes('localhost'))
    .map((item) => `${item.name}=${item.value}`)
    .join('; ');
  assert.ok(cookie, 'Expected the authenticated ADMIN browser cookie for a test-only API request.');
  const origin = new URL(applicationUrl).origin;
  const apiUrl = process.env.AUTH_API_URL || 'http://localhost:3001';
  const csrfResponse = await fetch(`${apiUrl}/api/auth/csrf`, {
    headers: { Origin: origin, Cookie: cookie },
  });
  assert.equal(csrfResponse.status, 200);
  const { csrfToken } = await csrfResponse.json();
  const headers = { Origin: origin, Cookie: cookie };
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRF-Token'] = csrfToken;
  }
  return fetch(`${apiUrl}${path}`, {
    method,
    headers,
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}

async function assertCategoryDialogGeometry(label, mobile = false) {
  const geometry = await browser.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const bounds = dialog?.getBoundingClientRect();
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    return bounds ? {
      left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height,
      viewportWidth: innerWidth, viewportHeight: innerHeight,
      documentWidth: document.documentElement.scrollWidth,
      backdropFilter: getComputedStyle(overlay).backdropFilter,
    } : null;
  })()`);
  assert.ok(geometry, `${label}: dialog should be open.`);
  assert.ok(
    geometry.width <= geometry.viewportWidth - 32,
    `${label}: dialog must fit viewport width: ${JSON.stringify(geometry)}`,
  );
  assert.ok(
    geometry.documentWidth <= geometry.viewportWidth,
    `${label}: page must not overflow horizontally: ${JSON.stringify(geometry)}`,
  );
  assert.match(geometry.backdropFilter, /blur/i, `${label}: modal backdrop must be blurred.`);
  if (mobile) {
    assert.ok(
      geometry.height <= geometry.viewportHeight - 32,
      `${label}: dialog must fit mobile height: ${JSON.stringify(geometry)}`,
    );
    assert.equal(
      await browser.evaluate(
        'getComputedStyle(document.querySelector("[data-slot=dialog-content]")).overflowY',
      ),
      'auto',
    );
  } else {
    assert.ok(
      geometry.width >= 480 && geometry.width <= 560,
      `${label}: desktop dialog width should be 480–560px: ${JSON.stringify(geometry)}`,
    );
    assert.ok(
      Math.abs(geometry.left + geometry.width / 2 - geometry.viewportWidth / 2) < 2,
      `${label}: dialog should be horizontally centered.`,
    );
    assert.ok(
      Math.abs(geometry.top + geometry.height / 2 - geometry.viewportHeight / 2) < 2,
      `${label}: dialog should be vertically centered.`,
    );
  }
}

async function clickCategoryAction(categoryName, actionName) {
  if (actionName === 'Sửa') {
    const clicked = await browser.evaluate(`(() => {
      const group = Array.from(document.querySelectorAll('[role="group"]')).find(item => item.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${categoryName}`)});
      const button = group && Array.from(group.querySelectorAll('button')).find(item => item.innerText.trim() === 'Sửa');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(clicked, true, `Could not find Sửa for category ${categoryName}.`);
    return;
  }
  const triggerLabel = `Thao tác khác cho ${categoryName}`;
  await browser.evaluate(
    `(() => { const button = document.querySelector(${JSON.stringify(`button[aria-label="${triggerLabel}"]`)}); if (!button) throw new Error('Row action menu not found: ' + ${JSON.stringify(categoryName)}); button.click(); })()`,
  );
  await browser.waitFor(
    `document.querySelector('[role="menu"]')?.innerText.includes(${JSON.stringify(actionName)})`,
    `category menu item ${actionName}`,
  );
  await browser.clickText('[role="menuitem"]', actionName);
}

async function selectProductCategory(name) {
  await browser.clickText('button', 'Chọn danh mục');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Chọn danh mục"',
    'product category picker',
  );
  await browser.setField('Tìm theo tên hoặc đường dẫn danh mục', name);
  await browser.clickText('button', 'Tìm kiếm');
  await browser.waitFor(
    `Array.from(document.querySelectorAll("[role=dialog] tr")).some(row => row.innerText.includes(${JSON.stringify(name)}))`,
    `search result for category ${name}`,
  );
  await browser.evaluate(
    `(() => { const row = Array.from(document.querySelectorAll('[role="dialog"] tr')).find(item => item.innerText.includes(${JSON.stringify(name)})); const button = row && Array.from(row.querySelectorAll('button')).find(item => item.innerText.trim() === 'Chọn'); if (!button) throw new Error('Selectable category row not found: ' + ${JSON.stringify(name)}); button.click(); })()`,
  );
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'product category selected');
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/login`);
  await browser.waitFor(
    'Array.from(document.querySelectorAll("h1")).some(heading => heading.innerText.includes("mời đăng nhập"))',
    'login form',
  );
  await browser.setField('Email', adminEmail);
  await browser.setField('Mật khẩu', adminPassword);
  await browser.evaluate(
    'Array.from(document.querySelectorAll("label")).find(label => label.innerText.trim() === "Email").control.form.requestSubmit()',
  );
  await browser.waitFor(
    'location.pathname === "/admin" && document.querySelector("h1")?.innerText === "Tổng quan quản trị"',
    'ADMIN dashboard authentication',
  );
  await captureScreenshot('admin-dashboard-desktop.png');
  await browser.setViewport(360);
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-dashboard-mobile.png');
  await browser.setViewport(1280);
  await browser.navigate(`${applicationUrl}/admin/accounts`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Tài khoản khách hàng và nhân viên" && Array.from(document.querySelectorAll("button")).some(button => button.innerText.trim() === "Tạo nhân viên")',
    'ADMIN account management route',
  );

  await browser.navigate(`${applicationUrl}/admin/catalog/categories`);
  await browser.waitFor('document.querySelector("h1")?.innerText === "Danh mục"', 'ADMIN category tree');
  const unique = `browser-${Date.now()}`;
  let rootName = `Danh mục ${unique}`;
  let childName = `Nhánh ${unique}`;
  await browser.clickText('button', 'Tạo danh mục gốc');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Tạo danh mục gốc"',
    'root category dialog',
  );
  await assertCategoryDialogGeometry('desktop root-create dialog');
  await captureScreenshot('category-modal-root-desktop.png');
  await browser.pressKey('Tab', 'Tab', 9);
  assert.equal(
    await browser.evaluate(
      'document.querySelector("[role=dialog]")?.contains(document.activeElement) && document.activeElement.matches(":focus-visible")',
    ),
    true,
    'Keyboard focus must remain visible inside the modal.',
  );
  assert.equal(
    await browser.evaluate('Boolean(document.querySelector("[role=dialog] #category-parent"))'),
    false,
    'Root creation must not require choosing a parent.',
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("form")).every(form => Boolean(form.closest("[role=dialog]")))',
    ),
    true,
    'Category form must only render inside the modal.',
  );
  await browser.setField('Tên danh mục', rootName);
  await browser.pressKey('Escape', 'Escape', 27);
  await browser.waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Thay đổi chưa lưu")',
    'unsaved root data confirmation',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#category-name")?.value'),
    rootName,
    'Unsaved value must survive a close attempt.',
  );
  await browser.clickText('button', 'Tiếp tục chỉnh sửa');
  assert.equal(
    await browser.evaluate('document.querySelector("#category-name")?.value'),
    rootName,
    'Continue editing must preserve the draft.',
  );
  await browser.clickText('button', 'Tạo danh mục');
  await browser.waitFor(
    '!document.querySelector("[role=dialog]")',
    'root category dialog closes after successful save',
  );
  await browser.waitFor(
    'document.activeElement.id === "create-root-category"',
    'root dialog focus returns to its trigger',
  );
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(rootName)})`, 'new root category');
  await browser.waitFor(
    `Array.from(document.querySelectorAll('tr, li')).some(item => item.innerText.includes(${JSON.stringify(rootName)}))`,
    'new root category row',
  );
  await clickCategoryAction(rootName, 'Thêm danh mục con');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Thêm danh mục con"',
    'desktop child category dialog',
  );
  await assertCategoryDialogGeometry('desktop child-create dialog');
  await captureScreenshot('category-modal-child-desktop.png');
  assert.equal(
    await browser.evaluate(
      `document.querySelector("[role=dialog]")?.innerText.includes(${JSON.stringify(rootName)})`,
    ),
    true,
    'Child dialog must show its fixed parent name.',
  );
  assert.equal(
    await browser.evaluate('Boolean(document.querySelector("[role=dialog] #category-parent"))'),
    false,
    'Child creation must not ask users to choose its parent again.',
  );
  await browser.setField('Tên danh mục', childName);
  await browser.clickText('button', 'Tạo danh mục');
  await browser.waitFor(
    '!document.querySelector("[role=dialog]")',
    'child dialog closes after successful save',
  );
  await browser.waitFor(
    `document.activeElement.closest('[role="group"]')?.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${rootName}`)}`,
    'child dialog focus returns to its parent action group',
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(childName)})`,
    'new child category',
  );
  assert.equal(
    await browser.evaluate(
      `(() => { const group = Array.from(document.querySelectorAll('[role="group"]')).find(item => item.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${childName}`)}); return group && Array.from(group.querySelectorAll('button')).some(button => button.innerText.trim() === 'Thêm danh mục con'); })()`,
    ),
    false,
    'Level-two category must not expose an add-child control.',
  );

  await clickCategoryAction(childName, 'Sửa');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Sửa danh mục"',
    'desktop child edit dialog',
  );
  await captureScreenshot('category-modal-edit-desktop.png');
  assert.equal(
    await browser.evaluate('document.querySelector("#category-name")?.value'),
    childName,
    'Child edit must be prefilled.',
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelector("#category-parent")?.innerText.includes(${JSON.stringify(rootName)})`,
    ),
    true,
    'Edit must retain the selected parent.',
  );
  assert.equal(
    await browser.evaluate('Boolean(document.querySelector("[role=dialog] input[type=checkbox]"))'),
    false,
    'Edit does not add fields outside the existing category rules.',
  );
  const renamedChildName = `Nhánh đã sửa ${unique}`;
  await browser.setField('Tên danh mục', renamedChildName);
  await browser.clickText('button', 'Lưu thay đổi');
  await browser.waitFor(
    '!document.querySelector("[role=dialog]")',
    'child edit closes after successful save',
  );
  await browser.waitFor(
    `document.activeElement.closest('[role="group"]')?.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${renamedChildName}`)}`,
    'child edit focus returns to its updated row action group',
  );
  const childEditFocus = await browser
    .evaluate(
      'JSON.stringify({ id: document.activeElement.id, text: document.activeElement.innerText, group: document.activeElement.closest("[role=group]")?.getAttribute("aria-label"), tag: document.activeElement.tagName })',
    )
    .then(JSON.parse);
  assert.equal(
    childEditFocus.group,
    `Thao tác ${renamedChildName}`,
    'Child edit close must return focus to its updated row action group.',
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(renamedChildName)})`,
    'updated child category',
  );
  childName = renamedChildName;

  await clickCategoryAction(rootName, 'Sửa');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Sửa danh mục"',
    'desktop root edit dialog',
  );
  await assertCategoryDialogGeometry('desktop root-edit dialog');
  assert.equal(
    await browser.evaluate('document.querySelector("#category-name")?.value'),
    rootName,
    'Root edit must be prefilled.',
  );
  assert.equal(
    await browser.evaluate('Boolean(document.querySelector("[role=dialog] #category-parent"))'),
    false,
    'Root with children must remain at root level.',
  );
  const renamedRootName = `Danh mục đã sửa ${unique}`;
  await browser.setField('Tên danh mục', renamedRootName);
  await browser.clickText('button', 'Lưu thay đổi');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'root edit closes after successful save');
  await browser.waitFor(
    `document.activeElement.closest('[role="group"]')?.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${renamedRootName}`)}`,
    'root edit focus returns to updated row action group',
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(renamedRootName)})`,
    'updated root category',
  );
  rootName = renamedRootName;

  const conflictRootName = `Danh mục có sản phẩm ${unique}`;
  await browser.clickText('button', 'Tạo danh mục gốc');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Tạo danh mục gốc"',
    'conflict root dialog',
  );
  await browser.setField('Tên danh mục', conflictRootName);
  await browser.clickText('button', 'Tạo danh mục');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'conflict root saved');
  const categoriesResponse = await authenticatedCatalogRequest('/api/admin/catalog/categories');
  assert.equal(categoriesResponse.status, 200);
  const categoriesBody = await categoriesResponse.json();
  const conflictRoot = categoriesBody.categories.find((category) => category.name === conflictRootName);
  assert.ok(conflictRoot, 'Conflict root should be returned by the live Admin API.');
  await clickCategoryAction(conflictRootName, 'Thêm danh mục con');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Thêm danh mục con"',
    'child dialog before concurrent parent change',
  );
  const conflictChildName = `Nhánh bị chặn ${unique}`;
  await browser.setField('Tên danh mục', conflictChildName);
  const competingProduct = await authenticatedCatalogRequest('/api/admin/catalog/products', 'POST', {
    name: `Sản phẩm chiếm danh mục ${unique}`,
    productCode: `CAT-DIALOG-${Date.now()}`,
    slug: `san-pham-dialog-${Date.now()}`,
    categoryId: conflictRoot.id,
    description: 'Fixture để kiểm thử conflict trên database _test.',
    businessStatus: 'ACTIVE',
    images: [],
  });
  assert.equal(competingProduct.status, 201, 'The competing product is added through the real API in _test.');
  await browser.clickText('button', 'Tạo danh mục');
  await browser.waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Hãy chuyển sản phẩm sang danh mục lá khác")',
    'child conflict feedback inside dialog',
  );
  await captureScreenshot('category-modal-conflict-desktop.png');
  assert.equal(
    await browser.evaluate('document.querySelector("#category-name")?.value'),
    conflictChildName,
    'Conflict must retain the entered name.',
  );
  assert.equal(
    await browser.evaluate(
      `document.querySelector("[role=dialog]")?.innerText.includes(${JSON.stringify(conflictRootName)})`,
    ),
    true,
    'Conflict must keep the fixed parent visible.',
  );
  assert.equal(
    browser.responses.some(
      (response) => response.path === '/api/admin/catalog/categories' && response.status === 400,
    ),
    true,
    'The live catalog API rejects the invalid child creation.',
  );
  await browser.waitFor(
    `document.querySelector('[role="dialog"] button[aria-label="Đóng hộp thoại"]')?.disabled === false`,
    'conflict dialog actions re-enabled',
  );
  const closeButtonFound = await browser.evaluate(
    `(() => { const button = document.querySelector('[role="dialog"] button[aria-label="Đóng hộp thoại"]'); if (!button) return false; button.click(); return true; })()`,
  );
  assert.equal(closeButtonFound, true, 'Conflict dialog must provide a close control.');
  await browser.waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Thay đổi chưa lưu")',
    'discard confirmation after failed save',
  );
  await browser.clickText('button', 'Bỏ thay đổi');
  await browser.waitFor(
    '!document.querySelector("[role=dialog]")',
    'failed child draft closed after explicit discard',
  );
  await browser.waitFor(
    'document.activeElement.id === "create-root-category"',
    'fallback focus when conflict removes the original trigger',
  );
  assert.equal(
    await browser.evaluate(
      `(() => { const group = Array.from(document.querySelectorAll('[role="group"]')).find(item => item.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${conflictRootName}`)}); return group && Array.from(group.querySelectorAll('button')).some(button => button.innerText.trim() === 'Thêm danh mục con'); })()`,
    ),
    false,
    'A refreshed root with products must not show the add-child action.',
  );

  await browser.evaluate(`(() => {
    const group = Array.from(document.querySelectorAll('[role="group"]')).find(item => item.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${rootName}`)});
    const button = group && Array.from(group.querySelectorAll('button')).find(item => item.innerText.trim() === 'Ẩn nhánh');
    if (!button) throw new Error('New root category status action was not found.');
    button.click();
  })()`);
  await browser.waitFor(
    'document.body.innerText.includes("Đã ẩn nhánh này khỏi cửa hàng")',
    'category branch status feedback',
  );
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-categories-desktop.png');

  await browser.setViewport(360);
  await browser.evaluate('window.scrollTo(0, 0)');
  await browser.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const mobileRootName = `Danh mục mobile ${unique}`;
  await browser.clickText('button', 'Tạo danh mục gốc');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Tạo danh mục gốc"',
    'mobile root-create dialog',
  );
  await assertCategoryDialogGeometry('mobile root-create dialog', true);
  await captureScreenshot('category-modal-root-mobile.png');
  assert.equal(
    await browser.evaluate('getComputedStyle(document.querySelector("[role=dialog]")).animationName'),
    'none',
    'Dialog must not animate for reduced-motion users.',
  );
  await browser.setField('Tên danh mục', mobileRootName);
  await browser.clickText('button', 'Tạo danh mục');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'mobile root creation');
  await browser.waitFor(
    'document.activeElement.id === "create-root-category"',
    'mobile root dialog focus returns to its trigger',
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(mobileRootName)})`,
    'mobile root visible',
  );
  await clickCategoryAction(mobileRootName, 'Thêm danh mục con');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Thêm danh mục con"',
    'mobile child-create dialog',
  );
  await assertCategoryDialogGeometry('mobile child-create dialog', true);
  await captureScreenshot('category-modal-child-mobile.png');
  assert.equal(
    await browser.evaluate(
      `document.querySelector("[role=dialog]")?.innerText.includes(${JSON.stringify(mobileRootName)})`,
    ),
    true,
  );
  const mobileChildName = `Nhánh mobile ${unique}`;
  await browser.setField('Tên danh mục', mobileChildName);
  await browser.clickText('button', 'Tạo danh mục');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'mobile child creation');
  await browser.waitFor(
    `document.activeElement.closest('[role="group"]')?.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${mobileRootName}`)}`,
    'focus returns to mobile parent child-action group',
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(mobileChildName)})`,
    'mobile child visible',
  );
  await browser.evaluate(
    `Array.from(document.querySelectorAll('[role="group"]')).find(item => item.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${mobileChildName}`)})?.scrollIntoView({ block: 'center' })`,
  );
  const scrollBeforeMobileEdit = await browser.evaluate('window.scrollY');
  await clickCategoryAction(mobileChildName, 'Sửa');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Sửa danh mục"',
    'mobile child-edit dialog',
  );
  await assertCategoryDialogGeometry('mobile child-edit dialog', true);
  await captureScreenshot('category-modal-edit-mobile.png');
  assert.equal(await browser.evaluate('document.querySelector("#category-name")?.value'), mobileChildName);
  assert.equal(
    await browser.evaluate(
      `document.querySelector("#category-parent")?.innerText.includes(${JSON.stringify(mobileRootName)})`,
    ),
    true,
  );
  const mobileRenamedChild = `Nhánh mobile đã sửa ${unique}`;
  await browser.setField('Tên danh mục', mobileRenamedChild);
  await browser.clickText('button', 'Lưu thay đổi');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'mobile edit success');
  await browser.waitFor(
    `document.activeElement.closest('[role="group"]')?.getAttribute('aria-label') === ${JSON.stringify(`Thao tác ${mobileRenamedChild}`)}`,
    'focus returns to mobile edited row',
  );
  assert.equal(
    await browser.evaluate(
      'document.activeElement.closest("[role=group]")?.getAttribute("aria-label") === ' +
        JSON.stringify(`Thao tác ${mobileRenamedChild}`),
    ),
    true,
  );
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(mobileRenamedChild)})`,
    'mobile edited child visible',
  );
  const scrollAfterMobileEdit = await browser.evaluate('window.scrollY');
  assert.ok(
    Math.abs(scrollAfterMobileEdit - scrollBeforeMobileEdit) <= 24,
    `Saving an edit should retain the mobile viewing position: ${scrollBeforeMobileEdit} -> ${scrollAfterMobileEdit}`,
  );
  const mobileCategoryLayout = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(mobileCategoryLayout.viewport, 360);
  assert.ok(
    mobileCategoryLayout.document <= mobileCategoryLayout.viewport,
    `Mobile category list overflow: ${JSON.stringify(mobileCategoryLayout)}`,
  );
  await captureScreenshot('admin-categories-mobile.png');
  await browser.command('Emulation.setEmulatedMedia', { features: [] });
  await browser.setViewport(1280);

  await browser.navigate(`${applicationUrl}/admin/catalog/products`);
  await browser.waitFor(
    'document.querySelector("h1")?.innerText === "Sản phẩm" && document.body.innerText.includes("Sofa kiểm thử Milano")',
    'ADMIN product list',
  );
  await captureScreenshot('admin-products-desktop.png');
  await browser.setViewport(360);
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-products-mobile.png');
  await browser.setViewport(1280);

  await browser.clickText('a', 'Tạo sản phẩm');
  await browser.waitFor('document.querySelector("h1")?.innerText === "Tạo sản phẩm"', 'new product form');
  await browser.clickText('a', 'Danh mục');
  await browser.waitFor(
    'location.pathname === "/admin/catalog/categories" && document.querySelector("h1")?.innerText === "Danh mục"',
    'clean route to create forward history entry',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'location.pathname === "/admin/catalog/products/new" && document.querySelector("h1")?.innerText === "Tạo sản phẩm"',
    'browser Back to clean product form',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#product-code")?.innerText.trim()'),
    'Tự tạo khi lưu',
    'New product code is assigned by the server.',
  );
  await browser.setField('Tên sản phẩm', 'Sản phẩm admin browser test');
  await browser.setField('Slug', `san-pham-browser-${Date.now()}`);
  await selectProductCategory('Sofa');
  await browser.setField('Mô tả', 'Mô tả thử nghiệm trong database riêng.');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Rời trang khi còn thay đổi?"',
    'real browser Back intercepted while product form is dirty',
  );
  assert.equal(
    await browser.evaluate(
      'location.pathname === "/admin/catalog/products/new" && document.querySelector("#product-name")?.value === "Sản phẩm admin browser test"',
    ),
    true,
    'Back interception must preserve the product route and draft.',
  );
  await browser.clickText('button', 'Quay lại');
  await browser.waitFor(
    '!document.querySelector("[role=dialog]") && location.pathname === "/admin/catalog/products/new"',
    'stay after blocked browser Back',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Rời trang khi còn thay đổi?"',
    'real browser Forward intercepted while product form is dirty',
  );
  assert.equal(
    await browser.evaluate(
      'location.pathname === "/admin/catalog/products/new" && document.querySelector("#product-name")?.value === "Sản phẩm admin browser test"',
    ),
    true,
    'Forward interception must preserve the product route and draft.',
  );
  await browser.clickText('button', 'Quay lại');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Rời trang khi còn thay đổi?"',
    'repeat Back before discarding product draft',
  );
  await browser.clickText('button', 'Bỏ thay đổi và rời trang');
  await browser.waitFor(
    'location.pathname === "/admin/catalog/products" && document.querySelector("h1")?.innerText === "Sản phẩm"',
    'discard draft and perform requested browser Back',
  );
  await browser.clickText('a', 'Tạo sản phẩm');
  await browser.waitFor(
    'location.pathname === "/admin/catalog/products/new" && document.querySelector("h1")?.innerText === "Tạo sản phẩm"',
    'new product form after discarded draft',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#product-name")?.value'),
    '',
    'Discarding via browser Back must remove the draft.',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#product-code")?.innerText.trim()'),
    'Tự tạo khi lưu',
    'Discarded product code draft must not be retained.',
  );
  await browser.setField('Tên sản phẩm', 'Sản phẩm admin browser test');
  assert.equal(
    await browser.evaluate('document.querySelector("#product-code")?.innerText.trim()'),
    'Tự tạo khi lưu',
    'New product code is assigned by the server.',
  );
  await browser.setField('Slug', `san-pham-browser-${Date.now()}`);
  await selectProductCategory('Sofa');
  await browser.setField('Mô tả', 'Mô tả thử nghiệm trong database riêng.');
  await browser.clickText('a', 'Quay lại sản phẩm');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Rời trang khi còn thay đổi?"',
    'unsaved product-page navigation confirmation',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#product-name")?.value'),
    'Sản phẩm admin browser test',
    'Product fields must remain after a blocked navigation.',
  );
  await browser.clickText('button', 'Quay lại');
  await browser.waitFor(
    '!document.querySelector("[role=dialog]") && location.pathname === "/admin/catalog/products/new"',
    'stay on product editor with draft intact',
  );
  await browser.clickText('button', 'Thêm ảnh');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Thêm ảnh sản phẩm"',
    'image reference dialog',
  );
  await writeFile(
    imageTestPath,
    await sharp({ create: { width: 3, height: 2, channels: 3, background: '#8a7354' } })
      .png()
      .toBuffer(),
  );
  const imageDocument = await browser.command('DOM.getDocument');
  const imageInput = await browser.command('DOM.querySelector', {
    nodeId: imageDocument.root.nodeId,
    selector: '#new-image-file',
  });
  await browser.command('DOM.setFileInputFiles', { nodeId: imageInput.nodeId, files: [imageTestPath] });
  await browser.setField('Mô tả ảnh', 'Ảnh nội thất kiểm thử');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'browser Back guard while image dialog is open',
  );
  assert.equal(
    await browser.evaluate(
      'location.pathname === "/admin/catalog/products/new" && document.body.innerText.includes("Đã chọn: product-image.png")',
    ),
    true,
    'Back guard must keep both the product route and open image dialog draft.',
  );
  await browser.clickText('button', 'Quay lại');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Thêm ảnh sản phẩm") && !Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'continue editing in the still-open image dialog',
  );
  await browser.evaluate(
    'document.querySelector("[role=dialog] button[aria-label=\\"Đóng hộp thoại\\"]").click()',
  );
  await browser.waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Thay đổi chưa lưu")',
    'image reference discard protection',
  );
  await browser.clickText('button', 'Tiếp tục chỉnh sửa');
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Đã chọn: product-image.png")'),
    true,
  );
  await browser.clickText('button', 'Thêm ảnh vào sản phẩm');
  await browser.waitFor(
    '!document.querySelector("[role=dialog]") && document.body.innerText.includes("browser-test.webp")',
    'image reference added to product draft',
  );
  await browser.evaluate(
    'Array.from(document.querySelectorAll("button")).find(button => button.innerText.trim() === "Lưu sản phẩm").form.requestSubmit()',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("h2")).some(heading => heading.innerText === "Biến thể SKU")',
    'saved product and variant editor',
  );
  await browser.clickText('button', 'Sửa ảnh');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Sửa tham chiếu ảnh 1"',
    'image reference edit dialog',
  );
  await browser.setField('Mô tả ảnh', 'Mô tả ảnh đã chỉnh');
  await browser.evaluate(
    'document.querySelector("[role=dialog] button[aria-label=\\"Đóng hộp thoại\\"]").click()',
  );
  await browser.waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Thay đổi chưa lưu")',
    'image edit unsaved protection',
  );
  await browser.clickText('button', 'Tiếp tục chỉnh sửa');
  await browser.clickText('button', 'Lưu ảnh');
  await browser.waitFor(
    '!document.querySelector("[role=dialog]") && document.body.innerText.includes("Mô tả ảnh đã chỉnh")',
    'image reference edit retained in product draft',
  );
  await browser.clickText('button', 'Lưu sản phẩm');
  await browser.waitFor(
    'document.body.innerText.includes("Đã lưu thông tin sản phẩm")',
    'product image edit saved on the product page',
  );
  const savedProductPath = await browser.evaluate('location.pathname');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'location.pathname === "/admin/catalog/products" && !document.querySelector("[role=dialog]")',
    'Back after successful product save proceeds without confirmation',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(savedProductPath)} && Array.from(document.querySelectorAll("h2")).some(heading => heading.innerText === "Biến thể SKU") && !document.querySelector("[role=dialog]")`,
    'Forward after successful product save proceeds without confirmation',
  );

  const productCode = await browser.evaluate('document.querySelector("#product-code")?.innerText.trim()');
  assert.match(productCode, /^SP\d{6,}$/u, 'Saved product has a generated code.');
  const sku = `${productCode}-V001`;
  await browser.clickText('button', 'Thêm SKU');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Thêm biến thể SKU"',
    'variant create dialog',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#variant-sku")?.innerText.trim()'),
    'Tự tạo khi lưu',
    'New SKU is assigned by the server.',
  );
  await browser.evaluate(
    'document.querySelector("#variant-attribute-value-1").value = "BẢN NHÁP SKU"; document.querySelector("#variant-attribute-value-1").dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#variant-attribute-value-1").dispatchEvent(new Event("change", { bubbles: true }))',
  );
  await browser.evaluate(
    'document.querySelector("[role=dialog] button[aria-label=\\"Đóng hộp thoại\\"]").click()',
  );
  await browser.waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Thay đổi chưa lưu")',
    'variant unsaved changes confirmation',
  );
  await browser.clickText('button', 'Tiếp tục chỉnh sửa');
  assert.equal(
    await browser.evaluate('document.querySelector("#variant-attribute-value-1")?.value'),
    'BẢN NHÁP SKU',
    'Variant dialog must preserve values when continuing an unsaved draft.',
  );
  await browser.setField('Giá (VND)', '0');
  await browser.evaluate(
    'document.querySelector("#variant-attribute-value-0").value = "Nâu"; document.querySelector("#variant-attribute-value-0").dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#variant-attribute-value-0").dispatchEvent(new Event("change", { bubbles: true }))',
  );
  await browser.evaluate(
    'document.querySelector("#variant-attribute-value-1").value = "Gỗ sồi"; document.querySelector("#variant-attribute-value-1").dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#variant-attribute-value-1").dispatchEvent(new Event("change", { bubbles: true }))',
  );
  await browser.evaluate(
    'document.querySelector("#variant-attribute-value-2").value = "2 chỗ"; document.querySelector("#variant-attribute-value-2").dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#variant-attribute-value-2").dispatchEvent(new Event("change", { bubbles: true }))',
  );
  await browser.clickText('button', 'Thêm thuộc tính');
  await browser.evaluate(
    'document.querySelector("#variant-attribute-key-3").value = "Họa tiết"; document.querySelector("#variant-attribute-key-3").dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#variant-attribute-key-3").dispatchEvent(new Event("change", { bubbles: true })); document.querySelector("#variant-attribute-value-3").value = "Vân tự nhiên"; document.querySelector("#variant-attribute-value-3").dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#variant-attribute-value-3").dispatchEvent(new Event("change", { bubbles: true }))',
  );
  await browser.clickText('button', 'Thêm biến thể');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'variant added and dialog closed');
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(sku)}) && document.body.innerText.includes("0 ₫") && document.body.innerText.includes("Chất liệu: Gỗ sồi") && document.body.innerText.includes("Họa tiết: Vân tự nhiên")`,
    'generated SKU and labeled custom attributes created at zero VND',
  );
  await browser.clickText('button', 'Sửa');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Sửa biến thể SKU"',
    'variant edit dialog',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("#variant-sku")?.innerText.trim()'),
    sku,
    'Existing SKU remains read-only in the edit form.',
  );
  await browser.setField('Giá (VND)', '125000');
  await browser.clickText('button', 'Lưu biến thể');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'variant edit saved');
  await browser.waitFor(
    `document.body.innerText.includes(${JSON.stringify(sku)}) && document.body.innerText.includes("125.000 ₫")`,
    'variant update retains immutable SKU',
  );
  await browser.evaluate('window.scrollTo(0, 0)');
  const desktop = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(desktop.viewport, 1280);
  assert.ok(desktop.document <= desktop.viewport, `ADMIN desktop overflow: ${JSON.stringify(desktop)}`);
  await captureScreenshot('admin-product-editor-desktop.png');
  await browser.evaluate(
    'document.getElementById("variant-editor-heading")?.scrollIntoView({ block: "start" })',
  );
  await captureScreenshot('admin-skus-desktop.png');
  await browser.setViewport(360);
  await browser.evaluate('window.scrollTo(0, 0)');
  await captureScreenshot('admin-product-editor-mobile.png');
  await browser.evaluate(
    'document.getElementById("variant-editor-heading")?.scrollIntoView({ block: "start" })',
  );
  await browser.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await browser.clickText('button', 'Thêm SKU');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Thêm biến thể SKU"',
    'mobile variant editor dialog',
  );
  const mobileVariantDialog = await browser
    .evaluate(
      'JSON.stringify({ dialog: (() => { const rect = document.querySelector("[role=dialog]").getBoundingClientRect(); return { left: rect.left, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }; })(), viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth, animation: getComputedStyle(document.querySelector("[role=dialog]")).animationName })',
    )
    .then(JSON.parse);
  assert.ok(
    mobileVariantDialog.dialog.left >= 0 &&
      mobileVariantDialog.dialog.right <= mobileVariantDialog.viewport.width &&
      mobileVariantDialog.dialog.bottom <= mobileVariantDialog.viewport.height,
    `Mobile variant dialog must fit the viewport: ${JSON.stringify(mobileVariantDialog)}`,
  );
  assert.ok(mobileVariantDialog.documentWidth <= mobileVariantDialog.viewport.width);
  assert.equal(mobileVariantDialog.animation, 'none', 'Dialog must not animate for reduced-motion users.');
  await browser.setField('Giá (VND)', '777');
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'browser Back guard while variant dialog is open',
  );
  assert.equal(
    await browser.evaluate(
      'location.pathname.startsWith("/admin/catalog/products/") && document.querySelector("#variant-price")?.value === "777"',
    ),
    true,
    'Back guard must preserve the variant dialog draft.',
  );
  await browser.clickText('button', 'Quay lại');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Thêm biến thể SKU") && !Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'continue editing in the still-open variant dialog',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[data-slot=dialog-title]")).some(title => title.innerText === "Rời trang khi còn thay đổi?")',
    'second Back before discarding variant dialog draft',
  );
  await browser.clickText('button', 'Bỏ thay đổi và rời trang');
  await browser.waitFor(
    'location.pathname === "/admin/catalog/products" && !document.querySelector("[role=dialog]")',
    'discard variant dialog and perform requested browser Back',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    `location.pathname === ${JSON.stringify(savedProductPath)} && document.body.innerText.includes(${JSON.stringify(sku)})`,
    'Forward to saved product after discarded variant draft',
  );
  await browser.clickText('button', 'Thêm SKU');
  await browser.waitFor(
    'document.querySelector("[role=dialog] [data-slot=dialog-title]")?.innerText === "Thêm biến thể SKU"',
    'reopened mobile variant dialog',
  );
  await browser.setField('Giá (VND)', '888');
  await browser.evaluate(
    'document.querySelector("[role=dialog] button[aria-label=\\"Đóng hộp thoại\\"]").click()',
  );
  await browser.waitFor(
    'document.querySelector("[role=dialog]")?.innerText.includes("Thay đổi chưa lưu")',
    'mobile variant discard confirmation after navigation return',
  );
  await browser.clickText('button', 'Bỏ thay đổi');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'mobile variant dialog discarded');
  assert.equal(
    await browser.evaluate('document.activeElement.innerText.trim()'),
    'Thêm SKU',
    'Mobile dialog focus should return to its visible action.',
  );
  await browser.setField('Tên sản phẩm', 'Bản nháp trước khi đăng xuất');
  await browser.clickText('button', 'Đăng xuất');
  await browser.waitFor(
    'location.pathname === "/login" && !document.querySelector("[role=dialog]")',
    'logout proceeds without an unsaved-navigation prompt',
  );
  await browser.command('Emulation.setEmulatedMedia', { features: [] });
  await captureScreenshot('admin-skus-mobile.png');

  const mobile = await browser
    .evaluate('JSON.stringify({ viewport: innerWidth, document: document.documentElement.scrollWidth })')
    .then(JSON.parse);
  assert.equal(mobile.viewport, 360);
  assert.ok(mobile.document <= mobile.viewport, `ADMIN mobile overflow: ${JSON.stringify(mobile)}`);
  const hasNoOpenUploadDialog = await browser.evaluate(
    'Array.from(document.querySelectorAll("input[type=file]")).length === 0',
  );
  assert.equal(hasNoOpenUploadDialog, true);

  console.log(
    'ADMIN category tree, product/file-image upload, generated immutable SKU, optional labeled/custom attributes, zero-price variant create/update, authorization-gated routes and desktop/mobile layout smoke passed.',
  );
} finally {
  browser.close();
  await rm(imageTestDirectory, { recursive: true, force: true });
}
