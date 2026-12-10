const accentGroups: Record<string, string> = {
  a: 'aáàảãạăắằẳẵặâấầẩẫậ',
  e: 'eéèẻẽẹêếềểễệ',
  i: 'iíìỉĩị',
  o: 'oóòỏõọôốồổỗộơớờởỡợ',
  u: 'uúùủũụưứừữửữự',
  y: 'yýỳỷỹỵ',
  d: 'dđ',
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function foldVietnameseSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

export function diacriticInsensitiveRegex(value: string): RegExp {
  const folded = foldVietnameseSearch(value);
  const pattern = Array.from(folded)
    .map((character) => {
      const group = accentGroups[character];
      return group ? `[${group}][\u0300-\u036f]*` : escapeRegex(character);
    })
    .join('');
  return new RegExp(pattern, 'i');
}

export function clampPage(requestedPage: number, totalItems: number, pageSize: number): number {
  const totalPages = Math.ceil(totalItems / pageSize);
  return totalPages === 0 ? 1 : Math.min(requestedPage, totalPages);
}

export interface DateRange {
  $gte?: Date;
  $lt?: Date;
}

export function parseDateRange(
  fromValue: unknown,
  toValue: unknown,
  invalid: (message: string) => Error,
): DateRange | undefined {
  const readDate = (value: unknown, label: string): Date | undefined => {
    if (value === undefined || value === '') return undefined;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw invalid(`${label} không hợp lệ.`);
    const date = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
      throw invalid(`${label} không hợp lệ.`);
    return date;
  };

  const from = readDate(fromValue, 'Ngày bắt đầu');
  const to = readDate(toValue, 'Ngày kết thúc');
  if (from && to && from > to) throw invalid('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
  if (!from && !to) return undefined;
  const range: DateRange = {};
  if (from) range.$gte = from;
  if (to) {
    const exclusiveEnd = new Date(to);
    exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
    range.$lt = exclusiveEnd;
  }
  return range;
}
