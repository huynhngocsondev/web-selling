import type { CatalogImage } from '../api';

type Swatch =
  | { kind: 'solid'; color: string }
  | { kind: 'image'; image: CatalogImage }
  | { kind: 'empty' };

export function isConfiguredColorHex(value: string | undefined): value is string {
  return value !== undefined && /^#[\da-f]{6}$/i.test(value);
}

export function resolveSwatch(value: string, configuredHex?: string, image?: CatalogImage | null): Swatch {
  if (isConfiguredColorHex(configuredHex)) return { kind: 'solid', color: configuredHex };
  const literal = value.trim();
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(literal)) return { kind: 'solid', color: literal };
  if (image) return { kind: 'image', image };
  return { kind: 'empty' };
}
