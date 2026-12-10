import { createHmac, timingSafeEqual } from 'node:crypto';

/** VNPAY PAY 2.1.0 form encoding, after sorting the original parameter names. */
function encodeFormComponent(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+');
}

export function canonicalizeVnpayParams(input: Record<string, unknown>): string {
  const fields: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(input)) {
    if (!key.startsWith('vnp_') || key === 'vnp_SecureHash' || key === 'vnp_SecureHashType') continue;
    if (typeof value !== 'string') throw new Error('Tham số VNPAY phải là một chuỗi duy nhất.');
    fields.push([key, value]);
  }
  return fields
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${encodeFormComponent(key)}=${encodeFormComponent(value)}`)
    .join('&');
}

export function signVnpayParams(input: Record<string, unknown>, secret: string): string {
  if (!secret) throw new Error('Thiếu khóa xác thực VNPAY.');
  return createHmac('sha512', secret).update(canonicalizeVnpayParams(input), 'utf8').digest('hex');
}

export function verifyVnpaySignature(input: Record<string, unknown>, secret: string): boolean {
  const supplied = input.vnp_SecureHash;
  if (!secret || typeof supplied !== 'string' || !/^[a-fA-F0-9]{128}$/.test(supplied)) return false;
  try {
    const actual = Buffer.from(signVnpayParams(input, secret), 'hex');
    const expected = Buffer.from(supplied, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** PAY amount is integer VND multiplied by 100 and must fit 12 digits. */
export function encodeVnpayAmount(amountVnd: bigint): string {
  if (typeof amountVnd !== 'bigint' || amountVnd <= 0n || amountVnd * 100n > 999_999_999_999n) {
    throw new Error('Số tiền VNPAY không hợp lệ hoặc vượt giới hạn.');
  }
  return (amountVnd * 100n).toString();
}

export function decodeVnpayAmount(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^[1-9]\d{0,11}$/.test(value)) return null;
  const amount = BigInt(value);
  return amount % 100n === 0n ? amount / 100n : null;
}

/** Provider-local yyyyMMddHHmmss is GMT+7; missing/invalid values are not evidence. */
export function parseVnpayTimestamp(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{14}$/.test(value)) return null;
  const parts = [
    value.slice(0, 4),
    value.slice(4, 6),
    value.slice(6, 8),
    value.slice(8, 10),
    value.slice(10, 12),
    value.slice(12, 14),
  ].map(Number);
  const [year, month, day, hour, minute, second] = parts;
  if (year < 100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59)
    return null;
  const localUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const roundTrip = new Date(localUtc);
  if (
    roundTrip.getUTCFullYear() !== year ||
    roundTrip.getUTCMonth() !== month - 1 ||
    roundTrip.getUTCDate() !== day ||
    roundTrip.getUTCHours() !== hour ||
    roundTrip.getUTCMinutes() !== minute ||
    roundTrip.getUTCSeconds() !== second
  )
    return null;
  return new Date(localUtc - 7 * 60 * 60 * 1_000);
}
