# Historical quickstart — trước COD/VNPAY/returns

Chỉ lưu lịch sử vận hành cũ; hướng dẫn hiện hành tại `quickstart.md`.

**Purpose**: Validation and operator guide for the partially implemented 008 payment flow and the owner-approved local-only simulator. The simulator is not a provider adapter, sandbox credential, real payment or real transaction evidence.

## Status and gates

- `/cart` offers `Tiến hành đặt hàng`; a guest returns through login to `/checkout`. MoMo and bank capabilities remain unconfigured and unavailable. Under PD-08, `LOCAL_SIMULATOR` is listed only when explicitly enabled in development against loopback `rs0` `furniture_dev` or `furniture_payment_demo`, or a guarded checkout `_test` database.
- `server/.env.example` contains only existing application/test variables. No MoMo or bank provider variable names are established; do not invent or add them until the relevant official contract is verified. `MONGODB_TEST_URI` is only for guarded disposable `_test` databases, not application development/production.
- Do not copy any real provider secret, bank account number or payment evidence into repository files or chat. Set eventual provider secrets only through a local ignored environment file or deployment secret manager; never disclose secret values in chat.
- G-MOMO-01 remains OPEN: the current official create-payment, result-handling and transaction-query pages returned HTTP 403 on 2026-11-03. The research outcome is recorded in `research.md`; no MoMo contract field or actual-payment timestamp is inferred, and no sandbox test has run.
- G-BANK-01 remains OPEN: no feed provider or eligible bank/account plan has been selected by the owner. SePay is a research candidate only; payOS has no isolated sandbox according to its official materials and is not selected or authorized for testing. Live Bank Transfer remains disabled until separately owner-approved live readiness is verified.
- G-TEST-01 remains OPEN: no owner-provided provider sandbox/Test Mode credentials or evidence are present. No Test Mode capability is active. If a Test Mode path is later approved, it may enable only an isolated test capability; configuration presence or a Test Mode pass alone cannot enable live Bank Transfer.
- G-SHIPPING-01 remains OPEN for approved business rates. Owner-authorized Cần Thơ demo-only rate/group are configured in `furniture_dev`; they are sample values, not business fees.
- The local demo database was manually provisioned on 2026-11-03: `furniture_payment_demo`, local `rs0`, one active initial ADMIN, one synthetic demo CUSTOMER, the verified Decision 19 catalogue (34 provincial localities), one demo product/SKU, posted opening stock, one demo-only shipping group and one demo-only base rate for Cần Thơ. The sample product/fees are demo data, not approved business prices. This does not configure `furniture_dev` or production.
- A provider-mock test, a provider's isolated sandbox/Test Mode, and a production transaction are three distinct evidence levels. Never report one as another.

### Local simulator on port 3000 (PD-08)

In a local development terminal, verify `server/.env` points to loopback `furniture_dev` on replica set `rs0`, then explicitly set `$env:LOCAL_PAYMENT_SIMULATOR_ENABLED = 'true'` and start `npm run dev --workspace=server` from the repository root. Open `http://localhost:5173/checkout` with a CUSTOMER account. This process-specific flag defaults to off in new terminals; restart the server with the flag absent or `false` to disable it. The demo seed continues to target only its separate demo database. Orders use real local inventory reservations but no real payment or external provider.

## Unblocking MoMo sandbox safely

The following official MoMo Developers URLs are recorded from the existing research; they returned HTTP 403 in this environment and were **not re-requested** during the current continuation:

| Official URL | Material to provide for contract review |
|---|---|
| https://developers.momo.vn/v3/vi/docs/payment/api/wallet/onetime/ | Current one-time wallet sandbox create-payment contract, request/response fields, endpoint/environment, signature input/canonicalization, idempotency and redirect/handoff semantics. |
| https://developers.momo.vn/v3/vi/docs/payment/api/result-handling/ | IPN/notification authenticity, callback fields, acknowledgement rules, replay/retry behavior and status/terminal-state mapping. |
| https://developers.momo.vn/v3/vi/docs/payment/api/transaction-query/ | Query request/response, transaction identity scope, retry/timeout semantics, and the authoritative actual-payment timestamp field with timezone, precision and provenance. |
| https://developers.momo.vn/v2/ | Older official portal only if it links to current merchant/sandbox onboarding or versioned material needed to interpret the v3 docs; label its version and do not use it to override v3 without provider confirmation. |

