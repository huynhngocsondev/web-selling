# Historical Data Model — feature 008 trước COD/VNPAY/returns

Tài liệu lưu lịch sử; data model mới tại `data-model.md`.

**Status**: Provider-neutral payment models and ledgers are implemented; provider identity keys remain gated by G-MOMO-01/G-BANK-01. The owner-approved `LOCAL_SIMULATOR` is a separate local-demo/test identity and never represents MoMo, bank money, or real settlement evidence.

## 1. Existing 007 records reused without duplicating their lifecycle

### Order

Reuse the existing `Order` with immutable customer/items/address/shipping snapshots, exact `totalVnd`, order status/history/version, customer-scoped idempotency key/fingerprint and a deadline-policy discriminator.

| Deadline-policy field | Required/meaning |
|---|---|
| `deadlinePolicyVersion` | Optional only for backward compatibility. Missing field means a legacy 007 order and uses its already-stored `paymentExpiresAt`; do not derive or backfill a new deadline. Newly created 008 orders set the exact enum value `008_V1`. |
| `simulationProviderId` | Optional immutable marker `LOCAL_SIMULATOR` on orders placed through the explicit local simulator. Missing means this is not a simulator order. It cannot be changed to another provider/method after creation. |
| `paymentExpiresAt` | Legacy 007 field only; retain its original value (`createdAt + 5 minutes`) for records without `deadlinePolicyVersion`. It is not the payment cutoff or expiry authority for `008_V1`. |
| `paymentDueAt`, `verificationEndsAt` | Required for `008_V1`: `createdAt + 15 minutes` and `paymentDueAt + exactly 5 minutes`. Calculate and persist both at creation; never recalculate from later configuration. |

Payment records reference the Order; they do not create a parallel order state or override D-03–D-06. Legacy handling is a read/worker policy, not a migration that extends old reservations.

The internal `createInternalOrder` transaction remains responsible for quote/config revalidation, snapshots, reservations, reservation movements and full-cart CAS clear. Public orchestration calls it once after CUSTOMER confirms the current quote and payment configuration preflight succeeds. Retries recover the same Order.

### InventoryReservation

Keep one matching reservation per Order line, with current 007 states:

| Transition | Eligibility / effect |
|---|---|
| `HELD → ALLOCATED` | Verified full amount using eligible receipts (`receivedAt < paymentDueAt`, `verifiedAt < verificationEndsAt`) and Order still eligible; no `onHand` or `reserved` change. |
| `HELD → RELEASED` | CUSTOMER cancel or expiry wins; decrement `reserved` once, keep `onHand` unchanged. For `008_V1`, `expiresAt = verificationEndsAt`; for legacy 007, preserve the stored `expiresAt`/`paymentExpiresAt` deadline. Under D-03, attempt `PENDING`/`UNKNOWN` does not block cancel before PAID commit; a later receipt cannot reopen/re-reserve. |
| `ALLOCATED → CONSUMED` | Existing ADMIN D-06 `PROCESSING → SHIPPING` transaction; decrement `onHand` and `reserved` equally once. |

`InventoryReservation.expiresAt` is immutable per row: new `008_V1` reservations store the Order's `verificationEndsAt`; legacy reservations retain their original stored expiry. Expiry worker queries and request-triggered expiry must select/recheck by the linked Order's deadline policy; never recompute legacy reservation expiry from the new 15+5-minute rule.

Payment resolution must use the same conditional state boundaries and must not add another stock/reservation service.

## 2. Proposed payment lifecycle entities

### Payment summary — one per Order (technical proposal)

