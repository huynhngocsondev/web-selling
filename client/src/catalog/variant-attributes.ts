import i18n from '../i18n';
import { resolveLocale } from '../lib/format';

export function stableVariantAttributeKey(label: string): string {
  const normalized = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const known: Record<string, string> = { 'mau-sac': 'color', 'chat-lieu': 'material', 'kich-thuoc': 'size' };
  return known[normalized] ?? normalized;
}

export function variantAttributeLabel(
  key: string,
  labels: Record<string, string> = {},
  language?: string,
): string {
  const explicit = labels[key]?.trim();
  if (explicit) return explicit;
  const standard = key.toLowerCase();
  if (standard === 'color' || standard === 'material' || standard === 'size') {
    return i18n.t(`catalog:attribute.${standard}`, { lng: language });
  }
  return key
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase(resolveLocale(language)));
}

export function formatVariantAttributes(
  attributes: Record<string, string>,
  labels: Record<string, string> = {},
  language?: string,
): string {
  return Object.entries(attributes)
    .map(([key, value]) => `${variantAttributeLabel(key, labels, language)}: ${value}`)
    .join(' · ');
}
