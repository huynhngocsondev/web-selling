const secret = process.env.SESSION_SECRET?.trim();
const encryptionKey = process.env.SESSION_STORE_ENCRYPTION_KEY?.trim();
if (
  !secret ||
  !encryptionKey ||
  Buffer.byteLength(secret, 'utf8') < 32 ||
  Buffer.byteLength(encryptionKey, 'utf8') < 32 ||
  secret === encryptionKey
) {
  throw new Error('Set two distinct session secrets of at least 32 bytes in server/.env.docker.');
}

await import('../server/dist/index.js');
