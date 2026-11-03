import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import Category from '../models/Category.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import Product from '../models/Product.js';
import ShippingConfigFence from '../models/ShippingConfigFence.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import User from '../models/User.js';
import { registerCustomer } from '../auth/account-service.js';
import Variant from '../models/Variant.js';
import { initializeAuthIndexes } from '../auth/readiness.js';
import { createCategory, createProduct, createVariant } from '../catalog/catalog-service.js';
import { initializeCatalogReadiness } from '../catalog/readiness.js';
import { createOpeningBalance, postOpeningBalance } from '../inventory/inventory-service.js';
import { initializeInventoryReadinessForDemoSeed } from '../inventory/readiness.js';
import { initializeCartReadiness } from '../cart/readiness.js';
import { assertOrderTransactionReady, initializeOrderReadiness } from '../orders/readiness.js';
import { advanceShippingConfigFence } from '../shipping/shipping-fence.js';
import { initializeShippingReadiness } from '../shipping/readiness.js';
import {
  DECISION_19_PROVINCE_CATALOGUE,
  downloadDecision19ProvinceCataloguePdf,
  importDecision19ProvinceCataloguePdf,
} from '../shipping/locality-import.js';
import { resolvePaymentDemoSeedRecordAction, resolvePaymentDemoSeedTarget } from './payment-demo-seed-guard.js';

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const credentialsDirectory = resolve(serverDirectory, '.demo-seed');
const customerCredentialsPath = resolve(credentialsDirectory, 'payment-demo-customer-credentials.local.json');
const DEMO_SEED_KEY = 'payment-simulator-v1';
const CATEGORY_NAME = 'Nội thất thanh toán mô phỏng (Demo)';
const PRODUCT_CODE = 'DEMO-PAYMENT-SIM-001';
const PRODUCT_SLUG = 'demo-thanh-toan-mo-phong-sofa';
const PRODUCT_NAME = 'Sofa mẫu cho thanh toán mô phỏng (Demo)';
const SKU = 'DEMO-PAYMENT-SIM-001-V1';
const GROUP_CODE = 'demo-payment-simulator';
const GROUP_NAME = 'Nhóm vận chuyển mẫu (Demo)';
const PRODUCT_PRICE_VND = 1_900_000n;
const OPENING_QUANTITY = 10n;
const GROUP_SURCHARGE_VND = 5_000n;
const LOCALITY_BASE_FEE_VND = 35_000n;
const OPENING_NOTE = `[payment-demo:${DEMO_SEED_KEY}] Tồn đầu kỳ mẫu demo, không dùng cho kinh doanh.`;
const DEMO_DESCRIPTION = 'Dữ liệu mẫu chỉ phục vụ demo thanh toán; sản phẩm, giá và phí này chưa được duyệt kinh doanh.';
const DEMO_CUSTOMER_EMAIL = 'demo-customer@furniture.local';
const DEMO_CUSTOMER_NAME = 'Khách demo nội thất';

interface DemoCustomerCredentials {
  schemaVersion: 1;
  databaseName: 'furniture_payment_demo';
  email: string;
  displayName: string;
  password: string;
}

async function assertWritableDemoPrimary(databaseName: string): Promise<void> {
  const connection = mongoose.connection;
  if (connection.readyState !== 1 || connection.name !== databaseName || !connection.db) {
    throw new Error('MongoDB chưa kết nối đúng cơ sở dữ liệu demo; dừng seed.');
  }
  const hello = await connection.db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true) {
    throw new Error('Cơ sở dữ liệu demo phải là primary trên replica set rs0.');
  }
  const status = await connection.db.admin().command({ replSetGetStatus: 1 });
  const self = (status.members as Array<{ self?: boolean; stateStr?: string; health?: number }> | undefined)?.find((member) => member.self === true);
  if (status.set !== 'rs0' || self?.stateStr !== 'PRIMARY' || self.health !== 1) {
    throw new Error('Không xác minh được primary khỏe mạnh của cơ sở dữ liệu demo.');
  }
}

async function initializeSeedReadiness(): Promise<void> {
  const [authReady, catalog, inventory, cart, order, shipping] = await Promise.all([
    initializeAuthIndexes(),
    initializeCatalogReadiness(),
    initializeInventoryReadinessForDemoSeed(),
    initializeCartReadiness(),
    initializeOrderReadiness(),
    initializeShippingReadiness(),
  ]);
  if (!authReady || !catalog.indexesReady || !catalog.transactionsSupported ||
      !inventory.indexesReady || !inventory.transactionsSupported ||
      !cart.indexesReady || !cart.transactionsSupported ||
      !order.indexesReady || !order.transactionsSupported || !shipping.indexesReady) {
    throw new Error('Một hoặc nhiều chức năng chưa sẵn sàng cho seed demo; chưa ghi dữ liệu mẫu.');
  }
  assertOrderTransactionReady(order);
}