An officially downloaded PDF/HTML or official support/onboarding document is acceptable if its issuing source, title/version, URL or provenance, and retrieval date are preserved. Do not provide private merchant credentials or secrets in chat. The documentation is needed to write and unit-test the adapter; sandbox credentials are **not** needed for that contract-driven code.

For sandbox configuration, the owner/operator should use the official MoMo Developers portal or its official support channel to request/enable a merchant **sandbox/test** project specifically for the documented one-time wallet flow, separate from any production merchant account. Follow only the portal's current onboarding instructions to obtain the test endpoint and merchant configuration package; verify which values are identifiers versus secrets, how callbacks must be reachable, and whether credentials expire/rotate from the official materials. If the portal requires a support ticket, ask for current sandbox onboarding and the matching versioned create/IPN/query contract. No credential field names or endpoint values are assumed here.

To run sandbox acceptance later, configure the exact variable names established by those official materials outside source control. Put secret values only in a local ignored `server/.env` or deployment secret manager; add names/placeholders to `server/.env.example` only after they are verified. Never send secret values in chat. Do not create an account, accept terms or request production access on the owner's behalf.

## Local prerequisites for eventual test-first implementation

- Use the existing Node.js `>=24 <25`, npm workspaces, and current root lockfile.
- MongoDB integration tests require a writable `rs0` primary and a fresh disposable database ending `_test`; every helper must verify exact URI/database match and refuse all `furniture_dev`/production targets. Never put the URI/secret in command output or documentation.
- Before implementation, run the relevant current baseline test first and record the actual command/result in `docs/STATUS.md`. The current payment-boundary baseline in 007 is a regression guard, not a substitute for new payment tests.
- Browser UI tests use isolated Chrome/API fixtures. Browser stubs validate UI state only; provider callbacks/receipts require separate verified test-event paths.

## Existing commands available now

From repository root:

```powershell
npm ci
npm run typecheck
npm run build
npm test
```

Checkout-specific existing checks:

```powershell
npm run test:unit:checkout --workspace=server
npm run test:integration:checkout --workspace=server
npm run test:browser:checkout --workspace=server
npm run test:browser:checkout:api --workspace=server
```

Latest UI-only payment browser checks (API responses are TEST_ONLY stubs; these are not provider or live-API evidence):

```powershell
npm run test:browser:checkout --workspace=server
node server/test/browser/customer-payment-smoke.mjs
node server/test/browser/admin-payment-smoke.mjs
node server/test/browser/payment-route-access-smoke.mjs
```

Integration commands must receive an explicit `MONGODB_TEST_URI` to a disposable `_test` database. The checkout runner derives per-file `webselling_auth_checkout_*_test` names and checks `rs0`/writable primary before fixture writes or cleanup. Do not run any checkout command with a `furniture_dev` or production URI.

## Admin financial sample data in local dev

The independent `admin-financial-demo:seed` command uses the existing `server/.env` application target but accepts writes only when it resolves to local `furniture_dev` on writable `rs0` with `NODE_ENV=development`. It refuses any other database, remote host, production, and `LOCAL_PAYMENT_SIMULATOR_ENABLED=true`. The `ADMIN_DEMO_FIXTURE` provider/method is a storage-only display identity; it is excluded from checkout capabilities and never invokes provider, simulator, event settlement, notification or bank/MoMo integration.

From the repository root, inspect the plan before writing:

```powershell
npm run admin-financial-demo:seed --workspace=server -- --dry-run
npm run admin-financial-demo:seed --workspace=server -- --apply
```

The seed creates/verifies one sample CUSTOMER account and one discontinued, inventory-free demo SKU. It creates five read-only orders: `DEMO-ADMIN-PENDING-01`, `DEMO-ADMIN-PAID-01`, `DEMO-ADMIN-LATE-PENDING-01`, `DEMO-ADMIN-LATE-PARTIAL-01`, and `DEMO-ADMIN-LATE-FULL-01`. Each is searchable by order code in `/admin/orders`, `/admin/payments` and (for the last three) `/admin/refunds`. Sample amounts are 1,940,000 VND due/received, 1,940,000 VND refund target, 970,000 VND simulated partial amount, and 1,940,000 VND simulated full amount. These figures appear only on records marked `demoOnly`; they are not business prices, shipping rates, receipts or transfers.

