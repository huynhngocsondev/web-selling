import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { Types } from 'mongoose';
import CostValuationDeclaration from '../../src/models/CostValuationDeclaration.js';
import InventoryAdjustment from '../../src/models/InventoryAdjustment.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import {
  createInventoryUser,
  createInventoryVariant,
  inventoryApiRequest,
  loginInventoryUser,
  startInventoryApiTest,
  stopInventoryApiTest,
} from '../helpers/inventory-api.js';

before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startInventoryApiTest();
  await Promise.all([InventoryCostBalance.init(), InventoryCostEvent.init(), IssuedLineCostSnapshot.init()]);
});
after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopInventoryApiTest();
});

test('TC-05/11: unknown opening, priced purchase and independent issue write cost + stock atomically', async () => {
  const admin = await createInventoryUser('ADMIN');
  const session = await loginInventoryUser(admin.email);
  const variant = await createInventoryVariant({ sku: 'TEST_ONLY_COST_WRITERS_012' });
  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '2', countSource: 'TEST_ONLY unknown historical cost' }],
    },
    session,
  );
  assert.equal(opening.status, 201);
  const { voucher: opened } = (await opening.json()) as { voucher: { id: string } };
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${opened.id}/post`,
        'POST',
        {},
        session,
      )
    ).status,
    200,
  );
  assert.equal((await InventoryCostBalance.findOne({ variantId: variant.id }))?.costState, 'INCOMPLETE');
  const draft = await inventoryApiRequest(
    '/api/admin/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '1' }],
    },
    session,
  );
  assert.equal(draft.status, 201);
  const { voucher: receipt } = (await draft.json()) as {
    voucher: { id: string; version: number; lines: Array<{ id: string }> };
  };
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/receipts/${receipt.id}/post`, 'POST', {}, session))
      .status,
    409,
    'An unpriced purchase must not silently increase stock while cost tracking is staged.',
  );
  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, 2n);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.id }), 1);
  const approval = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${receipt.id}/approve-price`,
    'POST',
    {
      lineId: receipt.lines[0]!.id,
      version: receipt.version,
      expectedQuantity: '1',
      unitCostVnd: '125',
    },
    session,
  );
  assert.equal(approval.status, 200);
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/receipts/${receipt.id}/post`, 'POST', {}, session))
      .status,
    200,
  );
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.id }))?.costState,
    'INCOMPLETE',
    'A known purchase cannot manufacture a cost for earlier unknown stock.',
  );
  const issueDraft = await inventoryApiRequest(
    '/api/admin/inventory/issues',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '3' }],
    },
    session,
  );
  assert.equal(issueDraft.status, 201);
  const { voucher: issue } = (await issueDraft.json()) as {
    voucher: { id: string; lines: Array<{ id: string }> };
  };
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/issues/${issue.id}/post`, 'POST', {}, session)).status,
    200,
  );
  const stock = await InventoryBalance.findOne({ variantId: variant.id });
  const cost = await InventoryCostBalance.findOne({ variantId: variant.id });
  assert.equal(stock?.onHand, 0n);
  assert.equal(cost?.onHandQuantitySnapshot, 0n);
  assert.equal(cost?.costState, 'KNOWN');
  assert.equal(cost?.onHandCostVnd, 0n);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.id }), 3);
  const snapshot = await IssuedLineCostSnapshot.findOne({ issueId: issue.id });
  assert.equal(snapshot?.costState, 'INCOMPLETE');
  assert.equal(snapshot?.allocatedCostVnd, null);
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/issues/${issue.id}/post`, 'POST', {}, session)).status,
    200,
  );
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.id }), 3);
  const reversal = await inventoryApiRequest(
    '/api/admin/inventory/adjustments',
    'POST',
    {
      kind: 'REVERSAL',
      reason: 'TEST_ONLY safe reversal without downstream cost',
      sourceVoucherId: issue.id,
      sourceLineId: issue.lines[0]!.id,
      lines: [{ variantId: variant.id, quantity: '3', direction: 'INCREASE', physicalGoodsConfirmed: true }],
    },
    session,
  );
  assert.equal(reversal.status, 201);
  const { adjustment } = (await reversal.json()) as { adjustment: { id: string } };
  const posted = await inventoryApiRequest(
    `/api/admin/inventory/adjustments/${adjustment.id}/post`,
    'POST',
    {},
    session,
  );
  assert.equal(posted.status, 200);
  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, 3n);
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.id }))?.costState,
    'INCOMPLETE',
    'an issue whose original cost was unknown must stay unknown after reversal',
  );
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.id }), 4);
  assert.equal(
    await InventoryCostEvent.countDocuments({
      variantId: variant.id,
      reversesSourceType: 'ISSUE',
      reversesSourceId: issue.id,
      reversesSourceLineId: issue.lines[0]!.id,
    }),
    1,
  );
});

