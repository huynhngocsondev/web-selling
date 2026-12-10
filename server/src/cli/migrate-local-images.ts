import 'dotenv/config';
import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { normalizeProductImage } from '../catalog/product-image-service.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import { privateUploadDirectory, readPrivateImageFile } from '../uploads/private-image-storage.js';

const MAX_BYTES = 5 * 1024 * 1024;
const legacyCollections = [
  ['productimageassets', 'PRODUCT_IMAGE_UPLOAD_DIR'],
  ['returnevidences', 'RETURN_UPLOAD_DIR'],
  ['refundevidences', 'REFUND_EVIDENCE_UPLOAD_DIR'],
] as const;
type ImageRef = { url: string; altText?: string };
type LegacyImage = {
  _id: Types.ObjectId;
  storageKey: string;
  storageState: string;
  sizeBytes: number;
  imageBytes?: mongoose.mongo.Binary;
};

async function readCatalogSource(source: string) {
  const url = new URL(source);
  if (
    url.origin !== 'https://nhaxinh.com' ||
    url.username ||
    url.password ||
    !url.pathname.startsWith('/wp-content/uploads/')
  ) {
    throw new Error('Ảnh catalog nằm ngoài nguồn migration Nhà Xinh đã xác nhận.');
  }
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body)
    throw new Error(`Không tải được ảnh catalog (${response.status}): ${url.pathname}`);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new Error(`Ảnh catalog vượt 5 MiB: ${url.pathname}`);
    chunks.push(Buffer.from(chunk));
  }
  return normalizeProductImage(
    Buffer.concat(chunks, size),
    response.headers.get('content-type')?.split(';')[0] ?? '',
  );
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args[0] === '--apply';
  if (args.length > 1 || (args.length && !apply) || process.env.NODE_ENV !== 'development') {
    throw new Error('Dùng NODE_ENV=development và tùy chọn --apply sau khi backup furniture_dev.');
  }
  await mongoose.connect('mongodb://127.0.0.1:27017/furniture_dev?replicaSet=rs0', {
    serverSelectionTimeoutMS: 5000,
  });
  const db = mongoose.connection.db!;
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) throw new Error('Cần MongoDB local rs0 primary.');
  const legacy: Array<{
    collection: ReturnType<typeof db.collection<LegacyImage>>;
    record: LegacyImage;
    bytes: Buffer;
  }> = [];
  for (const [name, environmentKey] of legacyCollections) {
    const collection = db.collection<LegacyImage>(name);
    const records = await collection.find({ imageBytes: { $exists: false } }).toArray();
    if (!records.length) continue;
    const directory = await privateUploadDirectory(environmentKey);
    for (const record of records) {
      if (!/^[a-f0-9]{64}$/.test(record.storageKey) || !['READY', 'ATTACHED'].includes(record.storageState)) {
        throw new Error(`Ảnh cũ chưa ở trạng thái có thể chuyển: ${name}/${record._id}.`);
      }
      const bytes = await readPrivateImageFile(directory, record.storageKey, record.sizeBytes, MAX_BYTES);
      legacy.push({ collection, record, bytes });
    }
  }

  const products = db.collection<{ _id: Types.ObjectId; images: ImageRef[] }>('products');
  const variants = db.collection<{ _id: Types.ObjectId; image: ImageRef }>('variants');
  const productRows = await products
    .find({ 'images.url': /^https?:\/\//i }, { projection: { images: 1 } })
    .toArray();
  const variantRows = await variants
    .find({ 'image.url': /^https?:\/\//i }, { projection: { image: 1 } })
    .toArray();
  const sources = [
    ...new Set([
      ...productRows.flatMap((row) =>
        row.images.map((image) => image.url).filter((url) => /^https?:\/\//i.test(url)),
      ),
      ...variantRows.map((row) => row.image.url),
    ]),
  ];
  const imports = new Map<string, Awaited<ReturnType<typeof readCatalogSource>> & { id: Types.ObjectId }>();
  for (const source of sources)
    imports.set(source, { ...(await readCatalogSource(source)), id: new Types.ObjectId() });

  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      diskImages: legacy.length,
      sourceImages: imports.size,
      products: productRows.length,
      variants: variantRows.length,
    }),
  );
  if (!apply || (!legacy.length && !imports.size)) return;

  function replace(ref: ImageRef): ImageRef {
    const imported = imports.get(ref.url);
    return imported ? { ...ref, url: `/api/catalog/images/${String(imported.id)}` } : ref;
  }

  await mongoose.connection.transaction(async (session) => {
    for (const { collection, record, bytes } of legacy) {
      const saved = await collection.updateOne(
        {
          _id: record._id,
          storageKey: record.storageKey,
          storageState: record.storageState,
          imageBytes: { $exists: false },
        },
        { $set: { imageBytes: new mongoose.mongo.Binary(bytes) } },
        { session },
      );
      if (saved.modifiedCount !== 1) throw new Error('Ảnh cũ đã thay đổi; hãy chạy lại migration.');
    }
    for (const { id, data, contentType } of imports.values()) {
      await ProductImageAsset.create(
        [
          {
            _id: id,
            storageKey: randomBytes(32).toString('hex'),
            storageState: 'ATTACHED',
            contentType,
            sizeBytes: data.length,
            imageBytes: data,
          },
        ],
        { session },
      );
    }
    for (const { _id, images } of productRows) {
      const saved = await products.updateOne(
        { _id, images },
        { $set: { images: images.map(replace) } },
        { session },
      );
      if (saved.modifiedCount !== 1) throw new Error('Ảnh sản phẩm đã thay đổi; hãy chạy lại migration.');
    }
    for (const { _id, image } of variantRows) {
      const saved = await variants.updateOne(
        { _id, image },
        { $set: { image: replace(image) } },
        { session },
      );
      if (saved.modifiedCount !== 1) throw new Error('Ảnh biến thể đã thay đổi; hãy chạy lại migration.');
    }
  });

  const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const records = [
    ...legacy.map(({ collection, record, bytes }) => ({ collection, id: record._id, bytes })),
    ...[...imports.values()].map(({ id, data }) => ({
      collection: db.collection<LegacyImage>('productimageassets'),
      id,
      bytes: data,
    })),
  ];
  for (const { collection, id, bytes } of records) {
    const saved = await collection.findOne({ _id: id }, { projection: { imageBytes: 1 } });
    if (!saved?.imageBytes || hash(saved.imageBytes.value()) !== hash(bytes))
      throw new Error(`Readback ảnh không khớp: ${collection.collectionName}/${id}`);
  }
  console.log(`Readback SHA-256: ${records.length}/${records.length}.`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Migration ảnh thất bại.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