Rerunning `--apply` verifies the exact links and statuses without duplicates. Any conflicting/partial fixture aborts without overwriting. The CLI does not create inventory balances, reservations, movements or vouchers and does not write/change shipping rates/groups. Pending sample orders are excluded from expiry; all sample orders are read-only in both UI and backend. Use `--dry-run` again to review state before a deliberate write. This seed is separate from the `furniture_payment_demo` LOCAL_SIMULATOR journey below.

## Owner-approved local simulator demo

The demo is currently running on separate listeners from the ordinary development app:

- Storefront: `http://127.0.0.1:5174`
- API: `http://127.0.0.1:3001`
- Database: `furniture_payment_demo` on local `127.0.0.1:27017`, replica set `rs0`
- CUSTOMER: `demo-customer@furniture.local`; password is stored only in the ignored local file `server/.demo-seed/payment-demo-customer-credentials.local.json`.
- ADMIN: `admin@furniture.local`; password is stored only in `server/.demo-seed/payment-demo-admin-credentials.local.json`.

Do not print or copy either password into chat or repository files. Both credential files are excluded by `/server/.demo-seed/` in `.gitignore`.

### Seed or verify the demo database

From repository root in PowerShell, set the target explicitly. These commands never fall back to the application `MONGODB_URI`:

```powershell
$env:NODE_ENV = 'development'
$env:PAYMENT_DEMO_MONGODB_URI = 'mongodb://127.0.0.1:27017/furniture_payment_demo?replicaSet=rs0'
npm run payment-demo:bootstrap-admin --workspace=server -- --apply
npm run payment-demo:seed --workspace=server -- --apply
```

The bootstrap creates only the initial ADMIN in the separately guarded demo database and writes a generated password to the ignored credential file. The seed requires an active demo ADMIN, verifies the writable local `rs0` target, imports the official Decision 19 catalogue only if no verified current release is present, and creates or verifies the demo product, posted opening balance, shipping group and rate. It also creates five deterministic, linked CUSTOMER orders through cart → quote → order/payment intent → local handoff services: one pending without a receipt, one simulator-paid order in `PROCESSING`, and three cancelled orders with late receipts awaiting reconciliation. The latter link to pending-review, partial and full **demo-only refund ledger** examples; those ledger entries are not evidence that money was transferred. Re-running the seed verifies these fixtures without resetting stock, recreating reservations, receipts or ledger events, and refuses conflicting records. An existing opening balance is never reset; already-issued stock may make current `onHand` lower than the posted opening quantity. The sample base fee is **35,000 VND**, group surcharge **5,000 VND/unit**, product price **1,900,000 VND**; all are visibly marked demo-only and are not business-approved prices.

After starting the separate API/storefront below, sign in with the local ADMIN credentials and review `/admin/orders`, `/admin/payments` and `/admin/refunds`. Open a cancelled late-receipt order/payment/refund to verify that the order remains cancelled, the receipt needs reconciliation, the refund progress is separate, and simulated partial/full ledger entries carry an explicit no-real-money label. The refund transfer mutation is disabled for these fixtures and the backend rejects attempts to record them as actual transfers.

### Start separate demo API and storefront

Run each command in its own PowerShell window. The demo uses `127.0.0.1` host URLs (separate from the existing `localhost` development browser origin) and must not replace the existing API/client listeners:

```powershell
# Demo API terminal
$env:NODE_ENV = 'development'
$env:PORT = '3001'
$env:CLIENT_ORIGIN = 'http://127.0.0.1:5174'
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/furniture_payment_demo?replicaSet=rs0'
$env:LOCAL_PAYMENT_SIMULATOR_ENABLED = 'true'
npm run dev:server
```

```powershell
# Demo storefront terminal
$env:VITE_API_BASE_URL = 'http://127.0.0.1:3001'
npm run dev --workspace=client -- --host 127.0.0.1 --port 5174 --strictPort
```

`LOCAL_PAYMENT_SIMULATOR_ENABLED=true` is accepted only with `NODE_ENV=development` and local loopback `rs0` database `furniture_payment_demo` or owner-approved `furniture_dev`, or the guarded checkout test database. Production, remote MongoDB and other databases are rejected. MoMo/bank remain unavailable. The API uses the existing local session secrets from ignored `server/.env`; never publish them.

