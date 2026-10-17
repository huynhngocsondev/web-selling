import argon2 from 'argon2';

export const MAX_PASSWORD_BYTES = 1024;

function assertPasswordInput(password: string): void {
  if (typeof password !== 'string' || password.length === 0) {
    throw new TypeError('Password must be a non-empty string.');
  }

  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new RangeError(`Password must not exceed ${MAX_PASSWORD_BYTES} UTF-8 bytes.`);
  }
}

export async function hashPassword(password: string): Promise<string> {
  assertPasswordInput(password);
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  if (
    typeof hash !== 'string' ||
    typeof password !== 'string' ||
    password.length === 0 ||
    Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES
  ) {
    return false;
  }

  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
