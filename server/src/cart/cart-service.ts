import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { config } from '../config.js';
import Cart, { type CartDocument, type CartItemRecord } from '../models/Cart.js';
import Category from '../models/Category.js';
import InventoryBalance from '../models/InventoryBalance.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { normalizeStoredVariantAttributes } from '../catalog/variant-attributes.js';
import {
  cartConflict,
  cartContextChanged,
  cartInvalid,
  cartItemLimit,
  cartItemNotSellable,
  cartNotFound,
  cartStockLimit,
  cartStockUnavailable,
  cartUnavailable,
  guestCartContextStale,
} from './cart-errors.js';
import {
  serializeCartSnapshot,
  type CartDto,
  type CartLineDto,
  type CartAvailabilityState,
} from './cart-dto.js';
import {
  MAX_CART_QUANTITY,
  parseCartId,
  parseCartOwner,
  parseCartQuantity,
  parseCartVariantId,
  parseCartVersion,
} from './cart-validation.js';

const MILLISECONDS_PER_DAY = 86_400_000;
const MERGED_TOMBSTONE_CLEANUP_MS = 24 * 60 * 60 * 1000;
const GUEST_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface GuestCartResult {
  dto: CartDto;
  cookie?: { token: string; expiresAt: Date };
}

export interface CartItemMutation {
  expectedOwner: unknown;
  expectedCartId: unknown;
  expectedVersion: unknown;
  quantity?: unknown;
  variantId: unknown;
}

export interface CartBatchItemMutation {
  variantId: string;
  quantity: bigint;
}

export interface CartBatchMutation {
  expectedOwner: unknown;
  expectedCartId: unknown;
  expectedVersion: unknown;
  items: CartBatchItemMutation[];
}

export interface CartMutationResult extends GuestCartResult {
  changed: boolean;
}

export type CartMutationOperation =
  | 'GUEST_PUT'
  | 'GUEST_DELETE'
  | 'CUSTOMER_PUT'
  | 'CUSTOMER_DELETE'
  | 'GUEST_BATCH_PUT'
  | 'CUSTOMER_BATCH_PUT';

export interface CartServiceTestHooks {
  beforeMerge?: () => Promise<void>;
  beforeMutationWrite?: (operation: CartMutationOperation) => Promise<void>;
}

let cartServiceTestHooks: CartServiceTestHooks = {};

