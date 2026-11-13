export const RECENT_HISTORY_LIMIT = 20;
export const RECENT_HISTORY_TTL_MS = 30 * 24 * 60 * 60 * 1_000;

export interface RecentHistoryInput {
  productId: string;
  lastViewedAt: Date | string;
}

export interface RecentHistoryEntry {
  productId: string;
  lastViewedAt: Date;
}

function parseTimestamp(value: Date | string): number | null {
  const milliseconds = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

/**
 * Validate, clamp, deduplicate, expire, order and cap recent-history metadata.
 * The first occurrence is the stable tie-breaker when timestamps are equal.
 */
export function normalizeRecentEntries(
  entries: readonly RecentHistoryInput[],
  now: Date = new Date(),
): RecentHistoryEntry[] {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs) || !Array.isArray(entries)) return [];

  const newestByProduct = new Map<string, { timestamp: number; order: number }>();
  for (const [order, entry] of entries.entries()) {
    if (!entry || typeof entry.productId !== 'string' || !/^[a-f\d]{24}$/i.test(entry.productId)) continue;
    const parsed = parseTimestamp(entry.lastViewedAt);
    if (parsed === null) continue;
    const timestamp = Math.min(parsed, nowMs);
    if (timestamp < nowMs - RECENT_HISTORY_TTL_MS) continue;

    const productId = entry.productId.toLowerCase();
    const existing = newestByProduct.get(productId);
    if (!existing || timestamp > existing.timestamp) newestByProduct.set(productId, { timestamp, order });
  }

  return [...newestByProduct.entries()]
    .sort((left, right) => right[1].timestamp - left[1].timestamp || left[1].order - right[1].order)
    .slice(0, RECENT_HISTORY_LIMIT)
    .map(([productId, item]) => ({ productId, lastViewedAt: new Date(item.timestamp) }));
}
