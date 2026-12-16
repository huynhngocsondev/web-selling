import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Cart from '../models/Cart.js';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { listCommuneWards } from '../shipping/commune-ward-catalog.js';
import { shortEmailAccountPlan } from './local-display-account-plan.js';

// One SKU per order; amounts and shipping fees are never supplied to checkout.
const plan = [
  { customer: 0, slot: 1, sku: 'NX-3115492-01', localityCode: '01' },
  { customer: 0, slot: 2, sku: 'NX-3113321-01', localityCode: '01' },
  { customer: 1, slot: 1, sku: 'NX-3117654-01', localityCode: '79' },
  { customer: 1, slot: 2, sku: 'NX-3104687-01', localityCode: '79' },
  { customer: 2, slot: 1, sku: 'NX-3113198-01', localityCode: '48' },
  { customer: 2, slot: 2, sku: 'NX-3113341-01', localityCode: '48' },
  { customer: 3, slot: 1, sku: 'NX-3116800-01', localityCode: '92' },
  { customer: 3, slot: 2, sku: 'NX-3117793-01', localityCode: '92' },
] as const;
const keyFor = (item: (typeof plan)[number]) =>
  `local-cod-display-20261125-c0${item.customer + 1}-o0${item.slot}`;
const target = 'furniture_dev / loopback:27017 / rs0 / development';
const credentialsPath = join(
  process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
  'Webselling',
  'LocalDisplayAccounts',
  'credentials.local.json',
);
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
dotenv.config();
if (apply && process.env.APPLY_LOCAL_COD_DISPLAY_ORDERS !== 'YES')
  throw new Error('Explicit apply confirmation required.');
if (
  process.env.NODE_ENV !== 'development' ||
  process.env.CLIENT_ORIGIN !== 'http://localhost:5173' ||
  (process.env.PORT && process.env.PORT !== '3000')
)
  throw new Error('Local development origin/port required.');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required.');
const parsed = new URL(uri);
if (
  parsed.protocol !== 'mongodb:' ||
  !['127.0.0.1', 'localhost'].includes(parsed.hostname) ||
  parsed.port !== '27017' ||
  parsed.pathname !== '/furniture_dev' ||
  parsed.searchParams.get('replicaSet') !== 'rs0'
)
  throw new Error('Local furniture_dev/rs0 required.');

function assertOwnerOnly(path: string): void {
  if (process.platform !== 'win32') throw new Error('Expected Windows account credentials.');
  const identity = spawnSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
  const sid = /S-\d+(?:-\d+)+/.exec(identity.stdout ?? '')?.[0];
  if (!sid || identity.status !== 0) throw new Error('Cannot read Windows account SID.');
  const check = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '$a=Get-Acl -LiteralPath $env:CREDENTIAL_TO_CHECK; ' +
        '$r=@($a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]) | Where-Object {$_.AccessControlType -eq "Allow"}); ' +
        'if(!$a.AreAccessRulesProtected -or $r.Count -ne 1 -or $r[0].IdentityReference.Value -ne $env:CREDENTIAL_SID){exit 1}',
    ],
    { encoding: 'utf8', env: { ...process.env, CREDENTIAL_TO_CHECK: path, CREDENTIAL_SID: sid } },
  );
  if (check.status !== 0) throw new Error('Credentials ACL must be owner-only.');
}

type Credentials = {
  schemaVersion: number;
  target: string;
  accounts: Array<{ email: string; role: string; password: string }>;
};
async function readCredentials(): Promise<Credentials> {
  assertOwnerOnly(credentialsPath);
  const record = JSON.parse(await readFile(credentialsPath, 'utf8')) as Credentials;
  if (
    record.schemaVersion !== 1 ||
    record.target !== target ||
    !Array.isArray(record.accounts) ||
    record.accounts.length !== 5 ||
    record.accounts.some((account, index) => {
      const expected = shortEmailAccountPlan[index]!;
      return (
        account.email !== expected.email ||
        account.role !== expected.role ||
        typeof account.password !== 'string' ||
        !account.password
      );
    })
  )
    throw new Error('Credential file does not match the five existing accounts.');
  return record;
}

