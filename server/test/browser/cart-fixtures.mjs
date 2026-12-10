import assert from 'node:assert/strict';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { hashPassword } from '../../src/auth/password.ts';
import { initializeAuthIndexes } from '../../src/auth/readiness.ts';
import { createCategory, createProduct, createVariant } from '../../src/catalog/catalog-service.ts';
import { initializeCatalogReadiness } from '../../src/catalog/readiness.ts';
import { initializeCartReadiness } from '../../src/cart/readiness.ts';
import { initializeInventoryReadiness } from '../../src/inventory/readiness.ts';
import Cart from '../../src/models/Cart.ts';
import InventoryBalance from '../../src/models/InventoryBalance.ts';
import InventoryMovement from '../../src/models/InventoryMovement.ts';
import Product from '../../src/models/Product.ts';
import User from '../../src/models/User.ts';
import Variant from '../../src/models/Variant.ts';
import { clearCartTestMongo, connectCartTestMongo } from '../helpers/cart-mongo.ts';

const mode = process.argv[2];

async function assertCartApiStopped() {
  const port = Number(process.env.PORT);
  assert.ok(
    Number.isInteger(port) && port > 0 && port <= 65535,
    'Set PORT to the isolated cart API port before cleanup.',
  );
  await new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error('Cannot verify that the isolated cart API is stopped; refusing cleanup.'));
    }, 1500);
    socket.once('connect', () => {
      clearTimeout(timeout);
      socket.destroy();
      reject(new Error('Stop the isolated cart API before cleaning its test database.'));
    });
    socket.once('error', (error) => {
      clearTimeout(timeout);
      if (error.code === 'ECONNREFUSED') resolve();
      else reject(new Error('Cannot verify that the isolated cart API is stopped; refusing cleanup.'));
    });
  });
}

if (
  ![
    'seed',
    'cleanup',
    'change-price',
    'deactivate-main',
    'activate-main',
    'set-stock',
    'missing-price',
    'restore-price',
  ].includes(mode)
) {
  throw new Error(
    'Usage: cart-fixtures.mjs <seed|cleanup|change-price|deactivate-main|activate-main|set-stock|missing-price|restore-price>',
  );
}

