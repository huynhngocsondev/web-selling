import BusinessEvent from '../models/BusinessEvent.js';
import CostValuationDeclaration from '../models/CostValuationDeclaration.js';
import DeliveryLossBatch from '../models/DeliveryLossBatch.js';
import FailedDeliveryReturn from '../models/FailedDeliveryReturn.js';
import InventoryCostBalance from '../models/InventoryCostBalance.js';
import InventoryCostEvent from '../models/InventoryCostEvent.js';
import IssuedLineCostSnapshot from '../models/IssuedLineCostSnapshot.js';
import ReportScopeClassification from '../models/ReportScopeClassification.js';
import SalesDeductionDecision from '../models/SalesDeductionDecision.js';

export interface CostIndexSpec {
  collection: string;
  name: string;
  key: Record<string, 1 | -1>;
  options: Record<string, unknown>;
}

/** COD-only index plan. Deferred VNPAY models are deliberately excluded. */
const models = [
  InventoryCostBalance,
  CostValuationDeclaration,
  InventoryCostEvent,
  IssuedLineCostSnapshot,
  BusinessEvent,
  ReportScopeClassification,
  SalesDeductionDecision,
  DeliveryLossBatch,
  FailedDeliveryReturn,
];

export function costIndexPlan(): CostIndexSpec[] {
  return models.flatMap((model) =>
    model.schema.indexes().map(([key, options]) => {
      if (typeof options?.name !== 'string' || !options.name) {
        throw new Error(`${model.modelName} has an unnamed index; refusing cutover.`);
      }
      return {
        collection: model.collection.name,
        name: options.name,
        key: key as Record<string, 1 | -1>,
        options: { ...options },
      };
    }),
  );
}

export function canonicalIndexSpec(spec: Pick<CostIndexSpec, 'key' | 'options'>): string {
  return JSON.stringify({
    key: spec.key,
    unique: spec.options.unique === true,
    sparse: spec.options.sparse === true,
    partialFilterExpression: spec.options.partialFilterExpression ?? null,
  });
}
