import type { Response } from 'express';
import { Types } from 'mongoose';

export class CatalogError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'CatalogError';
  }
}

export function invalidCatalogInput(message = 'Dữ liệu danh mục không hợp lệ.'): CatalogError {
  return new CatalogError(400, 'INVALID_INPUT', message);
}

export function catalogNotFound(): CatalogError {
  return new CatalogError(404, 'CATALOG_NOT_FOUND', 'Không tìm thấy dữ liệu danh mục công khai.');
}

export function catalogWriteConflict(
  message = 'Dữ liệu vừa thay đổi. Hãy tải lại rồi thử lại.',
): CatalogError {
  return new CatalogError(409, 'CATALOG_CONFLICT', message);
}

export function catalogUnavailable(
  message = 'Danh mục hiện chưa sẵn sàng. Vui lòng thử lại sau.',
): CatalogError {
  return new CatalogError(503, 'CATALOG_UNAVAILABLE', message);
}

export function sendCatalogError(response: Response, error: unknown): void {
  if (error instanceof CatalogError) {
    response.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ?? {}),
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }

  if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
    const keyPattern =
      'keyPattern' in error && error.keyPattern && typeof error.keyPattern === 'object'
        ? (error.keyPattern as Record<string, unknown>)
        : {};
    const duplicateField = ['sku', 'productCode', 'slug'].find((field) => field in keyPattern);
    response.status(409).json({
      error: {
        code: duplicateField ? 'CATALOG_IDENTIFIER_CONFLICT' : 'CATALOG_DUPLICATE',
        message: duplicateField
          ? `Không thể khôi phục vì ${duplicateField} đã được sử dụng.`
          : 'Mã sản phẩm, slug hoặc SKU đã được sử dụng.',
        ...(duplicateField ? { field: duplicateField } : {}),
      },
    });
    return;
  }

  if (
    error &&
    typeof error === 'object' &&
    'name' in error &&
    (error.name === 'ValidationError' || error.name === 'CastError')
  ) {
    response.status(400).json({
      error: { code: 'INVALID_INPUT', message: 'Một hoặc nhiều trường danh mục không hợp lệ.' },
    });
    return;
  }

  if (error && typeof error === 'object') {
    const mongoError = error as { code?: unknown; hasErrorLabel?: (label: string) => boolean };
    if (
      mongoError.code === 112 ||
      mongoError.code === 251 ||
      mongoError.hasErrorLabel?.('TransientTransactionError') ||
      mongoError.hasErrorLabel?.('UnknownTransactionCommitResult')
    ) {
      response.status(409).json({
        error: {
          code: 'CATALOG_CONFLICT',
          message: 'Dữ liệu vừa được thay đổi đồng thời. Tải lại rồi thử lại.',
        },
      });
      return;
    }
  }

  response.status(503).json({
    error: { code: 'CATALOG_UNAVAILABLE', message: 'Danh mục hiện chưa sẵn sàng. Vui lòng thử lại sau.' },
  });
}

export function requireObjectId(value: unknown, fieldName: string): Types.ObjectId {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) {
    throw invalidCatalogInput(`${fieldName} không hợp lệ.`);
  }
  return new Types.ObjectId(value);
}

const MAX_INT64 = 9_223_372_036_854_775_807n;

export function parseVnd(value: unknown): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) {
    throw invalidCatalogInput('Giá phải là chuỗi số nguyên VND không âm.');
  }
  const parsed = BigInt(value);
  if (parsed > MAX_INT64) throw invalidCatalogInput('Giá vượt giới hạn VND được hỗ trợ.');
  return parsed;
}

export function serializeVnd(value: bigint | number | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}