test('TC-27: posted purchase with dependent issue/valuation cannot be reversed before stock or cost changes', async () => {
  const admin = await createInventoryUser('ADMIN');
  const session = await loginInventoryUser(admin.email);
  const variant = await createInventoryVariant({ sku: 'TEST_ONLY_TC27_DEPENDENCY' });
  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '1', countSource: 'TEST_ONLY opening unknown cost' }],
    },
    session,
  );
  assert.equal(opening.status, 201);
  const opened = ((await opening.json()) as { voucher: { id: string } }).voucher;
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${opened.id}/post`,
        'POST',
        {},
        session,
      )
    ).status,
    200,
  );

  const draft = await inventoryApiRequest(
    '/api/admin/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '3' }],
    },
    session,
  );
  assert.equal(draft.status, 201);
  const receipt = (
    (await draft.json()) as { voucher: { id: string; version: number; lines: Array<{ id: string }> } }
  ).voucher;
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/receipts/${receipt.id}/approve-price`,
        'POST',
        {
          lineId: receipt.lines[0]!.id,
          version: receipt.version,
          expectedQuantity: '3',
          unitCostVnd: '100',
        },
        session,
      )
    ).status,
    200,
  );
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/receipts/${receipt.id}/post`, 'POST', {}, session))
      .status,
    200,
  );

  const issueDraft = await inventoryApiRequest(
    '/api/admin/inventory/issues',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '1' }],
    },
    session,
  );
  const issue = ((await issueDraft.json()) as { voucher: { id: string } }).voucher;
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/issues/${issue.id}/post`, 'POST', {}, session)).status,
    200,
  );

  const stockBefore = (await InventoryBalance.findOne({ variantId: variant.id }).exec())!;
  const costBefore = (await InventoryCostBalance.findOne({ variantId: variant.id }).exec())!;
  const valuation = await inventoryApiRequest(
    '/api/admin/inventory/cost-valuations',
    'POST',
    {
      variantId: variant.id,
      expectedOnHand: stockBefore.onHand.toString(),
      expectedReserved: stockBefore.reserved.toString(),
      expectedVersion: costBefore.version,
      totalCostVnd: '300',
      reason: 'TEST_ONLY TC-27 valuation',
      sourceNote: 'TEST_ONLY valuation evidence',
      idempotencyKey: 'TEST_TC27_VALUATION',
      confirmIncludesPricedReceipts: true,
    },
    session,
  );
  assert.equal(valuation.status, 201);

  const costEventsBefore = await InventoryCostEvent.countDocuments({ variantId: variant.id });
  const costAfterValuation = (await InventoryCostBalance.findOne({ variantId: variant.id }).exec())!;
  const reversal = await inventoryApiRequest(
    '/api/admin/inventory/adjustments',
    'POST',
    {
      kind: 'REVERSAL',
      reason: 'TEST_ONLY TC-27 dependent reversal',
      sourceVoucherId: receipt.id,
      sourceLineId: receipt.lines[0]!.id,
      lines: [{ variantId: variant.id, quantity: '3', direction: 'DECREASE' }],
    },
    session,
  );
  const blocked =
    reversal.status === 409
      ? reversal
      : await inventoryApiRequest(
          `/api/admin/inventory/adjustments/${((await reversal.json()) as { adjustment: { id: string } }).adjustment.id}/post`,
          'POST',
          {},
          session,
        );
  assert.equal(blocked.status, 409);
  assert.equal(
    ((await blocked.json()) as { error: { code: string } }).error.code,
    'COST_DEPENDENCY_CONFLICT',
  );

  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, stockBefore.onHand);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.id }), costEventsBefore);
  const costAfter = (await InventoryCostBalance.findOne({ variantId: variant.id }).exec())!;
  assert.equal(costAfter.version, costAfterValuation.version);
  assert.equal(costAfter.costState, 'KNOWN');
  assert.equal(
    (await InventoryReceipt.findById(receipt.id).exec())?.status,
    'POSTED',
    'posted source stays immutable',
  );
  assert.equal(await CostValuationDeclaration.countDocuments({ variantId: variant.id }), 1);
});

