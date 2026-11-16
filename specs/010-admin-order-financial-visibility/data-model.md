# Data Model: Hiển thị tài chính đơn hàng cho Admin

**Purpose**: Read-only projection of existing financial records. No persisted schema changes are proposed.

## Existing Sources

| Source | Relationship and fields used | Financial meaning |
|---|---|---|
| `Order` | `subtotalVnd`, `shippingFeeVnd`, `totalVnd`, `demoOnly`, `simulationProviderId` | Immutable receivable snapshot and demo/simulator marker. Never recompute from current catalog or shipping configuration. |
| `Payment` | `orderId`, `method`, `status`, `amountDueVnd`, `verifiedReceivedAmountVnd`, `demoOnly`, `providerId` | Payment method/status, due snapshot and amount allocated/settled to the order. Missing Payment is not equivalent to COD UNPAID. |
| `PaymentEvent` receipt | `eventKind=VERIFIED_RECEIPT`, `paymentId`/`orderId`/`claimedOrderId`, `amountVnd`, `currency`, `claimState`, `processingStatus`, `demoOnly` | Verified received-money evidence. A receipt linked to an order is counted once by event identity; preserve received versus allocated distinction. |
| `RefundCase` | `orderId`, `paymentId`, `targetAmountVnd`, `amountRefundedVnd`, `status`, `eventIds`, `receiptEventIds`, `demoOnly` | Legacy reconciliation refund obligation and its cumulative ledger. Detail navigation uses the existing RefundCase detail route. |
| `ReturnRefundObligation` | `orderId`, `paymentId`, `requestId`, `targetAmountVnd`, `amountRefundedVnd`, `status`, `refundEventIds` | Return/cancellation refund obligation and its transfer ledger. Detail navigation uses the linked Admin return request. |
| `PaymentEvent` refund transfer | `eventKind` in `REFUND_TRANSFER_CONFIRMED`, `RETURN_REFUND_TRANSFER_CONFIRMED`, `PROVIDER_REFUND_CONFIRMED`; `refundCaseId`, `returnRefundObligationId`, `bankReference`, `providerAccountScope`, `providerTransactionId`, `amountVnd`, `verifiedAt`, `processingStatus`, `demoOnly` | Actual transfer evidence. Pending `RefundAttempt` is not a transfer. IDs and strong transaction references prevent replay/double-counting. |
| `RefundAttempt` | `paymentId`, `targetKind`, `targetId`, `status`, `amountVnd` | Pending/unknown historical provider attempt may reserve capacity but does not prove money was refunded; excluded from “Đã hoàn”. |

## Proposed Admin Detail Read Projection

The following is a derived DTO, not a MongoDB collection. Fields are optional/null when a source is missing or incomplete; no new financial fact is persisted.

```text
AdminOrderFinancialSummary
├── receivable
│   ├── subtotalVnd: decimal-string | null
│   ├── shippingFeeVnd: decimal-string | null
│   └── totalVnd: decimal-string | null
├── collection
│   ├── method: existing Payment method | null
│   ├── status: existing Payment status | null
│   ├── receivedAmountVnd: decimal-string | null
│   ├── allocatedAmountVnd: decimal-string | null
│   └── dataState: AVAILABLE | INCOMPLETE
└── refund
    ├── dataState: NONE | AVAILABLE | INCOMPLETE
    ├── targetAmountVnd: decimal-string | null
    ├── refundedAmountVnd: decimal-string | null
    ├── remainingAmountVnd: decimal-string | null
    └── records[]
        ├── kind: CASE | RETURN
        ├── id: source record ID
        ├── relatedRequestId: ObjectId | null
        ├── status: source status | null
        ├── targetAmountVnd: decimal-string | null
        ├── refundedAmountVnd: decimal-string | null
        ├── remainingAmountVnd: decimal-string | null
        └── demoOnly: boolean
```

`NONE` is permitted only when both refund source queries succeeded and returned no records. `INCOMPLETE` means at least one required source field/event is absent, malformed, inconsistent, or overlapping ambiguously. Query failure is not represented in a successful DTO; it returns an API error. For per-metric completeness, response fields can independently be `null` where only one metric cannot be computed.

COD `UNPAID` is a known special case: method/status are present and no COD collection event exists, so the UI shows status “Chưa thu” and `receivedAmountVnd = "0"`. If Payment itself is missing, do not infer COD from Order status; display “Chưa có dữ liệu”.

## Aggregation Rules

All sums use non-negative integer VND / `BigInt` server-side; serialize as decimal strings. Unknown is nullable, never encoded as zero.

### Receivable

```text
subtotal = Order.subtotalVnd
shipping = Order.shippingFeeVnd
total = Order.totalVnd
```

Return each snapshot value independently. If a required value is absent/invalid, that metric displays “Chưa có dữ liệu”. Do not repair old snapshots from current products, payment amount, current shipping rate, or line recalculation.

### Received

- Sum each eligible verified receipt event linked to the order once by event ID; keep reconciliation/unallocated receipt state visible as such rather than claiming it was allocated/settled.
- Display `Payment.verifiedReceivedAmountVnd` separately as allocated amount when the two totals differ.
- COD `UNPAID` with a valid Payment and no collection is the explicit known-zero case. Other absent/malformed payment data is unknown.
- Demo/simulator events retain their demo marker and are not described as real money.

### Refund

1. Load `RefundCase` and `ReturnRefundObligation` by Order. If both reads succeed and no record exists, `dataState=NONE` and all aggregate values are zero; expose the no-record message.
2. Include unique obligations once. Source identity is record kind + record ID. If both record types for one Payment overlap, use shared refund-event/strong transaction linkage to identify a proven duplicate. Count a proven identical target once while preserving links to both records. Do not collapse independent targets solely because their amounts match.
3. If both source kinds coexist and their relationship cannot be established from source identity, mark affected aggregate fields incomplete (`null`) rather than summing them or picking a source arbitrarily. Keep each valid source-record link available.
4. “Cần hoàn” is the sum of unique valid target amounts. If any included obligation target is absent/invalid, target and dependent remaining aggregate are unavailable.
5. “Đã hoàn” is the sum of unique, confirmed refund transfer events linked through record event IDs or direct refund-record IDs. Event identity (`PaymentEvent._id`) is the primary deduplication key; use strong provider/account/transaction identity or exact manual transfer reference to detect duplicate event documents. Equal amount/time alone is never identity.
6. Confirmed event amounts must be VND, valid non-negative integer amounts, processed/successful, and consistent with the source record cumulative `amountRefundedVnd`. A pending RefundAttempt or PENDING_REVIEW record contributes zero to actual refunded unless a confirmed transfer is separately recorded. If a positive real cumulative refunded amount has no matching confirmed event, or event and record totals conflict, “Đã hoàn” and dependent remaining total are “Chưa có dữ liệu”. **Demo-only exception**: when the source Order/Payment/refund record is marked `demoOnly`, its stored cumulative value may be shown as a simulated amount without a transfer event, but the demo marker must remain visible and the amount must never be described as real money transferred.
7. “Còn lại” equals unique valid targets minus unique confirmed transfer amounts, and may not be negative. Invalid or inconsistent history is shown as incomplete rather than clamped to zero.

The current return allocation/transfer services explicitly block a return obligation where a RefundCase exists for the same Payment. Any cross-kind overlap is therefore treated as legacy/corrupt/ambiguous data until a shared identity proves otherwise; the detail view never changes those records.
