import i18n from '../../i18n';

export interface EditableSpecification {
  label: string;
  value: string;
}

const OBJECT_ID = /^[a-f\d]{24}$/i;

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function linesToValues(text: string, maxItems: number, maxLength: number, label: string): string[] {
  const values: string[] = [];
  const seen = new Set<string>();
  for (const value of splitLines(text)) {
    if (value.length > maxLength)
      throw new Error(i18n.t('catalogAdmin.validation.lineTooLong', { ns: 'admin', label, max: maxLength }));
    if (seen.has(value))
      throw new Error(i18n.t('catalogAdmin.validation.lineDuplicate', { ns: 'admin', label }));
    seen.add(value);
    values.push(value);
    if (values.length > maxItems)
      throw new Error(i18n.t('catalogAdmin.validation.maxLines', { ns: 'admin', label, max: maxItems }));
  }
  return values;
}

export function valuesToLines(values: readonly string[]): string {
  return values.join('\n');
}

export function parseSpecifications(text: string): EditableSpecification[] {
  const rows: EditableSpecification[] = [];
  for (const line of splitLines(text)) {
    const separator = line.indexOf(':');
    if (separator <= 0) throw new Error(i18n.t('catalogAdmin.validation.specFormat', { ns: 'admin' }));
    const label = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!label || !value) throw new Error(i18n.t('catalogAdmin.validation.specRequired', { ns: 'admin' }));
    if (label.length > 120 || value.length > 120)
      throw new Error(i18n.t('catalogAdmin.validation.specLength', { ns: 'admin' }));
    rows.push({ label, value });
    if (rows.length > 20) throw new Error(i18n.t('catalogAdmin.validation.specMax', { ns: 'admin' }));
  }
  return rows;
}

export function specificationsToLines(rows: readonly EditableSpecification[]): string {
  return rows.map((row) => `${row.label}: ${row.value}`).join('\n');
}

export function parseProductReferenceIds(text: string, field: string, selfId = ''): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const line of splitLines(text)) {
    if (!OBJECT_ID.test(line))
      throw new Error(i18n.t('catalogAdmin.validation.refInvalidId', { ns: 'admin', field }));
    const id = line.toLowerCase();
    if (id === selfId.toLowerCase())
      throw new Error(i18n.t('catalogAdmin.validation.refSelf', { ns: 'admin', field }));
    if (seen.has(id)) throw new Error(i18n.t('catalogAdmin.validation.refDuplicate', { ns: 'admin', field }));
    seen.add(id);
    ids.push(id);
    if (ids.length > 8) throw new Error(i18n.t('catalogAdmin.validation.refMax', { ns: 'admin', field }));
  }
  return ids;
}

export function productReferenceIdsToLines(ids: readonly string[]): string {
  return ids.join('\n');
}