| Field | Meaning / invariant |
|---|---|
| `orderId`, `customerId` | Unique Order link and owner snapshot, resolved server-side. |
| `method` | Immutable `MOMO` or `BANK_TRANSFER` for real methods, or `LOCAL_SIMULATOR` only in an explicitly enabled local demo/guarded test. Same-order method/provider switching is forbidden. |
| `providerId` | Immutable provider namespace. Real methods require their verified provider ID; simulator records require exactly `LOCAL_SIMULATOR` and remain isolated from other methods/providers. |
| `status` | R-06 payment summary state. It is independent from Order status and refund progress. |
| `amountDueVnd` | Exact copy of backend `Order.totalVnd`; never client-controlled. |
| `verifiedReceivedAmountVnd` | BigInt/int64 sum of uniquely claimed verified receipts; never a float or caller-supplied total. |
| `deadlinePolicyVersion` | New-payment discriminator; exact `008_V1`. Missing means legacy 007 and must not be backfilled just to extend expiry. |
| `paymentDueAt`, `verificationEndsAt` | Required only for `008_V1`; exact immutable Order deadlines `createdAt + 15m` and `paymentDueAt + 5m`. Fixed grace; calculate/persist both at creation. Retry/reload/config changes never alter either. |
| `settlementTiming` | Proposed audit classification captures receipt eligibility (`receivedAt < paymentDueAt`), decision cutoff (`verifiedAt < verificationEndsAt`) and Order state; late receipt may coexist with Order `CANCELLED`. |
| `version`, timestamps | Compare-and-set and audit chronology for admin/payment races. |

Proposed R-06 summary-state interpretation (provider/attempt outcomes must be normalized only after official contract verification):

| Payment state | Proposed meaning |
|---|---|
| `UNPAID` | Payment lifecycle exists but no active attempt or verified receipt is known. |
| `PENDING` | Verification window is open and amount due is not fully verified, including active/unknown attempt or short eligible receipts. Charge is disabled from `paymentDueAt`; only query/inbound events/reconciliation continue in grace. |
| `PAID` | Eligible verified receipts cover at least amount due and settlement satisfied D-02. Actual late receipt evidence remains in PaymentEvent/reconciliation and does not make the payment summary PAID or confirm the Order. |
| `FAILED` | Provider definitively confirms a non-success attempt; never map timeout/unknown to FAILED. A later charge retry remains same method and strictly before `paymentDueAt`. |
| `EXPIRED` | `verificationEndsAt` elapsed without a fully verified payment. Any partial/late receipts remain visible and reconcilable. |
| `CANCELLED` | A payment transaction was definitively cancelled. Whether a provider-specific terminal cancel qualifies for retry must follow official provider status semantics and PD-04; no retry while result is ambiguous. |

Do not transition the Order to `CONFIRMED` from Payment `PAID` alone; verify cutoff, current Order status/version and every matching reservation in the same settlement transaction.

### PaymentAttempt — individual handoff/charge attempt

One record per attempt/request, not per actual receipt.

| Field | Meaning / invariant |
|---|---|
| `paymentId`, `orderId`, `attemptId` | Stable references. Attempt identity survives duplicate API requests. |
| `method` | Equals immutable Payment method. |
| `providerId` | Equals immutable Payment provider namespace; simulator attempts use only `LOCAL_SIMULATOR`. |
| `idempotencyKey`, `requestFingerprint` | Stable same-operation key; identical retries recover the same attempt, changed payload conflicts. |
| `status` | Proposed `READY_TO_SUBMIT`, `SUBMITTING`, `PENDING`, `UNKNOWN`, `FAILED_CONFIRMED`, `SUCCEEDED_VERIFIED`, `CANCELLED`, `EXPIRED`. These are attempt states, not additional R-06 Payment states. |
| `providerRequestReference`, `providerTransactionId` | Non-secret provider correlation and final transaction ID only after provider contract is verified. Do not equate request ID, callback ID and actual money transaction ID. |
| `createdAt`, `submittedAt`, `lastCheckedAt`, `resolvedAt`, `expiresAt` | Server timestamps; for `008_V1`, attempt charge cutoff is `paymentDueAt` and evidence verification window ends at `verificationEndsAt`; for legacy orders, replay/read logic preserves the original `paymentExpiresAt` policy. |
| `failureCode`, `resultSource`, `nextStatusCheckAt`, `version` | Normalized non-secret evidence, restart/status-query schedule and CAS state. |

For an unknown network result, persist `UNKNOWN`, keep the existing Order, and query/await the same attempt; no new charge until a definitive failure is verified. Provider calls occur outside database transactions.

