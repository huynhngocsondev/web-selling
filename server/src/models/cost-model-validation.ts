import type { Schema } from 'mongoose';

export const MAX_INT64 = 9_223_372_036_854_775_807n;
export const MIN_INT64 = -9_223_372_036_854_775_808n;

/**
 * Provenance of a numeric (KNOWN) cost. This is deliberately separate from the
 * KNOWN/INCOMPLETE state and from order scope REAL/UNCLASSIFIED. Legacy
 * records without the field are treated as GROUNDED for backward compatibility.
 */
export const COST_SOURCES = ['GROUNDED', 'ESTIMATED'] as const;
export type CostSource = (typeof COST_SOURCES)[number];

export function isCostSource(value: unknown): value is CostSource {
  return value === 'GROUNDED' || value === 'ESTIMATED';
}

/** Importing staged cost models must not implicitly create collections/indexes on dev/prod. */
export function guardCostModelInitialization(schema: Schema): void {
  const guardedTest =
    process.env.NODE_ENV === 'test' &&
    /^webselling_auth_(?:inventory|checkout)_[a-z0-9_-]+_test$/.test(process.env.AUTH_TEST_DATABASE ?? '');
  schema.set('autoCreate', guardedTest);
  schema.set('autoIndex', guardedTest);
}

export function nonnegativeInt64(value: bigint): boolean {
  return typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;
}

export function positiveInt64(value: bigint): boolean {
  return nonnegativeInt64(value) && value > 0n;
}

export function signedInt64(value: bigint): boolean {
  return typeof value === 'bigint' && value >= MIN_INT64 && value <= MAX_INT64;
}

export function evidence(value: string): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}
