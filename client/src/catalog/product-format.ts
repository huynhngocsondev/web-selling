export function formatVnd(value: string | null): string {
  return value === null ? 'Chưa có giá' : `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}
