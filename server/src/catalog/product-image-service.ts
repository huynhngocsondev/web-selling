import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClientSession } from 'mongoose';
import sharp from 'sharp';
import Product from '../models/Product.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import Variant from '../models/Variant.js';
import { catalogNotFound, catalogUnavailable, invalidCatalogInput } from './errors.js';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const mimeByFormat = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
const localImageUrlPattern = /^\/api\/catalog\/images\/([a-f\d]{24})$/i;

export function productImageAssetId(url: string): string | null {
  return localImageUrlPattern.exec(url)?.[1]?.toLowerCase() ?? null;
}

async function directory(): Promise<string> {
  const configured = process.env.PRODUCT_IMAGE_UPLOAD_DIR?.trim();
  if (!configured || !isAbsolute(configured) || (process.platform === 'win32' && /^\\\\/.test(configured))) {
    throw catalogUnavailable('Thư mục lưu ảnh sản phẩm chưa được cấu hình.');
  }
  try {
    const requested = resolve(configured);
    const canonical = await realpath(requested);
    const stat = await lstat(requested);
    const comparable = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;
    const inside = relative(comparable(workspace), comparable(canonical));
    if (!stat.isDirectory() || stat.isSymbolicLink() || comparable(requested) !== comparable(canonical) ||
      inside === '' || (!isAbsolute(inside) && !inside.startsWith(`..${sep}`) && inside !== '..')) {
      throw new Error('Invalid product image directory.');
    }
    return canonical;
  } catch {
    throw catalogUnavailable('Thư mục lưu ảnh sản phẩm chưa sẵn sàng.');
  }
}

export async function uploadProductImage(bytes: Buffer, mime: string): Promise<{ url: string; contentType: string; sizeBytes: number }> {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES ||
    !Object.values(mimeByFormat).includes(mime as typeof mimeByFormat[keyof typeof mimeByFormat])) {
    throw invalidCatalogInput('Ảnh phải là JPEG, PNG hoặc WebP, tối đa 5 MiB.');
  }
  let data: Buffer;
  let contentType: typeof mimeByFormat[keyof typeof mimeByFormat];
  try {
    const image = sharp(bytes, { failOn: 'error', limitInputPixels: 40_000_000 });
    const metadata = await image.metadata();
    if (!metadata.format || !(metadata.format in mimeByFormat) || (metadata.pages ?? 1) !== 1 ||
      mimeByFormat[metadata.format as keyof typeof mimeByFormat] !== mime) {
      throw new Error('Unsupported or mismatched image format.');
    }
    contentType = mimeByFormat[metadata.format as keyof typeof mimeByFormat];
    data = await image.rotate().toFormat(metadata.format as keyof typeof mimeByFormat).toBuffer();
    if (!data.length || data.length > MAX_BYTES) throw new Error('Image exceeds the size limit.');
  } catch {
    throw invalidCatalogInput('Ảnh không hợp lệ. Chọn JPEG, PNG hoặc WebP có kích thước tối đa 5 MiB.');
  }

  const dir = await directory();
  const storageKey = randomBytes(32).toString('hex');
  const asset = await ProductImageAsset.create({ storageKey, storageState: 'WRITING', contentType, sizeBytes: data.length });
  let created = false;
  try {
    const handle = await open(join(dir, storageKey), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
    created = true;
    try { await handle.writeFile(data); } finally { await handle.close(); }
    const ready = await ProductImageAsset.updateOne({ _id: asset._id, storageState: 'WRITING' }, { $set: { storageState: 'READY' } }).exec();
    if (ready.modifiedCount !== 1) throw new Error('Product image upload state changed.');
    return { url: `/api/catalog/images/${String(asset._id)}`, contentType, sizeBytes: data.length };
  } catch (error) {
    let fileRemoved = !created;
    let cleanupFailed = false;
    if (created) {
      try { await unlink(join(dir, storageKey)); fileRemoved = true; }
      catch (failure) {
        if ((failure as NodeJS.ErrnoException).code === 'ENOENT') fileRemoved = true;
        else cleanupFailed = true;
      }
    }
    if (fileRemoved) await ProductImageAsset.deleteOne({ _id: asset._id, storageState: 'WRITING' }).exec();
    if (cleanupFailed) throw catalogUnavailable('Upload lỗi và chưa dọn được file tạm. Hệ thống sẽ thử dọn lại sau.');
    throw error;
  }
}

