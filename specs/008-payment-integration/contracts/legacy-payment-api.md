# Historical Payment API Contract — trước COD/VNPAY

Chỉ lưu lịch sử và compatibility; contract mới tại `payment-api.md`.

**Status**: Partially implemented. Public placement and provider-neutral payment/reconciliation/refund APIs exist and fail closed without capability. Exact MoMo provider request/response/signature fields and bank-feed payload remain gated. Owner-approved local simulator routes are local-demo/test-only and are not provider contracts.

## Shared rules

- Resolve actor, active role and CUSTOMER ownership from the server session. Customer routes are CUSTOMER-only; manual payment reconciliation/refund actions are ADMIN-only. STAFF and guests cannot call them.
- Require CSRF protection for session-authenticated mutations. Provider callbacks/feed endpoints use provider-specific authentication/signatures, not browser sessions or CSRF.
- The local simulator is different: its CUSTOMER-owned action route requires session, ownership and CSRF, accepts only a fixed scenario enum plus expected version/idempotency context, and is available only when the server-side local simulator guard passes. It is not an unauthenticated callback endpoint.
- Read routes are `Cache-Control: no-store`. Continue the existing JSON error envelope `{ error: { code, message, details? } }`.
- Client payloads may identify cart/version, address, quote fingerprint, selected method, idempotency key, or ADMIN-selected receipt references. They may not set owner, official prices/fees/totals, verified amount, Payment/Order status, reservation status, or refund completion.
- All VND values are exact decimal integer strings in JSON and BigInt/int64 in domain storage; reject overflow.
- D-03: reuse the existing 007 customer-cancel boundary. `PENDING`/`UNKNOWN` attempts do not block cancel before a PAID settlement commit; cancel and verification race through conditional Order/payment/reservation state. If cancel wins, release once and keep CANCELLED; later receipt is ADMIN reconciliation/refund only. If PAID wins first, reject cancel.
- For `deadlinePolicyVersion=008_V1`, immutable `paymentDueAt = createdAt + 15 minutes` and `verificationEndsAt = paymentDueAt + exactly 5 minutes` are authoritative. Grace is fixed, not configurable per order; persist both deadlines at creation and never recalculate from later configuration. A legacy 007 Order without `deadlinePolicyVersion` uses only its persisted `paymentExpiresAt` and reservation expiry; do not synthesize 008 deadlines. Settlement requires provider-specific receipt timing: MoMo valid signed+matching IPN uses server ingress `receivedAt < paymentDueAt` per owner decision 2026-11-13; VNPAY history retains its separate server-IPN rule; bank receipts follow their selected documented source. Every method requires server `verifiedAt < verificationEndsAt`, matching, active Order and reservations. Keep `receivedAt`, `notificationReceivedAt` and `verifiedAt` distinct; browser Return/query never settle MoMo.
- `ADMIN_DEMO_FIXTURE` is storage-only for Admin sample rows; public placement, payment capability summaries, payment provider selection, handoff/retry, settlement and reconciliation must reject or omit it. Its order/payment/attempt/receipt/refund/transfer records carry `demoOnly=true`; they are read-only and never evidence of actual receipt/refund. This identity does not enable or impersonate `LOCAL_SIMULATOR`.

## CUSTOMER checkout and order/payment status

### `POST /api/orders` — proposed public placement boundary

Authenticated CUSTOMER + CSRF. The customer confirms the current quote and selected method, then the orchestration invokes the 007 internal order/reservation service with the existing cart context, confirmed quote fingerprint and idempotency key.

Request includes expected cart ID/version, recipient/address/locality, quote fingerprint and method. It excludes `customerId`, unit price, shipping fee, amount due, stock, payment outcome and order status. The backend rebuilds/revalidates the quote.

Preflight must verify locality/rate/order readiness and required payment configuration before committing the new order. Missing provider configuration or unavailable shipping rates return a truthful unavailable response with no new order, reservation, cart clear or success message.

The 007 order transaction is extended with a payment-intent participant: it creates the Payment summary and first local `READY_TO_SUBMIT` PaymentAttempt alongside Order/reservations/cart CAS. It does not call the provider. After this transaction commits, the orchestration persists `READY_TO_SUBMIT → SUBMITTING` in a short transaction, calls the provider **outside** the MongoDB transaction, then persists a definitive result or `UNKNOWN`:

- Successful handoff returns the existing order plus payment attempt handoff data (MoMo sandbox continuation or bank-transfer instructions).
- A definitively failed handoff returns the already-created order and failed attempt state, explains that payment was not completed, and permits only the same-method retry strictly before `paymentDueAt`.
- A timeout/uncertain handoff returns the already-created order with `UNKNOWN`/awaiting-verification attempt status. Do not create another order or charge attempt; resolve the original attempt by provider query/callback before retrying.
- If the response is lost after Order/payment intent commit but before the provider result is saved, the same order idempotency key returns that same Order and initial attempt. A stale `SUBMITTING` attempt is treated as `UNKNOWN`; the orchestrator queries/reconciles that attempt before any resend. It does not run order creation again.
- The response must never say “payment successful” or mark PAID merely because the order or provider handoff request was created.

