import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Types } from 'mongoose';
import ReturnEvidence from '../models/ReturnEvidence.js';
import { orderInvalid, orderNotFound, orderUnavailable } from './order-errors.js';
import { assertOrderTransactionReady } from './readiness.js';

const MAX_BYTES = 5 * 1024 * 1024;
const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const mimeByFormat = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

async function directory(): Promise<string> {
  const configured = process.env.RETURN_UPLOAD_DIR?.trim();
  if (!configured || !isAbsolute(configured) || (process.platform === 'win32' && /^\\\\/.test(configured))) throw orderUnavailable('Thư mục lưu minh chứng chưa sẵn sàng.');
  try {
    const requested = resolve(configured); const canonical = await realpath(requested); const stat = await lstat(requested);
    const comparable = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;
    const inside = relative(comparable(workspace), comparable(canonical));
    if (!stat.isDirectory() || stat.isSymbolicLink() || comparable(requested) !== comparable(canonical) || inside === '' || (!isAbsolute(inside) && !inside.startsWith(`..${sep}`) && inside !== '..')) throw new Error('invalid directory');
    return canonical;
  } catch { throw orderUnavailable('Thư mục lưu minh chứng chưa sẵn sàng.'); }
}

export async function storeReturnEvidence(customerId: string, bytes: Buffer, mime: string): Promise<{ id: string; contentType: string; sizeBytes: number }> {
  if (!Types.ObjectId.isValid(customerId) || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES || !Object.values(mimeByFormat).includes(mime as typeof mimeByFormat[keyof typeof mimeByFormat])) throw orderInvalid('Ảnh minh chứng không hợp lệ.');
  assertOrderTransactionReady();
  let data: Buffer; let contentType: typeof mimeByFormat[keyof typeof mimeByFormat];
  try {
    const image = sharp(bytes, { failOn: 'error', limitInputPixels: 40_000_000 });
    const metadata = await image.metadata();
    if (metadata.format !== 'jpeg' && metadata.format !== 'png' && metadata.format !== 'webp') throw new Error('unsupported');
    if ((metadata.pages ?? 1) !== 1 || mimeByFormat[metadata.format] !== mime) throw new Error('mismatch');
    contentType = mimeByFormat[metadata.format];
    data = await image.rotate().toFormat(metadata.format).toBuffer();
    if (!data.length || data.length > MAX_BYTES) throw new Error('size');
  } catch { throw orderInvalid('Ảnh phải là JPEG, PNG hoặc WebP hợp lệ, tối đa 5 MiB.'); }
  const dir = await directory(); const storageKey = randomBytes(32).toString('hex'); const path = join(dir, storageKey);
  const evidence = await ReturnEvidence.create({ customerId: new Types.ObjectId(customerId), storageKey, storageState: 'WRITING', contentType, sizeBytes: data.length });
  let created = false;
  try {
    const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
    created = true;
    try { await handle.writeFile(data); } finally { await handle.close(); }
    const ready = await ReturnEvidence.updateOne({ _id: evidence._id, storageState: 'WRITING', requestId: null }, { $set: { storageState: 'READY' } }).exec();
    if (ready.modifiedCount !== 1) throw new Error('Evidence write state changed.');
    return { id: String(evidence._id), contentType, sizeBytes: data.length };
  } catch (error) {
    let fileRemoved = !created;
    if (created) {
      try { await unlink(path); fileRemoved = true; } catch (failure) { if ((failure as NodeJS.ErrnoException).code === 'ENOENT') fileRemoved = true; }
    }
    if (fileRemoved) await ReturnEvidence.deleteOne({ _id: evidence._id, storageState: 'WRITING', requestId: null }).catch(() => undefined);
    throw error;
  }
}

/** Remove unclaimed metadata/files older than 24 hours; never remove attached or non-service files. */
export async function cleanupExpiredReturnEvidence(now = new Date()): Promise<void> {
  if (!Number.isFinite(now.getTime())) throw orderInvalid('Thời điểm dọn minh chứng không hợp lệ.');
  assertOrderTransactionReady();
  const dir = await directory(); const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const stale = await ReturnEvidence.find({ requestId: null, createdAt: { $lt: cutoff } }).select('_id storageKey').limit(100).lean().exec();
  for (const item of stale) {
    const claimed = await ReturnEvidence.findOneAndUpdate({ _id: item._id, requestId: null, createdAt: { $lt: cutoff } }, { $set: { storageState: 'DELETING' } }, { returnDocument: 'after' }).lean().exec();
    if (!claimed) continue;
    try { await unlink(join(dir, claimed.storageKey)); }
    catch (failure) { if ((failure as NodeJS.ErrnoException).code !== 'ENOENT') continue; }
    await ReturnEvidence.deleteOne({ _id: claimed._id, requestId: null, storageState: 'DELETING' }).exec();
  }
}

export async function readReturnEvidence(actorId: string, role: 'CUSTOMER' | 'ADMIN', evidenceId: string): Promise<{ contentType: string; bytes: Buffer }> {
  if (!Types.ObjectId.isValid(actorId) || !/^[a-f\d]{24}$/i.test(evidenceId)) throw orderNotFound();
  const evidence = await ReturnEvidence.findOne({ _id: evidenceId, storageState: 'READY', ...(role === 'CUSTOMER' ? { customerId: actorId } : {}) }).lean().exec();
  if (!evidence) throw orderNotFound();
  const dir = await directory(); const path = join(dir, evidence.storageKey);
  try {
    const entry = await lstat(path); if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('invalid file');
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size !== evidence.sizeBytes || stat.size > MAX_BYTES) throw new Error('invalid file');
      return { contentType: evidence.contentType, bytes: await file.readFile() };
    } finally { await file.close(); }
  } catch { throw orderNotFound(); }
}
