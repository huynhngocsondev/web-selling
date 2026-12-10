import mongoose from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import ShippingConfigFence from '../models/ShippingConfigFence.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';

export interface ShippingReadiness {
  indexesReady: boolean;
  localityCatalogAvailable: boolean;
}

let state: ShippingReadiness = { indexesReady: false, localityCatalogAvailable: false };
let initialization: Promise<ShippingReadiness> | undefined;

async function initialize(): Promise<ShippingReadiness> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    state = { indexesReady: false, localityCatalogAvailable: false };
    return state;
  }

  try {
    await ShippingRate.init();
    await ShippingGroup.init();
    await LocalityCatalogVersion.init();
    await AdministrativeLocality.init();
    await ShippingConfigFence.init();
    state = { indexesReady: true, localityCatalogAvailable: false };
  } catch {
    state = { indexesReady: false, localityCatalogAvailable: false };
    return state;
  }

  try {
    state.localityCatalogAvailable = Boolean(
      await LocalityCatalogVersion.exists({ status: 'CURRENT' }).exec(),
    );
  } catch {
    state.localityCatalogAvailable = false;
  }
  return state;
}

export function initializeShippingReadiness(): Promise<ShippingReadiness> {
  if (initialization) return initialization;
  initialization = initialize().finally(() => {
    initialization = undefined;
  });
  return initialization;
}

export function getShippingReadiness(): ShippingReadiness {
  return state;
}

export function localityCatalogUnavailable(): boolean {
  return !state.indexesReady || !state.localityCatalogAvailable;
}

export function resetShippingReadinessForTests(): void {
  state = { indexesReady: false, localityCatalogAvailable: false };
  initialization = undefined;
}
