# Implementation Plan: Checkout và đơn hàng

**Branch**: `007-checkout-orders` | **Date**: 2026-10-28 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/007-checkout-orders/spec.md`; requirements R-01–R-11 and owner decisions D-01–D-06.

## Summary

Deliver CUSTOMER full-cart quote/review, order history/detail, ADMIN order management and ADMIN shipping configuration without crossing the payment boundary. Use backend-authoritative BigInt VND/stock/config, version-bound quote confirmation, and short MongoDB transactions with conditional balance writes, cart CAS, idempotency and exactly-once reservation release/consumption.

Decision 19/2025/QĐ-TTg and its Official Gazette PDF are verified as the adopted machine-readable provincial locality catalogue (effective 2025-07-01). T002 is complete. T048/T049 parser/import code and current tests pass; the owner separately approved closing those tasks despite their missing pre-implementation behavioral baseline, without claiming test-first history. The operator imported the 34-row catalogue into dev `furniture_dev` on 2026-11-02; no base rates/service states are configured there, and production has no locality/rate rows. This plan uses Appendix I codes as strings and does not infer legacy mappings. D-06 binds a full-order issue and reservation consumption atomically to ADMIN confirmation of SHIPPING. No payment integration, paid-status endpoint, or customer-facing order-create action is available until a later payment feature supplies a real handoff.

**Later dev-data update 2026-11-24:** the owner requested repopulating a fresh local database with the official 34-row source and illustrative 10k/20k/30k `demoOnly` base rates. All 34 were imported/served in dev only; this does not revise the historical 2026-11-02 baseline above, approve production fees, or enable a provider. See `docs/STATUS.md` and `server/src/cli/seed-local-shipping-rates-display.ts`.

## Technical Context

**Language/Version**: TypeScript 6.0.2; Node.js 24.x (root engine `>=24 <25`; STATUS records 24.14.1); React 19.3.0.

**Primary Dependencies**: Express 5.3.0; Mongoose 9.11.2; MongoDB Node.js driver 7.7.0; React Router 8.4.0; Tailwind CSS 4.3.3; `radix-ui` 1.8.1; Lucide React 1.57.0; PDF.js `pdfjs-dist` 6.4.299 (official Mozilla release; Node 24 compatible) for text extraction from the Official Gazette PDF.

**Storage**: MongoDB 8.3.11 is recorded locally as single-member replica set `rs0`; multi-document transactions require a replica set or sharded cluster. Production topology/failover is not verified by this planning task. Money and quantities use BSON int64/Mongoose BigInt and decimal-string JSON; no floating point.

**Testing**: Node built-in `node:test`, existing guarded MongoDB integration helpers and Chrome CDP smoke patterns. New checkout tests use a dedicated per-process `webselling_auth_checkout_*_test` database and verify exact DB name, `rs0`, writable primary before seed, writes or cleanup. Tests must not connect to or mutate `furniture_dev`.

**Target Platform**: Existing npm-workspace React/Vite SPA and Express/Mongoose API; direct URL/reload; desktop 1280×800, mobile 360×800 and intermediate widths.

**Project Type**: Web application with client and server workspaces.

**Performance Goals**: No numeric SLA is approved. Cart/order line counts are bounded; transaction work is sequential and bounded to one full cart/order. Order/history/shipping lists are server-paginated. No provider call, file import/download or user wait occurs inside a transaction.

**Constraints**: Preserve D-01–D-06 and one warehouse. Server/database clock is authoritative; 5-minute expiry is not a browser countdown or TTL cleanup rule. Preserve `0 <= reserved <= onHand`; holds increment `reserved` only; D-06 issue decrements `onHand` and `reserved` together. Do not hardcode locality/rate/group records or auto-assign old SKU groups. No paid API/UI mock. Do not expose order creation until a usable payment handoff exists. Decision 19 source is verified; locality remains fail-closed until an authorized import/rate configuration occurs; never use placeholder records.

**Scale/Scope**: CUSTOMER checkout review/full cart, order history/detail, ADMIN order list/detail/fulfillment and ADMIN shipping/locality/group management; SKU group assignment in the existing variant dialog; internal order/reservation service for later payment handoff. No provider integration, STAFF order access, delivery tracking, return workflow or partial fulfillment.

## Constitution Check

**Pre-design gate: PASS.** The source hierarchy, role authorization, integer VND/backend authority, transaction/idempotency requirements, feature traceability and truthful verification are preserved. Decision 19 is verified and parser/import implementation is present. At plan time, source rows were exercised only in guarded `_test`; the later one-time dev import is recorded in the current status, with no production import.

| Principle | Application in feature 007 | Result |
|---|---|---|
| I. Nguồn yêu cầu và minh bạch quyết định | Map implementation to R-01–R-11 and D-01–D-06; preserve verified Decision 19 provenance; keep importer/storage choices labeled as technical design. | PASS |
| II. Backend là nguồn thẩm quyền | Enforce CUSTOMER ownership/ADMIN-only order and shipping mutations on API; calculate current price, D-05 fee and availability from MongoDB; never trust client role, fee, stock or total. | PASS |
| III. Nhất quán kho và thanh toán | Atomic cart/order/reservation/ledger writes, no double decrement, exactly-once expiry/cancel/shipping consumption; provider handoff remains deferred and no false PAID path is added. | PASS |
| IV. Triển khai theo tính năng có truy vết | Use existing feature 007 on its branch; Phase 0/1 artifacts map to R-xx/FR/SC; do not modify feature 006 changes. | PASS |
| V. Kiểm chứng và báo cáo trung thực | Plan exact isolated `_test` guard, transaction/race/authorization/browser matrix; planning does not claim tests or database connection were run. | PASS |

**Post-design gate: PASS** with source evidence established, PDF.js `pdfjs-dist` 6.4.299 implemented for parsing the official Gazette PDF, and no constitutional violation. No extra workspace is required.

## Project Structure

### Documentation (this feature)

```text
specs/007-checkout-orders/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── api.md
│   └── ui.md
└── tasks.md             # Implementation task graph T001–T059
```

### Source Code (repository root)

```text
client/src/
├── App.tsx                                  # Storefront/Admin route registration
├── layouts/StorefrontLayout.tsx             # Checkout and CUSTOMER order navigation
├── layouts/AdminLayout.tsx                  # ADMIN order/shipping navigation
├── checkout/                                # Checkout page, quote state, address form
├── orders/                                  # CUSTOMER history/detail and ADMIN list/detail
├── shipping/                                # ADMIN rate/group lists and dialogs
└── catalog/admin/VariantEditor.tsx          # Existing SKU dialog gains group assignment

