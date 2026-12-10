import mongoose from 'mongoose';
import Cart from '../models/Cart.js';

export interface CartReadiness {
  indexesReady: boolean;
  transactionsSupported: boolean;
}

let state: CartReadiness = { indexesReady: false, transactionsSupported: false };
let initialization: Promise<CartReadiness> | undefined;

async function initialize(): Promise<CartReadiness> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    state = { indexesReady: false, transactionsSupported: false };
    return state;
  }

  try {
    await Cart.init();
    state = { indexesReady: true, transactionsSupported: false };
  } catch {
    state = { indexesReady: false, transactionsSupported: false };
    return state;
  }

  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    state.transactionsSupported = Boolean(hello.setName) || hello.msg === 'isdbgrid';
  } catch {
    state.transactionsSupported = false;
  }
  return state;
}

export function initializeCartReadiness(): Promise<CartReadiness> {
  if (initialization) return initialization;
  initialization = initialize().finally(() => {
    initialization = undefined;
  });
  return initialization;
}

/**
 * On serverless platforms a fire-and-forget cold-start bootstrap can be frozen
 * before it finishes. Call this from the request path so readiness is observed
 * before the cart responds, without re-running Cart.init() on every request.
 */
export async function ensureCartReadiness(): Promise<CartReadiness> {
  if (state.indexesReady) return state;
  return initializeCartReadiness();
}

export function getCartReadiness(): CartReadiness {
  return state;
}

export function cartWriteUnavailable(requiresTransaction = true): boolean {
  return !state.indexesReady || (requiresTransaction && !state.transactionsSupported);
}

export function resetCartReadinessForTests(): void {
  state = { indexesReady: false, transactionsSupported: false };
  initialization = undefined;
}
