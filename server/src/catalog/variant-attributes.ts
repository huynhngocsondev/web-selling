import { invalidCatalogInput } from './errors.js';
import { slugifyProductName } from './product-identifiers.js';

export interface NormalizedVariantAttributes {
  attributes: Record<string, string>;
  attributeLabels: Record<string, string>;
  identity: string;
}

export interface VariantAttributeRowInput {
  key?: unknown;
  label?: unknown;
  value?: unknown;
}

const standardLabelByKey: Record<string, string> = {
  color: 'Màu sắc',
  material: 'Chất liệu',
  size: 'Kích thước',
};

const standardKeyByLabel = new Map<string, string>([
  ['mau-sac', 'color'],
  ['chat-lieu', 'material'],
  ['kich-thuoc', 'size'],
]);

function safeSlug(value: string): string {
  try {
    return slugifyProductName(value);
  } catch {
    return '';
  }
}

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value instanceof Map) {
    throw invalidCatalogInput(`${field} không hợp lệ.`);
  }
  return value as Record<string, unknown>;
}

function stableKey(rawKey: string | undefined, normalizedLabel: string): string {
  const supplied = rawKey?.trim();
  const normalizedSupplied = supplied ? safeSlug(supplied) : '';
  const known = standardKeyByLabel.get(normalizedLabel);
  if (known) return known;
  if (normalizedSupplied && standardLabelByKey[normalizedSupplied]) return normalizedSupplied;
  const key = normalizedSupplied || normalizedLabel;
  if (!key || key.length > 100) throw invalidCatalogInput('Tên thuộc tính không tạo được khóa hợp lệ.');
  return key;
}

function labelForLegacyKey(key: string): string {
  const normalized = slugifyProductName(key);
  if (standardLabelByKey[normalized]) return standardLabelByKey[normalized]!;
  return key
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase('vi'));
}

function buildNormalized(
  rows: Array<{ key?: string; label: string; value: string }>,
  strict: boolean,
): NormalizedVariantAttributes {
  const attributes: Record<string, string> = {};
  const attributeLabels: Record<string, string> = {};
  const normalizedNames = new Set<string>();
  const stableKeys = new Set<string>();
  const identityEntries: Array<[string, string]> = [];

  for (const row of rows) {
    const label = row.label.trim();
    const value = row.value.trim();
    if (!label && !value) continue;
    if (!label || !value) {
      if (strict) throw invalidCatalogInput('Nhập cả tên thuộc tính và giá trị, hoặc để trống cả dòng.');
      continue;
    }
    if (label.length > 100 || value.length > 100)
      throw invalidCatalogInput('Tên và giá trị thuộc tính tối đa 100 ký tự.');
    const normalizedName = slugifyProductName(label);
    if (!normalizedName) throw invalidCatalogInput('Tên thuộc tính phải có chữ hoặc số.');
    const key = stableKey(row.key, normalizedName);
    if (strict && normalizedNames.has(normalizedName))
      throw invalidCatalogInput(`Tên thuộc tính “${label}” bị lặp sau khi chuẩn hóa.`);
    if (strict && stableKeys.has(key)) throw invalidCatalogInput(`Khóa thuộc tính “${key}” bị lặp.`);
    normalizedNames.add(normalizedName);
    stableKeys.add(key);
    attributes[key] = value;
    attributeLabels[key] = label;
    identityEntries.push([normalizedName, value]);
  }

  identityEntries.sort(
    ([leftName, leftValue], [rightName, rightValue]) =>
      leftName.localeCompare(rightName, 'vi') || leftValue.localeCompare(rightValue, 'vi'),
  );
  return { attributes, attributeLabels, identity: JSON.stringify(identityEntries) };
}

