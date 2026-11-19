import { constants } from 'node:fs';
import { lstat, open, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export async function privateUploadDirectory(environmentKey: string): Promise<string> {
  const configured = process.env[environmentKey]?.trim();
  if (!configured || !isAbsolute(configured) || (process.platform === 'win32' && /^\\\\/.test(configured))) {
    throw new Error('Private upload directory is not configured.');
  }
  const requested = resolve(configured);
  const canonical = await realpath(requested);
  const stat = await lstat(requested);
  const comparable = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;
  const inside = relative(comparable(workspace), comparable(canonical));
  if (!stat.isDirectory() || stat.isSymbolicLink() || comparable(requested) !== comparable(canonical) ||
      inside === '' || (!isAbsolute(inside) && !inside.startsWith(`..${sep}`) && inside !== '..')) {
    throw new Error('Private upload directory is not safe.');
  }
  return canonical;
}

export async function writePrivateImageFile(directory: string, storageKey: string, bytes: Buffer): Promise<void> {
  const path = join(directory, storageKey);
  const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
  try { await handle.writeFile(bytes); }
  catch (error) {
    await handle.close();
    try { await unlink(path); } catch { /* preserve metadata if cleanup cannot be proven */ }
    throw error;
  }
  await handle.close();
}

export async function readPrivateImageFile(directory: string, storageKey: string, expectedSize: number, maxBytes: number): Promise<Buffer> {
  const path = join(directory, storageKey);
  const entry = await lstat(path);
  if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('Private file is not a regular file.');
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== expectedSize || stat.size > maxBytes) throw new Error('Private file metadata mismatch.');
    return await handle.readFile();
  } finally { await handle.close(); }
}

export async function unlinkPrivateImageFile(directory: string, storageKey: string): Promise<void> {
  try { await unlink(join(directory, storageKey)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}
