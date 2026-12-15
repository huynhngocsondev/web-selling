import assert from 'node:assert/strict';
import test from 'node:test';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import User from '../../src/models/User.js';
import Variant from '../../src/models/Variant.js';
import { InventoryError } from '../../src/inventory/inventory-errors.js';
import { listInventoryBalances, postOpeningBalance } from '../../src/inventory/inventory-service.js';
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

test('inventory list limits control server pages and reject invalid values', async () => {
  const admin = await createInventoryUser('ADMIN');
  const session = await loginInventoryUser(admin.email);
  for (let index = 0; index < 13; index += 1)
    await createInventoryVariant({ sku: `PAGING-SKU-${String(index).padStart(2, '0')}` });
  const seen: string[] = [];
  for (const [page, count] of [
    [1, 10],
    [2, 3],
  ] as const) {
    const response = await inventoryApiRequest(
      `/api/admin/inventory/balances?q=PAGING-SKU&limit=10&page=${page}`,
      'GET',
      undefined,
      session,
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      items: Array<{ sku: string }>;
      page: number;
      pageSize: number;
      totalItems: number;
    };
    assert.equal(body.items.length, count);
    assert.equal(body.page, page);
    assert.equal(body.pageSize, 10);
    assert.equal(body.totalItems, 13);
    seen.push(...body.items.map((item) => item.sku));
  }
  assert.deepEqual(
    seen,
    Array.from({ length: 13 }, (_, index) => `PAGING-SKU-${String(12 - index).padStart(2, '0')}`),
  );
  await Variant.updateOne({ sku: 'PAGING-SKU-00' }, { $set: { isActive: false } });
  assert.equal((await listInventoryBalances({ q: 'PAGING-SKU', page: '1' })).items[0]?.sku, 'PAGING-SKU-12');
  for (const path of ['balances', 'movements', 'receipts', 'issues', 'opening-balances', 'adjustments']) {
    const invalid = await inventoryApiRequest(
      `/api/admin/inventory/${path}?limit=999`,
      'GET',
      undefined,
      session,
    );
    assert.equal(invalid.status, 400, path);
    const valid = await inventoryApiRequest(
      `/api/admin/inventory/${path}?limit=20`,
      'GET',
      undefined,
      session,
    );
    assert.equal(valid.status, 200, path);
    assert.equal(((await valid.json()) as { pageSize: number }).pageSize, 20, path);
  }
  assert.equal((await listInventoryBalances({ q: 'PAGING-SKU' })).pageSize, 12);
});

