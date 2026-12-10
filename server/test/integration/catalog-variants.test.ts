import assert from 'node:assert/strict';
import test from 'node:test';
import { createCategory, createProduct } from '../../src/catalog/catalog-service.js';
import CatalogIdentifierSequence from '../../src/models/CatalogIdentifierSequence.js';
import Variant from '../../src/models/Variant.js';
import Product from '../../src/models/Product.js';
import {
  catalogApiRequest,
  createCatalogUser,
  loginCatalogUser,
  startCatalogApiTest,
  stopCatalogApiTest,
} from '../helpers/catalog-api.js';

test.before(startCatalogApiTest);
test.after(stopCatalogApiTest);

test('a product color sample is shared by exact name without changing SKU identity', async () => {
  const category = await createCategory({ name: 'Sample furniture' });
  const product = await createProduct({
    name: 'Sample seats',
    productCode: 'SAMPLE-SEATS',
    categoryId: category.id,
  });
  const admin = await createCatalogUser('ADMIN', 'color-edit@example.test');
  const session = await loginCatalogUser(admin.email);
  const path = `/api/admin/catalog/products/${product.id}/variants`;
  const create = (attributes: Record<string, string>, colorHex?: string) =>
    catalogApiRequest(path, 'POST', { attributes, priceVnd: '123', colorHex }, session);
  const first = await create({ color: 'Linen', size: 'S' }, '#ab42c0');
  assert.equal(first.status, 201, await first.clone().text());
  const { variant } = await first.json();
  assert.equal(variant.colorHex, '#AB42C0');
  const second = await create({ color: 'Linen', size: 'L' });
  assert.equal((await second.json()).variant.colorHex, '#AB42C0');
  assert.equal((await create({ color: 'Silk' }, '#ab42c0')).status, 201);
  assert.equal((await create({ color: 'Linen', size: 'L' }, '#FFFFFF')).status, 409);
  assert.equal((await create({ size: 'M' }, '#123456')).status, 400);
  const patch = (colorHex: string | null) =>
    catalogApiRequest(`/api/admin/catalog/variants/${variant.id}`, 'PATCH', { colorHex }, session);
  assert.equal((await patch('#do')).status, 400);
  const stale = await catalogApiRequest(
    `/api/admin/catalog/variants/${variant.id}`,
    'PATCH',
    {
      colorValue: 'Old name',
      colorHex: '#000000',
    },
    session,
  );
  assert.equal(stale.status, 409);
  const publicRead = async () =>
    (await (await catalogApiRequest(`/api/catalog/products/${product.slug}`, 'GET')).json()).product
      .variants as Array<{
      id: string;
      sku: string;
      priceVnd: string;
      attributes: Record<string, string>;
      colorHex?: string;
    }>;
  assert.deepEqual(
    (await publicRead()).map((v) => v.colorHex),
    Array(3).fill('#AB42C0'),
  );
  assert.equal((await patch('#123456')).status, 200);
  const variants = await publicRead();
  assert.equal(variants.find((v) => v.id === variant.id)?.sku, variant.sku);
  assert.ok(
    variants.every(
      (v) => v.priceVnd === '123' && v.colorHex === (v.attributes.color === 'Silk' ? '#AB42C0' : '#123456'),
    ),
  );
  assert.equal((await patch(null)).status, 200);
  assert.ok(
    (await publicRead()).filter((v) => v.attributes.color === 'Linen').every((v) => v.colorHex === undefined),
  );
});