export function setCartServiceTestHooks(hooks: CartServiceTestHooks): () => void {
  const previous = cartServiceTestHooks;
  cartServiceTestHooks = hooks;
  return () => {
    cartServiceTestHooks = previous;
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

interface CartVariantRecord {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  attributes: Map<string, string> | Record<string, string>;
  attributeLabels: Map<string, string> | Record<string, string>;
  priceVnd: bigint | null;
  isActive: boolean;
  isArchived: boolean;
}

interface CartProductRecord {
  _id: Types.ObjectId;
  categoryId: Types.ObjectId;
  name: string;
  slug: string;
  businessStatus: 'ACTIVE' | 'DISCONTINUED';
  isArchived: boolean;
  images: Array<{ url: string; altText: string }>;
}

interface CartCategoryRecord {
  _id: Types.ObjectId;
  parentId: Types.ObjectId | null;
  isActive: boolean;
  isArchived: boolean;
}

interface CartBalanceRecord {
  variantId: Types.ObjectId;
  onHand: bigint;
  reserved: bigint;
  openingStatus: 'OPENING_PENDING' | 'OPENING_RECORDED';
}

function guestTokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function newGuestToken(): string {
  return randomBytes(32).toString('base64url');
}

function deadlineFrom(now: Date): Date {
  return new Date(now.getTime() + config.guestCartInactivityDays * MILLISECONDS_PER_DAY);
}

function mapAttributes(
  value: Map<string, string> | Record<string, string> | undefined,
): Record<string, string> {
  if (!value) return {};
  const entries = value instanceof Map ? [...value.entries()] : Object.entries(value);
  return Object.fromEntries(
    entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

function mapAttributeLabels(
  labels: Map<string, string> | Record<string, string> | undefined,
  attributes: Map<string, string> | Record<string, string> | undefined,
): Record<string, string> {
  return normalizeStoredVariantAttributes(attributes, labels).attributeLabels;
}

function copyCartItem(item: CartItemRecord): CartItemRecord {
  return {
    variantId: new Types.ObjectId(String(item.variantId)),
    quantity: BigInt(item.quantity),
    skuSnapshot: item.skuSnapshot,
    productNameSnapshot: item.productNameSnapshot,
    productSlugSnapshot: item.productSlugSnapshot,
    variantAttributesSnapshot: new Map(Object.entries(mapAttributes(item.variantAttributesSnapshot))),
    variantAttributeLabelsSnapshot: new Map(
      Object.entries(mapAttributeLabels(item.variantAttributeLabelsSnapshot, item.variantAttributesSnapshot)),
    ),
    priceAtAddVnd: BigInt(item.priceAtAddVnd),
    addedAt: new Date(item.addedAt),
    updatedAt: new Date(item.updatedAt),
  };
}

async function createGuestCart(now: Date, reset: boolean): Promise<GuestCartResult> {
  const token = newGuestToken();
  const expiresAt = deadlineFrom(now);
  const cart = await Cart.create({
    ownerType: 'GUEST',
    guestTokenHash: guestTokenHash(token),
    state: 'ACTIVE',
    items: [],
    version: 0,
    expiresAt,
  });
  return {
    dto: await cartDto(cart, reset),
    cookie: { token, expiresAt },
  };
}

async function activeGuestCart(token: string | undefined, now: Date): Promise<GuestCartResult> {
  if (!token) return createGuestCart(now, false);
  if (!GUEST_TOKEN_PATTERN.test(token)) return createGuestCart(now, true);

  let cart = await Cart.findOne({ ownerType: 'GUEST', guestTokenHash: guestTokenHash(token) }).exec();
  if (!cart) return createGuestCart(now, true);

  if (cart.state === 'ACTIVE' && cart.expiresAt && cart.expiresAt.getTime() <= now.getTime()) {
    await Cart.updateOne(
      { _id: cart._id, ownerType: 'GUEST', state: 'ACTIVE', expiresAt: { $lte: now } },
      { $set: { state: 'EXPIRED' }, $inc: { version: 1 } },
    ).exec();
    cart = await Cart.findById(cart._id).exec();
  }

  if (!cart || cart.state !== 'ACTIVE' || !cart.expiresAt || cart.expiresAt.getTime() <= now.getTime()) {
    return createGuestCart(now, true);
  }

  return { dto: await cartDto(cart), cookie: undefined };
}

async function resolveGuestMutation(token: string | undefined, now: Date): Promise<CartDocument> {
  if (!token || !GUEST_TOKEN_PATTERN.test(token)) throw guestCartContextStale();
  const cart = await Cart.findOne({ ownerType: 'GUEST', guestTokenHash: guestTokenHash(token) }).exec();
  if (!cart || cart.state !== 'ACTIVE' || !cart.expiresAt || cart.expiresAt.getTime() <= now.getTime()) {
    if (cart?.state === 'ACTIVE' && cart.expiresAt && cart.expiresAt.getTime() <= now.getTime()) {
      await Cart.updateOne(
        { _id: cart._id, ownerType: 'GUEST', state: 'ACTIVE', expiresAt: { $lte: now } },
        { $set: { state: 'EXPIRED' }, $inc: { version: 1 } },
      ).exec();
    }
    throw guestCartContextStale();
  }
  return cart;
}

async function readCatalogVariant(variantId: string): Promise<
  | {
      variant: CartVariantRecord;
      product?: CartProductRecord;
      categoryVisible: boolean;
    }
  | undefined
> {
  const variantDocument = await Variant.findById(variantId).exec();
  if (!variantDocument) return undefined;
  const variant: CartVariantRecord = {
    _id: variantDocument._id,
    productId: variantDocument.productId,
    sku: variantDocument.sku,
    attributes: variantDocument.attributes as Map<string, string> | Record<string, string>,
    attributeLabels: variantDocument.attributeLabels as Map<string, string> | Record<string, string>,
    priceVnd:
      typeof variantDocument.priceVnd === 'bigint' && variantDocument.priceVnd >= 0n
        ? variantDocument.priceVnd
        : null,
    isActive: variantDocument.isActive,
    isArchived: variantDocument.isArchived === true,
  };
  const product = await Product.findById(variant.productId)
    .select('_id categoryId name slug businessStatus images isArchived')
    .lean<CartProductRecord | null>()
    .exec();
  if (!product) return { variant, categoryVisible: false };

  const categories = await Category.find()
    .select('_id parentId isActive isArchived')
    .lean<CartCategoryRecord[]>()
    .exec();
  const byId = new Map(categories.map((category) => [String(category._id), category]));
  let currentId: Types.ObjectId | null = product.categoryId;
  let visible = true;
  const visited = new Set<string>();
  while (currentId) {
    const id = String(currentId);
    if (visited.has(id)) {
      visible = false;
      break;
    }
    visited.add(id);
    const category = byId.get(id);
    if (!category || !category.isActive || category.isArchived === true) {
      visible = false;
      break;
    }
    currentId = category.parentId;
  }
  return { variant, product, categoryVisible: visible };
}

export async function assertCanIncreaseCartLine(
  variantId: string,
  quantityInCart: bigint,
  targetQuantity: bigint,
): Promise<void> {
  const requestedAdditional = targetQuantity - quantityInCart;
  if (requestedAdditional <= 0n) return;

  const current = await readCatalogVariant(variantId);
  const unavailableDetails = {
    variantId,
    currentAvailableQuantity: null,
    quantityInCart: quantityInCart.toString(),
    requestedAdditionalQuantity: requestedAdditional.toString(),
    maximumAdditionalQuantity: null,
  } as const;
  if (
    !current ||
    !current.product ||
    !current.categoryVisible ||
    current.product.isArchived === true ||
    current.product.businessStatus !== 'ACTIVE' ||
    current.variant.isArchived ||
    !current.variant.isActive
  ) {
    throw cartItemNotSellable('Sản phẩm hoặc biến thể hiện không còn được bán.', unavailableDetails);
  }
  if (current.variant.priceVnd === null) {
    throw cartItemNotSellable('Giá biến thể hiện chưa hợp lệ.', unavailableDetails);
  }

  const balance = await InventoryBalance.findOne({ variantId: current.variant._id })
    .select('onHand reserved openingStatus')
    .exec();
  if (!balance || balance.openingStatus !== 'OPENING_RECORDED') {
    throw cartStockUnavailable(unavailableDetails);
  }

  const available = BigInt(balance.onHand) - BigInt(balance.reserved);
  const maximumAdditional = available > quantityInCart ? available - quantityInCart : 0n;
  if (targetQuantity > available) {
    throw cartStockLimit({
      variantId,
      currentAvailableQuantity: available.toString(),
      quantityInCart: quantityInCart.toString(),
      requestedAdditionalQuantity: requestedAdditional.toString(),
      maximumAdditionalQuantity: maximumAdditional.toString(),
    });
  }
}

function snapshotLine(
  item: CartItemRecord,
  state: CartAvailabilityState,
  statusMessage: string,
): CartLineDto {
  return {
    variantId: String(item.variantId),
    image: null,
    sku: item.skuSnapshot,
    productName: item.productNameSnapshot,
    productSlug: item.productSlugSnapshot,
    variantAttributes: mapAttributes(item.variantAttributesSnapshot),
    variantAttributeLabels: mapAttributeLabels(
      item.variantAttributeLabelsSnapshot,
      item.variantAttributesSnapshot,
    ),
    quantity: item.quantity.toString(),
    unitPriceVnd: null,
    lineTotalVnd: null,
    priceAtAddVnd: item.priceAtAddVnd.toString(),
    availability: { state, availableQuantity: null },
    statusMessage,
  };
}

async function resolveLine(item: CartItemRecord): Promise<CartLineDto> {
  const current = await readCatalogVariant(String(item.variantId));
  if (!current) return snapshotLine(item, 'VARIANT_MISSING', 'Biến thể sản phẩm hiện không còn khả dụng.');
  if (!current.product) return snapshotLine(item, 'VARIANT_MISSING', 'Sản phẩm hiện không còn khả dụng.');
  if (!current.categoryVisible)
    return snapshotLine(item, 'CATEGORY_UNAVAILABLE', 'Sản phẩm hiện không khả dụng.');
  if (current.product.isArchived) return snapshotLine(item, 'PRODUCT_ARCHIVED', 'Sản phẩm đã được lưu trữ.');
  if (current.product.businessStatus !== 'ACTIVE') {
    return snapshotLine(item, 'PRODUCT_DISCONTINUED', 'Sản phẩm đã ngừng kinh doanh.');
  }
  if (current.variant.isArchived) return snapshotLine(item, 'VARIANT_ARCHIVED', 'SKU này đã được lưu trữ.');
  if (!current.variant.isActive)
    return snapshotLine(item, 'VARIANT_INACTIVE', 'Biến thể này hiện không khả dụng.');

  const balanceDocument = await InventoryBalance.findOne({ variantId: current.variant._id })
    .select('onHand reserved openingStatus')
    .exec();
  const balance: CartBalanceRecord | undefined = balanceDocument
    ? {
        variantId: balanceDocument.variantId,
        onHand: BigInt(balanceDocument.onHand),
        reserved: BigInt(balanceDocument.reserved),
        openingStatus: balanceDocument.openingStatus,
      }
    : undefined;
  let state: CartAvailabilityState = 'AVAILABLE';
  let availableQuantity: string | null = null;
  let statusMessage: string | null = null;
  if (!balance || balance.openingStatus !== 'OPENING_RECORDED') {
    state = 'STOCK_NOT_INITIALIZED';
    statusMessage = 'Số lượng tồn kho chưa được xác nhận.';
  } else {
    const available = balance.onHand - balance.reserved;
    availableQuantity = available.toString();
    if (item.quantity > available) {
      state = 'INSUFFICIENT_STOCK';
      statusMessage = 'Số lượng đã chọn vượt quá lượng hiện có.';
    }
  }

  const validPrice = current.variant.priceVnd;
  const unitPriceVnd = validPrice?.toString() ?? null;
  const lineTotalVnd = validPrice === null ? null : (validPrice * item.quantity).toString();
  return {
    variantId: String(item.variantId),
    image: current.product.images[0] ? { ...current.product.images[0] } : null,
    sku: current.variant.sku,
    productName: current.product.name,
    productSlug: current.product.slug,
    variantAttributes: mapAttributes(current.variant.attributes),
    variantAttributeLabels: mapAttributeLabels(current.variant.attributeLabels, current.variant.attributes),
    quantity: item.quantity.toString(),
    unitPriceVnd,
    lineTotalVnd,
    priceAtAddVnd: item.priceAtAddVnd.toString(),
    availability: { state, availableQuantity },
    statusMessage: validPrice === null ? 'Giá hiện tại chưa khả dụng.' : statusMessage,
  };
}

async function cartDto(cart: CartDocument, guestReset = false): Promise<CartDto> {
  const lines = await Promise.all(cart.items.map((item) => resolveLine(item)));
  return serializeCartSnapshot(cart, lines, guestReset);
}

export async function getGuestCart(token: string | undefined): Promise<GuestCartResult> {
  return activeGuestCart(token, new Date(Date.now()));
}

export async function getCustomerCart(userId: string): Promise<GuestCartResult> {
  if (!Types.ObjectId.isValid(userId)) throw cartInvalid('Tài khoản hiện tại không hợp lệ.');
  const ownerId = new Types.ObjectId(userId);
  let cart = await Cart.findOne({ ownerType: 'CUSTOMER', userId: ownerId, state: 'ACTIVE' }).exec();
  if (!cart) {
    try {
      cart = await Cart.create({
        ownerType: 'CUSTOMER',
        userId: ownerId,
        state: 'ACTIVE',
        items: [],
        version: 0,
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      cart = await Cart.findOne({ ownerType: 'CUSTOMER', userId: ownerId, state: 'ACTIVE' }).exec();
      if (!cart) throw error;
    }
  }
  return { dto: await cartDto(cart) };
}

function parseMutationContext(input: CartItemMutation): {
  cartId: string;
  version: number;
  owner: 'GUEST' | 'CUSTOMER';
  variantId: string;
} {
  return {
    owner: parseCartOwner(input.expectedOwner),
    cartId: parseCartId(input.expectedCartId),
    version: parseCartVersion(input.expectedVersion),
    variantId: parseCartVariantId(input.variantId),
  };
}

function assertContext(
  cart: CartDocument,
  expectedOwner: 'GUEST' | 'CUSTOMER',
  expectedCartId: string,
): void {
  if (expectedOwner !== cart.ownerType || expectedCartId !== String(cart._id)) throw cartContextChanged();
}

async function createSnapshotItem(variantId: string, quantity: bigint, now: Date): Promise<CartItemRecord> {
  const current = await readCatalogVariant(variantId);
  if (
    !current ||
    !current.product ||
    !current.categoryVisible ||
    current.product.isArchived === true ||
    current.product.businessStatus !== 'ACTIVE' ||
    current.variant.isArchived ||
    !current.variant.isActive
  ) {
    throw cartNotFound('Sản phẩm hoặc biến thể hiện không còn được bán.');
  }
  if (current.variant.priceVnd === null) throw cartNotFound('Giá biến thể hiện chưa hợp lệ.');
  return {
    variantId: new Types.ObjectId(variantId),
    quantity,
    skuSnapshot: current.variant.sku,
    productNameSnapshot: current.product.name,
    productSlugSnapshot: current.product.slug,
    variantAttributesSnapshot: new Map(Object.entries(mapAttributes(current.variant.attributes))),
    variantAttributeLabelsSnapshot: new Map(
      Object.entries(mapAttributeLabels(current.variant.attributeLabels, current.variant.attributes)),
    ),
    priceAtAddVnd: current.variant.priceVnd,
    addedAt: now,
    updatedAt: now,
  };
}

async function writeGuestCart(
  cart: CartDocument,
  token: string,
  items: CartItemRecord[],
  expectedVersion: number,
  now: Date,
): Promise<CartDocument> {
  const expiresAt = deadlineFrom(now);
  const result = await Cart.updateOne(
    {
      _id: cart._id,
      ownerType: 'GUEST',
      state: 'ACTIVE',
      guestTokenHash: guestTokenHash(token),
      version: expectedVersion,
      expiresAt: { $gt: now },
    },
    { $set: { items, expiresAt, updatedAt: now }, $inc: { version: 1 } },
    { runValidators: true },
  ).exec();
  if (result.modifiedCount !== 1) {
    const latest = await Cart.findById(cart._id).exec();
    if (
      !latest ||
      latest.state !== 'ACTIVE' ||
      !latest.expiresAt ||
      latest.expiresAt.getTime() <= now.getTime()
    ) {
      throw guestCartContextStale();
    }
    throw cartConflict();
  }
  const updated = await Cart.findById(cart._id).exec();
  if (!updated) throw guestCartContextStale();
  return updated;
}

async function writeCustomerCart(
  cart: CartDocument,
  userId: string,
  items: CartItemRecord[],
  expectedVersion: number,
  now: Date,
): Promise<CartDocument> {
  const result = await Cart.updateOne(
    {
      _id: cart._id,
      ownerType: 'CUSTOMER',
      userId: new Types.ObjectId(userId),
      state: 'ACTIVE',
      version: expectedVersion,
    },
    { $set: { items, updatedAt: now }, $inc: { version: 1 } },
    { runValidators: true },
  ).exec();
  if (result.modifiedCount !== 1) {
    const latest = await Cart.findOne({ _id: cart._id, ownerType: 'CUSTOMER', userId }).exec();
    if (!latest) throw cartContextChanged();
    throw cartConflict();
  }
  const updated = await Cart.findById(cart._id).exec();
  if (!updated) throw cartContextChanged();
  return updated;
}

export async function putGuestCartItem(
  token: string | undefined,
  input: CartItemMutation,
): Promise<CartMutationResult> {
  const context = parseMutationContext(input);
  const quantity = parseCartQuantity(input.quantity);
  const now = new Date(Date.now());
  const cart = await resolveGuestMutation(token, now);
  assertContext(cart, context.owner, context.cartId);
  if (cart.version !== context.version) throw cartConflict();

  const index = cart.items.findIndex((item) => String(item.variantId) === context.variantId);
  const prior = index >= 0 ? cart.items[index] : undefined;
  if (prior?.quantity === quantity) return { dto: await cartDto(cart), changed: false };
  await assertCanIncreaseCartLine(context.variantId, prior?.quantity ?? 0n, quantity);

  const next = cart.items.map(copyCartItem);
  if (prior) {
    const current = next[index];
    if (!current) throw cartConflict();
    next[index] = { ...current, quantity, updatedAt: now };
  } else {
    if (next.length >= 100) throw cartItemLimit();
    next.push(await createSnapshotItem(context.variantId, quantity, now));
  }
  await cartServiceTestHooks.beforeMutationWrite?.('GUEST_PUT');
  const updated = await writeGuestCart(cart, token!, next, context.version, now);
  return {
    dto: await cartDto(updated),
    cookie: { token: token!, expiresAt: updated.expiresAt! },
    changed: true,
  };
}

export async function deleteGuestCartItem(
  token: string | undefined,
  input: CartItemMutation,
): Promise<CartMutationResult> {
  const context = parseMutationContext(input);
  const now = new Date(Date.now());
  const cart = await resolveGuestMutation(token, now);
  assertContext(cart, context.owner, context.cartId);
  if (cart.version !== context.version) throw cartConflict();
  const next = cart.items.filter((item) => String(item.variantId) !== context.variantId).map(copyCartItem);
  if (next.length === cart.items.length) return { dto: await cartDto(cart), changed: false };
  await cartServiceTestHooks.beforeMutationWrite?.('GUEST_DELETE');
  const updated = await writeGuestCart(cart, token!, next, context.version, now);
  return {
    dto: await cartDto(updated),
    cookie: { token: token!, expiresAt: updated.expiresAt! },
    changed: true,
  };
}

async function resolveCustomerCart(userId: string, cartId: string): Promise<CartDocument> {
  if (!Types.ObjectId.isValid(userId)) throw cartContextChanged();
  const cart = await Cart.findOne({
    _id: cartId,
    ownerType: 'CUSTOMER',
    userId: new Types.ObjectId(userId),
    state: 'ACTIVE',
  }).exec();
  if (!cart) throw cartContextChanged();
  return cart;
}

export async function putCustomerCartItem(
  userId: string,
  input: CartItemMutation,
): Promise<CartMutationResult> {
  const context = parseMutationContext(input);
  const quantity = parseCartQuantity(input.quantity);
  if (context.owner !== 'CUSTOMER') throw cartContextChanged();
  const cart = await resolveCustomerCart(userId, context.cartId);
  if (cart.version !== context.version) throw cartConflict();
  const now = new Date(Date.now());
  const index = cart.items.findIndex((item) => String(item.variantId) === context.variantId);
  const prior = index >= 0 ? cart.items[index] : undefined;
  if (prior?.quantity === quantity) return { dto: await cartDto(cart), changed: false };
  await assertCanIncreaseCartLine(context.variantId, prior?.quantity ?? 0n, quantity);

  const next = cart.items.map(copyCartItem);
  if (prior) {
    const current = next[index];
    if (!current) throw cartConflict();
    next[index] = { ...current, quantity, updatedAt: now };
  } else {
    if (next.length >= 100) throw cartItemLimit();
    next.push(await createSnapshotItem(context.variantId, quantity, now));
  }
  await cartServiceTestHooks.beforeMutationWrite?.('CUSTOMER_PUT');
  const updated = await writeCustomerCart(cart, userId, next, context.version, now);
  return { dto: await cartDto(updated), changed: true };
}

export async function deleteCustomerCartItem(
  userId: string,
  input: CartItemMutation,
): Promise<CartMutationResult> {
  const context = parseMutationContext(input);
  if (context.owner !== 'CUSTOMER') throw cartContextChanged();
  const cart = await resolveCustomerCart(userId, context.cartId);
  if (cart.version !== context.version) throw cartConflict();
  const next = cart.items.filter((item) => String(item.variantId) !== context.variantId).map(copyCartItem);
  if (next.length === cart.items.length) return { dto: await cartDto(cart), changed: false };
  await cartServiceTestHooks.beforeMutationWrite?.('CUSTOMER_DELETE');
  const updated = await writeCustomerCart(cart, userId, next, context.version, new Date(Date.now()));
  return { dto: await cartDto(updated), changed: true };
}

function parseBatchContext(input: CartBatchMutation): {
  owner: 'GUEST' | 'CUSTOMER';
  cartId: string;
  version: number;
} {
  return {
    owner: parseCartOwner(input.expectedOwner),
    cartId: parseCartId(input.expectedCartId),
    version: parseCartVersion(input.expectedVersion),
  };
}

async function applyCartBatchItems(
  cart: CartDocument,
  updates: CartBatchItemMutation[],
  now: Date,
): Promise<{ items: CartItemRecord[]; changed: boolean }> {
  const items = cart.items.map(copyCartItem);
  let changed = false;
  for (const update of updates) {
    const index = items.findIndex((item) => String(item.variantId) === update.variantId);
    const prior = index >= 0 ? items[index] : undefined;
    if (!prior) throw cartNotFound('Biến thể này không còn trong giỏ hàng.');
    if (prior.quantity === update.quantity) continue;
    if (update.quantity > prior.quantity)
      await assertCanIncreaseCartLine(update.variantId, prior.quantity, update.quantity);
    items[index] = { ...prior, quantity: update.quantity, updatedAt: now };
    changed = true;
  }
  return { items, changed };
}

export async function putGuestCartItems(
  token: string | undefined,
  input: CartBatchMutation,
): Promise<CartMutationResult> {
  const context = parseBatchContext(input);
  if (context.owner !== 'GUEST') throw cartContextChanged();
  const now = new Date(Date.now());
  const cart = await resolveGuestMutation(token, now);
  assertContext(cart, context.owner, context.cartId);
  if (cart.version !== context.version) throw cartConflict();
  const result = await applyCartBatchItems(cart, input.items, now);
  if (!result.changed) return { dto: await cartDto(cart), changed: false };
  await cartServiceTestHooks.beforeMutationWrite?.('GUEST_BATCH_PUT');
  const updated = await writeGuestCart(cart, token!, result.items, context.version, now);
  return {
    dto: await cartDto(updated),
    cookie: { token: token!, expiresAt: updated.expiresAt! },
    changed: true,
  };
}

export async function putCustomerCartItems(
  userId: string,
  input: CartBatchMutation,
): Promise<CartMutationResult> {
  const context = parseBatchContext(input);
  if (context.owner !== 'CUSTOMER') throw cartContextChanged();
  const cart = await resolveCustomerCart(userId, context.cartId);
  if (cart.version !== context.version) throw cartConflict();
  const now = new Date(Date.now());
  const result = await applyCartBatchItems(cart, input.items, now);
  if (!result.changed) return { dto: await cartDto(cart), changed: false };
  await cartServiceTestHooks.beforeMutationWrite?.('CUSTOMER_BATCH_PUT');
  const updated = await writeCustomerCart(cart, userId, result.items, context.version, now);
  return { dto: await cartDto(updated), changed: true };
}

export async function mergeGuestCartIntoCustomer(userId: string, token: string | undefined): Promise<void> {
  if (!Types.ObjectId.isValid(userId) || !token || !GUEST_TOKEN_PATTERN.test(token)) return;
  const ownerId = new Types.ObjectId(userId);
  const tokenHash = guestTokenHash(token);
  const now = new Date(Date.now());

  const mergeOnce = () =>
    mongoose.connection.transaction(async (session) => {
      const user = await User.findById(ownerId).select('_id role isActive').session(session).lean().exec();
      if (!user || !user.isActive || user.role !== 'CUSTOMER') return;

      const guest = await Cart.findOne({ ownerType: 'GUEST', guestTokenHash: tokenHash })
        .session(session)
        .exec();
      if (!guest || guest.state !== 'ACTIVE' || !guest.expiresAt) return;
      if (guest.expiresAt.getTime() <= now.getTime()) {
        await Cart.updateOne(
          {
            _id: guest._id,
            ownerType: 'GUEST',
            state: 'ACTIVE',
            version: guest.version,
            expiresAt: { $lte: now },
          },
          { $set: { state: 'EXPIRED' }, $inc: { version: 1 } },
          { session },
        ).exec();
        return;
      }
      if (guest.items.length === 0) return;

      const existingCustomer = await Cart.findOne({ ownerType: 'CUSTOMER', userId: ownerId, state: 'ACTIVE' })
        .session(session)
        .exec();
      let customer: CartDocument;
      if (existingCustomer) {
        customer = existingCustomer;
      } else {
        const [created] = await Cart.create(
          [
            {
              ownerType: 'CUSTOMER',
              userId: ownerId,
              state: 'ACTIVE',
              items: [],
              version: 0,
            },
          ],
          { session },
        );
        if (!created) throw cartUnavailable();
        customer = created;
      }

      const mergedItems = customer.items.map(copyCartItem);
      const indexByVariant = new Map<string, number>(
        mergedItems.map((item, index): [string, number] => [String(item.variantId), index]),
      );
      for (const guestItem of guest.items) {
        const key = String(guestItem.variantId);
        const existingIndex = indexByVariant.get(key);
        if (existingIndex === undefined) {
          indexByVariant.set(key, mergedItems.length);
          mergedItems.push(copyCartItem(guestItem));
          continue;
        }
        const existing = mergedItems[existingIndex];
        if (!existing) throw cartConflict();
        const quantity = existing.quantity + guestItem.quantity;
        if (quantity > MAX_CART_QUANTITY) {
          throw cartConflict('CART_QUANTITY_OVERFLOW', 'Tổng số lượng mặt hàng vượt giới hạn được hỗ trợ.');
        }
        mergedItems[existingIndex] = { ...existing, quantity, updatedAt: now };
      }
      if (mergedItems.length > 100) throw cartItemLimit();

      const customerWrite = await Cart.updateOne(
        {
          _id: customer._id,
          ownerType: 'CUSTOMER',
          userId: ownerId,
          state: 'ACTIVE',
          version: customer.version,
        },
        { $set: { items: mergedItems, version: customer.version + 1, updatedAt: now } },
        { session, runValidators: true },
      ).exec();
      if (customerWrite.modifiedCount !== 1) throw cartConflict();

      const tombstoneExpiresAt = new Date(now.getTime() + MERGED_TOMBSTONE_CLEANUP_MS);
      const guestWrite = await Cart.updateOne(
        {
          _id: guest._id,
          ownerType: 'GUEST',
          guestTokenHash: tokenHash,
          state: 'ACTIVE',
          version: guest.version,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            state: 'MERGED',
            mergedToUserId: ownerId,
            mergedAt: now,
            expiresAt: tombstoneExpiresAt,
            updatedAt: now,
            version: guest.version + 1,
          },
        },
        { session, runValidators: true },
      ).exec();
      if (guestWrite.modifiedCount !== 1) throw cartConflict();
    });

  await cartServiceTestHooks.beforeMerge?.();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await mergeOnce();
      return;
    } catch (error) {
      if (!isDuplicateKeyError(error) || attempt === 2) throw error;
    }
  }
}

export function readExpectedOwner(value: unknown): 'GUEST' | 'CUSTOMER' {
  return parseCartOwner(value);
}

export function validateMutationBody(value: unknown, variantId: string): CartItemMutation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw cartInvalid();
  const body = value as Record<string, unknown>;
  const allowedKeys = new Set(['expectedOwner', 'expectedCartId', 'expectedVersion', 'quantity']);
  if (Object.keys(body).some((key) => !allowedKeys.has(key)))
    throw cartInvalid('Yêu cầu giỏ hàng chứa trường không được hỗ trợ.');
  return {
    expectedOwner: body.expectedOwner,
    expectedCartId: body.expectedCartId,
    expectedVersion: body.expectedVersion,
    quantity: body.quantity,
    variantId,
  };
}

export function validateDeleteBody(value: unknown, variantId: string): CartItemMutation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw cartInvalid();
  const body = value as Record<string, unknown>;
  const allowedKeys = new Set(['expectedOwner', 'expectedCartId', 'expectedVersion']);
  if (Object.keys(body).some((key) => !allowedKeys.has(key)))
    throw cartInvalid('Yêu cầu giỏ hàng chứa trường không được hỗ trợ.');
  return {
    expectedOwner: body.expectedOwner,
    expectedCartId: body.expectedCartId,
    expectedVersion: body.expectedVersion,
    variantId,
  };
}

export function validateBatchMutationBody(value: unknown): CartBatchMutation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw cartInvalid();
  const body = value as Record<string, unknown>;
  const allowedKeys = new Set(['expectedOwner', 'expectedCartId', 'expectedVersion', 'items']);
  if (Object.keys(body).some((key) => !allowedKeys.has(key)))
    throw cartInvalid('Yêu cầu giỏ hàng chứa trường không được hỗ trợ.');
  if (!Array.isArray(body.items) || body.items.length === 0)
    throw cartInvalid('Chọn ít nhất một số lượng cần cập nhật.');
  if (body.items.length > 100) throw cartItemLimit();
  const seen = new Set<string>();
  const items = body.items.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw cartInvalid('Dòng cập nhật không hợp lệ.');
    const item = value as Record<string, unknown>;
    if (Object.keys(item).some((key) => key !== 'variantId' && key !== 'quantity'))
      throw cartInvalid('Dòng cập nhật chứa trường không được hỗ trợ.');
    const variantId = parseCartVariantId(item.variantId);
    if (seen.has(variantId)) throw cartInvalid('Mỗi biến thể chỉ được cập nhật một lần trong một lần lưu.');
    seen.add(variantId);
    return { variantId, quantity: parseCartQuantity(item.quantity) };
  });
  return {
    expectedOwner: body.expectedOwner,
    expectedCartId: body.expectedCartId,
    expectedVersion: body.expectedVersion,
    items,
  };
}
