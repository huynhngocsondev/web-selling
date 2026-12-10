import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdir, mkdtemp, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { config } from '../../src/config.js';
import {
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  getCheckoutApiTestBaseUrl,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import ReturnEvidence from '../../src/models/ReturnEvidence.js';
import { cleanupExpiredReturnEvidence } from '../../src/orders/return-evidence-service.js';
import { Types } from 'mongoose';

let dir = '';
let customer: CheckoutTestSession;
let other: CheckoutTestSession;
let admin: CheckoutTestSession;
let staff: CheckoutTestSession;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'webselling-return-evidence-test-'));
  process.env.RETURN_UPLOAD_DIR = dir;
  await startCheckoutApiTest();
  const users = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('ADMIN'),
    createCheckoutUser('STAFF'),
  ]);
  [customer, other, admin, staff] = await Promise.all(users.map((user) => loginCheckoutUser(user.email)));
});
after(async () => {
  await stopCheckoutApiTest();
  if (dir) await rm(dir, { recursive: true, force: true });
  delete process.env.RETURN_UPLOAD_DIR;
});
async function upload(
  session: CheckoutTestSession | undefined,
  bytes: Uint8Array,
  mime: string,
  token = true,
) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mime }), 'TEST_ONLY.png');
  return fetch(`${getCheckoutApiTestBaseUrl()}/api/return-evidence`, {
    method: 'POST',
    headers: {
      Origin: config.clientOrigin,
      ...(session ? { Cookie: session.cookie, ...(token ? { 'X-CSRF-Token': session.csrfToken } : {}) } : {}),
    },
    body: form,
  });
}
async function get(id: string, session: CheckoutTestSession) {
  return fetch(`${getCheckoutApiTestBaseUrl()}/api/return-evidence/${id}`, {
    headers: { Origin: config.clientOrigin, Cookie: session.cookie },
  });
}
test('valid image is private to owner and ADMIN, with authenticated CSRF-protected upload', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  assert.equal((await upload(undefined, png, 'image/png')).status, 401);
  assert.equal((await upload(customer, png, 'image/png', false)).status, 403);
  assert.equal((await upload(staff, png, 'image/png')).status, 403);
  const response = await upload(customer, png, 'image/png');
  assert.equal(response.status, 201, await response.clone().text());
  const body = (await response.json()) as { id: string };
  assert.match(body.id, /^[a-f\d]{24}$/);
  assert.equal('storageKey' in body, false);
  assert.equal((await get(body.id, customer)).status, 200);
  assert.equal((await get(body.id, admin)).status, 200);
  assert.equal((await get(body.id, other)).status, 404);
  assert.equal((await get(body.id, staff)).status, 403);
  assert.equal((await get('..%2f..%2fsecret', customer)).status, 404);
});
test('invalid content, mismatched declared type and oversized uploads leave no metadata', async () => {
  const before = await ReturnEvidence.countDocuments();
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  assert.equal((await upload(customer, Buffer.from('not an image'), 'image/png')).status, 400);
  assert.equal((await upload(customer, png, 'image/jpeg')).status, 400);
  assert.equal((await upload(customer, new Uint8Array(5 * 1024 * 1024 + 1), 'image/png')).status, 413);
  assert.equal(await ReturnEvidence.countDocuments(), before);
});
test('JPEG and WebP are decoded and returned with their actual image type', async () => {
  for (const format of ['jpeg', 'webp'] as const) {
    const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
      .toFormat(format)
      .toBuffer();
    const uploaded = await upload(customer, image, `image/${format}`);
    assert.equal(uploaded.status, 201);
    const { id } = (await uploaded.json()) as { id: string };
    const fetched = await get(id, customer);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.headers.get('content-type'), `image/${format}`);
    assert.equal((await sharp(Buffer.from(await fetched.arrayBuffer())).metadata()).format, format);
  }
});
test('orphan cleanup removes expired unattached evidence but preserves attached evidence', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  const first = await upload(customer, png, 'image/png');
  const second = await upload(customer, png, 'image/png');
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const a = (await first.json()) as { id: string };
  const b = (await second.json()) as { id: string };
  const [orphan, attached] = await Promise.all([
    ReturnEvidence.findById(a.id).lean(),
    ReturnEvidence.findById(b.id).lean(),
  ]);
  assert.ok(orphan && attached);
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  await ReturnEvidence.collection.updateMany(
    { _id: { $in: [orphan._id, attached._id] } },
    { $set: { createdAt: old } },
  );
  await ReturnEvidence.updateOne({ _id: attached._id }, { $set: { requestId: new Types.ObjectId() } });
  assert.equal(
    await ReturnEvidence.countDocuments({
      _id: { $in: [orphan._id, attached._id] },
      imageBytes: { $type: 'binData' },
    }),
    2,
  );
  await cleanupExpiredReturnEvidence();
  assert.equal(await ReturnEvidence.exists({ _id: orphan._id }), null);
  assert.ok(await ReturnEvidence.exists({ _id: attached._id }));
  await assert.rejects(stat(join(dir, orphan.storageKey)));
  await assert.rejects(stat(join(dir, attached.storageKey)));
  assert.equal((await get(b.id, customer)).status, 200);
});
test('cleanup failure keeps deletion metadata for a later retry', async () => {
  const user = await createCheckoutUser('CUSTOMER');
  const key = 'c'.repeat(64);
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  const evidence = await ReturnEvidence.create({
    customerId: user._id,
    storageKey: key,
    contentType: 'image/png',
    sizeBytes: 1,
  });
  await ReturnEvidence.collection.updateOne({ _id: evidence._id }, { $set: { createdAt: old } });
  await mkdir(join(dir, key));
  await cleanupExpiredReturnEvidence();
  assert.equal((await ReturnEvidence.findById(evidence._id))?.storageState, 'DELETING');
  await rm(join(dir, key), { recursive: true });
  await cleanupExpiredReturnEvidence();
  assert.equal(await ReturnEvidence.exists({ _id: evidence._id }), null);
});
test('database uploads ignore a legacy symlinked directory and cleanup never removes unrelated files', async () => {
  const link = join(dir, 'linked');
  await symlink(dir, link, process.platform === 'win32' ? 'junction' : 'dir');
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  process.env.RETURN_UPLOAD_DIR = link;
  try {
    assert.equal((await upload(customer, png, 'image/png')).status, 201);
  } finally {
    process.env.RETURN_UPLOAD_DIR = dir;
  }
  const unrelated = join(dir, 'e'.repeat(64));
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  await writeFile(unrelated, 'TEST_ONLY unrelated');
  await utimes(unrelated, old, old);
  await cleanupExpiredReturnEvidence();
  assert.ok(await stat(unrelated));
});
test('legacy fallback rejects a symlink replacing an evidence file', async (t) => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  const user = await createCheckoutUser('CUSTOMER');
  const session = await loginCheckoutUser(user.email);
  const evidence = await ReturnEvidence.create({
    customerId: user._id,
    storageKey: 'f'.repeat(64),
    contentType: 'image/png',
    sizeBytes: png.length,
  });
  const id = String(evidence._id);
  const actual = join(dir, evidence.storageKey);
  const target = join(dir, 'TEST_ONLY_file_target.png');
  await writeFile(target, png);
  try {
    await symlink(target, actual, 'file');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      t.skip('OS does not permit creating a test file symlink');
      return;
    }
    throw error;
  }
  assert.equal((await get(id, session)).status, 404);
  assert.ok(await stat(target));
});
