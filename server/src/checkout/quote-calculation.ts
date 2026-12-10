const MAX_INT64 = 9_223_372_036_854_775_807n;

export class CheckoutQuoteError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CheckoutQuoteError';
  }
}

export interface ShippingQuoteGroup {
  id: string;
  code: string;
  name: string;
  perUnitSurchargeVnd: bigint;
  isActive: boolean;
}

export interface ShippingQuoteInputLine {
  lineId: string;
  quantity: bigint;
  group?: ShippingQuoteGroup;
}

export interface ShippingQuoteInput {
  baseFeeVnd?: bigint;
  isServed: boolean;
  lines: ShippingQuoteInputLine[];
}

export interface ShippingQuoteLine {
  lineId: string;
  quantity: bigint;
  groupId: string;
  groupCode: string;
  groupName: string;
  perUnitSurchargeVnd: bigint;
  surchargeTotalVnd: bigint;
}

export interface ShippingBreakdown {
  baseFeeVnd: bigint;
  groupSurchargeVnd: bigint;
  shippingFeeVnd: bigint;
  lines: ShippingQuoteLine[];
}

function assertVnd(value: bigint, field: string): void {
  if (typeof value !== 'bigint' || value < 0n || value > MAX_INT64) {
    throw new CheckoutQuoteError(
      'CHECKOUT_INVALID_INPUT',
      `${field} must be a non-negative int64 VND amount.`,
    );
  }
}

export function calculateShippingQuote(input: ShippingQuoteInput): ShippingBreakdown {
  if (input.baseFeeVnd === undefined || input.baseFeeVnd === null) {
    throw new CheckoutQuoteError(
      'SHIPPING_CONFIGURATION_UNAVAILABLE',
      'A locality base fee must be explicitly configured.',
    );
  }
  assertVnd(input.baseFeeVnd, 'Base fee');
  if (input.isServed !== true) {
    throw new CheckoutQuoteError(
      'SHIPPING_CONFIGURATION_UNAVAILABLE',
      'The selected locality is not currently served.',
    );
  }
  if (!Array.isArray(input.lines)) {
    throw new CheckoutQuoteError('CHECKOUT_INVALID_INPUT', 'Checkout lines are invalid.');
  }

  const lines: ShippingQuoteLine[] = input.lines.map((line) => {
    if (
      typeof line.lineId !== 'string' ||
      line.lineId.length === 0 ||
      typeof line.quantity !== 'bigint' ||
      line.quantity <= 0n ||
      line.quantity > MAX_INT64
    ) {
      throw new CheckoutQuoteError(
        'CHECKOUT_INVALID_INPUT',
        'Each checkout line requires an ID and positive int64 quantity.',
      );
    }
    const group = line.group;
    if (!group || group.isActive !== true) {
      throw new CheckoutQuoteError(
        'SHIPPING_CONFIGURATION_UNAVAILABLE',
        `Shipping group is missing or inactive for line ${line.lineId}.`,
      );
    }
    assertVnd(group.perUnitSurchargeVnd, 'Group surcharge');
    const surchargeTotalVnd = group.perUnitSurchargeVnd * line.quantity;
    if (surchargeTotalVnd > MAX_INT64) {
      throw new CheckoutQuoteError(
        'CHECKOUT_AMOUNT_OVERFLOW',
        'Shipping surcharge exceeds the int64 VND limit.',
      );
    }
    return {
      lineId: line.lineId,
      quantity: line.quantity,
      groupId: group.id,
      groupCode: group.code,
      groupName: group.name,
      perUnitSurchargeVnd: group.perUnitSurchargeVnd,
      surchargeTotalVnd,
    };
  });

  const groupSurchargeVnd = lines.reduce((sum, line) => sum + line.surchargeTotalVnd, 0n);
  const shippingFeeVnd = input.baseFeeVnd + groupSurchargeVnd;
  if (groupSurchargeVnd > MAX_INT64 || shippingFeeVnd > MAX_INT64) {
    throw new CheckoutQuoteError('CHECKOUT_AMOUNT_OVERFLOW', 'Shipping fee exceeds the int64 VND limit.');
  }
  return { baseFeeVnd: input.baseFeeVnd, groupSurchargeVnd, shippingFeeVnd, lines };
}

function breakdownFingerprint(value: ShippingBreakdown): string {
  return JSON.stringify({
    baseFeeVnd: value.baseFeeVnd.toString(),
    groupSurchargeVnd: value.groupSurchargeVnd.toString(),
    shippingFeeVnd: value.shippingFeeVnd.toString(),
    lines: value.lines.map((line) => ({
      lineId: line.lineId,
      quantity: line.quantity.toString(),
      groupId: line.groupId,
      groupCode: line.groupCode,
      groupName: line.groupName,
      perUnitSurchargeVnd: line.perUnitSurchargeVnd.toString(),
      surchargeTotalVnd: line.surchargeTotalVnd.toString(),
    })),
  });
}

export function isSameShippingBreakdown(left: ShippingBreakdown, right: ShippingBreakdown): boolean {
  return breakdownFingerprint(left) === breakdownFingerprint(right);
}
