import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveLocalPaymentSimulatorConfiguration } from './payments/local-payment-simulator-configuration.js';
import {
  resolveVnpaySandboxConfiguration,
  type VnpaySandboxConfiguration,
} from './payments/providers/vnpay-configuration.js';

const workspaceDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: resolve(workspaceDirectory, '.env') });

export type InitialDatabaseState = 'not_configured' | 'configuration_invalid' | 'connecting';

export interface AppConfig {
  port: number;
  /** First configured origin; preserved for callers that expect one origin. */
  clientOrigin: string;
  /** Explicit client origins and the current deployment's own HTTPS aliases. */
  clientOrigins: readonly string[];
  nodeEnv: string;
  mongoUri?: string;
  sessionSecret?: string;
  sessionStoreEncryptionKey?: string;
  sessionCookieSecure: boolean;
  sessionCookieName: string;
  sessionConfigurationReady: boolean;
  initialDatabaseState: InitialDatabaseState;
  guestCartInactivityDays: number;
  /** Bật log stage timing của request; mặc định tắt, chỉ bật khi chẩn đoán. */
  performanceInstrumentationEnabled: boolean;
  localPaymentSimulatorEnabled: boolean;
  localPaymentSimulatorMode: 'DISABLED' | 'LOCAL_DEMO' | 'TEST_ONLY';
  vnpaySandbox: VnpaySandboxConfiguration;
  /** Optional credentials only for verifying persisted historical VNPAY refund attempts. */
  vnpayLegacyVerification: { tmnCode: string | null; hashSecret: string | null };
}

const DEFAULT_GUEST_CART_INACTIVITY_DAYS = 30;
const MAX_DATE_MILLISECONDS = 8_640_000_000_000_000;
const MILLISECONDS_PER_DAY = 86_400_000;

export function readGuestCartInactivityDays(rawValue: string | undefined): number {
  const value = rawValue?.trim();
  if (!value) return DEFAULT_GUEST_CART_INACTIVITY_DAYS;
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error('GUEST_CART_INACTIVITY_DAYS must be a positive integer.');
  }

  const days = Number(value);
  const milliseconds = days * MILLISECONDS_PER_DAY;
  if (
    !Number.isSafeInteger(days) ||
    !Number.isSafeInteger(milliseconds) ||
    milliseconds > MAX_DATE_MILLISECONDS
  ) {
    throw new Error('GUEST_CART_INACTIVITY_DAYS exceeds the supported date range.');
  }
  return days;
}

/** Chỉ giá trị "true" (không phân biệt hoa thường) bật instrumentation; mọi giá trị khác là tắt. */
export function readPerformanceInstrumentationEnabled(rawValue: string | undefined): boolean {
  return rawValue?.trim().toLowerCase() === 'true';
}

function readPort(rawPort: string | undefined): number {
  if (rawPort === undefined || rawPort.trim() === '') {
    return 3000;
  }

  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  return port;
}

function readClientOrigin(rawOrigin: string | undefined): string {
  const origin = rawOrigin?.trim() || 'http://localhost:5173';

  try {
    const parsed = new URL(origin);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin !== origin) {
      throw new Error('CLIENT_ORIGIN must contain only an HTTP(S) origin.');
    }
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    if (parsed.protocol === 'http:' && !['localhost', '127.0.0.1', '::1'].includes(hostname)) {
      throw new Error('CLIENT_ORIGIN may use HTTP only for localhost development.');
    }
  } catch {
    throw new Error('CLIENT_ORIGIN must contain only an HTTP(S) origin.');
  }

  return origin;
}

export interface ClientOriginsConfiguration {
  primary: string;
  allowed: readonly string[];
  cookieSecure: boolean;
}

