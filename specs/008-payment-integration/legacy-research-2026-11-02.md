# Historical research — feature 008 trước COD/VNPAY

Tài liệu lưu lịch sử; research hiện hành ở `research.md`.

**Date**: 2026-11-02
**Purpose**: Resolve technical planning questions and record external dependencies. This research does not select a provider, enroll an account, accept fees, use credentials, move money, or write application/database data.

## 1. Fixed project constraints and decisions

- Business sources are `docs/PROJECT.md`, `docs/REQUIREMENTS.md`, the owner answers represented by 008-PD-01–PD-05, and D-01–D-06. Provider/architecture options below remain proposals unless separately approved.
- MoMo sandbox only in 008; production MoMo is excluded (PD-01).
- ADMIN-only manual bank confirmation, reconciliation/refund-case creation and actual refund confirmation (PD-02).
- Automatic bank match is strictly one authenticated receipt with exact order memo/reference and exact due amount (PD-03). Mismatch, partial, excess or multiple receipts are not auto-PAID.
- Retry remains same-method only and only after a definitive failure. Unknown/pending blocks charge retry; no charge/retry begins at/after `paymentDueAt` (PD-04/D-01).
- D-01/D-02 were updated by the owner on 2026-11-02: `paymentDueAt = createdAt + 15 minutes`; `verificationEndsAt = paymentDueAt + exactly 5 minutes`. Grace is fixed, not configurable per order; both timestamps are persisted at order creation and never recalculated from future configuration. A trustworthy receipt must have `receivedAt < paymentDueAt`, with verification completed at `verifiedAt < verificationEndsAt`; eligible funds may be verified during grace while stock remains held. At/after verificationEndsAt, an unconfirmed order cancels and releases once.
- ADMIN may manually aggregate distinct verified receipts only if each has trustworthy `receivedAt < paymentDueAt`, and must decide before `verificationEndsAt`. If total exceeds due, ADMIN may confirm the order paid and track the surplus refund; receipts received at/after paymentDueAt are excluded (PD-05).
- The customer submits the full authenticated CUSTOMER cart (007 Q-05). Money received from paymentDueAt onward or verified after verificationEndsAt/after cancellation cannot auto-confirm or reopen/restore stock; it is recorded for ADMIN reconciliation/manual refund.
- D-03 clarification from the owner on 2026-11-02: CUSTOMER may cancel while an attempt is `PENDING`/`UNKNOWN` if no PAID settlement has committed. Cancel/verification use conditional state transitions; if cancel wins, later receipt is recorded for ADMIN reconciliation/refund without reopening or re-reserving.

## 2. Existing 007 integration boundary (source review)

- `server/src/checkout/quote-service.ts:createCheckoutQuote` reads the active CUSTOMER cart, current catalog/price/available stock, configured locality/base fee and assigned shipping groups; it returns a revision-bound breakdown/fingerprint without writing an order, reservation, movement or cart.
- `server/src/orders/order-service.ts:createInternalOrder` is explicitly marked as the future payment-handoff boundary. It revalidates the confirmed quote and cart/config fences, creates the immutable order snapshot, `PENDING_PAYMENT` order, `HELD` reservations and reservation movements, then CAS-clears the full cart in one transaction. The existing customer/idempotency-key/request-fingerprint index recovers a committed order on retry and rejects key reuse with changed input.
- **Observed recovery edge to address in 008 plan**: `serializeResult()` in `order-service.ts` currently hardcodes `status: 'PENDING_PAYMENT'`; `findIdempotentOrder()` calls it for any persisted order with the same key/fingerprint. A replay after cancellation/expiry could therefore report stale pending status. Before public exposure, the result must reflect persisted Order/payment-attempt state (including CANCELLED/EXPIRED/UNKNOWN) and recover the same attempt; it must not recreate an order or imply payment success.
- `server/src/orders/order-expiry-service.ts` conditionally cancels an unpaid pending order and releases matching HELD reservations/movements in one transaction. The expiry and customer-cancel transitions use order version/status checks. The private release helper is not currently a reusable session-level public function, so implementation planning must decide how to share the same release transaction with payment-result processing without nesting transactions or duplicating stock logic.
- Historical 007 source finding: `server/src/models/Order.ts` currently stores/validates `paymentExpiresAt === createdAt + 5 minutes`, and `InventoryReservation` has `HELD`, `ALLOCATED`, `RELEASED`, `CONSUMED`; D-06 fulfillment consumes only ALLOCATED reservations in its existing atomic service. This is the shipped 007 baseline, not the 008 deadline. Plan implementation must migrate/version deadline data safely, preserve the historical 007 expiry contract, and never silently reinterpret existing orders as having fresh 15+5 minute deadlines.
- `server/src/routes/checkout.ts` exposes only CUSTOMER locality/quote. `server/src/routes/orders.ts` exposes CUSTOMER order reads/cancel and ADMIN order actions. `server/test/integration/payment-boundary.test.ts` protects the absence of public create-order/PAID routes in 007.
- `order-query-service.ts` currently emits `paymentSummary: null`, `refundSummary: null`; the client DTO explicitly validates those null values. 008 must evolve these DTOs and UI validators deliberately; no payment data is inferred from Order status.
- Existing checkout integration tests require an explicit URI to a guarded writable-`rs0` `*_test` database and use a unique database per test file. The existing suite avoids `furniture_dev` and production.

