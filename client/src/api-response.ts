import i18n from './i18n';

export interface DemoResponse {
  message: string;
  checkedAt: string;
}

export interface ApiHealthResponse {
  service: 'api';
  status: 'ok';
  checkedAt: string;
}

export type DatabaseStatus =
  | 'connected'
  | 'connecting'
  | 'not_configured'
  | 'configuration_invalid'
  | 'unavailable';

export interface DatabaseReadinessResponse {
  service: 'database';
  status: DatabaseStatus;
  checkedAt: string;
  error?: {
    code: string;
    message: string;
  };
}

export type ApiResult<T> =
  | { ok: true; statusCode: number; data: T }
  | { ok: false; statusCode?: number; data?: T; message: string };

export type ApiResponseValidator<T> = (
  value: unknown,
  statusCode: number,
) => value is T;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    return false;
  }

  return Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

export const isDemoResponse: ApiResponseValidator<DemoResponse> = (
  value,
  statusCode,
): value is DemoResponse =>
  statusCode === 200 &&
  isRecord(value) &&
  typeof value.message === 'string' &&
  value.message.length > 0 &&
  isUtcTimestamp(value.checkedAt);

export const isApiHealthResponse: ApiResponseValidator<ApiHealthResponse> = (
  value,
  statusCode,
): value is ApiHealthResponse =>
  statusCode === 200 &&
  isRecord(value) &&
  value.service === 'api' &&
  value.status === 'ok' &&
  isUtcTimestamp(value.checkedAt);

const databaseErrorCodes: Record<Exclude<DatabaseStatus, 'connected'>, string> = {
  connecting: 'DATABASE_CONNECTING',
  not_configured: 'DATABASE_NOT_CONFIGURED',
  configuration_invalid: 'DATABASE_CONFIGURATION_INVALID',
  unavailable: 'DATABASE_UNAVAILABLE',
};

export const isDatabaseReadinessResponse: ApiResponseValidator<DatabaseReadinessResponse> = (
  value,
  statusCode,
): value is DatabaseReadinessResponse => {
  if (
    !isRecord(value) ||
    value.service !== 'database' ||
    !isUtcTimestamp(value.checkedAt)
  ) {
    return false;
  }

  if (value.status === 'connected') {
    return statusCode === 200 && value.error === undefined;
  }

  if (
    value.status !== 'connecting' &&
    value.status !== 'not_configured' &&
    value.status !== 'configuration_invalid' &&
    value.status !== 'unavailable'
  ) {
    return false;
  }

  if (!isRecord(value.error)) {
    return false;
  }

  return (
    statusCode === 503 &&
    value.error.code === databaseErrorCodes[value.status] &&
    typeof value.error.message === 'string' &&
    value.error.message.length > 0
  );
};

export const VERCEL_PROTECTION_MESSAGE =
  'Truy cập bị chặn bởi Vercel Authentication. Đăng nhập Vercel hoặc dùng https://web-selling.vercel.app/login.';

/** Vercel Deployment Protection answers with an HTML login page instead of API JSON. */
export function isVercelProtectedResponse(response: Response): Promise<boolean> {
  if (!(response.headers.get('content-type') ?? '').includes('text/html')) {
    return Promise.resolve(false);
  }
  return response.clone().text().then(
    (text) => /Vercel/i.test(text),
    () => false,
  );
}

export async function decodeApiResponse<T>(
  response: Response,
  validator: ApiResponseValidator<T>,
): Promise<ApiResult<T>> {
  const protectionCheck = isVercelProtectedResponse(response);
  let data: unknown;

  try {
    data = await response.json();
  } catch {
    if (await protectionCheck) {
      return {
        ok: false,
        statusCode: response.status,
        message: i18n.t('common:api.vercelProtection'),
      };
    }
    return {
      ok: false,
      statusCode: response.status,
      message: i18n.t('common:api.invalidJson'),
    };
  }

  if (!response.ok) {
    const error = isRecord(data) && isRecord(data.error) ? data.error : undefined;
    const message = typeof error?.message === 'string'
      ? error.message
      : i18n.t('common:api.httpResponse', { status: response.status });

    return {
      ok: false,
      statusCode: response.status,
      ...(validator(data, response.status) ? { data } : {}),
      message,
    };
  }

  if (!validator(data, response.status)) {
    return {
      ok: false,
      statusCode: response.status,
      message: i18n.t('common:api.invalidContract'),
    };
  }

  return { ok: true, statusCode: response.status, data };
}
