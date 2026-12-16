import { spawnSync } from 'node:child_process';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { canonicalEmail, passwordValue } from '../auth/account-service.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { initializeAuthIndexes } from '../auth/readiness.js';
import User from '../models/User.js';
import { currentAccountPlan, shortEmailAccountPlan } from './local-display-account-plan.js';

type Account = { email: string; displayName: string; role: 'CUSTOMER' | 'STAFF'; password: string };
type Credentials = { schemaVersion: 1; target: string; accounts: Account[] };
const target = 'furniture_dev / loopback:27017 / rs0 / development';
const directory = join(
  process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
  'Webselling',
  'LocalDisplayAccounts',
);
const credentialsPath = join(directory, 'credentials.local.json');
const stagedPath = join(directory, 'credentials.short-email-staged.local.json');
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
dotenv.config();
if (apply && process.env.APPLY_LOCAL_ACCOUNT_LOGIN_UPDATE !== 'YES')
  throw new Error('Explicit apply confirmation required.');
if (process.env.NODE_ENV !== 'development') throw new Error('Development mode required.');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is required.');
const parsed = new URL(uri);
if (
  parsed.protocol !== 'mongodb:' ||
  !['127.0.0.1', 'localhost'].includes(parsed.hostname) ||
  parsed.port !== '27017' ||
  parsed.pathname !== '/furniture_dev' ||
  parsed.searchParams.get('replicaSet') !== 'rs0'
)
  throw new Error('Local furniture_dev/rs0 only.');

function privateAcl(path: string, restrict = false): void {
  if (process.platform !== 'win32') throw new Error('Windows user-profile ACL required.');
  const identity = spawnSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
  const sid = /S-\d+(?:-\d+)+/.exec(identity.stdout ?? '')?.[0];
  if (!sid || identity.status !== 0) throw new Error('Cannot identify Windows user.');
  if (restrict) {
    const result = spawnSync('icacls.exe', [path, '/inheritance:r', '/grant:r', `*${sid}:F`], {
      encoding: 'utf8',
    });
    if (result.status !== 0) throw new Error('Cannot restrict staged file.');
  }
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
  if (check.status !== 0) throw new Error('Credential file ACL is not owner-only.');
}

async function readRecord(path: string, plan: readonly Omit<Account, 'password'>[]): Promise<Credentials> {
  privateAcl(path);
  const record = JSON.parse(await readFile(path, 'utf8')) as Partial<Credentials>;
  if (
    record.schemaVersion !== 1 ||
    record.target !== target ||
    !Array.isArray(record.accounts) ||
    record.accounts.length !== plan.length ||
    record.accounts.some((account, index) => {
      const expected = plan[index]!;
      return (
        account.email !== expected.email ||
        account.displayName !== expected.displayName ||
        account.role !== expected.role ||
        typeof account.password !== 'string' ||
        !account.password
      );
    })
  )
    throw new Error('Credential record does not match the identity plan.');
  return record as Credentials;
}

