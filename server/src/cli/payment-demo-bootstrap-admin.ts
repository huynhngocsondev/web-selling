import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeAuthIndexes } from '../auth/readiness.js';
import { bootstrapInitialAdmin, hasInitialAdmin } from '../auth/bootstrap-service.js';
import User from '../models/User.js';
import { resolvePaymentDemoSeedTarget } from './payment-demo-seed-guard.js';

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const credentialsDirectory = resolve(serverDirectory, '.demo-seed');
const credentialsPath = resolve(credentialsDirectory, 'payment-demo-admin-credentials.local.json');

interface LocalDemoAdminCredentials {
  schemaVersion: 1;
  databaseName: 'furniture_payment_demo';
  email: string;
  displayName: string;
  password: string;
}

async function assertWritableDemoPrimary(databaseName: string): Promise<void> {
  const connection = mongoose.connection;
  if (connection.readyState !== 1 || connection.name !== databaseName || !connection.db) {
    throw new Error('MongoDB chưa kết nối đúng cơ sở dữ liệu demo; dừng bootstrap.');
  }
  const hello = await connection.db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true) {
    throw new Error('Cơ sở dữ liệu demo phải là primary trên replica set rs0.');
  }
  const status = await connection.db.admin().command({ replSetGetStatus: 1 });
  const self = (
    status.members as Array<{ self?: boolean; stateStr?: string; health?: number }> | undefined
  )?.find((member) => member.self === true);
  if (status.set !== 'rs0' || self?.stateStr !== 'PRIMARY' || self.health !== 1) {
    throw new Error('Không xác minh được primary khỏe mạnh của cơ sở dữ liệu demo.');
  }
}

async function readCredentials(): Promise<LocalDemoAdminCredentials | null> {
  try {
    const value = JSON.parse(await readFile(credentialsPath, 'utf8')) as Partial<LocalDemoAdminCredentials>;
    if (
      value.schemaVersion !== 1 ||
      value.databaseName !== 'furniture_payment_demo' ||
      typeof value.email !== 'string' ||
      typeof value.displayName !== 'string' ||
      typeof value.password !== 'string'
    ) {
      throw new Error('Tệp thông tin đăng nhập demo hiện có không hợp lệ; không ghi đè.');
    }
    return value as LocalDemoAdminCredentials;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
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
  if (target.mode !== 'LOCAL_DEMO') throw new Error('Demo ADMIN bootstrap is disabled for test databases.');

  try {
    await mongoose.connect(target.uri);
    await assertWritableDemoPrimary(target.databaseName);
    if (!(await initializeAuthIndexes()))
      throw new Error('Chưa khởi tạo được index xác thực trong cơ sở dữ liệu demo.');

    if (await hasInitialAdmin()) {
      const credentials = await readCredentials();
      if (!credentials)
        throw new Error(
          'Demo đã có initial ADMIN nhưng không có tệp credentials do bootstrap này tạo; không đặt lại mật khẩu.',
        );
      const admin = await User.findOne({
        email: credentials.email,
        role: 'ADMIN',
        isActive: true,
        isInitialAdmin: true,
      })
        .select('_id')
        .lean()
        .exec();
      if (!admin)
        throw new Error('Tệp credentials không khớp với initial ADMIN hiện có; không ghi đè tài khoản.');
      console.log(
        `Demo ADMIN đã được bootstrap; thông tin đăng nhập lưu tại server/.demo-seed/payment-demo-admin-credentials.local.json`,
      );
      return;
    }

    if ((await User.countDocuments().exec()) > 0) {
      throw new Error(
        'Cơ sở dữ liệu demo đã có tài khoản nhưng chưa có initial ADMIN; không tự nhận quyền hoặc ghi đè dữ liệu.',
      );
    }
    const existingCredentials = await readCredentials();
    const credentials = existingCredentials ?? {
      schemaVersion: 1 as const,
      databaseName: 'furniture_payment_demo' as const,
      email: process.env.PAYMENT_DEMO_ADMIN_EMAIL?.trim() || 'admin@furniture.local',
      displayName: 'Quản trị demo',
      password: randomBytes(32).toString('base64url'),
    };
    if (!existingCredentials) {
      await mkdir(credentialsDirectory, { recursive: true });
      await writeFile(credentialsPath, `${JSON.stringify(credentials, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600,
        flag: 'wx',
      });
    }
    const result = await bootstrapInitialAdmin(credentials);
    if (result !== 'created')
      throw new Error(
        'Bootstrap ADMIN đã được sử dụng đồng thời; kiểm tra cơ sở dữ liệu demo và credentials cục bộ.',
      );
    console.log(
      'Đã tạo initial ADMIN riêng cho furniture_payment_demo. Thông tin đăng nhập lưu tại server/.demo-seed/payment-demo-admin-credentials.local.json; tệp này bị Git ignore, không gửi hoặc commit.',
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Payment demo ADMIN bootstrap failed.');
  process.exitCode = 1;
});
