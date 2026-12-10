import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { CartError } from '../../src/cart/cart-errors.js';
import {
  deleteCustomerCartItem,
  deleteGuestCartItem,
  getCustomerCart,
  getGuestCart,
  mergeGuestCartIntoCustomer,
  putCustomerCartItem,
  putGuestCartItem,
  setCartServiceTestHooks,
  type CartMutationOperation,
} from '../../src/cart/cart-service.js';
import Cart from '../../src/models/Cart.js';
import {
  createCartUser,
  createCartVariant,
  readCartInventorySnapshot,
  startCartApiTest,
  stopCartApiTest,
} from '../helpers/cart-api.js';

type MutationKind = 'PUT' | 'DELETE';
type OwnerKind = 'GUEST' | 'CUSTOMER';

interface Barrier {
  entered: Promise<void>;
  release: () => void;
  wait: () => Promise<void>;
}

function createBarrier(): Barrier {
  let signalEntered!: () => void;
  let signalRelease!: () => void;
  let used = false;
  const entered = new Promise<void>((resolve) => {
    signalEntered = resolve;
  });
  const released = new Promise<void>((resolve) => {
    signalRelease = resolve;
  });
  return {
    entered,
    release: signalRelease,
    wait: async () => {
      if (used) return;
      used = true;
      signalEntered();
      await released;
    },
  };
}

let variantId = '';

before(async () => {
  await startCartApiTest();
  variantId = (await createCartVariant()).variantId;
});

after(async () => {
  await stopCartApiTest();
});

async function prepareRace(owner: OwnerKind, operation: MutationKind) {
  const customer = await createCartUser('CUSTOMER');
  const guest = await getGuestCart(undefined);
  const guestAdded = await putGuestCartItem(guest.cookie!.token, {
    variantId,
    expectedOwner: 'GUEST',
    expectedCartId: guest.dto.cartId,
    expectedVersion: guest.dto.version,
    quantity: '2',
  });
  const guestVersion = guestAdded.dto.version;

  let customerCart = await getCustomerCart(customer.id);
  let customerVersion = customerCart.dto.version;
  if (owner === 'CUSTOMER') {
    const customerAdded = await putCustomerCartItem(customer.id, {
      variantId,
      expectedOwner: 'CUSTOMER',
      expectedCartId: customerCart.dto.cartId,
      expectedVersion: customerVersion,
      quantity: '1',
    });
    customerVersion = customerAdded.dto.version;
    customerCart = { dto: customerAdded.dto };
  }

  return {
    customer,
    guestToken: guest.cookie!.token,
    guestCartId: guest.dto.cartId,
    guestVersion,
    customerCartId: customerCart.dto.cartId,
    customerVersion,
  };
}

function mutationInput(
  owner: OwnerKind,
  cartId: string,
  version: number,
  operation: MutationKind,
  targetQuantity = '4',
) {
  return {
    expectedOwner: owner,
    expectedCartId: cartId,
    expectedVersion: version,
    variantId,
    ...(operation === 'PUT' ? { quantity: targetQuantity } : {}),
  };
}

async function runMutation(
  owner: OwnerKind,
  customerId: string,
  token: string,
  cartId: string,
  version: number,
  operation: MutationKind,
  quantity = '4',
) {
  if (owner === 'GUEST') {
    return operation === 'PUT'
      ? putGuestCartItem(token, mutationInput(owner, cartId, version, operation, quantity))
      : deleteGuestCartItem(token, mutationInput(owner, cartId, version, operation));
  }
  return operation === 'PUT'
    ? putCustomerCartItem(customerId, mutationInput(owner, cartId, version, operation, quantity))
    : deleteCustomerCartItem(customerId, mutationInput(owner, cartId, version, operation));
}

