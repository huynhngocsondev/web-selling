import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { Types } from 'mongoose';
import ReturnEvidence from '../models/ReturnEvidence.js';
import { orderInvalid, orderNotFound, orderUnavailable } from './order-errors.js';
import { assertOrderTransactionReady } from './readiness.js';
import { privateUploadDirectory, readPrivateImageFile, unlinkPrivateImageFile, writePrivateImageFile } from '../uploads/private-image-storage.js';

const MAX_BYTES = 5 * 1024 * 1024;
const mimeByFormat = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

async function directory(): Promise<string> {
  try { return await privateUploadDirectory('RETURN_UPLOAD_DIR'); }
  catch { throw orderUnavailable('Thư mục lưu minh chứng chưa sẵn sàng.'); }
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
  const dir = await directory(); const storageKey = randomBytes(32).toString('hex');
  const evidence = await ReturnEvidence.create({ customerId: new Types.ObjectId(customerId), storageKey, storageState: 'WRITING', contentType, sizeBytes: data.length });
  let created = false;
  try {
    await writePrivateImageFile(dir, storageKey, data);
    created = true;
    const ready = await ReturnEvidence.updateOne({ _id: evidence._id, storageState: 'WRITING', requestId: null }, { $set: { storageState: 'READY' } }).exec();
    if (ready.modifiedCount !== 1) throw new Error('Evidence write state changed.');
    return { id: String(evidence._id), contentType, sizeBytes: data.length };
  } catch (error) {
    let fileRemoved = !created;
    if (created) {
      try { await unlinkPrivateImageFile(dir, storageKey); fileRemoved = true; } catch { /* keep WRITING metadata for a safe retry */ }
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
    try { await unlinkPrivateImageFile(dir, claimed.storageKey); }
    catch { continue; }
    await ReturnEvidence.deleteOne({ _id: claimed._id, requestId: null, storageState: 'DELETING' }).exec();
  }
}

export async function readReturnEvidence(actorId: string, role: 'CUSTOMER' | 'ADMIN', evidenceId: string): Promise<{ contentType: string; bytes: Buffer }> {
  if (!Types.ObjectId.isValid(actorId) || !/^[a-f\d]{24}$/i.test(evidenceId)) throw orderNotFound();
  const evidence = await ReturnEvidence.findOne({ _id: evidenceId, storageState: 'READY', ...(role === 'CUSTOMER' ? { customerId: actorId } : {}) }).lean().exec();
  if (!evidence) throw orderNotFound();
  const dir = await directory();
  try { return { contentType: evidence.contentType, bytes: await readPrivateImageFile(dir, evidence.storageKey, evidence.sizeBytes, MAX_BYTES) }; }
  catch { throw orderNotFound(); }
}
