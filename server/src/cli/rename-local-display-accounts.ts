import { spawnSync } from 'node:child_process';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { canonicalEmail, displayNameValue } from '../auth/account-service.js';
import { verifyPassword } from '../auth/password.js';
import { initializeAuthIndexes } from '../auth/readiness.js';
import User from '../models/User.js';
import { currentAccountPlan, originalAccountPlan } from './local-display-account-plan.js';

type Account = { email: string; displayName: string; role: 'CUSTOMER' | 'STAFF'; password: string };
type Credentials = {
  schemaVersion: 1;
  target: 'furniture_dev / loopback:27017 / rs0 / development';
  accounts: Account[];
};
const target = 'furniture_dev / loopback:27017 / rs0 / development';
const directory = join(
  process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
  'Webselling',
  'LocalDisplayAccounts',
);
const credentialsPath = join(directory, 'credentials.local.json');
const stagedPath = join(directory, 'credentials.rename-staged.local.json');
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
dotenv.config();
if (apply && process.env.APPLY_LOCAL_ACCOUNT_RENAME !== 'YES')
  throw new Error('Set APPLY_LOCAL_ACCOUNT_RENAME=YES to confirm.');
if (process.env.NODE_ENV !== 'development')
  throw new Error('Only a local development database is supported.');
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
  throw new Error('Wrong MongoDB target.');

function checkPrivateAcl(path: string, restrict: boolean): void {
  if (process.platform !== 'win32') throw new Error('Windows account ACL required.');
  const identity = spawnSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
  const sid = /S-\d+(?:-\d+)+/.exec(identity.stdout ?? '')?.[0];
  if (!sid || identity.status !== 0) throw new Error('Cannot identify Windows user SID.');
  if (restrict) {
    const result = spawnSync('icacls.exe', [path, '/inheritance:r', '/grant:r', `*${sid}:F`], {
      encoding: 'utf8',
    });
    if (result.status !== 0) throw new Error('Cannot protect staged credentials file.');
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
  if (check.status !== 0) throw new Error('Credential file is not restricted to the current Windows user.');
}

async function readCredentials(
  path: string,
  plan: readonly Omit<Account, 'password'>[],
): Promise<Credentials> {
  checkPrivateAcl(path, false);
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
        account.password.length < 30
      );
    })
  )
    throw new Error('Credential record does not match the expected identity plan.');
  return record as Credentials;
}