export function normalizeVariantAttributeRows(value: unknown): NormalizedVariantAttributes {
  if (!Array.isArray(value)) throw invalidCatalogInput('Danh sách thuộc tính không hợp lệ.');
  if (value.length > 20) throw invalidCatalogInput('Biến thể có quá nhiều thuộc tính.');
  const rows = value.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw invalidCatalogInput(`Dòng thuộc tính ${index + 1} không hợp lệ.`);
    const row = raw as VariantAttributeRowInput;
    if (row.label !== undefined && typeof row.label !== 'string')
      throw invalidCatalogInput(`Tên thuộc tính ở dòng ${index + 1} không hợp lệ.`);
    if (row.value !== undefined && typeof row.value !== 'string')
      throw invalidCatalogInput(`Giá trị thuộc tính ở dòng ${index + 1} không hợp lệ.`);
    if (row.key !== undefined && typeof row.key !== 'string')
      throw invalidCatalogInput(`Khóa thuộc tính ở dòng ${index + 1} không hợp lệ.`);
    return {
      ...(typeof row.key === 'string' && row.key.trim() ? { key: row.key } : {}),
      label: typeof row.label === 'string' ? row.label : '',
      value: typeof row.value === 'string' ? row.value : '',
    };
  });
  return buildNormalized(rows, true);
}

export function normalizeVariantAttributeMaps(
  attributesValue: unknown,
  labelsValue?: unknown,
): NormalizedVariantAttributes {
  const attributes = asRecord(attributesValue ?? {}, 'Thuộc tính biến thể');
  const labels = labelsValue === undefined ? {} : asRecord(labelsValue, 'Nhãn thuộc tính');
  if (Object.keys(attributes).length > 20 || Object.keys(labels).length > 20)
    throw invalidCatalogInput('Biến thể có quá nhiều thuộc tính.');
  const rows = Object.entries(attributes).map(([key, value]) => {
    if (typeof value !== 'string') throw invalidCatalogInput(`Giá trị thuộc tính “${key}” không hợp lệ.`);
    const labelValue = labels[key];
    if (labelValue !== undefined && typeof labelValue !== 'string')
      throw invalidCatalogInput(`Nhãn thuộc tính “${key}” không hợp lệ.`);
    return { key, label: typeof labelValue === 'string' ? labelValue : labelForLegacyKey(key), value };
  });
  for (const [key, label] of Object.entries(labels)) {
    if (!Object.hasOwn(attributes, key)) {
      if (typeof label !== 'string') throw invalidCatalogInput(`Nhãn thuộc tính “${key}” không hợp lệ.`);
      rows.push({ key, label, value: '' });
    }
  }
  return buildNormalized(rows, true);
}

export function normalizeStoredVariantAttributes(
  attributesValue: Map<string, string> | Record<string, string> | undefined,
  labelsValue?: Map<string, string> | Record<string, string>,
): NormalizedVariantAttributes {
  const attributes =
    attributesValue instanceof Map ? Object.fromEntries(attributesValue) : (attributesValue ?? {});
  const labels = labelsValue instanceof Map ? Object.fromEntries(labelsValue) : (labelsValue ?? {});
  const rows = Object.entries(attributes).flatMap(([key, value], index) => {
    if (typeof value !== 'string' || !value.trim()) return [];
    const label =
      typeof labels[key] === 'string' && labels[key]!.trim() ? labels[key]! : labelForLegacyKey(key);
    const normalizedName = safeSlug(label) || safeSlug(key) || `legacy-attribute-${index + 1}`;
    return [{ key: safeSlug(key) || normalizedName, label, value: value.trim(), normalizedName }];
  });
  const normalizedAttributes: Record<string, string> = {};
  const normalizedLabels: Record<string, string> = {};
  const identityEntries: Array<[string, string]> = [];
  for (const row of rows) {
    const key = stableKey(row.key, row.normalizedName);
    normalizedAttributes[key] = row.value;
    normalizedLabels[key] = row.label;
    identityEntries.push([row.normalizedName, row.value]);
  }
  identityEntries.sort(
    ([leftName, leftValue], [rightName, rightValue]) =>
      leftName.localeCompare(rightName, 'vi') || leftValue.localeCompare(rightValue, 'vi'),
  );
  return {
    attributes: normalizedAttributes,
    attributeLabels: normalizedLabels,
    identity: JSON.stringify(identityEntries),
  };
}