async function ensureOfficialCatalogue(adminId: Types.ObjectId): Promise<void> {
  let current = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).exec();
  if (!current) {
    const source = await downloadDecision19ProvinceCataloguePdf();
    await importDecision19ProvinceCataloguePdf(source.bytes, String(adminId), { downloadedAt: source.downloadedAt });
    current = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).exec();
  }
  if (!current || current.sourceUrl !== DECISION_19_PROVINCE_CATALOGUE.sourceUrl ||
      current.sourcePublisher !== DECISION_19_PROVINCE_CATALOGUE.sourcePublisher ||
      current.sourceDocumentId !== DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId ||
      current.sourceVersion !== DECISION_19_PROVINCE_CATALOGUE.sourceVersion) {
    throw new Error('Cơ sở dữ liệu demo chưa có catalogue Decision 19 chính thức đã xác minh.');
  }
  const localityCount = await AdministrativeLocality.countDocuments({ catalogVersionId: current._id });
  if (localityCount !== DECISION_19_PROVINCE_CATALOGUE.expectedProvinceCount) {
    throw new Error('Catalogue tỉnh/thành trong cơ sở dữ liệu demo không đủ bản ghi chính thức.');
  }
}

async function ensureCategory(): Promise<Types.ObjectId> {
  const expected = { name: CATEGORY_NAME, parentId: null, isActive: true };
  let category = await Category.findOne({ name: CATEGORY_NAME }).exec();
  if (category) {
    resolvePaymentDemoSeedRecordAction({ name: category.name, parentId: category.parentId ? String(category.parentId) : null, isActive: category.isActive }, expected);
    return category._id;
  }
  const created = await createCategory({ name: CATEGORY_NAME });
  category = await Category.findById(created.id).exec();
  if (!category) throw new Error('Không thể tải danh mục demo vừa tạo.');
  return category._id;
}

async function ensureShippingGroup(adminId: Types.ObjectId): Promise<Types.ObjectId> {
  const expected = {
    code: GROUP_CODE, name: GROUP_NAME, description: DEMO_DESCRIPTION,
    perUnitSurchargeVnd: GROUP_SURCHARGE_VND.toString(), isActive: true, demoOnly: true,
  };
  let group = await ShippingGroup.findOne({ code: GROUP_CODE }).exec();
  if (group) {
    resolvePaymentDemoSeedRecordAction({
      code: group.code, name: group.name, description: group.description,
      perUnitSurchargeVnd: String(group.perUnitSurchargeVnd), isActive: group.isActive, demoOnly: group.demoOnly,
    }, expected);
    return group._id;
  }
  const groupId = new Types.ObjectId();
  await mongoose.connection.transaction(async (session) => {
    await ShippingGroup.create([{
      _id: groupId, ...expected, perUnitSurchargeVnd: GROUP_SURCHARGE_VND,
      revision: 0, createdBy: adminId, updatedBy: adminId,
    }], { session });
    await advanceShippingConfigFence(`shipping-group:${groupId}`, session);
  });
  group = await ShippingGroup.findById(groupId).exec();
  if (!group) throw new Error('Không thể tải nhóm vận chuyển demo vừa tạo.');
  return group._id;
}

async function ensureProduct(categoryId: Types.ObjectId): Promise<Types.ObjectId> {
  const expected = {
    productCode: PRODUCT_CODE, slug: PRODUCT_SLUG, categoryId: String(categoryId), name: PRODUCT_NAME,
    description: DEMO_DESCRIPTION, images: [], businessStatus: 'ACTIVE',
  };
  let product = await Product.findOne({ productCode: PRODUCT_CODE }).exec();
  if (product) {
    resolvePaymentDemoSeedRecordAction({
      productCode: product.productCode, slug: product.slug, categoryId: String(product.categoryId),
      name: product.name, description: product.description, images: product.images.map((image) => ({ url: image.url, altText: image.altText })),
      businessStatus: product.businessStatus,
    }, expected);
    return product._id;
  }
  const created = await createProduct({ ...expected, categoryId: String(categoryId) });
  product = await Product.findById(created.id).exec();
  if (!product) throw new Error('Không thể tải sản phẩm demo vừa tạo.');
  return product._id;
}