test('mutation-first PUT/DELETE for guest and CUSTOMER is incorporated by the later merge', async () => {
  const inventoryBefore = await readCartInventorySnapshot([variantId]);
  const cases: Array<{ owner: OwnerKind; operation: MutationKind; target?: string; expected: string }> = [
    { owner: 'GUEST', operation: 'PUT', target: '3', expected: '3' },
    { owner: 'GUEST', operation: 'DELETE', expected: '' },
    { owner: 'CUSTOMER', operation: 'PUT', target: '4', expected: '6' },
    { owner: 'CUSTOMER', operation: 'DELETE', expected: '2' },
  ];

  for (const scenario of cases) {
    const state = await prepareRace(scenario.owner, scenario.operation);
    const mergeBarrier = createBarrier();
    const restore = setCartServiceTestHooks({ beforeMerge: () => mergeBarrier.wait() });
    try {
      const mergePromise = mergeGuestCartIntoCustomer(state.customer.id, state.guestToken);
      await mergeBarrier.entered;
      const mutation = await runMutation(
        scenario.owner,
        state.customer.id,
        state.guestToken,
        scenario.owner === 'GUEST' ? state.guestCartId : state.customerCartId,
        scenario.owner === 'GUEST' ? state.guestVersion : state.customerVersion,
        scenario.operation,
        scenario.target,
      );
      assert.equal(mutation.changed, true);
      mergeBarrier.release();
      await mergePromise;

      const merged = await getCustomerCart(state.customer.id);
      const line = merged.dto.items.find((item) => item.variantId === variantId);
      assert.equal(
        line?.quantity ?? '',
        scenario.expected,
        `${scenario.owner} ${scenario.operation} mutation-first result`,
      );
      const source = await Cart.findById(state.guestCartId).lean().exec();
      if (scenario.owner === 'GUEST' && scenario.operation === 'DELETE') {
        assert.equal(source?.state, 'ACTIVE', 'An empty guest after DELETE is a no-item merge no-op.');
      } else {
        assert.equal(source?.state, 'MERGED');
      }
    } finally {
      mergeBarrier.release();
      restore();
    }
  }
  assert.deepEqual(await readCartInventorySnapshot([variantId]), inventoryBefore);
});

test('merge-first PUT/DELETE for guest and CUSTOMER rejects stale writes without overwriting merged state', async () => {
  const inventoryBefore = await readCartInventorySnapshot([variantId]);
  const cases: Array<{ owner: OwnerKind; operation: MutationKind; expectedCode: string }> = [
    { owner: 'GUEST', operation: 'PUT', expectedCode: 'GUEST_CART_CONTEXT_STALE' },
    { owner: 'GUEST', operation: 'DELETE', expectedCode: 'GUEST_CART_CONTEXT_STALE' },
    { owner: 'CUSTOMER', operation: 'PUT', expectedCode: 'CART_CHANGED' },
    { owner: 'CUSTOMER', operation: 'DELETE', expectedCode: 'CART_CHANGED' },
  ];

  for (const scenario of cases) {
    const state = await prepareRace(scenario.owner, scenario.operation);
    const mutationBarrier = createBarrier();
    const operation = `${scenario.owner}_${scenario.operation}` as CartMutationOperation;
    const restore = setCartServiceTestHooks({
      beforeMutationWrite: (kind) => (kind === operation ? mutationBarrier.wait() : Promise.resolve()),
    });
    let mutationPromise: Promise<unknown> | undefined;
    try {
      mutationPromise = runMutation(
        scenario.owner,
        state.customer.id,
        state.guestToken,
        scenario.owner === 'GUEST' ? state.guestCartId : state.customerCartId,
        scenario.owner === 'GUEST' ? state.guestVersion : state.customerVersion,
        scenario.operation,
        scenario.owner === 'CUSTOMER' && scenario.operation === 'PUT' ? '3' : '4',
      );
      await mutationBarrier.entered;
      await mergeGuestCartIntoCustomer(state.customer.id, state.guestToken);
      mutationBarrier.release();
      await assert.rejects(
        mutationPromise,
        (error: unknown) => error instanceof CartError && error.code === scenario.expectedCode,
      );

      const latest = await getCustomerCart(state.customer.id);
      const line = latest.dto.items.find((item) => item.variantId === variantId);
      const expected = scenario.owner === 'GUEST' ? (scenario.operation === 'DELETE' ? '2' : '2') : '3';
      assert.equal(
        line?.quantity ?? '',
        expected,
        `${scenario.owner} ${scenario.operation} merge-first state`,
      );
      const source = await Cart.findById(state.guestCartId).lean().exec();
      assert.equal(source?.state, 'MERGED');
      assert.equal(source?.mergedToUserId?.toString(), state.customer.id);
    } finally {
      mutationBarrier.release();
      restore();
      if (mutationPromise) await mutationPromise.catch(() => undefined);
    }
  }
  assert.deepEqual(await readCartInventorySnapshot([variantId]), inventoryBefore);
});
