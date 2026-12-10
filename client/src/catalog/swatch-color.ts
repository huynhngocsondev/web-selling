import palette from './color-palette.json';
import type { CatalogImage } from '../api';
import { stableVariantAttributeKey } from './variant-attributes';

type Swatch =
  | { kind: 'solid'; color: string }
  | { kind: 'image'; image: CatalogImage }
  | { kind: 'stripes'; colors: string[] }
  | { kind: 'empty' };

export function isConfiguredColorHex(value: string | undefined): value is string {
  return value !== undefined && /^#[\da-f]{6}$/i.test(value);
}

function legacyColor(value: string): string | undefined {
  const literal = value.trim();
  if (literal.startsWith('#')) {
    return /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(literal) ? literal : undefined;
  }
  const key = stableVariantAttributeKey(literal).replace(/^mau-/, '');
  // The only name-to-color table is for legacy display, not SKU selection.
  if (Object.hasOwn(palette, key)) return palette[key as keyof typeof palette];
  // Catalog samples must be concrete colors, not values inherited from the card.
  if (/^(?:inherit|initial|unset|revert(?:-layer)?|currentcolor)$/i.test(literal)) return undefined;
  const cssLiteral = /^[a-z]+$/i.test(literal) || /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]+\)$/i.test(literal);
  return cssLiteral && typeof CSS !== 'undefined' && CSS.supports('color', literal) ? literal : undefined;
}

export function resolveSwatch(value: string, configuredHex?: string, image?: CatalogImage | null): Swatch {
  if (isConfiguredColorHex(configuredHex)) return { kind: 'solid', color: configuredHex };
  const color = legacyColor(value);
  if (color) return { kind: 'solid', color };
  if (image) return { kind: 'image', image };

  const parts = value.split(/\s*[+/&]\s*/);
  if (parts.length > 1) {
    const colors = parts.map(legacyColor);
    if (colors.every((part): part is string => part !== undefined)) return { kind: 'stripes', colors };
  }
  return { kind: 'empty' };
}
