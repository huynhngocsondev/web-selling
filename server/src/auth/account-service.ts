import { randomBytes } from 'node:crypto';
import User, { type UserDocument } from '../models/User.js';
import { AuthError } from './errors.js';
import { hashPassword, MAX_PASSWORD_BYTES, verifyPassword } from './password.js';

const INVALID_CREDENTIALS = new AuthError(
  401,
  'INVALID_CREDENTIALS',
  'Email hoặc mật khẩu không đúng.',
);

interface Credentials {
  email: string;
  password: string;
}

let dummyPasswordHash: Promise<string> | undefined;

function inputObject(value: unknown, allowedKeys: string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng kiểm tra lại thông tin đã nhập.');
  }

  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !allowedKeys.includes(key))) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng kiểm tra lại thông tin đã nhập.');
  }
  return input;
}

export function canonicalEmail(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng nhập email hợp lệ.');
  }

  const email = value.trim().toLowerCase();
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng nhập email hợp lệ.');
  }
  return email;
}

export function passwordValue(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value, 'utf8') > MAX_PASSWORD_BYTES
  ) {
    throw new AuthError(400, 'INVALID_INPUT', 'Mật khẩu không hợp lệ hoặc vượt quá giới hạn cho phép.');
  }
  return value;
}

export function displayNameValue(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng nhập tên hiển thị hợp lệ.');
  }

  const displayName = value.trim();
  if (
    displayName.length < 1 ||
    displayName.length > 100 ||
    /[\u0000-\u001F\u007F]/.test(displayName)
  ) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng nhập tên hiển thị hợp lệ.');
  }
  return displayName;
}

export async function registerCustomer(value: unknown): Promise<UserDocument> {
  const input = inputObject(value, ['email', 'displayName', 'password']);
  const email = canonicalEmail(input.email);
  const displayName = displayNameValue(input.displayName);
  const passwordHash = await hashPassword(passwordValue(input.password));

  return User.create({
    email,
    displayName,
    passwordHash,
    role: 'CUSTOMER',
    isActive: true,
    isInitialAdmin: false,
    authVersion: 0,
  });
}

function getDummyPasswordHash(): Promise<string> {
  dummyPasswordHash ??= hashPassword(randomBytes(32).toString('base64url'));
  return dummyPasswordHash;
}

export async function authenticateCustomer(value: unknown): Promise<UserDocument> {
  const input = inputObject(value, ['email', 'password']);
  const email = canonicalEmail(input.email);
  const password = passwordValue(input.password);
  const user = await User.findOne({ email }).select('+passwordHash +authVersion');

  if (!user) {
    const dummyHash = await getDummyPasswordHash();
    await verifyPassword(dummyHash, password);
    throw INVALID_CREDENTIALS;
  }

  const matches = await verifyPassword(user.passwordHash, password);
  if (!matches || !user.isActive) throw INVALID_CREDENTIALS;
  return user;
}