export async function readProductImage(id: string): Promise<{ contentType: string; bytes: Buffer }> {
  if (!/^[a-f\d]{24}$/i.test(id)) throw catalogNotFound();
  const asset = await ProductImageAsset.findOne({ _id: id, storageState: 'ATTACHED' })
    .select('storageKey contentType sizeBytes').lean().exec();
  if (!asset) throw catalogNotFound();
  const dir = await directory();
  const path = join(dir, asset.storageKey);
  try {
    const entry = await lstat(path);
    if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('Invalid product image file.');
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size !== asset.sizeBytes || stat.size > MAX_BYTES) throw new Error('Invalid product image size.');
      return { contentType: asset.contentType, bytes: await file.readFile() };
    } finally { await file.close(); }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ELOOP' || code === 'ENOTDIR' ||
      error instanceof Error && error.message.startsWith('Invalid product image')) {
      throw catalogNotFound();
    }
    throw catalogUnavailable('Ảnh sản phẩm hiện chưa sẵn sàng.');
  }
}

export async function attachProductImageAssets(urls: string[], session: ClientSession): Promise<void> {
  const ids = [...new Set(urls.map(productImageAssetId).filter((id): id is string => id !== null))];
  if (!ids.length) return;
  const assets = await ProductImageAsset.find({ _id: { $in: ids }, storageState: { $in: ['READY', 'ATTACHED'] } })
    .select('_id storageState').session(session).lean().exec();
  if (assets.length !== ids.length) throw invalidCatalogInput('Ảnh đã hết hiệu lực. Hãy chọn lại ảnh trước khi lưu sản phẩm.');
  const readyIds = assets.filter((asset) => asset.storageState === 'READY').map((asset) => asset._id);
  if (readyIds.length) {
    const attached = await ProductImageAsset.updateMany(
      { _id: { $in: readyIds }, storageState: 'READY' },
      { $set: { storageState: 'ATTACHED' } },
      { session },
    ).exec();
    if (attached.modifiedCount !== readyIds.length) throw invalidCatalogInput('Ảnh vừa thay đổi. Hãy chọn lại ảnh trước khi lưu sản phẩm.');
  }
}

export async function discardUnattachedProductImage(id: string): Promise<void> {
  if (!/^[a-f\d]{24}$/i.test(id)) throw catalogNotFound();
  const dir = await directory();
  const asset = await ProductImageAsset.findOneAndUpdate(
    { _id: id, storageState: 'READY' },
    { $set: { storageState: 'DELETING' } },
    { returnDocument: 'after' },
  ).select('storageKey').lean().exec();
  if (!asset) {
    if (await ProductImageAsset.exists({ _id: id, storageState: 'ATTACHED' })) {
      throw invalidCatalogInput('Ảnh đã được dùng trong sản phẩm và không thể xóa.');
    }
    throw catalogNotFound();
  }

  const url = `/api/catalog/images/${id.toLowerCase()}`;
  if (await Product.exists({ 'images.url': url }) || await Variant.exists({ 'image.url': url })) {
    await ProductImageAsset.updateOne({ _id: id, storageState: 'DELETING' }, { $set: { storageState: 'ATTACHED' } }).exec();
    throw invalidCatalogInput('Ảnh đang được sản phẩm sử dụng và không thể xóa.');
  }

  try { await unlink(join(dir, asset.storageKey)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw catalogUnavailable('Chưa xóa được ảnh tạm. Hãy thử lại.');
  }
  await ProductImageAsset.deleteOne({ _id: id, storageState: 'DELETING' }).exec();
}

export async function cleanupExpiredProductImages(now = new Date()): Promise<void> {
  if (!Number.isFinite(now.getTime())) throw invalidCatalogInput('Thời điểm dọn ảnh không hợp lệ.');
  const dir = await directory();
  const cutoff = new Date(now.getTime() - MAX_AGE_MS);
  const stale = await ProductImageAsset.find({ storageState: { $in: ['WRITING', 'READY', 'DELETING'] }, createdAt: { $lt: cutoff } })
    .select('_id storageKey').limit(100).lean().exec();

  for (const item of stale) {
    const claimed = await ProductImageAsset.findOneAndUpdate(
      { _id: item._id, storageState: { $in: ['WRITING', 'READY', 'DELETING'] }, createdAt: { $lt: cutoff } },
      { $set: { storageState: 'DELETING' } },
      { returnDocument: 'after' },
    ).select('storageKey').lean().exec();
    if (!claimed) continue;

    const url = `/api/catalog/images/${String(item._id)}`;
    if (await Product.exists({ 'images.url': url }) || await Variant.exists({ 'image.url': url })) {
      await ProductImageAsset.updateOne({ _id: item._id, storageState: 'DELETING' }, { $set: { storageState: 'ATTACHED' } }).exec();
      continue;
    }
    try { await unlink(join(dir, claimed.storageKey)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw catalogUnavailable('Chưa dọn được một số ảnh tạm. Worker sẽ thử lại.');
      }
    }
    await ProductImageAsset.deleteOne({ _id: item._id, storageState: 'DELETING' }).exec();
  }
}