test('real API reads SKU balances and posts one-time opening counts atomically with role checks', async () => {
  const admin = await createInventoryUser('ADMIN');
  const staff = await createInventoryUser('STAFF');
  const customer = await createInventoryUser('CUSTOMER');
  const adminSession = await loginInventoryUser(admin.email);
  const staffSession = await loginInventoryUser(staff.email);
  const customerSession = await loginInventoryUser(customer.email);
  const first = await createInventoryVariant({ sku: 'INV-READ-01' });
  const second = await createInventoryVariant({ sku: 'INV-READ-02' });
  const third = await createInventoryVariant({ sku: 'INV-READ-03' });

  const directPending = await listInventoryBalances({ q: first.sku, page: '1' });
  assert.equal(directPending.items.length, 1);

  const guestRead = await inventoryApiRequest('/api/admin/inventory/balances');
  assert.equal(guestRead.status, 401);
  const customerRead = await inventoryApiRequest(
    '/api/admin/inventory/balances',
    'GET',
    undefined,
    customerSession,
  );
  assert.equal(customerRead.status, 403);
  const staffRead = await inventoryApiRequest(
    '/api/staff/inventory/balances',
    'GET',
    undefined,
    staffSession,
  );
  assert.equal(staffRead.status, 200);
  const staffOpeningWrite = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    { lines: [] },
    staffSession,
  );
  assert.equal(staffOpeningWrite.status, 403);
  const pendingResponse = await inventoryApiRequest(
    `/api/admin/inventory/balances?q=${encodeURIComponent(first.sku)}`,
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(pendingResponse.status, 200, await pendingResponse.clone().text());
  const pendingBody = (await pendingResponse.json()) as {
    items: Array<{
      sku: string;
      openingStatus: string;
      onHand: string | null;
      reserved: string | null;
      available: string | null;
    }>;
  };
  assert.equal(pendingBody.items.length, 1);
  assert.deepEqual(pendingBody.items[0], {
    variantId: first.id,
    sku: first.sku,
    productName: `Sản phẩm ${first.sku}`,
    attributes: { material: 'Gỗ', color: 'Tự nhiên' },
    attributeLabels: { material: 'Chất liệu', color: 'Màu sắc' },
    variantActive: true,
    openingStatus: 'OPENING_PENDING',
    onHand: null,
    reserved: null,
    available: null,
  });

  const accentlessSearch = await inventoryApiRequest(
    `/api/admin/inventory/balances?q=${encodeURIComponent(`san pham ${first.sku.toLowerCase()}`)}&page=999`,
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(accentlessSearch.status, 200, await accentlessSearch.clone().text());
  const accentlessBody = (await accentlessSearch.json()) as {
    items: Array<{ sku: string }>;
    totalItems: number;
    page: number;
    pageSize: number;
  };
  assert.equal(accentlessBody.totalItems, 1);
  assert.equal(accentlessBody.page, 1, 'An out-of-range page is clamped after filtering.');
  assert.equal(accentlessBody.items[0]?.sku, first.sku);

  const openingDraft = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [
        { variantId: first.id, quantity: '0', countSource: 'Kiểm kê đợt đầu' },
        { variantId: second.id, quantity: '4', countSource: 'Kiểm kê đợt đầu' },
      ],
      receivedAt: '2026-10-20T10:00:00.000Z',
    },
    adminSession,
  );
  assert.equal(openingDraft.status, 201);
  const openingDraftBody = (await openingDraft.json()) as {
    voucher: { id: string; status: string; lines: Array<{ id: string }> };
  };
  assert.equal(openingDraftBody.voucher.status, 'DRAFT');
  const openingPost = await inventoryApiRequest(
    `/api/admin/inventory/opening-balances/${openingDraftBody.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(openingPost.status, 200, await openingPost.text());

  const recordedResponse = await inventoryApiRequest(
    '/api/admin/inventory/balances?openingStatus=OPENING_RECORDED',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(recordedResponse.status, 200);
  const recordedBody = (await recordedResponse.json()) as {
    items: Array<{ sku: string; openingStatus: string; onHand: string; reserved: string; available: string }>;
  };
  const bySku = new Map(recordedBody.items.map((item) => [item.sku, item]));
  assert.equal(bySku.get(first.sku)?.onHand, '0');
  assert.equal(bySku.get(first.sku)?.reserved, '0');
  assert.equal(bySku.get(first.sku)?.available, '0');
  assert.equal(bySku.get(second.sku)?.onHand, '4');
  assert.equal(bySku.get(second.sku)?.reserved, '0');
  assert.equal(bySku.get(second.sku)?.available, '4');

  const conflictingDraft = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [
        { variantId: first.id, quantity: '9', countSource: 'Không được ghi đè' },
        { variantId: third.id, quantity: '3', countSource: 'Kiểm kê đợt đầu' },
      ],
    },
    adminSession,
  );
  assert.equal(conflictingDraft.status, 201);
  const conflictingBody = (await conflictingDraft.json()) as { voucher: { id: string } };
  const conflictingPost = await inventoryApiRequest(
    `/api/admin/inventory/opening-balances/${conflictingBody.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  assert.equal(conflictingPost.status, 409);
  const firstAfterConflict = await inventoryApiRequest(
    `/api/admin/inventory/balances?q=${encodeURIComponent(first.sku)}`,
    'GET',
    undefined,
    adminSession,
  );
  const firstAfterConflictBody = (await firstAfterConflict.json()) as {
    items: Array<{ onHand: string; reserved: string }>;
  };
  assert.equal(firstAfterConflictBody.items[0]?.onHand, '0');
  assert.equal(firstAfterConflictBody.items[0]?.reserved, '0');
  const pendingThird = await inventoryApiRequest(
    `/api/admin/inventory/balances?q=${encodeURIComponent(third.sku)}`,
    'GET',
    undefined,
    adminSession,
  );
  const pendingThirdBody = (await pendingThird.json()) as {
    items: Array<{ openingStatus: string; onHand: string | null }>;
  };
  assert.equal(pendingThirdBody.items[0]?.openingStatus, 'OPENING_PENDING');
  assert.equal(pendingThirdBody.items[0]?.onHand, null);

  const raceDrafts = await Promise.all(
    [2, 7].map(async (quantity) => {
      const response = await inventoryApiRequest(
        '/api/admin/inventory/opening-balances',
        'POST',
        {
          lines: [{ variantId: third.id, quantity: String(quantity), countSource: 'Kiểm kê đợt đầu' }],
        },
        adminSession,
      );
      assert.equal(response.status, 201);
      return response.json() as Promise<{ voucher: { id: string } }>;
    }),
  );
  const racePosts = await Promise.all(
    raceDrafts.map(({ voucher }) =>
      inventoryApiRequest(
        `/api/admin/inventory/opening-balances/${voucher.id}/post`,
        'POST',
        {},
        adminSession,
      ),
    ),
  );
  assert.deepEqual(racePosts.map((response) => response.status).sort(), [200, 409]);

  const movementResponse = await inventoryApiRequest(
    '/api/admin/inventory/movements?kind=OPENING_BALANCE',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(movementResponse.status, 200);
  const movementBody = (await movementResponse.json()) as {
    items: Array<{
      sku: string;
      kind: string;
      actor: { id: string };
      voucherId: string;
      voucherLineId: string;
      createdAt: string;
    }>;
  };
  const movementTimes = movementBody.items.map((movement) => Date.parse(movement.createdAt));
  assert.deepEqual(
    movementTimes,
    [...movementTimes].sort((left, right) => right - left),
  );
  for (const sku of [first.sku, second.sku, third.sku]) {
    const rows = movementBody.items.filter((item) => item.sku === sku);
    assert.equal(rows.length, 1, `one opening movement is required for ${sku}`);
    assert.equal(rows[0].kind, 'OPENING_BALANCE');
    assert.equal(rows[0].actor.id, admin.id);
    assert.ok(rows[0].voucherId);
    assert.ok(rows[0].voucherLineId);
  }
  const today = new Date().toISOString().slice(0, 10);
  const datedMovements = await inventoryApiRequest(
    `/api/admin/inventory/movements?kind=OPENING_BALANCE&from=${today}&to=${today}`,
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(datedMovements.status, 200);
  assert.equal(((await datedMovements.json()) as { totalItems: number }).totalItems, 3);
  assert.equal(
    (
      await inventoryApiRequest(
        '/api/admin/inventory/movements?from=2026-11-04&to=2026-11-02',
        'GET',
        undefined,
        adminSession,
      )
    ).status,
    400,
  );
  const firstMovement = movementBody.items.find((movement) => movement.sku === first.sku)!;
  assert.equal(firstMovement.voucherId, openingDraftBody.voucher.id);
  assert.ok(openingDraftBody.voucher.lines.some((line) => line.id === firstMovement.voucherLineId));

  const editRaceVariant = await createInventoryVariant({ sku: 'INV-OPENING-EDIT-POST-RACE' });
  const editRaceDraftResponse = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: editRaceVariant.id, quantity: '1', countSource: 'Kiểm kê ban đầu' }],
    },
    adminSession,
  );
  const editRaceDraft = (await editRaceDraftResponse.json()) as { voucher: { id: string; version: number } };
  assert.equal(editRaceDraftResponse.status, 201);
  const editRaceGate = pauseNextInventoryMovement(editRaceVariant.id);
  const editRacePostPromise = inventoryApiRequest(
    `/api/admin/inventory/opening-balances/${editRaceDraft.voucher.id}/post`,
    'POST',
    {},
    adminSession,
  );
  try {
    await editRaceGate.waitUntilPaused();
    const editRacePatch = await inventoryApiRequest(
      `/api/admin/inventory/opening-balances/${editRaceDraft.voucher.id}`,
      'PATCH',
      {
        version: editRaceDraft.voucher.version,
        lines: [
          { variantId: editRaceVariant.id, quantity: '4', countSource: 'Kiểm kê đã chỉnh trước ghi sổ' },
        ],
      },
      adminSession,
    );
    assert.equal(editRacePatch.status, 200);
    const editedRaceBody = (await editRacePatch.json()) as { voucher: { version: number } };
    assert.ok(editedRaceBody.voucher.version > editRaceDraft.voucher.version);
    const staleEdit = await inventoryApiRequest(
      `/api/admin/inventory/opening-balances/${editRaceDraft.voucher.id}`,
      'PATCH',
      {
        version: editRaceDraft.voucher.version,
        lines: [{ variantId: editRaceVariant.id, quantity: '8', countSource: 'Không được ghi đè' }],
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
  const editRaceVoucher = await InventoryReceipt.findById(editRaceDraft.voucher.id).exec();
  const editRaceBalance = await InventoryBalance.findOne({ variantId: editRaceVariant.id }).exec();
  const editRaceMovement = await InventoryMovement.findOne({ referenceId: editRaceDraft.voucher.id }).exec();
  assert.equal(editRaceVoucher?.status, 'POSTED');
  assert.equal(editRaceVoucher?.lines[0]?.quantity, 4n);
  assert.equal(editRaceVoucher?.lines[0]?.countSource, 'Kiểm kê đã chỉnh trước ghi sổ');
  assert.equal(editRaceBalance?.onHand, 4n);
  assert.equal(editRaceBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: editRaceDraft.voucher.id }), 1);
  assert.equal(editRaceMovement?.deltaOnHand, 4n);

  const cancelRaceVariant = await createInventoryVariant({ sku: 'INV-OPENING-CANCEL-POST-RACE' });
  const cancelRaceDraftResponse = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: cancelRaceVariant.id, quantity: '5', countSource: 'Kiểm kê cancel/post' }],
    },
    adminSession,
  );
  const cancelRaceDraft = (await cancelRaceDraftResponse.json()) as {
    voucher: { id: string; version: number };
  };
  assert.equal(cancelRaceDraftResponse.status, 201);
  const cancelRaceGate = pauseNextVoucherCancellationSave('opening', cancelRaceDraft.voucher.id);
  const cancelRacePromise = inventoryApiRequest(
    `/api/admin/inventory/opening-balances/${cancelRaceDraft.voucher.id}/cancel`,
    'POST',
    { version: cancelRaceDraft.voucher.version },
    adminSession,
  );
  let cancelRacePost: Response | undefined;
  try {
    await cancelRaceGate.waitUntilPaused();
    cancelRacePost = await inventoryApiRequest(
      `/api/admin/inventory/opening-balances/${cancelRaceDraft.voucher.id}/post`,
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
  const cancelRaceVoucher = await InventoryReceipt.findById(cancelRaceDraft.voucher.id).exec();
  const cancelRaceBalance = await InventoryBalance.findOne({ variantId: cancelRaceVariant.id }).exec();
  const cancelRaceMovement = await InventoryMovement.findOne({
    referenceId: cancelRaceDraft.voucher.id,
  }).exec();
  assert.equal(cancelRaceVoucher?.status, 'POSTED');
  assert.equal(cancelRaceVoucher?.lines[0]?.quantity, 5n);
  assert.equal(cancelRaceBalance?.onHand, 5n);
  assert.equal(cancelRaceBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: cancelRaceDraft.voucher.id }), 1);
  assert.equal(cancelRaceMovement?.deltaOnHand, 5n);

  const inactiveAdminVariant = await createInventoryVariant({ sku: 'INV-OPENING-INACTIVE-ADMIN' });
  const inactiveAdminDraftResponse = await inventoryApiRequest(
    '/api/admin/inventory/opening-balances',
    'POST',
    {
      lines: [{ variantId: inactiveAdminVariant.id, quantity: '3', countSource: 'Kiểm kê actor inactive' }],
    },
    adminSession,
  );
  const inactiveAdminDraft = (await inactiveAdminDraftResponse.json()) as { voucher: { id: string } };
  assert.equal(inactiveAdminDraftResponse.status, 201);
  await User.updateOne({ _id: admin._id }, { $set: { isActive: false } }).exec();
  await assert.rejects(
    postOpeningBalance(inactiveAdminDraft.voucher.id, { id: admin._id, role: 'ADMIN' }),
    (error: unknown) => error instanceof InventoryError && error.status === 403,
  );
  const inactiveAdminVoucher = await InventoryReceipt.findById(inactiveAdminDraft.voucher.id).exec();
  const inactiveAdminBalance = await InventoryBalance.findOne({ variantId: inactiveAdminVariant.id }).exec();
  assert.equal(inactiveAdminVoucher?.status, 'DRAFT');
  assert.equal(inactiveAdminBalance?.openingStatus, 'OPENING_PENDING');
  assert.equal(inactiveAdminBalance?.onHand, 0n);
  assert.equal(inactiveAdminBalance?.reserved, 0n);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: inactiveAdminDraft.voucher.id }), 0);
});