type Entry = (typeof plan)[number];
type Context = {
  entry: Entry;
  customerId: string;
  variantId: string;
  localityId: string;
  wardCode: string;
  recipientName: string;
};

async function verifyCreated(context: Context): Promise<{ code: string; totalVnd: string } | null> {
  const order = await Order.findOne({
    customerId: context.customerId,
    idempotencyKey: keyFor(context.entry),
  }).exec();
  if (!order) return null;
  const payment = await Payment.findOne({ orderId: order._id }).exec();
  const reservations = await InventoryReservation.find({ orderId: order._id }).exec();
  if (
    order.status !== 'CONFIRMED' ||
    order.deadlinePolicyVersion !== 'COD_V1' ||
    order.items.length !== 1 ||
    String(order.items[0]!.variantId) !== context.variantId ||
    order.items[0]!.sku !== context.entry.sku ||
    order.items[0]!.quantity !== 1n ||
    String(order.shippingAddress.localityId) !== context.localityId ||
    order.shippingAddress.wardCode !== context.wardCode ||
    order.shippingAddress.recipientName !== context.recipientName ||
    order.shippingAddress.phone !== '0000000000' ||
    order.shippingAddress.streetAddress !== `Địa chỉ minh họa ${context.entry.slot}, không giao hàng` ||
    !payment ||
    payment.method !== 'COD' ||
    payment.status !== 'UNPAID' ||
    payment.amountDueVnd !== order.totalVnd ||
    payment.verifiedReceivedAmountVnd !== 0n ||
    reservations.length !== 1 ||
    reservations[0]!.status !== 'ALLOCATED' ||
    reservations[0]!.quantity !== 1n ||
    String(reservations[0]!.variantId) !== context.variantId
  ) {
    throw new Error(`Existing order does not match local COD plan: ${keyFor(context.entry)}.`);
  }
  return { code: order.orderCode, totalVnd: String(order.totalVnd) };
}

class LocalApi {
  private readonly cookies = new Map<string, string>();
  private csrf = '';

