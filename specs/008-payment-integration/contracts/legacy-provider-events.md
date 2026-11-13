# Historical Provider Event Contract — trước VNPAY

Chỉ lưu lịch sử/legacy; contract hiện hành tại `provider-events.md`.

**Status**: Provider-neutral normalized contract plus the owner-approved LOCAL_SIMULATOR namespace. Concrete MoMo wire format is blocked by G-MOMO-01. Concrete bank-feed format/provider is not selected (G-BANK-01). Never claim simulator or mock payloads are provider evidence.

## Normalized inbound event

After provider-specific authentication and parsing, adapters produce an internal event with:

| Field | Rule |
|---|---|
| `provider` | Approved provider/source namespace; MoMo sandbox environment is explicit and isolated from production. |
| `providerAccountScope` | Non-secret configured merchant/bank-account namespace needed to scope transaction IDs. Exact source field/mapping is verified with the selected provider. |
| `providerEventId` | Stable source delivery/event ID when available; deduplicates retries/replays of the same notification. If unavailable, do not create a fresh random identity on each delivery. |
| `providerTransactionId` | Stable ID of the actual money movement, distinct from callback/request/attempt ID. Unique source scope must be confirmed before selecting final index. |
| `orderReference` | Provider-verified order reference/memo. Preserve raw content minimally for ADMIN review; do not treat provider-parsed code and original memo as interchangeable until provider semantics are verified. |
| `receivingAccountScope` | Identifies the configured account/virtual account receiving the funds; must match the configured project payment destination. |
| `amountVnd`, `currency` | Exact positive integer VND receipt; reject unsupported currency, non-integer, invalid sign and int64 overflow. |
| `receivedAt` | Normalized actual money receipt time only when the selected provider's official contract verifies the source field (for example, provider `paidAt` or bank transaction time), timezone, precision and provenance. Preserve the original field name/value alongside the normalized instant. D-02 requires trustworthy normalized `receivedAt < paymentDueAt`; missing/untrusted time cannot qualify for Order settlement. Never substitute notification arrival or verification time. |
| `notificationReceivedAt`, `verifiedAt` | Separate server times for event arrival and completed verification. D-02 requires `verifiedAt < verificationEndsAt`; neither server time can substitute for `receivedAt` or backdate money. |
| `eventKind`, `result` | Normalized type/result from verified provider data; only verified actual money events become receipt events in the ledger. A failed attempt is not a receipt. |
| `authResult`, `signatureKeyVersion` | Verification result and key version/identifier (never secret/key material). Invalid signature does not become trusted receipt. |

The system stores the original event only to the extent needed for audit/replay; secrets, full signature headers and unnecessary payer account data are not logged. A content fingerprint can detect exact replay but is not a substitute for a stable transaction ID.

## Ingestion and duplicate handling

1. Authenticate the source according to the selected provider's current official contract (MoMo signing/query contract or bank-feed HMAC/API credential plus account identity). Do not use IP allowlisting as the sole proof of money.
2. Parse and normalize amounts/times while preserving original provider identifiers and time semantics.
3. Persist an inbound notification/inbox event idempotently. Reject/review an event without enough stable identity for safe automatic processing.
4. Persist each verified actual receipt once under a provider/account/transaction identity whose uniqueness scope has been proven. Callback/feed delivery ID and actual transaction ID are separate identities.
5. Acknowledgment is returned only after durable event capture, using the provider-specific response contract. Business processing may be retried from the durable inbox without losing the receipt.
6. Processing order is not trusted. A late/replayed event is evaluated against current Order/payment/receipt claims and the fixed deadline; it cannot reapply a prior state transition.

## Receipt ownership and use constraints