**Technical decision proposal — shared release operation**: extract `releaseHeldReservations` into a session-scoped order-domain operation and have expiry, customer cancel and late-payment handling call it inside their own single transaction. This reuses the 007 exact line/reservation/balance/movement checks without nesting `mongoose.connection.transaction` or copying stock-release rules. Keep the implementation/API surface narrow and test rollback/races. This is a technical plan choice, not new cancellation or stock business policy.

## 3. MoMo sandbox official documentation check

The official MoMo Developers pages were directly requested on 2026-11-02:

- [MoMo Developers v3 — one-time wallet payment](https://developers.momo.vn/v3/vi/docs/payment/api/wallet/onetime/)
- [MoMo Developers v3 — result handling](https://developers.momo.vn/v3/vi/docs/payment/api/result-handling/)
- [MoMo Developers v3 — transaction query](https://developers.momo.vn/v3/vi/docs/payment/api/transaction-query/)
- [MoMo Developers v2 portal](https://developers.momo.vn/v2/)

Each direct request returned HTTP **403** in this environment, including the sandbox create, result handling and status-query pages. Therefore this plan intentionally does **not** invent or assert MoMo request fields, signature canonicalization, IPN authentication/acknowledgment, transaction ID, query semantics, terminal failure/timeout behavior, retry/idempotency guarantees or test-merchant enrollment steps.

**Recheck on 2026-11-03**: fetched the same three official v3 pages again (one-time wallet payment, result handling, transaction query). All three again returned HTTP **403**. No current official contract details or trustworthy actual-payment timestamp could be verified; G-MOMO-01 remains **OPEN**. This records the research-task outcome only and does not authorize adapter implementation, account enrollment, credentials or sandbox execution.

**G-MOMO-01 — blocking gate for MoMo adapter implementation**: obtain accessible current official MoMo sandbox/merchant documentation (or official provider support materials) and verify create payment, signature, server notification/IPN, status query, transaction identity, timeout/retry, definitive `CANCELLED`/failure semantics, and the authoritative actual-money timestamp (`paidAt` or equivalent), timezone, precision and provenance. Confirm it can be normalized to trustworthy `receivedAt < paymentDueAt`; do not substitute notification/verification time. If no authoritative paid-time evidence exists, do not auto-confirm. An attempt marked unknown remains blocked from charge retry until the official query/notification contract resolves it. If merchant account, approval or credentials are needed, record the requirement for owner/operator action; do not register or accept terms on the owner's behalf. Until the gate is met, only provider-neutral orchestration and fake-provider tests can proceed.

## 4. Bank-feed research — candidates only, provider not selected

### Candidate A: SePay Webhooks / transaction API

Official pages directly fetched on 2026-11-02:

- [Webhook integration and payload](https://developer.sepay.vn/vi/sepay-webhooks/tich-hop-webhook)
- [Webhook authentication](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc)
- [Webhook delivery errors/retry](https://developer.sepay.vn/vi/sepay-webhooks/xu-ly-loi)
- [Test Mode](https://developer.sepay.vn/vi/sepay-webhooks/test-mode/bat-dau-nhanh)
- [Transaction reconciliation](https://developer.sepay.vn/vi/sepay-webhooks/doi-soat-giao-dich)
- [Supported banks/account types](https://developer.sepay.vn/vi/sepay-webhooks/tai-khoan-ngan-hang)
- [Public pricing](https://sepay.vn/bang-gia.html)

**Documented facts**:

- The webhook guide's sample carries `id` (shown as integer), `gateway`, `transactionDate`, `accountNumber`, optional `subAccount`, parsed optional `code`, original `content`, `transferType`, positive VND `transferAmount`, optional `accumulated`, and optional `referenceCode`. It says the webhook `id` is stable across retries/replays and recommends a unique database key.
- The reconciliation API guide describes `/v2/transactions`, pagination and `since_id`; that page describes transaction API IDs as UUID and also mentions `reference_number`. The directly fetched webhook guide shows integer `id`. The docs do **not** prove whether/how these fields map to one another or define their uniqueness scope across company/account. Do not use field name similarity as proof of transaction identity.
- The authentication page describes HMAC-SHA256 over `{timestamp}.{raw_body}`, `X-SePay-Signature`, `X-SePay-Timestamp`, constant-time verification and a ±5-minute freshness window. It warns against parse/reserialize before signature verification.
- The error page says event delivery can be out of order and documents eight total sends (initial plus seven retries) over about 33 minutes. The docs reviewed do not establish whether signature timestamps refresh on replay; this must be verified because the authentication freshness window is shorter than the retry period.
- The integration page says a successful webhook acknowledgment requires HTTP 200/201, body exactly `{"success": true}`, within 30 seconds. It advises acknowledging promptly and processing in a queue. The application should persist the authenticated event before acknowledging it.
- Test Mode is separated from Live and simulates transactions/webhooks without affecting a real bank balance. Its documentation says SSL verification is disabled in Test Mode; the application must still exercise its own signature/account/order checks and must never weaken Live TLS/signature validation because of that mode.
- The Test Mode setup example shows “No authentication”; the pages reviewed do not confirm whether the simulator can emit HMAC-authenticated webhook events. Therefore it proves event mapping/delivery only, not provider signature verification, unless the selected provider confirms authenticated Test Mode support.
- The supported-bank page says webhook capability depends on bank and account type; some accounts require a virtual account and accounts must be linked/active. Public onboarding describes linking through internet-banking credentials or OAuth depending on bank.
- The pricing page snapshot on 2026-11-02 lists Free at 50 transactions/month with overage billed and Startup at 120,000 VND/month for 180 transactions/month; tiers/fees may change. This is informational only, not owner approval or a service commitment.

**G-BANK-01 — blocking gate for choosing/implementing a real feed**: owner must choose/approve a provider and eligible bank/account plan after reviewing current terms/costs. Verify (1) stable transaction ID scope, (2) mapping between webhook and reconciliation API, (3) receiving-account/virtual-account identity and memo preservation, (4) authoritative actual transaction-time field, meaning, timezone/precision/provenance and behavior when absent, (5) webhook signature timestamp on retries, replay/order guarantees, (6) reconciliation/backfill access and rate limits, (7) eligible bank/account type, onboarding/KYC, sandbox isolation and price, and (8) whether authenticated/signature verification is supported in Test Mode. If the source cannot supply a trustworthy unique receipt ID/account scope or payment timestamp, it cannot auto-PAID; keep it in ADMIN review and never invent an idempotency ID or receipt time per delivery.

### Candidate B: payOS payment link

Official pages directly fetched on 2026-11-02:

- [payOS payment webhook](https://payos.vn/docs/du-lieu-tra-ve/webhook/)
- [payOS signature verification](https://payos.vn/docs/tich-hop-webhook/kiem-tra-du-lieu-voi-signature/)
- [payOS test environment](https://payos.vn/docs/moi-truong-test/)
- [payOS organization verification](https://payos.vn/docs/huong-dan-su-dung/xac-thuc-to-chuc/)

The documented webhook is for a payOS payment-link flow and includes `orderCode`, `amount`, `description`, `accountNumber`, `reference`, `transactionDateTime`, `currency`, `paymentLinkId`, counter-account fields and a signature. The signature documentation specifies HMAC-SHA256 over sorted fields and a checksum key. The official test-environment page states payOS has no separate sandbox; tests execute on its production environment and require an account, identity/organization verification and a linked bank account. It is not automatically equivalent to a general account-transaction feed. It remains a comparison candidate, not a selected provider or authorized test path.

### Direct bank API / Open Banking

No specific bank was selected and no bank's direct API contract was verified in this plan. It remains an alternative requiring a separately identified bank, account eligibility, developer contract, stable transaction ID/account/memo/time fields, webhook/query semantics, sandbox, onboarding and fees. Do not infer that such a feed is available from the phrase “bank transfer.”

## 5. Recommended technical boundary (not provider selection)

- Keep a provider-neutral adapter boundary. Candidate-specific code must not be written until the owner selects a feed, provider documentation is verified, and the gate is resolved.
- SePay is currently the strongest *research candidate* for evaluating a bank-feed fit because public docs show a webhook, Test Mode, HMAC and a reconciliation API. This is not a provider selection. Its identifier/version discrepancy, account-specific support, signature refresh/replay semantics, onboarding and actual plan costs remain unresolved.
- payOS is less suitable for isolated bank-feed validation because its official docs describe payment links and explicitly state there is no separate sandbox. Do not test it with real money without explicit owner authorization.
- No new provider SDK/library is selected. Prefer a narrow adapter using the repo's existing server/runtime facilities only after official request signing and version requirements are known; verify any new dependency before adoption.
- No provider/account secret names or values are committed in this plan. If provider selection is later approved, add only documented environment variable names/placeholders to `.env.example`; store real values outside Git.