async function ensureVariant(productId: Types.ObjectId, groupId: Types.ObjectId): Promise<Types.ObjectId> {
  const expected = {
    productId: String(productId), sku: SKU, attributes: { 'Chất liệu': 'Mẫu demo', 'Màu sắc': 'Nâu sáng' },
    shippingGroupId: String(groupId), priceVnd: PRODUCT_PRICE_VND.toString(), isActive: true,
  };
  let variant = await Variant.findOne({ sku: SKU }).exec();
  if (variant) {
    resolvePaymentDemoSeedRecordAction({
      productId: String(variant.productId), sku: variant.sku,
      attributes: Object.fromEntries(variant.attributes), shippingGroupId: variant.shippingGroupId ? String(variant.shippingGroupId) : null,
      priceVnd: String(variant.priceVnd), isActive: variant.isActive,
    }, expected);
    return variant._id;
  }
  const created = await createVariant(String(productId), {
    sku: SKU, attributes: expected.attributes, shippingGroupId: String(groupId),
    priceVnd: PRODUCT_PRICE_VND.toString(), isActive: true,
  });
  variant = await Variant.findById(created.id).exec();
  if (!variant) throw new Error('Không thể tải SKU demo vừa tạo.');
  return variant._id;
}

async function ensureRate(localityId: Types.ObjectId, adminId: Types.ObjectId): Promise<void> {
  const expected = {
    localityId: String(localityId), baseFeeVnd: LOCALITY_BASE_FEE_VND.toString(), isServed: true, demoOnly: true,
  };
  let rate = await ShippingRate.findOne({ localityId }).exec();
  if (rate) {
    resolvePaymentDemoSeedRecordAction({
      localityId: String(rate.localityId), baseFeeVnd: String(rate.baseFeeVnd), isServed: rate.isServed, demoOnly: rate.demoOnly,
    }, expected);
    return;
  }
  await mongoose.connection.transaction(async (session) => {
    const current = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).select('_id').session(session).lean().exec();
    if (!current || String(current._id) !== String((await AdministrativeLocality.findById(localityId).session(session).lean().exec())?.catalogVersionId)) {
      throw new Error('Catalogue địa phương đã đổi trong lúc tạo rate demo.');
    }
    await ShippingRate.create([{
      localityId, baseFeeVnd: LOCALITY_BASE_FEE_VND, isServed: true, demoOnly: true,
      revision: 0, createdBy: adminId, updatedBy: adminId,
    }], { session });
    await advanceShippingConfigFence(`locality-rate:${localityId}`, session);
  });
  rate = await ShippingRate.findOne({ localityId }).exec();
  if (!rate) throw new Error('Không thể tải phí nền demo vừa tạo.');
}

async function ensureOpeningStock(variantId: Types.ObjectId, adminId: Types.ObjectId): Promise<void> {
  const actor = { id: adminId, role: 'ADMIN' as const };
  const expectedBalance = await InventoryBalance.findOne({ variantId }).exec();
  if (!expectedBalance) throw new Error('SKU demo chưa có số dư kho khởi tạo.');
  let voucher = await InventoryReceipt.findOne({ kind: 'OPENING_BALANCE', note: OPENING_NOTE }).exec();
  if (voucher) {
    if (voucher.lines.length !== 1 || String(voucher.lines[0]?.variantId) !== String(variantId) ||
        String(voucher.lines[0]?.quantity) !== OPENING_QUANTITY.toString()) {
      throw new Error('Phiếu tồn đầu kỳ demo hiện có không khớp bộ dữ liệu đã duyệt.');
    }
    if (voucher.status === 'DRAFT') {
      await postOpeningBalance(String(voucher._id), actor);
      voucher = await InventoryReceipt.findById(voucher._id).exec();
    }
    else if (voucher.status !== 'POSTED') throw new Error('Phiếu tồn đầu kỳ demo đã bị hủy; không ghi phiếu thay thế.');
  } else if (expectedBalance.openingStatus === 'OPENING_PENDING' && expectedBalance.onHand === 0n && expectedBalance.reserved === 0n) {
    const draft = await createOpeningBalance({
      receivedAt: new Date().toISOString(),
      note: OPENING_NOTE,
      lines: [{ variantId: String(variantId), quantity: OPENING_QUANTITY.toString(), countSource: 'Kiểm kê mẫu demo', note: DEMO_DESCRIPTION }],
    }, actor);
    await postOpeningBalance(draft.id, actor);
    voucher = await InventoryReceipt.findById(draft.id).exec();
  } else {
    throw new Error('Tồn SKU demo đã được khởi tạo nhưng không có phiếu seed khớp; không điều chỉnh số dư.');
  }

  const refreshed = await InventoryBalance.findOne({ variantId }).exec();
  if (!refreshed || refreshed.openingStatus !== 'OPENING_RECORDED' || refreshed.onHand !== OPENING_QUANTITY ||
      refreshed.reserved < 0n || refreshed.reserved > refreshed.onHand || voucher?.status === 'DRAFT') {
    throw new Error('Số dư tồn demo sau seed không khớp bộ dữ liệu mẫu.');
  }
}

