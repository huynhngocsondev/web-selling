import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import mongoose, { Types } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryCostBalance from '../models/InventoryCostBalance.js';
import CostValuationDeclaration from '../models/CostValuationDeclaration.js';
import Variant from '../models/Variant.js';
import User from '../models/User.js';
import { declareCurrentCost } from '../inventory/cost-valuation-service.js';

interface ProposalRow {
  sku: string;
  onHand: string;
  reserved: string;
  expectedVersion?: number;
  priceVnd: number;
  unitCostVnd: number;
  totalVnd?: number;
}

function resolveTarget(): { uri: string; databaseName: string; apply: boolean; file: string } {
  const args = process.argv.slice(2);
  const modeFlag = args.find((arg) => arg === '--dry-run' || arg === '--apply');
  const file = args.filter((arg) => arg !== '--dry-run' && arg !== '--apply');
  if (!modeFlag || file.length !== 1 || file[0].startsWith('--')) {
    throw new Error('Usage: cost-apply-estimated-proposal [--dry-run|--apply] <proposal.json>');
  }
  const mode = process.env.NODE_ENV;
  if (mode !== 'development' && mode !== 'test')
    throw new Error('Proposal apply requires development or guarded test mode.');
  const uri = process.env.COST_APPLY_MONGODB_URI?.trim();
  if (!uri) throw new Error('Set COST_APPLY_MONGODB_URI explicitly.');
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('COST_APPLY_MONGODB_URI is invalid.');
  }
  const queryKeys = [...parsed.searchParams.keys()];
  if (
    parsed.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname.toLowerCase()) ||
    parsed.searchParams.get('replicaSet') !== 'rs0' ||
    queryKeys.length !== 1 ||
    queryKeys[0] !== 'replicaSet' ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('Proposal apply requires a credential-free loopback rs0 URI.');
  }
  const databaseName = decodeURIComponent(parsed.pathname.slice(1));
  if (!databaseName) throw new Error('Database name is missing.');
  if (mode === 'development' && databaseName !== 'furniture_dev') {
    throw new Error('Development apply is limited to furniture_dev.');
  }
  if (mode === 'test' && !/^webselling_auth_(?:inventory|checkout)_[a-z0-9_-]+_test$/.test(databaseName)) {
    throw new Error('Test apply requires a guarded _test database.');
  }
  return { uri, databaseName, apply: modeFlag === '--apply', file: file[0] };
}

function parseProposal(bytes: Buffer): { rows: ProposalRow[]; digest: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('Proposal JSON is invalid.');
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { rows?: unknown }).rows)) {
    throw new Error('Proposal must contain a rows array.');
  }
  const rows = (parsed as { rows: unknown[] }).rows.map((raw) => {
    if (!raw || typeof raw !== 'object') throw new Error('Proposal row is invalid.');
    const row = raw as Record<string, unknown>;
    const parseCount = (value: unknown): string | null =>
      typeof value === 'string'
        ? value
        : Number.isSafeInteger(value) && Number(value) >= 0
          ? String(value)
          : null;
    const onHand = parseCount(row.onHand);
    const reserved = parseCount(row.reserved);
    if (
      typeof row.sku !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/.test(row.sku) ||
      onHand === null ||
      !/^(0|[1-9]\d{0,18})$/.test(onHand) ||
      reserved === null ||
      !/^(0|[1-9]\d{0,18})$/.test(reserved) ||
      BigInt(reserved) > BigInt(onHand) ||
      (row.expectedVersion !== undefined &&
        (!Number.isSafeInteger(row.expectedVersion) || (row.expectedVersion as number) < 0)) ||
      !Number.isSafeInteger(row.priceVnd) ||
      (row.priceVnd as number) <= 0 ||
      !Number.isSafeInteger(row.unitCostVnd) ||
      (row.unitCostVnd as number) <= 0 ||
      (row.totalVnd !== undefined &&
        (!Number.isSafeInteger(row.totalVnd) ||
          row.totalVnd !== (row.unitCostVnd as number) * Number(row.onHand)))
    ) {
      throw new Error('Proposal row has invalid SKU, stock, version or VND values.');
    }
    return { ...row, onHand, reserved } as unknown as ProposalRow;
  });
  return { rows, digest: createHash('sha256').update(bytes).digest('hex') };
}

