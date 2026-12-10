import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { EJSON, ObjectId } from 'bson';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import Category from '../models/Category.js';
import CatalogLifecycleEvent from '../models/CatalogLifecycleEvent.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';

type SourceItem = { category: string; slug: string; sourceCode: string; name: string };
type SourceManifest = { source: string; items: SourceItem[] };
type TaxonomyGroup = { name: string; children: string[] };
type Assignment = { child?: string; defaultChild?: string; overrides?: Record<string, string> };
type TaxonomyManifest = {
  source: string;
  confirmedAt: string;
  interpretation: string;
  categories: TaxonomyGroup[];
  currentProductAssignment: Record<string, Assignment>;
};
type CategoryRecord = {
  _id: Types.ObjectId;
  name: string;
  parentId: Types.ObjectId | null;
  isActive: boolean;
  isArchived: boolean;
  directProductCount: number;
  childCount: number;
  lifecycleVersion: number;
};
type ProductRecord = {
  _id: Types.ObjectId;
  slug: string;
  productCode: string;
  categoryId: Types.ObjectId;
  isArchived: boolean;
  lifecycleVersion: number;
};

dotenv.config();

function fail(message: string): never {
  throw new Error(message);
}

const apply = process.argv.includes('--apply');
if (process.argv.some((arg) => arg.startsWith('--') && arg !== '--apply' && arg !== '--dry-run')) {
  fail('Only --dry-run (default) and --apply are supported.');
}
if (apply && process.env.APPLY_NHAXINH_CATEGORY_TAXONOMY !== 'YES') {
  fail('Set APPLY_NHAXINH_CATEGORY_TAXONOMY=YES to confirm the local taxonomy migration.');
}
if (process.env.NODE_ENV !== 'development')
  fail('Category taxonomy migration is limited to NODE_ENV=development.');

const manifestPath = resolve(process.cwd(), '../docs/catalog-refresh-2026-11/products.json');
const taxonomyPath = resolve(process.cwd(), '../docs/catalog-refresh-2026-11/category-taxonomy.json');
const sourceManifest = JSON.parse(
  await (await import('node:fs/promises')).readFile(manifestPath, 'utf8'),
) as SourceManifest;
const taxonomy = JSON.parse(
  await (await import('node:fs/promises')).readFile(taxonomyPath, 'utf8'),
) as TaxonomyManifest;
if (sourceManifest.source !== 'https://nhaxinh.com' || sourceManifest.items.length !== 30)
  fail('Unexpected source catalog manifest.');
if (
  taxonomy.categories.length !== 11 ||
  taxonomy.categories.reduce((sum, group) => sum + group.children.length, 0) !== 56
) {
  fail('Taxonomy manifest must contain exactly 11 roots and 56 children.');
}
const rootNames = new Set(taxonomy.categories.map((group) => group.name));
const childNames = new Set(taxonomy.categories.flatMap((group) => group.children));
if (rootNames.size !== 11 || childNames.size !== 56 || [...rootNames].some((name) => childNames.has(name))) {
  fail('Taxonomy labels must be unique and may not be both root and child.');
}

const uri = process.env.MONGODB_URI;
if (!uri) fail('MONGODB_URI is required.');
const parsedUri = new URL(uri);
const dbName = decodeURIComponent(parsedUri.pathname.slice(1).split('/')[0] ?? '');
if (
  parsedUri.hostname !== '127.0.0.1' ||
  parsedUri.port !== '27017' ||
  parsedUri.searchParams.get('replicaSet') !== 'rs0' ||
  dbName !== 'furniture_dev'
)
  fail('Refusing migration: expected loopback MongoDB rs0 furniture_dev.');

function expectedLeaf(item: SourceItem): { root: string; child: string } {
  const assignment = taxonomy.currentProductAssignment[item.category];
  if (!assignment) fail(`No category mapping for source category ${item.category}.`);
  const child = assignment.overrides?.[item.slug] ?? assignment.child ?? assignment.defaultChild;
  if (!child) fail(`No child mapping for ${item.slug}.`);
  const group = taxonomy.categories.find((candidate) => candidate.children.includes(child));
  if (!group) fail(`Mapped child ${child} does not exist in the taxonomy.`);
  return { root: group.name, child };
}

