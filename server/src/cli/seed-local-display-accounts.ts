import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { canonicalEmail, displayNameValue, passwordValue } from '../auth/account-service.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { initializeAuthIndexes } from '../auth/readiness.js';
import User from '../models/User.js';
import { shortEmailAccountPlan } from './local-display-account-plan.js';

type Account = {
  email: string;
  displayName: string;
  role: 'CUSTOMER' | 'STAFF';
  password: string;
};
type Credentials = {
  schemaVersion: 1;
  target: 'furniture_dev / loopback:27017 / rs0 / development';
  accounts: Account[];
};

const target = 'furniture_dev / loopback:27017 / rs0 / development';
const accountPlan = shortEmailAccountPlan;

dotenv.config();
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
if (apply && process.env.APPLY_LOCAL_DISPLAY_ACCOUNTS !== 'YES') {
  throw new Error('Set APPLY_LOCAL_DISPLAY_ACCOUNTS=YES to confirm account creation.');
}
if (process.env.NODE_ENV !== 'development')
  throw new Error('Local account creation requires development mode.');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is required.');
const parsed = new URL(uri);
if (
  parsed.protocol !== 'mongodb:' ||
  !['127.0.0.1', 'localhost'].includes(parsed.hostname) ||
  parsed.port !== '27017' ||
  parsed.pathname !== '/furniture_dev' ||
  parsed.searchParams.get('replicaSet') !== 'rs0'
) {
  throw new Error('Refusing account creation outside local furniture_dev on rs0.');
}
const directory = join(
  process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
  'Webselling',
  'LocalDisplayAccounts',
);
const credentialsPath = join(directory, 'credentials.local.json');

function protectCredentialsFile(): void {
  if (process.platform !== 'win32')
    throw new Error('Local account credentials require Windows user-profile ACLs.');
  const identity = spawnSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
  const sid = /S-\d+(?:-\d+)+/.exec(identity.stdout ?? '')?.[0];
  if (identity.status !== 0 || !sid)
    throw new Error('Cannot identify the current Windows user for credential ACL.');
  const secured = spawnSync('icacls.exe', [credentialsPath, '/inheritance:r', '/grant:r', `*${sid}:F`], {
    encoding: 'utf8',
  });
  if (secured.status !== 0)
    throw new Error('Cannot restrict credential-file access to the current Windows account; no DB writes.');
}

async function readCredentials(): Promise<Credentials | null> {
  try {
    const value = JSON.parse(await readFile(credentialsPath, 'utf8')) as Partial<Credentials>;
    if (
      value.schemaVersion !== 1 ||
      value.target !== target ||
      !Array.isArray(value.accounts) ||
      value.accounts.length !== accountPlan.length ||
      value.accounts.some((account, index) => {
        const expected = accountPlan[index]!;
        return (
          account.email !== expected.email ||
          account.displayName !== expected.displayName ||
          account.role !== expected.role ||
          typeof account.password !== 'string' ||
          account.password.length === 0
        );
      })
    )
      throw new Error('Existing credentials do not match this local account plan; refusing overwrite.');
    return value as Credentials;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 8_000 });
try {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (
    hello.setName !== 'rs0' ||
    hello.isWritablePrimary !== true ||
    mongoose.connection.name !== 'furniture_dev'
  ) {
    throw new Error('Expected writable local rs0/furniture_dev primary.');
  }
  if (!(await initializeAuthIndexes())) throw new Error('Auth unique indexes are unavailable.');
  const [users, activeAdmins] = await Promise.all([
    User.countDocuments().exec(),
    User.countDocuments({ role: 'ADMIN', isActive: true }).exec(),
  ]);
  if (activeAdmins !== 1)
    throw new Error('Expected exactly one existing active ADMIN; no ADMIN will be created.');
  const credentials = await readCredentials();
  const existing = await User.find({ email: { $in: accountPlan.map((entry) => entry.email) } })
    .select('+passwordHash +isInitialAdmin +authVersion')
    .exec();
  if (existing.length) {
    if (!credentials || existing.length !== accountPlan.length)
      throw new Error('Some target accounts already exist; refusing partial replay.');
    for (const account of credentials.accounts) {
      const user = existing.find((entry) => entry.email === account.email);
      if (
        !user ||
        user.role !== account.role ||
        user.displayName !== account.displayName ||
        !user.isActive ||
        user.isInitialAdmin ||
        !(await verifyPassword(user.passwordHash, account.password))
      ) {
        throw new Error('Existing account no longer matches its local credential record; refusing replay.');
      }
    }
    console.log(
      JSON.stringify({ target, status: 'already-applied', accounts: accountPlan.length, credentialsPath }),
    );
  } else {
    if (users !== 1)
      throw new Error('Unexpected existing users; refusing to create accounts on a changed baseline.');
    console.log(
      JSON.stringify(
        {
          target,
          mode: apply ? 'apply' : 'dry-run',
          plannedAccounts: accountPlan.map(({ email, displayName, role }) => ({ email, displayName, role })),
          existingAdminPreserved: 1,
          otherCollectionsChanged: 0,
        },
        null,
        2,
      ),
    );
    if (!apply) {
      console.log('Dry run only. No credentials or database writes performed.');
    } else {
      const record = credentials ?? {
        schemaVersion: 1 as const,
        target,
        accounts: accountPlan.map((account) => ({
          ...account,
          password: randomBytes(32).toString('base64url'),
        })),
      };
      if (!credentials) {
        await mkdir(directory, { recursive: true });
        await writeFile(credentialsPath, `${JSON.stringify(record, null, 2)}\n`, {
          encoding: 'utf8',
          mode: 0o600,
          flag: 'wx',
        });
      }
      protectCredentialsFile();
      const rows = await Promise.all(
        record.accounts.map(async (account) => ({
          email: canonicalEmail(account.email),
          displayName: displayNameValue(account.displayName),
          passwordHash: await hashPassword(passwordValue(account.password)),
          role: account.role,
          isActive: true,
          isInitialAdmin: false,
          authVersion: 0,
        })),
      );
      await mongoose.connection.transaction(async (session) => {
        if (
          (await User.countDocuments().session(session).exec()) !== 1 ||
          (await User.countDocuments({ role: 'ADMIN', isActive: true }).session(session).exec()) !== 1 ||
          (await User.exists({ email: { $in: accountPlan.map((account) => account.email) } })
            .session(session)
            .exec())
        ) {
          throw new Error('Account baseline changed during transaction; no account created.');
        }
        await User.create(rows, { session, ordered: true });
      });
      const created = await User.find({ email: { $in: accountPlan.map((account) => account.email) } })
        .select('+passwordHash')
        .exec();
      if (
        created.length !== 5 ||
        (await User.countDocuments()) !== 6 ||
        created.filter((user) => user.role === 'CUSTOMER').length !== 4 ||
        created.filter((user) => user.role === 'STAFF').length !== 1 ||
        !(
          await Promise.all(
            record.accounts.map(async (account) => {
              const user = created.find((entry) => entry.email === account.email);
              return Boolean(user?.isActive && (await verifyPassword(user.passwordHash, account.password)));
            }),
          )
        ).every(Boolean)
      ) {
        throw new Error('Account post-write verification failed; inspect database and credential file.');
      }
      console.log(
        JSON.stringify({
          target,
          status: 'applied',
          created: 5,
          customer: 4,
          staff: 1,
          adminPreserved: 1,
          credentialsPath,
        }),
      );
    }
  }
} finally {
  await mongoose.disconnect();
}
