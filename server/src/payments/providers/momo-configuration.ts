export type MomoSandboxConfiguration =
  | { status: 'UNAVAILABLE'; missing: string[] }
  | { status: 'CONFIGURED'; partnerCode: string; accessKey: string; secretKey: string; returnUrl: string; ipnUrl: string };

function validHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return value.length <= 255 && url.protocol === 'https:' && !url.username && !url.password && !url.hash;
  } catch { return false; }
}

/** Sandbox configuration is backend-only and default-off. The production API is never selected here. */
export function resolveMomoSandboxConfiguration(input: {
  enabled?: string; contractVerified?: string; nodeEnv: string; partnerCode?: string; accessKey?: string; secretKey?: string; returnUrl?: string; ipnUrl?: string;
}): MomoSandboxConfiguration {
  const missing: string[] = [];
  if (input.enabled !== 'true') missing.push('MOMO_SANDBOX_DISABLED');
  if (input.contractVerified !== 'true') missing.push('MOMO_OFFICIAL_CONTRACT_UNVERIFIED');
  if (input.nodeEnv !== 'development' && input.nodeEnv !== 'test') missing.push('MOMO_ENVIRONMENT_UNSUPPORTED');
  const partnerCode = input.partnerCode?.trim() ?? '';
  const accessKey = input.accessKey?.trim() ?? '';
  const secretKey = input.secretKey?.trim() ?? '';
  const returnUrl = input.returnUrl?.trim() ?? '';
  const ipnUrl = input.ipnUrl?.trim() ?? '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(partnerCode)) missing.push('MOMO_PARTNER_CODE_INVALID');
  if (!accessKey) missing.push('MOMO_ACCESS_KEY_MISSING');
  if (!secretKey) missing.push('MOMO_SECRET_KEY_MISSING');
  if (!validHttpsUrl(returnUrl)) missing.push('MOMO_RETURN_URL_INVALID');
  if (!validHttpsUrl(ipnUrl)) missing.push('MOMO_IPN_URL_INVALID');
  return missing.length
    ? { status: 'UNAVAILABLE', missing }
    : { status: 'CONFIGURED', partnerCode, accessKey, secretKey, returnUrl, ipnUrl };
}
