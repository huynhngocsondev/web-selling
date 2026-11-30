# Tasks: Checkout và đơn hàng

**Branch**: `007-checkout-orders`

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/api.md`, `contracts/ui.md`, `quickstart.md`

**User stories**: US1–US4/US6 P1; US5 P2
**Status**: **63/63 checkboxes complete**. T001–T061 are checked; T062–T063 add the CUSTOMER account address editor and dependent ward catalogue. The default-address browser assertions passed in the guarded isolated harness, while the overall browser command still fails later in the unrelated Admin D-06 fixture because it is not eligible for fulfillment; this is recorded in `docs/STATUS.md` and is not reported as a full-suite pass. The 2026-11-06 account editor check used mocked API responses and is not a real-account browser test. The limited baseline exceptions for the original 19 tasks and the separately owner-approved T048/T049 gap are documented in `docs/STATUS.md`; no pre-change behavioral red result is claimed for T062–T063. The feature remains bounded by the later payment handoff and operational locality/rate configuration.

## Rules for executing test-first tasks

- The task list requests tests because the spec, plan and owner explicitly require integration, transaction, browser and failure-path verification.
- For every baseline/test task below, normally write the assertion before its corresponding implementation, run it against the current implementation, and record the command plus observed failure (or expected pre-existing pass for “route must remain absent” guards) in `docs/STATUS.md`. Narrow owner-approved exceptions are recorded separately: 19 historical gaps and T048/T049, whose baseline runs stopped at missing-module errors. They permit closure only after current DoD/assertions pass; no historical behavioral red result is claimed, and no implementation, assertion, dependency, source-gate or current-test requirement is waived. Do not invent a red result. If a test cannot run due to missing fixture/source, record the blocker and keep dependent implementation open absent an explicit owner exception.
- Real Mongo tests require the exact disposable `AUTH_TEST_DATABASE=webselling_auth_checkout_<unique>_test`, matching `MONGODB_TEST_URI`, connected DB-name check, `hello.setName === 'rs0'`, and writable primary before seed/write/drop. Invalid preflight must fail before side effects. Never target `furniture_dev`.
- Synthetic locality IDs/data are allowed only inside guarded `_test` fixtures and must be unmistakably test-only; do not add them to application seeds, importer defaults, UI fallbacks or production/dev data.
- Catalogue evidence gate T002 is **complete** for Decision 19/2025/QĐ-TTg. The fixed-source importer/parser exists; the operator imported 34 rows into dev `furniture_dev` on 2026-11-02. No rates/service states are configured there, so checkout remains unavailable for every locality until ADMIN configuration. Production remains without catalogue/rate data. Fixture records remain TEST_ONLY and are never production source data.
- No task may add a payment provider integration, a public endpoint/UI that sets PAID, or an order-create bypass. Paid order state is created directly only by isolated `_test` fixture code.

## Phase 1: Setup

**Purpose**: Add guarded checkout test entry points and identify the external catalogue prerequisite before implementation.

- [X] T001 Add `test:unit:checkout`, `test:integration:checkout` and `test:browser:checkout` scripts in `server/package.json`, wire checkout unit/integration scripts into the existing `npm test` chain, and isolated environment loader in `server/test/helpers/setup-checkout-env.ts`; Depends: none; DoD: integration commands require the exact disposable checkout `_test` suffix/name and matching URI, browser stays an explicit separate command, no command falls back to app/dev URI, no URI/secrets are printed, and preflight fails closed; Req: plan Testing, FR-008/009, SC-002/003.
- [X] T002 [P] Verify or obtain the official machine-readable locality-code catalogue and record evidence in `specs/007-checkout-orders/research.md` and `docs/STATUS.md`; Depends: none; DoD: record official publisher, canonical URL, adopted source/release or effective date, exact stable-code field, format, and import/update/old-to-new mapping evidence. Verify publisher-issued checksum/signature if present or required; if absent, compute a local SHA-256 fingerprint for the exact file and label it as byte-level provenance, not source authentication. If no qualifying source is found, record attempted official sources and owner input needed, and keep T002 **unchecked/open**; never use a legal prose article, PDF transcription, draft, third-party list or placeholder as resolution; Req: FR-020/027, SC-010/011.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: Establish test safety, common persistence/readiness and shared state/fence primitives. These tasks do not import locality records or expose order creation.

- [X] T003 [P] Write failing Mongo guard tests in `server/test/unit/checkout-mongo.test.ts`; Depends: T001; DoD: baseline asserts missing/mismatched URI and DB name, non-`rs0`, non-primary and failed `hello` reject before seed/write/drop; record exact baseline command/result before helper code; Req: plan Testing, SC-002/003.
- [X] T004 Implement the fail-closed checkout test guard in `server/test/helpers/checkout-mongo.ts`; Depends: T003; DoD: verify URI DB path equals `AUTH_TEST_DATABASE`, `_test` pattern, actual connected DB name, `rs0` and writable primary before fixture creation or cleanup; Req: plan Testing, SC-002/003.
- [X] T005 [P] Write failing core model/index integration tests in `server/test/integration/order-schema.test.ts`; Depends: T001, T004; DoD: against guarded `_test`, verify unique order code/idempotency key, one reservation per order line, int64/order-line constraints and no TTL on orders/reservations; capture baseline before core models; order-linked issue uniqueness is covered separately by US5 T050; Req: FR-007/008/009/013, SC-002/003/004.
- [X] T006 Implement foundational Order, InventoryReservation, ShippingRate, ShippingGroup, LocalityCatalogVersion, AdministrativeLocality, ShippingConfigFence models/index definitions in `server/src/models/Order.ts`, `server/src/models/InventoryReservation.ts`, `server/src/models/ShippingRate.ts`, `server/src/models/ShippingGroup.ts`, `server/src/models/LocalityCatalogVersion.ts`, `server/src/models/AdministrativeLocality.ts`, `server/src/models/ShippingConfigFence.ts`; Depends: T005; DoD: match `data-model.md`, integer VND/quantity, explicit zero/activity, stable source code stored verbatim, no placeholder records, unique indexes and no business TTL; Req: FR-007/008/009/013/020/021–027/029.
- [X] T007 [P] Write failing transaction-readiness tests in `server/test/unit/order-readiness.test.ts`; Depends: T001; DoD: standalone/wrong replica-set/index-missing states deny transaction-required writes before any write or fixture cleanup; capture baseline before readiness implementation; Req: FR-008/009/014/029, SC-002/003/004/013.
- [X] T008 Implement order/shipping readiness checks and bootstrap indexes in `server/src/orders/readiness.ts`, `server/src/shipping/readiness.ts` and `server/src/index.ts`; Depends: T006, T007; DoD: transactions/indexes fail closed on unsupported topology, locality readiness reports no verified catalogue as unavailable, and startup/shutdown wiring is bounded; Req: FR-008/009/014/020/027/029, SC-002/004.
- [X] T009 [P] Write failing order-state/amount/fingerprint validation tests in `server/test/unit/order-validation.test.ts`; Depends: T001; DoD: cover allowed states, `now >= paymentExpiresAt`, exact 5-minute deadline, positive quantity, non-negative int64 VND, overflow, idempotency fingerprint match/mismatch and customer/ADMIN transition matrix; capture baseline before validator code; Req: FR-008/009/012–016/029, SC-003–006/013.
- [X] T010 Implement shared order validators/transitions/errors in `server/src/orders/order-validation.ts` and `server/src/orders/order-errors.ts`; Depends: T009; DoD: validation is server-only, overflow/invalid states fail before writes, errors map to distinct conflict/unavailable codes, and no payment-success mutation is introduced; Req: FR-003/004/008/009/012–016/029, SC-001–006/013.
- [X] T011 [P] Write failing quote-fence concurrency tests in `server/test/integration/shipping-config-fence.test.ts`; Depends: T004, T006; DoD: with two Mongo sessions, prove rate/group/SKU-assignment edits and quote confirmation serialize by revision, stale quote fails without order/hold, and same-scope contention does not duplicate writes; capture baseline before fence service; Req: FR-006/025/026, SC-011/012.
- [X] T012 Implement per-locality/group/SKU-assignment quote fences in `server/src/shipping/shipping-fence.ts`; Depends: T006, T011; DoD: fence revision changes atomically with each admin configuration mutation and checkout comparison, stale revisions conflict, and no global lock or front-end-controlled revision is used; Req: FR-006/025/026, SC-011/012.
- [X] T013 [P] Add payment-boundary regression tests in `server/test/integration/payment-boundary.test.ts`; Depends: T001, T004; DoD: baseline verifies no public `POST /api/orders` create route, no `mark-paid`/PAID mutation route and no route that can create an unusable pending order; record expected pre-existing 404/405 before any route work and retain as guard; Req: FR-017/019, SC-008/012.

**Checkpoint**: test guard, common schemas/readiness and revisions work. Catalogue gate T002 remains separate; no data import or real checkout is enabled here.

---

## Phase 3: User Story 1 — Rà soát và xác nhận checkout (Priority: P1)

**Goal**: CUSTOMER reviews the full cart and current backend quote; no order/hold is created by quote. If source/config/cart changes, return a complete quote for explicit review. Until payment handoff exists, show a truthful unsupported state and no order-submit control.

**Independent Test**: Use guarded `_test` fixture records clearly marked test-only to check D-05 and stale-quote behavior; separately verify no active catalogue produces an unavailable state and no writes. There is no production locality-code fixture or checkout link while handoff is absent.

### Tests first

- [X] T014 [P] [US1] Write quote-formula unit tests in `server/test/unit/checkout-quote.test.ts`; Depends: T006, T010; DoD: baseline asserts `baseFee once + Σ(quantity × group surcharge)`, zero-vs-missing, same-group lines, overflow, inactive/missing group and unchanged total with changed breakdown; fixture IDs are test-only; record failing command/assertion before service code; Req: FR-003/005/006/020/025, SC-001/009/010.
- [X] T015 [P] [US1] Write quote/auth/no-write API tests in `server/test/integration/checkout-quote.test.ts`; Depends: T004, T008, T013; DoD: baseline tests CUSTOMER full-cart quote, guest/STAFF/ADMIN rejection, forged fee/price ignored, no order/reservation/movement/cart write, stale cart/config/price quote conflict and no-catalogue fail-closed behavior; record baseline before route/service; Req: FR-001–006/019/020/025, SC-001/005/008–012.
- [X] T016 [P] [US1] Write direct/reload/dirty-state browser baseline in `server/test/browser/checkout-flow-smoke.mjs`; Depends: T001; DoD: current implementation fails at the missing checkout page as expected, and test asserts customer safe return, quote loading/conflict/unavailable states, no dead submit/payment action, responsive/focus/unsaved behavior; record baseline before UI; Req: FR-001/002/006/019, SC-008/012.

### Implementation

- [X] T017 [US1] Implement checkout request/DTO validation in `server/src/checkout/checkout-validation.ts` and `server/src/checkout/checkout-dto.ts`; Depends: T010, T014; DoD: request binds expected CUSTOMER cart ID/version and recipient/address/locality only; reject client price, fee, group, owner, role, stock or total; amounts/quantities are int64 decimal strings; Req: FR-001–004/019/020, SC-001/008/012.
- [X] T018 [US1] Implement authoritative quote calculation in `server/src/checkout/quote-service.ts`; Depends: T006, T012, T014, T017; DoD: read full cart and current catalog/price/initialized `onHand-reserved`/verified locality/base-rate/group/assignment, calculate D-05 with BigInt and complete revision fingerprint, and return no-order/no-write quote; no current catalogue or invalid row returns unavailable; Req: FR-003–006/020/024/025, SC-001/009–012.
- [X] T019 [US1] Add CUSTOMER-only quote route in `server/src/routes/checkout.ts` and mount in `server/src/routes/index.ts`; Depends: T015, T018; DoD: auth/role/CSRF/error/no-store rules match `contracts/api.md`, API never creates order or reservation, and stale quote returns current full breakdown; Req: FR-001–006/019/020, SC-001/005/008–012.
- [X] T020 [US1] Build full-page quote/review form in `client/src/checkout/CheckoutPage.tsx`, `client/src/checkout/CheckoutQuoteSummary.tsx` and `client/src/checkout/CheckoutAddressForm.tsx`; Depends: T016, T019; DoD: show cart lines, subtotal, base fee once, per-line group surcharge, totals, field/line errors and loading/empty/unavailable/conflict states using shared components/tokens; no order/payment submit action before real handoff; Req: FR-002/006/019/025, SC-008/009/012.
- [X] T021 [US1] Register protected direct/reload checkout route and unsaved-state guard in `client/src/App.tsx`, `client/src/checkout/CheckoutPage.tsx` and shared navigation hook usage; Depends: T020; DoD: CUSTOMER/guest safe return works, STAFF/ADMIN stay out of Storefront, quote changes preserve address/cart draft, Back/Forward cannot silently drop it, and no cart CTA is shown until handoff exists; page clearly explains order placement is not yet supported until payment handoff is ready and never reports order success; Req: FR-001/010/017/019, SC-007/008/012.

---

## Phase 4: User Story 2 — Tạo đơn và dành hàng đúng một lần (Priority: P1)

**Goal**: Internal order service snapshots current confirmed values and atomically creates a full-cart order, reservations, balance deltas, movements and cart CAS. It is not exposed as customer order creation until the later payment handoff.

**Independent Test**: Directly call the internal service in guarded `_test` with a matching quote/fixture; verify success and complete rollback. HTTP contract asserts there is no public create/paid route.

### Tests first

- [X] T022 [P] [US2] Write order transaction rollback tests in `server/test/integration/order-create.test.ts`; Depends: T004, T006, T012, T018; DoD: baseline uses inline test-only `_test` documents and covers multi-line success, later-line shortage/OPENING_PENDING/config conflict/cart-version change, order snapshot and cart CAS; assert zero partial order/hold/movement/cart cleanup on every failure; run and record red baseline before service code; Req: FR-003/004/007/008/010, SC-001/002/007.
- [X] T023 [P] [US2] Write idempotency/race tests in `server/test/integration/order-idempotency.test.ts`; Depends: T004, T006, T012; DoD: baseline uses isolated inline fixtures and covers same key/same fingerprint, same key/different fingerprint, two keys competing for final unit, duplicate-key recovery after abort, and lost response after commit; assert at most one order/hold/movement; record baseline before implementation; Req: FR-008/009, SC-002/003.
- [X] T024 [P] [US2] Add isolated fixtures in `server/test/helpers/checkout-fixtures.ts`; Depends: T004, T006; DoD: helper directly seeds a clearly `TEST_ONLY` catalogue version/locality for downstream flow tests and may create Order/Reservation plus optional `PAID`/`CONFIRMED` payment documents only after verifying the checkout `_test` target; it never calls the importer, cannot run outside `_test`, is not imported by app runtime, and does not count as T002 evidence; Req: FR-011/015/017/020/027/029, SC-005/006/010/011/013.

### Implementation

- [X] T025 [US2] Implement deterministic internal order/reservation transaction in `server/src/orders/order-service.ts`; Depends: T018, T022, T024; DoD: re-read customer/cart/catalog/config, validate full quote, create immutable address/line/D-05 snapshots and `HELD` reservations, conditional `$inc reserved`, stable reserve movements, and CAS-clear entire cart in one transaction; never decrement `onHand`; no public route; Req: FR-003/004/007/008/010/013, SC-001/002/004/007.
- [X] T026 [US2] Implement idempotency fingerprint and duplicate recovery in `server/src/orders/order-idempotency.ts` and `server/src/orders/order-service.ts`; Depends: T023, T025; DoD: same customer/key/fingerprint returns committed logical result, key reuse with changed fingerprint conflicts, and duplicate-key lookup runs outside the aborted transaction; Req: FR-009, SC-003.
- [X] T027 [US2] Integrate checkout-specific cart compare-and-clear into `server/src/cart/cart-service.ts` and `server/src/orders/order-service.ts`; Depends: T022, T025, T026; DoD: expected owner/cart/version checked in the same transaction; checkout winning clears all submitted lines once, cart mutation winning aborts order/hold and preserves current cart, stale drafts are not silently overwritten; preserve feature 006 contract/behavior; Req: FR-010, SC-007.
- [X] T028 [US2] Add internal-order boundary regression assertions in `server/test/integration/payment-boundary.test.ts`; Depends: T013, T025; DoD: quote/read routes remain available but there is still no public create-order or PAID endpoint, no successful response can claim an order was placed before handoff, and fixture helper is not imported by server runtime; Req: FR-017/019, SC-008/012.

---

## Phase 5: User Story 3 — CUSTOMER xem đơn của mình (Priority: P1)

**Goal**: CUSTOMER can list/read only own orders and immutable snapshots; ADMIN can read through separate Admin routes; STAFF cannot access order data.

**Independent Test**: Seed A/B order snapshots directly into `_test`; verify list/detail ownership and snapshot immutability with no public order-create endpoint.

### Tests first

- [X] T029 [P] [US3] Write order ownership/read API tests in `server/test/integration/orders-read.test.ts`; Depends: T004, T006, T013, T024; DoD: baseline covers CUSTOMER A/B, guest, STAFF and ADMIN list/detail, direct unknown/foreign IDs, pagination, disabled/expired session and no foreign DTO leakage; record baseline before queries/routes; Req: FR-001/011/016/019, SC-005/008.
- [X] T030 [P] [US3] Write order history/detail browser baseline in `server/test/browser/order-history-smoke.mjs`; Depends: T001, T024; DoD: baseline records missing-route failure and assertions for safe login return, empty/loading/error/populated states, direct/reload/back/forward, snapshot labels and no payment-success fiction; Req: FR-011/019, SC-005/008.

### Implementation

- [X] T031 [US3] Implement owner-scoped order queries/DTO in `server/src/orders/order-query-service.ts`; Depends: T006, T029; DoD: CUSTOMER query derives owner from session, Admin query is separate, order/address/line snapshots are returned immutable and payment/refund status is never inferred from order status; Req: FR-011/016/019, SC-005/008.
- [X] T032 [US3] Add CUSTOMER read endpoints in `server/src/routes/orders.ts` and `server/src/routes/index.ts`; Depends: T019, T028, T029, T031; DoD: `GET /api/orders` and `GET /api/orders/:id` require CUSTOMER auth/ownership, use no-store and return safe 401/403/404 behavior; there is no POST create/paid endpoint; Req: FR-001/011/017/019, SC-005/008/012.
- [X] T033 [US3] Build order history/detail pages and entry links in `client/src/orders/OrderListPage.tsx`, `client/src/orders/OrderDetailPage.tsx`, `client/src/App.tsx` and `client/src/layouts/StorefrontLayout.tsx`; Depends: T021, T030, T032; DoD: empty/loading/error/retry/populated states, immutable shipping/order snapshot, separate payment/refund information, direct/reload/safe-return navigation and responsive list/detail work with shared tokens; Req: FR-011/019, SC-005/008.

---

## Phase 6: User Story 4 — Hủy và hết hạn (Priority: P1)

**Goal**: Server-time 5-minute deadline; eligible unpaid cancellation/expiry releases each hold once despite late/restarted/multiple workers and racing requests.

**Independent Test**: Use controllable server clock and guarded `_test` pending/paid fixtures; exact-boundary and competing cancellation/worker runs produce one cancel/release or no change.

### Tests first

- [X] T034 [P] [US4] Write server-clock/deadline unit tests in `server/test/unit/order-expiry.test.ts`; Depends: T010; DoD: baseline covers `createdAt + 5 minutes`, strictly-before/equal/after boundary, no deadline extension on retry, and no client countdown authority; record baseline before worker/service code; Req: FR-013/014, SC-004/006.
- [X] T035 [P] [US4] Write cancellation/expiry worker race tests in `server/test/integration/order-expiry.test.ts`; Depends: T004, T006, T024; DoD: baseline races CUSTOMER cancel, multiple worker runners, request-triggered expiry and restart backlog; assert one `CANCELLED`, one release movement/line, `reserved` decremented once, `onHand` unchanged, paid fixture not released, and no TTL reliance; capture baseline before implementation; Req: FR-012–015, SC-004/006.

### Implementation

- [X] T036 [US4] Implement conditional customer cancel and reservation release in `server/src/orders/order-cancel-service.ts`; Depends: T034, T035, T025; DoD: owner/unpaid/state/deadline checked server-side; request-side expiry is enforced from order read/cancel/status paths as well as worker; order CAS, `HELD→RELEASED`, balance `reserved` decrement and stable movement keys commit/rollback together; retries no-op/conflict without duplicate stock effect; Req: FR-012/014/015, SC-004/006.
- [X] T037 [US4] Implement expiry candidate scan and multi-worker-safe transaction in `server/src/orders/order-expiry-worker.ts`; Depends: T035, T036; DoD: scans at startup/interval using server time, rechecks each order transactionally, handles multiple workers/restart, does not delete via TTL or process PAID/confirmed orders; Req: FR-013/014/015, SC-004/006.
- [X] T038 Wire worker lifecycle into `server/src/index.ts` and shutdown hooks; Depends: T008, T037; DoD: starts only after database/index readiness, catches overdue records on restart, stops polling during graceful shutdown and never blocks server startup indefinitely; Req: FR-014, SC-004/006.
- [X] T039 [US4] Add CUSTOMER cancel route in `server/src/routes/orders.ts` and cancellation confirmation UI in `client/src/orders/OrderDetailPage.tsx`; Depends: T030, T032, T033, T036; DoD: backend blocks PAID/expired/foreign order, dialog only shown for eligible unpaid order, conflict refreshes state without false success, focus/dirty state remains accessible; Req: FR-012/014/019, SC-004/005/008.

---

## Phase 7: User Story 6 — ADMIN cấu hình khu vực/nhóm (Priority: P1)

**Goal**: ADMIN manages groups/rates under `/admin/shipping` and explicitly assigns groups in the existing SKU dialog. Group/SKU work can proceed without a locality catalogue; importer and real locality/rate availability are gated by T002.

**Independent Test**: With source-free empty catalogue and `_test` group/rate fixtures, ADMIN group CRUD/assignment works; missing/inactive group is visible and checkout-blocking; locality panel honestly reports unavailable until T002/T049, with no invented identifiers.

### Tests first

- [X] T040 [P] [US6] Write shipping-group ADMIN API tests in `server/test/integration/shipping-group-admin.test.ts`; Depends: T004, T006, T013; DoD: baseline covers ADMIN-only CRUD, unique normalized code, nonnegative integer surcharge/explicit zero, deactivate not hard-delete, actor/time audit, stale revision conflict and no fake locality data; record baseline before handlers; Req: FR-021/023/025/026, SC-010/012.
- [X] T041 [P] [US6] Write SKU group assignment tests in `server/test/integration/catalog-variant-shipping-group.test.ts`; Depends: T004, T006; DoD: baseline covers create/edit/unassign/inactive group, admin DTO visibility, public DTO non-leak and old SKU remains unassigned; record baseline before catalog changes; Req: FR-023/024, SC-001/010/012.
- [X] T042 [P] [US6] Write Admin shipping/group and SKU-dialog browser baseline in `server/test/browser/admin-shipping-smoke.mjs`; Depends: T001; DoD: record missing route/field baseline and assert Admin navigation, desktop/mobile tables/dialog/dirty close/focus/error and explicit unassigned state; record actual baseline before UI implementation; Req: FR-019/021/023/024, SC-008/012.

### Implementation — source-independent group work

- [X] T043 [US6] Implement ADMIN transport-group service/routes in `server/src/shipping/shipping-admin-service.ts`, `server/src/routes/admin-shipping.ts` and `server/src/routes/index.ts`; Depends: T032, T040, T006, T012; DoD: ADMIN-only CRUD, normalized unique code, required name, optional description, nonnegative int64 surcharge, explicit active state, actor/time and fence revision; no hard delete; Req: FR-021/023/026, SC-010/012.
- [X] T044 [US6] Add explicit Variant group assignment to `server/src/models/Variant.ts`, `server/src/catalog/catalog-service.ts` and `client/src/api.ts`; Depends: T041, T006, T012; DoD: optional `shippingGroupId`, explicit null/unassigned, ADMIN DTO only, assignment revision/fence updates atomically, existing SKU migration does not backfill, public DTO does not expose the group; Req: FR-023/024/026, SC-001/010/012.
- [X] T045 [US6] Build `/admin/shipping` group panel and extend SKU editor in `client/src/shipping/AdminShippingPage.tsx`, `client/src/App.tsx`, `client/src/layouts/AdminLayout.tsx` and `client/src/catalog/admin/VariantEditor.tsx`; Depends: T021, T042, T043, T044; DoD: add sidebar/breadcrumb, separate group/locality sections, group CRUD dialog, explicit unassigned SKU selector, no hard-coded records, loading/empty/error/conflict/dirty states, shared components/tokens and desktop/mobile keyboard behavior; Req: FR-019/021/023/024, SC-008/012.

### Implementation — source-independent rate configuration (test fixtures only)

- [X] T046 [P] [US6] Write base-rate and locality-flow tests in `server/test/integration/shipping-rate-admin.test.ts` and `server/test/integration/checkout-locality-fixture-flow.test.ts`; Depends: T004, T006, T012, T018, T019, T024, T025, T043, T044; DoD: baseline directly seeds a `TEST_ONLY` current catalogue/locality in guarded `_test` (no importer call), uses Admin API to configure base fee, requests quote, calls internal service through test handoff fixture, and checks snapshot catalogue/rate/group revisions and D-05 totals; also covers unique rate, explicit zero vs missing, service toggle, actor/time, stale revision and unknown-locality rejection; record red baseline before rate handlers. The direct seed validates downstream behavior only and is not importer/T002 evidence; Req: FR-005/006/007/020–027, SC-001/009–012.
- [X] T047 [US6] Implement locality/base-rate admin service, API and panel in `server/src/shipping/shipping-admin-service.ts`, `server/src/routes/admin-shipping.ts` and `client/src/shipping/AdminShippingPage.tsx`; Depends: T043, T045, T046; DoD: locality list comes only from active verified catalogue; base fee is nonnegative int64 and zero explicit; missing catalogue shows unavailable/empty state; no hard delete, source code input or fabricated fallback; live locality rates remain gated until T049; Req: FR-005/020–027, SC-010/011/012.

### Implementation — source-gated catalogue import

- [X] T048 [P] [US6] Write source-format parser/activation tests in `server/test/unit/locality-import.test.ts`; Depends: T002, T006; DoD: only start after T002 verifies the adopted official format/version; a synthetic parser fixture tests exact code-field preservation, schema/uniqueness/local-file fingerprint validation/coverage, optional publisher checksum/signature verification when the source publishes/requires it, invalid/unavailable source leaving active version unchanged, no partial activation and no name-derived IDs. State in test output/docs that fixtures validate parser behavior only and do not prove source authority or close T002; record baseline before importer implementation; Req: FR-020/027, SC-010/011.
- [X] T049 [US6] Implement staged locality catalogue importer in `server/src/shipping/locality-import.ts`, `server/src/cli/import-locality-catalogue.ts` and `server/src/shipping/readiness.ts`; Depends: T002, T008, T048; DoD: source URL/version/format/code field match T002 evidence; stage/validate and store a SHA-256 fingerprint of exact imported bytes, verify publisher checksum/signature if supplied or required, atomically activate, retain retired versions, require explicit mapping/rate review, and fail closed without a qualifying release; a local digest must not be represented as publisher authentication. Do not fetch arbitrary URLs or include placeholder rows; Req: FR-020/027, SC-010/011.

---

## Phase 8: User Story 5 — ADMIN quản lý order và SHIPPING (Priority: P2)

**Goal**: ADMIN-only order workspace and state changes; D-06 atomically posts the full-order issue and consumes held stock on `PROCESSING→SHIPPING`. CUSTOMER retains owner-only reads/cancel; STAFF has no order access.

**Independent Test**: Directly seed a paid/confirmed Order, full `ALLOCATED` reservations and initialized balances in guarded `_test`. Admin transition succeeds once or rolls back all state on one-line failure; all unauthorized roles are rejected.

### Tests first

- [X] T050 [P] [US5] Write D-06 eligibility/transaction tests in `server/test/integration/order-shipping-issue.test.ts`; Depends: T004, T006, T024; DoD: baseline valid fixture has trusted PAID/CONFIRMED history, current status PROCESSING and all matching ALLOCATED reservations; assert full-order issue, every movement, equal `deltaOnHand=-q`/`deltaReserved=-q`, reservation CONSUMED and status SHIPPING all commit. Also reject PENDING_PAYMENT, CANCELLED, expired-unpaid, invalid order status and missing/mismatched/non-ALLOCATED reservation with zero writes; force a later-line failure and assert order remains PROCESSING and no issue/movement/balance/reservation changes; retry of already-SHIPPING plus POSTED issue returns existing result without a second effect; an already-paid fixture may ship after its old deadline; record red baseline before service; Req: FR-016/018/029, SC-005/006/013.
- [X] T051 [P] [US5] Write ADMIN status/API authorization tests in `server/test/integration/admin-order-workflow.test.ts`; Depends: T004, T006, T010; DoD: baseline tests ADMIN-only transitions/version CAS, legal R-10 sequence, customer/STAFF/guest rejection, status/payment separation, delivery failure stays SHIPPING and absence of PAID mutation; record baseline before routes; Req: FR-011/016–019/029, SC-005/008/013.
- [X] T052 [P] [US5] Write Admin order workspace browser baseline in `server/test/browser/admin-order-smoke.mjs`; Depends: T001, T024; DoD: baseline records missing route and asserts sidebar/breadcrumb, list/detail, empty/loading/error/conflict, accessible status confirmation and no dead controls at desktop/mobile; record baseline before UI; Req: FR-016/019/029, SC-008/013.

### Implementation

- [X] T053 [US5] Implement the complete D-06 transaction in `server/src/orders/order-fulfillment-service.ts` and extend `server/src/models/InventoryIssue.ts`, `server/src/models/InventoryMovement.ts`, `server/src/models/InventoryBalance.ts`; Depends: T050, T025, T006; DoD: this service owns the single transaction that validates ADMIN, expected order version/current status PROCESSING, trusted payment-confirmed history and every exact `ALLOCATED` reservation; creates/posts the unique full-order issue; decrements `onHand` and `reserved` equally; marks reservations CONSUMED; writes one stable movement per order line; and updates order status/version to SHIPPING. Invalid order/reservation state or any line failure leaves status PROCESSING and all stock/reservations/issues/movements unchanged. A matching already-SHIPPING/POSTED-issue retry returns stored success; other status/issue combinations conflict. The 5-minute deadline is not re-applied after valid payment confirmation; independent issue semantics remain unchanged; Req: FR-016/018/029, SC-005/006/013.
- [X] T054 [US5] Implement Admin order status API in `server/src/orders/order-admin-service.ts`, `server/src/routes/admin-orders.ts` and `server/src/routes/index.ts`; Depends: T032, T043, T051, T053, T031; DoD: Admin-only `CONFIRMED→PROCESSING` and `SHIPPING→COMPLETED` use guarded state/version updates; `PROCESSING→SHIPPING` delegates exclusively to T053 and performs no separate order-status write. Retry/invalid transition responses match T053 idempotency rules; no client-settable payment state; failed delivery does not cancel/reverse; Req: FR-016/018/029, SC-005/013.
- [X] T055 [US5] Build Admin order list/detail and status confirmation in `client/src/orders/AdminOrderListPage.tsx`, `client/src/orders/AdminOrderDetailPage.tsx`, `client/src/App.tsx` and `client/src/layouts/AdminLayout.tsx`; Depends: T045, T052, T054; DoD: add Admin sidebar/breadcrumb, aligned desktop list/mobile labeled cards, D-06 confirms stock consequence, conflict/error preserves context, no STAFF route or fake payment action; Req: FR-016/018/019/029, SC-005/008/013.

---

## Phase 9: Polish and cross-cutting verification

- [X] T056 [P] Re-run the security/payment-boundary regression assertions in `server/test/integration/payment-boundary.test.ts` and `server/test/integration/orders-read.test.ts`; Depends: T028, T032, T054; DoD: no public endpoint can create paid state, fixture helpers are test-only, full fixture/cleanup guards reject `furniture_dev`, and no cross-customer data leaks; no new assertions are introduced without their own pre-implementation baseline; Req: FR-001/011/016/017/019, SC-005/012.
- [X] T057 Run the currently unblocked checkout integration matrix in `server/test/integration/checkout-*.test.ts` and update `specs/007-checkout-orders/quickstart.md`; Depends: T019, T027, T039, T047, T054; DoD: quote changes with test-only source fixtures, price/config concurrency, stock/cart races, retries, cancellation, exact expiry, multiple workers, snapshots and D-06 rollback pass on isolated `_test`; if T002/T049 remain open, explicitly exclude real-source/import validation and record it BLOCKED; Req: FR-003–018/020–029, SC-001–013.
- [X] T058 Run cross-route browser flows in `server/test/browser/checkout-flow-smoke.mjs`, `server/test/browser/order-history-smoke.mjs`, `server/test/browser/admin-shipping-smoke.mjs` and `server/test/browser/admin-order-smoke.mjs`; Depends: T021, T033, T039, T045, T047, T055; DoD: direct/reload/back/forward/expired-session, role journeys, dirty forms, loading/empty/error/conflict/unavailable-catalogue states, keyboard/focus/reduced motion and 1280/768/360 widths pass; exercise populated locality/rate UI only with direct-seeded `TEST_ONLY` catalogue fixture, not importer; no fake create/paid action and no claim of source verification; Req: FR-001/002/006/011/016/019/021–024, SC-005/008/012/013.
- [X] T059 Run final checks and update `docs/STATUS.md`; Depends: T057, T058; DoD: `npm test`, `npm run typecheck`, `npm run build`, `git diff --check` pass; record exact `_test` target (not URI), evidence/limitations, remaining importer/baseline limitation and payment handoff boundary; if T049 remains open, explicitly leave live checkout/catalogue activation blocked and do not claim feature complete; no test claims without captured output; Req: all FR/SC, Constitution V.

---

## Phase 10: Owner-approved CUSTOMER default shipping address

- [X] T060 Add CUSTOMER default-address storage/API and opt-in checkout integration in `server/src/models/User.ts`, `server/src/auth/customer-default-address.ts`, `server/src/routes/auth.ts`, `client/src/api.ts`, and `client/src/checkout/**`; Depends: none; DoD: GET/PUT is CUSTOMER-only, owner-scoped, no-store and CSRF-protected for writes; validates and persists bounded address fields; account DTO remains unchanged; checkout hydrates editable fields, rejects stale/unavailable locality selections, defaults save opt-in to unchecked, saves only after order success, and reports save failure/retry separately; typecheck/build/client tests and focused auth integration tests pass; Req: FR-002a, AC-82. The backend change was already in progress before this continuation; integration coverage was added afterward, and no pre-change failing baseline is claimed. Update PROJECT, REQUIREMENTS, DATABASE, blueprint, UI guidelines, contracts and STATUS.
- [X] T061 Verify CUSTOMER default-address browser journey at desktop/mobile in the guarded isolated checkout harness; Depends: T060; DoD: test no saved address, preload/edit, stale locality, unchecked/no-write, checked/save-after-order, save failure/retry, navigation/reload and no Web Storage PII. The address assertions passed at 1280/768/360px in `webselling_auth_checkout_address_20261106_verify4_test`; the overall smoke later exits at the unrelated Admin D-06 fixture eligibility assertion, so the complete browser suite is not claimed as passing; Req: FR-002a, AC-82.

## Phase 11: CUSTOMER account address editor and ward selection

- [X] T062 Add the CUSTOMER-only address editor on `/account`, dependent province/ward selection and `GET /api/checkout/wards`; require ward validation through checkout quote/placement and preserve ward code/name in order detail snapshots. Keep the existing locality IDs/rates and allow legacy saved addresses/orders without ward to load; Depends: T060; DoD: account form uses shared controls, email is read-only, save errors preserve the draft, changing province clears ward, backend rejects unknown/cross-province wards, and order detail displays the saved ward; Req: FR-002/002a/007/020, AC-84.
- [X] T063 Verify address/ward behavior with auth-session and guarded checkout/placement integration tests, client tests/typecheck/build, and a mocked-API browser smoke at desktop/tablet/mobile widths; update source provenance, API/UI contracts and project status. DoD: CUSTOMER-only endpoint, missing/cross-province ward rejection, valid ward in checkout/placement, no horizontal overflow at 1280/768/360px, and community source is clearly distinguished from official province/rate data. Browser smoke uses a fake CUSTOMER and does not claim real account/session coverage; no pre-change behavioral red result is claimed; Req: FR-002/002a/007/020, AC-84.

---

## Dependency Graph and Gate

### Phase dependencies

- Setup: T001–T002. T002 is an external evidence gate and is intentionally open as of task generation.
- Foundational: T003–T013 depend on test setup/models as listed and block all story implementation where their shared service/schema is needed.
- P1 stories: US1 (T014–T021), US2 (T022–T028), US3 (T029–T033), US4 (T034–T039), US6 (T040–T049).
- P2 story: US5 (T050–T055), after order model/service and D-06 test fixtures.
- Polish: T056–T059 after the relevant stories.

### Catalogue dependencies

- **Must remain blocked until T002 has source evidence**: T048 importer tests against the verified source format and T049 importer/activation. Live locality selection, real base-rate operation and orderable customer checkout remain unavailable until a verified catalogue is imported; no code is invented to unblock them.
- **Can proceed before T002**: test guard, schemas, config-fence tests, group CRUD, SKU assignment, quote formula using `_test`-only synthetic records, no-catalogue error/empty state, order-service isolation, ownership, expiry, Admin order workflows and browser structure. These tasks must keep real locality lookup fail-closed.
- T046 rate API tests may use isolated synthetic locality documents only in `_test`; T047 may build/test the empty/unavailable production state but may not add production locality records. Real locality/rate operation remains gated on T049.

### Story dependency graph

```text
T001 ─┬─> T003..T013 (foundation)
      └─> T002 (official-source gate; blocks T048/T049 and live locality activation)

Foundation ─> US1 quote/review (T014..T021)
Foundation + US1 ─> US2 internal order/reservation/idempotency (T022..T028)
Foundation ─> US3 owner-only order reads (T029..T033; fixture-driven)
Foundation + US2 ─> US4 cancel/expiry/worker (T034..T039)
Foundation ─> US6 group/SKU (T040..T045) and fixture-backed base-rate API/UI (T046..T047)
T002 source evidence ─> T048 importer baseline ─> T049 catalogue import/activation ─> live locality/rate selection
Foundation + US2 ─> US5 Admin/D-06 fulfillment (T050..T055)
US1+US2+US3+US4+US5+US6 ─> Polish (T056..T059)
```

### Test-first baseline execution

For each `Test first` task, run the feature-specific script after T001 but before its associated implementation task. Record the exact command, target `_test` database suffix (not URI), failing assertion/result and date in `docs/STATUS.md`. A missing source or blocked test is recorded as blocked, not passed. The no-public-create/paid-route regression is expected to pass before and after implementation and must be recorded as a passing baseline before route work.

---

## Parallel execution examples

Only run tasks together when their dependencies are complete and files do not overlap.

```text
After T001: T003 guard unit test can run alongside T002 source verification.
After T004/T006: T007 readiness tests, T009 state tests and T011 fence tests can run in parallel (separate test files).
Within US1 baseline: T014 quote unit, T015 quote API and T016 browser baselines can run in parallel after test setup.
Within US2 baseline: T022 transaction rollback and T023 idempotency race tests can run in parallel against distinct guarded fixtures.
Within US3 baseline: T029 owner-read API and T030 browser baseline can run in parallel.
Within US4 baseline: T034 clock-boundary unit tests and T035 worker/cancel integration tests can be prepared in parallel; integration execution requires the guarded `_test` database.
Within US6 baseline: T040 group API, T041 SKU assignment, T042 browser baseline and fixture-only T046 rate API baseline can run in parallel; T048 waits for T002.
After T043/T045/T046, source-independent T047 rate management can build/test the unavailable state; real locality activation still waits for T002/T049.
Within US5 baseline: T050 D-06 transaction, T051 authorization and T052 browser baselines can run in parallel against separate test files.
```

## Implementation strategy and MVP

1. Complete guarded test infrastructure and shared models/readiness; keep T002 visibly open until verified source evidence exists.
2. MVP candidate is the quote/review and shipping-group/SKU-assignment experience, with explicit unavailable locality state when there is no verified catalogue. Quote math may use synthetic data only in `_test`.
3. Add internal atomic order service and CUSTOMER reads/cancellation with test fixtures; do not expose order creation until the future payment handoff is real.
4. Add multi-worker expiry and ADMIN D-06 full-order shipment transition, then Admin order UI and cross-route tests.
5. A real customer purchase is not a deliverable of 007 until both the official locality source gate and later payment-handoff feature are satisfied.

## Test count / planning status

- Test-first baseline tasks: T003, T005, T007, T009, T011, T013–T016, T022–T023, T029–T030, T034–T035, T040–T042, T046, T048, T050–T052. T024 is test-only fixture setup, not a baseline test.
- Latest source/task audit: T002 is checked using the adopted Decision 19/2025/QĐ-TTg evidence in `research.md`; T048/T049 implementation and current verification pass. Their pre-implementation baseline failure stopped before assertions and is covered by the separate, narrowly scoped owner approval recorded in `docs/STATUS.md`; no behavioral red result is claimed.
- The test-only C1 flow remains separate: direct-seeded `TEST_ONLY` data exercises locality list → base rate → quote → snapshot/revision without importer. The official-source import test uses the fixed Gazette PDF and a guarded `_test` database; it does not change `furniture_dev` or introduce production seed rows.
- The 006 specifications/quickstart were not edited by this task-generation work.
- Earlier full root checkpoint before the MongoDB retry and locality-flow additions: client 27/27; server unit 63/63 plus checkout unit 22/22; auth/catalog/inventory/cart/checkout integration 6/4/7/22/51. See the later verification note below for the rerun after current code/test changes.
- Historical audit checkpoint before the later owner-approved exception: 10/59 checked; 49 open. Its baseline-gap and partial-browser descriptions are superseded by the latest audit recorded below and in `docs/STATUS.md`.
- Full root `npm test` after the D-06 backend conflict fix passed: client 27/27; server unit 67/67 and checkout unit 22/22; integration auth/catalog/inventory/cart/checkout 6/4/7/22/52. After the later customer-detail conflict-message UI fix, client tests 27/27, root typecheck/build, `git diff --check` and the live browser API smoke pass; full root suite was not repeated for that isolated UI change. No test-first exception is granted.
- Real API browser checkpoint: `npm run test:browser:checkout:api --workspace=server` passed with a real Express app on a guarded `_test` DB, isolated Vite/Chrome, TEST_ONLY locality/group/order fixtures, CUSTOMER quote/order read/cancel and stale-cancel conflict rollback, STAFF denial, invalid-session safe return, Admin shipping, D-06 stale-version conflict rollback/retry and completion, keyboard locality selection, reduced motion, dialog Escape/focus return and responsive checks. This extends T058 evidence but does not close its complete matrix or historical baseline. No test-first exception is granted.

### Previous completion audit — before Decision 19 importer work — 2026-10-29

- **56/59 tasks complete:** T001, T003–T047 and T050–T059. Remaining open/blocked: T002, T048, T049 only. The 19-task owner-approved baseline exception is explicitly limited and documented in `docs/STATUS.md`; no historical red baseline is claimed for those tasks.
- Full `npm test` passed: client 27/27; server unit 67/67; checkout unit 22/22; integration auth/catalog/inventory/cart/checkout 6/4/7/22/57. Checkout runner created and guarded one exact `webselling_auth_checkout_*_test` database per file. Final printed targets are captured in `specs/007-checkout-orders/quickstart.md`; no `furniture_dev` target/write.
- Four browser stub scripts and the live API browser smoke passed after final smoke/test additions; root typecheck, build, `git diff --check` and `node --check` of all four `.mjs` smoke scripts passed. Build warning remains: client bundle 740.85 kB (>500 kB).
- At that prior checkpoint, source verification was still unresolved. Payment-provider handoff/public order creation/PAID remain outside 007; no real payment transaction was created. Screen-reader testing was not performed.

### Current source/import completion audit — 2026-10-29

- T002 is complete with the official Government Gazette PDF for Decision 19/2025/QĐ-TTg; `research.md` records source metadata, effective date, link, extraction/34-code checks, local SHA-256 fingerprint, source-currentness check and the initial-import-vs-migration boundary.
- Before implementation, the T048 unit and T049 guarded integration commands failed at module loading (`ERR_MODULE_NOT_FOUND`), so the new assertions were not executed against the pre-change implementation. On 2026-10-29 the owner separately approved a narrow exception for exactly T048/T049: current DoD/assertions must still pass, while the missing historical behavioral-red baseline is disclosed and not claimed.
- Current post-implementation evidence: checkout unit tests **26/26 pass**; guarded importer integration tests **2/2 pass** with the official PDF and CLI using `_test`; full root `npm test`, typecheck, build, `npm audit` (0 vulnerabilities) and `git diff --check` are captured in `docs/STATUS.md`.
- T048/T049 are checked under the newly approved, narrow exception after their current tests pass; tasks total **59/59**. At this 2026-10-29 checkpoint, the source import had been exercised only in `_test`. The later operator import into dev on 2026-11-02 is recorded in `docs/STATUS.md`; dev has no configured rates, production has no catalogue/rate rows. Implementation within 007's scope is complete; customer order creation/payment handoff remains intentionally deferred, so no end-to-end purchase or real payment is claimed.

### Bổ sung UI sau audit — 2026-11-30

- [X] **T060 (owner-approved UI refinement, không mở guest checkout):** `client/src/cart/CartPage.tsx` phân nhánh CTA trong summary theo `useAuth()`: CUSTOMER giữ “Tiến hành đặt hàng”; guest thấy nút “Đăng nhập để đặt hàng” mở shared `LoginRequiredDialog`, giữ helper giỏ được giữ lại. Chỉ khi xác nhận trong dialog mới dùng `createLoginRedirect('/checkout')`; “Quay lại”/Escape đóng dialog và trả focus về nút. Không đổi backend, route, role hay D-01–D-06; `spec.md` FR-001a và `contracts/cart-ui.md` ghi rõ đây là handoff đăng nhập. **Evidence:** client typecheck PASS, client tests **81/81** PASS, build PASS (chỉ chunk warning); browser Vite `localhost:5175` + API giả (không ghi DB) xác nhận dialog hiện trước, vẫn ở `/cart`, xác nhận đi `/login?returnTo=%2Fcheckout`, “Quay lại” trả focus về nút; smoke `localhost:5174` + stub `3001` xác nhận prompt guest, safe return, CUSTOMER unavailable-catalogue desktop/tablet/mobile trước khi dừng ở fixture quote/địa chỉ cũ không liên quan. 401 giả của `/api/auth/me` là guest bình thường. Nhánh CUSTOMER unchanged; chưa kiểm production sau bản này và chưa kiểm screen reader. Req: FR-001/001a, SC-008/012.