const uriSafeTarget = 'furniture_dev / 127.0.0.1:27017 / rs0 / development';
await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
try {
  const db = mongoose.connection.db;
  if (!db) fail('MongoDB connection is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) fail('Expected writable rs0 primary.');

  const [categories, products, variants, activeAdmin, inventoryCount] = await Promise.all([
    Category.find().select('+childCount +directProductCount').lean<CategoryRecord[]>().exec(),
    Product.find()
      .select('slug productCode categoryId isArchived lifecycleVersion')
      .lean<ProductRecord[]>()
      .exec(),
    Variant.find()
      .select('sku productId isActive isArchived')
      .lean<Array<{ sku: string; productId: Types.ObjectId; isActive: boolean; isArchived: boolean }>>()
      .exec(),
    User.findOne({ role: 'ADMIN', isActive: true }).select('_id').lean<{ _id: Types.ObjectId }>().exec(),
    db.collection('inventorybalances').countDocuments(),
  ]);
  if (!activeAdmin) fail('An active ADMIN account is required for category archive audit records.');

  const sourceCategoryNames = Object.keys(taxonomy.currentProductAssignment);
  const legacyCategoryNames = [...sourceCategoryNames, 'Tủ & kệ'];
  const preservedArchivedCategoryNames = new Set(['Soffa']);
  const existingArchivedCategories = categories.filter((category) => category.isArchived);
  const alreadyMigrated =
    (categories.length === 74 || categories.length === 75) &&
    categories.filter((category) => !category.isArchived).length === 67 &&
    existingArchivedCategories.length === categories.length - 67 &&
    existingArchivedCategories.every(
      (category) =>
        sourceCategoryNames.includes(category.name) || preservedArchivedCategoryNames.has(category.name),
    ) &&
    taxonomy.categories.every((group) =>
      categories.some(
        (category) => category.name === group.name && !category.parentId && !category.isArchived,
      ),
    ) &&
    taxonomy.categories.every((group) =>
      group.children.every((name) =>
        categories.some((category) => category.name === name && category.parentId && !category.isArchived),
      ),
    ) &&
    sourceManifest.items.every((item) => {
      const product = products.find((candidate) => candidate.slug === item.slug);
      const target = expectedLeaf(item);
      const category = categories.find((candidate) =>
        candidate._id.equals(product?.categoryId ?? new Types.ObjectId()),
      );
      return Boolean(
        product &&
        !product.isArchived &&
        category?.name === target.child &&
        category.parentId &&
        categories.find((candidate) => candidate._id.equals(category.parentId!))?.name === target.root,
      );
    });
  if (alreadyMigrated) {
    console.log(
      JSON.stringify({
        target: uriSafeTarget,
        status: 'already-applied',
        roots: 11,
        children: 56,
        products: 30,
        inventoryBalances: inventoryCount,
      }),
    );
    process.exitCode = 0;
  } else {
    const hasReusableTvRoot = categories.some((category) => category.name === 'Tủ & kệ');
    if (
      categories.length !== (hasReusableTvRoot ? 9 : 7) ||
      categories.some(
        (category) =>
          !legacyCategoryNames.includes(category.name) && !preservedArchivedCategoryNames.has(category.name),
      )
    ) {
      fail(`Unexpected existing category set (${categories.length}); refusing to alter unrelated data.`);
    }
    if (!hasReusableTvRoot && existingArchivedCategories.length !== 0) {
      fail('A fresh catalog must not contain archived legacy categories.');
    }
    if (
      categories.some((category) => category.parentId) ||
      categories.some(
        (category) =>
          !category.isArchived &&
          (!legacyCategoryNames.includes(category.name) || !category.isActive || category.childCount !== 0),
      )
    ) {
      fail('Expected the known active source root categories with no children.');
    }
    if (
      existingArchivedCategories.some(
        (category) =>
          !preservedArchivedCategoryNames.has(category.name) ||
          category.parentId ||
          category.directProductCount !== 0 ||
          category.childCount !== 0,
      )
    ) {
      fail('Unexpected archived category data found; refusing to alter unrelated catalog state.');
    }
    if (products.length !== 30 || variants.length !== 30) {
      fail(`Unexpected catalog shape: products=${products.length}, variants=${variants.length}.`);
    }
    if (
      sourceManifest.items.length !== products.length ||
      sourceManifest.items.some((item) => {
        const oldCategory = categories.find((category) => category.name === item.category);
        const product = products.find((candidate) => candidate.slug === item.slug);
        const code = `NX-${item.sourceCode.replace(/\D/g, '')}`;
        return (
          !product ||
          !oldCategory ||
          !product.categoryId.equals(oldCategory._id) ||
          product.productCode !== code ||
          product.isArchived
        );
      })
    )
      fail('Product identities/category assignments differ from the reviewed source manifest.');
    if (
      categories.some(
        (category) =>
          category.name !== 'Tủ & kệ' &&
          category.directProductCount !==
            sourceManifest.items.filter((item) => item.category === category.name).length,
      )
    ) {
      fail('Existing category product counters do not match the source catalog.');
    }
    if (
      hasReusableTvRoot &&
      categories.find((category) => category.name === 'Tủ & kệ')?.directProductCount !== 0
    ) {
      fail('Existing Tủ & kệ root must be empty before it is reused.');
    }
    if (
      variants.some(
        (variant) =>
          variant.isArchived ||
          !variant.isActive ||
          !products.some((product) => product._id.equals(variant.productId)),
      )
    ) {
      fail('Unexpected variant state or ownership; refusing taxonomy migration.');
    }
    if (inventoryCount !== 30)
      fail(`Expected 30 existing inventory balances; found ${inventoryCount}; refusing to proceed.`);

    const productsBySlug = new Map(products.map((product) => [product.slug, product]));
    const expectedAssignments = sourceManifest.items.map((item) => ({ item, target: expectedLeaf(item) }));
    const targetCounts = new Map<string, number>();
    for (const { target } of expectedAssignments)
      targetCounts.set(
        `${target.root}\u0000${target.child}`,
        (targetCounts.get(`${target.root}\u0000${target.child}`) ?? 0) + 1,
      );
    const plan = {
      target: uriSafeTarget,
      mode: apply ? 'apply' : 'dry-run',
      rootsToCreate: taxonomy.categories.filter((group) => !hasReusableTvRoot || group.name !== 'TỦ & KỆ')
        .length,
      rootsToReuse: hasReusableTvRoot ? ['Tủ & kệ -> TỦ & KỆ'] : [],
      childrenToCreate: 56,
      productsToMove: expectedAssignments.map(({ item, target }) => ({
        slug: item.slug,
        from: item.category,
        to: `${target.root} > ${target.child}`,
      })),
      legacyRootsToArchive: sourceCategoryNames,
      inventoryBalancesUnchanged: inventoryCount,
      ordersOrPaymentsChanged: 0,
    };
    console.log(JSON.stringify(plan, null, 2));
    if (!apply) {
      console.log('Dry run only. No database writes performed.');
    } else {
      const backupRoot = process.env.LOCALAPPDATA
        ? join(process.env.LOCALAPPDATA, 'Webselling', 'Backups')
        : join(homedir(), 'AppData', 'Local', 'Webselling', 'Backups');
      const backupDir = join(
        backupRoot,
        `furniture_dev-category-taxonomy-${new Date().toISOString().replace(/[:.]/g, '-')}`,
      );
      await mkdir(backupDir, { recursive: true });
      const backupPayload = {
        database: dbName,
        replicaSet: hello.setName,
        capturedAt: new Date().toISOString(),
        collections: {
          categories: await db.collection('categories').find({}).toArray(),
          products: await db.collection('products').find({}).toArray(),
          cataloglifecycleevents: await db.collection('cataloglifecycleevents').find({}).toArray(),
        },
      };
      const backup = EJSON.stringify(backupPayload, { relaxed: false }, 2);
      const digest = createHash('sha256').update(backup).digest('hex');
      await writeFile(join(backupDir, 'catalog-taxonomy-before.ejson'), backup, { flag: 'wx' });
      await writeFile(
        join(backupDir, 'catalog-taxonomy-before.sha256'),
        `${digest}  catalog-taxonomy-before.ejson\n`,
        { flag: 'wx' },
      );
      console.log(JSON.stringify({ backupDir, sha256: digest }));

      const now = new Date();
      const archiveActor = activeAdmin._id;
      const legacyCategories = categories.filter((category) => sourceCategoryNames.includes(category.name));
      const rootIds = new Map<string, Types.ObjectId>();
      const childIds = new Map<string, Types.ObjectId>();
      for (const group of taxonomy.categories) {
        rootIds.set(
          group.name,
          group.name === 'TỦ & KỆ' && hasReusableTvRoot
            ? categories.find((category) => category.name === 'Tủ & kệ')!._id
            : new ObjectId(),
        );
        for (const child of group.children) childIds.set(`${group.name}\u0000${child}`, new ObjectId());
      }

      await mongoose.connection.transaction(async (session) => {
        const adminStillActive = await User.exists({ _id: archiveActor, role: 'ADMIN', isActive: true })
          .session(session)
          .exec();
        if (!adminStillActive) fail('Active ADMIN changed before the migration transaction.');

        if (hasReusableTvRoot) {
          const existingParent = rootIds.get('TỦ & KỆ')!;
          const renamed = await Category.updateOne(
            {
              _id: existingParent,
              name: 'Tủ & kệ',
              parentId: null,
              directProductCount: 0,
              childCount: 0,
              isArchived: { $ne: true },
            },
            {
              $set: {
                name: 'TỦ & KỆ',
                childCount: taxonomy.categories.find((group) => group.name === 'TỦ & KỆ')!.children.length,
              },
              $inc: { lifecycleVersion: 1 },
            },
            { session },
          ).exec();
          if (renamed.modifiedCount !== 1)
            fail('Existing empty Tủ & kệ root changed; transaction cancelled.');
        }

        const roots = taxonomy.categories
          .filter((group) => !hasReusableTvRoot || group.name !== 'TỦ & KỆ')
          .map((group) => ({
            _id: rootIds.get(group.name)!,
            name: group.name,
            parentId: null,
            isActive: true,
            isArchived: false,
            childCount: group.children.length,
            directProductCount: 0,
            lifecycleVersion: 0,
          }));
        if (roots.length) await Category.create(roots, { session, ordered: true });

        const children = taxonomy.categories.flatMap((group) =>
          group.children.map((name) => ({
            _id: childIds.get(`${group.name}\u0000${name}`)!,
            name,
            parentId: rootIds.get(group.name)!,
            isActive: true,
            isArchived: false,
            childCount: 0,
            directProductCount: targetCounts.get(`${group.name}\u0000${name}`) ?? 0,
            lifecycleVersion: 0,
          })),
        );
        await Category.create(children, { session, ordered: true });

        for (const { item, target } of expectedAssignments) {
          const product = productsBySlug.get(item.slug);
          const oldCategory = categories.find((category) => category.name === item.category);
          const newCategoryId = childIds.get(`${target.root}\u0000${target.child}`);
          if (!product || !oldCategory || !newCategoryId) fail(`Missing assignment target for ${item.slug}.`);
          const moved = await Product.updateOne(
            {
              _id: product._id,
              categoryId: oldCategory._id,
              isArchived: { $ne: true },
              lifecycleVersion: product.lifecycleVersion,
            },
            { $set: { categoryId: newCategoryId }, $inc: { lifecycleVersion: 1 } },
            { session },
          ).exec();
          if (moved.modifiedCount !== 1) fail(`Product ${item.slug} changed; transaction cancelled.`);
          const oldCount = await Category.updateOne(
            {
              _id: oldCategory._id,
              parentId: null,
              directProductCount: { $gt: 0 },
              isArchived: { $ne: true },
            },
            { $inc: { directProductCount: -1, lifecycleVersion: 1 } },
            { session },
          ).exec();
          if (oldCount.modifiedCount !== 1) fail(`Source category ${item.category} counter changed.`);
        }

        for (const category of legacyCategories) {
          const archived = await Category.updateOne(
            {
              _id: category._id,
              parentId: null,
              directProductCount: 0,
              childCount: 0,
              isArchived: { $ne: true },
            },
            {
              $set: { isArchived: true, lastArchivedAt: now, lastArchivedBy: archiveActor },
              $inc: { lifecycleVersion: 1 },
            },
            { session },
          ).exec();
          if (archived.modifiedCount !== 1)
            fail(`Legacy category ${category.name} was not empty/eligible to archive.`);
          await CatalogLifecycleEvent.create(
            [
              {
                targetType: 'CATEGORY',
                targetId: category._id,
                action: 'ARCHIVE',
                actorId: archiveActor,
                occurredAt: now,
              },
            ],
            { session },
          );
        }
      });

      const [activeCategories, archivedCategories, productCountAfter, inventoryAfter] = await Promise.all([
        Category.find({ isArchived: { $ne: true } })
          .select('+childCount +directProductCount')
          .lean<CategoryRecord[]>()
          .exec(),
        Category.countDocuments({ isArchived: true }).exec(),
        Product.countDocuments().exec(),
        db.collection('inventorybalances').countDocuments(),
      ]);
      if (
        activeCategories.length !== 67 ||
        archivedCategories !== existingArchivedCategories.length + 7 ||
        productCountAfter !== 30 ||
        inventoryAfter !== inventoryCount
      ) {
        fail(
          `Post-migration check failed: activeCategories=${activeCategories.length}, archived=${archivedCategories}, products=${productCountAfter}, inventory=${inventoryAfter}.`,
        );
      }
      console.log(
        JSON.stringify(
          {
            target: uriSafeTarget,
            status: 'applied',
            activeRoots: taxonomy.categories.length,
            activeChildren: taxonomy.categories.reduce((sum, group) => sum + group.children.length, 0),
            activeCategories: activeCategories.length,
            archivedLegacyCategories: archivedCategories,
            productsMoved: 30,
            variantsChanged: 0,
            inventoryBalancesUnchanged: inventoryAfter,
            backupDir,
          },
          null,
          2,
        ),
      );
    }
  }
} finally {
  await mongoose.disconnect();
}
