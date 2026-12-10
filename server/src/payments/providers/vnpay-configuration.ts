import { isIP } from 'node:net';

export type VnpaySandboxConfiguration =
  | { status: 'UNAVAILABLE'; missing: string[] }
  | {
      status: 'CONFIGURED';
      tmnCode: string;
      hashSecret: string;
      returnUrl: string;
      ipnUrl: string;
      serverIp: string;
    };

/** Sandbox configuration is backend-only and default-off. Production/live VNPAY is never selected here. */
export function resolveVnpaySandboxConfiguration(input: {
  enabled?: string;
  nodeEnv: string;
  tmnCode?: string;
  hashSecret?: string;
  returnUrl?: string;
  ipnUrl?: string;
  serverIp?: string;
}): VnpaySandboxConfiguration {
  const missing: string[] = [];
  if (input.enabled !== 'true') missing.push('VNPAY_SANDBOX_DISABLED');
  if (input.nodeEnv !== 'development' && input.nodeEnv !== 'test')
    missing.push('VNPAY_ENVIRONMENT_UNSUPPORTED');
  const tmnCode = input.tmnCode?.trim() ?? '';
  const hashSecret = input.hashSecret?.trim() ?? '';
  const returnUrl = input.returnUrl?.trim() ?? '';
  const ipnUrl = input.ipnUrl?.trim() ?? '';
  const serverIp = input.serverIp?.trim() ?? '';
  if (!/^[A-Za-z0-9]{8}$/.test(tmnCode)) missing.push('VNPAY_TMN_CODE_INVALID');
  if (!hashSecret) missing.push('VNPAY_HASH_SECRET_MISSING');
  const validUrl = (value: string) => {
    try {
      const url = new URL(value);
      return value.length <= 255 && url.protocol === 'https:' && !url.username && !url.password && !url.hash;
    } catch {
      return false;
    }
  };
  if (!validUrl(returnUrl)) missing.push('VNPAY_RETURN_URL_INVALID');
  if (!validUrl(ipnUrl)) missing.push('VNPAY_IPN_URL_INVALID');
  if (!isIP(serverIp)) missing.push('VNPAY_SERVER_IP_INVALID');
  return missing.length
    ? { status: 'UNAVAILABLE', missing }
    : { status: 'CONFIGURED', tmnCode, hashSecret, returnUrl, ipnUrl, serverIp };
}