test('TC-11/27: known issue reverses at its original cost; count adjustment needs physical confirmation', async () => {
  const admin = await createInventoryUser('ADMIN');
  const session = await loginInventoryUser(admin.email);
  const variant = await createInventoryVariant({ sku: 'TEST_ONLY_SAFE_REVERSAL_012' });
  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '2', countSource: 'TEST_ONLY opening for safe reversal' }],
    },
    session,
  );
  assert.equal(opening.status, 201);
  const opened = ((await opening.json()) as { voucher: { id: string } }).voucher;
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${opened.id}/post`,
        'POST',
        {},
        session,
      )
    ).status,
    200,
  );
  const beforeValuation = (await InventoryCostBalance.findOne({ variantId: variant.id }).exec())!;
  const valuation = await inventoryApiRequest(
    '/api/admin/inventory/cost-valuations',
    'POST',
    {
      variantId: variant.id,
      expectedOnHand: '2',
      expectedReserved: '0',
      expectedVersion: beforeValuation.version,
      totalCostVnd: '200',
      reason: 'TEST_ONLY safe reversal valuation',
      sourceNote: 'TEST_ONLY valuation evidence',
      idempotencyKey: 'TEST_SAFE_REVERSAL_VALUATION',
      confirmIncludesPricedReceipts: true,
    },
    session,
  );
  assert.equal(valuation.status, 201);

  const issueDraft = await inventoryApiRequest(
    '/api/admin/inventory/issues',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '1' }],
    },
    session,
  );
  const issue = ((await issueDraft.json()) as { voucher: { id: string; lines: Array<{ id: string }> } })
    .voucher;
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/issues/${issue.id}/post`, 'POST', {}, session)).status,
    200,
  );
  const snapshot = await IssuedLineCostSnapshot.findOne({
    issueId: issue.id,
    issueLineId: issue.lines[0]!.id,
  }).exec();
  assert.equal(snapshot?.costState, 'KNOWN');
  assert.equal(snapshot?.allocatedCostVnd, 100n);

  const reversal = await inventoryApiRequest(
    '/api/admin/inventory/adjustments',
    'POST',
    {
      kind: 'REVERSAL',
      reason: 'TEST_ONLY original-cost reversal',
      sourceVoucherId: issue.id,
      sourceLineId: issue.lines[0]!.id,
      lines: [{ variantId: variant.id, quantity: '1', direction: 'INCREASE', physicalGoodsConfirmed: true }],
    },
    session,
  );
  assert.equal(reversal.status, 201);
  const adjustment = ((await reversal.json()) as { adjustment: { id: string } }).adjustment;
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/adjustments/${adjustment.id}/post`, 'POST', {}, session))
      .status,
    200,
  );
  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, 2n);
  assert.equal((await InventoryCostBalance.findOne({ variantId: variant.id }))?.onHandCostVnd, 200n);
  const returned = await InventoryCostEvent.findOne({
    sourceType: 'REVERSAL',
    reversesSourceType: 'ISSUE',
    reversesSourceId: issue.id,
  }).exec();
  assert.equal(returned?.eventKind, 'REVERSAL');
  assert.equal(returned?.deltaQuantity, 1n);
  assert.equal(returned?.costAfter, 200n);

  const unconfirmed = await inventoryApiRequest(
    '/api/admin/inventory/adjustments',
    'POST',
    {
      kind: 'COUNT_ADJUSTMENT',
      reason: 'TEST_ONLY count without confirmation',
      lines: [{ variantId: variant.id, quantity: '1', direction: 'INCREASE' }],
    },
    session,
  );
  assert.equal(unconfirmed.status, 201);
  const unconfirmedDto = ((await unconfirmed.json()) as { adjustment: { id: string } }).adjustment;
  const unconfirmedPost = await inventoryApiRequest(
    `/api/admin/inventory/adjustments/${unconfirmedDto.id}/post`,
    'POST',
    {},
    session,
  );
  assert.equal(unconfirmedPost.status, 409);

  const count = await inventoryApiRequest(
    '/api/admin/inventory/adjustments',
    'POST',
    {
      kind: 'COUNT_ADJUSTMENT',
      reason: 'TEST_ONLY counted physical stock',
      lines: [{ variantId: variant.id, quantity: '1', direction: 'INCREASE', physicalGoodsConfirmed: true }],
    },
    session,
  );
  assert.equal(count.status, 201);
  const countDto = ((await count.json()) as { adjustment: { id: string } }).adjustment;
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/adjustments/${countDto.id}/post`, 'POST', {}, session))
      .status,
    200,
  );
  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, 3n);
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.id }))?.costState,
    'INCOMPLETE',
    'a counted increase without a priced source must not invent cost',
  );
  assert.equal(await InventoryCostEvent.countDocuments({ sourceType: 'COUNT_ADJUSTMENT' }), 1);
});