Use one stable client idempotency key for the entire checkout submission. A duplicate same-key/same-fingerprint request recovers the same order and its payment attempt, serializing the persisted current Order/payment state (including expiry/cancellation) rather than resetting it to `PENDING_PAYMENT`; changed payload conflicts. Recovery after browser/network response loss must not rerun order/hold creation.

If the local capability is present, the method is `LOCAL_SIMULATOR` and the response carries `providerId: LOCAL_SIMULATOR`; order/payment/attempt remain marked with that provider identity. The customer is directed to `/payments/simulator/:orderId`. Its banner states “Thanh toán mô phỏng — không dùng tiền thật”; handoff is pending only and return/navigation never confirms payment.

### `POST /api/orders/:orderId/local-simulator/actions` — local demo/test only

Authenticated owning CUSTOMER + CSRF; the route refuses if the feature flag/database guard is not active or the Order/Payment/Attempt are not all bound to `LOCAL_SIMULATOR`. Request accepts only `scenario`, expected versions and an idempotency key; it cannot provide amount, receipt time, PAID status, provider ID, order ID mapping, or stock state. Scenarios are `SUCCESS`, `FAILURE`, `PENDING`, `TIMEOUT_UNKNOWN`, `DELAYED_CALLBACK`, `DUPLICATE_CALLBACK`, `LATE_RECEIPT`, and `QUERY`.

- The adapter simulates transport only; backend writes a durable `LOCAL_SIMULATOR` event through event ingestion/dedup and processes it through the existing recovery/settlement services.
- `QUERY` reads the stored simulated result for the same attempt. It cannot create a new attempt, charge, or order. Unknown remains unchanged until that explicit local query action is requested.
- Delayed callback keeps separate simulated `receivedAt` and `notificationReceivedAt`; late receipt uses a simulator-only cutoff scenario and follows D-02/D-03 without PAID, reopen or re-reserve.
- Replaying the same scenario/event key returns the original event/result. A simulator event cannot settle another method/provider's Payment.
- No external notifications/network calls or refund payouts are made. This contract contains no simulated refund-confirmation action; any future one must carry a visibly separate simulation marker.

### `POST /api/orders/:orderId/payment-attempts` — proposed same-method retry

Authenticated owning CUSTOMER + CSRF. No method-switch field is accepted; the server reads the immutable method from Payment. A new charge attempt is allowed only after the previous attempt is definitively verified failed and strictly before `paymentDueAt`. Pending, `SUBMITTING` or unknown blocks charge retry. Retry preserves the same order, quote snapshot, reservations and both deadlines. At/after `paymentDueAt`, only status query/inbound callback/feed/reconciliation is allowed; no new charge. If the provider lacks an idempotent create-request key, do not resend an ambiguous request; query status until definitive or let the verification window expire.

For bank transfer, the customer may make another transfer while the order is still pending; it creates a separate bank receipt at the feed, not a customer-authored verified payment. A receipt set is not auto-summed; any aggregation is an ADMIN reconciliation action under PD-05.

### Existing order reads, extended in 008

- `GET /api/orders` and `GET /api/orders/:orderId`: retain current owner scoping and order snapshot/history. Extend response with separate payment summary/attempts, verified receipt totals/details appropriate for CUSTOMER, and refund progress. Do not infer PAID from Order `CONFIRMED` or infer “not received” from Order `CANCELLED`.
- Customer may view only their own order/payment/refund data. UI detail supports direct URL/reload and safe login return.

## Provider notifications and bank-feed receipts

### MoMo notify/status query — proposed provider adapter boundary

Provider-specific endpoint and exact request fields are **not frozen** in this contract. Before adapter implementation, G-MOMO-01 requires current official sandbox docs for request signing, result/IPN verification, status query, stable transaction ID, retries and timeouts. The normalized notification must bind to one known PaymentAttempt/order, exact amount/currency and actual provider transaction ID. Redirect/return parameters are untrusted display hints only.

### Bank feed ingress — provider-specific path pending G-BANK-01

Use a dedicated inbound feed route/adaptor after a bank-feed provider is approved. Validate the configured provider identity/signature and receiving-account scope before accepting an event. Persist the notification/receipt idempotently before acknowledging it within the provider's verified delivery deadline. Never parse an unauthenticated event as received money.

An exact-match candidate is eligible for automatic settlement only when all conditions hold: one distinct authenticated receipt; same configured receiving-account scope; memo/order reference exactly maps to this order; currency VND; amount exactly equals backend amount due; trustworthy `receivedAt < paymentDueAt`; `verifiedAt < verificationEndsAt`; order remains eligible and all required reservations still match. A receipt may be verified during grace. The same receipt can never settle a second order.

