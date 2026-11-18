import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Variant from '../models/Variant.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import CatalogLifecycleEvent from '../models/CatalogLifecycleEvent.js';
import CatalogIdentifierSequence from '../models/CatalogIdentifierSequence.js';

export interface CatalogReadiness {
  indexesReady: boolean;
  transactionsSupported: boolean;
}

let state: CatalogReadiness = {
  indexesReady: false,
  transactionsSupported: false,
};

export async function initializeCatalogReadiness(): Promise<CatalogReadiness> {
  if (mongoose.connection.readyState !== 1) {
    state = { indexesReady: false, transactionsSupported: false };
    return state;
  }

  try {
    await Category.init();
    await Product.init();
    await Variant.init();
      await ProductImageAsset.init();
    await CatalogLifecycleEvent.init();
    await CatalogIdentifierSequence.init();
    const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
    state = {
      indexesReady: true,
      transactionsSupported: Boolean(hello?.setName) || hello?.msg === 'isdbgrid',
    };
  } catch {
    state = { indexesReady: false, transactionsSupported: false };
  }

  return state;
}

export function getCatalogReadiness(): CatalogReadiness {
  return state;
}

export function catalogWriteUnavailable(requiresTransaction: boolean): boolean {
  return !state.indexesReady || (requiresTransaction && !state.transactionsSupported);
}

export function resetCatalogReadinessForTests(): void {
  state = { indexesReady: false, transactionsSupported: false };
}