async function stageExists(): Promise<boolean> {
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
    throw new Error('Expected writable rs0 furniture_dev PRIMARY.');
  }
  if (!(await initializeAuthIndexes())) throw new Error('Auth indexes unavailable.');
  if (
    (await User.countDocuments().exec()) !== 6 ||
    (await User.countDocuments({ role: 'ADMIN', isActive: true }).exec()) !== 1
  ) {
    throw new Error('Account baseline changed.');
  }
  const users = await User.find({
    email: {
      $in: [...originalAccountPlan, ...currentAccountPlan].map(({ email }) => email),
    },
  })
    .select('+passwordHash +authVersion +isInitialAdmin')
    .exec();
  const oldCount = users.filter((user) =>
    originalAccountPlan.some((account) => account.email === user.email),
  ).length;
  const newCount = users.filter((user) =>
    currentAccountPlan.some((account) => account.email === user.email),
  ).length;
  if (users.length !== 5 || (oldCount !== 5 && newCount !== 5))
    throw new Error('Partial or unexpected account rename; refusing change.');

  const current = newCount === 5;
  const plan = current ? currentAccountPlan : originalAccountPlan;
  let file: Credentials;
  try {
    file = await readCredentials(credentialsPath, plan);
  } catch (error) {
    // DB commit may have succeeded immediately before the file rename.
    if (!current) throw error;
    file = await readCredentials(credentialsPath, originalAccountPlan);
  }
  const stagePresent = await stageExists();
  const stage = stagePresent ? await readCredentials(stagedPath, currentAccountPlan) : null;
  if (current && file.accounts[0]?.email !== currentAccountPlan[0]!.email && !stage) {
    throw new Error('DB was renamed but staged credentials are missing; manual recovery required.');
  }
  if (stage && stage.accounts.some((account, index) => account.password !== file.accounts[index]!.password)) {
    throw new Error('Staged passwords do not match existing credentials.');
  }
  const ids = users.map((user) => String(user.id));
  const sessionRows = await db
    .collection('sessions')
    .find({}, { projection: { session: 1 } })
    .toArray();
  if (sessionRows.some((row) => ids.some((id) => JSON.stringify(row.session ?? '').includes(id)))) {
    throw new Error('A target account has a session; stop and inspect before renaming.');
  }
  for (const account of file.accounts) {
    const index = file.accounts.indexOf(account);
    const user = users.find((entry) => entry.email === plan[index]!.email);
    if (
      !user ||
      user.displayName !== plan[index]!.displayName ||
      user.role !== account.role ||
      !user.isActive ||
      user.isInitialAdmin ||
      user.authVersion !== 0 ||
      !(await verifyPassword(user.passwordHash, account.password))
    ) {
      throw new Error('Account identity, role, or password changed; refusing rename.');
    }
  }
  if (current && file.accounts[0]?.email === currentAccountPlan[0]!.email) {
    console.log(JSON.stringify({ status: 'already-applied', count: 5, credentialsPath }));
  } else {
    console.log(
      JSON.stringify(
        {
          mode: apply ? 'apply' : 'dry-run',
          status: current ? 'finish-credential-rename' : 'ready',
          accounts: currentAccountPlan.map(({ email, displayName, role }) => ({ email, displayName, role })),
        },
        null,
        2,
      ),
    );
    if (apply) {
      if (!stage) {
        const record: Credentials = {
          schemaVersion: 1,
          target,
          accounts: file.accounts.map((account, index) => ({
            ...account,
            email: canonicalEmail(currentAccountPlan[index]!.email),
            displayName: displayNameValue(currentAccountPlan[index]!.displayName),
          })),
        };
        await writeFile(stagedPath, `${JSON.stringify(record, null, 2)}\n`, {
          encoding: 'utf8',
          mode: 0o600,
          flag: 'wx',
        });
        checkPrivateAcl(stagedPath, true);
      }
      const verifiedStage = await readCredentials(stagedPath, currentAccountPlan);
      if (
        verifiedStage.accounts.some((account, index) => account.password !== file.accounts[index]!.password)
      ) {
        throw new Error('Staged credential passwords changed; no DB writes.');
      }
      if (!current) {
        await mongoose.connection.transaction(async (session) => {
          if (
            (await User.countDocuments().session(session).exec()) !== 6 ||
            (await User.countDocuments({ role: 'ADMIN', isActive: true }).session(session).exec()) !== 1 ||
            (await User.exists({ email: { $in: currentAccountPlan.map(({ email }) => email) } })
              .session(session)
              .exec())
          ) {
            throw new Error('Account baseline changed during transaction.');
          }
          for (let index = 0; index < originalAccountPlan.length; index++) {
            const old = originalAccountPlan[index]!;
            const next = currentAccountPlan[index]!;
            const user = users.find((entry) => entry.email === old.email)!;
            const result = await User.updateOne(
              {
                _id: user.id,
                email: old.email,
                displayName: old.displayName,
                role: old.role,
                passwordHash: user.passwordHash,
                isActive: true,
                isInitialAdmin: false,
                authVersion: 0,
              },
              { $set: { email: next.email, displayName: next.displayName } },
              { session },
            ).exec();
            if (result.modifiedCount !== 1)
              throw new Error('Concurrent account change; transaction aborted.');
          }
        });
      }
      await rename(stagedPath, credentialsPath);
      checkPrivateAcl(credentialsPath, false);
      console.log(JSON.stringify({ status: 'applied', renamed: 5, credentialsPath }));
    }
  }
} finally {
  await mongoose.disconnect();
}
