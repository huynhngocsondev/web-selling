import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import AdministrativeLocality from '../../src/models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../../src/models/LocalityCatalogVersion.js';
import ShippingConfigFence from '../../src/models/ShippingConfigFence.js';
import ShippingRate from '../../src/models/ShippingRate.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';

after(stopCheckoutApiTest);

let adminSession: CheckoutTestSession;
let adminId = '';
let localityId = '';

before(async () => {
  await startCheckoutApiTest();
  const admin = await createCheckoutUser('ADMIN');
  adminId = String(admin._id);
  adminSession = await loginCheckoutUser(admin.email);
  const version = await LocalityCatalogVersion.create({
    sourceUrl: 'TEST_ONLY',
    sourcePublisher: 'TEST_ONLY',
    sourceDocumentId: 'TEST_ONLY',
    sourceVersion: 'TEST_ONLY',
    effectiveDate: 'TEST_ONLY',
    format: 'TEST_ONLY',
    checksumSha256: '1'.repeat(64),
    status: 'CURRENT',
    downloadedAt: new Date(),
    importedAt: new Date(),
    importedBy: admin._id,
  });
  const locality = await AdministrativeLocality.create({
    catalogVersionId: version._id,
    sourceLocalityCode: 'TEST_ONLY-RATE',
    name: 'TEST_ONLY rate locality',
    level: 'TEST_ONLY',
  });
  localityId = String(locality._id);
});

test('ADMIN rate create/update advance the locality quote fence atomically and reject stale revisions', async () => {
  const createResponse = await checkoutApiRequest(
    '/api/admin/shipping/rates',
    'POST',
    {
      localityId,
      baseFeeVnd: '0',
      isServed: true,
    },
    adminSession,
  );
  assert.equal(createResponse.status, 201);
  const created = (
    (await createResponse.json()) as { rate: { id: string; baseFeeVnd: string; revision: number } }
  ).rate;
  assert.equal(created.baseFeeVnd, '0');
  assert.equal(created.revision, 0);
  assert.equal(
    await ShippingConfigFence.findById(`locality-rate:${localityId}`).then((fence) => fence?.revision),
    1,
  );
  assert.equal(String((await ShippingRate.findById(created.id).lean())?.createdBy), adminId);

  const updateResponse = await checkoutApiRequest(
    `/api/admin/shipping/rates/${created.id}`,
    'PATCH',
    {
      expectedRevision: 0,
      baseFeeVnd: '125000',
      isServed: true,
    },
    adminSession,
  );
  assert.equal(updateResponse.status, 200);
  const updated = ((await updateResponse.json()) as { rate: { baseFeeVnd: string; revision: number } }).rate;
  assert.equal(updated.baseFeeVnd, '125000');
  assert.equal(updated.revision, 1);
  assert.equal(String((await ShippingRate.findById(created.id).lean())?.updatedBy), adminId);
  assert.equal(
    await ShippingConfigFence.findById(`locality-rate:${localityId}`).then((fence) => fence?.revision),
    2,
  );

  const staleRetry = await checkoutApiRequest(
    `/api/admin/shipping/rates/${created.id}`,
    'PATCH',
    {
      expectedRevision: 0,
      baseFeeVnd: '200000',
      isServed: false,
    },
    adminSession,
  );
  assert.equal(staleRetry.status, 409);
  assert.equal((await ShippingRate.findById(created.id).lean())?.baseFeeVnd, 125000);
  assert.equal(
    await ShippingConfigFence.findById(`locality-rate:${localityId}`).then((fence) => fence?.revision),
    2,
  );
});

test('shipping locality list reports unavailable with no current catalogue', async () => {
  const deleted = await LocalityCatalogVersion.findOneAndDelete({ sourcePublisher: 'TEST_ONLY' }).lean();
  assert.ok(deleted);
  const response = await checkoutApiRequest('/api/admin/shipping/localities', 'GET', undefined, adminSession);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    available: false,
    code: 'LOCALITY_CATALOG_UNAVAILABLE',
    localities: [],
  });
  await LocalityCatalogVersion.create(deleted);
});