The existing Order/Reservation creation transaction must also create the Payment summary and a local initial `READY_TO_SUBMIT` handoff-attempt record (or enlist an equivalent payment-intent participant). This makes the intended payment recoverable if the process crashes immediately after commit. Before the provider call, persist `SUBMITTING` with a stable attempt/request reference, then call outside the transaction. A crash/timeout after `SUBMITTING` is ambiguous and recovers as `UNKNOWN`; query the same provider attempt before resubmitting. If no provider idempotency or status query can prove whether the charge was created, keep the attempt unknown and do not issue a new charge. Never create another Order or hold to recover a handoff.

### PaymentEvent — compact durable inbox, receipt ledger and audit trail

Use one durable PaymentEvent ledger with distinct `eventKind` values instead of separate callback-inbox, receipt-ledger and generic audit collections. Provider delivery/result, actual money and ADMIN decisions remain distinct event kinds and are never represented as the same state; this avoids duplicate copies of a provider payload. Financial evidence and audit entries are append-only. Processing/claim state may advance with CAS, and each Payment/Attempt/Reconciliation status transition appends its own event.

| Field | Meaning / invariant |
|---|---|
| `eventKind` | Proposed `PROVIDER_STATUS`, `ATTEMPT_STATUS_TRANSITION`, `PAYMENT_STATUS_TRANSITION`, `VERIFIED_RECEIPT`, `ADMIN_RECONCILIATION`, `REFUND_TRANSFER_CONFIRMED`, `REJECTED_DELIVERY`. |
| `provider`, `providerAccountScope`, `providerEventId` | Provider namespace/account and stable delivery ID if documented. Unique scope must be verified per provider; do not assume global uniqueness. |
| simulator marker | Local simulator events use `provider = LOCAL_SIMULATOR`, `providerAccountScope = LOCAL_SIMULATOR`, and `source = LOCAL_SIMULATOR`; these durable markers must never be rewritten as `MOMO` or bank-feed evidence. |
| `providerTransactionId` | Stable ID of the actual money movement for `VERIFIED_RECEIPT` events only; distinct from callback/request/attempt ID. Final uniqueness scope is a provider gate. |
| `paymentId`, `orderId`, `paymentAttemptId` | Optional links resolved by the backend. A receipt event may be claimed by at most one Order. |
| `source`, `payloadFingerprint`, `signatureVersion` | Minimal sanitized provenance/replay data; never store a secret, signature key or unnecessary payer account details. |
| `receivingAccountScope`, `orderMemo`, `bankReference` | Match evidence; preserve original memo separately from any parsed provider code. |
| `amountVnd`, `currency` | Exact receipt/refund amount and currency for applicable event kinds, validated as VND and within int64. |
| `receivedAt` | Source/bank-reported transaction time with documented timezone/precision; D-02 requires trustworthy `receivedAt < paymentDueAt` for order settlement. Unknown/untrusted time cannot qualify. |
| `observedAt`, `verifiedAt`, `processedAt`, `actorId` | Separate server times; D-02 requires `verifiedAt < verificationEndsAt`. ADMIN actions carry ADMIN actor; provider events use system source. |
| `processingStatus`, `processingLeaseOwner`, `processingLeaseUntil` | Durable inbox/recovery state; expired leases are reclaimable after restart without duplicate financial effects. |
| `attemptCount`, `nextAttemptAt`, `lastErrorCode` | Bounded retry/backoff metadata for internal event processing/status queries; store non-secret error codes only. |
| `claimState`, `claimedOrderId`, `reconciliationId`, `refundCaseId` | Receipt association and audit links. One actual transaction can settle at most one Order and appear in one settled reconciliation. |
| `statusBefore`, `statusAfter`, `reasonCode` | State-transition evidence for attempt/payment/admin actions; append a separate event rather than overwriting history. |
| `idempotencyKey`, `createdAt` | Stable admin/recovery action identity and immutable ledger time. |

Persist an authenticated event durably before provider-specific acknowledgment. Dedupe delivery replay by provider/account/event ID and actual money by provider/account/transaction ID after those scopes are verified. If stable IDs are missing or their scope is unknown, do not auto-PAID or mint a new ID per delivery. At startup and on a bounded interval, a recovery worker scans unprocessed events and due unknown-attempt queries; workers claim with short conditional leases that can be reclaimed after restart. External status queries run outside MongoDB transactions; results use short idempotent transactions. If the provider has no status-query/reconciliation API, unknown stays pending for a later event or ADMIN review. No TTL removes event/audit records.