test('color samples survive concurrent ADMIN edits, renames and archive/restore without crossing products', async () => {
  const category = await createCategory({ name: 'Textiles' });
  const create = (code: string) => createProduct({ name: code, productCode: code, categoryId: category.id });
  const product = await create('COLOR-RACE');
  const other = await create('COLOR-OTHER');
  const sessions = await Promise.all(
    ['first', 'second'].map(async (name) => {
      const user = await createCatalogUser('ADMIN', `${name}-sample@example.test`);
      return loginCatalogUser(user.email);
    }),
  );
  const add = async (productId: string, color: string, colorHex?: string) => {
    const response = await catalogApiRequest(
      `/api/admin/catalog/products/${productId}/variants`,
      'POST',
      { attributes: { color }, priceVnd: '300', colorHex },
      sessions[0],
    );
    assert.equal(response.status, 201, await response.clone().text());
    return (await response.json()).variant;
  };
  const a = await add(product.id, 'Kem');
  assert.equal(a.colorHex, undefined);
  assert.equal((await Product.findById(product.id).lean())?.colorSamples, undefined);
  const b = await add(product.id, 'Textured');
  await add(other.id, 'Kem', '#443322');
  const patch = (id: string, input: Record<string, unknown>, admin: number) =>
    catalogApiRequest(`/api/admin/catalog/variants/${id}`, 'PATCH', input, sessions[admin]);
  const samples = async (id: string) => (await Product.findById(id).lean())!.colorSamples!;
  const parallel = async (secondId: string) => {
    const responses = await Promise.all([
      patch(a.id, { colorHex: '#112233' }, 0),
      patch(secondId, { colorHex: '#AABBCC' }, 1),
    ]);
    assert.deepEqual(
      responses.map((r) => r.status),
      [200, 200],
    );
  };
  await parallel(b.id);
  assert.deepEqual(Object.fromEntries((await samples(product.id)).map((s) => [s.value, s.hex])), {
    Kem: '#112233',
    Textured: '#AABBCC',
  });
  await parallel(a.id);
  const final = await samples(product.id);
  assert.equal(final.length, 2);
  const kem = final.filter((s) => s.value === 'Kem');
  assert.equal(kem.length, 1);
  assert.ok(['#112233', '#AABBCC'].includes(kem[0]!.hex));
  assert.equal((await samples(other.id))[0]!.hex, '#443322');
  const renamed = await patch(a.id, { attributes: { color: 'New linen' } }, 0);
  assert.equal(renamed.status, 200);
  const after = (await renamed.json()).variant;
  assert.deepEqual(
    [after.id, after.sku, after.priceVnd, after.colorHex],
    [a.id, a.sku, a.priceVnd, undefined],
  );
  assert.deepEqual(await samples(product.id), final);
  const reused = await patch(a.id, { attributes: { color: 'Kem' } }, 0);
  assert.equal(reused.status, 200);
  assert.equal((await reused.json()).variant.colorHex, kem[0]!.hex);
  const lifecycle = (action: string) =>
    catalogApiRequest(`/api/admin/catalog/variants/${b.id}/${action}`, 'POST', {}, sessions[1]);
  assert.equal((await lifecycle('archive')).status, 200);
  const read = async () =>
    (await (await catalogApiRequest(`/api/catalog/products/${product.slug}`)).json()).product;
  const archived = await read();
  assert.equal(archived.id, product.id);
  assert.deepEqual(
    archived.variants.map((v: { id: string }) => v.id),
    [a.id],
  );
  assert.deepEqual(await samples(product.id), final);
  assert.equal((await lifecycle('restore')).status, 200);
  const restored = (await read()).variants.find((v: { id: string }) => v.id === b.id);
  assert.deepEqual([restored.sku, restored.colorHex], [b.sku, '#AABBCC']);
});

