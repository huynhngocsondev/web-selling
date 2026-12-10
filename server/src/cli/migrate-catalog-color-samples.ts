import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import mongoose, { Types } from 'mongoose';
import { normalizeStoredVariantAttributes } from '../catalog/variant-attributes.js';

type Sample = { value: string; hex: string };
type Proposal = Sample & { productId: string; evidence: string };
type ProductRow = {
  _id: Types.ObjectId;
  name: string;
  productCode: string;
  lifecycleVersion?: number;
  colorSamples?: Sample[];
  images?: Array<{ url: string; altText: string }>;
};
type VariantRow = {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  attributes?: Record<string, string>;
  attributeLabels?: Record<string, string>;
  image?: { url: string; altText: string };
  isActive?: boolean;
  isArchived?: boolean;
};
type Change = { productId: string; version: number | null; before: Sample[] | null; after: Sample[] };
const sampleHex = /^#[\da-f]{6}$/i;
const literalHex = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const objectId = /^[\da-f]{24}$/;
const keyOf = (productId: string, value: string) => JSON.stringify([productId, value]);
const digest = (contents: string) => createHash('sha256').update(contents).digest('hex');

function isProposal(row: unknown): row is Proposal {
  if (typeof row !== 'object' || row === null) return false;
  const { productId, value, hex, evidence } = row as Partial<Proposal>;
  return (
    typeof productId === 'string' &&
    objectId.test(productId) &&
    typeof value === 'string' &&
    value !== '' &&
    value.trim() === value &&
    typeof hex === 'string' &&
    sampleHex.test(hex) &&
    typeof evidence === 'string' &&
    evidence.trim() !== ''
  );
}

async function dryRun(db: mongoose.mongo.Db, reportPath: string, proposalsPath?: string) {
  const raw: unknown = proposalsPath ? JSON.parse(await readFile(proposalsPath, 'utf8')) : [];
  if (!Array.isArray(raw) || !raw.every(isProposal)) throw new Error('Danh sách đề xuất không hợp lệ.');
  const proposals = new Map(raw.map((row) => [keyOf(row.productId, row.value), row]));
  if (proposals.size !== raw.length) throw new Error('Đề xuất trùng sản phẩm và tên màu.');
  const [products, variants] = await Promise.all([
    db
      .collection<ProductRow>('products')
      .find({}, { projection: { name: 1, productCode: 1, colorSamples: 1, lifecycleVersion: 1, images: 1 } })
      .sort({ _id: 1 })
      .toArray(),
    db
      .collection<VariantRow>('variants')
      .find(
        {},
        {
          projection: {
            productId: 1,
            sku: 1,
            attributes: 1,
            attributeLabels: 1,
            image: 1,
            isActive: 1,
            isArchived: 1,
          },
        },
      )
      .sort({ sku: 1, _id: 1 })
      .toArray(),
  ]);
  const variantsByProduct = new Map<string, VariantRow[]>();
  for (const variant of variants) {
    const id = String(variant.productId);
    const rows = variantsByProduct.get(id) ?? [];
    rows.push(variant);
    variantsByProduct.set(id, rows);
  }
  const changes: Change[] = [];
  const reportProducts = products.map((product) => {
    const productId = String(product._id);
    const before = product.colorSamples ?? null;
    const after = [...(before ?? [])];
    const skus = (variantsByProduct.get(productId) ?? []).map((variant) => ({
      sku: variant.sku,
      skuId: String(variant._id),
      archived: variant.isArchived === true,
      active: variant.isActive !== false,
      value:
        normalizeStoredVariantAttributes(variant.attributes, variant.attributeLabels).attributes.color ??
        null,
      image: variant.image ?? null,
    }));
    variantsByProduct.delete(productId);
    const values = new Set(skus.flatMap(({ value }) => (value === null ? [] : [value])));
    const colors = [...values].map((value) => {
      const key = keyOf(productId, value);
      const proposal = proposals.get(key);
      proposals.delete(key);
      const stored = before?.find((sample) => sample.value === value);
      const configured = stored && sampleHex.test(stored.hex) ? stored.hex : null;
      const attributeHex = literalHex.test(value) ? value : null;
      const images = skus.filter((row) => row.value === value && row.image?.url);
      if (proposal && !stored) after.push({ value, hex: proposal.hex.toUpperCase() });
      return {
        value,
        configured,
        attributeHex,
        skuImages: images.length,
        status: stored
          ? configured
            ? 'KEEP_EXISTING'
            : 'REVIEW_EXISTING_INVALID'
          : proposal
            ? 'PROPOSED'
            : attributeHex
              ? 'KEEP_LITERAL'
              : images.length
                ? 'REVIEW_SKU_IMAGE'
                : 'NEEDS_VERIFICATION',
        proposedHex: proposal && !stored ? proposal.hex.toUpperCase() : null,
        evidence: proposal?.evidence ?? null,
      };
    });
    if (after.length !== (before?.length ?? 0))
      changes.push({ productId, version: product.lifecycleVersion ?? null, before, after });
    return {
      productId,
      name: product.name,
      productCode: product.productCode,
      sharedImages: product.images ?? [],
      samplesBefore: before,
      samplesAfter: after.length ? after : before,
      colors,
      skus,
    };
  });
  if (proposals.size) throw new Error('Đề xuất có sản phẩm/tên màu không khớp SKU hiện hành.');
  const groups = reportProducts.flatMap((product) => product.colors);
  const summary = {
    products: products.length,
    skus: variants.length,
    orphanSkus: [...variantsByProduct.values()].flat().map((variant) => variant.sku),
    withoutColorSkus: reportProducts.flatMap((product) => product.skus).filter((row) => !row.value).length,
    productsWithSamples: products.filter((product) => product.colorSamples?.length).length,
    productColorPairs: groups.length,
    configuredPairs: groups.filter((row) => row.configured).length,
    skuImagePairs: groups.filter((row) => row.skuImages).length,
    proposalsToAdd: groups.filter((row) => row.proposedHex).length,
    pendingReview: groups.filter(
      (row) => row.status.startsWith('REVIEW') || row.status === 'NEEDS_VERIFICATION',
    ).length,
  };
  const contents =
    JSON.stringify(
      { format: 1, database: db.databaseName, summary, changes, products: reportProducts },
      null,
      2,
    ) + '\n';
  await writeFile(reportPath, contents, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ mode: 'dry-run', ...summary, reportPath, sha256: digest(contents) }));
}