### Customer journey and scenario controls

1. Open `http://127.0.0.1:5174` and sign in as `demo-customer@furniture.local` using the ignored local customer credential file.
2. Open the demo sofa product, add the `DEMO-PAYMENT-SIM-001-V1` SKU, then open `/cart` and select `Tiến hành đặt hàng`.
3. In `/checkout`, enter recipient details, choose the served demo locality `Thành phố Cần Thơ`, review the backend quote and confirm `Thanh toán mô phỏng — không dùng tiền thật`.
4. Select `Mở thanh toán mô phỏng`. The page links to the same owner-scoped order; its status is always reloaded from the backend.
5. Use `Để ở trạng thái chờ` for PENDING; `Mô phỏng chưa rõ kết quả` for UNKNOWN, then `Kiểm tra lần thử hiện tại` to query the same attempt without creating a charge; `Mô phỏng thất bại` followed by `Thử lại thanh toán mô phỏng` for a same-method retry; and `Xác nhận mô phỏng` for a successful local settlement. `Gửi kết quả trễ`, `Gửi lại callback` and `Mô phỏng tiền về muộn` exercise delayed, duplicate and late-receipt handling.
6. Return to `/orders/:orderId` to review Order, Payment and inventory reservation states. A local simulator result is not a money transfer or provider confirmation. Payment success leaves `onHand` unchanged; reservations remain allocated until normal fulfillment.

The guarded live demo smoke (writes one demo order and keeps it for review) can be repeated explicitly:

```powershell
$env:NODE_ENV = 'development'
$env:PAYMENT_DEMO_MONGODB_URI = 'mongodb://127.0.0.1:27017/furniture_payment_demo?replicaSet=rs0'
node --import tsx server/test/browser/payment-demo-live-smoke.mjs --apply
```

The browser smoke asserts only local origins, creates a LOCAL_SIMULATOR order, tests failure → same-method retry → success, checks no inventory `onHand` decrement, and verifies 1280/768/360 viewport widths. It does not call MoMo, a bank, send a notification or move money. It uses the preseeded demo CUSTOMER credential file.

## Recovery, restart and late-money operations

- After writable `rs0` order readiness succeeds, `server/src/index.ts` starts a bounded 15-second payment-event recovery worker alongside the existing order-expiry worker. It claims durable events with the existing CAS lease and runs handlers outside MongoDB transactions. On shutdown it stops polling and waits for the active payment batch before closing MongoDB. Lease expiry lets a later process reclaim an interrupted event; multiple workers compete through the same conditional claim.
- While provider gates are open, runtime injects a receipt-settlement processor with no configured bank-account scope. It performs **no MoMo/bank/provider query or network call** and leaves unsupported provider events on the bounded RETRY path. A persisted LOCAL_SIMULATOR receipt is processed only by the matching simulator identity through shared settlement/recovery; it makes no external call. Worker startup does not enable any method. UNKNOWN MoMo/bank `PaymentAttempt` records are not queried or changed without a verified provider query contract.
- There is no operator CLI for manually invoking recovery. Automatic polling is wired, but production receipt ingestion and provider-specific query/reconciliation recovery remain unavailable until an adapter is verified and configured. Do not describe provider recovery as active evidence.
- On service restart, Mongo readiness initializes; order expiry and payment recovery start only after order readiness succeeds. Shutdown waits for payment recovery to drain before closing the database.
- If a trustworthy late receipt is available through a future verified source, it must remain separate from Order status and be handled by ADMIN through the existing reconciliation/refund flow: exclude receipts received at/after `paymentDueAt` from a PAID decision; keep cancelled orders terminal; confirm a refund transfer only after funds were actually transferred. Current checkout has no live receipt source, so these screens/API paths have only TEST_ONLY browser evidence.
- The ADMIN payment page previews eligible receipt totals but the backend decides reconciliation. The refund page records actual transfers; creating a refund case or entering a draft is not proof of transfer. Never create a receipt or refund success from a screenshot/customer statement.

For an actual trusted late receipt, ADMIN reviews the stored receipt in `/admin/payments/:paymentId`. Only receipt amounts with trustworthy `receivedAt < paymentDueAt` can contribute to an on-time decision, made before `verificationEndsAt`; a late receipt or receipt on a cancelled order cannot reopen the order or restore stock. ADMIN records the obligation in the reconciliation/refund flow and confirms a transfer only after it happened. No live receipt source is enabled at this checkpoint, so this is an operator rule, not an exercised real-payment procedure.