if (mode === 'cleanup') {
  await assertCartApiStopped();
  await clearCartTestMongo();
  console.log('Only the validated cart _test database was cleaned.');
} else if (
  mode === 'change-price' ||
  mode === 'deactivate-main' ||
  mode === 'activate-main' ||
  mode === 'set-stock' ||
  mode === 'missing-price' ||
  mode === 'restore-price'
) {
  const suffix = process.env.CART_FIXTURE_SUFFIX?.trim();
  assert.ok(suffix && /^[a-z0-9]+$/i.test(suffix), 'Set a valid CART_FIXTURE_SUFFIX.');
  await connectCartTestMongo();
  try {
    const kind = mode === 'set-stock' ? process.env.CART_STOCK_KIND?.trim() : undefined;
    assert.ok(
      mode !== 'set-stock' || kind === 'shortage' || kind === 'pending',
      'Set CART_STOCK_KIND to a known guarded fixture.',
    );
    const product = await Product.findOne({ slug: `sofa-cart-${kind ?? ''}${kind ? '-' : ''}${suffix}` })
      .select('_id')
      .exec();
    assert.ok(product, 'The validated cart product fixture must exist before its price changes.');
    const variant = await Variant.findOne({ productId: product._id }).exec();
    assert.ok(variant, 'The validated cart variant fixture must exist before its price changes.');
    if (mode === 'missing-price') {
      await Variant.collection.updateOne({ _id: variant._id }, { $unset: { priceVnd: 1 } });
    } else if (mode === 'restore-price') variant.priceVnd = 12_500_000n;
    else if (mode === 'change-price') variant.priceVnd = 13_000_000n;
    else if (mode === 'deactivate-main' || mode === 'activate-main')
      variant.isActive = mode === 'activate-main';
    if (mode === 'set-stock') {
      const quantity = process.env.CART_STOCK_ON_HAND?.trim();
      const openingStatus = process.env.CART_STOCK_STATUS?.trim();
      assert.ok(
        quantity && /^(0|[1-9]\d*)$/.test(quantity),
        'Set CART_STOCK_ON_HAND to a non-negative decimal integer.',
      );
      assert.ok(
        openingStatus === 'OPENING_RECORDED' || openingStatus === 'OPENING_PENDING',
        'Set a valid CART_STOCK_STATUS.',
      );
      const balance = await InventoryBalance.updateOne(
        { variantId: variant._id },
        { $set: { onHand: BigInt(quantity), reserved: 0n, openingStatus } },
      ).exec();
      assert.equal(balance.matchedCount, 1, 'The guarded test fixture balance must exist.');
    } else if (mode !== 'missing-price') {
      await variant.save();
    }
    console.log(`Only the guarded cart fixture variant was updated (${mode}).`);
  } finally {
    await mongoose.disconnect();
  }
} else {
  const password = process.env.CART_FIXTURE_PASSWORD;
  assert.ok(
    password && password.length >= 12,
    'Set a temporary CART_FIXTURE_PASSWORD in the process environment.',
  );
  await connectCartTestMongo();
  try {
    const database = mongoose.connection.db;
    assert.ok(database, 'Validated cart test database must be available.');
    for (const collection of await database.listCollections().toArray()) {
      assert.equal(
        await database.collection(collection.name).countDocuments(),
        0,
        'Refusing to seed a non-empty cart _test database.',
      );
    }

    assert.equal(await initializeAuthIndexes(), true, 'Auth indexes must initialize before cart fixtures.');
    const catalog = await initializeCatalogReadiness();
    assert.equal(catalog.indexesReady, true, 'Catalog indexes must initialize before cart fixtures.');
    assert.equal(catalog.transactionsSupported, true, 'Cart fixtures require a transaction-capable rs0.');
    const inventory = await initializeInventoryReadiness();
    assert.equal(inventory.indexesReady, true, 'Inventory indexes must initialize before cart fixtures.');
    assert.equal(
      inventory.transactionsSupported,
      true,
      'Cart fixtures require inventory transaction support.',
    );
    const cart = await initializeCartReadiness();
    assert.equal(cart.indexesReady, true, 'Cart indexes must initialize before cart fixtures.');
    assert.equal(cart.transactionsSupported, true, 'Cart tests require a transaction-capable rs0.');
    assert.equal(await Cart.countDocuments({}).exec(), 0, 'Readiness must not create cart fixtures.');
    assert.equal(
      await InventoryBalance.countDocuments({}).exec(),
      0,
      'Readiness must not create inventory balances.',
    );
    assert.equal(
      await InventoryMovement.countDocuments({}).exec(),
      0,
      'Readiness must not create inventory movements.',
    );

    const suffix = process.env.CART_FIXTURE_SUFFIX?.trim() || randomBytes(8).toString('hex');
    assert.match(suffix, /^[a-z0-9]+$/i, 'Cart fixture suffix must be alphanumeric.');
    const passwordHash = await hashPassword(password);
    const roles = ['CUSTOMER', 'CUSTOMER', 'STAFF', 'ADMIN'];
    const identities = [];
    for (let index = 0; index < roles.length; index += 1) {
      const role = roles[index];
      const email = `cart-${index}-${suffix}@example.test`;
      const user = await User.create({
        email,
        displayName: `Tài khoản kiểm thử cart ${role}`,
        passwordHash,
        role,
        isActive: true,
        isInitialAdmin: false,
        authVersion: 0,
      });
      identities.push({ id: String(user._id), email, role });
    }

    const category = await createCategory({ name: `Danh mục kiểm thử cart ${suffix}` });
    const product = await createProduct({
      name: `Sofa kiểm thử cart ${suffix}`,
      productCode: `CART-${suffix.toUpperCase()}`,
      slug: `sofa-cart-${suffix}`,
      categoryId: category.id,
    });
    const variant = await createVariant(product.id, {
      sku: `CART-${suffix.toUpperCase()}-01`,
      priceVnd: '12500000',
      isActive: true,
      attributes: { material: 'Gỗ sồi', size: '2 chỗ' },
    });
    const balance = await InventoryBalance.updateOne(
      { variantId: new mongoose.Types.ObjectId(variant.id) },
      { $set: { onHand: 10n, reserved: 0n, openingStatus: 'OPENING_RECORDED' } },
    ).exec();
    assert.equal(
      balance.matchedCount,
      1,
      'Variant creation must initialize exactly one pending inventory balance.',
    );

    async function createStatusProduct(kind, priceVnd, onHand) {
      const statusCategory = await createCategory({ name: `Danh mục ${kind} cart ${suffix}` });
      const statusProduct = await createProduct({
        name: `Sofa ${kind} cart ${suffix}`,
        productCode: `CART-${kind.toUpperCase()}-${suffix.toUpperCase()}`,
        slug: `sofa-cart-${kind}-${suffix}`,
        categoryId: statusCategory.id,
      });
      const statusVariant = await createVariant(statusProduct.id, {
        sku: `CART-${kind.toUpperCase()}-${suffix.toUpperCase()}-01`,
        priceVnd,
        isActive: true,
        attributes: { material: 'Gỗ sồi', size: '2 chỗ' },
      });
      if (onHand !== undefined) {
        const updatedBalance = await InventoryBalance.updateOne(
          { variantId: new mongoose.Types.ObjectId(statusVariant.id) },
          { $set: { onHand, reserved: 0n, openingStatus: 'OPENING_RECORDED' } },
        ).exec();
        assert.equal(updatedBalance.matchedCount, 1);
      }
      return {
        categoryId: statusCategory.id,
        productId: statusProduct.id,
        productSlug: statusProduct.slug,
        variantId: statusVariant.id,
      };
    }

    const shortageVariant = await createStatusProduct('shortage', '950000', 10n);
    const pendingVariant = await createStatusProduct('pending', '425000', undefined);
    console.log(
      JSON.stringify({
        identities,
        variant: {
          categoryId: category.id,
          productId: product.id,
          productSlug: product.slug,
          variantId: variant.id,
        },
        shortageVariant,
        pendingVariant,
      }),
    );
  } finally {
    await mongoose.disconnect();
  }
}
