import i18n from '../i18n';

export type FormatLanguage = string | undefined;

export function resolveLocale(language?: FormatLanguage): string {
  const value = language ?? i18n.resolvedLanguage ?? i18n.language ?? 'vi';
  return value.toLowerCase().startsWith('en') ? 'en-US' : 'vi-VN';
}

export function formatNumber(value: number | bigint | string, language?: FormatLanguage): string {
  return new Intl.NumberFormat(resolveLocale(language)).format(
    typeof value === 'string' ? BigInt(value) : value,
  );
}

export function formatVnd(value: number | bigint | string, language?: FormatLanguage): string {
  return `${formatNumber(value, language)} ₫`;
}

export function formatDate(value: string | number | Date, language?: FormatLanguage): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(resolveLocale(language));
}

export function formatDateTime(value: string | number | Date, language?: FormatLanguage): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(resolveLocale(language));
}