export function resolveClientOrigins(
  rawClientOrigin: string | undefined,
  env: NodeJS.ProcessEnv = {},
): ClientOriginsConfiguration {
  const configured = (rawClientOrigin ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map(readClientOrigin);
  if (env.VERCEL === '1') {
    for (const host of [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL]) {
      if (host && /^[a-z0-9.-]+$/i.test(host)) configured.push(readClientOrigin(`https://${host}`));
    }
  }
  const allowed = [...new Set(configured)];
  const primary = allowed[0] ?? readClientOrigin(undefined);
  return { primary, allowed, cookieSecure: env.VERCEL === '1' || new URL(primary).protocol === 'https:' };
}

function readSessionSecret(rawSecret: string | undefined): string | undefined {
  const secret = rawSecret?.trim();
  return secret && Buffer.byteLength(secret, 'utf8') >= 32 ? secret : undefined;
}

function readMongoUri(rawUri: string | undefined): Pick<AppConfig, 'mongoUri' | 'initialDatabaseState'> {
  const mongoUri = rawUri?.trim();
  if (!mongoUri) {
    return { initialDatabaseState: 'not_configured' };
  }

  try {
    const parsed = new URL(mongoUri);
    const validScheme = parsed.protocol === 'mongodb:' || parsed.protocol === 'mongodb+srv:';
    const validSrvPort = parsed.protocol !== 'mongodb+srv:' || parsed.port === '';

    if (!validScheme || !parsed.hostname || !validSrvPort) {
      return { initialDatabaseState: 'configuration_invalid' };
    }
  } catch {
    return { initialDatabaseState: 'configuration_invalid' };
  }

  return { mongoUri, initialDatabaseState: 'connecting' };
}

const databaseConfig = readMongoUri(process.env.MONGODB_URI);
const nodeEnv = process.env.NODE_ENV?.trim() || 'development';
const localPaymentSimulator = resolveLocalPaymentSimulatorConfiguration({
  enabledFlag: process.env.LOCAL_PAYMENT_SIMULATOR_ENABLED,
  nodeEnv,
  mongoUri: databaseConfig.mongoUri,
  authTestDatabase: process.env.AUTH_TEST_DATABASE?.trim(),
});
const clientOrigins = resolveClientOrigins(process.env.CLIENT_ORIGIN, process.env);
const clientOrigin = clientOrigins.primary;
const sessionSecret = readSessionSecret(process.env.SESSION_SECRET);
const sessionStoreEncryptionKey = readSessionSecret(process.env.SESSION_STORE_ENCRYPTION_KEY);
const sessionCookieSecure = clientOrigins.cookieSecure;
const guestCartInactivityDays = readGuestCartInactivityDays(process.env.GUEST_CART_INACTIVITY_DAYS);
const performanceInstrumentationEnabled = readPerformanceInstrumentationEnabled(
  process.env.PERFORMANCE_INSTRUMENTATION_ENABLED,
);

export const config: AppConfig = {
  port: readPort(process.env.PORT),
  clientOrigin,
  clientOrigins: clientOrigins.allowed,
  nodeEnv,
  sessionSecret,
  sessionStoreEncryptionKey,
  sessionCookieSecure,
  sessionCookieName: sessionCookieSecure ? '__Host-auth.sid' : 'auth.sid',
  sessionConfigurationReady: Boolean(
    sessionSecret && sessionStoreEncryptionKey && sessionSecret !== sessionStoreEncryptionKey,
  ),
  guestCartInactivityDays,
  performanceInstrumentationEnabled,
  localPaymentSimulatorEnabled: localPaymentSimulator.enabled,
  localPaymentSimulatorMode: localPaymentSimulator.mode,
  vnpaySandbox: resolveVnpaySandboxConfiguration({
    enabled: process.env.VNPAY_SANDBOX_ENABLED,
    nodeEnv,
    tmnCode: process.env.VNPAY_TMN_CODE,
    hashSecret: process.env.VNPAY_HASH_SECRET,
    returnUrl: process.env.VNPAY_RETURN_URL,
    ipnUrl: process.env.VNPAY_IPN_URL,
    serverIp: process.env.VNPAY_SERVER_IP,
  }),
  // Persisted historical VNPAY refund responses are re-verified with the same credentials.
  vnpayLegacyVerification: {
    tmnCode: /^[A-Za-z0-9]{8}$/.test(process.env.VNPAY_TMN_CODE?.trim() ?? '')
      ? process.env.VNPAY_TMN_CODE!.trim()
      : null,
    hashSecret: process.env.VNPAY_HASH_SECRET?.trim() || null,
  },
  ...databaseConfig,
};