## Validation tiers

| Tier | Validation | Expected evidence |
|---|---|---|
| Unit | Money/int64 calculations, exact/split/short/over receipt reconciliation, attempt state machine, independent `receivedAt < paymentDueAt` and `verifiedAt < verificationEndsAt` cutoffs, stable idempotency and refund target bounds. | No provider network or MongoDB; exact integer results and no receipt/amount reuse. |
| Guarded integration | Quote/order creation reuses the 007 service; payment record/attempt; receipt inbox uniqueness; on-time confirmation/HELD→ALLOCATED; expiry/cancel/late-money/refund transactions. | Every file uses a separate guarded `_test` DB and writable `rs0`; rollback/race/idempotency assertions inspect order, payment, receipt, reservations and movements together. |
| Mock-provider API | Signed/invalid/duplicate/out-of-order MoMo and bank-feed adapter fixtures; handoff success/failure/timeout/unknown; provider-status queries. | Mock transport only; clearly labeled test fixture; no actual money or provider integration claim. |
| Browser UI | `/cart`→login safe return→checkout→handoff→order status; unknown/pending/failed/expired/late/refund states; Admin reconciliation/refund permissions; full-form filters; Back/Forward/session expiry; mobile/keyboard/focus/reduced motion. | Isolated API stub for presentation tests and guarded `_test` API for end-to-end application tests; never label UI mock state as paid. |
| MoMo sandbox | Provider create, notify/IPN, server-side query and same-attempt recovery after sandbox definitive failure. | Run only after G-MOMO-01, account/credential gate and provider-specific request-signature tests are complete. Sandbox evidence is not production proof. |
| Bank feed Test Mode | Provider transaction ingest, account identity, stable ID, duplicate/replay/out-of-order delivery and reconciliation API. | Run only after owner selects a feed and G-BANK-01 confirms identifiers, scope, auth, retry and account/plan; simulated events are not real receipts. |
| Production | Real MoMo/bank operations. | Outside 008 for MoMo and not authorized for any provider by this plan. No production data or money movement. |

## Critical scenario matrix

1. Same customer/idempotency key after response loss returns the same order and attempt; no second order, hold, cart clear or charge.
2. Quote stale, no configured shipping fee, payment configuration missing or invalid cart aborts before order/hold creation and shows a truthful unavailable/review state.
3. Provider create call is outside the DB transaction. Definitive handoff failure leaves one existing order/attempt and permits only same-method retry; timeout/unknown preserves the attempt and blocks another charge.
4. Verified single exact bank receipt auto-settles only when trustworthy `receivedAt < paymentDueAt` and verification completes before `verificationEndsAt`. Wrong/missing memo, short receipt and duplicate candidates do not auto-settle; multiple eligible receipts can be ADMIN-aggregated only before verificationEndsAt; exclude receipts received at/after paymentDueAt; overage is separated as a manual refund target.
5. Reject duplicate source transaction/event IDs, duplicate receipt association, reusing a receipt on another order, replay, stale Admin version, excess refund amount and concurrent Admin refund confirmation. Force a later cart/order line to fail and verify the complete order/hold/payment-intent transaction rolls back.
6. Exercise receipt `receivedAt` just before/at/after `paymentDueAt` and `verifiedAt` just before/at/after `verificationEndsAt`; retain `notificationReceivedAt` independently. A timely receipt may be verified during grace. At paymentDueAt, the receipt is ineligible but an unconfirmed order continues to hold inventory until verificationEndsAt; at/after verificationEndsAt it becomes CANCELLED and reservations release once. After cancellation, never backdate or re-allocate.
7. Race two expiry workers, server restart/backlog processing, provider/feed events and CUSTOMER cancellation with attempt `PENDING`/`UNKNOWN`; cancellation is allowed until PAID commits. Only one release/confirmation commits; late receipts remain durable and never reopen/re-reserve.
8. Late/full receipt: store actual funds, keep Order CANCELLED, create an Admin refund obligation only after review; record actual manual refund in one or multiple transfers without marking complete early.
9. Customer order detail separately presents Order, Payment/attempt/receipt and refund state. Admin lists apply all draft filters only when submitted; paging uses applied criteria.