test('variant API auto-assigns immutable SKU codes, supports optional labeled attributes and prevents duplicate bundles', async () => {
  const category = await createCategory({ name: 'Bàn ăn' });
  const product = await createProduct({
    name: 'Bàn ăn gỗ',
    productCode: 'DINING-TABLE',
    slug: 'ban-an-go',
    categoryId: category.id,
  });
  const admin = await createCatalogUser('ADMIN', 'catalog-variant-admin@example.test');
  const staff = await createCatalogUser('STAFF', 'catalog-variant-staff@example.test');
  const adminSession = await loginCatalogUser(admin.email);
  const staffSession = await loginCatalogUser(staff.email);

  const denied = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    { priceVnd: '0' },
    staffSession,
  );
  assert.equal(denied.status, 403);

  const zeroPrice = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    {
      sku: 'CLIENT-SKU-IGNORED',
      attributeRows: [{ key: 'material', label: 'Chất liệu', value: 'Gỗ sồi' }],
      priceVnd: '0',
    },
    adminSession,
  );
  assert.equal(zeroPrice.status, 201, await zeroPrice.clone().text());
  const zeroBody = (await zeroPrice.json()) as {
    variant: {
      id: string;
      sku: string;
      priceVnd: string;
      attributes: Record<string, string>;
      attributeLabels: Record<string, string>;
    };
  };
  assert.equal(zeroBody.variant.sku, 'DINING-TABLE-V001');
  assert.notEqual(zeroBody.variant.sku, 'CLIENT-SKU-IGNORED');
  assert.equal(zeroBody.variant.priceVnd, '0');
  assert.deepEqual(zeroBody.variant.attributes, { material: 'Gỗ sồi' });
  assert.deepEqual(zeroBody.variant.attributeLabels, { material: 'Chất liệu' });

  const negativePrice = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    { priceVnd: '-1' },
    adminSession,
  );
  assert.equal(negativePrice.status, 400);
  const missingValue = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    {
      priceVnd: '1',
      attributeRows: [{ label: 'Màu sắc', value: '' }],
    },
    adminSession,
  );
  assert.equal(missingValue.status, 400);
  const missingName = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    {
      priceVnd: '1',
      attributeRows: [{ label: '', value: 'Đỏ' }],
    },
    adminSession,
  );
  assert.equal(missingName.status, 400);
  const repeatedName = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    {
      priceVnd: '1',
      attributeRows: [
        { label: 'Màu sắc', value: 'Đỏ' },
        { label: 'Mau sac', value: 'Xanh' },
      ],
    },
    adminSession,
  );
  assert.equal(repeatedName.status, 400);

  const defaultSkuRace = await Promise.all([
    catalogApiRequest(
      `/api/admin/catalog/products/${product.id}/variants`,
      'POST',
      { priceVnd: '8500000' },
      adminSession,
    ),
    catalogApiRequest(
      `/api/admin/catalog/products/${product.id}/variants`,
      'POST',
      { priceVnd: '8500000' },
      adminSession,
    ),
  ]);
  assert.deepEqual(defaultSkuRace.map((response) => response.status).sort(), [201, 409]);
  const defaultSkuResponse = defaultSkuRace.find((response) => response.status === 201)!;
  const defaultSku = (
    (await defaultSkuResponse.json()) as {
      variant: { id: string; sku: string; attributes: Record<string, string> };
    }
  ).variant;
  assert.deepEqual(defaultSku.attributes, {});
  assert.notEqual(defaultSku.sku, zeroBody.variant.sku);
  const repeatedDefault = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    { priceVnd: '10' },
    adminSession,
  );
  assert.equal(repeatedDefault.status, 409);
  assert.equal(
    ((await repeatedDefault.json()) as { error: { code: string } }).error.code,
    'VARIANT_ATTRIBUTES_DUPLICATE',
  );

  const updated = await catalogApiRequest(
    `/api/admin/catalog/variants/${zeroBody.variant.id}`,
    'PATCH',
    {
      attributeRows: [
        { key: 'material', label: 'Chất liệu', value: 'Gỗ sồi' },
        { key: 'color', label: 'Màu sắc', value: 'Tự nhiên' },
      ],
      priceVnd: '9200000',
      isActive: false,
    },
    adminSession,
  );
  assert.equal(updated.status, 200, await updated.clone().text());
  const updatedBody = (await updated.json()) as {
    variant: { sku: string; attributes: Record<string, string>; attributeLabels: Record<string, string> };
  };
  assert.equal(updatedBody.variant.sku, zeroBody.variant.sku);
  assert.deepEqual(updatedBody.variant.attributes, { material: 'Gỗ sồi', color: 'Tự nhiên' });
  assert.deepEqual(updatedBody.variant.attributeLabels, { material: 'Chất liệu', color: 'Màu sắc' });
  const skuChange = await catalogApiRequest(
    `/api/admin/catalog/variants/${zeroBody.variant.id}`,
    'PATCH',
    { sku: 'CHANGE-THIS-SKU' },
    adminSession,
  );
  assert.equal(skuChange.status, 400);
  assert.equal((await Variant.findById(zeroBody.variant.id).lean())?.sku, zeroBody.variant.sku);

  const secondProduct = await createProduct({
    name: 'Bàn phụ',
    productCode: 'SIDE-TABLE',
    slug: 'ban-phu',
    categoryId: category.id,
  });
  const secondProductDefault = await catalogApiRequest(
    `/api/admin/catalog/products/${secondProduct.id}/variants`,
    'POST',
    { priceVnd: '100000' },
    adminSession,
  );
  assert.equal(secondProductDefault.status, 201, await secondProductDefault.clone().text());
  const secondDefaultBody = (await secondProductDefault.json()) as {
    variant: { sku: string; attributes: Record<string, string> };
  };
  assert.notEqual(secondDefaultBody.variant.sku, defaultSku.sku);
  assert.deepEqual(secondDefaultBody.variant.attributes, {});

  const archived = await catalogApiRequest(
    `/api/admin/catalog/variants/${zeroBody.variant.id}/archive`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(archived.status, 200);
  await CatalogIdentifierSequence.updateOne({ _id: `variant:${product.id}` }, { $set: { value: 0 } });
  const afterArchive = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    {
      priceVnd: '100',
      attributeRows: [{ key: 'color', label: 'Màu sắc', value: 'Trắng' }],
    },
    adminSession,
  );
  assert.equal(afterArchive.status, 201, await afterArchive.clone().text());
  const afterArchiveSku = ((await afterArchive.json()) as { variant: { sku: string } }).variant.sku;
  assert.notEqual(
    afterArchiveSku,
    zeroBody.variant.sku,
    'SKU reserved by archived record must not be reused',
  );

  const legacyArchivedSku = `LEGACY-MATERIAL-${Date.now().toString(36).toUpperCase()}`;
  await Variant.create({
    productId: product.id,
    sku: legacyArchivedSku,
    attributes: new Map([
      ['material', 'Gỗ sồi'],
      ['color', 'Tự nhiên'],
    ]),
    priceVnd: 100n,
    isActive: false,
    isArchived: true,
  });
  const duplicateLegacyBundle = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}/variants`,
    'POST',
    {
      priceVnd: '100',
      attributeRows: [
        { key: 'material', label: 'Chất liệu', value: 'Gỗ sồi' },
        { key: 'color', label: 'Màu sắc', value: 'Tự nhiên' },
      ],
    },
    adminSession,
  );
  assert.equal(duplicateLegacyBundle.status, 409);
  const legacyDuplicateBody = (await duplicateLegacyBundle.json()) as {
    error: { code: string; sku: string; message: string };
  };
  assert.equal(legacyDuplicateBody.error.code, 'VARIANT_ATTRIBUTES_ARCHIVED');
  const suggestedArchivedVariant = await Variant.findOne({ sku: legacyDuplicateBody.error.sku }).exec();
  assert.ok(suggestedArchivedVariant, 'the response should identify an existing SKU to restore');
  assert.equal(String(suggestedArchivedVariant.productId), product.id);
  assert.equal(suggestedArchivedVariant.isArchived, true);
  assert.deepEqual(Object.fromEntries(suggestedArchivedVariant.attributes), {
    material: 'Gỗ sồi',
    color: 'Tự nhiên',
  });
  assert.match(legacyDuplicateBody.error.message, /khôi phục SKU/i);

  const detailResponse = await catalogApiRequest(`/api/catalog/products/${product.slug}`);
  assert.equal(detailResponse.status, 200);
  const detail = (await detailResponse.json()) as { product: { variants: Array<{ sku: string }> } };
  assert.equal(
    detail.product.variants.some((variant) => variant.sku === zeroBody.variant.sku),
    false,
  );
});