- A verified receipt is immutable financial evidence and can be claimed by at most one order. An ADMIN reconciliation may aggregate several distinct verified receipt IDs to one order under PD-05, but a receipt ID can appear in only one settled reconciliation/claim.
- The normalized event is never a direct instruction to mark an arbitrary Order PAID. The backend resolves the order from trusted reference/account rules and rechecks `amountDueVnd`, `verifiedAt`, order version/status, method and reservation state.
- Auto bank confirmation is permitted only for the PD-03 single-receipt exact match. Aggregation, wrong/missing memo, short payment, overpayment, multiple receipts, unknown account or ambiguous order is ADMIN-only reconciliation.
- For PD-05 on-time reconciliation, Admin-selected receipt IDs are read from stored verified records; only receipts with trustworthy `receivedAt < paymentDueAt` count. The server sums them in BigInt and ADMIN must decide before `verificationEndsAt`. Equal-to-due may confirm PAID; surplus may confirm PAID plus a refund target for exactly the excess. Underpayment remains pending through the window; receipts received at/after paymentDueAt are excluded.
- If receipt `receivedAt >= paymentDueAt` arrives while `now < verificationEndsAt` and Order is still pending, capture/queue it for ADMIN review but leave Order `PENDING_PAYMENT` and its hold intact until verificationEndsAt or a winning CUSTOMER cancellation; this receipt does not itself cancel or settle. At/after `verificationEndsAt` without PAID, or if Order is already CANCELLED, capture the receipt, keep Order `CANCELLED`, do not allocate/re-reserve, and route for ADMIN late-money reconciliation/refund per D-02/R-09.
- A refund event is a separate manually-confirmed outgoing money movement, not an inbound receipt and not a provider callback success. Store only after ADMIN attests the actual transfer; actual amounts sum no higher than the target.

## LOCAL_SIMULATOR events — local demo/test only

- Local simulator records use `provider = LOCAL_SIMULATOR`, `providerAccountScope = LOCAL_SIMULATOR` and `source = LOCAL_SIMULATOR`; Order/Payment/Attempt carry the matching persistent simulator marker.
- Only the protected simulator action service can create these events after session, ownership, CSRF, environment and database checks. There is no public arbitrary status/PAID callback.
- The simulator creates only `PROVIDER_STATUS` and `VERIFIED_RECEIPT` events, then reuses event recovery, settlement and reconciliation code. The simulator transport cannot write PAID/CONFIRMED or inventory state directly.
- Repeated callbacks reuse the same local event/transaction identity. A simulated delayed callback preserves distinct synthetic `receivedAt` and `notificationReceivedAt`; a simulated late receipt uses the cutoff and remains reconciliation-only. These timestamps are clearly labelled simulated and are not real provider evidence.
- Timeout marks the same local attempt UNKNOWN. Query is deterministic over the stored simulator scenario for that same attempt and cannot create a new order/attempt or call MoMo/bank.
- Local receipts cannot settle MOMO/BANK_TRANSFER Payments, and local simulator Payments cannot consume MOMO/bank events. No external notification or refund payout is supported.

## Provider-specific verification checklist (gate, not frozen fields)

Before enabling an adapter, its official contract must define and be captured in a provider-specific appendix:

- authoritative success/failure/pending states and status-query behavior;
- signature/checksum canonicalization, key rotation, callback source verification and replay/freshness rules;
- stable transaction ID and account/tenant uniqueness scope; mapping across webhook and reconciliation API;
- event order/retry schedule, acknowledgement deadline and behavior after timeout;
- amount/currency/timezone semantics and receiving-account identification;
- authoritative actual-payment timestamp field, meaning, timezone, precision and provenance; map to normalized `receivedAt` only if official documentation proves it represents when money was received;
- sandbox/test mode isolation and differences from Live/production.

For MoMo, G-MOMO-01 remains open until official sandbox documentation is accessible. For the bank feed, G-BANK-01 remains open until the owner selects the provider/eligible account plan and exact identifiers/fees/onboarding are verified. No sample/test payload or LOCAL_SIMULATOR record is evidence of a real receipt.
