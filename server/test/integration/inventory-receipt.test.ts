import assert from 'node:assert/strict';
import test from 'node:test';
import InventoryBalance from '../../src/models/InventoryBalance.js';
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

test('012 draft gate: cost fields cannot be silently accepted by legacy STAFF or ADMIN receipt endpoints', async () => {
  const staff = await createInventoryUser('STAFF');
  const admin = await createInventoryUser('ADMIN');
  const staffSession = await loginInventoryUser(staff.email);
  const adminSession = await loginInventoryUser(admin.email);
  const variant = await createInventoryVariant({ sku: 'INV-COST-GATE-012' });
  const poisoned = { variantId: variant.id, quantity: '1', unitCostVnd: '0' };
  for (const [rolePath, session] of [
    ['staff', staffSession],
    ['admin', adminSession],
  ] as const) {
    const rejected = await inventoryApiRequest(
      `/api/${rolePath}/inventory/receipts`,
      'POST',
      {
        lines: [poisoned],
      },
      session,
    );
    assert.equal(rejected.status, 400);
  }
  const clean = await inventoryApiRequest(
    '/api/staff/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: variant.id, quantity: '1' }],
    },
    staffSession,
  );
  assert.equal(clean.status, 201);
  const { voucher } = (await clean.json()) as { voucher: { id: string; version: number } };
  const rejectedPatch = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${voucher.id}`,
    'PATCH',
    {
      version: voucher.version,
      lines: [poisoned],
    },
    staffSession,
  );
  assert.equal(rejectedPatch.status, 400);
  assert.equal((await InventoryReceipt.findById(voucher.id))?.__v, voucher.version);

  // A test-only persisted priced draft must never leak through existing STAFF read DTOs.
  const persisted = await InventoryReceipt.findById(voucher.id).exec();
  assert.ok(persisted?.lines[0]);
  persisted.lines[0].costOrigin = 'PURCHASE';
  persisted.lines[0].unitCostVnd = 0n;
  persisted.lines[0].zeroCostReason = 'Hàng tặng';
  persisted.lines[0].zeroCostSource = 'Biên bản nội bộ';
  persisted.lines[0].priceApproval = 'APPROVED';
  persisted.lines[0].approvedQuantity = 1n;
  await persisted.save();
  const pricedVersion = (await InventoryReceipt.findById(voucher.id))!.__v;
  for (const [rolePath, session] of [
    ['staff', staffSession],
    ['admin', adminSession],
  ] as const) {
    const rejectedPricedPatch = await inventoryApiRequest(
      `/api/${rolePath}/inventory/receipts/${voucher.id}`,
      'PATCH',
      {
        version: pricedVersion,
        lines: [{ variantId: variant.id, quantity: '2' }],
      },
      session,
    );
    assert.equal(rejectedPricedPatch.status, 503, 'Legacy PATCH must not erase an existing price approval.');
  }
  assert.equal((await InventoryReceipt.findById(voucher.id))?.lines[0]?.unitCostVnd, 0n);
  const gatedPost = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${voucher.id}/post`,
    'POST',
    {},
    staffSession,
  );
  assert.equal(gatedPost.status, 503, 'Priced draft must not post through a stock-only writer.');
  assert.equal((await InventoryReceipt.findById(voucher.id))?.status, 'DRAFT');
  for (const path of [`/api/staff/inventory/receipts/${voucher.id}`, '/api/staff/inventory/receipts']) {
    const response = await inventoryApiRequest(path, 'GET', undefined, staffSession);
    assert.equal(response.status, 200);
    const body = JSON.stringify(await response.json());
    for (const field of [
      'unitCostVnd',
      'zeroCostReason',
      'zeroCostSource',
      'priceApproval',
      'approvedQuantity',
    ]) {
      assert.equal(body.includes(field), false, `STAFF ${path} must redact ${field}`);
    }
  }
});