function validateChanges(changes: Change[]) {
  const productIds = new Set<string>();
  for (const { productId, version, before, after } of changes) {
    if (
      !objectId.test(productId) ||
      productIds.has(productId) ||
      (version !== null && (!Number.isSafeInteger(version) || version < 0)) ||
      (before !== null && !Array.isArray(before)) ||
      !Array.isArray(after)
    )
      throw new Error('Kế hoạch thay đổi không hợp lệ.');
    productIds.add(productId);
    const prefix = before ?? [];
    const additions = after.slice(prefix.length);
    const names = new Set(prefix.map((sample) => sample.value));
    if (!additions.length || !isDeepStrictEqual(after.slice(0, prefix.length), prefix))
      throw new Error('Kế hoạch ghi đè HEX cũ.');
    for (const sample of additions) {
      if (!isProposal({ ...sample, productId, evidence: 'validated dry-run row' }) || names.has(sample.value))
        throw new Error('Mẫu bổ sung không hợp lệ hoặc trùng.');
      names.add(sample.value);
    }
  }
}

async function writeChanges(
  db: mongoose.mongo.Db,
  mode: 'apply' | 'rollback',
  path: string,
  approvedHash: string | undefined,
) {
  const contents = await readFile(path, 'utf8');
  if (digest(contents) !== approvedHash) throw new Error('SHA-256 không khớp kế hoạch đã duyệt.');
  const plan = JSON.parse(contents);
  if (plan.format !== 1 || plan.database !== db.databaseName || !Array.isArray(plan.changes))
    throw new Error('Sai kế hoạch hoặc đích database.');
  const changes: Change[] = plan.changes;
  validateChanges(changes);
  if (!changes.length) {
    console.log(JSON.stringify({ mode, changedProducts: 0, unchangedProducts: 0 }));
    return;
  }
  if (mode === 'apply') {
    const backup = `${path}.backup`;
    try {
      await writeFile(backup, contents, { flag: 'wx', mode: 0o600, flush: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || (await readFile(backup, 'utf8')) !== contents)
        throw error;
    }
  } else if (!path.endsWith('.backup')) {
    throw new Error('Rollback cần file .backup của lần apply.');
  }
  const products = db.collection<ProductRow>('products');
  const result = await mongoose.connection.transaction(async (session) => {
    let changedProducts = 0;
    for (const change of changes) {
      const _id = new Types.ObjectId(change.productId);
      const current = await products.findOne(
        { _id },
        { projection: { colorSamples: 1, lifecycleVersion: 1 }, session },
      );
      const from = mode === 'apply' ? change.before : change.after;
      const to = mode === 'apply' ? change.after : change.before;
      const samples = current?.colorSamples ?? null;
      if (!current || (current.lifecycleVersion ?? null) !== change.version)
        throw new Error(`Product thay đổi: ${_id}.`);
      if (isDeepStrictEqual(samples, to)) continue;
      if (!isDeepStrictEqual(samples, from)) throw new Error(`Mẫu màu đã thay đổi: ${_id}.`);
      if (mode === 'apply') {
        const skus = await db
          .collection<VariantRow>('variants')
          .find({ productId: _id }, { session })
          .toArray();
        const values = new Set(
          skus.map(
            (sku) => normalizeStoredVariantAttributes(sku.attributes, sku.attributeLabels).attributes.color,
          ),
        );
        if (change.after.slice(change.before?.length ?? 0).some((sample) => !values.has(sample.value)))
          throw new Error(`Tên màu SKU đã thay đổi: ${_id}.`);
      }
      const updated = await products.updateOne(
        { _id },
        to === null ? { $unset: { colorSamples: '' } } : { $set: { colorSamples: to } },
        { session },
      );
      if (updated.modifiedCount !== 1) throw new Error(`Không lưu được Product ${_id}.`);
      changedProducts++;
    }
    return { changedProducts, unchangedProducts: changes.length - changedProducts };
  });
  console.log(JSON.stringify({ mode, ...result }));
}

try {
  const [mode, database, report, argument, ...extra] = process.argv.slice(2);
  const allowed =
    database === 'furniture_dev' || /^webselling_color_migration_[a-z0-9_]+_test$/.test(database ?? '');
  if (!allowed || !report || extra.length || !['dry-run', 'apply', 'rollback'].includes(mode)) {
    throw new Error(
      'Dùng: <dry-run|apply|rollback> <database local> <đường dẫn báo cáo> [file đề xuất hoặc SHA-256 đã duyệt].',
    );
  }
  await mongoose.connect(`mongodb://127.0.0.1:27017/${database}?replicaSet=rs0`, {
    serverSelectionTimeoutMS: 5000,
  });
  const db = mongoose.connection.db!;
  if (mode === 'dry-run') await dryRun(db, report, argument);
  else await writeChanges(db, mode as 'apply' | 'rollback', report, argument);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Không chạy được migration.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