### PaymentReconciliation — ADMIN review/aggregation

| Field | Meaning / invariant |
|---|---|
| `orderId`, `paymentId` | One Order/payment under review. |
| `receiptEventIds` | Distinct `VERIFIED_RECEIPT` event IDs that are verified and currently unclaimed. The server computes their sum with BigInt; the request cannot supply an authoritative total. |
| `amountDueVnd`, `verifiedReceiptTotalVnd`, `surplusVnd` | Snapshot/computed values for review; reject overflow, duplicate receipt, wrong order or stale versions. |
| `status` | Proposed `OPEN`, `CONFIRMED_PAID`, `LATE_REFUND_REQUIRED`, `SURPLUS_REFUND_REQUIRED`, `CLOSED_NO_MATCH`; status names are technical proposals. |
| `createdBy`, `resolvedBy`, `createdAt`, `resolvedAt`, `expectedOrderVersion` | ADMIN audit and stale-action protection. |
| `eventIds` | References to append-only PaymentEvent audit decisions and state transitions for this case. |
| `reason`, `resolution`, `notes` | Structured decision/audit; avoid storing raw personal banking evidence. |

PD-03 auto-match remains one exact receipt only. PD-05 manual aggregation may confirm only using receipts each with trustworthy `receivedAt < paymentDueAt`, and only if ADMIN decision completes before `verificationEndsAt`; total equal settles, excess settles with an exact surplus refund target. A short total remains pending during the verification window. Receipt received at/after paymentDueAt is excluded from the total; if it arrives while the Order remains pending in grace, record/queue it without changing Order or releasing its hold. At/after verificationEndsAt or after cancellation, D-02 overrides aggregation: keep CANCELLED, release/retain released reservations and create late-money refund review instead of reopening the Order.

### RefundCase — manual-only refund workflow

| Field/entity | Meaning / invariant |
|---|---|
| `RefundCase.orderId`, `receiptEventIds`, `reconciliationId` | Link an ADMIN-created refund obligation to the one Order and actual receipt events/reconciliation. Late-payment reason follows D-02; on-time surplus reason follows PD-05. |
| `targetAmountVnd` | Backend-calculated amount to return: verified late funds for D-02, or only overpayment surplus for PD-05. |
| `amountRefundedVnd` | Cumulative amounts from actual Admin-confirmed refund events; must be `0 <= refunded <= target`. |
| `status` | Proposed `PENDING_REVIEW`, `PARTIALLY_REFUNDED`, `REFUNDED`; partial may be derived from amounts. `REFUNDED` only when total actual refund events cover the entire target. |
| Refund transfer events | Each actual manual transfer is an append-only `PaymentEvent` with amount, transfer reference, ADMIN actor, server confirmation time and idempotency/reference key. Duplicate/out-of-order submissions cannot count twice. |
| `createdBy`, `refundConfirmedBy` | ADMIN identity. Callback/feed cannot create a case or mark it refunded. |
| `eventIds` | References to append-only PaymentEvent case/refund audit entries. |

Refund progress never reopens an Order or changes/allocates stock. Late payments on a CANCELLED order are not converted to on-time payments; overpayment surplus on an on-time paid order is a separate manual refund target.

## 3. Amounts, identities and transitions

