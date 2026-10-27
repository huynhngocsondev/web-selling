# Tasks: Giỏ hàng

**Input**: Design documents from `specs/006-shopping-cart/`\
**Feature branch**: `006-shopping-cart`\
**Spec**: [spec.md](spec.md)\
**Plan**: [plan.md](plan.md)

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/cart-api.md`, `contracts/cart-ui.md`, `quickstart.md`.

**Testing**: API, unit, real MongoDB `_test`, and browser verification tasks are included because the owner explicitly requested verification. Write each story's tests before its implementation, run them against the guarded test environment, and record the expected failing baseline before implementing that story.

**Owner-approved process exception — 2026-10-23**: The project owner accepts the missing pre-implementation failing-baseline evidence for T010, T021, T027, T028, T032 and T033. Their current behavior tests pass and these six tasks are marked complete under this explicit exception. This does not claim full test-first compliance, does not manufacture historical evidence, and does not waive the baseline requirement for future work. No constitution change was made.

**Scope**: Guest/CUSTOMER carts, idempotent transactional merge, current prices and availability states, Storefront `/cart` and header entry, auth isolation, guarded tests. Checkout, orders, payments, shipping, and D-01–D-04 changes are excluded.

## Task Format

Each unchecked task has a sequential ID, optional `[P]` only where files/dependencies permit parallel work, a `[US#]` label in story phases, concrete repository path(s), dependencies, and a verifiable Definition of Done.

## Phase 1: Setup

**Purpose**: Wire feature test commands into the existing npm workspaces without introducing dependencies.

- [X] T001 Add `test:integration:cart` to `server/package.json` and create `server/test/helpers/setup-cart-env.ts`; DoD: the command runs cart integration tests with `setup-env.ts` then this helper, which derives/sets only a unique `webselling_auth_cart_*_test` URI from a local source (or requires an explicit `_test` URI), sets `AUTH_TEST_DATABASE`/`MONGODB_TEST_URI`, and never connects to the source database; include the cart suite in the integration aggregate and add no package dependency; Depends: none. **Evidence**: setup dry-run selected a unique cart `_test` target with no DB connection; subsequent API/integration/browser runs connected only to the validated cart-specific `_test` database and used guard cleanup.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish fail-closed `_test` isolation, shared cart validation/model/index readiness, and real API fixtures before any story work.

- [X] T002 [P] Write fail-closed guard unit tests in `server/test/unit/cart-mongo.test.ts` for missing/mismatched URI and database name, non-`_test` names, standalone/wrong replica set/non-primary topology, and prove the injected connector/seed/write/drop callbacks are not invoked on invalid targets; DoD: tests assert every unsafe case rejects before any database operation; Depends: T001. **Evidence**: tests initially failed because the guard did not exist; focused guard suite passed 7/7 without MongoDB connection and full server unit suite passed 41/41.
- [X] T003 Implement the cart-specific MongoDB guard in `server/test/helpers/cart-mongo.ts` for exact `webselling_auth_cart_*_test` URI/config/connected-name match and live `hello.setName === 'rs0'` plus `isWritablePrimary === true`; DoD: all T002 guard tests pass and cleanup refuses any database other than the validated cart `_test` after the API listener is closed; Depends: T002. **Evidence**: focused guard tests passed 7/7 without connecting; browser fixture cleanup reconnected only to the exact target after API stop, revalidated writable `rs0`, and removed only that cart `_test` database.
- [X] T004 [P] Write cart/config validation tests in `server/test/unit/cart-validation.test.ts` and `server/test/unit/cart-config.test.ts` for positive decimal int64 quantities, zero/negative/fraction/malformed/overflow values, safe cart versions, duplicate variant normalization, 100-line cap, and positive-integer `GUEST_CART_INACTIVITY_DAYS` with owner-confirmed default 30; DoD: invalid/boundary configuration and input cases reject before implementation, default resolves to 30, and a non-30 override is documented as requiring a new owner decision; Depends: T001. **Evidence**: focused validation/config tests passed 8/8; full server unit suite passed 41/41.
- [X] T005 Implement shared cart input validation and error mapping in `server/src/cart/cart-validation.ts` and `server/src/cart/cart-errors.ts`; DoD: T004 cases pass, quantities remain BSON int64-safe, max 100 distinct lines is reported as a request/resource validation error, and no availability shortfall silently changes quantity; Depends: T004. **Evidence**: validation/config suite passed 8/8, full server typecheck passed, and guest/CUSTOMER API tests exercise stale, malformed and context conflicts.
- [X] T006 [P] Create the Cart schema and indexes in `server/src/models/Cart.ts` from `data-model.md`; DoD: fields include exclusive GUEST/CUSTOMER ownership, guest ACTIVE/MERGED/EXPIRED state, item snapshots, version, guest-only `expiresAt`, merge tombstone fields, partial unique customer/guest ownership indexes, single-field TTL index, and max 100 variant lines; Depends: T001. **Evidence**: Cart model unit tests passed 4/4 for owner/state validation, duplicate/line limits and index definitions; guarded real MongoDB readiness created the indexes successfully.
- [X] T007 Initialize cart indexes/readiness in `server/src/cart/readiness.ts` and `server/src/index.ts`; DoD: startup exposes cart reads/writes only after required indexes are ready and MongoDB transaction capability is verified, with no cart or inventory fixture writes during readiness; Depends: T003, T006. **Evidence**: `cart-readiness.test.ts` passed against writable `rs0` on `_test`; readiness reported indexes/transactions ready while Cart, InventoryBalance and InventoryMovement counts remained zero.
- [X] T008 Build guarded real-API fixtures and controllable cart clock in `server/test/helpers/cart-api.ts` and browser fixture startup/cleanup in `server/test/browser/cart-fixtures.mjs`; DoD: generated CUSTOMER A/B, STAFF, ADMIN, guest token/CSRF, catalog and inventory fixtures use an empty exact `webselling_auth_cart_*_test` DB; tests can advance server cart time without sleeping; helper validates writable `rs0` before seed and revalidates exact DB after API close before cleanup; never reads/writes `furniture_dev`; Depends: T003, T007. **Evidence**: `CartTestClock` advanced expiry without sleep; isolated browser fixture seeded two CUSTOMERs, STAFF, ADMIN, catalog and inventory, then guard-cleaned only the exact `_test` DB after API shutdown. Real browser flow obtained guest token/CSRF from the API; no access to `furniture_dev`.

**Checkpoint**: all unit guards/validators pass; fixture setup cannot seed or drop an unvalidated/non-empty/non-cart database.

---

## Phase 3: User Story 1 — Guest chọn sản phẩm vào giỏ (Priority: P1)

**Goal**: Guest can add, view, change, remove and reload cart items from an eligible product variant without login; no order or inventory hold is created.

**Independent Test**: In an unauthenticated browser with an empty guarded cart DB, add an active variant from product detail, open/reload `/cart`, update quantity and remove a line. Verify the same guest token owns the persisted cart and inventory balances/reservations/movements are unchanged.

### Tests for User Story 1

- [X] T009 [P] [US1] Write guest API/expiry and client DTO tests in `server/test/integration/cart-guest.test.ts`, `client/test/cart-state.test.ts`, and register the client test file in `client/package.json`; DoD: server cases use T008 guarded fixtures and fake clock to assert before/at/after deadline, expiry transitions `ACTIVE→EXPIRED` at most once and increments version once, repeat GET does not increment again, GET/no-op/failed writes do not renew, successful state change sets cookie expiry exactly equal to server `expiresAt`, active guest stale-version write returns 409 even when target matches, stale GET resets to an empty new context with a distinct token and stale/absent-token mutation returns 410; client cases reject malformed owner/version/price/status/quantity; both suites fail before implementation; Depends: T008. **Evidence**: tests initially failed (cart endpoint 404 and client validator missing); after implementation cart API expiry/context suite passed and client cart DTO assertions passed in the client suite.
- [X] T010 [P] [US1] Write guest browser scenarios in `server/test/browser/cart-smoke.mjs` and `server/test/browser/cart-loading-smoke.mjs` for product detail → add → header count → `/cart` → reload, guest empty state, loading/error/retry and keyboard access; DoD: scenarios use the real Vite/API and guarded browser fixture, explicitly hold/release the real cart read while asserting loading/disabled state, assert no false success, and fail before guest UI implementation; Depends: T008. **Evidence**: [cart-loading-smoke.mjs](../../server/test/browser/cart-loading-smoke.mjs) held a real GET `/api/cart` and asserted loading/disabled before release; [cart-smoke.mjs](../../server/test/browser/cart-smoke.mjs) passed guest add/count/reload, empty/error/retry, keyboard and responsive scenarios. **Accepted exception**: owner accepts the omitted pre-UI failing baseline; do not interpret this as test-first evidence.

### Implementation for User Story 1

- [X] T011 [US1] Implement guest token issuance/verification and expiry in `server/src/cart/cart-service.ts`, `server/src/routes/cart.ts`, `server/src/config.ts`, and `server/.env.example`; DoD: `GUEST_CART_INACTIVITY_DAYS` is a validated positive configuration whose default is the owner-confirmed 30 days; a production override is treated as a policy change requiring owner decision; cookie is HttpOnly/SameSite=Strict/host-only and Secure on HTTPS; raw token is never stored/logged; only successful state-changing mutations refresh server `expiresAt` and cookie absolute expiry from one server timestamp; GET/failure/no-op/retry do not renew; `now >= expiresAt` is rejected even if TTL cleanup is late; stale GET rotates to a fresh independent token with an empty/reset DTO, stale mutations return 410 without applying elsewhere; T009 expiry tests pass; Depends: T005, T006, T007, T009. **Evidence**: guarded guest API tests verified 30-day default, cookie flags/deadline, mutation-only renewal, exact-deadline transition and version increment, reset token and stale mutation 410.
- [X] T012 [US1] Implement guest desired-state item add/update/remove in `server/src/cart/cart-service.ts`; DoD: one line per variant, `expectedOwner`, `expectedCartId` and expected cart version are checked as context/version preconditions, active stale versions return 409, mismatched context returns `CART_CONTEXT_CHANGED`, and missing/expired/merged guest token returns `GUEST_CART_CONTEXT_STALE` even if target matches; request retries never apply a second effect, quantity and 100-line validation are enforced, and writes touch only Cart documents; Depends: T011. **Evidence**: real `_test` integration verifies desired-state updates, remove/no-op, stale same-target conflict, context mismatch and stale-token 410; inventory snapshot remains unchanged.
- [X] T013 [US1] Expose guest-aware `GET /api/cart`, `PUT /api/cart/items/:variantId`, and `DELETE /api/cart/items/:variantId` in `server/src/routes/cart.ts`, mount it in `server/src/routes/index.ts`, and add CORS preflight methods in `server/src/app.ts`; DoD: exact Origin and CSRF checks protect mutations, CORS allows PUT/DELETE only for configured client origin, backend derives actual owner/cart and rejects mismatched `expectedOwner`/`expectedCartId` with `409 CART_CONTEXT_CHANGED` before any write or cart DTO return, responses are `Cache-Control: no-store`, DTO/errors match `contracts/cart-api.md`, and unresolved authenticated sessions do not fall back to guest access; Depends: T012. **Evidence**: integration verified allowed PUT/DELETE preflight, foreign-Origin 403, missing CSRF 403, context mismatch 409, no-store responses and no fallback for invalid authenticated sessions.
- [X] T014 [US1] Add validated cart DTO types and guest cart API functions in `client/src/api.ts`; DoD: T009 client DTO tests pass, runtime validation checks cartId/owner/version/quantity decimal strings/current price/status/subtotal and sends `expectedOwner`/`expectedCartId` context preconditions with CSRF-protected desired-state writes without client-supplied price/availability/account ID; Depends: T009, T013. **Evidence**: cart DTO tests/typecheck pass; real Chrome initially exposed lost CSRF headers from a `Headers` spread, fixed in `authRequest`, after which real API mutations passed.
- [X] T015 [US1] Add guest cart state provider and shared guest cart operations in `client/src/cart/CartProvider.tsx` and `client/src/cart/cart-state.ts`; DoD: provider loads only after initial auth resolution, exposes count/read/add/update/remove/reload state, distinguishes loading/error/success, and does not store cart/token in Web Storage; Depends: T014. **Evidence**: provider exposes loading/error/success and guest/customer operations, de-duplicates concurrent cart reads per identity, and stores neither token nor account cart in Web Storage; real browser guest/customer flows passed.
- [X] T016 [US1] Implement `/cart` route gate and guest cart page/line controls in `client/src/App.tsx`, `client/src/cart/RequireCartAccess.tsx`, `client/src/cart/CartPage.tsx`, and `client/src/cart/CartLine.tsx`; DoD: guest direct URL/reload works, empty/loading/network-error/retry states are clear, quantity/remove controls have labels and feedback, and no checkout CTA is shown; Depends: T015. **Evidence**: Chrome real API smoke verified direct `/cart`, reload, empty, loading, network error/retry, update/remove, no checkout CTA, keyboard operation and 360px/1280px no horizontal overflow.
- [X] T017 [P] [US1] Add shared guest-visible cart link/count in `client/src/cart/CartHeaderLink.tsx` and `client/src/layouts/StorefrontLayout.tsx`; DoD: link goes to `/cart`, icon-only mobile state has accessible name/title, count is read-only, focus/target/link affordance follows UI guidelines, and count comes from CartProvider; Depends: T015. **Evidence**: Chrome smoke verified header count changes, link navigation, mobile accessible name/title and route active state.
- [X] T018 [P] [US1] Add “Thêm vào giỏ” and labeled quantity selection for eligible active variants in `client/src/catalog/ProductDetailPage.tsx`; DoD: add action uses the current variant and desired cart version, loading/pressed/error/success are announced, inactive variants and discontinued/hidden products have no buy action, and no stock/order/checkout claim is displayed; Depends: T015. **Evidence**: real browser added selected active variant as guest and CUSTOMER, asserted loading disabled state/live success/count and no stock/checkout claims.
- [X] T019 [US1] Run guest API/browser story checks and record the outcome in `server/test/integration/cart-guest.test.ts` test output and `server/test/browser/cart-smoke.mjs`; DoD: T009/T010 pass against real API + guarded `_test`, reload persists guest lines, and balances/reserved/movements remain unchanged; Depends: T013, T016, T017, T018. **Evidence**: full guarded cart API and Chrome/Vite story checks passed, including reload/empty/error/retry/keyboard; balance/reserved/movement snapshot matched before and after.

**Checkpoint**: guest add/view/update/remove/reload is independently usable; no database stock effect.

---

## Phase 4: User Story 2 — CUSTOMER quản lý giỏ đã lưu (Priority: P1)

**Goal**: CUSTOMER cart is durable by account across login/device sessions and can only be read or changed by its owner; STAFF/ADMIN cannot use cart.

**Independent Test**: CUSTOMER A adds and edits cart, then logs out and logs in on a fresh isolated client; A's cart persists. CUSTOMER B sees only B's cart. STAFF/ADMIN direct API calls are denied and do not receive cart data.

### Tests for User Story 2

- [X] T020 [P] [US2] Write ownership/persistence integration tests in `server/test/integration/cart-ownership.test.ts` for CUSTOMER A/B isolation, separate session/device persistence, payload tampering with userId, active/disabled/stale account behavior, stale expectedVersion even when target quantity matches, and STAFF/ADMIN 403/no cart response; DoD: stale-version same-target PUT and stale DELETE return `409 CART_CHANGED` with no version/expiry change, tests use real auth/session/API and T008 fixtures, and they fail before CUSTOMER access is implemented; Depends: T019. **Evidence**: ownership suite first failed with customer endpoint 503, then passed 2/2 on guarded `_test`: same user across sessions, A/B isolation, client userId tamper rejected, stale same-target version 409, A→B context conflict, disabled CUSTOMER 401 without guest fallback, STAFF/ADMIN 403.
- [X] T021 [P] [US2] Add browser auth lifecycle scenarios to `server/test/browser/cart-smoke.mjs` for CUSTOMER persistence, logout, session expiry, direct account switch, Back/Forward, reload and second tab; DoD: tests prove the previous CUSTOMER cart is cleared before the next identity is rendered and fail before identity-aware client state is implemented; Depends: T019. **Evidence**: [cart-smoke.mjs](../../server/test/browser/cart-smoke.mjs) passed real Chrome/API/Vite CUSTOMER persistence/logout, cookie removal/reload, direct account switches, Back/Forward and second-tab invalidation. **Accepted exception**: owner accepts the omitted pre-identity failing baseline; final runtime behavior is verified but not claimed as test-first.

### Implementation for User Story 2

- [X] T022 [US2] Add CUSTOMER cart lookup and mutation ownership to `server/src/cart/cart-service.ts`; DoD: every read/write derives `userId` from the freshly authenticated CUSTOMER principal, one durable cart exists per account, payload userId/role are ignored/rejected, and CUSTOMER cart has no expiry/TTL; Depends: T013, T020. **Evidence**: guarded API suite verified durable A cart across separate sessions, independent B cart, rejected userId body, and absent customer `expiresAt`.
- [X] T023 [US2] Enforce principal resolution and role checks for cart routes in `server/src/routes/cart.ts` and `server/src/auth/authorization.ts`; DoD: guest uses only guest token, CUSTOMER only own `userId`, STAFF/ADMIN get 403, stale authenticated session gets 401 and never guest-fallbacks, and responses include no-store; Depends: T022. **Evidence**: real auth/session `_test` calls verified role denial, disabled CUSTOMER 401, no guest cart creation and no-store DTO.
- [X] T024 [US2] Make cart state identity-aware and clear it on login/logout/session invalidation/account changes in `client/src/cart/CartProvider.tsx`, `client/src/auth/AuthProvider.tsx`, and `client/src/api.ts`; DoD: cart state is keyed by authenticated user ID, old lines are cleared before loading a changed identity, a non-sensitive `BroadcastChannel` signal makes other tabs revalidate and clear, and no account cart is stored in Web Storage; Depends: T015, T021. **Evidence**: React state is identity-keyed at render time; login/logout/401 publishes a data-free `AUTH_CHANGED` signal, receiving tabs clear state and revalidate; two-tab browser switch/logout/session-expiry flow passed.
- [X] T025 [US2] Add customer/guest/role cart route and header policy in `client/src/cart/RequireCartAccess.tsx`, `client/src/App.tsx`, and `client/src/layouts/StorefrontLayout.tsx`; DoD: guest/CUSTOMER can render `/cart`, STAFF gets forbidden/no cart entry, ADMIN follows existing redirect to `/admin`, and reload/direct route/history transitions do not show stale cart; Depends: T017, T023, T024. **Evidence**: guest and CUSTOMER direct/reload journeys passed in Chrome; STAFF/ADMIN routes stay behind shared role policy and no customer content remained after history/identity change.
- [X] T026 [US2] Run ownership/persistence API and browser tests in `server/test/integration/cart-ownership.test.ts` and `server/test/browser/cart-smoke.mjs`; DoD: T020/T021 pass with two CUSTOMER identities plus STAFF/ADMIN on the guarded `_test` DB and no other account's DTO is observed; Depends: T023, T025. **Evidence**: guarded integration tests and real Chrome/API/Vite test passed with CUSTOMER A/B, STAFF and ADMIN fixture identities; account switch, logout, expiry/reload, Back/Forward and second-tab scenarios did not expose prior cart content.

**Checkpoint**: CUSTOMER cart remains durable and account-scoped; non-CUSTOMER sessions cannot read or mutate it.

---

## Phase 5: User Story 3 — Gộp guest cart khi đăng nhập CUSTOMER (Priority: P1)

**Goal**: One successful guest→CUSTOMER merge combines distinct variants and sums duplicate variants exactly once, including retry/concurrency, while retaining every selected line/quantity and not changing stock.

**Independent Test**: Seed guest and CUSTOMER carts with duplicate/distinct variants and changed stock/catalog states, issue concurrent/retried CUSTOMER logins, then verify one committed merge, summed duplicate quantities once, explicit unavailable reasons, no partial writes, no cross-account disclosure, and unchanged inventory collections.

### Tests for User Story 3

- [X] T027 [P] [US3] Write merge integration/race tests in `server/test/integration/cart-merge.test.ts` for duplicate SKU sum, distinct-line retention, unavailable/over-stock preservation, concurrent same token, response-loss retry, competing CUSTOMER targets, CUSTOMER cart creation race, int64 overflow rollback, injected transaction rollback, and coordinated CUSTOMER/guest PUT/DELETE-versus-merge orderings; DoD: use barriers to force mutation-first and merge-first schedules for each of CUSTOMER PUT, CUSTOMER DELETE, guest PUT and guest DELETE; mutation-first merge uses committed updated/deleted state (a customer deletion is followed by guest-line re-add when that guest line remains; a guest deletion excludes its source line unless CUSTOMER independently has it); merge-first old CUSTOMER version gets 409 even if its target quantity matches the post-merge value, with no write/resurrection; delayed guest request after login and CUSTOMER A request (`expectedOwner=CUSTOMER`, `expectedCartId=A`) delivered under CUSTOMER B return context conflict and change neither cart; after simulated tombstone TTL cleanup, old-token GET returns an empty reset context with a different token, old-token mutation returns 410, and login retry does not merge to either the same or another CUSTOMER; assert final line quantities, each cart version, one guest state transition/one merge effect, no partial state, no inventory writes; all cases use real MongoDB `rs0` `_test` and fail before merge implementation; Depends: T026. **Evidence**: [cart-merge.test.ts](../../server/test/integration/cart-merge.test.ts), [cart-merge-concurrency.test.ts](../../server/test/integration/cart-merge-concurrency.test.ts), [cart-merge-races.test.ts](../../server/test/integration/cart-merge-races.test.ts), [cart-merge-rollback.test.ts](../../server/test/integration/cart-merge-rollback.test.ts) pass duplicate/distinct/unavailable rows, concurrent same/different targets, cart-creation race, TTL replay, overflow/transaction rollback, barrier-controlled PUT/DELETE ordering, and inventory immutability. The basic merge cases were red before implementation. **Accepted exception**: owner accepts that the complete barrier matrix was not separately recorded red before core merge code; this is not claimed as test-first evidence.
- [X] T028 [P] [US3] Add browser guest→CUSTOMER merge and role-login scenarios in `server/test/browser/cart-smoke.mjs`; DoD: guest login CUSTOMER shows the combined cart, repeat/reload does not add again, STAFF/ADMIN login does not merge, failed login retains guest context, and direct account switch shows only the newly authenticated cart; tests fail before auth integration; Depends: T026. **Evidence**: [cart-smoke.mjs](../../server/test/browser/cart-smoke.mjs) passed real Chrome/API/Vite failed-credential guest retention, guest line merge on CUSTOMER login, repeat/add/reload, direct account switch, STAFF forbidden/no cart link and ADMIN redirect/no Storefront cart entry. **Accepted exception**: owner accepts the missing pre-auth baseline; final browser behavior passed, without a test-first claim.

### Implementation for User Story 3

- [X] T029 [US3] Implement atomic one-time merge and race serialization in `server/src/cart/cart-service.ts`; DoD: one Mongoose transaction conditionally reads/updates guest and CUSTOMER owner/state/version, incorporates a mutation committed before it by retrying/re-reading, preserves full quantities/statuses, checks int64 sum overflow, increments customer/source versions once, marks guest `MERGED` once, and merge replay changes neither quantities nor versions; a customer line deleted first but retained in guest is re-added; merge-first stale mutations cannot overwrite; T027 order-controlled races pass; Depends: T027. **Evidence**: merge service uses `mongoose.connection.transaction`, conditional owner/state/version updates, BigInt overflow checks, source tombstone, duplicate-key retry and idempotent replay; real guarded retry/competition/barrier/rollback tests pass. Full race-baseline sequence remains recorded under T027.
- [X] T030 [US3] Integrate merge/token lifecycle with login and stale guest handlers in `server/src/routes/auth.ts`, `server/src/routes/cart.ts`, and `server/src/cart/cart-service.ts`; DoD: only unauthenticated guest→CUSTOMER merges after valid credentials, failed login leaves guest context unchanged, pre-existing authenticated account switch never merges prior cart/token, same-CUSTOMER merge retry is a no-op, different-CUSTOMER/unknown/expired/TTL-deleted token is never merged or disclosed, STAFF/ADMIN never merge, old guest mutations return 410 and cannot resurrect cart, GET rotates to a fresh independent token, existing 8-hour auth session/CSRF behavior remains unchanged; Depends: T029. **Evidence**: guest token is consumed only after valid unauthenticated CUSTOMER login; failed login, direct A→B switch, STAFF/ADMIN login, same/different target replay and unknown token after TTL cleanup are covered by guarded integration/browser scenarios; legacy auth integration suite passes.
- [X] T031 [US3] Run merge retries, coordinated races, failure rollback and browser scenarios in `server/test/integration/cart-merge.test.ts` and `server/test/browser/cart-smoke.mjs`; DoD: T027/T028 pass, duplicate variant quantity is added once for every tested retry/interleaving, unavailable lines remain unchanged with reasons, and balance/reserved/movement snapshots are identical before/after; Depends: T030. **Evidence**: all guarded merge/merge-auth/merge-concurrency/merge-races/rollback integration suites pass; real Chrome/API/Vite guest login merge, repeat add/reload, second-tab/account switch/logout and no-stale-cart journeys pass; inventory snapshots match before/after.

**Checkpoint**: Merge is atomic and repeat-safe under retry/concurrency; all rows and quantities are preserved and no stock state changes.

---

## Phase 6: User Story 4 — Xem giá hiện hành và trạng thái lựa chọn (Priority: P2)

**Goal**: Cart shows current server-derived prices and availability/catalog status, preserves unavailable rows, and calculates an explicitly scoped subtotal without treating missing price as zero.

**Independent Test**: Add lines, then change price, stock, variant/product/category state and inventory opening status. Reload `/cart` and verify current prices, null/no-valid-price statuses, subtotal exclusion explanation, selected quantity preservation, keyboard-accessible UI and no inventory writes.

### Tests for User Story 4

- [X] T032 [P] [US4] Write pricing/status API integration tests in `server/test/integration/cart-pricing-status.test.ts` for current price changes, `priceAtAddVnd` comparison only, zero VND as valid price, missing/invalid price as null not zero, eligible subtotal excluding unavailable rows, insufficient/unknown stock, inactive/discontinued/hidden/missing states and no balance/reserved/movement mutation; DoD: all values are asserted from real server DTOs on guarded `_test` and tests fail before read resolver implementation; Depends: T031. **Evidence**: guarded [cart-pricing-status.test.ts](../../server/test/integration/cart-pricing-status.test.ts) passes current price/price-at-add, zero, deliberately missing stored price→null, subtotal exclusion, stock/catalog statuses and ledger immutability. **Accepted exception**: owner accepts the omitted pre-resolver failing baseline; this is not claimed as test-first.
- [X] T033 [P] [US4] Add browser price/status/subtotal scenarios in `server/test/browser/cart-smoke.mjs`; DoD: changed price, shortage, opening-pending unknown stock, unavailable line reason and excluded-subtotal wording are visually/accessibly asserted at desktop/mobile, with tests failing before UI status rendering; Depends: T031. **Evidence**: [cart-smoke.mjs](../../server/test/browser/cart-smoke.mjs) passed real Chrome/API/Vite changed price, unavailable reason/subtotal, shortage and opening-pending assertions at desktop/mobile. **Accepted exception**: owner accepts the omitted pre-UI failing baseline; the final visual/API assertions pass without a test-first claim.

### Implementation for User Story 4

- [X] T034 [US4] Resolve current catalog/inventory state and compute cart DTO prices/totals in `server/src/cart/cart-service.ts` and `server/src/cart/cart-dto.ts`; DoD: current Variant/Product/Category path and InventoryBalance are re-read, states are exactly `AVAILABLE`, `INSUFFICIENT_STOCK`, `STOCK_NOT_INITIALIZED`, `VARIANT_INACTIVE`, `PRODUCT_DISCONTINUED`, `CATEGORY_UNAVAILABLE`, or `VARIANT_MISSING`, current prices/totals use BigInt, invalid-price lines return null and are excluded from a labeled eligible subtotal (never coerced to zero), snapshots are used only for unavailable-line display, and no inventory write occurs; Depends: T031. **Evidence**: guarded pricing/status API assertions verify current BigInt price/line totals, zero price, seven availability states, snapshot-only hidden rows, eligible subtotal and unchanged inventory ledgers.
- [X] T035 [US4] Render current price/status/subtotal states in `client/src/cart/CartPage.tsx`, `client/src/cart/CartLine.tsx`, and `client/src/cart/CartProvider.tsx`; DoD: price changes are explicit, unavailable/insufficient/unknown lines keep quantity and have reason text, no-price lines show no zero price, subtotal states it excludes unavailable lines, and stale/failed responses never show false success; Depends: T014, T032, T033. **Evidence**: Chrome smoke asserts changed current price, unavailable reason/excluded subtotal, shortage selected quantity and pending stock unknown text; client DTO validator rejects malformed price/status/quantity.
- [X] T036 [US4] Run pricing/status API and browser scenarios in `server/test/integration/cart-pricing-status.test.ts` and `server/test/browser/cart-smoke.mjs`; DoD: T032/T033 pass against real API and guarded `_test`, missing prices never appear as zero, all derived totals match server calculations, line values are preserved, and stock ledgers remain unchanged; Depends: T034, T035. **Evidence**: real guarded cart API and Chrome/Vite status/price scenarios pass; ledger snapshots unchanged. Browser status matrix covers visible states, while a truly malformed/missing stored price cannot be created through the validated Variant model and is covered by DTO validation instead.

**Checkpoint**: User sees current price and meaningful availability; cart totals are explicitly estimates and never silently price unavailable lines at zero.

---

## Phase 7: Polish & Cross-Cutting Verification

**Purpose**: Complete end-to-end responsiveness/accessibility, database isolation, regressions, and implementation evidence.

- [X] T037 [P] Extend final browser assertions in `server/test/browser/cart-smoke.mjs` for 1280×800 and 360×800, direct `/cart` reload, header count/link, keyboard/focus, loading/error/empty/retry, account switch and cross-tab invalidation; DoD: real browser test asserts no horizontal overflow, accessible names/live status and no stale-account cart content; Depends: T036. **Evidence**: real Chrome/API/Vite smoke passed desktop/mobile overflow checks, direct cart reload, cart link/count, loading disabled state, error/retry, empty state, keyboard quantity update, CUSTOMER switch, Back/Forward, logout/session loss and cross-tab state invalidation. CDP emulated `prefers-reduced-motion: reduce`; shared Button/Input transition durations computed at ≤0.02 ms.
- [X] T038 [P] Add cross-operation inventory immutability assertions in `server/test/integration/cart-inventory-immutability.test.ts`; DoD: snapshot `InventoryBalance.onHand/reserved`, movement collection and relevant inventory documents before/after guest/customer add/update/delete/merge/retry, then assert they are unchanged; tests use exact cart `_test` guard; Depends: T036. **Evidence**: guarded inventory snapshot test passed guest/CUSTOMER add/update/delete, merge and replay against `rs0` `_test`; cart pricing, merge and race suites independently compare the same inventory ledgers before/after.
- [X] T039 Run cart and regression checks through `server/package.json`, `client/package.json`, `npm run typecheck`, and `npm run build`; DoD: cart unit/integration tests, existing auth/catalog/inventory regressions, cart browser smoke syntax, typecheck and build pass, with real test counts and any failure recorded; Depends: T037, T038. **Evidence**: server aggregate passed 75 total (unit 41; auth 6, catalog 4, inventory 6, cart 18); client 25/25; typecheck/build pass. Cart integration reran 18/18 after invalid-price hardening; browser scripts ran with real Chrome/API/Vite and `node --check` passed. Build chunk advisory 658.28 kB recorded; no app/test failures remain.
- [X] T040 Update `specs/006-shopping-cart/quickstart.md`, `docs/STATUS.md`, and `docs/UI_GUIDELINES.md` only if the shared design system changed; DoD: document actual runnable commands, real `_test`/browser outcomes, accessibility coverage and limitations; record owner-confirmed 30-day inactivity/default config, mutation-only expiry renewal, stale-token behavior and proposed 24-hour tombstone cleanup, keep Q-05 checkout open, and exclude checkout/order/payment; Depends: T039. **Evidence**: quickstart and STATUS record actual test/browser outcomes, confirmed 30-day default, mutation-only renewal, stale token reset/410, proposed TTL cleanup, screen-reader limitation and reduced-motion computed-style check; UI guidelines document cart layout/status and shared Button/Input reduced-motion behavior. Q-05 and D-01–D-04 remain unchanged.

## Phase 8: Cart quantity interaction refinement

- [X] T041 Refine the shared quantity stepper and cart row presentation in `client/src/components/QuantityStepper.tsx`, `client/src/cart/CartLine.tsx`, `client/src/cart/CartPage.tsx`, `client/src/cart/CartProvider.tsx`, `client/src/catalog/ProductDetailPage.tsx`; DoD: shared minus/input/plus, product-detail remains local until Add, five aligned desktop data fields, full-width row warnings, responsive/error/focus/reduced-motion behavior. The later owner decision 2026-10-23 supersedes the initial autosave interaction; the batch-save semantics are specified in T048–T052. **Evidence**: guarded Chrome batch-save smoke verifies no write on +/-/Enter/blur, one batch after Save, draft/total/error behavior, product-detail remains local, stock refusal, remove retains other drafts, 1280×800/360×800 and reduced motion; client 25/25, cart API 20/20, typecheck/build pass.

## Phase 9: Owner-approved stock gate and cart drawer

**Owner decision**: 2026-10-23. A new line/increase beyond current recorded `onHand - reserved` is rejected with backend-derived quantities; uninitialized inventory rejects as unknown; decreasing/removing an already-overstock line remains allowed; merge continues preserving its full quantities. No stock is reserved/decremented. Header cart opens a refreshed shared drawer; only “Xem giỏ hàng” navigates to `/cart`. Implement in this existing feature; do not create a duplicate feature.

- [X] T042 [US5] Add guarded API tests in `server/test/integration/cart-add-stock.test.ts`; DoD: within-stock add, new-line/increase over-limit structured details, pending stock, permitted decrease/remove, unchanged cart/version/inventory after failure, guest/CUSTOMER and same-version race; writable-rs0 guarded `_test`. **Test-first baseline**: before `cart-service.ts` stock gate was written, targeted test failed at first rejection (`expected HTTP 409`, actual HTTP 200 for target quantity 6 with available 5). After implementation both new tests pass, including pending, CUSTOMER, guest and concurrency.
- [X] T043 Implement stock gate and safe error detail in `server/src/cart/cart-service.ts`, `server/src/cart/cart-errors.ts`, `server/src/routes/cart.ts`; DoD: server derives catalog/inventory and target; gate only new/increase; unknown/inactive rejects; decrease/delete remains possible; merge unchanged; failed stock checks do not write cart/version/inventory; structured decimal-string/null details. **Evidence**: targeted cart-add-stock tests 2/2 and full cart integration 20/20 pass on guarded `rs0` `_test`; inventory ledger unchanged.
- [X] T044 [US5] Add browser assertions for add success/failure, stock details, drawer, empty/error/remove-last, URL, responsive, keyboard/focus and reduced motion in `server/test/browser/cart-experience-smoke.mjs`; DoD: real guarded browser flow passes and captures the final behavior. **Final behavior evidence**: T047's real guarded browser flow passed and captured/reviewed the final behavior. **Historical evidence limitation (retained)**: no failing pre-UI browser baseline was captured before the Sheet/UI code was added; no historical red result is claimed or reconstructed. **Owner-approved exception — 2026-10-27**: owner accepts this bounded historical-evidence gap for T044 only. Functional browser requirements and current final behavior checks are met; this does not claim full test-first compliance and does not waive any functionality or current-test requirement.
- [X] T045 Implement shared Radix Sheet and CartProvider drawer lifecycle in `client/src/components/ui/sheet.tsx`, `client/src/cart/CartProvider.tsx`, `client/src/cart/CartHeaderLink.tsx`, `client/src/cart/CartDrawer.tsx`, `client/src/layouts/StorefrontLayout.tsx`; DoD: button/no URL change, refresh, loading/empty/error/retry/content, add-success opens only after server DTO, role/auth clear state, modal overlay/Escape/focus-return/body scroll/reduced motion, list scroll/sticky subtotal footer, “Xem giỏ hàng” navigation. **Evidence**: guarded Chrome `cart-experience-smoke.mjs` pass; screenshots opened/reviewed.
- [X] T046 Implement product stock feedback and two-column `/cart` in `client/src/api.ts`, `client/src/catalog/ProductDetailPage.tsx`, `client/src/cart/CartLine.tsx`, `client/src/cart/CartPage.tsx`; DoD: parse backend stock details; rejected product add leaves drawer closed and cart unchanged; cart increase rejection restores saved quantity, decreases/removals allowed, row warnings span full width; summary explains missing prices and omits unsupported shipping/final/checkout claims; desktop/mobile responsive. **Evidence**: guarded API tests and cart experience Chrome smoke pass; desktop/mobile screenshots reviewed.
- [X] T047 Run guarded API/browser scenarios and final regressions; DoD: real API + exact guarded `_test`; screenshots desktop/mobile page, drawer populated/empty, stock states/add rejection; no overflow; URL/overlay/focus/Escape/scroll/reduced-motion/roles/concurrency/ledger assertions; typecheck/build/tests/node checks/git diff; docs updated. **Evidence**: cart integration 20/20, server 77/77, client 25/25, typecheck/build pass; `cart-experience-smoke.mjs` passes real Chrome/Vite/API and writes 8 screenshots to `C:\Users\Acer\AppData\Local\Temp\opencode\cart-t047-final`, all opened/reviewed. Only T044’s missing pre-UI failing browser baseline remains open.

## Phase 10: Manual atomic batch save — owner instruction 2026-10-23

**Decision**: `/cart` quantity controls only edit drafts; exactly one batch request is sent after explicit “Cập nhật giỏ hàng”. Enter/blur/+/- do not save. Backend validates every dirty row and applies all changes in one Cart document CAS update or none. Reuse the shared unsaved-navigation guard.

- [X] T048 [P] Write guarded batch API baseline in `server/test/integration/cart-batch-update.test.ts`; DoD: seed two existing lines on guest and CUSTOMER carts; call `PUT /api/cart/items` with both targets; assert one version increment/full response, all-or-nothing rejection when one target has invalid quantity/catalog/stock, unchanged cart/version/expiry/inventory on failure, no-op semantics, stale expectedVersion/context, and concurrent same-version requests with one winner; exact `webselling_auth_cart_*_test` writable `rs0`. Run before adding the endpoint and record the real failure (expected 200 batch, current route returns 404); no red result may be backfilled; Depends: T047. **Baseline evidence**: before route implementation the guarded guest/CUSTOMER batch request returned HTTP 404; after implementation the batch suite passes 2/2, including guest stock/input atomicity, one version transition, inventory immutability, concurrent same-version winner and CUSTOMER ownership.
- [X] T049 [P] Write browser baseline in `server/test/browser/cart-batch-save-smoke.mjs`; DoD: against current client, add a guarded guest fixture line and assert repeated +/-/direct input/Enter/blur cause zero PUT; discover the save-button accessible name and assert batch payload updates multiple lines once. Run before changing the client; record the actual autosave/request-or-missing-button failure before implementation; Depends: T047. **Baseline evidence and limitation (retained)**: the pre-UI browser run failed because “Có thay đổi chưa lưu” was absent after editing; execution stopped at that first assertion before reaching Save-button/payload assertions. The baseline did not establish the request count because it listened for responses rather than request starts. Final browser test now tracks `Network.requestWillBeSent` and verifies draft-only editing/one batch; skipped historical assertions are not claimed. **Owner-approved exception — 2026-10-27**: owner accepts only this incomplete historical baseline for T049; current functional batch-save requirements and tests are met. This does not claim full test-first compliance and does not waive any functionality or current-test requirement.
- [X] T050 Implement atomic batch API in `server/src/cart/cart-service.ts`, `server/src/routes/cart.ts`, `server/src/cart/cart-errors.ts`, `client/src/api.ts`, and `server/test/integration/cart-batch-update.test.ts`; DoD: one validated list of unique existing line IDs/positive quantities; owner/cart/version preconditions resolved server-side; validate all changed lines and current stock before a single `$set items` + version CAS; no partial writes; version/guest expiry increments once; no-op does not increment; `CART_CHANGED`/context/stock errors identify the row when available; T048 passes for guest/CUSTOMER/race/ledger immutability; Depends: T048. **Evidence**: T048 batch API suite passes 2/2 against guarded `rs0` `_test`; invalid quantity/stock and racing writes leave cart atomic; inventory snapshot is unchanged.
- [X] T051 Implement `/cart` drafts, single Save action and navigation protection in `client/src/cart/CartPage.tsx`, `client/src/cart/CartLine.tsx`, `client/src/cart/CartProvider.tsx`, `client/src/components/QuantityStepper.tsx`, `client/src/api.ts`; DoD: +/-/typing/Enter/blur issue no API; all changed rows submit in exactly one batch; invalid/clean/pending Save disabled; show unsaved notice and saved-total explanation; success replaces shared state from response; error/conflict retains all drafts and reports at offending rows; delete removes only its own draft and preserves other draft values; shared `useUnsavedNavigationGuard`/`UnsavedNavigationDialog` protects links/Back/Forward and beforeunload. Product-detail Add flow remains unchanged; Depends: T050. **Evidence**: final Chrome smoke verifies no writes for +/-/typing/Enter/blur, one batch request with both changed rows, saved subtotal, failure retention, delete preserving another row's draft, link/Back confirmation, beforeunload guard behavior, and 1280×800/360×800 layout. Product detail continues using local quantity until Add.
- [X] T052 Verify batch-save flows in `server/test/browser/cart-batch-save-smoke.mjs`, `server/test/integration/cart-batch-update.test.ts`, tests and docs; DoD: T048/T049 baselines and final cases pass on real API/Chrome + guarded `_test`; repeated stepper actions no write, one click one PUT batch, stock failure/conflict atomic and drafts retained, remove-with-other-drafts, unsaved link/Back/Forward/reload, roles/merge/ledger unchanged, desktop/mobile screenshots reviewed; typecheck/build and `git diff --check`; update quickstart/UI_GUIDELINES/STATUS/AC-48/49. Note T044 remains a separate, earlier baseline gap. Depends: T050, T051. **Evidence**: batch browser smoke and updated cart experience smoke pass on real Chrome/Vite/API with exact cart `_test` fixtures. Batch API tests pass 2/2; client tests 25/25; typecheck/build and browser-script syntax checks pass; desktop/mobile screenshots were opened/reviewed at `C:\Users\Acer\AppData\Local\Temp\opencode\cart-t052-final` and `cart-t052-experience-final`. Stock failure leaves all saved rows/version intact; decrease of an existing over-stock row remains possible; CUSTOMER merge/STAFF/ADMIN role flows and existing inventory immutability checks pass. Screenshot evidence does not claim a real browser reload confirmation dialog was manually dismissed; beforeunload listener behavior was dispatched/asserted, and internal link/Back were exercised.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 wires the targeted test commands; no app code changes.
- **Foundational (Phase 2)**: T002–T008 establish guard, validation, Cart model/index readiness and real fixtures. All story phases require T008 so tests cannot bypass `_test` guards.
- **User Stories**: Implement in listed priority order for MVP clarity. US2 reuses the guest/cart UI primitives from US1; US3 requires guest and CUSTOMER carts; US4 adds current-price/status resolution to both. Each story has a test-first integration/browser checkpoint before its implementation tasks.
- **Polish (Phase 7)**: Depends on US1–US4; no task includes checkout, order or payment work.
- **Owner-approved extension (Phase 9)**: T042 stock API baseline precedes T043 service implementation. T044's required pre-UI browser baseline was not captured; final behavior passes under T047. The owner approved a bounded historical-evidence exception for T044 on 2026-10-27; the missing baseline remains disclosed and full test-first compliance is not claimed. T045/T046 UI implement against T043; T047 verifies final behavior.

### User Story Dependencies

- **US1 (P1 Guest)**: Starts after T008. Delivers guest cart independently; no CUSTOMER account or merge dependency.
- **US2 (P1 CUSTOMER)**: Starts after US1's shared cart service/UI exists; T020/T021 depend on US1 checkpoint T019. CUSTOMER account path reuses Cart model, API contract, provider and `/cart` page from US1.
- **US3 (P1 Merge)**: Depends on US1 + US2 complete so guest and CUSTOMER carts, ownership and auth transitions exist. It has its own pre-implementation integration/browser tests.
- **US4 (P2 Current price/status)**: Depends on merge's preserved state model so the same line state is used for GET, mutation and merge DTOs. It has separate API/browser tests.
- **US5 (P1 Add stock gate)**: T042/T043 depend on complete owner/auth/cart state. Only add/increase is gated by current sellable availability; merge and decreases/removal keep their confirmed behavior. T045/T046 integrate UI after server contract is stable.

### Dependency Graph

```text
T001
  └─ T002 ─ T003 ─┐
     T004 ─ T005 ──┼─ T007 ─ T008
     T006 ─────────┘       │
                           ├─ US1 T009/T010 → T011→T012→T013→T014→T015→(T016,T017,T018)→T019
                           ├─ US2 T020/T021 → (T022→T023, T024) → T025 → T026
                           ├─ US3 T027/T028 → T029→T030→T031
                           └─ US4 T032/T033 → (T034, T035) → T036
                                        all stories → T037/T038 → T039 → T040 → T041
                                                               └─ T042 baseline → T043 server
                                                                    ├─ T044 browser baseline (open process gap)
                                                                    └─ T045 Sheet → T046 UI → T047 final verification
```

## Parallel Opportunities

- **Foundational after T001**: T002, T004, and T006 are separate test/model files; T002 and T004 can be authored alongside the Cart schema task. T003 follows T002, T005 follows T004, then T007/T008 form the gated fixture foundation.
- **US1 after T008**: T009 real-API guest tests and T010 browser guest tests are different files; T014 client API work can proceed alongside T011/T012 backend service work once contracts are fixed. After T015, T016 page/route, T017 header link, and T018 product-detail action use separate files and can be parallelized.
- **US2 after US1**: T020 API ownership tests and T021 browser lifecycle tests can be authored in parallel. After the tests, T022 customer service and T024 client identity invalidation have separate primary files; T023 enforces role/owner routes after T022, then T025 integrates route/header policy.
- **US3 after US2**: T027 merge API race tests and T028 browser merge tests are separate files and can be authored together. T029 transactional service and T030 auth route integration touch different files, then T031 verifies both.
- **US4 after US3**: T032 API status/price tests and T033 browser presentation tests can be authored in parallel. T034 backend DTO work and T035 frontend states can be split after the contract is agreed.
- **Polish**: T037 browser matrix and T038 inventory immutability suite target separate files and can run in parallel; T039/T040 wait for both.

## Parallel Example: User Story 1

```text
After T008 fixtures are ready, author in parallel:
Task: T009 guest API integration tests in server/test/integration/cart-guest.test.ts
Task: T010 guest browser tests in server/test/browser/cart-smoke.mjs

After T015 CartProvider is complete, implement in parallel:
Task: T016 CartPage/guest route in client/src/cart/CartPage.tsx and client/src/App.tsx
Task: T017 header entry in client/src/cart/CartHeaderLink.tsx and client/src/layouts/StorefrontLayout.tsx
Task: T018 product add action in client/src/catalog/ProductDetailPage.tsx
```

## Parallel Example: User Story 3

```text
After customer ownership tests are green, author in parallel:
Task: T027 merge race/rollback tests in server/test/integration/cart-merge.test.ts
Task: T028 merge browser journey in server/test/browser/cart-smoke.mjs

After both test baselines are captured, implement the merge service, then integrate the login transition:
Task: T029 transactional merge in server/src/cart/cart-service.ts
Task: T030 login transition in server/src/routes/auth.ts and server/src/auth/session.ts
```

## Parallel Example: User Story 2

```text
After US1 checkpoint T019, author in parallel:
Task: T020 account ownership integration cases in server/test/integration/cart-ownership.test.ts
Task: T021 browser logout/expiry/account-switch cases in server/test/browser/cart-smoke.mjs

After the baselines, work in parallel on these separate files:
Task: T022 customer-scoped cart service in server/src/cart/cart-service.ts
Task: T024 identity-keyed client state in client/src/cart/CartProvider.tsx and client/src/auth/AuthProvider.tsx
```

## Parallel Example: User Story 4

```text
After US3 checkpoint T031, author in parallel:
Task: T032 current-price/status API tests in server/test/integration/cart-pricing-status.test.ts
Task: T033 browser price/status/subtotal tests in server/test/browser/cart-smoke.mjs

After test baselines, implement server DTO calculation and client rendering against the shared contract in parallel:
Task: T034 current values and eligible subtotal in server/src/cart/cart-service.ts and server/src/cart/cart-dto.ts
Task: T035 line status/price/subtotal UI in client/src/cart/CartPage.tsx and client/src/cart/CartLine.tsx
```

## Implementation Strategy

### MVP First

MVP is **User Story 1 (guest cart)** after Setup/Foundational: guarded guest token, active variant add, read/update/remove, reload persistence, `/cart`, product-detail add action, shared header link, and empty/loading/error/retry states. Stop and validate it independently before CUSTOMER persistence or merge work.

### Incremental Delivery

1. Finish T001–T008; no feature writes/tests may use an unguarded database.
2. Finish US1 T009–T019; verify guest cart with real API/browser and unchanged inventory.
3. Finish US2 T020–T026; verify durable owner-scoped cart and all role denials.
4. Finish US3 T027–T031; verify idempotency/races, login/token lifecycle and no partial merge.
5. Finish US4 T032–T036; verify current price/status/subtotal and preserved unavailable rows.
6. Finish T037–T040; run guarded browser/regression/build checks and record actual evidence.
7. T041 and Phase 9 T042–T047 are complete. The owner accepted the bounded T044 historical-baseline exception on 2026-10-27; retain the factual limitation and do not manufacture historical evidence or apply the exception to future work.

### Traceability

- **US1** → R-04, FR-001/002/004/010/011, SC-001/006, guest scenarios and AC-36.
- **US2** → R-01/R-04, FR-002/003/006/010/011, SC-002/005, ownership/auth scenarios and AC-37/AC-40.
- **US3** → R-04, FR-005/006/007/009, SC-003/005, merge scenarios and AC-36/AC-37/AC-38.
- **US4** → R-02/R-03/R-04/R-05, FR-007/008/009/011, SC-004/006, pricing/state scenarios and AC-38/AC-39.
- **US5** → R-03/R-04, owner decision 2026-10-23, FR-007/016–018, SC-010/011, AC-46/47; stock read gate only for add/increase, no reservation writes.
- **Polish** → FR-009/011/012, SC-001–SC-006 and AC-36–AC-40; no checkout/order/payment work.

## Validation Notes

- Every task line has a Markdown checkbox with sequential ID, optional `[P]`, story label only for story tasks, concrete file path(s), explicit `Depends:` and `DoD:`; completed tasks are checked and include evidence.
- All P1/P2 user stories have an independent test criterion and API/browser test tasks before implementation tasks.
- Tests must use `server/test/helpers/cart-mongo.ts` / cart browser fixtures and exact `webselling_auth_cart_*_test` with writable `rs0`; no task may use `furniture_dev` as a fixture.
- A task is complete only when its `[X]` and evidence reflect a check actually run. T041–T056 are checked. T044's missing pre-UI baseline and T049's partial pre-UI baseline remain explicitly described; the owner approved a bounded exception for those historical evidence gaps on 2026-10-27, without claiming full test-first compliance or waiving final functional/current-test requirements. T055 records that disposition. The exception does not apply to new work or any functional/current-test gap.

## Phase 11: Convergence — current implementation review — 2026-10-23

- [X] T053 [Convergence] Reconcile the strict stock-error assertion in `server/test/integration/cart-add-stock.test.ts` with the current `CART_STOCK_LIMIT` details contract in `server/src/cart/cart-errors.ts` and `specs/006-shopping-cart/contracts/cart-api.md`; DoD: guarded cart integration suite and full server suite pass with the intended `variantId` behavior documented/asserted, while preserving server-derived quantities and unchanged cart/inventory on rejection; Depends: T047, T050. **Evidence**: assertion retains all four stock quantities and checks offending `variantId`; API contract documents the identifier. Focused stock suite passes 2/2 and full server suite now passes 80/80 on guarded `_test`.
- [X] T054 [Convergence] Synchronize implementation status, evidence limitations and latest `/cart` presentation requirements in `specs/006-shopping-cart/spec.md`, `research.md`, `quickstart.md`, `tasks.md`, `contracts/cart-api.md`, `contracts/cart-ui.md`, `plan.md` and `docs/ACCEPTANCE.md`; DoD: artifacts no longer say batch save is pending or tests are still planned, and trace the bottom-of-list status/save area plus equal 44×44 shared QuantityStepper and multi-digit display; do not change business/API behavior; Depends: T051, T052. **Evidence**: spec FR-022/023 and SC-014/015, AC-50/51, research/quickstart verification summaries, task validation notes and API/UI contract statuses now describe implemented behavior; plan records the owner UI refinement; T044/T049 evidence limits remain explicit.
- [X] T055 [Convergence] Obtain and record explicit owner disposition for the T044/T049 pre-UI baseline evidence gaps in `docs/STATUS.md` and task evidence; DoD: preserve exact descriptions of missing/partial historical evidence, do not claim full test-first compliance, close the related tasks only because final functional/current-test requirements are met, and limit this exception to T044/T049 (no waiver for new work or functional gaps); do not reconstruct historical red evidence; Depends: T044, T049. **Evidence**: owner explicitly accepted the bounded historical-evidence exception on 2026-10-27; T044, T049 and T055 are checked with their evidence limitations retained.
- [X] T056 [Convergence] Verify the real browser `beforeunload` reload/close warning for dirty `/cart` drafts in `server/test/browser/cart-batch-save-smoke.mjs`; DoD: canceling a real reload prompt leaves route and drafts intact, confirming leave discards them, and the test uses isolated Chrome/API/Vite plus the cart `_test` guard. Existing synthetic `beforeunload` event dispatch is not evidence that Chrome displayed its native prompt; Depends: T052. **Evidence**: real headless Chrome CDP emitted `Page.javascriptDialogOpening` with type `beforeunload`; cancel retained `/cart` and dirty quantity; accept reloaded `/cart` with saved quantity/draft discarded; subsequent clean reload emitted no dialog. Guarded `_test` cleanup completed.
