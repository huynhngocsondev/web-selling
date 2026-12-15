import { Types } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryCostBalance from '../models/InventoryCostBalance.js';
import CostValuationDeclaration from '../models/CostValuationDeclaration.js';
import Variant from '../models/Variant.js';
import { costStockTransitionStaged } from './cost-stock-transition.js';
import { inventoryInvalid, inventoryUnavailable } from './inventory-errors.js';
import { clampPage, diacriticInsensitiveRegex } from '../search-query.js';

function requireCostRead(): void {
  if (!costStockTransitionStaged()) throw inventoryUnavailable('Giá vốn chưa được mở trên dữ liệu ứng dụng.');
}

function paging(query: Record<string, unknown>) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.limit === undefined ? 10 : Number(query.limit);
  if (
    typeof query.page === 'object' ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 1_000_000 ||
    ![10, 20, 50].includes(pageSize)
  )
    throw inventoryInvalid('Trang hoặc số dòng không hợp lệ.');
  return { page, pageSize };
}

export async function listCostBalances(query: Record<string, unknown>) {
  requireCostRead();
  const { page: requestedPage, pageSize } = paging(query);
  if (
    query.state !== undefined &&
    query.state !== '' &&
    query.state !== 'KNOWN' &&
    query.state !== 'INCOMPLETE'
  )
    throw inventoryInvalid('Trạng thái giá vốn không hợp lệ.');
  if (query.q !== undefined && (typeof query.q !== 'string' || query.q.length > 100))
    throw inventoryInvalid('Tìm kiếm tối đa 100 ký tự.');
  const matching = await Variant.find(
    query.q ? { sku: diacriticInsensitiveRegex(String(query.q).trim()) } : {},
  )
    .select('_id sku')
    .sort({ createdAt: -1, _id: -1 })
    .exec();
  const ids = matching.map((variant) => variant._id);
  const [balances, costs] = await Promise.all([
    InventoryBalance.find({ variantId: { $in: ids } }).exec(),
    InventoryCostBalance.find({ variantId: { $in: ids } }).exec(),
  ]);
  const stockById = new Map(balances.map((balance) => [String(balance.variantId), balance]));
  const costById = new Map(costs.map((cost) => [String(cost.variantId), cost]));
  const filtered = matching.flatMap((variant) => {
    const stock = stockById.get(String(variant._id));
    if (!stock || stock.openingStatus !== 'OPENING_RECORDED') return [];
    const cost = costById.get(String(variant._id));
    if (cost && cost.onHandQuantitySnapshot !== stock.onHand)
      throw inventoryUnavailable('Số dư giá vốn chưa khớp tồn kho.');
    const state = cost?.costState ?? (stock.onHand === 0n ? 'KNOWN' : 'INCOMPLETE');
    if (query.state && state !== query.state) return [];
    return [
      {
        variantId: String(variant._id),
        sku: variant.sku,
        onHand: stock.onHand.toString(),
        reserved: stock.reserved.toString(),
        costState: state,
        onHandCostVnd: cost ? (cost.onHandCostVnd?.toString() ?? null) : stock.onHand === 0n ? '0' : null,
        costSource: (cost?.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? null,
        version: cost?.version ?? 0,
      },
    ];
  });
  const page = clampPage(requestedPage, filtered.length, pageSize);
  return {
    items: filtered.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    totalItems: filtered.length,
    totalPages: Math.ceil(filtered.length / pageSize),
  };
}

export async function listCostValuations(query: Record<string, unknown>) {
  requireCostRead();
  const { page: requestedPage, pageSize } = paging(query);
  const filter: Record<string, unknown> = {};
  if (query.variantId !== undefined && query.variantId !== '') {
    if (typeof query.variantId !== 'string' || !Types.ObjectId.isValid(query.variantId))
      throw inventoryInvalid('SKU không hợp lệ.');
    filter.variantId = new Types.ObjectId(query.variantId);
  }
  const totalItems = await CostValuationDeclaration.countDocuments(filter);
  const page = clampPage(requestedPage, totalItems, pageSize);
  const records = await CostValuationDeclaration.find(filter)
    .sort({ postedAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .exec();
  return {
    items: records.map((record) => ({
      id: String(record._id),
      variantId: String(record.variantId),
      onHand: record.onHandSnapshot.toString(),
      reserved: record.reservedSnapshot.toString(),
      totalCostVnd: record.declaredTotalCostVnd.toString(),
      costSource: (record.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
      reason: record.reason,
      sourceNote: record.sourceNote,
      actorId: String(record.actorId),
      postedAt: record.postedAt.toISOString(),
    })),
    page,
    pageSize,
    totalItems,
    totalPages: Math.ceil(totalItems / pageSize),
  };
}