async function main() {
  const target = resolveTarget();
  const bytes = readFileSync(target.file);
  const proposal = parseProposal(bytes);
  await mongoose.connect(target.uri, { autoIndex: false, autoCreate: false });
  try {
    const db = mongoose.connection.db;
    const hello = await db?.admin().command({ hello: 1 });
    if (mongoose.connection.name !== target.databaseName || hello?.setName !== 'rs0') {
      throw new Error('Proposal apply requires the exact guarded rs0 target.');
    }
    const variants = await Variant.find({ sku: { $in: proposal.rows.map((row) => row.sku) } })
      .select('_id sku productId priceVnd')
      .exec();
    const bySku = new Map(variants.map((variant) => [variant.sku, variant]));
    const balances = await InventoryBalance.find({
      variantId: { $in: variants.map((variant) => variant._id) },
    })
      .select('variantId onHand reserved openingStatus')
      .exec();
    const balanceByVariant = new Map(balances.map((balance) => [String(balance.variantId), balance]));
    const costs = await InventoryCostBalance.find({
      variantId: { $in: variants.map((variant) => variant._id) },
    })
      .select('variantId costState onHandQuantitySnapshot version')
      .exec();
    const costByVariant = new Map(costs.map((cost) => [String(cost.variantId), cost]));
    const shortHash = proposal.digest.slice(0, 16);
    const operationKeys = proposal.rows.map(
      (row) => `legacy-estimate:${shortHash}:${row.sku}:${row.onHand}:${row.unitCostVnd}`,
    );
    const declarations = await CostValuationDeclaration.find({ operationKey: { $in: operationKeys } })
      .select('operationKey')
      .exec();
    const appliedKeys = new Set(declarations.map((declaration) => declaration.operationKey));
    const checks = proposal.rows.map((row, index) => {
      const variant = bySku.get(row.sku);
      const balance = variant ? balanceByVariant.get(String(variant._id)) : undefined;
      const cost = variant ? costByVariant.get(String(variant._id)) : undefined;
      const priceVnd = variant ? (variant as unknown as { priceVnd?: bigint }).priceVnd : undefined;
      const alreadyApplied = appliedKeys.has(operationKeys[index]);
      const reasons: string[] = [];
      if (!variant) reasons.push('SKU_NOT_FOUND');
      if (!balance) reasons.push('BALANCE_NOT_FOUND');
      else if (!alreadyApplied) {
        if (balance.openingStatus !== 'OPENING_RECORDED') reasons.push('OPENING_NOT_RECORDED');
        if (String(balance.onHand) !== row.onHand) reasons.push('ON_HAND_CHANGED');
        if (String(balance.reserved) !== row.reserved) reasons.push('RESERVED_CHANGED');
      }
      if (!alreadyApplied) {
        if (priceVnd === undefined || String(priceVnd) !== String(row.priceVnd))
          reasons.push('PRICE_CHANGED');
        if (Math.round(row.priceVnd * 0.7) !== row.unitCostVnd) reasons.push('UNIT_COST_MISMATCH');
        if (cost && (cost.costState !== 'INCOMPLETE' || String(cost.onHandQuantitySnapshot) !== row.onHand)) {
          reasons.push('COST_STATE_CHANGED');
        }
      }
      return {
        sku: row.sku,
        ok: reasons.length === 0,
        reasons,
        expectedVersion: row.expectedVersion ?? 0,
        reserved: row.reserved,
        alreadyApplied,
      };
    });
    const failed = checks.filter((check) => !check.ok);
    console.log(
      JSON.stringify(
        {
          mode: target.apply ? 'APPLY' : 'DRY_RUN_ONLY',
          database: mongoose.connection.name,
          proposalSha256: proposal.digest,
          rows: proposal.rows.length,
          staleRows: failed,
          applied: [] as string[],
        },
        null,
        2,
      ),
    );
    if (!target.apply) return;
    if (failed.length) throw new Error('Proposal is stale; regenerate it before apply.');
    if (process.env.COST_PROPOSAL_APPROVED_SHA256 !== proposal.digest) {
      throw new Error('Set COST_PROPOSAL_APPROVED_SHA256 to the reviewed proposal hash.');
    }
    const adminId = process.env.COST_PROPOSAL_ADMIN_ID;
    if (
      !adminId ||
      !Types.ObjectId.isValid(adminId) ||
      !(await User.exists({ _id: new Types.ObjectId(adminId), role: 'ADMIN', isActive: true }))
    ) {
      throw new Error('Set COST_PROPOSAL_ADMIN_ID to an active ADMIN.');
    }
    const applied: string[] = [];
    for (const row of proposal.rows) {
      const check = checks.find((candidate) => candidate.sku === row.sku)!;
      const variant = bySku.get(row.sku)!;
      const result = await declareCurrentCost(adminId, {
        variantId: String(variant._id),
        expectedOnHand: row.onHand,
        expectedReserved: check.reserved,
        expectedVersion: check.expectedVersion,
        totalCostVnd: String(row.unitCostVnd * Number(row.onHand)),
        costSource: 'ESTIMATED',
        reason: '70% giá bán hiện tại theo đề xuất đồ án đã được duyệt; không phải giá mua xác minh.',
        sourceNote: 'ESTIMATED_70_PERCENT_OF_CURRENT_PRICE',
        idempotencyKey: `legacy-estimate:${shortHash}:${row.sku}:${row.onHand}:${row.unitCostVnd}`,
        confirmEstimatedCost: true,
      });
      applied.push(row.sku + ':' + result.id);
    }
    console.log(
      JSON.stringify(
        { mode: 'APPLIED', database: mongoose.connection.name, proposalSha256: proposal.digest, applied },
        null,
        2,
      ),
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Proposal apply failed.');
  process.exitCode = 1;
});
