import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import ProductReview from '../models/ProductReview.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import {
  getPublicProductReviewSummary,
  listPublicProductReviews,
  moderateReview,
} from '../reviews/review-service.js';
import { buildLocalOrderReviewPlan, localOrderReviewPlanHash } from './local-order-review-plan.js';

dotenv.config({ path: join(resolve(fileURLToPath(new URL('../../..', import.meta.url))), 'server', '.env') });
const mode = process.argv[2] ?? '--dry-run';
if (!['--dry-run', '--apply', '--moderate', '--verify'].includes(mode) || process.argv.length > 3) {
  throw new Error('Usage: --dry-run | --apply | --moderate | --verify');
}
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Local development only.');
const target = new URL(uri);
if (
  target.protocol !== 'mongodb:' ||
  !['localhost', '127.0.0.1'].includes(target.hostname) ||
  target.port !== '27017' ||
  target.pathname !== '/furniture_dev' ||
  target.searchParams.get('replicaSet') !== 'rs0' ||
  target.username ||
  target.password ||
  target.searchParams.has('authSource')
)
  throw new Error('Only unauthenticated loopback rs0/furniture_dev allowed.');

async function verifyBackup() {
  const file = process.env.LOCAL_REVIEW_BACKUP_FILE;
  const expected = process.env.LOCAL_REVIEW_BACKUP_SHA256;
  if (!file || !expected || !/^[a-f0-9]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('Full DB backup file and SHA-256 required.');
  }
  const canonical = await realpath(file);
  const folder = await realpath(join(process.env.LOCALAPPDATA, 'Webselling', 'Backups'));
  if (
    !canonical.toLowerCase().startsWith(`${folder.toLowerCase()}${sep}`) ||
    !basename(canonical).endsWith('.archive.gz') ||
    (await stat(canonical)).size < 1024
  )
    throw new Error('Backup must be outside Git.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(canonical)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw new Error('Backup checksum mismatch.');
}

const titles = [
  'Kiểu dáng gọn gàng',
  'Phối màu dễ nhìn',
  'Đường nét rõ ràng',
  'Bố cục hài hòa',
  'Muốn xem thêm góc ảnh',
  'Hợp tông trung tính',
];
const ratings = [5, 4, 5, 4, 3, 5];
function reviewContent(name: string, option: string, ordinal: number): string {
  const texts = [
    `Tôi thích kiểu dáng của ${name}. Nhìn trên ảnh sản phẩm, bố cục tổng thể gọn và màu sắc đủ dịu để phối cùng các món nội thất khác.`,
    `Lựa chọn ${option.toLowerCase()} của ${name} tạo cảm giác cân bằng khi đặt cạnh những gam màu sáng. Chi tiết thiết kế không quá rối mắt.`,
    `Điểm tôi chú ý ở ${name} là các đường nét khá rõ ràng. Mẫu này có vẻ hợp với không gian cần một món nội thất có hình khối đơn giản.`,
    `Tổng thể ${name} nhìn hài hòa trong bộ ảnh. Phần phối màu ${option.toLowerCase()} đem lại một cách lựa chọn khác mà không quá nổi bật.`,
    `Tôi muốn xem thêm ảnh ở các góc khác của ${name} trước khi quyết định. Dù vậy, bố cục hiện tại khá gọn và dễ hình dung vị trí đặt.`,
    `Khi xem ${name}, tôi thích cách những mảng màu và đường nét được sắp xếp. Đây là một lựa chọn đáng cân nhắc cho phòng có tông trung tính.`,
  ];
  return texts[ordinal - 1]!;
}

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db!;
  if (db.databaseName !== 'furniture_dev') throw new Error('Wrong database.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) throw new Error('Local PRIMARY required.');
  if (
    mongoose.connection.name !== 'furniture_dev' ||
    !['localhost', '127.0.0.1'].includes(mongoose.connection.host) ||
    mongoose.connection.port !== 27017
  ) {
    throw new Error('Review visibility gate cannot read this connection.');
  }
  const [products, variants, users, orders, payments, reviewsCount, reservations, balances] =
    await Promise.all([
      Product.find().select('_id productCode name images').lean().exec(),
      Variant.find().select('_id productId sku priceVnd').lean().exec(),
      User.find().select('_id displayName role isActive').lean().exec(),
      Order.find().select('_id idempotencyKey customerId status items').lean().exec(),
      Payment.find().select('orderId method status verifiedReceivedAmountVnd').lean().exec(),
      ProductReview.countDocuments(),
      InventoryReservation.countDocuments({ status: 'ALLOCATED' }),
      InventoryBalance.find().select('onHand reserved').lean().exec(),
    ]);
  const customers = users.filter((user) => user.role === 'CUSTOMER' && user.isActive);
  const admin = users.find((user) => user.role === 'ADMIN' && user.isActive);
  if (
    products.length !== 100 ||
    variants.length !== 234 ||
    customers.length !== 5 ||
    users.length !== 8 ||
    !admin ||
    orders.length !== 100 ||
    payments.length !== 100 ||
    reservations !== 600 ||
    balances.length !== 234 ||
    balances.reduce((sum, item) => sum + Number(item.onHand), 0) !== 1483 ||
    balances.reduce((sum, item) => sum + Number(item.reserved), 0) !== 600 ||
    orders.some((order) => order.status !== 'CONFIRMED' || order.items.length !== 6) ||
    payments.some(
      (payment) =>
        payment.method !== 'COD' ||
        payment.status !== 'UNPAID' ||
        payment.verifiedReceivedAmountVnd.toString() !== '0',
    )
  )
    throw new Error('Order/payment/stock baseline changed; no review writes.');
  const byProduct = new Map(
    products.map((product) => [
      String(product._id),
      {
        id: String(product._id),
        code: product.productCode,
        variants: [] as Array<{ id: string; sku: string; priceVnd: string }>,
      },
    ]),
  );
  for (const variant of variants) {
    const product = byProduct.get(String(variant.productId));
    if (!product) throw new Error(`Orphan SKU ${variant.sku}.`);
    product.variants.push({
      id: String(variant._id),
      sku: variant.sku,
      priceVnd: variant.priceVnd.toString(),
    });
  }
  const plan = buildLocalOrderReviewPlan(
    [...byProduct.values()],
    customers.map((user) => String(user._id)),
  );
  const planSha256 = localOrderReviewPlanHash(plan);
  const orderByKey = new Map(orders.map((order) => [order.idempotencyKey, order]));
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const assets = new Set<string>();
  const documents = plan.flatMap((entry, index) => {
    const order = orderByKey.get(`local-order-presentation-20261212-${String(index + 1).padStart(3, '0')}`);
    if (!order || String(order.customerId) !== entry.customerId)
      throw new Error(`Order mismatch at ${index}.`);
    return entry.lines.map((line) => {
      const item = order.items.find((value) => String(value.variantId) === line.variantId);
      const product = productById.get(line.productId);
      if (!item || !product || item.quantity.toString() !== '1') {
        throw new Error(`Order line missing for ${line.sku}.`);
      }
      const option = Object.values((item.attributes as Record<string, string>) ?? {})[0] || 'Tông trung tính';
      const content = reviewContent(product.name, option, line.reviewOrdinal);
      const image = line.reviewOrdinal === 1 ? product.images?.[0]?.url : null;
      const imageId = image && /^\/api\/catalog\/images\/([a-f0-9]{24})$/i.exec(image)?.[1];
      if (line.reviewOrdinal === 1 && !imageId)
        throw new Error(`No internal product photo for ${product.productCode}.`);
      if (imageId) assets.add(imageId);
      const idempotencyKey = `local-review-presentation-20261212-${line.productCode}-${line.reviewOrdinal}`;
      return {
        _id: new mongoose.Types.ObjectId(),
        productId: product._id,
        variantId: new mongoose.Types.ObjectId(line.variantId),
        orderId: order._id,
        orderItemId: item._id,
        reviewSlot: 1,
        customerId: order.customerId,
        origin: 'LOCAL_PRESENTATION' as const,
        rating: ratings[line.reviewOrdinal - 1]!,
        title: titles[line.reviewOrdinal - 1]!,
        content,
        reviewerLabel: 'Ý kiến về thiết kế',
        status: 'PENDING' as const,
        version: 0,
        idempotencyKey,
        requestFingerprint: createHash('sha256')
          .update(JSON.stringify({ idempotencyKey, content }))
          .digest('hex'),
        variantAttributes: item.attributes,
        imageAssetIds: imageId ? [new mongoose.Types.ObjectId(imageId)] : [],
        submittedAt: new Date(),
      };
    });
  });
  if (
    documents.length !== 600 ||
    assets.size !== 100 ||
    new Set(documents.map((doc) => doc.idempotencyKey)).size !== 600
  ) {
    throw new Error('Unexpected review/asset allocation.');
  }
  const attached = await ProductImageAsset.countDocuments({
    _id: { $in: [...assets].map((id) => new mongoose.Types.ObjectId(id)) },
    storageState: 'ATTACHED',
  });
  if (attached !== 100) throw new Error('One or more product photos are unavailable.');
  await Promise.all(documents.map((document) => new ProductReview(document).validate()));
  console.log(
    JSON.stringify({
      mode,
      target: 'furniture_dev only',
      reviewsPlanned: documents.length,
      productsWithOneCatalogPhoto: assets.size,
      catalogGallerySizes: Object.fromEntries(
        [...new Set(products.map((product) => product.images?.length ?? 0))]
          .sort((a, b) => a - b)
          .map((size) => [size, products.filter((product) => (product.images?.length ?? 0) === size).length]),
      ),
      attachedAssets: attached,
      existingReviews: reviewsCount,
      planSha256,
      note: 'All photos are pre-existing catalog photos, not customer-uploaded evidence.',
    }),
  );
  if (mode === '--dry-run') {
    if (reviewsCount) throw new Error('Reviews already present; dry-run is for the empty baseline.');
    return;
  }
  if (mode === '--verify') {
    if (reviewsCount !== 600) throw new Error('Expected exactly 600 reviews.');
    const stored = await ProductReview.find()
      .select(
        'productId orderId orderItemId variantId origin reviewerLabel status idempotencyKey imageAssetIds',
      )
      .lean()
      .exec();
    const expected = new Map(documents.map((document) => [document.idempotencyKey, document]));
    const countByProduct = new Map<string, number>();
    let photoCount = 0;
    for (const review of stored) {
      const planned = expected.get(review.idempotencyKey);
      if (
        !planned ||
        review.origin !== 'LOCAL_PRESENTATION' ||
        review.reviewerLabel !== 'Ý kiến về thiết kế' ||
        review.status !== 'APPROVED' ||
        String(review.productId) !== String(planned.productId) ||
        String(review.variantId) !== String(planned.variantId) ||
        String(review.orderId) !== String(planned.orderId) ||
        String(review.orderItemId) !== String(planned.orderItemId) ||
        review.imageAssetIds.length !== planned.imageAssetIds.length ||
        review.imageAssetIds.some(
          (imageId, index) => String(imageId) !== String(planned.imageAssetIds[index]),
        )
      )
        throw new Error(`Review readback mismatch at ${review.idempotencyKey}.`);
      const key = String(review.productId);
      countByProduct.set(key, (countByProduct.get(key) ?? 0) + 1);
      photoCount += review.imageAssetIds.length;
    }
    if (
      countByProduct.size !== 100 ||
      [...countByProduct.values()].some((count) => count !== 6) ||
      photoCount !== 100
    )
      throw new Error('Product/photo distribution mismatch.');
    const firstId = new mongoose.Types.ObjectId(plan[0]!.lines[0]!.productId);
    const [summary, page] = await Promise.all([
      getPublicProductReviewSummary(firstId),
      listPublicProductReviews(firstId, { page: '1', limit: '10' }),
    ]);
    if (
      summary.count !== 6 ||
      summary.reviewsWithImages !== 1 ||
      page.totalItems !== 6 ||
      page.items.some((review) => review.reviewerLabel !== 'Ý kiến về thiết kế')
    )
      throw new Error('Local public visibility readback failed.');
    console.log(
      JSON.stringify({
        complete: true,
        approved: stored.length,
        products: countByProduct.size,
        reviewsPerProduct: 6,
        photosFromCatalog: photoCount,
        unpaidPayments: payments.length,
        allocatedReservations: reservations,
        onHand: 1483,
        reserved: 600,
        publicSample: summary.count,
      }),
    );
    return;
  }
  if (process.env.APPLY_LOCAL_REVIEWS_600 !== 'YES' || process.env.LOCAL_REVIEW_PLAN_SHA256 !== planSha256) {
    throw new Error('Explicit apply confirmation and matching plan SHA-256 required.');
  }
  await verifyBackup();
  await ProductReview.init();
  if (mode === '--apply') {
    if (reviewsCount) throw new Error('Reviews already exist; inspect before applying again.');
    // Each batch is transactional. If a later batch fails, inspect committed batches; no blind replay.
    for (let offset = 0; offset < documents.length; offset += 100) {
      await mongoose.connection.transaction(async (session) => {
        if ((await ProductReview.countDocuments().session(session)) !== offset) {
          throw new Error(`Concurrent review write at ${offset}.`);
        }
        await ProductReview.create(documents.slice(offset, offset + 100), { session, ordered: true });
      });
      console.log(JSON.stringify({ pendingInserted: offset + 100 }));
    }
  } else {
    if (reviewsCount !== 600) throw new Error('Exactly 600 pending/approved reviews required to moderate.');
    const stored = await ProductReview.find()
      .select('_id idempotencyKey origin reviewerLabel status version')
      .lean()
      .exec();
    const expectedKeys = new Set(documents.map((doc) => doc.idempotencyKey));
    if (
      stored.some(
        (review) =>
          review.origin !== 'LOCAL_PRESENTATION' ||
          review.reviewerLabel !== 'Ý kiến về thiết kế' ||
          !expectedKeys.has(review.idempotencyKey) ||
          !['PENDING', 'APPROVED'].includes(review.status),
      )
    )
      throw new Error('Unexpected review record; refusing to moderate.');
    for (const [index, review] of stored.entries()) {
      if (review.status === 'APPROVED') continue;
      const result = await moderateReview(String(admin._id), String(review._id), {
        decision: 'APPROVE',
        expectedVersion: review.version,
        idempotencyKey: `${review.idempotencyKey}-approve`,
      });
      if (result.status !== 'APPROVED') throw new Error(`Moderation failed for ${review.idempotencyKey}.`);
      if ((index + 1) % 50 === 0) console.log(JSON.stringify({ reviewedThrough: index + 1 }));
    }
    const approved = await ProductReview.countDocuments({ origin: 'LOCAL_PRESENTATION', status: 'APPROVED' });
    if (approved !== 600) throw new Error('Moderation incomplete; investigate, do not blindly retry.');
    console.log(JSON.stringify({ complete: true, approved, images: assets.size, noActualSettlement: true }));
  }
}
main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
