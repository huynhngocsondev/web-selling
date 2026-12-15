import { createHash } from 'node:crypto';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config({ path: resolve(fileURLToPath(new URL('../..', import.meta.url)), '.env') });

function requireLocalDatabase(): string {
  const uri = process.env.MONGODB_URI;
  if (!uri || process.env.NODE_ENV !== 'development') {
    throw new Error('Requires development MONGODB_URI.');
  }
  const parsed = new URL(uri);
  if (
    parsed.protocol !== 'mongodb:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) ||
    (parsed.port && parsed.port !== '27017') ||
    parsed.pathname !== '/furniture_dev'
  ) {
    throw new Error('Only loopback furniture_dev on port 27017 is allowed.');
  }
  return uri;
}

async function archiveHash(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function main(): Promise<void> {
  const apply = process.argv[2] === '--apply';
  if (process.argv.length !== (apply ? 3 : 2)) throw new Error('Usage: [--apply]');
  const uri = requireLocalDatabase();
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Unexpected database.');

  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map(({ name }) => name)
    .sort();
  if (!collections.includes('users') || collections.some((name) => name.startsWith('system.'))) {
    throw new Error('Missing users or unexpected system collection.');
  }
  const users = await db.collection('users').find({}).sort({ _id: 1 }).toArray();
  const userHash = createHash('sha256');
  for (const user of users) userHash.update(mongoose.mongo.BSON.serialize(user));
  const usersSha256 = userHash.digest('hex');
  const inventory = [];
  for (const name of collections) {
    inventory.push({ name, count: await db.collection(name).countDocuments({}) });
  }
  const inventorySha256 = createHash('sha256').update(JSON.stringify(inventory)).digest('hex');
  console.log(
    JSON.stringify({
      database: db.databaseName,
      users: users.length,
      usersSha256,
      inventorySha256,
      inventory,
    }),
  );

  if (!apply) return;
  if (
    !process.env.RESET_EXPECTED_USERS_SHA256 ||
    !process.env.RESET_EXPECTED_INVENTORY_SHA256 ||
    usersSha256 !== process.env.RESET_EXPECTED_USERS_SHA256 ||
    inventorySha256 !== process.env.RESET_EXPECTED_INVENTORY_SHA256
  ) {
    throw new Error('Preflight changed; no data deleted.');
  }
  const archivePath = realpathSync(process.env.RESET_BACKUP_FILE ?? '');
  const allowedDirectory = resolve(process.env.LOCALAPPDATA ?? '', 'Webselling', 'Backups');
  if (
    !process.env.LOCALAPPDATA ||
    !archivePath.startsWith(`${allowedDirectory}\\`) ||
    !basename(archivePath).endsWith('.archive.gz') ||
    statSync(archivePath).size === 0 ||
    (await archiveHash(archivePath)) !== process.env.RESET_BACKUP_SHA256
  ) {
    throw new Error('Verified backup in LOCALAPPDATA\\Webselling\\Backups required.');
  }

  for (const { name } of inventory) {
    if (name === 'users') continue;
    const result = await db.collection(name).deleteMany({});
    console.log(JSON.stringify({ cleared: name, deleted: result.deletedCount }));
  }

  const afterUsers = await db.collection('users').find({}).sort({ _id: 1 }).toArray();
  const afterHash = createHash('sha256');
  for (const user of afterUsers) afterHash.update(mongoose.mongo.BSON.serialize(user));
  const nonEmpty = [];
  for (const name of collections) {
    if (name !== 'users' && (await db.collection(name).countDocuments({})) > 0) nonEmpty.push(name);
  }
  const preserved = users.length === afterUsers.length && usersSha256 === afterHash.digest('hex');
  console.log(
    JSON.stringify({ complete: preserved && nonEmpty.length === 0, preservedUsers: preserved, nonEmpty }),
  );
  if (!preserved || nonEmpty.length) throw new Error('Post-reset verification failed.');
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Reset failed.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