Short/excess/wrong/missing memo/multiple receipts are stored as separate verified receipts and placed in ADMIN reconciliation; none is automatically PAID. No receipt identifier may be synthesized per delivery to evade deduplication.

## ADMIN reconciliation and refund routes — proposed

All routes below require active ADMIN session and CSRF on mutations. These are design path proposals; final route names can be refined in tasks/contracts without changing the owner-approved actions.

- `GET /api/admin/payments`: server-paginated payment/receipt/reconciliation queue; filters use validated query state and expose only fields required to review an event.
- `GET /api/admin/payments/:paymentId`: order due, attempts, individually verified receipts, memo match state, received/verified timestamps, remaining deadline and audit history.
- `POST /api/admin/payments/:paymentId/manual-receipts`: ADMIN enters a verified bank transaction reference, amount, memo/account scope and source `receivedAt` from an external statement/feed record. Backend records actor and `verifiedAt`; do not upload/store personal bank evidence unless a separate owner decision approves it.
- `POST /api/admin/payments/:paymentId/reconciliations`: body references existing verified, unclaimed receipt IDs and expected payment/order version. Backend recomputes the exact BigInt sum; caller cannot send authoritative totals. Only receipts with trustworthy `receivedAt < paymentDueAt` count. Before `verificationEndsAt`, ADMIN may confirm PAID when eligible total equals due, or when it exceeds due record PAID plus exact surplus target for manual refund. Underpaid stays pending. At/after verificationEndsAt, preserve CANCELLED and route receipts to late-money refund review (D-02).
- `GET /api/admin/refunds`, `GET /api/admin/refunds/:refundCaseId`: list and detail with order, linked receipts, target, actual cumulative refund events, remaining amount and Admin audit. Lists validate page/date/status/query inputs and are Admin-only.
- `POST /api/admin/refunds`: ADMIN creates a refund case only after reviewing verified receipts/late money or a PD-05 surplus reconciliation. The server derives/validates the target from the linked receipts and reconciliation; the client cannot choose an arbitrary refund amount or mark it paid.
- `POST /api/admin/refunds/:refundCaseId/events`: ADMIN records an actually completed manual refund transfer with amount/reference/time and expected version/idempotency key. Backend rejects amounts above remaining target and duplicate refund references. Partial progress is not fully refunded; only completion of the full target by confirmed transfers can mark REFUNDED.

## Settlement state and error behavior

| Condition | Order | Payment/receipt/refund |
|---|---|---|
| Provider handoff created | `PENDING_PAYMENT` | Attempt `PENDING`; no verified receipt and no PAID assertion. |
| Verified eligible receipt(s), received `< paymentDueAt`, verified `< verificationEndsAt` | `CONFIRMED` | Payment `PAID`; reservations `HELD → ALLOCATED` once. |
| Definitive provider failure | Still `PENDING_PAYMENT` if before deadline | Attempt `FAILED_CONFIRMED`; retry same method only. |
| Timeout / unknown result | Unchanged until expiry/cancel or definitive verification | Attempt remains `UNKNOWN`/pending; no new charge retry. |
| CUSTOMER cancel while attempt `PENDING`/`UNKNOWN` and PAID not committed | `CANCELLED` if conditional cancel wins | Release held reservations once; any later receipt is reconciled/refunded, never reopens Order. |
| Verified partial/excess/mismatch/multiple bank receipts | Pending while verification window is open; ADMIN only may aggregate eligible receipts before `verificationEndsAt` | Separate receipt ledger + reconciliation; no auto-PAID. Exclude receipts received at/after `paymentDueAt`; Admin may aggregate eligible funds or record surplus per PD-05. |
| Receipt received at/after `paymentDueAt` while `now < verificationEndsAt` and Order is still pending | Remains `PENDING_PAYMENT`; hold stays active until verification deadline or winning CUSTOMER cancellation | Receipt is ineligible for settlement and queued for ADMIN review; it does not itself cancel Order. |
| At/after `verificationEndsAt` without PAID, or Order already CANCELLED before receipt processing | `CANCELLED`; no reopen/re-reserve | Record actual receipt and route to ADMIN reconciliation/manual refund per D-02/R-09. |
| Actual refund transfer partially recorded | Unchanged (including `CANCELLED`) | Refund progress remains partial/pending; not REFUNDED until target is fully confirmed. |

Errors should distinguish invalid quote, stale cart/quote, unavailable shipping/provider configuration, definitive failure, unknown result, expired/cancelled order, duplicate receipt, receipt already claimed, mismatch/reconciliation required, forbidden/ownership denied, refund version conflict and transaction unavailable. No failure response may fabricate successful order/payment/refund state.
