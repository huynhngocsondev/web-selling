import assert from 'node:assert/strict';
import {
  createInventoryUser,
  createInventoryVariant,
  inventoryApiRequest,
  loginInventoryUser,
  startInventoryApiTest,
  stopInventoryApiTest,
} from '../helpers/inventory-api.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import CostValuationDeclaration from '../../src/models/CostValuationDeclaration.js';

if (
  process.env.NODE_ENV !== 'test' ||
  !process.env.AUTH_TEST_DATABASE?.endsWith('_test') ||
  process.env.FEATURE_012_BROWSER_TEST_PORT !== '3101' ||
  process.env.CLIENT_ORIGIN !== 'http://localhost:5174'
) {
  throw new Error('Fixture requires explicit guarded _test, port 3101 and isolated browser origin.');
}
process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
await startInventoryApiTest();
await Promise.all([InventoryCostBalance.init(), InventoryCostEvent.init(), CostValuationDeclaration.init()]);
const admin = await createInventoryUser('ADMIN');
const staff = await createInventoryUser('STAFF');
const session = await loginInventoryUser(admin.email);
const variant = await createInventoryVariant({ sku: 'BROWSER-FEATURE012-SKU' });
const response = await inventoryApiRequest(
  '/api/admin/inventory/opening-balances',
  'POST',
  {
    lines: [{ variantId: variant.id, quantity: '4', countSource: 'Kiểm thử trình duyệt _test' }],
  },
  session,
);
assert.equal(response.status, 201);
const id = ((await response.json()) as { voucher: { id: string } }).voucher.id;
assert.equal(
  (await inventoryApiRequest(`/api/admin/inventory/opening-balances/${id}/post`, 'POST', {}, session)).status,
  200,
);
console.log(`FEATURE012_BROWSER_READY admin=${admin.email} staff=${staff.email} sku=${variant.id} port=3101`);
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await stopInventoryApiTest();
  process.exit(0);
}
process.once('SIGINT', () => {
  void close();
});
process.once('SIGTERM', () => {
  void close();
});
