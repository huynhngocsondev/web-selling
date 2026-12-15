import assert from 'node:assert/strict';
import test from 'node:test';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import CostValuationDeclaration from '../../src/models/CostValuationDeclaration.js';
import User from '../../src/models/User.js';
import Variant from '../../src/models/Variant.js';
import { listReceipts } from '../../src/inventory/inventory-service.js';
import {
  createInventoryUser,
  createInventoryVariant,
  inventoryApiRequest,
  loginInventoryUser,
  startInventoryApiTest,
  stopInventoryApiTest,
} from '../helpers/inventory-api.js';

test.before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startInventoryApiTest();
  await Promise.all([
    InventoryCostBalance.init(),
    InventoryCostEvent.init(),
    CostValuationDeclaration.init(),
  ]);
});

test('012 valuation API: ADMIN only, all onHand including reserved, stale and replay; next purchase uses known weighted cost', async () => {
  const admin = await createInventoryUser('ADMIN');
  const staff = await createInventoryUser('STAFF');
  const a = await loginInventoryUser(admin.email);
  const s = await loginInventoryUser(staff.email);
  const variant = await createInventoryVariant({ sku: 'PURCHASE-VALUATION-012' });
  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '4', countSource: 'Biên bản kiểm thử' }],
    },
    a,
  );
  assert.equal(opening.status, 201);
  const openingId = ((await opening.json()) as { voucher: { id: string } }).voucher.id;
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/opening-balances/${openingId}/post`, 'POST', {}, a))
      .status,
    200,
  );
  // A reservation changes available quantity, not the total value that must be declared.
  await InventoryBalance.updateOne({ variantId: variant.id }, { $set: { reserved: 1n } });
  assert.equal(
    (await inventoryApiRequest('/api/staff/inventory/cost-balances', 'GET', undefined, s)).status,
    404,
  );
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/in-transit?orderId=${variant.id}`, 'GET', undefined, s))
      .status,
    403,
  );
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/in-transit?orderId=${variant.id}`, 'GET', undefined, a))
      .status,
    404,
  );
  const before = await inventoryApiRequest(
    '/api/admin/inventory/cost-balances?state=INCOMPLETE',
    'GET',
    undefined,
    a,
  );
  assert.equal(before.status, 200);
  const balances = (await before.json()) as {
    items: Array<{
      variantId: string;
      costState: string;
      onHandCostVnd: string | null;
      onHand: string;
      reserved: string;
      version: number;
    }>;
  };
  const target = balances.items.find((entry) => entry.variantId === variant.id);
  assert.deepEqual(
    [target?.onHand, target?.reserved, target?.onHandCostVnd, target?.version],
    ['4', '1', null, 1],
  );
  const payload = {
    variantId: variant.id,
    expectedOnHand: '4',
    expectedReserved: '1',
    expectedVersion: 1,
    totalCostVnd: '400',
    reason: 'Kiểm kê toàn bộ hàng có căn cứ',
    sourceNote: 'Biên bản kiểm thử số 012',
    idempotencyKey: `valuation-${variant.id}`,
    confirmIncludesPricedReceipts: true,
  };
  assert.equal(
    (await inventoryApiRequest('/api/admin/inventory/cost-valuations', 'POST', payload, s)).status,
    403,
  );
  const created = await inventoryApiRequest('/api/admin/inventory/cost-valuations', 'POST', payload, a);
  assert.equal(created.status, 201);
  const replay = await inventoryApiRequest('/api/admin/inventory/cost-valuations', 'POST', payload, a);
  assert.equal(replay.status, 200);
  assert.equal(((await replay.json()) as { id: string }).id, ((await created.json()) as { id: string }).id);
  assert.equal(
    (
      await inventoryApiRequest(
        '/api/admin/inventory/cost-valuations',
        'POST',
        { ...payload, totalCostVnd: '500' },
        a,
      )
    ).status,
    409,
  );
  const after = await inventoryApiRequest(
    '/api/admin/inventory/cost-balances?state=KNOWN',
    'GET',
    undefined,
    a,
  );
  assert.equal(after.status, 200);
  assert.equal(
    ((await after.json()) as { items: Array<{ variantId: string; onHandCostVnd: string }> }).items.find(
      (entry) => entry.variantId === variant.id,
    )?.onHandCostVnd,
    '400',
  );
  const history = await inventoryApiRequest(
    `/api/admin/inventory/cost-valuations?variantId=${variant.id}`,
    'GET',
    undefined,
    a,
  );
  assert.equal(history.status, 200);
  assert.equal(((await history.json()) as { totalItems: number }).totalItems, 1);

  const draft = await inventoryApiRequest(
    '/api/staff/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '2' }],
    },
    s,
  );
  assert.equal(draft.status, 201);
  const voucher = (
    (await draft.json()) as { voucher: { id: string; version: number; lines: Array<{ id: string }> } }
  ).voucher;
  const approved = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${voucher.id}/approve-price`,
    'POST',
    {
      lineId: voucher.lines[0]!.id,
      version: voucher.version,
      expectedQuantity: '2',
      unitCostVnd: '125',
    },
    a,
  );
  assert.equal(approved.status, 200);
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/receipts/${voucher.id}/post`, 'POST', {}, a)).status,
    200,
  );
  assert.equal((await InventoryCostBalance.findOne({ variantId: variant.id }))?.onHandCostVnd, 650n);
  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.reserved, 1n);
});
test.after(async () => {
  await stopInventoryApiTest();
  delete process.env.FEATURE_012_COST_STOCK_TEST;
});

test('cost balances show newest recorded SKU first, not newest stock edit or SKU alphabet', async () => {
  const admin = await createInventoryUser('ADMIN');
  const session = await loginInventoryUser(admin.email);
  const older = await createInventoryVariant({ sku: 'COST-ORDER-Z' });
  const newer = await createInventoryVariant({ sku: 'COST-ORDER-A' });
  await createInventoryVariant({ sku: 'COST-ORDER-PENDING' });
  await InventoryBalance.updateMany(
    { variantId: { $in: [older.id, newer.id] } },
    { $set: { openingStatus: 'OPENING_RECORDED', onHand: 1n } },
  );

  const read = async () => {
    const response = await inventoryApiRequest(
      '/api/admin/inventory/cost-balances?q=COST-ORDER-',
      'GET',
      undefined,
      session,
    );
    assert.equal(response.status, 200);
    return (await response.json()) as {
      items: Array<{ sku: string; costState: string }>;
      totalItems: number;
    };
  };
  const first = await read();
  assert.equal(first.totalItems, 2);
  assert.deepEqual(
    first.items.map((item) => item.sku),
    [newer.sku, older.sku],
  );
  assert.ok(first.items.every((item) => item.costState === 'INCOMPLETE'));

  await Variant.updateOne({ _id: older.id }, { $set: { isActive: false } });
  assert.deepEqual(
    (await read()).items.map((item) => item.sku),
    [newer.sku, older.sku],
  );
});

test('012 priced purchase: STAFF drafts/redaction, ADMIN approval, stale quantity, atomic post and replay', async () => {
  const admin = await createInventoryUser('ADMIN');
  const staff = await createInventoryUser('STAFF');
  const a = await loginInventoryUser(admin.email);
  const s = await loginInventoryUser(staff.email);
  const variant = await createInventoryVariant({ sku: 'PURCHASE-COST-012-A' });
  const second = await createInventoryVariant({ sku: 'PURCHASE-COST-012-B' });

  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '4', countSource: 'Kiểm thử tồn đầu kỳ' }],
    },
    a,
  );
  assert.equal(opening.status, 201);
  const openingId = ((await opening.json()) as { voucher: { id: string } }).voucher.id;
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/opening-balances/${openingId}/post`, 'POST', {}, a))
      .status,
    200,
  );
  const draft = await inventoryApiRequest(
    '/api/staff/inventory/receipts',
    'POST',
    {
      lines: [
        { variantId: variant.id, quantity: '2', note: 'Phiếu mua' },
        { variantId: second.id, quantity: '1', note: 'Chưa có tồn đầu kỳ' },
      ],
    },
    s,
  );
  assert.equal(draft.status, 201);
  let voucher = (
    (await draft.json()) as {
      voucher: {
        id: string;
        version: number;
        lines: Array<{ id: string; variantId: string; quantity: string; unitCostVnd?: string }>;
      };
    }
  ).voucher;
  assert.equal(voucher.lines[0]?.unitCostVnd, undefined);
  const id = voucher.id;
  const approve = (lineId: string, version: number, expectedQuantity: string, unitCostVnd: string) =>
    inventoryApiRequest(
      `/api/admin/inventory/receipts/${id}/approve-price`,
      'POST',
      { lineId, version, expectedQuantity, unitCostVnd },
      a,
    );
  assert.equal(
    (await inventoryApiRequest(`/api/staff/inventory/receipts/${id}/post`, 'POST', {}, s)).status,
    403,
  );
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/staff/inventory/receipts/${id}/approve-price`,
        'POST',
        { lineId: voucher.lines[0]!.id, version: voucher.version, expectedQuantity: '2', unitCostVnd: '250' },
        s,
      )
    ).status,
    404,
  );
  const first = await approve(voucher.lines[0]!.id, voucher.version, '2', '250');
  assert.equal(first.status, 200);
  voucher = ((await first.json()) as { voucher: typeof voucher }).voucher;
  assert.equal(voucher.lines[0]?.unitCostVnd, '250');
  assert.equal(typeof (voucher.lines[0] as unknown as { countSource: unknown }).countSource, 'string');
  const privateCostFields = [
    'unitCostVnd',
    'zeroCostSource',
    'zeroCostReason',
    'priceApproval',
    'approvedQuantity',
  ];
  const assertNoPrivateCost = (body: unknown, context: string) => {
    const serialized = JSON.stringify(body);
    for (const field of privateCostFields) {
      assert.equal(serialized.includes(`"${field}"`), false, `${context} exposed ${field}`);
    }
  };
  for (const [path, context] of [
    [`/api/staff/inventory/receipts/${id}`, 'approved draft detail'],
    ['/api/staff/inventory/receipts?status=DRAFT', 'approved draft list'],
    ['/api/staff/inventory/movements?limit=50', 'movement list'],
    ['/api/staff/inventory/balances?limit=50', 'balance list'],
  ] as const) {
    const read = await inventoryApiRequest(path, 'GET', undefined, s);
    assert.equal(read.status, 200, context);
    assertNoPrivateCost(await read.json(), context);
  }
  const deniedCost = await inventoryApiRequest(`/api/admin/inventory/receipts/${id}`, 'GET', undefined, s);
  assert.equal(deniedCost.status, 403);
  assertNoPrivateCost(await deniedCost.json(), 'ADMIN-only receipt denial');
  assert.equal((await approve(voucher.lines[0]!.id, voucher.version - 1, '2', '250')).status, 409);
  const edit = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${id}`,
    'PATCH',
    {
      version: voucher.version,
      lines: [
        { lineId: voucher.lines[0]!.id, variantId: variant.id, quantity: '3', note: 'Đổi lượng' },
        { lineId: voucher.lines[1]!.id, variantId: second.id, quantity: '1', note: 'Giữ' },
      ],
    },
    s,
  );
  assert.equal(edit.status, 200);
  voucher = ((await edit.json()) as { voucher: typeof voucher }).voucher;
  assert.equal(JSON.stringify(voucher).includes('250'), false, 'STAFF response must never contain the price');
  const adminRead = await inventoryApiRequest(`/api/admin/inventory/receipts/${id}`, 'GET', undefined, a);
  assert.equal(adminRead.status, 200);
  voucher = (
    (await adminRead.json()) as {
      voucher: typeof voucher & {
        lines: Array<{
          id: string;
          variantId: string;
          quantity: string;
          unitCostVnd: string | null;
          priceApproval: string;
        }>;
      };
    }
  ).voucher;
  assert.equal(voucher.lines[0]?.unitCostVnd, '250');
  assert.equal(voucher.lines[0]?.priceApproval, 'STALE');
  assert.equal((await approve(voucher.lines[0]!.id, voucher.version, '2', '250')).status, 409);
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/receipts/${id}/post`, 'POST', {}, a)).status,
    409,
  );
  const reapprove = await approve(voucher.lines[0]!.id, voucher.version, '3', '250');
  assert.equal(reapprove.status, 200);
  voucher = ((await reapprove.json()) as { voucher: typeof voucher }).voucher;
  const zeroWithoutEvidence = await approve(voucher.lines[1]!.id, voucher.version, '1', '0');
  assert.equal(zeroWithoutEvidence.status, 400);
  const zero = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${id}/approve-price`,
    'POST',
    {
      lineId: voucher.lines[1]!.id,
      version: voucher.version,
      expectedQuantity: '1',
      unitCostVnd: '0',
      zeroCostReason: 'Hàng tặng',
      zeroCostSource: 'Biên bản #012',
    },
    a,
  );
  assert.equal(zero.status, 200);
  const stillBlocked = await inventoryApiRequest(`/api/admin/inventory/receipts/${id}/post`, 'POST', {}, a);
  assert.equal(stillBlocked.status, 409, 'Uninitialized second SKU must roll back first line too');
  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, 4n);
  assert.equal(await InventoryCostEvent.countDocuments({ sourceId: id }), 0);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: id }), 0);
  assert.equal((await InventoryReceipt.findById(id))?.status, 'DRAFT');

  const secondOpening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: second.id, quantity: '0', countSource: 'Kiểm thử SKU rỗng' }],
    },
    a,
  );
  assert.equal(secondOpening.status, 201);
  const secondOpeningId = ((await secondOpening.json()) as { voucher: { id: string } }).voucher.id;
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${secondOpeningId}/post`,
        'POST',
        {},
        a,
      )
    ).status,
    200,
  );
  const post = await inventoryApiRequest(`/api/admin/inventory/receipts/${id}/post`, 'POST', {}, a);
  assert.equal(post.status, 200);
  const postedBody = await post.json();
  const replay = await inventoryApiRequest(`/api/admin/inventory/receipts/${id}/post`, 'POST', {}, a);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), postedBody);
  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, 7n);
  assert.equal((await InventoryCostBalance.findOne({ variantId: variant.id }))?.costState, 'INCOMPLETE');
  assert.equal((await InventoryCostBalance.findOne({ variantId: second.id }))?.onHandCostVnd, 0n);
  assert.equal(await InventoryCostEvent.countDocuments({ sourceId: id }), 2);
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/receipts/${id}`,
        'PATCH',
        {
          version: (postedBody as { voucher: { version: number } }).voucher.version,
          lines: [{ lineId: voucher.lines[0]!.id, variantId: variant.id, quantity: '99' }],
        },
        a,
      )
    ).status,
    409,
    'POSTED price and quantity are immutable through the API',
  );
  const staffRead = await inventoryApiRequest(`/api/staff/inventory/receipts/${id}`, 'GET', undefined, s);
  assert.equal(staffRead.status, 200);
  const staffBody = JSON.stringify(await staffRead.json());
  assert.equal(
    typeof (JSON.parse(staffBody) as { voucher: { lines: Array<{ countSource: unknown }> } }).voucher.lines[0]
      ?.countSource,
    'string',
  );
  for (const field of privateCostFields) {
    assert.equal(staffBody.includes(`"${field}"`), false);
  }
  const postedStaffList = await inventoryApiRequest(
    '/api/staff/inventory/receipts?status=POSTED&limit=50',
    'GET',
    undefined,
    s,
  );
  assert.equal(postedStaffList.status, 200);
  const postedListBody = (await postedStaffList.json()) as { items: Array<{ id: string }> };
  assert.ok(postedListBody.items.some((entry) => entry.id === id));
  assertNoPrivateCost(postedListBody, 'posted receipt list');
  const postedMovements = await inventoryApiRequest(
    '/api/staff/inventory/movements?limit=50',
    'GET',
    undefined,
    s,
  );
  assert.equal(postedMovements.status, 200);
  const movementBody = (await postedMovements.json()) as { items: Array<{ voucherId: string }> };
  assert.ok(movementBody.items.some((entry) => entry.voucherId === id));
  assertNoPrivateCost(movementBody, 'posted movement list');

  const skuDraft = await inventoryApiRequest(
    '/api/staff/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '1' }],
    },
    s,
  );
  assert.equal(skuDraft.status, 201);
  let skuVoucher = (
    (await skuDraft.json()) as { voucher: { id: string; version: number; lines: Array<{ id: string }> } }
  ).voucher;
  const skuPrice = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${skuVoucher.id}/approve-price`,
    'POST',
    {
      version: skuVoucher.version,
      lineId: skuVoucher.lines[0]!.id,
      expectedQuantity: '1',
      unitCostVnd: '500',
    },
    a,
  );
  assert.equal(skuPrice.status, 200);
  skuVoucher = ((await skuPrice.json()) as { voucher: typeof skuVoucher }).voucher;
  const changedSku = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${skuVoucher.id}`,
    'PATCH',
    {
      version: skuVoucher.version,
      lines: [{ lineId: skuVoucher.lines[0]!.id, variantId: second.id, quantity: '1', note: 'Đổi SKU' }],
    },
    s,
  );
  assert.equal(changedSku.status, 200);
  const changedRead = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${skuVoucher.id}`,
    'GET',
    undefined,
    a,
  );
  assert.equal(changedRead.status, 200);
  const changedLine = (
    (await changedRead.json()) as {
      voucher: {
        lines: Array<{ unitCostVnd: string | null; priceApproval: string; zeroCostSource: string | null }>;
      };
    }
  ).voucher.lines[0];
  assert.deepEqual(
    [changedLine?.unitCostVnd, changedLine?.priceApproval, changedLine?.zeroCostSource],
    [null, 'MISSING', null],
  );
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/receipts/${skuVoucher.id}/post`, 'POST', {}, a)).status,
    409,
  );

  const raceRead = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${skuVoucher.id}`,
    'GET',
    undefined,
    a,
  );
  const raceVoucher = (
    (await raceRead.json()) as { voucher: { version: number; lines: Array<{ id: string }> } }
  ).voucher;
  const [raceA, raceB] = await Promise.all(
    ['10', '20'].map((unitCostVnd) =>
      inventoryApiRequest(
        `/api/admin/inventory/receipts/${skuVoucher.id}/approve-price`,
        'POST',
        {
          version: raceVoucher.version,
          lineId: raceVoucher.lines[0]!.id,
          expectedQuantity: '1',
          unitCostVnd,
        },
        a,
      ),
    ),
  );
  assert.deepEqual(
    [raceA.status, raceB.status].sort(),
    [200, 409],
    'Only one approval of the old voucher version may commit',
  );
  const afterRace = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${skuVoucher.id}`,
    'GET',
    undefined,
    a,
  );
  const storedPrice = ((await afterRace.json()) as { voucher: { lines: Array<{ unitCostVnd: string }> } })
    .voucher.lines[0]?.unitCostVnd;
  assert.ok(storedPrice === '10' || storedPrice === '20');

  delete process.env.FEATURE_012_COST_STOCK_TEST;
  try {
    assert.equal(
      (await inventoryApiRequest('/api/admin/inventory/cost-balances', 'GET', undefined, a)).status,
      503,
    );
    assert.equal(
      (
        await inventoryApiRequest(
          `/api/admin/inventory/receipts/${skuVoucher.id}/approve-price`,
          'POST',
          {
            version: skuVoucher.version + 1,
            lineId: skuVoucher.lines[0]!.id,
            expectedQuantity: '1',
            unitCostVnd: '10',
          },
          a,
        )
      ).status,
      503,
    );
  } finally {
    process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  }
});

test('012 priced receipt reads recheck the current role before serializing cost fields', async () => {
  const demoted = await createInventoryUser('ADMIN');
  const cachedActor = { id: demoted._id, role: 'ADMIN' as const };
  await User.updateOne({ _id: demoted._id }, { $set: { role: 'STAFF' } });
  await assert.rejects(() => listReceipts({}, cachedActor), /không còn quyền xem thông tin giá/);
});
