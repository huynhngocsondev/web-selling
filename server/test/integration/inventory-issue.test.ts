import assert from 'node:assert/strict';
import test from 'node:test';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import {
  createInventoryUser,
  createInventoryVariant,
  inventoryApiRequest,
  loginInventoryUser,
  pauseNextInventoryMovement,
  pauseNextVoucherCancellationSave,
  startInventoryApiTest,
  stopInventoryApiTest,
} from '../helpers/inventory-api.js';

test.before(startInventoryApiTest);
test.after(stopInventoryApiTest);

test('real issue API respects current available stock, preserves reserved, rolls back lines and serializes concurrent issues', async () => {
  const admin = await createInventoryUser('ADMIN');
  const staffA = await createInventoryUser('STAFF');
  const staffB = await createInventoryUser('STAFF');
  const adminSession = await loginInventoryUser(admin.email);
  const staffASession = await loginInventoryUser(staffA.email);
  const staffBSession = await loginInventoryUser(staffB.email);

  async function createOpenedSku(sku: string, onHand: string, reserved: string) {
    const variant = await createInventoryVariant({ sku });
    const opening = await inventoryApiRequest(
      '/api/admin/inventory/opening-balances',
      'POST',
      {
        lines: [{ variantId: variant.id, quantity: onHand, countSource: `Kiểm kê ${sku}` }],
      },
      adminSession,
    );
    assert.equal(opening.status, 201);
    const openingBody = (await opening.json()) as { voucher: { id: string } };
    const opened = await inventoryApiRequest(
      `/api/admin/inventory/opening-balances/${openingBody.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    );
    assert.equal(opened.status, 200);
    if (reserved !== '0') {
      await InventoryBalance.updateOne(
        { variantId: variant.id },
        { $set: { reserved: BigInt(reserved) } },
      ).exec();
    }
    return variant;
  }

  async function createIssue(lines: Array<{ variantId: string; quantity: string }>, issuedAt?: string) {
    const response = await inventoryApiRequest(
      '/api/admin/inventory/issues',
      'POST',
      { lines, ...(issuedAt ? { issuedAt } : {}) },
      adminSession,
    );
    assert.equal(response.status, 201);
    return response.json() as Promise<{ voucher: { id: string; status: string; version: number } }>;
  }

  const dateVariant = await createOpenedSku('INV-ISSUE-DATE-FILTER', '5', '0');
  await createIssue([{ variantId: dateVariant.id, quantity: '1' }], '2026-01-01T12:00:00.000Z');
  await createIssue([{ variantId: dateVariant.id, quantity: '1' }], '2026-02-01T12:00:00.000Z');
  const inclusiveDateIssues = await inventoryApiRequest(
    '/api/admin/inventory/issues?q=INV-ISSUE-DATE-FILTER&status=DRAFT&from=2026-01-01&to=2026-01-01&page=99',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(inclusiveDateIssues.status, 200);
  const inclusiveDateIssueBody = (await inclusiveDateIssues.json()) as {
    items: Array<{ issuedAt: string }>;
    page: number;
    totalItems: number;
  };
  assert.equal(inclusiveDateIssueBody.totalItems, 1);
  assert.equal(inclusiveDateIssueBody.page, 1);
  assert.equal(inclusiveDateIssueBody.items[0]?.issuedAt, '2026-01-01T12:00:00.000Z');

  const exactVariant = await createOpenedSku('INV-ISSUE-EXACT', '5', '2');
  const exactDraft = await createIssue([{ variantId: exactVariant.id, quantity: '3' }]);
  const exactPost = await inventoryApiRequest(
    `/api/admin/inventory/issues/${exactDraft.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(exactPost.status, 200);
  let exactBalance = await InventoryBalance.findOne({ variantId: exactVariant.id }).exec();
  assert.equal(exactBalance?.onHand, 2n);
  assert.equal(exactBalance?.reserved, 2n);
  const exactMovement = await InventoryMovement.findOne({ referenceId: exactDraft.voucher.id }).exec();
  assert.equal(exactMovement?.deltaOnHand, -3n);
  assert.equal(exactMovement?.deltaReserved, 0n);
  assert.equal(exactMovement?.onHandAfter, 2n);
  assert.equal(exactMovement?.reservedAfter, 2n);

  const staffDraftResponse = await inventoryApiRequest(
    '/api/staff/inventory/issues',
    'POST',
    {
      lines: [{ variantId: exactVariant.id, quantity: '1' }],
    },
    staffASession,
  );
  assert.equal(staffDraftResponse.status, 201);
  const staffDraft = (await staffDraftResponse.json()) as { voucher: { id: string; version: number } };
  const otherStaffReadsDraft = await inventoryApiRequest(
    `/api/staff/inventory/issues/${staffDraft.voucher.id}`,
    'GET',
    undefined,
    staffBSession,
  );
  const otherStaffEditsDraft = await inventoryApiRequest(
    `/api/staff/inventory/issues/${staffDraft.voucher.id}`,
    'PATCH',
    { version: staffDraft.voucher.version, lines: [{ variantId: exactVariant.id, quantity: '2' }] },
    staffBSession,
  );
  const otherStaffPostsDraft = await inventoryApiRequest(
    `/api/staff/inventory/issues/${staffDraft.voucher.id}/post`,
    'POST',
    {},
    staffBSession,
  );
  const otherStaffCancelsDraft = await inventoryApiRequest(
    `/api/staff/inventory/issues/${staffDraft.voucher.id}/cancel`,
    'POST',
    { version: staffDraft.voucher.version },
    staffBSession,
  );
  assert.deepEqual(
    [
      otherStaffReadsDraft.status,
      otherStaffEditsDraft.status,
      otherStaffPostsDraft.status,
      otherStaffCancelsDraft.status,
    ],
    [403, 403, 403, 403],
  );
  const adminReadsStaffDraft = await inventoryApiRequest(
    `/api/admin/inventory/issues/${staffDraft.voucher.id}`,
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(adminReadsStaffDraft.status, 200);
  const adminCancelsStaffDraft = await inventoryApiRequest(
    `/api/admin/inventory/issues/${staffDraft.voucher.id}/cancel`,
    'POST',
    { version: staffDraft.voucher.version },
    adminSession,
  );
  assert.equal(adminCancelsStaffDraft.status, 200);

  const overVariant = await createOpenedSku('INV-ISSUE-OVER', '3', '1');
  const overDraft = await createIssue([{ variantId: overVariant.id, quantity: '3' }]);
  const overPost = await inventoryApiRequest(
    `/api/admin/inventory/issues/${overDraft.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(overPost.status, 409);
  assert.equal((await InventoryIssue.findById(overDraft.voucher.id).exec())?.status, 'DRAFT');
  const overBalance = await InventoryBalance.findOne({ variantId: overVariant.id }).exec();
  assert.equal(overBalance?.onHand, 3n);
  assert.equal(overBalance?.reserved, 1n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: overDraft.voucher.id }), 0);

  const competingVariant = await createOpenedSku('INV-ISSUE-COMPETE', '3', '2');
  const competingDrafts = await Promise.all([
    createIssue([{ variantId: competingVariant.id, quantity: '1' }]),
    createIssue([{ variantId: competingVariant.id, quantity: '1' }]),
  ]);
  const competingPosts = await Promise.all(
    competingDrafts.map(({ voucher }) =>
      inventoryApiRequest(`/api/admin/inventory/issues/${voucher.id}/post`, 'POST', {}, adminSession),
    ),
  );
  assert.deepEqual(competingPosts.map((response) => response.status).sort(), [200, 409]);
  const competingBalance = await InventoryBalance.findOne({ variantId: competingVariant.id }).exec();
  assert.equal(competingBalance?.onHand, 2n);
  assert.equal(competingBalance?.reserved, 2n);
  const competingMovementCount = await InventoryMovement.countDocuments({
    referenceId: { $in: competingDrafts.map(({ voucher }) => voucher.id) },
  });
  assert.equal(competingMovementCount, 1);
  const competingStates = await InventoryIssue.find({
    _id: { $in: competingDrafts.map(({ voucher }) => voucher.id) },
  }).exec();
  assert.deepEqual(competingStates.map((voucher) => voucher.status).sort(), ['DRAFT', 'POSTED']);

  const rollbackVariant = await createOpenedSku('INV-ISSUE-ROLLBACK', '5', '1');
  const pendingVariant = await createInventoryVariant({ sku: 'INV-ISSUE-ROLLBACK-PENDING' });
  const rollbackDraft = await createIssue([
    { variantId: rollbackVariant.id, quantity: '2' },
    { variantId: pendingVariant.id, quantity: '1' },
  ]);
  const rollbackPost = await inventoryApiRequest(
    `/api/admin/inventory/issues/${rollbackDraft.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(rollbackPost.status, 409);
  assert.equal((await InventoryIssue.findById(rollbackDraft.voucher.id).exec())?.status, 'DRAFT');
  const rollbackBalance = await InventoryBalance.findOne({ variantId: rollbackVariant.id }).exec();
  assert.equal(rollbackBalance?.onHand, 5n);
  assert.equal(rollbackBalance?.reserved, 1n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: rollbackDraft.voucher.id }), 0);
  exactBalance = await InventoryBalance.findOne({ variantId: exactVariant.id }).exec();
  assert.equal(exactBalance?.reserved, 2n);

  const editRaceVariant = await createOpenedSku('INV-ISSUE-EDIT-POST-RACE', '8', '0');
  const editRaceDraft = await createIssue([{ variantId: editRaceVariant.id, quantity: '1' }]);
  const editRaceGate = pauseNextInventoryMovement(editRaceVariant.id);
  const editRacePostPromise = inventoryApiRequest(
    `/api/admin/inventory/issues/${editRaceDraft.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  try {
    await editRaceGate.waitUntilPaused();
    const editRacePatch = await inventoryApiRequest(
      `/api/admin/inventory/issues/${editRaceDraft.voucher.id}`,
      'PATCH',
      {
        version: editRaceDraft.voucher.version,
        lines: [{ variantId: editRaceVariant.id, quantity: '3' }],
      },
      adminSession,
    );
    assert.equal(editRacePatch.status, 200);
    const editedRaceBody = (await editRacePatch.json()) as { voucher: { version: number } };
    assert.ok(editedRaceBody.voucher.version > editRaceDraft.voucher.version);
    const staleEdit = await inventoryApiRequest(
      `/api/admin/inventory/issues/${editRaceDraft.voucher.id}`,
      'PATCH',
      {
        version: editRaceDraft.voucher.version,
        lines: [{ variantId: editRaceVariant.id, quantity: '5' }],
      },
      adminSession,
    );
    assert.equal(staleEdit.status, 409);
  } finally {
    editRaceGate.resume();
    editRaceGate.restore();
  }
  const editRacePost = await editRacePostPromise;
  assert.equal(editRacePost.status, 200);
  const editRaceIssue = await InventoryIssue.findById(editRaceDraft.voucher.id).exec();
  const editRaceBalance = await InventoryBalance.findOne({ variantId: editRaceVariant.id }).exec();
  const editRaceMovement = await InventoryMovement.findOne({ referenceId: editRaceDraft.voucher.id }).exec();
  assert.equal(editRaceIssue?.status, 'POSTED');
  assert.equal(editRaceIssue?.lines[0]?.quantity, 3n);
  assert.equal(editRaceBalance?.onHand, 5n);
  assert.equal(editRaceBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: editRaceDraft.voucher.id }), 1);
  assert.equal(editRaceMovement?.deltaOnHand, -3n);

  const cancelRaceVariant = await createOpenedSku('INV-ISSUE-CANCEL-POST-RACE', '6', '0');
  const cancelRaceDraft = await createIssue([{ variantId: cancelRaceVariant.id, quantity: '2' }]);
  const cancelRaceGate = pauseNextVoucherCancellationSave('issue', cancelRaceDraft.voucher.id);
  const cancelRacePromise = inventoryApiRequest(
    `/api/admin/inventory/issues/${cancelRaceDraft.voucher.id}/cancel`,
    'POST',
    { version: cancelRaceDraft.voucher.version },
    adminSession,
  );
  let cancelRacePost: Response | undefined;
  try {
    await cancelRaceGate.waitUntilPaused();
    cancelRacePost = await inventoryApiRequest(
      `/api/admin/inventory/issues/${cancelRaceDraft.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    );
  } finally {
    cancelRaceGate.resume();
    cancelRaceGate.restore();
  }
  const cancelRaceCancel = await cancelRacePromise;
  assert.equal(cancelRacePost?.status, 200);
  assert.equal(cancelRaceCancel.status, 409);
  const cancelRaceIssue = await InventoryIssue.findById(cancelRaceDraft.voucher.id).exec();
  const cancelRaceBalance = await InventoryBalance.findOne({ variantId: cancelRaceVariant.id }).exec();
  const cancelRaceMovement = await InventoryMovement.findOne({
    referenceId: cancelRaceDraft.voucher.id,
  }).exec();
  assert.equal(cancelRaceIssue?.status, 'POSTED');
  assert.equal(cancelRaceIssue?.lines[0]?.quantity, 2n);
  assert.equal(cancelRaceBalance?.onHand, 4n);
  assert.equal(cancelRaceBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: cancelRaceDraft.voucher.id }), 1);
  assert.equal(cancelRaceMovement?.deltaOnHand, -2n);
});
