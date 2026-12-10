import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connectCatalogChrome } from './catalog-browser-cdp.mjs';

const applicationUrl = process.env.CHECKOUT_APP_URL || 'http://localhost:5174';
const apiOrigin = process.env.CATALOG_LIFECYCLE_API_ORIGIN || 'http://127.0.0.1:3001';
const adminCookie = 'catalog-lifecycle-admin-test';
const staffCookie = 'catalog-lifecycle-staff-test';
const customerCookie = 'catalog-lifecycle-customer-test';
const csrf = 'catalog-lifecycle-csrf-test-token-012345';
const productId = '670000000000000000000201';
const variantId = '670000000000000000000202';
const categoryId = '670000000000000000000203';
const childCategoryId = '670000000000000000000204';
const secondCategoryId = '670000000000000000000230';
const secondChildCategoryId = '670000000000000000000231';
const createdProductId = '670000000000000000000205';
const createdVariantId = '670000000000000000000206';
const eventIds = {
  productArchive: '670000000000000000000211',
  productRestore: '670000000000000000000212',
  variantArchive: '670000000000000000000213',
  variantRestore: '670000000000000000000214',
  categoryArchive: '670000000000000000000215',
  categoryRestore: '670000000000000000000216',
  childArchive: '670000000000000000000217',
  childRestore: '670000000000000000000218',
};
const pickerCategories = Array.from({ length: 12 }, (_, index) => {
  if (index === 11)
    return {
      id: childCategoryId,
      name: 'Lifecycle child',
      parentId: categoryId,
      parentName: 'Lifecycle root',
      path: 'Lifecycle root / Lifecycle child',
    };
  const id = (0x670000000000000000000300n + BigInt(index)).toString(16).padStart(24, '0');
  const name = `Sofa picker ${String(index + 1).padStart(2, '0')}`;
  return { id, name, parentId: categoryId, parentName: 'Lifecycle root', path: `Lifecycle root / ${name}` };
});

let productArchived = false;
let productStatus = 'ACTIVE';
let variantArchived = false;
let variantActive = true;
let rootArchived = false;
let rootActive = true;
let childArchived = false;
let childActive = true;
let childParentId = categoryId;
let childArchiveBlocker = true;
let createdProduct = null;
let createdProductPayload = null;
let createdVariantPayload = null;
const createdVariants = [];
const events = [];
const productListRequests = [];
const categoryPickerRequests = [];

function productDto() {
  return {
    id: productId,
    name: 'Lifecycle sofa',
    productCode: 'LIFECYCLE-SOFA',
    slug: 'lifecycle-sofa',
    categoryId,
    businessStatus: productStatus,
    isArchived: productArchived,
    lastArchivedAt: productArchived ? '2026-11-17T12:00:00.000Z' : undefined,
    lastArchivedBy: productArchived ? '670000000000000000000106' : undefined,
    lastRestoredAt:
      !productArchived && productStatus === 'DISCONTINUED' ? '2026-11-17T12:01:00.000Z' : undefined,
    lastRestoredBy:
      !productArchived && productStatus === 'DISCONTINUED' ? '670000000000000000000106' : undefined,
    description: 'TEST_ONLY lifecycle smoke',
    images: [],
    startingPriceVnd: '1000000',
    hasPriceRange: false,
    variants: variantArchived
      ? []
      : [
          {
            id: variantId,
            sku: 'LIFECYCLE-SKU-01',
            attributes: { color: 'Gỗ sồi' },
            priceVnd: '1000000',
            isActive: variantActive,
            isArchived: false,
          },
        ],
  };
}

function lifecycleEvent(targetType, targetId, action) {
  const key = `${targetType}-${action}`;
  const isChild = targetId === childCategoryId;
  const eventKey =
    key === 'PRODUCT-ARCHIVE'
      ? 'productArchive'
      : key === 'PRODUCT-RESTORE'
        ? 'productRestore'
        : key === 'VARIANT-ARCHIVE'
          ? 'variantArchive'
          : key === 'VARIANT-RESTORE'
            ? 'variantRestore'
            : key === 'CATEGORY-ARCHIVE'
              ? isChild
                ? 'childArchive'
                : 'categoryArchive'
              : key === 'CATEGORY-RESTORE'
                ? isChild
                  ? 'childRestore'
                  : 'categoryRestore'
                : 'productArchive';
  const id = eventIds[eventKey];
  const event = {
    id,
    targetType,
    targetId,
    action,
    actorId: '670000000000000000000106',
    actorDisplayName: 'Admin Smoke',
    actorEmail: 'admin@example.test',
    occurredAt: `2026-11-17T12:${String(events.length).padStart(2, '0')}:00.000Z`,
  };
  events.unshift(event);
  return event;
}

