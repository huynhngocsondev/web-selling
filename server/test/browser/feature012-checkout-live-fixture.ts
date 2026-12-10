import assert from 'node:assert/strict';
import {
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
} from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import DeliveryLossBatch from '../../src/models/DeliveryLossBatch.js';
import ReportScopeClassification from '../../src/models/ReportScopeClassification.js';

if (
  process.env.NODE_ENV !== 'test' ||
  process.env.AUTH_TEST_DATABASE !== 'webselling_auth_checkout_browser_feature012_test' ||
  process.env.FEATURE_012_BROWSER_TEST_PORT !== '3101' ||
  process.env.CLIENT_ORIGIN !== 'http://localhost:5174'
) {
  throw new Error('Browser checkout fixture requires its exact disposable _test database, port and origin.');
}
process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
await startCheckoutApiTest();
await Promise.all([
  InventoryCostBalance.init(),
  InventoryCostEvent.init(),
  IssuedLineCostSnapshot.init(),
  BusinessEvent.init(),
  DeliveryLossBatch.init(),
  ReportScopeClassification.init(),
]);
const admin = await createCheckoutUser('ADMIN');
const staff = await createCheckoutUser('STAFF');
const customer = await createCheckoutUser('CUSTOMER');
const adminSession = await loginCheckoutUser(admin.email);
const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
const variant = await createCheckoutVariant();
assert.equal(
  (
    await checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      {
        shippingGroupId: shipping.shippingGroupId,
      },
      adminSession,
    )
  ).status,
  200,
);
console.log(
  `FEATURE012_CHECKOUT_BROWSER_READY admin=${admin.email} staff=${staff.email} customer=${customer.email} sku=${variant.variantId} locality=${shipping.localityId} port=3101`,
);
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await stopCheckoutApiTest();
  process.exit(0);
}
process.once('SIGINT', () => {
  void close();
});
process.once('SIGTERM', () => {
  void close();
});