server/src/
├── models/                                  # Order, reservation, shipping/locality, issue extensions
├── orders/                                  # Quote, order, cancel/expiry, fulfillment services
├── shipping/                                # Config, catalogue import/readiness, revisions
├── inventory/inventory-service.ts           # Independent issue remains; order issue is separate
└── routes/                                  # CUSTOMER quote/orders; ADMIN orders/shipping

server/test/
├── helpers/                                 # Checkout-specific guarded `_test` rs0 target
├── unit/                                    # Validation, formula, state/error policies
├── integration/                             # Transactions, concurrency, roles, expiry and workers
└── browser/                                 # Direct/reload/navigation, permission, responsive journeys
```

**Structure Decision**: Extend the existing `client/` and `server/` workspaces. Reuse current layouts, catalog variant editor, auth/CSRF, Mongo transaction conventions and test style. Order-linked issue creation is a dedicated service path that shares the order/stock transaction; it does not reuse independent `postIssue()` semantics. Implement locality import against the fixed Decision 19 Official Gazette PDF, with guarded `_test` activation tests and explicit update/mapping review.

## Design Decisions and Implementation Approach

### 1. Catalogue source and fail-closed availability

Decision 19/2025/QĐ-TTg is the verified source for the current 34 provincial units; `research.md` records the actual Gazette PDF URL, effective date, Appendix I extraction, local SHA-256 fingerprint and change rules. Fixed-source parser and staged/atomic importer code are implemented and their current tests pass; T048/T049 are checked under the narrow owner-approved baseline exception because their pre-implementation assertions did not run. The official 34-row catalogue is active in dev; no dev rates/service states are configured and production has no locality/rate rows. A database without an active verified catalogue remains unavailable; an unconfigured/unserved locality cannot be quoted. Failed/unavailable import preserves the last verified version; no partial activation or fallback code/name matching. Future changed/retired codes require explicit evidence/review; never migrate by name or presumed code retention. See [research.md](research.md).

### 2. Checkout quote and confirmation

`POST /api/checkout/quote` is a non-ordering quote/review operation. It resolves the signed-in CUSTOMER's full active cart server-side, requires expected cart ID/version, accepts recipient/address/locality selection, reads current sellability/price/balance/base rate/group assignment and computes D-05 with BigInt. Response is `no-store` and carries full line/fee breakdown plus a canonical revision/fingerprint for cart, price, locality/rate, group and SKU assignment.

At final confirmation (an internal application-service boundary for the later payment handoff), re-read every source and compare the complete confirmed breakdown/revisions, not only the total. If any line, cart version, price, fee, group/assignment or locality status differs, return a refreshed quote/conflict and retain the cart; require fresh explicit customer confirmation. Use per-locality/group/SKU-assignment fence documents to serialize config mutations against checkout commit. The bounded fence contention is a verification gate; do not replace it with a read-only snapshot assumption.

### 3. Order, reservation, cart and idempotency transaction

The order creation service is database-only, deterministic, and receives a validated CUSTOMER principal, expected cart context, full quote fingerprint and idempotency key. In one transaction it reads/revalidates the CUSTOMER/cart/catalog/config; compares the quote and revisions; checks int64 bounds; creates order/address/line snapshots and one `HELD` reservation per order line; conditionally increments each balance's `reserved` (never `onHand`); inserts reservation movements with stable operation keys; and CAS-clears the entire cart at its expected version. Any error aborts every write. Same key + same request fingerprint returns the winner; same key + different fingerprint conflicts; duplicate-key recovery occurs after abort. No parallel transaction operations.

The existing 100-distinct-line cart limit bounds transaction work. Duplicate variant IDs are invalid at the cart boundary; malformed legacy duplicates must be normalized/aggregated before balance predicates while preserving order-line linkage, or reject the entire request. Never reserve more than availability.

### 4. Payment handoff, cancellation and expiry

Feature 007 implements order domain and review/view/guard semantics but has no provider integration and no API/UI to set `PAID`. It does not expose a customer-facing create-order action that leaves an unusable `PENDING_PAYMENT` order before a later feature supplies a real handoff. The internal order/reservation service is exercised by direct isolated integration fixtures; `PAID`/`CONFIRMED` cases are constructed only in the dedicated `_test` database. No mock is represented as real payment.

When invoked by a real handoff, a pending order's `createdAt` and `paymentExpiresAt = createdAt + 5 minutes` come from server UTC time; retries never extend it. Cancellation or expiry conditionally transitions only an unpaid `PENDING_PAYMENT` order to `CANCELLED` and changes every `HELD` reservation to `RELEASED`, subtracting `reserved` once without changing `onHand`. A periodic server worker scans due orders on startup and interval; every worker/request path uses the same transactional status/reservation CAS and unique movement keys. Multiple workers may discover the same order; only one release commits. TTL is never a business trigger and browser countdown is display-only.

### 5. Order fulfillment and order-linked issue (D-06)

Only ADMIN mutates order workflow in 007. D-06 eligibility is: current order state exactly `PROCESSING` (reached only through the allowed payment-confirmed `CONFIRMED → PROCESSING` path) and every order line has a matching `ALLOCATED` reservation with the same order/line/variant/quantity. `PENDING_PAYMENT`, `CANCELLED`, expired-unpaid, any other state, or missing/mismatched/non-ALLOCATED reservation is rejected before writes. The 5-minute deadline applies while payment is pending; it is not re-applied to a legitimately confirmed/paid order.

On eligible ADMIN `PROCESSING → SHIPPING`, one transaction owns **all** effects: compare-and-set the order status/version; create/post the uniquely order-linked full-order issue; decrement both `onHand` and `reserved` per line; set reservations `CONSUMED`; insert one stable `ISSUE` movement per order line; commit. T054 route/service code must call this transaction and must not save SHIPPING separately. Any line conflict rolls back the issue, movement, reservation, balance and order status, leaving `PROCESSING`. A retry of an already-committed `SHIPPING` order with its `POSTED` linked issue returns the stored idempotent result without another effect; SHIPPING without a matching posted issue or another invalid status is a conflict. The independent issue flow retains its available-stock guard and unchanged `reserved`. ADMIN alone confirms `SHIPPING → COMPLETED`; failed delivery remains `SHIPPING`, with no automatic reversal, restock or reservation recreation.

### 6. Application routes and UI

CUSTOMER pages: `/checkout`, `/orders`, `/orders/:orderId` within existing StorefrontLayout; direct/reload routes require CUSTOMER auth and return guests safely to login. `/cart` gets the checkout entry only when real payment handoff enables order placement. The quote/review page can show address and fee results, but no dead/fake order-submit or payment control is rendered before handoff.

ADMIN pages: `/admin/orders`, `/admin/orders/:orderId`, `/admin/shipping` inside AdminLayout; update sidebar, mobile drawer and breadcrumbs. Shipping has independent locality/base-fee and group/surcharge lists; group assignment is a field in the current SKU dialog. Short add/edit/config forms use Dialog; checkout, order detail and workspace lists use pages. Reuse tokens, shadcn primitives, shared field/alert/message components, Lucide and unsaved-route protection. STAFF gets no order route or order-derived issue data.

### 7. Expiry, idempotency and snapshot invariants

Server/database UTC time is authoritative, deadline boundary is `now >= paymentExpiresAt`, and deadline never changes. Order and line snapshots include current item/price, full shipping address/locality-catalog version, base fee, per-line group code/name/unit surcharge/quantity/charge, fee totals and total. Catalog/rate/group/address edits never rewrite old orders. Reservations have no TTL; order/payment/movement/issue histories have no TTL. Expiry, cancel, issue and reservation operations use stable order+line keys and conditional state transitions.

## Verification Matrix

| Area | Scenario / assertion | Isolation/evidence |
|---|---|---|
| Guard / topology | Missing URI, wrong DB name, standalone, wrong set, non-primary, failed `hello`; prove no seed/write/drop runs. | Unit stubs plus isolated `_test` target guard. |
| Quote / D-05 | One item, repeated SKU quantity, same group across lines, distinct groups, configured-zero fee, missing/unserved rate/group, int64 overflow, client-forged amounts. | Pure service tests + API/integration; no real fee/code fixture. |
| Test-only locality flow | Direct-seed a clearly `TEST_ONLY` catalogue release in guarded `_test`; list locality, configure base fee, quote and inspect order snapshot/revisions. | Validates downstream behavior only; does not invoke importer, assert a real code or satisfy T002. |
| Catalogue parser/activation | With Decision 19 verified, exercise its PDF parser plus synthetic fixtures, staged activation, invalid/unavailable inputs and update review. | Fixtures prove parser/activation behavior; source authority comes from the official Gazette evidence in T002. Verify publisher checksum/signature only if provided/required; a local SHA-256 is a byte fingerprint, not publisher authentication. |
| Quote invalidation | Cart version, price, locality, base fee, group fee/activity or assignment changes after quote; same final total with changed breakdown. | Integration asserts refreshed quote/409 and zero writes. |
| Config concurrency | Rate/group/assignment edit races confirmation; fence revision orders operations; stale customer confirmation receives latest quote. | Two DB sessions and transaction barriers in `_test`; measure bounded contention. |
| Authorization / privacy | Guest, CUSTOMER A/B, STAFF, ADMIN against quote, list/detail/cancel/status/shipping mutations; disable/session expiry; direct URLs. | API integration and browser test; verify no foreign DTO leaks. |
| Checkout transaction | Multi-line success; later line insufficient/uninitialized; config/cart CAS conflict; assert order/reservations/balances/movements/cart are all-or-none. | Real replica-set transaction integration. |
| Idempotency | Double-click/same-key identical, same key different payload, two keys on final unit, timeout-after-commit retry, duplicate-key recovery. | Parallel sessions; assert one order and exactly one hold/movement per line. |
| Cart concurrency | Other tab adds/changes/deletes while checkout submits; checkout wins vs cart mutation wins. | Two writers with expected cart version; retain stale client draft; no silent clearing. |
| Deadline/cancel | Exact pre/equal/post 5-minute boundary; customer cancel vs paid confirmation; worker late/restart; duplicate cancel; concurrent workers and API request. | Injected server clock and multiple independent worker runners; assert one release movement, unchanged `onHand`, nonnegative `reserved`. |
| D-06 fulfillment | Eligible paid/confirmed PROCESSING order; reject PENDING_PAYMENT, CANCELLED, expired-unpaid, invalid status, missing/mismatched/non-ALLOCATED reservation; concurrent/retry success; later-line failure. | `_test` PAID/CONFIRMED fixture; one transaction changes status, posted issue, reservation, both balances and movements or none; already-committed SHIPPING retry returns existing result without another write. |
| Paid fixture policy | Assert PAID is seeded directly only in isolated `_test`; no 007 API/UI can set PAID; STAFF forbidden. | Guarded fixture and API route assertions. |
| Snapshots / history | Change current product/price/address/rate/group/catalog after order; list/detail stay exact and no TTL removes records. | Transaction integration using immutable snapshots. |
| Browser journey | `/cart`→login return→checkout quote/review; `/orders` empty/fixture; direct/detail/back/forward/expiry; Admin navigation/shipping/SKU group dialogs; no dead payment controls. | Chrome CDP API+Vite at 1280×800, 768/900 and 360×800; reduced-motion, keyboard/focus, unsaved guard. |

## Implementation Order (planning guidance)

1. T002 source evidence, parser/import implementation and guarded `_test` activation are verified. The owner-approved T048/T049 baseline exception is recorded; the separate dev catalogue import is recorded in STATUS and includes no rates or service decisions.
2. Add shipping group/base-rate server models, ADMIN APIs, SKU assignment DTO/save path and Admin navigation/dialogs; validate audit and revision fences.
3. Add order, reservation, order-linked issue and movement schema/index/readiness; add quote and deterministic order/reservation service with idempotency and cart CAS.
4. Add expiry/cancellation services and worker with exactly-once release; add CUSTOMER order reads/cancel and ADMIN order workspace/status APIs; implement D-06 issue transaction.
5. Add Customer/Admin pages and navigation, while keeping order-submit/payment handoff unavailable until integration is real.
6. Add unit, isolated Mongo transaction/race tests and browser route/permission/responsive tests; typecheck/build and regressions; update STATUS with actual evidence.

## Complexity Tracking

No constitution violation or extra workspace is planned. PDF.js `pdfjs-dist` is the bounded new dependency for official PDF text extraction. Per-scope quote fences are additional transaction coordination required by strict concurrent fee-change confirmation; validate contention in tests before implementation is complete.