const apiStub = createServer(async (request, response) => {
  const url = new URL(request.url, apiOrigin);
  const pathname = url.pathname;
  const cookie = request.headers.cookie ?? '';
  const admin = cookie.includes(`auth.sid=${adminCookie}`);
  const staff = cookie.includes(`auth.sid=${staffCookie}`);
  const customer = cookie.includes(`auth.sid=${customerCookie}`);
  response.setHeader('Access-Control-Allow-Origin', new URL(applicationUrl).origin);
  response.setHeader('Access-Control-Allow-Credentials', 'true');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  response.setHeader('Vary', 'Origin');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json');
  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }
  const send = (status, body) => {
    response.writeHead(status);
    response.end(body === undefined ? '' : JSON.stringify(body));
  };
  const denied = () =>
    send(staff ? 403 : 401, {
      error: {
        code: staff ? 'FORBIDDEN' : 'AUTHENTICATION_REQUIRED',
        message: 'Bạn không có quyền thao tác catalog.',
      },
    });
  const invalidCsrf = () => request.headers['x-csrf-token'] !== csrf;

  if (pathname === '/__test/seed-archived-sku' && request.method === 'POST') {
    variantArchived = true;
    lifecycleEvent('VARIANT', variantId, 'ARCHIVE');
    send(204);
    return;
  }
  if (pathname === '/__test/reactivate-product' && request.method === 'POST') {
    productStatus = 'ACTIVE';
    send(204);
    return;
  }
  if (pathname === '/__test/discontinue-product' && request.method === 'POST') {
    productStatus = 'DISCONTINUED';
    send(204);
    return;
  }
  if (pathname === '/__test/hide-root' && request.method === 'POST') {
    rootActive = false;
    send(204);
    return;
  }
  if (pathname === '/api/auth/me') {
    const user = admin
      ? {
          id: '670000000000000000000106',
          email: 'admin@example.test',
          displayName: 'Admin Smoke',
          role: 'ADMIN',
        }
      : staff
        ? {
            id: '670000000000000000000107',
            email: 'staff@example.test',
            displayName: 'Staff Smoke',
            role: 'STAFF',
          }
        : customer
          ? {
              id: '670000000000000000000108',
              email: 'customer@example.test',
              displayName: 'Customer Smoke',
              role: 'CUSTOMER',
            }
          : null;
    send(
      user ? 200 : 401,
      user ? { user } : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (pathname === '/api/auth/csrf') {
    send(
      admin || staff || customer ? 200 : 401,
      admin || staff || customer
        ? { csrfToken: csrf }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (pathname === '/api/admin/shipping/groups' && request.method === 'GET') {
    send(admin ? 200 : 403, { groups: [] });
    return;
  }
  if (pathname === '/api/catalog/categories' && request.method === 'GET') {
    send(200, {
      categories:
        rootArchived || !rootActive
          ? []
          : [
              {
                id: categoryId,
                name: 'Lifecycle root',
                children: childArchived
                  ? []
                  : [{ id: childCategoryId, name: 'Lifecycle child', children: [] }],
              },
            ],
    });
    return;
  }
  if (pathname === '/api/cart' && request.method === 'GET') {
    send(
      customer ? 200 : 401,
      customer
        ? {
            owner: 'CUSTOMER',
            cartId: '670000000000000000000221',
            guestContext: null,
            version: 1,
            items: variantArchived
              ? [
                  {
                    variantId,
                    image: null,
                    sku: 'LIFECYCLE-SKU-01',
                    productName: 'Lifecycle sofa',
                    productSlug: 'lifecycle-sofa',
                    variantAttributes: { color: 'Gỗ sồi' },
                    quantity: '2',
                    unitPriceVnd: null,
                    lineTotalVnd: null,
                    priceAtAddVnd: '1000000',
                    availability: { state: 'VARIANT_ARCHIVED', availableQuantity: null },
                    statusMessage: 'SKU này đã được lưu trữ.',
                  },
                ]
              : [],
            eligibleSubtotalVnd: '0',
            excludedUnavailableCount: variantArchived ? 1 : 0,
          }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (pathname === `/api/cart/items/${variantId}` && request.method === 'PUT') {
    send(
      customer ? 409 : 401,
      customer
        ? { error: { code: 'CART_ITEM_NOT_SELLABLE', message: 'SKU này đã được lưu trữ.' } }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (pathname === '/api/cart/items' && request.method === 'PUT') {
    send(
      customer ? 409 : 401,
      customer
        ? { error: { code: 'CART_ITEM_NOT_SELLABLE', message: 'SKU này đã được lưu trữ.' } }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (pathname === `/api/cart/items/${variantId}` && request.method === 'DELETE') {
    send(
      customer ? 200 : 401,
      customer
        ? {
            owner: 'CUSTOMER',
            cartId: '670000000000000000000221',
            guestContext: null,
            version: 2,
            items: [],
            eligibleSubtotalVnd: '0',
            excludedUnavailableCount: 0,
          }
        : { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Vui lòng đăng nhập.' } },
    );
    return;
  }
  if (!pathname.startsWith('/api/admin/catalog/')) {
    send(404, { error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } });
    return;
  }
  if (!admin) {
    denied();
    return;
  }

  if (pathname === '/api/admin/catalog/categories' && request.method === 'GET') {
    send(200, {
      categories: [
        ...(rootArchived
          ? []
          : [
              {
                id: categoryId,
                name: 'Lifecycle root',
                parentId: null,
                isActive: rootActive,
                isArchived: false,
                lastArchivedAt: null,
                lastArchivedBy: null,
                lastRestoredAt: null,
                lastRestoredBy: null,
                canReceiveChild: false,
                children: childArchived
                  ? []
                  : [
                      {
                        id: childCategoryId,
                        name: 'Lifecycle child',
                        parentId: categoryId,
                        isActive: childActive,
                        isArchived: false,
                        lastArchivedAt: null,
                        lastArchivedBy: null,
                        lastRestoredAt: null,
                        lastRestoredBy: null,
                        canReceiveChild: false,
                        children: [],
                      },
                    ],
              },
            ]),
        {
          id: secondCategoryId,
          name: 'Lifecycle second root',
          parentId: null,
          isActive: true,
          isArchived: false,
          lastArchivedAt: null,
          lastArchivedBy: null,
          lastRestoredAt: null,
          lastRestoredBy: null,
          canReceiveChild: true,
          children: [
            {
              id: secondChildCategoryId,
              name: 'Lifecycle second child',
              parentId: secondCategoryId,
              isActive: true,
              isArchived: false,
              lastArchivedAt: null,
              lastArchivedBy: null,
              lastRestoredAt: null,
              lastRestoredBy: null,
              canReceiveChild: false,
              children: [],
            },
          ],
        },
      ],
    });
    return;
  }
  if (pathname === '/api/admin/catalog/categories/selectable' && request.method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const page = Number(url.searchParams.get('page') ?? 1);
    const pageSize = Number(url.searchParams.get('limit') ?? 10);
    categoryPickerRequests.push(url.searchParams.toString());
    const rows = pickerCategories.filter(
      (category) => !q || category.name.toLowerCase().includes(q) || category.path.toLowerCase().includes(q),
    );
    const start = (page - 1) * pageSize;
    const items = rows.slice(start, start + pageSize);
    send(200, {
      items,
      page: Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize))),
      pageSize,
      totalItems: rows.length,
      totalPages: Math.ceil(rows.length / pageSize),
    });
    return;
  }
  if (pathname === '/api/admin/catalog/categories/archived' && request.method === 'GET') {
    const q = url.searchParams.get('q') ?? '';
    const rows = [
      ...(rootArchived && 'Lifecycle root'.toLowerCase().includes(q.toLowerCase())
        ? [
            {
              id: categoryId,
              name: 'Lifecycle root',
              parentId: null,
              parentName: null,
              isActive: rootActive,
              isArchived: true,
              children: [],
              lifecycleEvents: events
                .filter((event) => event.targetId === categoryId)
                .map((event) => ({
                  id: event.id,
                  action: event.action,
                  actorId: event.actorId,
                  actorDisplayName: event.actorDisplayName,
                  occurredAt: event.occurredAt,
                })),
            },
          ]
        : []),
      ...(childArchived && 'Lifecycle child'.toLowerCase().includes(q.toLowerCase())
        ? [
            {
              id: childCategoryId,
              name: 'Lifecycle child',
              parentId: childParentId,
              parentName: childParentId === categoryId ? 'Lifecycle root' : 'Lifecycle destination',
              isActive: childActive,
              isArchived: true,
              children: [],
              lifecycleEvents: events
                .filter((event) => event.targetId === childCategoryId)
                .map((event) => ({
                  id: event.id,
                  action: event.action,
                  actorId: event.actorId,
                  actorDisplayName: event.actorDisplayName,
                  occurredAt: event.occurredAt,
                })),
            },
          ]
        : []),
    ];
    send(200, {
      items: rows,
      page: 1,
      pageSize: Number(url.searchParams.get('limit') ?? 12),
      totalItems: rows.length,
      totalPages: rows.length ? 1 : 0,
    });
    return;
  }
  const previewMatch = /^\/api\/admin\/catalog\/categories\/([^/]+)\/archive-preview$/.exec(pathname);
  if (previewMatch && request.method === 'GET') {
    const targetId = previewMatch[1];
    const categories =
      targetId === categoryId
        ? [
            {
              id: categoryId,
              name: 'Lifecycle root',
              parentId: null,
              isArchived: rootArchived,
              isActive: rootActive,
              willArchive: !rootArchived,
              isTarget: true,
            },
            {
              id: childCategoryId,
              name: 'Lifecycle child',
              parentId: categoryId,
              isArchived: childArchived,
              isActive: childActive,
              willArchive: !childArchived,
              isTarget: false,
            },
          ]
        : [
            {
              id: childCategoryId,
              name: 'Lifecycle child',
              parentId: categoryId,
              isArchived: childArchived,
              isActive: childActive,
              willArchive: !childArchived,
              isTarget: true,
            },
          ];
    const blockers =
      childArchiveBlocker &&
      productStatus === 'ACTIVE' &&
      categories.some((category) => category.id === childCategoryId)
        ? [
            {
              productId,
              name: 'Lifecycle sofa',
              productCode: 'LIFECYCLE-SOFA',
              categoryId: childCategoryId,
              categoryName: 'Lifecycle child',
            },
          ]
        : [];
    send(200, {
      root: { id: targetId, name: targetId === categoryId ? 'Lifecycle root' : 'Lifecycle child' },
      categories,
      blockers,
    });
    return;
  }
  if (pathname === '/api/admin/catalog/categories' && request.method === 'POST') {
    send(201, { category: {} });
    return;
  }
  if (pathname === `/api/admin/catalog/categories/${categoryId}/archive` && request.method === 'POST') {
    if (invalidCsrf()) {
      send(403, { error: { code: 'FORBIDDEN', message: 'Yêu cầu không hợp lệ.' } });
      return;
    }
    if (childArchiveBlocker && productStatus === 'ACTIVE') {
      send(409, {
        error: {
          code: 'CATEGORY_HAS_SELLABLE_PRODUCTS',
          message: 'Chuyển các sản phẩm đang bán sang danh mục hợp lệ khác trước khi lưu trữ nhánh.',
          details: {
            blockers: [
              {
                productId,
                name: 'Lifecycle sofa',
                productCode: 'LIFECYCLE-SOFA',
                categoryId: childCategoryId,
                categoryName: 'Lifecycle child',
              },
            ],
          },
        },
      });
      return;
    }
    const lifecycleEvents = [];
    if (!rootArchived) {
      rootArchived = true;
      lifecycleEvents.push(lifecycleEvent('CATEGORY', categoryId, 'ARCHIVE'));
    }
    if (!childArchived) {
      childArchived = true;
      lifecycleEvents.push(lifecycleEvent('CATEGORY', childCategoryId, 'ARCHIVE'));
    }
    send(200, {
      lifecycleEvents,
      categories: [{ id: categoryId }, { id: childCategoryId }],
      category: { id: categoryId, isArchived: true },
    });
    return;
  }
  if (pathname === `/api/admin/catalog/categories/${childCategoryId}/archive` && request.method === 'POST') {
    if (invalidCsrf()) {
      send(403, { error: { code: 'FORBIDDEN', message: 'Yêu cầu không hợp lệ.' } });
      return;
    }
    childArchived = true;
    childArchiveBlocker = false;
    const event = lifecycleEvent('CATEGORY', childCategoryId, 'ARCHIVE');
    send(200, {
      lifecycleEvents: [event],
      categories: [{ id: childCategoryId }],
      lifecycleEvent: event,
      category: { id: childCategoryId, isArchived: true },
    });
    return;
  }
  if (pathname === `/api/admin/catalog/categories/${categoryId}/restore` && request.method === 'POST') {
    rootArchived = false;
    const event = lifecycleEvent('CATEGORY', categoryId, 'RESTORE');
    send(200, {
      lifecycleEvent: event,
      category: { id: categoryId, isArchived: false, isActive: rootActive },
    });
    return;
  }
  if (pathname === `/api/admin/catalog/categories/${childCategoryId}/restore` && request.method === 'POST') {
    const body = await new Promise((resolve) => {
      let raw = '';
      request.on('data', (part) => {
        raw += part;
      });
      request.on('end', () => resolve(raw ? JSON.parse(raw) : {}));
    });
    const parentId = body.targetParentId ?? childParentId;
    if (parentId === categoryId && rootArchived) {
      send(409, {
        error: {
          code: 'CATEGORY_PARENT_INVALID',
          message: 'Khôi phục danh mục cha trước hoặc chuyển danh mục con sang một danh mục gốc hợp lệ.',
        },
      });
      return;
    }
    childParentId = parentId;
    childArchived = false;
    childActive = false;
    const event = lifecycleEvent('CATEGORY', childCategoryId, 'RESTORE');
    send(200, {
      lifecycleEvent: event,
      category: { id: childCategoryId, isArchived: false, isActive: false, parentId },
    });
    return;
  }
  if (pathname === '/api/admin/catalog/products' && request.method === 'GET') {
    productListRequests.push(url.searchParams.toString());
    const view = url.searchParams.get('view') ?? 'active';
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const matchesQuery =
      !q || 'lifecycle sofa'.includes(q) || 'lifecycle-sofa'.includes(q) || 'lifecycle-sofa-01'.includes(q);
    const include = view === 'archived' ? productArchived : !productArchived;
    const rows = include && matchesQuery ? [productDto()] : [];
    send(200, {
      items: rows,
      page: 1,
      pageSize: Number(url.searchParams.get('limit') ?? 12),
      totalItems: rows.length,
      totalPages: rows.length ? 1 : 0,
    });
    return;
  }
  if (pathname === '/api/admin/catalog/products' && request.method === 'POST') {
    if (invalidCsrf()) {
      send(403, { error: { code: 'FORBIDDEN', message: 'Yêu cầu không hợp lệ.' } });
      return;
    }
    const body = await new Promise((resolve) => {
      let raw = '';
      request.on('data', (part) => {
        raw += part;
      });
      request.on('end', () => resolve(raw ? JSON.parse(raw) : {}));
    });
    createdProductPayload = body;
    createdProduct = {
      ...productDto(),
      id: createdProductId,
      name: body.name,
      productCode: 'SP000123',
      slug: body.slug,
      categoryId: body.categoryId,
      businessStatus: body.businessStatus ?? 'ACTIVE',
      description: body.description ?? '',
      images: body.images ?? [],
      variants: [...createdVariants],
    };
    send(201, { product: createdProduct });
    return;
  }
  if (pathname === '/api/admin/catalog/variants' && request.method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const rows =
      url.searchParams.get('view') === 'archived' && variantArchived && (!q || 'lifecycle-sku-01'.includes(q))
        ? [
            {
              id: variantId,
              sku: 'LIFECYCLE-SKU-01',
              attributes: { color: 'Gỗ sồi' },
              priceVnd: '1000000',
              isActive: variantActive,
              isArchived: true,
              productId,
              productName: 'Lifecycle sofa',
              productCode: 'LIFECYCLE-SOFA',
              productBusinessStatus: productStatus,
              productIsArchived: productArchived,
              lifecycleEvents: events
                .filter((event) => event.targetId === variantId)
                .map((event) => ({
                  id: event.id,
                  action: event.action,
                  actorId: event.actorId,
                  actorDisplayName: event.actorDisplayName,
                  occurredAt: event.occurredAt,
                })),
            },
          ]
        : [];
    send(200, {
      items: rows,
      page: 1,
      pageSize: Number(url.searchParams.get('limit') ?? 12),
      totalItems: rows.length,
      totalPages: rows.length ? 1 : 0,
    });
    return;
  }
  if (pathname === '/api/admin/catalog/lifecycle-events' && request.method === 'GET') {
    const targetId = url.searchParams.get('targetId');
    const rows = events.filter((event) => !targetId || event.targetId === targetId);
    send(200, {
      items: rows,
      page: 1,
      pageSize: 10,
      totalItems: rows.length,
      totalPages: rows.length ? 1 : 0,
    });
    return;
  }
  if (pathname === `/api/admin/catalog/products/${productId}/archive` && request.method === 'POST') {
    productArchived = true;
    const event = lifecycleEvent('PRODUCT', productId, 'ARCHIVE');
    send(200, { product: productDto(), lifecycleEvent: event });
    return;
  }
  if (pathname === `/api/admin/catalog/products/${productId}/restore` && request.method === 'POST') {
    productArchived = false;
    productStatus = 'DISCONTINUED';
    const event = lifecycleEvent('PRODUCT', productId, 'RESTORE');
    send(200, { product: productDto(), lifecycleEvent: event });
    return;
  }
  if (pathname === `/api/admin/catalog/products/${productId}` && request.method === 'GET') {
    send(200, { product: productDto() });
    return;
  }
  if (pathname === `/api/admin/catalog/products/${createdProductId}` && request.method === 'GET') {
    if (createdProduct) createdProduct.variants = [...createdVariants];
    send(
      createdProduct ? 200 : 404,
      createdProduct
        ? { product: createdProduct }
        : { error: { code: 'CATALOG_NOT_FOUND', message: 'Không tìm thấy.' } },
    );
    return;
  }
  if (pathname === `/api/admin/catalog/products/${createdProductId}/variants` && request.method === 'POST') {
    if (invalidCsrf()) {
      send(403, { error: { code: 'FORBIDDEN', message: 'Yêu cầu không hợp lệ.' } });
      return;
    }
    const body = await new Promise((resolve) => {
      let raw = '';
      request.on('data', (part) => {
        raw += part;
      });
      request.on('end', () => resolve(raw ? JSON.parse(raw) : {}));
    });
    createdVariantPayload = body;
    const attributes = {};
    const attributeLabels = {};
    for (const row of body.attributeRows ?? []) {
      if (!row.label?.trim() && !row.value?.trim()) continue;
      attributes[row.key] = row.value.trim();
      attributeLabels[row.key] = row.label.trim();
    }
    const variant = {
      id: createdVariantId,
      sku: `SP000123-V${String(createdVariants.length + 1).padStart(3, '0')}`,
      attributes,
      attributeLabels,
      priceVnd: String(body.priceVnd),
      isActive: body.isActive ?? true,
      isArchived: false,
      shippingGroupId: body.shippingGroupId ?? null,
    };
    createdVariants.push(variant);
    if (createdProduct) createdProduct.variants = [...createdVariants];
    send(201, { variant });
    return;
  }
  if (pathname === `/api/admin/catalog/variants/${createdVariantId}` && request.method === 'PATCH') {
    const body = await new Promise((resolve) => {
      let raw = '';
      request.on('data', (part) => {
        raw += part;
      });
      request.on('end', () => resolve(raw ? JSON.parse(raw) : {}));
    });
    if (body.sku && body.sku !== createdVariants[0]?.sku) {
      send(400, { error: { code: 'SKU_IMMUTABLE', message: 'SKU được giữ nguyên sau khi tạo.' } });
      return;
    }
    const existing = createdVariants.find((variant) => variant.id === createdVariantId);
    if (!existing) {
      send(404, { error: { code: 'CATALOG_NOT_FOUND', message: 'Không tìm thấy.' } });
      return;
    }
    if (body.attributeRows) {
      existing.attributes = {};
      existing.attributeLabels = {};
      for (const row of body.attributeRows) {
        if (!row.label?.trim() && !row.value?.trim()) continue;
        existing.attributes[row.key] = row.value.trim();
        existing.attributeLabels[row.key] = row.label.trim();
      }
    }
    if (body.priceVnd !== undefined) existing.priceVnd = String(body.priceVnd);
    if (body.isActive !== undefined) existing.isActive = body.isActive;
    send(200, { variant: existing });
    return;
  }
  if (pathname === `/api/admin/catalog/products/${productId}` && request.method === 'PATCH') {
    const body = await new Promise((resolve) => {
      let raw = '';
      request.on('data', (part) => {
        raw += part;
      });
      request.on('end', () => resolve(raw ? JSON.parse(raw) : {}));
    });
    if (body.businessStatus) productStatus = body.businessStatus;
    send(200, { product: productDto() });
    return;
  }
  if (pathname === `/api/admin/catalog/variants/${variantId}/archive` && request.method === 'POST') {
    variantArchived = true;
    const event = lifecycleEvent('VARIANT', variantId, 'ARCHIVE');
    send(200, { variant: { id: variantId, isArchived: true }, lifecycleEvent: event });
    return;
  }
  if (pathname === `/api/admin/catalog/variants/${variantId}/restore` && request.method === 'POST') {
    variantArchived = false;
    variantActive = false;
    const event = lifecycleEvent('VARIANT', variantId, 'RESTORE');
    send(200, { variant: { id: variantId, isArchived: false, isActive: false }, lifecycleEvent: event });
    return;
  }
  send(404, { error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } });
});

await new Promise((resolve, reject) => {
  apiStub.once('error', reject);
  apiStub.listen(3001, '127.0.0.1', resolve);
});
const browser = await connectCatalogChrome(applicationUrl);

async function setCookie(value) {
  await browser.command('Network.setCookie', {
    name: 'auth.sid',
    value,
    url: applicationUrl,
    sameSite: 'Lax',
  });
}

async function waitForListQuery(predicate, label) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (productListRequests.some(predicate)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Expected list request not observed for ${label}: ${JSON.stringify(productListRequests)}`);
}

async function waitForCategoryPickerQuery(predicate, label) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (categoryPickerRequests.some(predicate)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `Expected category picker request not observed for ${label}: ${JSON.stringify(categoryPickerRequests)}`,
  );
}

function rowMenuTriggerSelector(recordLabel) {
  return `button[aria-label=${JSON.stringify(`Thao tác khác cho ${recordLabel}`)}]`;
}

async function openRowMenu(recordLabel) {
  const triggerSelector = rowMenuTriggerSelector(recordLabel);
  await browser.evaluate(
    `(() => { const button = Array.from(document.querySelectorAll(${JSON.stringify(triggerSelector)})).find(item => item.getClientRects().length > 0); if (!button) throw new Error('Visible row action menu not found: ' + ${JSON.stringify(recordLabel)} + '; route=' + location.pathname + '; viewport=' + innerWidth + '; body=' + document.body.innerText.slice(0, 500) + '; matching=' + JSON.stringify(Array.from(document.querySelectorAll('button[aria-label]')).map(item => ({ label: item.getAttribute('aria-label'), visible: item.getClientRects().length > 0 })))); button.scrollIntoView({ block: 'nearest', inline: 'nearest' }); button.focus(); const options = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true }; button.dispatchEvent(new PointerEvent('pointerdown', options)); button.dispatchEvent(new PointerEvent('pointerup', options)); button.dispatchEvent(new MouseEvent('click', options)); })()`,
  );
  await browser.waitFor('Boolean(document.querySelector("[role=menu]"))', `actions menu for ${recordLabel}`);
}

async function openRowMenuByKeyboard(recordLabel) {
  const triggerSelector = rowMenuTriggerSelector(recordLabel);
  await browser.evaluate(
    `(() => { const button = document.querySelector(${JSON.stringify(triggerSelector)}); if (!button) throw new Error('Row action menu not found: ' + ${JSON.stringify(recordLabel)}); button.focus(); button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })); })()`,
  );
  await browser.waitFor(
    'Boolean(document.querySelector("[role=menu]"))',
    `keyboard opens actions menu for ${recordLabel}`,
  );
}

async function selectRowMenuAction(recordLabel, actionLabel) {
  await openRowMenu(recordLabel);
  await browser.waitFor(
    `Array.from(document.querySelectorAll('[role="menuitem"]')).some(item => item.innerText.trim() === ${JSON.stringify(actionLabel)})`,
    `menu item ${actionLabel}`,
  );
  await browser.clickText('[role="menuitem"]', actionLabel);
  await browser.waitFor('!document.querySelector("[role=menu]")', 'menu closes after action selection');
}

async function escapeMenuToTrigger(recordLabel) {
  await browser.pressKey('Escape', 'Escape', 27);
  if (await browser.evaluate('Boolean(document.querySelector("[role=menu]"))')) {
    await browser.evaluate(
      'document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))',
    );
  }
  await browser.waitFor('!document.querySelector("[role=menu]")', 'Escape closes the actions menu');
  await browser.waitFor(
    `document.activeElement?.getAttribute('aria-label') === ${JSON.stringify(`Thao tác khác cho ${recordLabel}`)}`,
    'Escape returns focus to the menu trigger',
  );
}

async function assertRowMenuFitsViewport(recordLabel) {
  const selector = rowMenuTriggerSelector(recordLabel);
  const geometry = JSON.parse(
    await browser.evaluate(
      `JSON.stringify((() => { const menu = document.querySelector("[role=menu]"); const trigger = Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(item => item.getClientRects().length > 0); const menuRect = menu?.getBoundingClientRect(); const triggerRect = trigger?.getBoundingClientRect(); return { side: menu?.dataset.side, menu: menuRect && { left: menuRect.left, right: menuRect.right, top: menuRect.top, bottom: menuRect.bottom }, trigger: triggerRect && { left: triggerRect.left, right: triggerRect.right, width: triggerRect.width, height: triggerRect.height }, viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth }; })())`,
    ),
  );
  assert.ok(geometry.menu, `Expected an open menu: ${JSON.stringify(geometry)}`);
  assert.ok(
    geometry.menu.left >= 0 && geometry.menu.right <= geometry.viewport.width,
    `Menu must fit viewport width: ${JSON.stringify(geometry)}`,
  );
  assert.ok(
    geometry.menu.top >= 0 && geometry.menu.bottom <= geometry.viewport.height,
    `Menu must fit viewport height: ${JSON.stringify(geometry)}`,
  );
  assert.ok(
    geometry.documentWidth <= geometry.viewport.width,
    `Menu must not create page overflow: ${JSON.stringify(geometry)}`,
  );
  return geometry;
}

async function assertNoOverflow(width) {
  const result = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ viewport: innerWidth, scroll: document.documentElement.scrollWidth })',
    ),
  );
  assert.equal(result.viewport, width);
  assert.ok(result.scroll <= width, `Catalog lifecycle page overflowed: ${JSON.stringify(result)}`);
}

async function submitSearch() {
  await browser.evaluate(`(() => {
    const button = Array.from(document.querySelectorAll('button')).find(item => item.innerText.trim() === 'Tìm kiếm');
    if (!button) throw new Error('Search button not found');
    button.focus();
    button.click();
  })()`);
}

try {
  await browser.command('Page.enable');
  await browser.command('Runtime.enable');
  await browser.command('Network.enable');
  await browser.command('Network.clearBrowserCookies');
  await setCookie(adminCookie);
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/admin/catalog/categories`);
  await browser.waitFor(
    'document.body.innerText.includes("Cây danh mục") && document.body.innerText.includes("Lifecycle root")',
    'category action menu fixture',
  );
  await browser.evaluate('document.querySelector("tbody tr")?.scrollIntoView({ block: "end" })');
  await openRowMenu('Lifecycle root');
  await browser.evaluate('document.querySelector("[role=menuitem]")?.focus()');
  await browser.waitFor(
    'document.activeElement?.innerText.trim() === "Xem lịch sử"',
    'focus enters the first category menu action',
  );
  const categoryMenuGeometry = await assertRowMenuFitsViewport('Lifecycle root');
  assert.ok(
    categoryMenuGeometry.menu.left >= 0 &&
      categoryMenuGeometry.menu.right <= categoryMenuGeometry.viewport.width,
  );
  await escapeMenuToTrigger('Lifecycle root');
  await openRowMenuByKeyboard('Lifecycle root');
  await browser.waitFor(
    'document.activeElement?.getAttribute("role") === "menuitem"',
    'keyboard-opened menu receives focus',
  );
  await escapeMenuToTrigger('Lifecycle root');
  await selectRowMenuAction('Lifecycle root', 'Xem lịch sử');
  await browser.waitFor(
    'document.body.innerText.includes("Lịch sử thao tác")',
    'category menu opens the existing history dialog',
  );
  await browser.clickText('button', 'Đóng');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'category history dialog closes');
  await new Promise((resolve) => setTimeout(resolve, 250));
  const categoryHistoryFocus = JSON.parse(
    await browser.evaluate(
      `JSON.stringify({ activeLabel: document.activeElement?.getAttribute('aria-label'), activeText: document.activeElement?.innerText, triggerPresent: Boolean(document.querySelector(${JSON.stringify(rowMenuTriggerSelector('Lifecycle root'))})) })`,
    ),
  );
  assert.equal(
    categoryHistoryFocus.activeLabel,
    'Thao tác khác cho Lifecycle root',
    `category history closes to its action menu trigger: ${JSON.stringify(categoryHistoryFocus)}`,
  );

  await browser.navigate(`${applicationUrl}/admin/catalog/products`);
  await browser.waitFor(
    'document.body.innerText.includes("Sản phẩm và SKU") && document.body.innerText.includes("Lifecycle sofa")',
    'active product catalog',
  );
  await browser.evaluate('document.querySelector("tbody tr")?.scrollIntoView({ block: "end" })');
  await selectRowMenuAction('Lifecycle sofa', 'Lưu trữ');
  await browser.waitFor(
    'document.body.innerText.includes("Sản phẩm sẽ bị ẩn khỏi cửa hàng")',
    'product menu opens the existing archive confirmation',
  );
  assert.equal(
    productArchived,
    false,
    'opening the product menu action and confirmation does not archive yet',
  );
  await browser.clickText('button', 'Hủy');
  await browser.waitFor('!document.querySelector("[role=dialog]")', 'product archive confirmation closes');
  await new Promise((resolve) => setTimeout(resolve, 250));
  const productArchiveFocus = JSON.parse(
    await browser.evaluate(
      `JSON.stringify({ activeLabel: document.activeElement?.getAttribute('aria-label'), triggerPresent: Boolean(document.querySelector(${JSON.stringify(rowMenuTriggerSelector('Lifecycle sofa'))})) })`,
    ),
  );
  assert.equal(
    productArchiveFocus.activeLabel,
    'Thao tác khác cho Lifecycle sofa',
    `canceling product archive returns focus to the menu trigger: ${JSON.stringify(productArchiveFocus)}`,
  );

  await browser.navigate(`${applicationUrl}/admin/catalog/products/new`);
  await browser.waitFor(
    'document.body.innerText.includes("Tạo sản phẩm") && document.body.innerText.includes("Tự tạo khi lưu")',
    'new product identity fields',
  );
  await browser.setField('Tên sản phẩm', 'Tủ gỗ Đà Lạt');
  await browser.waitFor(
    'document.getElementById("product-slug")?.value === "tu-go-da-lat"',
    'Vietnamese slug suggestion',
  );
  await browser.setField('Slug', 'custom-cabinet-slug');
  await browser.setField('Tên sản phẩm', 'Bàn gỗ mới');
  assert.equal(
    await browser.evaluate('document.getElementById("product-slug")?.value'),
    'custom-cabinet-slug',
    'manual slug edit stops name-driven suggestions',
  );
  await browser.clickText('button', 'Chọn danh mục');
  await browser.waitFor('document.body.innerText.includes("Danh mục có thể chọn")', 'category picker dialog');
  const pickerRequestCount = categoryPickerRequests.length;
  await browser.setField('Tìm theo tên hoặc đường dẫn danh mục', 'Lifecycle root');
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(
    categoryPickerRequests.length,
    pickerRequestCount,
    'category picker search remains draft until submit',
  );
  await browser.evaluate('document.getElementById("product-category-picker-search")?.focus()');
  assert.equal(await browser.evaluate('document.activeElement?.id'), 'product-category-picker-search');
  await browser.clickText('button', 'Tìm kiếm');
  await waitForCategoryPickerQuery(
    (query) => query.includes('q=Lifecycle+root'),
    'submitted full-path category search',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Sofa picker 10")',
    'full-path category search result',
  );
  await browser.clickText('button', 'Trang sau');
  await waitForCategoryPickerQuery(
    (query) => query.includes('q=Lifecycle+root') && query.includes('page=2'),
    'category picker applied-query pagination',
  );
  await browser.waitFor('document.body.innerText.includes("Lifecycle child")', 'category picker page two');
  await browser.evaluate(
    `(() => { const row = Array.from(document.querySelectorAll('tbody tr')).find(item => item.innerText.includes('Lifecycle child')); const button = row && Array.from(row.querySelectorAll('button')).find(item => item.innerText.trim() === 'Chọn'); if (!button) throw new Error('Category choice action not found'); button.click(); })()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Lifecycle root / Lifecycle child") && !document.body.innerText.includes("Danh mục có thể chọn")',
    'selected category full path',
  );
  await browser.clickText('button', 'Chọn danh mục');
  await browser.waitFor(
    'document.body.innerText.includes("Danh mục có thể chọn")',
    'reopened category picker',
  );
  const requestsBeforeRetainedSelectionSearch = categoryPickerRequests.length;
  await browser.setField('Tìm theo tên hoặc đường dẫn danh mục', 'Lifecycle root');
  await browser.evaluate('document.getElementById("product-category-picker-search")?.focus()');
  await browser.clickText('button', 'Tìm kiếm');
  await waitForCategoryPickerQuery(
    (query) =>
      categoryPickerRequests.length > requestsBeforeRetainedSelectionSearch &&
      query.includes('q=Lifecycle+root'),
    'category search while retaining selection',
  );
  await browser.waitFor(
    'document.body.innerText.includes("Sofa picker 10")',
    'category search rows before paging',
  );
  await browser.clickText('button', 'Trang sau');
  await waitForCategoryPickerQuery(
    (query) => query.includes('q=Lifecycle+root') && query.includes('page=2'),
    'category paging while retaining selection',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=dialog] tbody tr")).some(row => row.innerText.includes("Lifecycle child"))',
    'category picker second page with retained selection',
  );
  const selectedPickerState = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ categoryPath: document.querySelector("#product-category-trigger")?.previousElementSibling?.innerText, rows: Array.from(document.querySelectorAll("tbody tr")).map(row => ({ text: row.innerText, selected: row.getAttribute("aria-selected"), id: row.getAttribute("data-category-id") })) })',
    ),
  );
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("tbody tr")).some(row => row.getAttribute("aria-selected") === "true" && row.innerText.includes("Lifecycle child"))',
    ),
    true,
    `previously selected category remains selected while paging: ${JSON.stringify(selectedPickerState)}`,
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Lifecycle root / Lifecycle child")'),
    true,
    'form path remains selected while dialog query/page changes',
  );
  await browser.clickText('button', 'Hủy');
  await browser.waitFor(
    '!document.body.innerText.includes("Danh mục có thể chọn") && document.body.innerText.includes("Lifecycle root / Lifecycle child")',
    'cancel preserves category selection',
  );
  await browser.waitFor(
    'document.activeElement?.id === "product-category-trigger"',
    'category picker cancel focus return',
  );
  assert.equal(
    await browser.evaluate('document.activeElement?.id'),
    'product-category-trigger',
    'cancel restores focus to category picker trigger',
  );
  await browser.clickText('button', 'Chọn danh mục');
  await browser.waitFor(
    'document.body.innerText.includes("Danh mục có thể chọn")',
    'picker reopened for Escape',
  );
  await browser.clickText('button', 'Hủy');
  await browser.waitFor(
    '!document.body.innerText.includes("Danh mục có thể chọn") && document.body.innerText.includes("Lifecycle root / Lifecycle child")',
    'cancel preserves category selection after a second picker visit',
  );
  await browser.clickText('button', 'Lưu sản phẩm');
  await browser.waitFor(
    `location.pathname === "/admin/catalog/products/${createdProductId}" && document.getElementById("product-code")?.innerText === "SP000123"`,
    'generated productCode appears after successful create',
  );
  assert.equal(
    Object.hasOwn(createdProductPayload, 'productCode'),
    false,
    'new product form must not submit a client productCode',
  );
  await browser.clickText('button', 'Thêm SKU');
  await browser.waitFor(
    'document.body.innerText.includes("Thêm biến thể SKU") && document.getElementById("variant-sku")?.innerText === "Tự tạo khi lưu"',
    'SKU code is system-generated in new variant form',
  );
  assert.equal(
    await browser.evaluate('document.querySelector("input#variant-sku") === null'),
    true,
    'new SKU is not an editable text input',
  );
  await browser.setField('Giá (VND)', '0');
  for (let remaining = 2; remaining >= 0; remaining -= 1) {
    await browser.evaluate('document.querySelector("button[aria-label^=\\"Gỡ thuộc tính\\"]")?.click()');
    await browser.waitFor(
      `document.querySelectorAll('button[aria-label^="Gỡ thuộc tính"]').length === ${remaining}`,
      'remove an unused suggested attribute row',
    );
  }
  await browser.clickText('button', 'Thêm biến thể');
  await browser.waitFor(
    'document.body.innerText.includes("SP000123-V001") && document.body.innerText.includes("SKU mặc định")',
    'default SKU created without attributes',
  );
  assert.equal(
    Object.hasOwn(createdVariantPayload, 'sku'),
    false,
    'new variant request must not submit a client SKU',
  );
  const defaultSkuRow = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ text: Array.from(document.querySelectorAll("tbody tr")).find(row => row.innerText.includes("SP000123-V001"))?.innerText })',
    ),
  );
  assert.ok(defaultSkuRow.text.includes('SKU mặc định'));
  await selectRowMenuAction('SKU SP000123-V001', 'Xem lịch sử');
  await browser.waitFor(
    'document.body.innerText.includes("Lịch sử thao tác")',
    'SKU row menu opens the existing history dialog',
  );
  await browser.clickText('button', 'Đóng');
  await browser.waitFor(
    `document.activeElement?.getAttribute('aria-label') === ${JSON.stringify('Thao tác khác cho SKU SP000123-V001')}`,
    'SKU history returns focus to its row menu trigger',
  );
  await browser.evaluate(
    `(() => { const row = Array.from(document.querySelectorAll('tbody tr')).find(item => item.innerText.includes('SP000123-V001')); const button = row && Array.from(row.querySelectorAll('button')).find(item => item.innerText.trim() === 'Sửa'); if (!button) throw new Error('Variant edit action not found'); button.click(); })()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Sửa biến thể SKU") && document.getElementById("variant-sku")?.innerText === "SP000123-V001"',
    'SKU identifier stays read-only when editing',
  );
  await browser.clickText('button', 'Thêm thuộc tính');
  await browser.setField('Tên thuộc tính', 'Độ cứng');
  await browser.setField('Giá trị', 'Cứng vừa');
  await browser.clickText('button', 'Lưu biến thể');
  await browser.waitFor(
    'document.body.innerText.includes("Độ cứng: Cứng vừa") && document.body.innerText.includes("SP000123-V001")',
    'custom attribute label/value persisted with stable SKU',
  );
  await browser.setViewport(360, 800);
  await openRowMenu('SKU SP000123-V001');
  const mobileSkuMenuGeometry = await assertRowMenuFitsViewport('SKU SP000123-V001');
  assert.ok(
    mobileSkuMenuGeometry.trigger.width >= 40 &&
      mobileSkuMenuGeometry.trigger.height >= 40 &&
      mobileSkuMenuGeometry.trigger.right <= mobileSkuMenuGeometry.viewport.width,
    `Mobile SKU menu trigger meets the target size and stays visible: ${JSON.stringify(mobileSkuMenuGeometry)}`,
  );
  await escapeMenuToTrigger('SKU SP000123-V001');
  await browser.setViewport(1280, 800);
  await browser.clickText('a', 'Quay lại sản phẩm');
  await browser.waitFor(
    'location.pathname === "/admin/catalog/products" && document.body.innerText.includes("Lifecycle sofa")',
    'return to product list after successful product creation',
  );

  const beforeDraft = productListRequests.length;
  await browser.setField('Tìm theo tên, mã hoặc SKU', 'no-match');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    productListRequests.length,
    beforeDraft,
    'typing a filter must not request or apply results before Search',
  );
  await submitSearch();
  await waitForListQuery((query) => query.includes('q=no-match'), 'submitted product search');
  await browser.waitFor(
    'document.body.innerText.includes("Chưa có sản phẩm phù hợp")',
    'active search empty state',
  );
  await browser.clickText('button', 'Xóa bộ lọc');
  await browser.waitFor('document.body.innerText.includes("Lifecycle sofa")', 'product after clear');

  const productRowHeight = await browser.evaluate(
    'document.querySelector("tbody tr")?.getBoundingClientRect().height',
  );
  await browser.evaluate(`document.querySelector('tbody tr')?.scrollIntoView({ block: 'end' })`);
  await openRowMenu('Lifecycle sofa');
  await browser.evaluate('document.querySelector("[role=menuitem]")?.focus()');
  await browser.waitFor(
    'document.activeElement?.innerText.trim() === "Xem lịch sử"',
    'focus enters the first product menu action',
  );
  const productMenuGeometry = await assertRowMenuFitsViewport('Lifecycle sofa');
  assert.equal(productMenuGeometry.side, 'top', 'a menu near the viewport bottom flips above the trigger');
  assert.equal(
    await browser.evaluate('document.querySelector("tbody tr")?.getBoundingClientRect().height'),
    productRowHeight,
    'opening a portal menu does not change the row height',
  );
  await escapeMenuToTrigger('Lifecycle sofa');
  await selectRowMenuAction('Lifecycle sofa', 'Lưu trữ');
  await browser.waitFor(
    'document.body.innerText.includes("Sản phẩm sẽ bị ẩn khỏi cửa hàng")',
    'product archive confirmation',
  );
  assert.equal(
    await browser.evaluate(
      'document.activeElement !== document.body && document.activeElement.matches(":focus-visible")',
    ),
    true,
    'archive dialog keeps visible keyboard focus',
  );
  await browser.clickText('button', 'Lưu trữ sản phẩm');
  await browser.waitFor(
    'document.body.innerText.includes("Đã lưu trữ sản phẩm")',
    'product archive success message',
  );
  await browser.waitFor(
    'document.activeElement?.tagName === "HEADER" && document.activeElement?.getAttribute("tabindex") === "-1"',
    'focus falls back after archived row disappears',
  );
  assert.equal(productArchived, true);

  await browser.clickText('button', 'Đã lưu trữ');
  await browser.waitFor(
    'document.body.innerText.includes("Sản phẩm đã lưu trữ") && document.body.innerText.includes("Lifecycle sofa")',
    'archived product list',
  );
  await browser.command('Page.reload');
  await browser.waitFor(
    'document.body.innerText.includes("Sản phẩm đã lưu trữ") && document.body.innerText.includes("Lifecycle sofa")',
    'direct archived URL reload',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=tab][aria-selected=true]")).some(tab => tab.innerText.trim() === "Sản phẩm")',
    'Back returns to normal product tab',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'Array.from(document.querySelectorAll("[role=tab][aria-selected=true]")).some(tab => tab.innerText.trim() === "Đã lưu trữ")',
    'Forward returns to archived tab',
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle sofa"))',
    'archived product row loads after Forward',
  );
  await selectRowMenuAction('Lifecycle sofa', 'Xem lịch sử');
  await browser.waitFor(
    'document.body.innerText.includes("Lịch sử thao tác") && document.body.innerText.includes("Admin Smoke")',
    'product lifecycle history',
  );
  await browser.clickText('button', 'Đóng');
  await browser.waitFor('!document.body.innerText.includes("Lịch sử thao tác")', 'history dialog closes');
  await browser.waitFor(
    `document.activeElement?.getAttribute('aria-label') === ${JSON.stringify('Thao tác khác cho Lifecycle sofa')}`,
    'history focus returns to the menu trigger',
  );
  assert.equal(
    await browser.evaluate('document.activeElement?.getAttribute("aria-label")'),
    'Thao tác khác cho Lifecycle sofa',
    'history dialog returns focus to its menu trigger',
  );
  await selectRowMenuAction('Lifecycle sofa', 'Xem lịch sử');
  await browser.waitFor(
    'document.body.innerText.includes("Lịch sử thao tác")',
    'reopened product lifecycle history',
  );
  await browser.clickText('button', 'Đóng');
  const beforeArchivedDraft = productListRequests.length;
  await browser.setField('Tìm theo tên, mã hoặc SKU', 'not-found');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    productListRequests.length,
    beforeArchivedDraft,
    'archived query is also applied only after Search',
  );
  await submitSearch();
  await waitForListQuery(
    (query) => query.includes('view=archived') && query.includes('q=not-found'),
    'submitted archived search',
  );
  await browser.clickText('button', 'Xóa bộ lọc');
  await browser.waitFor('document.body.innerText.includes("Lifecycle sofa")', 'archived product after clear');
  await browser.clickText('button', 'Khôi phục');
  await browser.waitFor(
    'document.body.innerText.includes("Xác nhận khôi phục?") && document.body.innerText.includes("Mã sản phẩm: LIFECYCLE-SOFA")',
    'product restore confirmation',
  );
  assert.equal(
    productArchived,
    true,
    'opening the restore confirmation must not mutate the archived product',
  );
  await browser.clickText('button', 'Hủy');
  assert.equal(productArchived, true, 'canceling restore keeps the product archived');
  await browser.clickText('button', 'Khôi phục');
  await browser.waitFor(
    'document.body.innerText.includes("Xác nhận khôi phục?")',
    'reopened product restore confirmation',
  );
  await browser.clickText('button', 'Khôi phục sản phẩm');
  await browser.waitFor('document.body.innerText.includes("Đã khôi phục sản phẩm")', 'product restore state');
  assert.equal(productArchived, false);
  assert.equal(productStatus, 'DISCONTINUED');

  await fetch(`${apiOrigin}/__test/seed-archived-sku`, { method: 'POST' });
  await browser.clickText('button', 'SKU');
  await browser.waitFor(
    'document.body.innerText.includes("SKU đã lưu trữ") && document.body.innerText.includes("LIFECYCLE-SKU-01")',
    'archived SKU list',
  );
  await selectRowMenuAction('SKU LIFECYCLE-SKU-01', 'Xem lịch sử');
  await browser.waitFor('document.body.innerText.includes("Lịch sử thao tác")', 'SKU lifecycle history');
  await browser.clickText('button', 'Đóng');
  await browser.clickText('button', 'Khôi phục');
  await browser.waitFor(
    'document.body.innerText.includes("Xác nhận khôi phục?") && document.body.innerText.includes("LIFECYCLE-SKU-01")',
    'SKU restore confirmation',
  );
  assert.equal(variantArchived, true, 'opening the restore confirmation must not mutate the archived SKU');
  await browser.clickText('button', 'Khôi phục SKU');
  await browser.waitFor('document.body.innerText.includes("Đã khôi phục SKU")', 'SKU restored inactive');
  assert.equal(variantArchived, false);
  assert.equal(variantActive, false);
  await fetch(`${apiOrigin}/__test/seed-archived-sku`, { method: 'POST' });
  await fetch(`${apiOrigin}/__test/reactivate-product`, { method: 'POST' });
  await browser.command('Network.clearBrowserCookies');
  await setCookie(customerCookie);
  await browser.navigate(`${applicationUrl}/cart`);
  await browser.waitFor(
    'document.body.innerText.includes("SKU này đã được lưu trữ") && document.body.innerText.includes("LIFECYCLE-SKU-01")',
    'old archived cart line',
  );
  await browser.evaluate(
    `(() => { const button = document.querySelector('button[aria-label="Tăng số lượng"]'); if (!button) throw new Error('Cart quantity increase control not found'); button.click(); })()`,
  );
  await browser.clickText('button', 'Cập nhật giỏ hàng');
  await browser.waitFor(
    'document.body.innerText.includes("Không thể cập nhật số lượng")',
    'blocked increase for old cart line',
  );
  await browser.evaluate(
    `(() => { const button = document.querySelector('button[aria-label="Xóa Lifecycle sofa khỏi giỏ hàng"]'); if (!button) throw new Error('Cart line remove control not found'); button.click(); })()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Giỏ hàng đang trống")',
    'remove archived cart line',
  );
  await assertNoOverflow(1280);
  await browser.setViewport(768, 900);
  await assertNoOverflow(768);
  await browser.setViewport(360, 800);
  await assertNoOverflow(360);

  await browser.command('Network.clearBrowserCookies');
  await setCookie(adminCookie);
  await browser.setViewport(1280, 800);
  await browser.navigate(`${applicationUrl}/admin/catalog/categories`);
  await browser.waitFor(
    'document.body.innerText.includes("Cây danh mục") && document.body.innerText.includes("Lifecycle root")',
    'category tree',
  );
  const categoryTabStyle = JSON.parse(
    await browser.evaluate(
      'JSON.stringify((() => { const tab = document.getElementById("catalog-categories-view-active-tab"); const style = getComputedStyle(tab); const bar = tab?.closest("[role=tablist]"); return { role: tab?.getAttribute("role"), selected: tab?.getAttribute("aria-selected"), className: tab?.className, fontSize: style.fontSize, fontWeight: style.fontWeight, borderBottomWidth: style.borderBottomWidth, background: style.backgroundColor, barHeight: bar?.getBoundingClientRect().height, topGap: bar ? getComputedStyle(bar.parentElement).marginTop : null }; })())',
    ),
  );
  assert.equal(categoryTabStyle.role, 'tab');
  assert.equal(categoryTabStyle.selected, 'true');
  assert.equal(categoryTabStyle.fontSize, '14px');
  assert.equal(categoryTabStyle.fontWeight, '700');
  assert.equal(categoryTabStyle.background, 'rgba(0, 0, 0, 0)');
  assert.ok(
    categoryTabStyle.barHeight <= 48 && categoryTabStyle.topGap === '12px',
    `Catalog tab strip keeps compact vertical spacing: ${JSON.stringify(categoryTabStyle)}`,
  );
  assert.ok(
    categoryTabStyle.className.includes('font-semibold') &&
      categoryTabStyle.className.includes('border-b-2') &&
      categoryTabStyle.className.includes('border-forest'),
    JSON.stringify(categoryTabStyle),
  );
  await browser.evaluate(
    'document.getElementById("catalog-categories-view-active-tab")?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", code: "ArrowRight", bubbles: true, cancelable: true }))',
  );
  await browser.waitFor(
    'new URLSearchParams(location.search).get("view") === "archived" && document.getElementById("catalog-categories-view-archived-tab")?.getAttribute("aria-selected") === "true"',
    'ArrowRight selects the archived tab and updates the URL',
  );
  await browser.evaluate('history.back()');
  await browser.waitFor(
    'new URLSearchParams(location.search).get("view") !== "archived" && document.getElementById("catalog-categories-view-active-tab")?.getAttribute("aria-selected") === "true"',
    'Back restores the active tab',
  );
  await browser.evaluate('history.forward()');
  await browser.waitFor(
    'new URLSearchParams(location.search).get("view") === "archived" && document.getElementById("catalog-categories-view-archived-tab")?.getAttribute("aria-selected") === "true"',
    'Forward restores the archived tab',
  );
  await browser.evaluate(
    'document.getElementById("catalog-categories-view-archived-tab")?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", code: "ArrowLeft", bubbles: true, cancelable: true }))',
  );
  await browser.waitFor(
    'new URLSearchParams(location.search).get("view") !== "archived" && document.getElementById("catalog-categories-view-active-tab")?.getAttribute("aria-selected") === "true"',
    'ArrowLeft returns to the active tab',
  );

  await browser.evaluate(
    `document.querySelector('button[aria-label="Thu gọn danh mục Lifecycle root"]')?.click()`,
  );
  await browser.waitFor(
    '!Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle child")) && Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle second child"))',
    'collapsing one branch keeps the other branch open',
  );
  await browser.evaluate(
    `document.querySelector('button[aria-label="Mở rộng danh mục Lifecycle root"]')?.click()`,
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle child"))',
    'first branch reopens independently',
  );
  await browser.evaluate(
    `document.querySelector('button[aria-label="Thu gọn danh mục Lifecycle second root"]')?.click()`,
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle child")) && !Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle second child"))',
    'second branch collapse leaves first branch open',
  );
  await browser.evaluate(
    `document.querySelector('button[aria-label="Mở rộng danh mục Lifecycle second root"]')?.click()`,
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle second child"))',
    'second branch reopens independently',
  );
  await browser.evaluate(
    `document.querySelector('button[aria-label="Thu gọn danh mục Lifecycle root"]')?.click()`,
  );
  await browser.setField('Tìm theo tên danh mục', 'Lifecycle child');
  await submitSearch();
  await browser.waitFor(
    'new URLSearchParams(location.search).get("q") === "Lifecycle child" && document.querySelector("button[aria-label=\\"Thu gọn danh mục Lifecycle root\\"]") && Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle child"))',
    'search opens the parent branch containing the matched child',
  );
  await browser.clickText('button', 'Xóa bộ lọc');
  await browser.waitFor(
    '!new URLSearchParams(location.search).has("q") && document.querySelector("button[aria-label=\\"Mở rộng danh mục Lifecycle root\\"]") && !Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle child"))',
    'clearing search returns to the stored collapsed state',
  );
  await browser.evaluate(
    `document.querySelector('button[aria-label="Mở rộng danh mục Lifecycle root"]')?.click()`,
  );
  await browser.waitFor(
    'Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle child"))',
    'root expanded before mobile/category action checks',
  );
  await browser.setViewport(360, 800);
  await openRowMenu('Lifecycle root');
  const mobileMenuGeometry = await assertRowMenuFitsViewport('Lifecycle root');
  assert.ok(
    mobileMenuGeometry.trigger.right <= mobileMenuGeometry.viewport.width &&
      mobileMenuGeometry.trigger.width >= 40 &&
      mobileMenuGeometry.trigger.height >= 40,
    `Mobile menu trigger must have a usable, visible hit area: ${JSON.stringify(mobileMenuGeometry)}`,
  );
  await escapeMenuToTrigger('Lifecycle root');
  await browser.setViewport(1280, 800);
  assert.equal(
    await browser.evaluate(
      'Array.from(document.querySelectorAll("button")).some(button => /Ẩn|Bật nhánh/.test(button.innerText))',
    ),
    false,
    'category management must not expose hide/enable controls',
  );
  assert.equal(
    await browser.evaluate('document.body.innerText.includes("Đang ẩn")'),
    false,
    'category management must not use the legacy hidden badge',
  );
  await selectRowMenuAction('Lifecycle root', 'Lưu trữ');
  await browser.waitFor(
    'document.body.innerText.includes("Lưu trữ cả nhánh danh mục?") && document.body.innerText.includes("Lifecycle child") && document.body.innerText.includes("LIFECYCLE-SOFA")',
    'whole-branch preview and child-level blocker',
  );
  assert.equal(
    await browser.evaluate(
      'document.querySelector("button[aria-busy=true]") === null && Array.from(document.querySelectorAll("button")).find(button => button.innerText.includes("Lưu trữ 2 danh mục"))?.disabled === true',
    ),
    true,
    'selling child product blocks branch confirmation',
  );
  const blockerLink = JSON.parse(
    await browser.evaluate(
      'JSON.stringify({ href: Array.from(document.querySelectorAll("a")).find(link => link.innerText.includes("Mở danh sách sản phẩm"))?.getAttribute("href") })',
    ),
  );
  assert.equal(
    blockerLink.href,
    `/admin/catalog/products?categoryId=${childCategoryId}`,
    'blocker link opens the product list filtered to its category',
  );
  await browser.clickText('a', 'Mở danh sách sản phẩm của danh mục này');
  await browser.waitFor(
    `location.pathname === "/admin/catalog/products" && new URLSearchParams(location.search).get("categoryId") === "${childCategoryId}"`,
    'product list link for blocker',
  );
  await fetch(`${apiOrigin}/__test/discontinue-product`, { method: 'POST' });
  await browser.navigate(`${applicationUrl}/admin/catalog/categories`);
  await browser.waitFor(
    'document.body.innerText.includes("Lifecycle root")',
    'return to category tree after moving blocker',
  );
  await selectRowMenuAction('Lifecycle root', 'Lưu trữ');
  await browser.waitFor(
    'document.body.innerText.includes("Lưu trữ cả nhánh danh mục?") && !document.body.innerText.includes("LIFECYCLE-SOFA")',
    'branch preview after resolving product blocker',
  );
  await browser.clickText('button', 'Lưu trữ 2 danh mục');
  await browser.waitFor(
    'document.body.innerText.includes("Đã lưu trữ 2 danh mục trong nhánh")',
    'whole branch archive success',
  );
  assert.equal(rootArchived, true);
  assert.equal(childArchived, true);
  await browser.clickText('button', 'Đã lưu trữ');
  await browser.waitFor(
    'document.body.innerText.includes("Lifecycle root") && document.body.innerText.includes("Lifecycle child")',
    'archived category tree list',
  );
  await selectRowMenuAction('Lifecycle root', 'Xem lịch sử');
  await browser.waitFor(
    'document.body.innerText.includes("Lịch sử thao tác") && document.body.innerText.includes("Admin Smoke")',
    'category lifecycle history',
  );
  await browser.clickText('button', 'Đóng');
  await browser.evaluate(
    `(() => { const row = Array.from(document.querySelectorAll('tbody tr')).find(item => item.innerText.includes('Lifecycle root')); row.querySelector('button[aria-label^="Lịch sử"]')?.focus(); Array.from(row.querySelectorAll('button')).find(item => item.innerText.trim() === 'Khôi phục').click(); })()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Xác nhận khôi phục danh mục?") && document.body.innerText.includes("Lifecycle root")',
    'category restore confirmation',
  );
  assert.equal(rootArchived, true, 'opening category restore confirmation must not mutate the category');
  await browser.clickText('button', 'Khôi phục danh mục');
  await browser.waitFor(
    'document.body.innerText.includes("Đã khôi phục danh mục Lifecycle root")',
    'parent category restore',
  );
  assert.equal(rootArchived, false);
  assert.equal(childArchived, true, 'restoring the parent must not restore its child');

  await fetch(`${apiOrigin}/__test/hide-root`, { method: 'POST' });
  await browser.navigate(`${applicationUrl}/admin/catalog/categories`);
  await browser.waitFor(
    'document.body.innerText.includes("đã bị ẩn từ trước")',
    'legacy hidden category migration guidance',
  );
  await selectRowMenuAction('Lifecycle root', 'Lưu trữ');
  await browser.waitFor(
    'document.body.innerText.includes("Đã bị ẩn từ trước; vẫn được giữ ngoài cửa hàng")',
    'legacy hidden branch preview',
  );
  await browser.clickText('button', 'Lưu trữ 1 danh mục');
  await browser.waitFor(
    'document.body.innerText.includes("Đã lưu trữ 1 danh mục trong nhánh")',
    'legacy hidden branch archive',
  );
  await browser.clickText('button', 'Đã lưu trữ');
  await browser.waitFor(
    'document.body.innerText.includes("Danh mục đã lưu trữ") && Array.from(document.querySelectorAll("tbody tr")).some(row => row.innerText.includes("Lifecycle root"))',
    'legacy hidden category archived list',
  );
  await browser.evaluate(
    `(() => { const row = Array.from(document.querySelectorAll('tbody tr')).find(item => item.innerText.includes('Lifecycle root')); const button = row && Array.from(row.querySelectorAll('button')).find(item => item.innerText.trim() === 'Khôi phục'); if (!button) throw new Error('Legacy hidden archived category restore action not found: ' + document.body.innerText); button.click(); })()`,
  );
  await browser.waitFor(
    'document.body.innerText.includes("Xác nhận khôi phục danh mục?")',
    'legacy category restore confirmation',
  );
  assert.equal(rootArchived, true, 'legacy category remains archived until confirmation');
  await browser.clickText('button', 'Khôi phục danh mục');
  await browser.waitFor(
    'document.body.innerText.includes("trạng thái hiển thị hiện có được giữ nguyên")',
    'legacy hidden category restore keeps visibility',
  );
  assert.equal(rootActive, false, 'legacy hidden category must remain disabled after restore');
  await browser.setViewport(360, 800);
  await assertNoOverflow(360);

  await browser.command('Network.clearBrowserCookies');
  await setCookie(staffCookie);
  await browser.navigate(`${applicationUrl}/admin/catalog/products`);
  await browser.waitFor(
    '!document.body.innerText.includes("Lifecycle sofa")',
    'STAFF cannot see Admin catalog controls',
  );
  await browser.command('Network.clearBrowserCookies');
  await browser.navigate(`${applicationUrl}/admin/catalog/products`);
  await browser.waitFor('location.pathname === "/login"', 'expired session returns to login');
  console.log(
    'Catalog lifecycle browser smoke passed with API TEST_ONLY stubs: product code/slug, underline tabs with keyboard/URL history, multi-branch tree open/close/search auto-expand, paged category picker, submit-only filters, shared action menus, archive/restore confirmation, branch blocker, legacy-hidden state, role/session and 1280/768/360 widths. This is UI smoke only, not backend or accessibility-audit evidence.',
  );
} finally {
  await browser.close();
  apiStub.closeAllConnections();
  await new Promise((resolve) => apiStub.close(resolve));
}
