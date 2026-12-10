import User from '../models/User.js';
import { canonicalEmail, displayNameValue, passwordValue } from './account-service.js';
import { AuthError } from './errors.js';
import { hashPassword } from './password.js';

export type BootstrapResult = 'created' | 'already_bootstrapped';

export async function hasInitialAdmin(): Promise<boolean> {
  return (await User.exists({ isInitialAdmin: true })) !== null;
}

export async function bootstrapInitialAdmin(input: {
  email: unknown;
  displayName: unknown;
  password: unknown;
}): Promise<BootstrapResult> {
  if (await hasInitialAdmin()) return 'already_bootstrapped';

  const email = canonicalEmail(input.email);
  const displayName = displayNameValue(input.displayName);
  const password = passwordValue(input.password);
  const passwordHash = await hashPassword(password);

  try {
    await User.create({
      email,
      displayName,
      passwordHash,
      role: 'ADMIN',
      isActive: true,
      isInitialAdmin: true,
      authVersion: 0,
    });
    return 'created';
  } catch (error) {
    if (isInitialAdminDuplicate(error)) return 'already_bootstrapped';
    if (isDuplicateEmail(error)) {
      throw new AuthError(409, 'EMAIL_ALREADY_EXISTS', 'Email này đã được đăng ký.');
    }
    throw error;
  }
}

function isInitialAdminDuplicate(error: unknown): boolean {
  if (!isDuplicateKey(error)) return false;
  if (
    typeof error === 'object' &&
    error !== null &&
    'keyPattern' in error &&
    typeof error.keyPattern === 'object' &&
    error.keyPattern !== null &&
    'isInitialAdmin' in error.keyPattern
  ) {
    return true;
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.includes('uniq_initial_admin')
  );
}

function isDuplicateEmail(error: unknown): boolean {
  if (!isDuplicateKey(error)) return false;
  if (
    typeof error === 'object' &&
    error !== null &&
    'keyPattern' in error &&
    typeof error.keyPattern === 'object' &&
    error.keyPattern !== null &&
    'email' in error.keyPattern
  ) {
    return true;
  }
  return false;
}

function isDuplicateKey(error: unknown): error is { code: number } {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}
