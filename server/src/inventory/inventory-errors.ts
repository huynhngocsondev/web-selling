import type { Response } from 'express';

export class InventoryError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'InventoryError';
  }
}

export function inventoryInvalid(message = 'Thông tin phiếu kho không hợp lệ.'): InventoryError {
  return new InventoryError(400, 'INVENTORY_INPUT_INVALID', message);
}

export function inventoryNotFound(message = 'Không tìm thấy SKU hoặc phiếu kho.'): InventoryError {
  return new InventoryError(404, 'INVENTORY_NOT_FOUND', message);
}

export function inventoryForbidden(
  message = 'Bạn không có quyền thực hiện thao tác kho này.',
): InventoryError {
  return new InventoryError(403, 'FORBIDDEN', message);
}

export function inventoryConflict(
  message = 'Dữ liệu kho đã thay đổi. Hãy tải lại và kiểm tra trước khi thử lại.',
): InventoryError {
  return new InventoryError(409, 'INVENTORY_CONFLICT', message);
}

export function inventoryUnavailable(
  message = 'Chức năng kho hiện chưa sẵn sàng. Vui lòng thử lại sau.',
): InventoryError {
  return new InventoryError(503, 'INVENTORY_UNAVAILABLE', message);
}

function duplicateKeyName(error: Record<string, unknown>): string {
  if (typeof error.message === 'string') return error.message;
  return '';
}

export function sendInventoryError(response: Response, error: unknown): void {
  if (error instanceof InventoryError) {
    response.status(error.status).json({
      error: { code: error.code, message: error.message },
    });
    return;
  }

  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
    const details = error as Record<string, unknown>;
    const indexName = duplicateKeyName(details);
    const keyPattern =
      typeof details.keyPattern === 'object' && details.keyPattern !== null
        ? Object.keys(details.keyPattern).join(',')
        : '';
    const message =
      indexName.includes('opening') || keyPattern === 'variantId,kind'
        ? 'SKU này đã có tồn đầu kỳ hoặc phát sinh kho.'
        : indexName.includes('operationKey') || keyPattern === 'operationKey'
          ? 'Dòng phiếu này đã được ghi nhận.'
          : indexName.includes('Code') || /Code_1/.test(indexName)
            ? 'Mã phiếu đã được sử dụng.'
            : 'Phiếu kho bị trùng dữ liệu. Hãy kiểm tra lại trước khi thử lại.';
    response.status(409).json({ error: { code: 'INVENTORY_CONFLICT', message } });
    return;
  }

  response.status(503).json({
    error: {
      code: 'INVENTORY_UNAVAILABLE',
      message: 'Chức năng kho hiện chưa sẵn sàng. Vui lòng thử lại sau.',
    },
  });
}