- `amountDueVnd` is always copied from backend `Order.totalVnd`; all sums use BigInt/int64 and reject overflow. JSON amounts are decimal strings.
- Inbound provider delivery ID, attempt/request ID and actual transaction ID are separate identities. One actual transaction ID cannot create two receipts or settle two Orders. Provider-account scope is part of the dedupe gate when identifiers are not globally unique.
- A customer/order idempotency retry recovers the existing 007 Order and payment orchestration state. Payment handoff retry does not invoke order creation again or clear/hold cart again.
- Preflight absence of shipping rate or required payment config returns a clear unavailable result before committing the new Order. After the 007 transaction commits, an external handoff failure/timeout cannot roll back or recreate the Order; persist a terminal failure or UNKNOWN attempt against that same Order.
- Provider notification ingestion first authenticates and stores a deduplicated inbox event. An idempotent startup/periodic recovery worker resumes unprocessed events and eligible unknown-attempt queries after restart using conditional leases and bounded retries. Processing uses short DB transactions; never hold a database transaction open during MoMo/feed network calls.
- On-time exact auto-match or on-time ADMIN reconciliation: in one transaction CAS the current Order/payment version, claim each distinct receipt, mark payment settled, set Order `CONFIRMED`, transition all exact matching reservations `HELD → ALLOCATED`, and write audit events. No onHand/reserved delta occurs.
- Short/over/multiple/wrong-memo events are not auto-PAID. ADMIN reconciliation recomputes the full receipt sum and uses an expected version. Receipt claims, payment/order transition, reservation allocation, surplus refund-case creation and audit commit or roll back as one database unit.
- Confirmation requires both trustworthy `receivedAt < paymentDueAt` and `verifiedAt < verificationEndsAt`. A receipt received before paymentDueAt can be verified during grace; a receipt received at/after paymentDueAt is late even if verified within grace. If that late receipt arrives before verificationEndsAt while Order is still pending, record/queue it but keep Order `PENDING_PAYMENT` and reservation `HELD`; it does not itself trigger cancellation. If verification is at/after verificationEndsAt or Order is already cancelled, record the receipt but do not resurrect Order/reservation. At `now >= verificationEndsAt`, share the 007 cancel/release transition in the same session/transaction; do not nest transactions or duplicate stock logic. If cancellation/expiry wins first, record the receipt separately and reconcile/refund while Order stays CANCELLED.
- Proposed 007 service refactor: extract the current private HELD-reservation release routine into a session-scoped operation used by `expirePendingOrder`, `cancelCustomerOrder`, and payment-result processing. Per D-03, cancellation may win while an attempt is PENDING/UNKNOWN if PAID has not committed; if verification wins first, cancel is rejected. The callers own one outer transaction and pass its session; never call a transaction-opening expiry service from inside another transaction.
- D-06 SHIPPING and `ALLOCATED → CONSUMED` remain exclusively in the existing 007 fulfillment service.
- No TTL deletion for financial events, receipts, reconciliation, attempts, refunds or audit records.

### Local simulator records — owner-approved local-only extension

- Simulator placement stores `Order.simulationProviderId`, `Payment.providerId`, `PaymentAttempt.providerId`, and each `PaymentEvent.provider/source = LOCAL_SIMULATOR`. Receipt event IDs and transaction IDs are stable within the local simulator account scope and use the existing durable event deduplication indexes.
- The simulator may create only the normalized status/receipt events needed to exercise the existing orchestration and settlement paths. It cannot directly update Payment to PAID, Order to CONFIRMED, Reservation state, balances, or movements. The same matching, deadlines, CAS and transaction invariants remain authoritative.
- A simulated receipt may settle only a `LOCAL_SIMULATOR` Payment with a `LOCAL_SIMULATOR` attempt/provider marker. A simulated event cannot settle a MOMO or BANK_TRANSFER Payment. No external notification, provider call, account lookup, or money transfer occurs.
- Local demo sample shipping configuration and catalog items are marked as demo data; demo seed uses a separate guarded `furniture_payment_demo` database and never reads/copies business records or credentials from `furniture_dev`.
- No refund-transfer simulator is enabled in this increment. Any future simulated refund must have a distinct event/label and cannot be serialized as an actual transfer.

## 4. Candidate logical indexes and unresolved provider mapping

Final Mongo index syntax depends on the selected provider and its verified ID scope. Proposed constraints:

- unique Payment per Order;
- unique per-Payment attempt idempotency key;
- unique provider delivery ID for `PaymentEvent` inbox records within provider/account scope, if the official contract supplies a stable ID;
- unique actual receipt identity for `VERIFIED_RECEIPT` events using provider + verified account/tenant scope + actual transaction ID;
- unique receipt claim/allocation so one receipt cannot be reused across orders/reconciliations;
- unique manual refund event reference/idempotency key within its RefundCase;
- query indexes for customer order history, due unpaid order expiry, ADMIN pending reconciliation and refund cases.

G-MOMO-01/G-BANK-01 must establish transaction ID scope and webhook/API mapping before selecting production constraints. If no authoritative stable ID can be verified, do not auto-match or auto-PAID that receipt source.
