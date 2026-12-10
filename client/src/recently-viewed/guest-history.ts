export interface GuestHistoryEntry {
  productId: string;
  lastViewedAt: string;
}

export interface PendingGuestHistorySync {
  syncAttemptId: string;
  targetCustomerId: string;
  entries: GuestHistoryEntry[];
  createdAt: string;
}

interface GuestHistoryState {
  activeEntries: GuestHistoryEntry[];
  pendingSyncs: PendingGuestHistorySync[];
}

const STORAGE_KEY = 'webselling:recently-viewed:v1';
const MAX_ITEMS = 20;
const TTL_MS = 30 * 24 * 60 * 60 * 1_000;

export function getBrowserGuestHistoryStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function canReadGuestHistoryStorage(storage: Storage): boolean {
  try {
    storage.getItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
}

function validCustomerId(value: unknown): value is string {
  return validId(value);
}

function normalizedEntries(value: unknown, now: Date): GuestHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const newestByProduct = new Map<string, { lastViewedAt: number; firstIndex: number }>();
  value.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as Record<string, unknown>;
    if (!validId(item.productId) || typeof item.lastViewedAt !== 'string') return;
    const timestamp = Date.parse(item.lastViewedAt);
    if (!Number.isFinite(timestamp)) return;
    const boundedTimestamp = Math.min(timestamp, now.getTime());
    if (boundedTimestamp < now.getTime() - TTL_MS) return;
    const productId = item.productId.toLowerCase();
    const prior = newestByProduct.get(productId);
    if (!prior || boundedTimestamp > prior.lastViewedAt) {
      newestByProduct.set(productId, {
        lastViewedAt: boundedTimestamp,
        firstIndex: prior?.firstIndex ?? index,
      });
    }
  });
  return [...newestByProduct.entries()]
    .sort(
      (left, right) =>
        right[1].lastViewedAt - left[1].lastViewedAt || left[1].firstIndex - right[1].firstIndex,
    )
    .slice(0, MAX_ITEMS)
    .map(([productId, item]) => ({ productId, lastViewedAt: new Date(item.lastViewedAt).toISOString() }));
}

function readState(storage: Storage, now = new Date()): GuestHistoryState {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return { activeEntries: [], pendingSyncs: [] };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { activeEntries: [], pendingSyncs: [] };
    const state = parsed as Record<string, unknown>;
    const pendingSyncs = Array.isArray(state.pendingSyncs)
      ? state.pendingSyncs.flatMap((value) => {
          if (!value || typeof value !== 'object') return [];
          const snapshot = value as Record<string, unknown>;
          if (
            typeof snapshot.syncAttemptId !== 'string' ||
            snapshot.syncAttemptId.length < 16 ||
            !validCustomerId(snapshot.targetCustomerId) ||
            typeof snapshot.createdAt !== 'string' ||
            !Number.isFinite(Date.parse(snapshot.createdAt)) ||
            !Array.isArray(snapshot.entries)
          )
            return [];
          const entries = snapshot.entries.flatMap((entry) => {
            if (!entry || typeof entry !== 'object') return [];
            const item = entry as Record<string, unknown>;
            if (
              !validId(item.productId) ||
              typeof item.lastViewedAt !== 'string' ||
              !Number.isFinite(Date.parse(item.lastViewedAt))
            )
              return [];
            return [{ productId: item.productId.toLowerCase(), lastViewedAt: item.lastViewedAt }];
          });
          return [
            {
              syncAttemptId: snapshot.syncAttemptId,
              targetCustomerId: snapshot.targetCustomerId,
              entries,
              createdAt: snapshot.createdAt,
            },
          ];
        })
      : [];
    return { activeEntries: normalizedEntries(state.activeEntries, now), pendingSyncs };
  } catch {
    return { activeEntries: [], pendingSyncs: [] };
  }
}

function writeState(storage: Storage, state: GuestHistoryState): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function createAttemptId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
  );
}

export function getActiveGuestHistory(storage: Storage, now = new Date()): GuestHistoryEntry[] {
  try {
    return readState(storage, now).activeEntries;
  } catch {
    return [];
  }
}

export function getPendingGuestHistorySyncs(storage: Storage): PendingGuestHistorySync[] {
  try {
    return readState(storage).pendingSyncs.map((snapshot) => ({
      ...snapshot,
      entries: snapshot.entries.map((entry) => ({ ...entry })),
    }));
  } catch {
    return [];
  }
}

export function getPendingGuestHistoryForCustomer(
  storage: Storage,
  customerId: string,
): PendingGuestHistorySync | null {
  return (
    getPendingGuestHistorySyncs(storage).find((snapshot) => snapshot.targetCustomerId === customerId) ?? null
  );
}

export function recordGuestView(
  storage: Storage,
  productId: string,
  viewedAt = new Date(),
  now = new Date(),
): boolean {
  if (!validId(productId) || !Number.isFinite(viewedAt.getTime())) return false;
  try {
    const state = readState(storage, now);
    state.activeEntries = normalizedEntries(
      [{ productId, lastViewedAt: viewedAt.toISOString() }, ...state.activeEntries],
      now,
    );
    return writeState(storage, state);
  } catch {
    return false;
  }
}

export function removeGuestHistoryItem(storage: Storage, productId: string, now = new Date()): boolean {
  try {
    const state = readState(storage, now);
    state.activeEntries = state.activeEntries.filter((entry) => entry.productId !== productId);
    return writeState(storage, state);
  } catch {
    return false;
  }
}

export function clearGuestHistory(storage: Storage, now = new Date()): boolean {
  try {
    const state = readState(storage, now);
    state.activeEntries = [];
    return writeState(storage, state);
  } catch {
    return false;
  }
}

export function beginGuestHistorySync(
  storage: Storage,
  targetCustomerId: string,
  now = new Date(),
): PendingGuestHistorySync | null {
  if (!validCustomerId(targetCustomerId)) return null;
  try {
    const state = readState(storage, now);
    const existing = state.pendingSyncs.find((snapshot) => snapshot.targetCustomerId === targetCustomerId);
    if (existing) return { ...existing, entries: existing.entries.map((entry) => ({ ...entry })) };
    if (state.activeEntries.length === 0) return null;
    const snapshot: PendingGuestHistorySync = {
      syncAttemptId: createAttemptId(),
      targetCustomerId,
      entries: state.activeEntries.map((entry) => ({ ...entry })),
      createdAt: now.toISOString(),
    };
    state.activeEntries = [];
    state.pendingSyncs.push(snapshot);
    if (!writeState(storage, state)) return null;
    return { ...snapshot, entries: snapshot.entries.map((entry) => ({ ...entry })) };
  } catch {
    return null;
  }
}

export function acknowledgeGuestHistorySync(
  storage: Storage,
  syncAttemptId: string,
  targetCustomerId: string,
): boolean {
  try {
    const state = readState(storage);
    const before = state.pendingSyncs.length;
    state.pendingSyncs = state.pendingSyncs.filter(
      (snapshot) =>
        snapshot.syncAttemptId !== syncAttemptId || snapshot.targetCustomerId !== targetCustomerId,
    );
    if (state.pendingSyncs.length === before) return false;
    return writeState(storage, state);
  } catch {
    return false;
  }
}
