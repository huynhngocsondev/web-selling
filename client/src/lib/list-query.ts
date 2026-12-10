import { useSearchParams } from 'react-router';

export type SearchParamsSetter = ReturnType<typeof useSearchParams>[1];
export type ListQueryPatch = Record<string, string | number | boolean | null | undefined>;

export const ADMIN_PAGE_SIZE_OPTIONS = [10, 20, 50];

export function readAdminPageSize(value: string | null, fallback = 10): number {
  const parsed = value === null ? fallback : Number(value);
  return ADMIN_PAGE_SIZE_OPTIONS.includes(parsed) ? parsed : fallback;
}

export function readPositivePage(value: string | null): number {
  if (!value || !/^[1-9]\d*$/.test(value)) return 1;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= 1_000_000 ? parsed : 1;
}

export function patchListQuery(
  setSearchParams: SearchParamsSetter,
  patch: ListQueryPatch,
  pageKey: string | null = 'page',
): void {
  setSearchParams(
    (current) => {
      const next = new URLSearchParams(current);
      for (const [key, rawValue] of Object.entries(patch)) {
        if (rawValue === undefined || rawValue === null || rawValue === '') next.delete(key);
        else next.set(key, String(rawValue));
      }
      if (pageKey && !Object.hasOwn(patch, pageKey)) next.delete(pageKey);
      return next;
    },
    { replace: true },
  );
}

export function clearListQueryKeys(
  setSearchParams: SearchParamsSetter,
  keys: string[],
  pageKeys: string[] = ['page'],
): void {
  setSearchParams(
    (current) => {
      const next = new URLSearchParams(current);
      for (const key of [...keys, ...pageKeys]) next.delete(key);
      return next;
    },
    { replace: true },
  );
}