async function hasStage(): Promise<boolean> {
  try {
    await readFile(stagedPath);
    return true;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return false;
    throw error;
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
  if (!(await initializeAuthIndexes())) throw new Error('Auth indexes unavailable.');
  if (
    (await User.countDocuments().exec()) !== 6 ||
    (await User.countDocuments({ role: 'ADMIN', isActive: true }).exec()) !== 1
  ) {
    throw new Error('User baseline changed.');
  }
  const oldEmails = currentAccountPlan.map(({ email }) => email);
  const newEmails = shortEmailAccountPlan.map(({ email }) => email);
  const users = await User.find({ email: { $in: [...oldEmails, ...newEmails] } })
    .select('+passwordHash +authVersion +isInitialAdmin')
    .exec();
  const oldCount = users.filter((user) => oldEmails.includes(user.email)).length;
  const newCount = users.filter((user) => newEmails.includes(user.email)).length;
  if (users.length !== 5 || (oldCount !== 5 && newCount !== 5)) {
    throw new Error('Partial account update or email collision; no writes.');
  }
  const updated = newCount === 5;
  const staged = (await hasStage()) ? await readRecord(stagedPath, shortEmailAccountPlan) : null;
  let file: Credentials;
  let fileUpdated = false;
  try {
    file = await readRecord(credentialsPath, updated ? shortEmailAccountPlan : currentAccountPlan);
    fileUpdated = updated;
  } catch (error) {
    if (!updated) throw error;
    file = await readRecord(credentialsPath, currentAccountPlan);
    if (!staged)
      throw new Error('DB updated but staged credentials missing; manual recovery needed.', { cause: error });
  }
  if (updated && !fileUpdated && !staged) throw new Error('Missing staged credentials.');
  if (!updated && fileUpdated) throw new Error('Credential file and DB are out of sync.');
  const ids = users.map((user) => String(user._id));
  const sessionRows = await db
    .collection('sessions')
    .find({}, { projection: { session: 1 } })
    .toArray();
  if (sessionRows.some((row) => ids.some((id) => JSON.stringify(row.session ?? '').includes(id)))) {
    throw new Error('Target account has an active session; inspect before update.');
  }
  for (let index = 0; index < users.length; index++) {
    const plan = updated ? shortEmailAccountPlan : currentAccountPlan;
    const account = plan[index]!;
    const user = users.find((entry) => entry.email === account.email);
    if (
      !user ||
      user.role !== account.role ||
      user.displayName !== account.displayName ||
      !user.isActive ||
      user.isInitialAdmin ||
      user.authVersion !== (updated ? 1 : 0)
    ) {
      throw new Error('Account role, name or version changed.');
    }
    const password = updated
      ? fileUpdated
        ? file.accounts[index]!.password
        : staged!.accounts[index]!.password
      : file.accounts[index]!.password;
    if (!(await verifyPassword(user.passwordHash, password)))
      throw new Error('Stored password hash does not match credentials.');
  }
  if (updated && fileUpdated) {
    console.log(JSON.stringify({ status: 'already-applied', accounts: 5, credentialsPath }));
  } else {
    console.log(
      JSON.stringify({
        mode: apply ? 'apply' : 'dry-run',
        status: updated ? 'finish-credential-file' : 'ready',
        accounts: shortEmailAccountPlan.map(({ email, displayName, role }) => ({ email, displayName, role })),
      }),
    );
    if (apply) {
      if (!staged) {
        const password = passwordValue(process.env.LOCAL_DISPLAY_PASSWORD);
        const record: Credentials = {
          schemaVersion: 1,
          target,
          accounts: shortEmailAccountPlan.map((account) => ({
            ...account,
            email: canonicalEmail(account.email),
            password,
          })),
        };
        await writeFile(stagedPath, `${JSON.stringify(record, null, 2)}\n`, {
          encoding: 'utf8',
          mode: 0o600,
          flag: 'wx',
        });
        privateAcl(stagedPath, true);
      }
      const ready = await readRecord(stagedPath, shortEmailAccountPlan);
      if (
        process.env.LOCAL_DISPLAY_PASSWORD !== undefined &&
        ready.accounts.some((account) => account.password !== process.env.LOCAL_DISPLAY_PASSWORD)
      ) {
        throw new Error('Staged password differs from requested password.');
      }
      if (!updated) {
        // Each hash has its own Argon2id salt even though the owner requested one shared password.
        const hashes = await Promise.all(
          ready.accounts.map((account) => hashPassword(passwordValue(account.password))),
        );
        await mongoose.connection.transaction(async (session) => {
          if (
            (await User.countDocuments().session(session).exec()) !== 6 ||
            (await User.countDocuments({ role: 'ADMIN', isActive: true }).session(session).exec()) !== 1 ||
            (await User.exists({ email: { $in: newEmails } })
              .session(session)
              .exec())
          ) {
            throw new Error('Account baseline changed during transaction.');
          }
          for (let index = 0; index < currentAccountPlan.length; index++) {
            const old = currentAccountPlan[index]!;
            const next = shortEmailAccountPlan[index]!;
            const user = users.find((entry) => entry.email === old.email)!;
            const result = await User.updateOne(
              {
                _id: user._id,
                email: old.email,
                displayName: old.displayName,
                role: old.role,
                passwordHash: user.passwordHash,
                isActive: true,
                isInitialAdmin: false,
                authVersion: 0,
              },
              { $set: { email: next.email, passwordHash: hashes[index], authVersion: 1 } },
              { session },
            ).exec();
            if (result.modifiedCount !== 1)
              throw new Error('Concurrent account update; transaction aborted.');
          }
        });
      }
      const post = await User.find({ email: { $in: newEmails } })
        .select('+passwordHash +authVersion +isInitialAdmin')
        .exec();
      if (
        post.length !== 5 ||
        !(
          await Promise.all(
            ready.accounts.map(async (account) => {
              const user = post.find((entry) => entry.email === account.email);
              return Boolean(
                user &&
                user.isActive &&
                !user.isInitialAdmin &&
                user.authVersion === 1 &&
                user.role === account.role &&
                (await verifyPassword(user.passwordHash, account.password)),
              );
            }),
          )
        ).every(Boolean)
      )
        throw new Error('Post-transaction password check failed; keep staged file for recovery.');
      await rename(stagedPath, credentialsPath);
      privateAcl(credentialsPath);
      console.log(JSON.stringify({ status: 'applied', updated: 5, credentialsPath }));
    }
  }
} finally {
  await mongoose.disconnect();
}
