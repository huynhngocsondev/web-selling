import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import ShippingGroup from '../../src/models/ShippingGroup.js';
import ShippingConfigFence from '../../src/models/ShippingConfigFence.js';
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
let customerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;

before(async () => {
  await startCheckoutApiTest();
  const [admin, customer, staff] = await Promise.all([
    createCheckoutUser('ADMIN'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
  ]);
  adminId = String(admin._id);
  [adminSession, customerSession, staffSession] = await Promise.all([
    loginCheckoutUser(admin.email),
    loginCheckoutUser(customer.email),
    loginCheckoutUser(staff.email),
  ]);
});

test('ADMIN can list transport groups', async () => {
  const response = await checkoutApiRequest('/api/admin/shipping/groups', 'GET', undefined, adminSession);
  assert.equal(response.status, 200);
});

test('CUSTOMER, STAFF and guest cannot list transport groups', async () => {
  const customerResponse = await checkoutApiRequest(
    '/api/admin/shipping/groups',
    'GET',
    undefined,
    customerSession,
  );
  const staffResponse = await checkoutApiRequest(
    '/api/admin/shipping/groups',
    'GET',
    undefined,
    staffSession,
  );
  const guestResponse = await checkoutApiRequest('/api/admin/shipping/groups');
  assert.equal(customerResponse.status, 403);
  assert.equal(staffResponse.status, 403);
  assert.equal(guestResponse.status, 401);
});

test('group reads do not mutate shipping groups or configuration fence revisions', async () => {
  const [groupsBefore, fencesBefore] = await Promise.all([
    ShippingGroup.find().lean().exec(),
    (await import('../../src/models/ShippingConfigFence.js')).default.find().lean().exec(),
  ]);
  await checkoutApiRequest('/api/admin/shipping/groups', 'GET', undefined, adminSession);
  assert.deepEqual(await ShippingGroup.find().lean().exec(), groupsBefore);
  assert.deepEqual(
    await (await import('../../src/models/ShippingConfigFence.js')).default.find().lean().exec(),
    fencesBefore,
  );
});

test('ADMIN group creation and revision update advance the quote fence in the same operation', async () => {
  const createResponse = await checkoutApiRequest(
    '/api/admin/shipping/groups',
    'POST',
    {
      code: '  TEST-ONLY GROUP  ',
      name: 'TEST_ONLY transport group',
      description: 'test fixture only',
      perUnitSurchargeVnd: '0',
      isActive: true,
    },
    adminSession,
  );
  assert.equal(createResponse.status, 201);
  const created = ((await createResponse.json()) as { group: { id: string; code: string; revision: number } })
    .group;
  assert.equal(created.code, 'test-only-group');
  assert.equal(created.revision, 0);
  assert.equal(
    await ShippingConfigFence.findById(`shipping-group:${created.id}`).then((fence) => fence?.revision),
    1,
  );
  const storedCreated = await ShippingGroup.findById(created.id).lean();
  assert.equal(String(storedCreated?.createdBy), adminId);
  assert.ok(storedCreated?.createdAt instanceof Date);

  const updateResponse = await checkoutApiRequest(
    `/api/admin/shipping/groups/${created.id}`,
    'PATCH',
    {
      expectedRevision: 0,
      perUnitSurchargeVnd: '7500',
      isActive: false,
    },
    adminSession,
  );
  assert.equal(updateResponse.status, 200);
  const updated = (
    (await updateResponse.json()) as {
      group: { revision: number; perUnitSurchargeVnd: string; isActive: boolean };
    }
  ).group;
  assert.equal(updated.revision, 1);
  assert.equal(updated.perUnitSurchargeVnd, '7500');
  assert.equal(updated.isActive, false);
  assert.equal(
    await ShippingConfigFence.findById(`shipping-group:${created.id}`).then((fence) => fence?.revision),
    2,
  );
  const storedUpdated = await ShippingGroup.findById(created.id).lean();
  assert.equal(String(storedUpdated?.updatedBy), adminId);
  assert.ok(storedUpdated?.updatedAt instanceof Date);
  assert.ok(storedCreated?.createdAt instanceof Date && storedUpdated.updatedAt >= storedCreated.createdAt);

  const duplicateCode = await checkoutApiRequest(
    '/api/admin/shipping/groups',
    'POST',
    {
      code: 'test-only-group',
      name: 'Duplicate',
      perUnitSurchargeVnd: '0',
      isActive: true,
    },
    adminSession,
  );
  assert.equal(duplicateCode.status, 409);
  assert.equal(
    await ShippingConfigFence.findById(`shipping-group:${created.id}`).then((fence) => fence?.revision),
    2,
  );

  const staleRetry = await checkoutApiRequest(
    `/api/admin/shipping/groups/${created.id}`,
    'PATCH',
    {
      expectedRevision: 0,
      perUnitSurchargeVnd: '9000',
      isActive: true,
    },
    adminSession,
  );
  assert.equal(staleRetry.status, 409);
  assert.equal(
    await ShippingConfigFence.findById(`shipping-group:${created.id}`).then((fence) => fence?.revision),
    2,
  );

  const negativeSurcharge = await checkoutApiRequest(
    '/api/admin/shipping/groups',
    'POST',
    {
      code: 'negative-surcharge',
      name: 'Negative surcharge',
      perUnitSurchargeVnd: '-1',
      isActive: true,
    },
    adminSession,
  );
  assert.equal(negativeSurcharge.status, 400);
  assert.equal(await ShippingGroup.countDocuments(), 1);
  const hardDelete = await checkoutApiRequest(
    `/api/admin/shipping/groups/${created.id}`,
    'DELETE',
    undefined,
    adminSession,
  );
  assert.equal(hardDelete.status, 404);
  assert.equal((await ShippingGroup.findById(created.id).lean())?.isActive, false);
  assert.equal(
    await ShippingConfigFence.findById(`shipping-group:${created.id}`).then((fence) => fence?.revision),
    2,
  );
});

test('ADMIN can update a legacy shipping group missing the demoOnly field', async () => {
  const [legacyGroup] = await ShippingGroup.create([
    {
      code: '12',
      name: '23',
      description: 'heloo',
      perUnitSurchargeVnd: 20_000n,
      isActive: true,
      revision: 0,
      createdBy: adminId,
      updatedBy: adminId,
    },
  ]);
  await ShippingGroup.collection.updateOne({ _id: legacyGroup!._id }, { $unset: { demoOnly: '' } });

  const response = await checkoutApiRequest(
    `/api/admin/shipping/groups/${legacyGroup!._id}`,
    'PATCH',
    {
      expectedRevision: 0,
      name: '23 updated',
      description: 'heloo',
      perUnitSurchargeVnd: '25000',
      isActive: true,
    },
    adminSession,
  );
  assert.equal(response.status, 200);
  const updated = (
    (await response.json()) as { group: { name: string; demoOnly: boolean; revision: number } }
  ).group;
  assert.equal(updated.name, '23 updated');
  assert.equal(updated.demoOnly, false);
  assert.equal(updated.revision, 1);
});

test('Admin shipping group search/filter/pagination is bounded and clamps a stale page', async () => {
  const response = await checkoutApiRequest(
    '/api/admin/shipping/groups?q=test-only&isActive=false&page=999&limit=10',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(response.status, 200);
  const result = (await response.json()) as {
    groups: Array<{ code: string; isActive: boolean }>;
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  assert.equal(result.totalItems, 1);
  assert.equal(result.totalPages, 1);
  assert.equal(result.page, 1);
  assert.equal(result.pageSize, 10);
  assert.deepEqual(
    result.groups.map((group) => [group.code, group.isActive]),
    [['test-only-group', false]],
  );
  assert.equal(
    (await checkoutApiRequest('/api/admin/shipping/groups?limit=11', 'GET', undefined, adminSession)).status,
    400,
  );
  assert.equal(
    (await checkoutApiRequest('/api/admin/shipping/groups?isActive=maybe', 'GET', undefined, adminSession))
      .status,
    400,
  );
});