test('TC-27: an issue line bound to an order cannot enter the reversal path', async () => {
  const admin = await createInventoryUser('ADMIN');
  const session = await loginInventoryUser(admin.email);
  const variant = await createInventoryVariant({ sku: 'TEST_ONLY_ORDER_BOUND_REVERSAL_012' });
  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [
        { variantId: variant.id, quantity: '2', countSource: 'TEST_ONLY opening for order-bound reversal' },
      ],
    },
    session,
  );
  assert.equal(opening.status, 201);
  const opened = ((await opening.json()) as { voucher: { id: string } }).voucher;
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${opened.id}/post`,
        'POST',
        {},
        session,
      )
    ).status,
    200,
  );

  const issueDraft = await inventoryApiRequest(
    '/api/admin/inventory/issues',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '1' }],
    },
    session,
  );
  assert.equal(issueDraft.status, 201);
  const issue = ((await issueDraft.json()) as { voucher: { id: string; lines: Array<{ id: string }> } })
    .voucher;
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/issues/${issue.id}/post`, 'POST', {}, session)).status,
    200,
  );
  await InventoryIssue.updateOne(
    { _id: issue.id },
    { $set: { orderId: new Types.ObjectId(), 'lines.$[line].orderItemId': new Types.ObjectId() } },
    { arrayFilters: [{ 'line._id': new Types.ObjectId(issue.lines[0]!.id) }] },
  );

  const stockBefore = await InventoryBalance.findOne({ variantId: variant.id }).exec();
  const costBefore = await InventoryCostBalance.findOne({ variantId: variant.id }).exec();
  const eventsBefore = await InventoryCostEvent.countDocuments({ variantId: variant.id });
  const reversal = await inventoryApiRequest(
    '/api/admin/inventory/adjustments',
    'POST',
    {
      kind: 'REVERSAL',
      reason: 'TEST_ONLY order-bound line reversal must be rejected',
      sourceVoucherId: issue.id,
      sourceLineId: issue.lines[0]!.id,
      lines: [{ variantId: variant.id, quantity: '1', direction: 'INCREASE', physicalGoodsConfirmed: true }],
    },
    session,
  );
  assert.equal(reversal.status, 409);
  assert.equal(
    ((await reversal.json()) as { error: { code: string } }).error.code,
    'COST_DEPENDENCY_CONFLICT',
  );
  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, stockBefore?.onHand);
  assert.equal((await InventoryCostBalance.findOne({ variantId: variant.id }))?.version, costBefore?.version);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.id }), eventsBefore);
  assert.equal(await InventoryAdjustment.countDocuments({ kind: 'REVERSAL', sourceVoucherId: issue.id }), 0);
});

test('TC-29: concurrent posts of one reversal commit stock and cost only once', async () => {
  const admin = await createInventoryUser('ADMIN');
  const session = await loginInventoryUser(admin.email);
  const variant = await createInventoryVariant({ sku: 'TEST_ONLY_REVERSAL_RACE_012' });
  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '2', countSource: 'TEST_ONLY opening for reversal race' }],
    },
    session,
  );
  assert.equal(opening.status, 201);
  const opened = ((await opening.json()) as { voucher: { id: string } }).voucher;
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${opened.id}/post`,
        'POST',
        {},
        session,
      )
    ).status,
    200,
  );

  const issueDraft = await inventoryApiRequest(
    '/api/admin/inventory/issues',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '1' }],
    },
    session,
  );
  const issue = ((await issueDraft.json()) as { voucher: { id: string; lines: Array<{ id: string }> } })
    .voucher;
  assert.equal(
    (await inventoryApiRequest(`/api/admin/inventory/issues/${issue.id}/post`, 'POST', {}, session)).status,
    200,
  );

  const reversal = await inventoryApiRequest(
    '/api/admin/inventory/adjustments',
    'POST',
    {
      kind: 'REVERSAL',
      reason: 'TEST_ONLY concurrent reversal posts',
      sourceVoucherId: issue.id,
      sourceLineId: issue.lines[0]!.id,
      lines: [{ variantId: variant.id, quantity: '1', direction: 'INCREASE', physicalGoodsConfirmed: true }],
    },
    session,
  );
  assert.equal(reversal.status, 201);
  const adjustment = ((await reversal.json()) as { adjustment: { id: string } }).adjustment;
  const posted = await Promise.all([
    inventoryApiRequest(`/api/admin/inventory/adjustments/${adjustment.id}/post`, 'POST', {}, session),
    inventoryApiRequest(`/api/admin/inventory/adjustments/${adjustment.id}/post`, 'POST', {}, session),
  ]);
  assert.deepEqual(
    posted.map((response) => response.status),
    [200, 200],
  );

  assert.equal((await InventoryBalance.findOne({ variantId: variant.id }))?.onHand, 2n);
  assert.equal(
    await InventoryCostEvent.countDocuments({
      variantId: variant.id,
      sourceType: 'REVERSAL',
      sourceId: adjustment.id,
    }),
    1,
  );
  assert.equal(
    await InventoryMovement.countDocuments({
      referenceType: 'REVERSAL',
      referenceId: adjustment.id,
    }),
    1,
  );
  assert.equal(
    await InventoryAdjustment.countDocuments({
      _id: adjustment.id,
      status: 'POSTED',
    }),
    1,
  );
});