  async request<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch(`http://localhost:3000${path}`, {
      method,
      headers: {
        ...(this.cookies.size
          ? { Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') }
          : {}),
        ...(method !== 'GET'
          ? { Origin: 'http://localhost:5173', 'X-CSRF-Token': this.csrf, 'Content-Type': 'application/json' }
          : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
    for (const raw of response.headers.getSetCookie()) {
      const pair = raw.split(';')[0];
      const separator = pair?.indexOf('=') ?? -1;
      if (separator > 0) this.cookies.set(pair!.slice(0, separator), pair!.slice(separator + 1));
    }
    const data = response.status === 204 ? {} : ((await response.json()) as { error?: { code?: string } });
    if (!response.ok) {
      throw new Error(
        `Local API ${method} ${path}: HTTP ${response.status} ${String(data?.error?.code ?? 'UNKNOWN')}.`,
      );
    }
    return data as T;
  }

  async login(email: string, password: string): Promise<void> {
    this.csrf = (await this.request<{ csrfToken: string }>('/api/auth/csrf')).csrfToken;
    const result = await this.request<{ csrfToken: string; user?: { email: string; role: string } }>(
      '/api/auth/login',
      'POST',
      { email, password },
    );
    if (result.user?.email !== email || result.user?.role !== 'CUSTOMER')
      throw new Error('Wrong login identity or role.');
    this.csrf = result.csrfToken;
  }

  async logout(): Promise<void> {
    if (this.csrf) await this.request('/api/auth/logout', 'POST');
  }
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 8_000 });
try {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (
    hello.setName !== 'rs0' ||
    hello.isWritablePrimary !== true ||
    mongoose.connection.name !== 'furniture_dev'
  ) {
    throw new Error('Expected local writable PRIMARY.');
  }
  const credentials = await readCredentials();
  const users = await User.find({ email: { $in: shortEmailAccountPlan.map(({ email }) => email) } }).exec();
  if (
    users.length !== 5 ||
    (await User.countDocuments().exec()) !== 6 ||
    users.some(
      (user) =>
        !user.isActive ||
        user.role !== shortEmailAccountPlan.find((account) => account.email === user.email)?.role,
    ) ||
    (await User.countDocuments({ role: 'ADMIN', isActive: true }).exec()) !== 1
  ) {
    throw new Error('Account baseline changed.');
  }
  const contexts: Context[] = [];
  for (const entry of plan) {
    const account = shortEmailAccountPlan[entry.customer]!;
    if (account.role !== 'CUSTOMER') throw new Error('STAFF cannot place orders.');
    const user = users.find((item) => item.email === account.email)!;
    const variant = await Variant.findOne({
      sku: entry.sku,
      isActive: true,
      isArchived: { $ne: true },
    }).exec();
    if (
      !variant ||
      typeof variant.priceVnd !== 'bigint' ||
      variant.priceVnd < 0n ||
      !variant.shippingGroupId
    ) {
      throw new Error(`SKU unavailable: ${entry.sku}.`);
    }
    const product = await Product.findById(variant.productId).exec();
    const group = await ShippingGroup.findById(variant.shippingGroupId).exec();
    if (
      !product ||
      product.businessStatus !== 'ACTIVE' ||
      product.isArchived ||
      !group?.isActive ||
      !group.demoOnly
    ) {
      throw new Error(`Product/group not available: ${entry.sku}.`);
    }
    const balance = await InventoryBalance.findOne({ variantId: variant._id }).exec();
    if (!balance || balance.openingStatus !== 'OPENING_RECORDED' || balance.onHand - balance.reserved < 1n) {
      throw new Error(`Insufficient available stock: ${entry.sku}.`);
    }
    const locality = await AdministrativeLocality.findOne({ sourceLocalityCode: entry.localityCode }).exec();
    const rate = locality ? await ShippingRate.findOne({ localityId: locality._id }).exec() : null;
    const ward = listCommuneWards(entry.localityCode)?.[0];
    if (!locality || !rate?.isServed || !rate.demoOnly || !ward)
      throw new Error(`Local shipping configuration missing: ${entry.localityCode}.`);
    contexts.push({
      entry,
      customerId: String(user._id),
      variantId: String(variant._id),
      localityId: String(locality._id),
      wardCode: ward.code,
      recipientName: account.displayName,
    });
  }
  const matching = await Order.find({ idempotencyKey: { $in: plan.map(keyFor) } }).exec();
  if (
    (await Order.countDocuments().exec()) !== matching.length ||
    matching.some(
      (order) =>
        !contexts.some(
          (context) =>
            String(order.customerId) === context.customerId && order.idempotencyKey === keyFor(context.entry),
        ),
    )
  ) {
    throw new Error('Unexpected existing orders; refusing to add demo orders.');
  }
  for (const context of contexts) await verifyCreated(context);
  for (let index = 0; index < 4; index++) {
    const customerId = contexts.find((context) => context.entry.customer === index)!.customerId;
    const next = contexts.find(
      (context) =>
        context.entry.customer === index &&
        !matching.some((order) => order.idempotencyKey === keyFor(context.entry)),
    )?.entry;
    const cart = await Cart.findOne({ userId: customerId, ownerType: 'CUSTOMER', state: 'ACTIVE' }).exec();
    if (
      cart?.items.length &&
      (!next ||
        cart.items.length !== 1 ||
        String(cart.items[0]!.variantId) !== contexts.find((context) => context.entry === next)!.variantId ||
        cart.items[0]!.quantity !== 1n)
    ) {
      throw new Error('A CUSTOMER cart contains items outside the next planned order.');
    }
  }
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      existing: matching.length,
      planned: contexts.map(({ entry }) => ({
        email: shortEmailAccountPlan[entry.customer]!.email,
        order: entry.slot,
        sku: entry.sku,
        quantity: 1,
        localityCode: entry.localityCode,
      })),
    }),
  );
  if (apply) {
    for (let index = 0; index < 4; index++) {
      const account = shortEmailAccountPlan[index]!;
      const api = new LocalApi();
      const pending = contexts.filter(
        (context) =>
          context.entry.customer === index &&
          !matching.some((order) => order.idempotencyKey === keyFor(context.entry)),
      );
      if (!pending.length) continue;
      try {
        await api.login(account.email, credentials.accounts[index]!.password);
        const localities = await api.request<{
          localities: { id: string; code: string; available: boolean }[];
        }>('/api/checkout/localities');
        for (const context of pending) {
          const existing = await verifyCreated(context);
          if (existing) continue;
          const cart = await api.request<SeedCart>('/api/cart');
          if (
            cart.owner !== 'CUSTOMER' ||
            cart.items.length > 1 ||
            (cart.items.length === 1 &&
              (cart.items[0].variantId !== context.variantId || cart.items[0].quantity !== '1'))
          ) {
            throw new Error('Cart changed during order placement; stopped.');
          }
          const filled =
            cart.items.length === 1
              ? cart
              : await api.request<SeedCart>(`/api/cart/items/${context.variantId}`, 'PUT', {
                  expectedOwner: 'CUSTOMER',
                  expectedCartId: cart.cartId,
                  expectedVersion: cart.version,
                  quantity: '1',
                });
          const locality = localities.localities?.find(
            (row) =>
              row.code === context.entry.localityCode && row.id === context.localityId && row.available,
          );
          if (!locality) throw new Error('Locality became unavailable.');
          const wards = await api.request<{ wards: { code: string }[] }>(
            `/api/checkout/wards?provinceCode=${context.entry.localityCode}`,
          );
          if (!wards.wards?.some((ward) => ward.code === context.wardCode))
            throw new Error('Ward became unavailable.');
          const quoteRequest = {
            expectedCartId: filled.cartId,
            expectedCartVersion: filled.version,
            recipientName: context.recipientName,
            phone: '0000000000',
            streetAddress: `Địa chỉ minh họa ${context.entry.slot}, không giao hàng`,
            localityId: context.localityId,
            wardCode: context.wardCode,
          };
          const quote = await api.request<{
            cartId: string;
            lines: SeedCart['items'];
            locality?: { id: string; demoOnly: boolean };
            quoteFingerprint: string;
          }>('/api/checkout/quote', 'POST', quoteRequest);
          if (
            quote.cartId !== filled.cartId ||
            quote.lines?.length !== 1 ||
            quote.lines[0].variantId !== context.variantId ||
            quote.lines[0].quantity !== '1' ||
            quote.locality?.demoOnly !== true ||
            quote.locality?.id !== context.localityId
          ) {
            throw new Error('Backend quote does not match planned SKU/locality.');
          }
          const placement = await api.request<{ order?: { status: string }; payment?: { status: string } }>(
            '/api/orders',
            'POST',
            {
              ...quoteRequest,
              quoteFingerprint: quote.quoteFingerprint,
              method: 'COD',
              idempotencyKey: keyFor(context.entry),
            },
          );
          const saved = await verifyCreated(context);
          if (!saved || placement.order?.status !== 'CONFIRMED' || placement.payment?.status !== 'UNPAID') {
            throw new Error('Order or payment readback failed; inspect before retry.');
          }
          console.log(
            JSON.stringify({
              email: account.email,
              order: context.entry.slot,
              orderCode: saved.code,
              totalVnd: saved.totalVnd,
              status: 'CONFIRMED',
              payment: 'UNPAID',
            }),
          );
        }
      } finally {
        await api
          .logout()
          .catch(() => console.warn(`Logout incomplete for ${account.email}; no order retry performed.`));
      }
    }
  }
} finally {
  await mongoose.disconnect();
}

type SeedCart = {
  owner: string;
  cartId: string;
  version: number;
  items: { variantId: string; quantity: string }[];
};
