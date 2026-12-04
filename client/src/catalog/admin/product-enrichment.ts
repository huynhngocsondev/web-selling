export interface EditableSpecification {
  label: string;
  value: string;
}

const OBJECT_ID = /^[a-f\d]{24}$/i;

function splitLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
}

export function linesToValues(text: string, maxItems: number, maxLength: number, label: string): string[] {
  const values: string[] = [];
  const seen = new Set<string>();
  for (const value of splitLines(text)) {
    if (value.length > maxLength) throw new Error(`${label} mỗi dòng tối đa ${maxLength} ký tự.`);
    if (seen.has(value)) throw new Error(`${label} không được trùng nhau.`);
    seen.add(value);
    values.push(value);
    if (values.length > maxItems) throw new Error(`${label} tối đa ${maxItems} dòng.`);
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
    if (separator <= 0) throw new Error('Mỗi thông số phải có dạng "Tên: Giá trị".');
    const label = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!label || !value) throw new Error('Mỗi thông số phải có cả tên và giá trị.');
    if (label.length > 120 || value.length > 120) throw new Error('Tên và giá trị thông số tối đa 120 ký tự.');
    rows.push({ label, value });
    if (rows.length > 20) throw new Error('Tối đa 20 thông số kỹ thuật.');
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
    if (!OBJECT_ID.test(line)) throw new Error(`${field} chỉ nhận ID sản phẩm hợp lệ (24 ký tự hex).`);
    const id = line.toLowerCase();
    if (id === selfId.toLowerCase()) throw new Error(`${field} không thể chọn chính sản phẩm này.`);
    if (seen.has(id)) throw new Error(`${field} không được trùng nhau.`);
    seen.add(id);
    ids.push(id);
    if (ids.length > 8) throw new Error(`${field} tối đa 8 sản phẩm.`);
  }
  return ids;
}

export function productReferenceIdsToLines(ids: readonly string[]): string {
  return ids.join('\n');
}
