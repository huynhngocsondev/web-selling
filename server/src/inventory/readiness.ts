import mongoose, { Types } from 'mongoose';
import InventoryAdjustment from '../models/InventoryAdjustment.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryIssue from '../models/InventoryIssue.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import Variant from '../models/Variant.js';

export interface InventoryReadiness {
  indexesReady: boolean;
  transactionsSupported: boolean;
}

interface VariantIdRecord {
  _id: Types.ObjectId;
}

let state: InventoryReadiness = { indexesReady: false, transactionsSupported: false };
let initialization: Promise<InventoryReadiness> | undefined;

async function ensurePendingBalance(variantId: Types.ObjectId): Promise<void> {
  try {
    await InventoryBalance.updateOne(
      { variantId },
      {
        $setOnInsert: {
          variantId,
          onHand: 0n,
          reserved: 0n,
          openingStatus: 'OPENING_PENDING',
        },
      },
      { upsert: true, setDefaultsOnInsert: true },
    ).exec();
  } catch (error) {
    const duplicateKey =
      typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
    if (!duplicateKey || !(await InventoryBalance.exists({ variantId }))) throw error;
  }
}

async function initialize(ensurePendingBalances: boolean): Promise<InventoryReadiness> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    state = { indexesReady: false, transactionsSupported: false };
    return state;
  }

  try {
    await InventoryBalance.init();
    await InventoryMovement.init();
    await InventoryReceipt.init();
    await InventoryIssue.init();
    await InventoryAdjustment.init();

    if (ensurePendingBalances) {
      const variants = await Variant.find().select('_id').lean<VariantIdRecord[]>().exec();
      const existing = new Set((await InventoryBalance.distinct('variantId')).map(String));
      for (const variant of variants) {
        if (!existing.has(String(variant._id))) await ensurePendingBalance(variant._id);
      }
    }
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

export function initializeInventoryReadiness(): Promise<InventoryReadiness> {
  if (initialization) return initialization;
  initialization = initialize(true).finally(() => {
    initialization = undefined;
  });
  return initialization;
}

/**
 * Readiness for the explicit demo-data CLI. Unlike app startup, it never
 * backfills balances for pre-existing variants; the CLI creates demo variants
 * through catalog-service, which creates their pending balances atomically.
 */
export function initializeInventoryReadinessForDemoSeed(): Promise<InventoryReadiness> {
  if (initialization) return initialization;
  initialization = initialize(false).finally(() => {
    initialization = undefined;
  });
  return initialization;
}

export function getInventoryReadiness(): InventoryReadiness {
  return state;
}

export function inventoryWriteUnavailable(requiresTransaction = true): boolean {
  return !state.indexesReady || (requiresTransaction && !state.transactionsSupported);
}

export function resetInventoryReadinessForTests(): void {
  state = { indexesReady: false, transactionsSupported: false };
  initialization = undefined;
}
