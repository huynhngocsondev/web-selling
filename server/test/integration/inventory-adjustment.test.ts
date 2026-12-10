import assert from 'node:assert/strict';
import test from 'node:test';
import InventoryAdjustment from '../../src/models/InventoryAdjustment.js';
import InventoryAdjustment from '../../src/models/InventoryAdjustment.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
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

test('Admin adjustments and full reversals preserve audit history, held stock and transaction atomicity', async () => {
  const admin = await createInventoryUser('ADMIN');
  const staff = await createInventoryUser('STAFF');
  const adminSession = await loginInventoryUser(admin.email);
  const staffSession = await loginInventoryUser(staff.email);

  async function openVariant(sku: string, quantity: string) {
    const variant = await createInventoryVariant({ sku });
    const draft = await inventoryApiRequest(
      '/api/admin/inventory/opening-balances',
      'POST',
      {
        lines: [{ variantId: variant.id, quantity, countSource: `Kiểm kê ${sku}` }],
      },
      adminSession,
    );
    assert.equal(draft.status, 201);
    const body = (await draft.json()) as { voucher: { id: string } };
    const posted = await inventoryApiRequest(
      `/api/admin/inventory/opening-balances/${body.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    );
    assert.equal(posted.status, 200);
    return variant;
  }

  async function postReceipt(variantId: string, quantity: string) {
    const draft = await inventoryApiRequest(
      '/api/admin/inventory/receipts',
      'POST',
      {
        lines: [{ variantId, quantity }],
      },
      adminSession,
    );
    assert.equal(draft.status, 201);
    const body = (await draft.json()) as { voucher: { id: string; lines: Array<{ id: string }> } };
    const posted = await inventoryApiRequest(
      `/api/admin/inventory/receipts/${body.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    );
    assert.equal(posted.status, 200);
    return body.voucher;
  }

  async function postIssue(variantId: string, quantity: string) {
    const draft = await inventoryApiRequest(
      '/api/admin/inventory/issues',
      'POST',
      {
        lines: [{ variantId, quantity }],
      },
      adminSession,
    );
    assert.equal(draft.status, 201);
    const body = (await draft.json()) as { voucher: { id: string; lines: Array<{ id: string }> } };
    const posted = await inventoryApiRequest(
      `/api/admin/inventory/issues/${body.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    );
    assert.equal(posted.status, 200);
    return body.voucher;
  }

  async function createAdjustment(input: Record<string, unknown>, session = adminSession) {
    return inventoryApiRequest('/api/admin/inventory/adjustments', 'POST', input, session);
  }

  async function postAdjustment(adjustmentId: string) {
    return inventoryApiRequest(
      `/api/admin/inventory/adjustments/${adjustmentId}/post`,
      'POST',
      {},
      adminSession,
    );
  }

  const unauthorized = await inventoryApiRequest('/api/admin/inventory/adjustments', 'GET');
  assert.equal(unauthorized.status, 401);
  const staffCannotSupplyPhysicalAuthority = await createAdjustment(
    {
      kind: 'REVERSAL',
      reason: 'Staff không được đảo phiếu',
      physicalGoodsConfirmed: true,
      lines: [],
    },
    staffSession,
  );
  assert.equal(staffCannotSupplyPhysicalAuthority.status, 403);

  const heldVariant = await openVariant('INV-ADJUST-HELD', '6');
  await InventoryBalance.updateOne({ variantId: heldVariant.id }, { $set: { reserved: 4n } }).exec();
  const unavailableAdjustment = await createAdjustment({
    kind: 'COUNT_ADJUSTMENT',
    reason: 'Kiểm kê giảm nhầm vượt lượng có thể bán',
    lines: [{ variantId: heldVariant.id, quantity: '3', direction: 'DECREASE' }],
  });
  assert.equal(unavailableAdjustment.status, 201);
  const unavailableAdjustmentBody = (await unavailableAdjustment.json()) as { adjustment: { id: string } };
  const unavailablePost = await postAdjustment(unavailableAdjustmentBody.adjustment.id);
  assert.equal(unavailablePost.status, 409);
  const heldAfterReject = await InventoryBalance.findOne({ variantId: heldVariant.id }).exec();
  assert.equal(heldAfterReject?.onHand, 6n);
  assert.equal(heldAfterReject?.reserved, 4n);
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: unavailableAdjustmentBody.adjustment.id }),
    0,
  );

  const positiveAdjustment = await createAdjustment({
    kind: 'COUNT_ADJUSTMENT',
    reason: 'Kiểm kê bổ sung đã xác nhận',
    lines: [{ variantId: heldVariant.id, quantity: '2', direction: 'INCREASE' }],
  });
  assert.equal(positiveAdjustment.status, 201);
  const positiveBody = (await positiveAdjustment.json()) as { adjustment: { id: string } };
  const positivePost = await postAdjustment(positiveBody.adjustment.id);
  assert.equal(positivePost.status, 200);
  const positiveMovement = await InventoryMovement.findOne({
    referenceId: positiveBody.adjustment.id,
  }).exec();
  assert.equal(positiveMovement?.deltaOnHand, 2n);
  assert.equal(positiveMovement?.deltaReserved, 0n);
  assert.equal(positiveMovement?.actorId.toString(), admin.id);
  assert.equal(positiveMovement?.reason, 'Kiểm kê bổ sung đã xác nhận');
  const heldAfterAdjustment = await InventoryBalance.findOne({ variantId: heldVariant.id }).exec();
  assert.equal(heldAfterAdjustment?.onHand, 8n);
  assert.equal(heldAfterAdjustment?.reserved, 4n);

  const rollbackMovementCount = await InventoryMovement.countDocuments({ variantId: heldVariant.id });
  const rollbackAdjustment = await createAdjustment({
    kind: 'COUNT_ADJUSTMENT',
    reason: 'Nhiều dòng phải cùng rollback',
    lines: [
      { variantId: heldVariant.id, quantity: '2', direction: 'INCREASE' },
      { variantId: heldVariant.id, quantity: '7', direction: 'DECREASE' },
    ],
  });
  assert.equal(rollbackAdjustment.status, 201);
  const rollbackBody = (await rollbackAdjustment.json()) as { adjustment: { id: string } };
  const rollbackPost = await postAdjustment(rollbackBody.adjustment.id);
  assert.equal(rollbackPost.status, 409);
  assert.equal((await InventoryBalance.findOne({ variantId: heldVariant.id }).exec())?.onHand, 8n);
  assert.equal((await InventoryBalance.findOne({ variantId: heldVariant.id }).exec())?.reserved, 4n);
  assert.equal(await InventoryMovement.countDocuments({ variantId: heldVariant.id }), rollbackMovementCount);

  const receiptVariant = await openVariant('INV-REVERSE-RECEIPT', '10');
  const receipt = await postReceipt(receiptVariant.id, '5');
  await postIssue(receiptVariant.id, '12');
  const receiptReversal = await createAdjustment({
    kind: 'REVERSAL',
    reason: 'Đảo phiếu nhập sau khi hàng đã xuất',
    sourceVoucherId: receipt.id,
    sourceLineId: receipt.lines[0].id,
    lines: [{ variantId: receiptVariant.id, quantity: '5', direction: 'DECREASE' }],
  });
  assert.equal(receiptReversal.status, 201);
  const receiptReversalBody = (await receiptReversal.json()) as { adjustment: { id: string } };
  const blockedReceiptReversal = await postAdjustment(receiptReversalBody.adjustment.id);
  assert.equal(blockedReceiptReversal.status, 409);
  assert.equal((await InventoryReceipt.findById(receipt.id).exec())?.status, 'POSTED');
  assert.equal((await InventoryBalance.findOne({ variantId: receiptVariant.id }).exec())?.onHand, 3n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: receiptReversalBody.adjustment.id }), 0);

  const issueVariant = await openVariant('INV-REVERSE-ISSUE', '6');
  const issue = await postIssue(issueVariant.id, '2');
  const sourceIssue = await InventoryIssue.findById(issue.id).exec();
  assert.ok(sourceIssue);
  const missingPhysicalConfirmation = await createAdjustment({
    kind: 'REVERSAL',
    reason: 'Đảo phiếu xuất khi chưa xác nhận hàng',
    sourceVoucherId: issue.id,
    sourceLineId: issue.lines[0].id,
    lines: [
      { variantId: issueVariant.id, quantity: '2', direction: 'INCREASE', physicalGoodsConfirmed: false },
    ],
  });
  assert.equal(missingPhysicalConfirmation.status, 409);

  const validIssueReversal = await createAdjustment({
    kind: 'REVERSAL',
    reason: 'Hàng trả lại đã kiểm tra thực tế',
    sourceVoucherId: issue.id,
    sourceLineId: issue.lines[0].id,
    lines: [
      { variantId: issueVariant.id, quantity: '2', direction: 'INCREASE', physicalGoodsConfirmed: true },
    ],
  });
  assert.equal(validIssueReversal.status, 201);
  const validIssueReversalBody = (await validIssueReversal.json()) as {
    adjustment: { id: string; sourceLineId: string; lines: Array<{ id: string }> };
  };
  const validIssueReversalPost = await postAdjustment(validIssueReversalBody.adjustment.id);
  assert.equal(validIssueReversalPost.status, 200);
  const reversalMovement = await InventoryMovement.findOne({
    referenceId: validIssueReversalBody.adjustment.id,
  }).exec();
  assert.equal(reversalMovement?.kind, 'REVERSAL');
  assert.equal(reversalMovement?.reason, 'Hàng trả lại đã kiểm tra thực tế');
  assert.equal(reversalMovement?.actorId.toString(), admin.id);
  assert.equal(reversalMovement?.referenceId.toString(), validIssueReversalBody.adjustment.id);
  assert.equal(reversalMovement?.referenceLineId.toString(), validIssueReversalBody.adjustment.lines[0].id);
  assert.equal(
    (
      await InventoryAdjustment.findById(validIssueReversalBody.adjustment.id).exec()
    )?.sourceLineId?.toString(),
    issue.lines[0].id,
  );
  assert.equal(reversalMovement?.deltaReserved, 0n);
  assert.equal((await InventoryBalance.findOne({ variantId: issueVariant.id }).exec())?.onHand, 6n);
  assert.equal((await InventoryBalance.findOne({ variantId: issueVariant.id }).exec())?.reserved, 0n);

  const duplicateReversal = await createAdjustment({
    kind: 'REVERSAL',
    reason: 'Duplicate inverse must conflict',
    sourceVoucherId: issue.id,
    sourceLineId: issue.lines[0].id,
    lines: [
      { variantId: issueVariant.id, quantity: '2', direction: 'INCREASE', physicalGoodsConfirmed: true },
    ],
  });
  assert.equal(duplicateReversal.status, 201);
  const duplicateBody = (await duplicateReversal.json()) as { adjustment: { id: string } };
  assert.equal((await postAdjustment(duplicateBody.adjustment.id)).status, 409);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: duplicateBody.adjustment.id }), 0);

  const editRaceVariant = await openVariant('INV-ADJUST-EDIT-POST-RACE', '5');
  const editRaceDraftResponse = await createAdjustment({
    kind: 'COUNT_ADJUSTMENT',
    reason: 'Điều chỉnh trước khi sửa có kiểm soát',
    lines: [{ variantId: editRaceVariant.id, quantity: '1', direction: 'INCREASE' }],
  });
  const editRaceDraft = (await editRaceDraftResponse.json()) as {
    adjustment: { id: string; version: number };
  };
  const editRaceGate = pauseNextInventoryMovement(editRaceVariant.id);
  const editRacePostPromise = postAdjustment(editRaceDraft.adjustment.id);
  try {
    await editRaceGate.waitUntilPaused();
    const editRacePatch = await inventoryApiRequest(
      `/api/admin/inventory/adjustments/${editRaceDraft.adjustment.id}`,
      'PATCH',
      {
        version: editRaceDraft.adjustment.version,
        reason: 'Điều chỉnh sửa trước khi ghi sổ',
        lines: [{ variantId: editRaceVariant.id, quantity: '4', direction: 'INCREASE' }],
      },
      adminSession,
    );
    assert.equal(editRacePatch.status, 200);
    const editedRaceBody = (await editRacePatch.json()) as { adjustment: { version: number } };
    assert.ok(editedRaceBody.adjustment.version > editRaceDraft.adjustment.version);
    const staleEdit = await inventoryApiRequest(
      `/api/admin/inventory/adjustments/${editRaceDraft.adjustment.id}`,
      'PATCH',
      {
        version: editRaceDraft.adjustment.version,
        reason: 'Không được ghi đè bản sửa mới hơn',
        lines: [{ variantId: editRaceVariant.id, quantity: '6', direction: 'INCREASE' }],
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
  const editRaceAdjustment = await InventoryAdjustment.findById(editRaceDraft.adjustment.id).exec();
  const editRaceBalance = await InventoryBalance.findOne({ variantId: editRaceVariant.id }).exec();
  const editRaceMovement = await InventoryMovement.findOne({
    referenceId: editRaceDraft.adjustment.id,
  }).exec();
  assert.equal(editRaceAdjustment?.status, 'POSTED');
  assert.equal(editRaceAdjustment?.lines[0]?.quantity, 4n);
  assert.equal(editRaceAdjustment?.reason, 'Điều chỉnh sửa trước khi ghi sổ');
  assert.equal(editRaceBalance?.onHand, 9n);
  assert.equal(editRaceBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: editRaceDraft.adjustment.id }), 1);
  assert.equal(editRaceMovement?.deltaOnHand, 4n);
  assert.equal(editRaceMovement?.reason, 'Điều chỉnh sửa trước khi ghi sổ');

  const cancelRaceVariant = await openVariant('INV-ADJUST-CANCEL-POST-RACE', '5');
  const cancelRaceDraftResponse = await createAdjustment({
    kind: 'COUNT_ADJUSTMENT',
    reason: 'Điều chỉnh cạnh tranh hủy',
    lines: [{ variantId: cancelRaceVariant.id, quantity: '2', direction: 'INCREASE' }],
  });
  const cancelRaceDraft = (await cancelRaceDraftResponse.json()) as {
    adjustment: { id: string; version: number };
  };
  const cancelRaceGate = pauseNextVoucherCancellationSave('adjustment', cancelRaceDraft.adjustment.id);
  const cancelRacePromise = inventoryApiRequest(
    `/api/admin/inventory/adjustments/${cancelRaceDraft.adjustment.id}/cancel`,
    'POST',
    { version: cancelRaceDraft.adjustment.version },
    adminSession,
  );
  let cancelRacePost: Response | undefined;
  try {
    await cancelRaceGate.waitUntilPaused();
    cancelRacePost = await postAdjustment(cancelRaceDraft.adjustment.id);
  } finally {
    cancelRaceGate.resume();
    cancelRaceGate.restore();
  }
  const cancelRaceCancel = await cancelRacePromise;
  assert.equal(cancelRacePost?.status, 200);
  assert.equal(cancelRaceCancel.status, 409);
  const cancelRaceAdjustment = await InventoryAdjustment.findById(cancelRaceDraft.adjustment.id).exec();
  const cancelRaceBalance = await InventoryBalance.findOne({ variantId: cancelRaceVariant.id }).exec();
  const cancelRaceMovement = await InventoryMovement.findOne({
    referenceId: cancelRaceDraft.adjustment.id,
  }).exec();
  assert.equal(cancelRaceAdjustment?.status, 'POSTED');
  assert.equal(cancelRaceAdjustment?.lines[0]?.quantity, 2n);
  assert.equal(cancelRaceBalance?.onHand, 7n);
  assert.equal(cancelRaceBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: cancelRaceDraft.adjustment.id }), 1);
  assert.equal(cancelRaceMovement?.deltaOnHand, 2n);
});
