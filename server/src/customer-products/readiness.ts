import mongoose from 'mongoose';
import CustomerRecentlyViewed from '../models/CustomerRecentlyViewed.js';
import RecentlyViewedMergeAttempt from '../models/RecentlyViewedMergeAttempt.js';
import WishlistItem from '../models/WishlistItem.js';

export interface CustomerProductsReadiness {
  indexesReady: boolean;
  transactionsSupported: boolean;
}

let state: CustomerProductsReadiness = { indexesReady: false, transactionsSupported: false };
let initialization: Promise<CustomerProductsReadiness> | undefined;

async function initialize(): Promise<CustomerProductsReadiness> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    state = { indexesReady: false, transactionsSupported: false };
    return state;
  }
  try {
    await Promise.all([
      WishlistItem.init(),
      CustomerRecentlyViewed.init(),
      RecentlyViewedMergeAttempt.init(),
    ]);
  } catch {
    state = { indexesReady: false, transactionsSupported: false };
    return state;
  }
  state = { indexesReady: true, transactionsSupported: false };
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    state.transactionsSupported = Boolean(hello.setName) || hello.msg === 'isdbgrid';
  } catch {
    state.transactionsSupported = false;
  }
  return state;
}

export function initializeCustomerProductsReadiness(): Promise<CustomerProductsReadiness> {
  if (initialization) return initialization;
  initialization = initialize().finally(() => {
    initialization = undefined;
  });
  return initialization;
}

export function getCustomerProductsReadiness(): CustomerProductsReadiness {
  return state;
}

export function customerProductsWriteUnavailable(requiresTransaction = true): boolean {
  return !state.indexesReady || (requiresTransaction && !state.transactionsSupported);
}

export function resetCustomerProductsReadinessForTests(): void {
  state = { indexesReady: false, transactionsSupported: false };
  initialization = undefined;
}
