import {
  decodeApiResponse,
  isApiHealthResponse,
  isDatabaseReadinessResponse,
  isDemoResponse,
  type ApiResponseValidator,
  type ApiHealthResponse,
  type ApiResult,
  type DatabaseReadinessResponse,
  type DemoResponse,
} from './api-response.js';

export type {
  ApiHealthResponse,
  ApiResult,
  DatabaseReadinessResponse,
  DatabaseStatus,
  DemoResponse,
} from './api-response.js';

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();

async function getJson<T>(
  path: string,
  validator: ApiResponseValidator<T>,
): Promise<ApiResult<T>> {
  if (!apiBaseUrl) {
    return {
      ok: false,
      message: 'Thiếu VITE_API_BASE_URL trong cấu hình frontend.',
    };
  }

  try {
    const response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}${path}`, {
      headers: { Accept: 'application/json' },
    });
    return await decodeApiResponse(response, validator);
  } catch {
    return {
      ok: false,
      message: 'Không gọi được backend. Kiểm tra server và VITE_API_BASE_URL.',
    };
  }
}

export function getDemoResponse(): Promise<ApiResult<DemoResponse>> {
  return getJson('/api/demo', isDemoResponse);
}

export function getApiHealth(): Promise<ApiResult<ApiHealthResponse>> {
  return getJson('/api/health', isApiHealthResponse);
}

export function getDatabaseReadiness(): Promise<ApiResult<DatabaseReadinessResponse>> {
  return getJson('/api/health/database', isDatabaseReadinessResponse);
}