test('receipt drafts enforce ownership and posting is atomic, idempotent, concurrent-safe and reserved-neutral', async () => {
  const admin = await createInventoryUser('ADMIN');
  const staffA = await createInventoryUser('STAFF');
  const staffB = await createInventoryUser('STAFF');
  const adminSession = await loginInventoryUser(admin.email);
  const staffASession = await loginInventoryUser(staffA.email);
  const staffBSession = await loginInventoryUser(staffB.email);
  const initializedVariant = await createInventoryVariant({ sku: 'INV-RECEIPT-READY' });
  const pendingVariant = await createInventoryVariant({ sku: 'INV-RECEIPT-PENDING' });
  const raceVariant = await createInventoryVariant({ sku: 'INV-OPENING-RECEIPT-RACE' });

  const dateVariant = await createInventoryVariant({ sku: 'INV-RECEIPT-DATE-FILTER' });
  for (const date of ['2026-01-01T12:00:00.000Z', '2026-02-01T12:00:00.000Z']) {
    const dated = await inventoryApiRequest(
      '/api/admin/inventory/receipts',
      'POST',
      {
        receivedAt: date,
        lines: [{ variantId: dateVariant.id, quantity: '1' }],
      },
      adminSession,
    );
    assert.equal(dated.status, 201);
  }
  const inclusiveDate = await inventoryApiRequest(
    '/api/admin/inventory/receipts?q=INV-RECEIPT-DATE-FILTER&status=DRAFT&from=2026-01-01&to=2026-01-01&page=99',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(inclusiveDate.status, 200);
  const inclusiveDateBody = (await inclusiveDate.json()) as {
    items: Array<{ receivedAt: string }>;
    page: number;
    totalItems: number;
  };
  assert.equal(inclusiveDateBody.totalItems, 1);
  assert.equal(inclusiveDateBody.page, 1);
  assert.equal(inclusiveDateBody.items[0]?.receivedAt, '2026-01-01T12:00:00.000Z');
  assert.equal(
    (
      await inventoryApiRequest(
        '/api/admin/inventory/receipts?from=2026-02-02&to=2026-02-01',
        'GET',
        undefined,
        adminSession,
      )
    ).status,
    400,
  );

  const opening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: initializedVariant.id, quantity: '10', countSource: 'Phiếu kiểm thử' }],
    },
    adminSession,
  );
  assert.equal(opening.status, 201);
  const openingBody = (await opening.json()) as { voucher: { id: string } };
  const openingPost = await inventoryApiRequest(
    `/api/admin/inventory/opening-balances/${openingBody.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(openingPost.status, 200);

  // Test fixture represents an existing held quantity owned by a future order workflow.
  await InventoryBalance.updateOne({ variantId: initializedVariant.id }, { $set: { reserved: 2n } }).exec();

  const ownedDraftResponse = await inventoryApiRequest(
    '/api/staff/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: initializedVariant.id, quantity: '3', note: 'Nháp của Staff A' }],
    },
    staffASession,
  );
  assert.equal(ownedDraftResponse.status, 201);
  const ownedDraftBody = (await ownedDraftResponse.json()) as {
    voucher: { id: string; status: string; version: number; lines: Array<{ id: string }> };
  };
  assert.equal(ownedDraftBody.voucher.status, 'DRAFT');
  const receiptId = ownedDraftBody.voucher.id;

  const hiddenFromOtherStaff = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${receiptId}`,
    'GET',
    undefined,
    staffBSession,
  );
  assert.equal(hiddenFromOtherStaff.status, 403);
  const otherStaffList = await inventoryApiRequest(
    '/api/staff/inventory/receipts',
    'GET',
    undefined,
    staffBSession,
  );
  assert.equal(otherStaffList.status, 200);
  assert.equal(JSON.stringify(await otherStaffList.json()).includes(receiptId), false);
  const adminCanSeeDraft = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${receiptId}`,
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(adminCanSeeDraft.status, 200);

  const otherStaffPatch = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${receiptId}`,
    'PATCH',
    {
      version: ownedDraftBody.voucher.version,
      lines: [{ variantId: initializedVariant.id, quantity: '8' }],
    },
    staffBSession,
  );
  const otherStaffPost = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${receiptId}/post`,
    'POST',
    {},
    staffBSession,
  );
  const otherStaffCancel = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${receiptId}/cancel`,
    'POST',
    { version: ownedDraftBody.voucher.version },
    staffBSession,
  );
  assert.deepEqual([otherStaffPatch.status, otherStaffPost.status, otherStaffCancel.status], [403, 403, 403]);

  const balanceBeforeDraftOps = await InventoryBalance.findOne({ variantId: initializedVariant.id }).exec();
  assert.ok(balanceBeforeDraftOps);
  assert.equal(balanceBeforeDraftOps.onHand, 10n);
  assert.equal(balanceBeforeDraftOps.reserved, 2n);
  const movementCountBeforeDraftOps = await InventoryMovement.countDocuments({
    variantId: initializedVariant.id,
  });
  const editedDraft = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${receiptId}`,
    'PATCH',
    {
      version: ownedDraftBody.voucher.version,
      lines: [{ variantId: initializedVariant.id, quantity: '4', note: 'Đã sửa nháp' }],
    },
    staffASession,
  );
  assert.equal(editedDraft.status, 200);
  const editedDraftBody = (await editedDraft.json()) as { voucher: { version: number } };
  const cancelledDraft = await inventoryApiRequest(
    `/api/staff/inventory/receipts/${receiptId}/cancel`,
    'POST',
    { reason: 'Không cần nhập', version: editedDraftBody.voucher.version },
    staffASession,
  );
  assert.equal(cancelledDraft.status, 200);
  assert.equal((await InventoryBalance.findOne({ variantId: initializedVariant.id }).exec())?.onHand, 10n);
  assert.equal((await InventoryBalance.findOne({ variantId: initializedVariant.id }).exec())?.reserved, 2n);
  assert.equal(
    await InventoryMovement.countDocuments({ variantId: initializedVariant.id }),
    movementCountBeforeDraftOps,
  );

  const adminManagedDraft = await inventoryApiRequest(
    '/api/staff/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: initializedVariant.id, quantity: '1' }],
    },
    staffASession,
  );
  assert.equal(adminManagedDraft.status, 201);
  const adminManagedBody = (await adminManagedDraft.json()) as { voucher: { id: string; version: number } };
  const adminCancelled = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${adminManagedBody.voucher.id}/cancel`,
    'POST',
    { version: adminManagedBody.voucher.version },
    adminSession,
  );
  assert.equal(adminCancelled.status, 200);

  const multiLineDraft = await inventoryApiRequest(
    '/api/admin/inventory/receipts',
    'POST',
    {
      lines: [
        { variantId: initializedVariant.id, quantity: '3' },
        { variantId: pendingVariant.id, quantity: '5' },
      ],
    },
    adminSession,
  );
  assert.equal(multiLineDraft.status, 201);
  const multiLineBody = (await multiLineDraft.json()) as { voucher: { id: string } };
  const blockedMultiLinePost = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${multiLineBody.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(blockedMultiLinePost.status, 409);
  assert.equal((await InventoryReceipt.findById(multiLineBody.voucher.id).exec())?.status, 'DRAFT');
  const afterRollbackBalance = await InventoryBalance.findOne({ variantId: initializedVariant.id }).exec();
  assert.equal(afterRollbackBalance?.onHand, 10n);
  assert.equal(afterRollbackBalance?.reserved, 2n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: multiLineBody.voucher.id }), 0);

  const sequentialDraft = await inventoryApiRequest(
    '/api/admin/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: initializedVariant.id, quantity: '2' }],
    },
    adminSession,
  );
  assert.equal(sequentialDraft.status, 201);
  const sequentialBody = (await sequentialDraft.json()) as {
    voucher: { id: string; lines: Array<{ id: string }> };
  };
  const sequentialPost = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${sequentialBody.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(sequentialPost.status, 200);
  const sequentialResult = (await sequentialPost.json()) as { voucher: { version: number } };
  const sequentialRetry = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${sequentialBody.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(sequentialRetry.status, 200);
  assert.deepEqual(await sequentialRetry.json(), sequentialResult);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: sequentialBody.voucher.id }), 1);
  let balance = await InventoryBalance.findOne({ variantId: initializedVariant.id }).exec();
  assert.equal(balance?.onHand, 12n);
  assert.equal(balance?.reserved, 2n);
  const sequentialMovement = await InventoryMovement.findOne({
    referenceId: sequentialBody.voucher.id,
  }).exec();
  assert.equal(sequentialMovement?.deltaReserved, 0n);

  const sameVoucherDraft = await inventoryApiRequest(
    '/api/admin/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: initializedVariant.id, quantity: '2' }],
    },
    adminSession,
  );
  assert.equal(sameVoucherDraft.status, 201);
  const sameVoucher = (await sameVoucherDraft.json()) as { voucher: { id: string } };
  const concurrentSameVoucher = await Promise.all([
    inventoryApiRequest(
      `/api/admin/inventory/receipts/${sameVoucher.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    ),
    inventoryApiRequest(
      `/api/admin/inventory/receipts/${sameVoucher.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    ),
  ]);
  assert.deepEqual(
    concurrentSameVoucher.map((response) => response.status),
    [200, 200],
  );
  const sameResults = await Promise.all(concurrentSameVoucher.map((response) => response.json()));
  assert.deepEqual(sameResults[0], sameResults[1]);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: sameVoucher.voucher.id }), 1);

  const distinctDrafts = await Promise.all(
    [1, 1].map((quantity) =>
      inventoryApiRequest(
        '/api/admin/inventory/receipts',
        'POST',
        {
          lines: [{ variantId: initializedVariant.id, quantity: String(quantity) }],
        },
        adminSession,
      ),
    ),
  );
  assert.deepEqual(
    distinctDrafts.map((response) => response.status),
    [201, 201],
  );
  const distinctVouchers = await Promise.all(
    distinctDrafts.map((response) => response.json() as Promise<{ voucher: { id: string } }>),
  );
  const distinctPosts = await Promise.all(
    distinctVouchers.map(({ voucher }) =>
      inventoryApiRequest(`/api/admin/inventory/receipts/${voucher.id}/post`, 'POST', {}, adminSession),
    ),
  );
  assert.deepEqual(
    distinctPosts.map((response) => response.status),
    [200, 200],
  );
  for (const { voucher } of distinctVouchers)
    assert.equal(await InventoryMovement.countDocuments({ referenceId: voucher.id }), 1);
  balance = await InventoryBalance.findOne({ variantId: initializedVariant.id }).exec();
  assert.equal(balance?.onHand, 16n);
  assert.equal(balance?.reserved, 2n);

  const raceOpeningDraft = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: raceVariant.id, quantity: '5', countSource: 'Đếm thực tế cho cuộc đua' }],
    },
    adminSession,
  );
  const raceReceiptDraft = await inventoryApiRequest(
    '/api/admin/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: raceVariant.id, quantity: '2' }],
    },
    adminSession,
  );
  assert.equal(raceOpeningDraft.status, 201);
  assert.equal(raceReceiptDraft.status, 201);
  const raceOpening = (await raceOpeningDraft.json()) as { voucher: { id: string } };
  const raceReceipt = (await raceReceiptDraft.json()) as { voucher: { id: string } };
  const [raceOpeningPost, raceReceiptPost] = await Promise.all([
    inventoryApiRequest(
      `/api/admin/inventory/opening-balances/${raceOpening.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    ),
    inventoryApiRequest(
      `/api/admin/inventory/receipts/${raceReceipt.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    ),
  ]);
  assert.equal(raceOpeningPost.status, 200, 'The one-time opening initializes a pending SKU.');
  assert.ok(
    [200, 409].includes(raceReceiptPost.status),
    'Receipt racing initialization either conflicts while pending or posts after opening commits.',
  );
  const raceReceiptState = await InventoryReceipt.findById(raceReceipt.voucher.id).exec();
  const raceBalance = await InventoryBalance.findOne({ variantId: raceVariant.id }).exec();
  assert.equal(raceBalance?.openingStatus, 'OPENING_RECORDED');
  assert.equal(raceBalance?.reserved, 0n);
  assert.equal(
    await InventoryMovement.countDocuments({ variantId: raceVariant.id, kind: 'OPENING_BALANCE' }),
    1,
  );
  if (raceReceiptPost.status === 409) {
    assert.equal(raceReceiptState?.status, 'DRAFT');
    assert.equal(raceBalance?.onHand, 5n);
    assert.equal(await InventoryMovement.countDocuments({ referenceId: raceReceipt.voucher.id }), 0);
  } else {
    assert.equal(raceReceiptState?.status, 'POSTED');
    assert.equal(raceBalance?.onHand, 7n);
    assert.equal(await InventoryMovement.countDocuments({ referenceId: raceReceipt.voucher.id }), 1);
  }

  const postedPatch = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${sequentialBody.voucher.id}`,
    'PATCH',
    {
      version: sequentialResult.voucher.version,
      lines: [{ variantId: initializedVariant.id, quantity: '100' }],
    },
    adminSession,
  );
  const postedCancel = await inventoryApiRequest(
    `/api/admin/inventory/receipts/${sequentialBody.voucher.id}/cancel`,
    'POST',
    { version: sequentialResult.voucher.version },
    adminSession,
  );
  assert.deepEqual([postedPatch.status, postedCancel.status], [409, 409]);

  const editRaceVariant = await createInventoryVariant({ sku: 'INV-RECEIPT-EDIT-POST-RACE' });
  const editRaceOpening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: editRaceVariant.id, quantity: '5', countSource: 'Kiểm kê race edit/post' }],
    },
    adminSession,
  );
  const editRaceOpeningBody = (await editRaceOpening.json()) as { voucher: { id: string } };
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${editRaceOpeningBody.voucher.id}/post`,
        'POST',
        {},
        adminSession,
      )
    ).status,
    200,
  );
  const editRaceDraftResponse = await inventoryApiRequest(
    '/api/admin/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: editRaceVariant.id, quantity: '1' }],
    },
    adminSession,
  );
  const editRaceDraft = (await editRaceDraftResponse.json()) as { voucher: { id: string; version: number } };
  assert.equal(editRaceDraftResponse.status, 201);
  const editRaceGate = pauseNextInventoryMovement(editRaceVariant.id);
  const editRacePostPromise = inventoryApiRequest(
    `/api/admin/inventory/receipts/${editRaceDraft.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  try {
    await editRaceGate.waitUntilPaused();
    const editRacePatch = await inventoryApiRequest(
      `/api/admin/inventory/receipts/${editRaceDraft.voucher.id}`,
      'PATCH',
      {
        version: editRaceDraft.voucher.version,
        lines: [{ variantId: editRaceVariant.id, quantity: '4' }],
      },
      adminSession,
    );
    assert.equal(editRacePatch.status, 200);
    const editedRaceBody = (await editRacePatch.json()) as { voucher: { version: number } };
    assert.ok(editedRaceBody.voucher.version > editRaceDraft.voucher.version);
    const staleEdit = await inventoryApiRequest(
      `/api/admin/inventory/receipts/${editRaceDraft.voucher.id}`,
      'PATCH',
      {
        version: editRaceDraft.voucher.version,
        lines: [{ variantId: editRaceVariant.id, quantity: '7' }],
      },
      adminSession,
    );
    assert.equal(staleEdit.status, 409);
    const staleCancel = await inventoryApiRequest(
      `/api/admin/inventory/receipts/${editRaceDraft.voucher.id}/cancel`,
      'POST',
      {
        version: editRaceDraft.voucher.version,
      },
      adminSession,
    );
    assert.equal(staleCancel.status, 409);
  } finally {
    editRaceGate.resume();
    editRaceGate.restore();
  }
  const editRacePost = await editRacePostPromise;
  assert.equal(editRacePost.status, 200);
  const editRaceVoucher = await InventoryReceipt.findById(editRaceDraft.voucher.id).exec();
  const editRaceBalance = await InventoryBalance.findOne({ variantId: editRaceVariant.id }).exec();
  const editRaceMovement = await InventoryMovement.findOne({ referenceId: editRaceDraft.voucher.id }).exec();
  assert.equal(editRaceVoucher?.status, 'POSTED');
  assert.equal(editRaceVoucher?.lines[0]?.quantity, 4n);
  assert.equal(editRaceBalance?.onHand, 9n);
  assert.equal(editRaceBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: editRaceDraft.voucher.id }), 1);
  assert.equal(editRaceMovement?.deltaOnHand, 4n);

  const cancelRaceVariant = await createInventoryVariant({ sku: 'INV-RECEIPT-CANCEL-POST-RACE' });
  const cancelRaceOpening = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: cancelRaceVariant.id, quantity: '5', countSource: 'Kiểm kê race cancel/post' }],
    },
    adminSession,
  );
  const cancelRaceOpeningBody = (await cancelRaceOpening.json()) as { voucher: { id: string } };
  assert.equal(
    (
      await inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${cancelRaceOpeningBody.voucher.id}/post`,
        'POST',
        {},
        adminSession,
      )
    ).status,
    200,
  );
  const cancelRaceDraftResponse = await inventoryApiRequest(
    '/api/admin/inventory/receipts',
    'POST',
    {
      lines: [{ variantId: cancelRaceVariant.id, quantity: '2' }],
    },
    adminSession,
  );
  const cancelRaceDraft = (await cancelRaceDraftResponse.json()) as {
    voucher: { id: string; version: number };
  };
  assert.equal(cancelRaceDraftResponse.status, 201);
  const cancelRaceGate = pauseNextVoucherCancellationSave('receipt', cancelRaceDraft.voucher.id);
  const cancelRacePromise = inventoryApiRequest(
    `/api/admin/inventory/receipts/${cancelRaceDraft.voucher.id}/cancel`,
    'POST',
    { version: cancelRaceDraft.voucher.version },
    adminSession,
  );
  let cancelRacePost: Response;
  try {
    await cancelRaceGate.waitUntilPaused();
    cancelRacePost = await inventoryApiRequest(
      `/api/admin/inventory/receipts/${cancelRaceDraft.voucher.id}/post`,
      'POST',
      {},
      adminSession,
    );
  } finally {
    cancelRaceGate.resume();
    cancelRaceGate.restore();
  }
  const cancelRaceCancel = await cancelRacePromise;
  assert.equal(cancelRacePost!.status, 200);
  assert.equal(cancelRaceCancel.status, 409);
  const cancelRaceVoucher = await InventoryReceipt.findById(cancelRaceDraft.voucher.id).exec();
  const cancelRaceBalance = await InventoryBalance.findOne({ variantId: cancelRaceVariant.id }).exec();
  const cancelRaceMovement = await InventoryMovement.findOne({
    referenceId: cancelRaceDraft.voucher.id,
  }).exec();
  assert.equal(cancelRaceVoucher?.status, 'POSTED');
  assert.equal(cancelRaceVoucher?.lines[0]?.quantity, 2n);
  assert.equal(cancelRaceBalance?.onHand, 7n);
  assert.equal(cancelRaceBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: cancelRaceDraft.voucher.id }), 1);
  assert.equal(cancelRaceMovement?.deltaOnHand, 2n);
});