async function readDemoCustomerCredentials(): Promise<DemoCustomerCredentials | null> {
  try {
    const value = JSON.parse(await readFile(customerCredentialsPath, 'utf8')) as Partial<DemoCustomerCredentials>;
    if (value.schemaVersion !== 1 || value.databaseName !== 'furniture_payment_demo' ||
        typeof value.email !== 'string' || typeof value.displayName !== 'string' || typeof value.password !== 'string') {
      throw new Error('Tệp credentials CUSTOMER demo hiện có không hợp lệ; không ghi đè.');
    }
    return value as DemoCustomerCredentials;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

async function ensureDemoCustomer(targetMode: 'LOCAL_DEMO' | 'TEST_ONLY'): Promise<string | null> {
  if (targetMode !== 'LOCAL_DEMO') return null;
  const existing = await User.findOne({ email: DEMO_CUSTOMER_EMAIL }).select('role isActive').lean().exec();
  if (existing) {
    if (existing.role !== 'CUSTOMER' || existing.isActive !== true) {
      throw new Error('Tài khoản demo CUSTOMER đã tồn tại nhưng không ở trạng thái mong đợi; không sửa hoặc đặt lại mật khẩu.');
    }
    const stored = await readDemoCustomerCredentials();
    return stored?.email === DEMO_CUSTOMER_EMAIL ? existing.email : null;
  }

  const savedCredentials = await readDemoCustomerCredentials();
  const credentials: DemoCustomerCredentials = savedCredentials ?? {
    schemaVersion: 1,
    databaseName: 'furniture_payment_demo',
    email: DEMO_CUSTOMER_EMAIL,
    displayName: DEMO_CUSTOMER_NAME,
    password: randomBytes(32).toString('base64url'),
  };
  if (credentials.email !== DEMO_CUSTOMER_EMAIL) throw new Error('Credentials CUSTOMER demo không khớp tài khoản seed.');
  if (!savedCredentials) {
    await mkdir(credentialsDirectory, { recursive: true });
    await writeFile(customerCredentialsPath, `${JSON.stringify(credentials, null, 2)}\n`, {
      encoding: 'utf8', mode: 0o600, flag: 'wx',
    });
  }
  await registerCustomer({ email: credentials.email, displayName: credentials.displayName, password: credentials.password });
  return credentials.email;
}

async function main(): Promise<void> {
  dotenv.config({ path: resolve(serverDirectory, '.env') });
  const target = resolvePaymentDemoSeedTarget({
    explicitUri: process.env.PAYMENT_DEMO_MONGODB_URI,
    applicationMongoUri: process.env.MONGODB_URI,
    nodeEnv: process.env.NODE_ENV ?? 'development',
    args: process.argv.slice(2),
    authTestDatabase: process.env.AUTH_TEST_DATABASE,
  });
  const adminIdValue = process.env.PAYMENT_DEMO_ADMIN_ID?.trim();
  if (adminIdValue && !Types.ObjectId.isValid(adminIdValue)) throw new Error('PAYMENT_DEMO_ADMIN_ID is invalid.');

  try {
    await mongoose.connect(target.uri);
    await assertWritableDemoPrimary(target.databaseName);
    await initializeSeedReadiness();
    const adminFilter = adminIdValue
      ? { _id: new Types.ObjectId(adminIdValue), role: 'ADMIN', isActive: true }
      : { role: 'ADMIN', isActive: true, isInitialAdmin: true };
    const adminMatches = await User.find(adminFilter).select('_id').limit(2).lean().exec();
    if (adminMatches.length !== 1) {
      throw new Error('The guarded demo database must contain exactly one selected active ADMIN; bootstrap it in that database first.');
    }
    const adminId = adminMatches[0]!._id;

    await ensureOfficialCatalogue(adminId);
    const locality = await AdministrativeLocality.findOne().sort({ name: 1, sourceLocalityCode: 1 }).exec();
    if (!locality) throw new Error('Official locality catalogue has no locality rows.');
    const groupId = await ensureShippingGroup(adminId);
    await ensureRate(locality._id, adminId);
    const categoryId = await ensureCategory();
    const productId = await ensureProduct(categoryId);
    const variantId = await ensureVariant(productId, groupId);
    await ensureOpeningStock(variantId, adminId);
    const demoCustomerEmail = await ensureDemoCustomer(target.mode);
    console.log(JSON.stringify({
      outcome: 'seeded-or-verified',
      database: target.databaseName,
      mode: target.mode,
      catalogueSourceDocument: DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId,
      locality: locality.name,
      productCode: PRODUCT_CODE,
      sku: SKU,
      demoOnly: true,
      ...(demoCustomerEmail ? { demoCustomerEmail, customerCredentialsPath: 'server/.demo-seed/payment-demo-customer-credentials.local.json' } : {}),
    }));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Payment demo seed failed.');
  process.exitCode = 1;
});
