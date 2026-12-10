import { Types, type ClientSession } from 'mongoose';
import IssuedLineCostSnapshot from '../models/IssuedLineCostSnapshot.js';
import { allocateIssuedCost } from './cost-calculation.js';
import { inventoryConflict } from './inventory-errors.js';

/** Allocate a received batch once, including the damaged portion; missing historical cost stays unknown. */
export function allocateReceivedOriginalCost(input: {
  issueQuantity: bigint;
  issuedCostVnd: bigint | null;
  priorPhysicalReceivedQty: bigint;
  receivedQty: bigint;
  sellableQty: bigint;
}): { receivedCostVnd: bigint | null; sellableCostVnd: bigint | null; damagedCostVnd: bigint | null } {
  const { issueQuantity, issuedCostVnd, priorPhysicalReceivedQty, receivedQty, sellableQty } = input;
  if (
    priorPhysicalReceivedQty < 0n ||
    receivedQty <= 0n ||
    sellableQty < 0n ||
    sellableQty > receivedQty ||
    priorPhysicalReceivedQty + receivedQty > issueQuantity
  ) {
    throw inventoryConflict('Hàng thực nhận vượt lượng đã xuất khi phân bổ giá vốn.');
  }
  if (issuedCostVnd === null) return { receivedCostVnd: null, sellableCostVnd: null, damagedCostVnd: null };
  const before = allocateIssuedCost(issuedCostVnd, issueQuantity, priorPhysicalReceivedQty);
  const sellableCostVnd =
    allocateIssuedCost(issuedCostVnd, issueQuantity, priorPhysicalReceivedQty + sellableQty) - before;
  const receivedCostVnd =
    allocateIssuedCost(issuedCostVnd, issueQuantity, priorPhysicalReceivedQty + receivedQty) - before;
  return { receivedCostVnd, sellableCostVnd, damagedCostVnd: receivedCostVnd - sellableCostVnd };
}

/** Cumulative allocation from the immutable issue snapshot; a missing legacy snapshot stays unknown. */
export async function originalReceivedReturnCost(
  input: {
    orderId: Types.ObjectId;
    orderItemId: Types.ObjectId;
    priorPhysicalReceivedQty: bigint;
    receivedQty: bigint;
    sellableQty: bigint;
  },
  session: ClientSession,
): Promise<ReturnType<typeof allocateReceivedOriginalCost>> {
  const issued = await IssuedLineCostSnapshot.findOne({
    orderId: input.orderId,
    orderItemId: input.orderItemId,
  })
    .session(session)
    .exec();
  if (!issued) return { receivedCostVnd: null, sellableCostVnd: null, damagedCostVnd: null };
  const issuedCostVnd = issued.costState === 'KNOWN' ? issued.allocatedCostVnd : null;
  if (issued.costState === 'KNOWN' && issuedCostVnd == null) {
    throw inventoryConflict('Snapshot giá vốn xuất không hợp lệ.');
  }
  return allocateReceivedOriginalCost({
    issueQuantity: issued.quantity,
    issuedCostVnd: issuedCostVnd ?? null,
    priorPhysicalReceivedQty: input.priorPhysicalReceivedQty,
    receivedQty: input.receivedQty,
    sellableQty: input.sellableQty,
  });
}
