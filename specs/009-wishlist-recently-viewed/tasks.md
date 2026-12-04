---
description: "Tasks for CUSTOMER Wishlist and guest/account Recently Viewed"
---

# Tasks: Wishlist và Sản phẩm đã xem

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`.

**Tests**: Owner explicitly requested test coverage for merge failures, account switching, lost acknowledgements, expiration, deduplication and recent ordering. Write guarded `_test`/client tests before feature behavior where possible.

**Organization**: Tasks are dependency-ordered and grouped by the three user stories in `spec.md`. Do not implement until the owner approves `plan.md`.

## Phase 1: Setup (Shared Test Infrastructure)

**Purpose**: Prepare isolated CUSTOMER/product fixtures for the feature tests.

- [X] T001 [P] Add guarded CUSTOMER/product fixture helpers in `server/test/helpers/customer-products-fixtures.ts` for two independent CUSTOMER sessions, public/hidden/discontinued products, and cleanup scoped to the fixture IDs; reuse existing `_test` auth/catalog helpers and never target `furniture_dev`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Define the recent-history policy and persistence/index readiness required by Wishlist and both recent-history sources.

- [X] T002 [P] Add recent-history policy unit tests in `server/test/unit/recently-viewed-policy.test.ts` for product deduplication, newest timestamp wins, exact 30-day inclusive boundary, one-unit-old expiration, 20-item cap/oldest eviction, stable timestamp ties, and account-bound pending snapshots.
- [X] T003 Implement pure normalization/merge/prune/cap helpers in `server/src/customer-products/recently-viewed-policy.ts` to satisfy T002; keep browser timestamp validation separate from account ownership and never use these times for price/stock/payment decisions.
- [X] T004 [P] Add guarded model/index/readiness tests in `server/test/integration/customer-products-readiness.test.ts` for unique CUSTOMER/product Wishlist entries, one account-history record per CUSTOMER, globally unique `syncAttemptId` with immutable CUSTOMER owner binding, writable `rs0` requirement and fail-closed missing-index behavior; build fixtures with T001.
- [X] T005 Add `WishlistItem`, `CustomerRecentlyViewed` and `RecentlyViewedMergeAttempt` models in `server/src/models/WishlistItem.ts`, `server/src/models/CustomerRecentlyViewed.ts`, and `server/src/models/RecentlyViewedMergeAttempt.ts`; enforce the unique indexes and required validations from `data-model.md`, register them in `server/src/customer-products/readiness.ts`, call readiness before feature writes, and make T004 pass.

**Checkpoint**: User-story APIs must use the guarded collections and have owner-scoped unique identities before they are enabled.

---

## Phase 3: User Story 1 — CUSTOMER manages Wishlist (Priority: P1, MVP)

**Goal**: CUSTOMER can save/unsave public products from catalog cards and detail, then view an account-owned Wishlist; guests are guided to login.

**Independent Test**: Add a product from both entry points, reload the Wishlist page, confirm one row, remove it, and verify another CUSTOMER cannot read or mutate it.

### Tests for User Story 1 (write before behavior)

- [X] T006 [P] [US1] Add guarded integration tests in `server/test/integration/customer-wishlist.test.ts` for add from list/detail API context, idempotent duplicate add, remove/re-add, empty/page response, Wishlist persistence beyond 30 days, current public visibility and no-purchase presentation for discontinued items, guest/STAFF/ADMIN denial, account isolation, and no cart/order/reservation/stock writes; use T001/T005 fixture/schema support.

### Implementation for User Story 1

- [X] T007 [US1] Implement owner-scoped Wishlist list/add/remove operations in `server/src/customer-products/wishlist-service.ts`; derive CUSTOMER identity from the authenticated principal, use the unique `(customerId, productId)` identity for idempotency, and resolve returned cards from current catalog state; pass T006 tests.
- [X] T008 [US1] Add CUSTOMER-only list/membership/add/remove handlers (`GET /api/customer/wishlist`, `GET /api/customer/wishlist/status`, `PUT`/`DELETE /api/customer/wishlist/:productId`) in `server/src/routes/customer-wishlist.ts`; batch membership is limited to 50 requested IDs and returns no other account/catalog data; apply session/role/CSRF/readiness checks and register the router in `server/src/routes/index.ts`; delegate behavior to T007.
- [X] T009 [P] [US1] Add validated Wishlist DTOs and `get/status/add/remove` client helpers in `client/src/api.ts`; extend `client/test/api-response.test.ts` for valid/malformed Wishlist responses; validate product identity/current status and preserve the existing API error envelope; implement against T008 contract.
- [X] T010 [US1] Create accessible `FavoriteButton` in `client/src/catalog/FavoriteButton.tsx` and integrate it in `client/src/catalog/ProductCard.tsx` and `client/src/catalog/ProductDetailPage.tsx`; card action is a single heart overlay at the image corner with no text row, detail action remains labeled, all states are accessible, STAFF/ADMIN are hidden, and guests open the shared `LoginRequiredDialog` first then get safe login return only after confirming; depend on T009.
- [X] T011 [US1] Build `client/src/pages/WishlistPage.tsx`, register CUSTOMER-protected `/wishlist` in `client/src/App.tsx`, and provide CUSTOMER collection navigation/preview from `/account` plus a guest Recently Viewed entry in Storefront navigation; implement loading, empty, unavailable-product and retry states with product cards; depend on T008–T010.
- [X] T012 [US1] Add isolated browser/API coverage in `server/test/browser/wishlist-recently-viewed-smoke.mjs` for card/detail add, guest login prompt before navigation, owner reload, remove, empty state, direct route, heart-only card presentation and responsive/keyboard controls; depends on T011. New prompt assertions (dialog opens, path unchanged until confirmation, 360px) passed; later Recently Viewed merge assertions remain blocked by a stale TEST_ONLY fixture expectation unrelated to this task.

**Checkpoint**: Wishlist CRUD is independently usable and account-isolated; it does not change cart, stock or checkout.

---

## Phase 4: User Story 2 — Guest/CUSTOMER Recently Viewed (Priority: P1)

**Goal**: Opening a product detail updates a unique newest-first history in the correct guest-browser or CUSTOMER-account scope, with 20-item/30-day retention and clear-history controls.

**Independent Test**: Open A, B, A; verify A is first once, persist/reload in the right scope, test exact 30-day retention, expiration just beyond the boundary, cap eviction and clear-history isolation.

### Tests for User Story 2 (write before behavior)

- [X] T013 [P] [US2] Add client tests in `client/test/recently-viewed-storage.test.ts` for guest list write/read, duplicate revisit, newest-first ordering, exact 30-day inclusive expiry, >30-day prune, max-20 eviction, clear-history, separation of active guest entries from pending sync snapshots and preservation of post-snapshot views.
- [X] T014 [P] [US2] Add guarded integration tests in `server/test/integration/customer-recently-viewed.test.ts` for CUSTOMER detail-view recording, newest-first/dedup, 20/30 boundaries, clear/remove, current catalog visibility, unauthorized roles, cross-CUSTOMER isolation and unchanged order/cart/stock ledgers; use T001/T004/T005.

### Implementation for User Story 2

- [X] T015 [US2] Implement CUSTOMER recent-history record/list/remove/clear operations in `server/src/customer-products/recently-viewed-service.ts`; use server time for account views, deduplicate per product, prune entries older than 30 days inclusive, cap at 20 and update by version/CAS; pass T014.
- [X] T016 [US2] Add authenticated CUSTOMER history handlers in `server/src/routes/customer-recently-viewed.ts` for list, successful-detail view, remove-one and clear-all; derive owner from session, require CSRF for writes and return only current catalog presentation; delegate to T015.
- [X] T017 [US2] Implement guest browser storage policy in `client/src/recently-viewed/guest-history.ts` and record a view only after successful detail load in `client/src/catalog/ProductDetailPage.tsx`; keep guest data separate from account cache/auth/address/cart storage and preserve it if browser storage is unavailable or errors.
- [X] T018 [US2] Build `client/src/pages/RecentlyViewedPage.tsx`, register `/recently-viewed` for guest/CUSTOMER in `client/src/App.tsx`, connect CUSTOMER reads/writes and guest local history, and add Storefront navigation in `client/src/layouts/StorefrontLayout.tsx` with empty, expiration, unavailable and clear-history states; STAFF/ADMIN do not receive customer history. Owner decision 2026-11-30 supersedes only the Storefront navigation part: guest link in header/mobile menu was removed as visually redundant; page/route and storage/merge behaviour are unchanged (FR-019). Rechecked client typecheck, tests 81/81, build and browser guest `/products`/`360px` with no `/recently-viewed` link and direct route still working; not committed/pushed by owner request.

**Checkpoint**: Guest browsing remains local; CUSTOMER history is account-owned; both lists are unique, newest-first, capped at 20, and expire each item strictly after 30 days.

---

## Phase 5: User Story 2 — Account-bound login merge and recovery (Priority: P1)

**Goal**: A guest snapshot syncs to only the CUSTOMER account that started it; retries after failure/reload/server-commit response loss are safe, and completion clears only that snapshot.

**Independent Test**: CUSTOMER A starts a sync that fails; B logs in on the same browser and cannot see/send A's pending snapshot; A returns and retries the same attempt. Separately simulate server commit followed by lost response, reload and replay; verify no duplicate, one success receipt, only the acknowledged snapshot is deleted and newer views remain.

### Tests for account-bound merge (write before behavior)

- [X] T019 [P] [US2] Add guarded merge integration tests in `server/test/integration/recent-history-merge.test.ts` for A→failure after owner-binding→B login→A retry, durable target binding after failure, B direct reuse rejection, changed-payload rejection, server success acknowledgement echoing server-derived attempt/target identity, server-commit/lost-response replay with the same `syncAttemptId`, merge dedup/latest timestamp, expiry/cap reapplication, and account history unchanged on failed merge transaction; depends on T016 for the test server/API harness.
- [X] T020 [P] [US2] Add client/AuthProvider tests in `client/test/recent-history-sync.test.ts` for persisted pending snapshot across reload, target-account filtering, retry-old-before-new snapshot, fresh active guest entries becoming a distinct new attempt only after old acknowledgement, response with wrong attempt ID, wrong server-echoed target CUSTOMER, response after logout/account switch (including switching back to same account), clear-only-matching-acknowledged-snapshot, preservation of post-snapshot views, logout cache clearing and no account A history in guest/B views.

### Implementation for account-bound merge

- [X] T021 [US2] Implement merge lifecycle in `server/src/customer-products/recent-history-merge-service.ts`: derive target CUSTOMER from session, require captured target assertion to match, validate snapshot and compute canonical fingerprint server-side, durably create globally unique `PENDING` owner binding before merge, then atomically merge/dedupe/prune/cap account history and mark the attempt `COMPLETED`. On merge failure leave the owner binding `PENDING`; same account/ID/fingerprint retry is idempotent, changed payload or owner is rejected; pass T019.
- [X] T022 [US2] Add `POST /api/customer/recently-viewed/merge` in `server/src/routes/customer-recently-viewed.ts` with CUSTOMER auth/CSRF, stable syncAttemptId, captured targetCustomerId assertion, status/result envelope echoing server-derived syncAttemptId and targetCustomerId, and errors that distinguish retryable failure from committed success; server derives owner from session and rejects mismatched assertion, never trusts client owner/fingerprint; delegate to T021.
- [X] T023 [US2] Add browser snapshot state in `client/src/recently-viewed/guest-history.ts` with `{syncAttemptId, targetCustomerId, immutable entries}` separate from active guest entries; preserve it across reload and never render/submit it under another account; include unit coverage from T013.
- [X] T024 [US2] Integrate merge lifecycle in `client/src/auth/AuthProvider.tsx` and `client/src/api.ts`: start/retry the pending snapshot only for its target CUSTOMER; retain it on failure/timeout; accept cleanup only when echoed response syncAttemptId and server-derived targetCustomerId plus captured in-memory login generation still match; invalidate generation on logout/account change/session invalidation; after matching old-attempt success, if the same account generation remains active, create and send a separate new attempt for remaining eligible active guest entries; keep post-snapshot views and clear account-only history on logout/account switch; depends on T021–T023 and makes T019/T020 pass.

**Checkpoint**: A pending merge is not guest-visible or transferable to B; only A can resume it. Lost response after commit is recovered with the same sync attempt and payload.

---

## Phase 6: User Story 3 — Current product availability (Priority: P2)

**Goal**: Wishlist and history cards reflect current public catalog visibility and never imply a hidden/discontinued item can be purchased.

**Independent Test**: Save/view an active product, change it to discontinued or hide its category, then reload both lists; confirm catalog visibility rules hold and no purchase action is shown for unavailable products.

### Tests for User Story 3 (write before behavior)

- [X] T025 [P] [US3] Add guarded catalog/history integration tests in `server/test/integration/saved-product-visibility.test.ts` for ACTIVE, DISCONTINUED, inactive-category/hidden and deleted products in Wishlist/recent projections; verify hidden data is not exposed and unavailable products never add to cart through a saved-list control.

### Implementation for User Story 3

- [X] T026 [US3] Add current catalog projection helpers in `server/src/customer-products/product-list-projection.ts` and unavailable card states in `client/src/pages/WishlistPage.tsx` / `client/src/pages/RecentlyViewedPage.tsx`; preserve public visibility policy, allow remove/clear, and provide no purchase control for discontinued/unavailable products; make T025 pass.

**Checkpoint**: Saved references do not override catalog visibility, businessStatus, variant state or current cart/checkout validation.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Verify navigation, roles, accessibility, regression and documentation.

- [X] T027 [P] Add browser coverage in `server/test/browser/wishlist-recently-viewed-smoke.mjs` for account sidebar/previews, CUSTOMER order list/detail hierarchy and retained customer fields, order-style return links, heart/X placement and action, direct/reload routes, login safe-return, guest/customer paths, A/B account switch, merge retry/lost response, 1280/768/360 layouts, keyboard/focus and empty/error states; run through `npm run test:browser:customer-products --workspace server` with the Storefront preview and isolated Chrome CDP session available.
- [X] T028 Update `docs/WEBSITE_BLUEPRINT.md`, `docs/UI_GUIDELINES.md` only if presentation guidance changes, and `docs/STATUS.md` with completed tasks, checks, unresolved issues and the next step; do not mark provider/simulator evidence as real.
- [X] T029 From the repository root set both `MONGODB_TEST_URI` and `AUTH_TEST_DATABASE` to the same explicit loopback writable `rs0` disposable database whose name ends in `_test`, then run `npm test`, `npm run typecheck`, `npm run build` and `git diff --check`; record exact pass/fail/skip and known bundle/fixture warnings in `docs/STATUS.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup (Phase 1) precedes foundational policy/model work.
- Foundational policy and persistence (Phase 2) block all user stories.
- Wishlist US1 and Recently Viewed US2 can proceed independently after foundations; both use shared catalog cards/navigation, so those files must be coordinated.
- Account merge/recovery is part of US2 and depends on local-history policy plus account history service.
- Availability US3 consumes the public catalog projection and is independent of sync persistence once the list pages exist.
- Polish/regression follows all desired stories.

### User Story Dependencies

- US1 (P1): after Phase 2; independent Wishlist MVP.
- US2 (P1): after Phase 2; account merge subsection follows guest and account history list operations.
- US3 (P2): after the Wishlist/Recently Viewed page projections exist.

### Parallel Opportunities

- T002 policy tests and T001 fixture scaffolding can be prepared independently.
- T006–T008 server Wishlist coverage/service/API can be developed separately from T009–T012 client/UI/browser work after the contract is agreed.
- T013 guest-history client policy tests and T014 account-history server integration tests are independent before their matching implementations.
- T019 merge server tests and T020 AuthProvider/client state tests can be prepared in parallel; the server and client implementations join at the stable merge contract.
- T025 visibility tests can proceed while US2 merge handling is built, after the page projection exists.

### Parallel Execution Examples

```text
After T005:
  T006 Wishlist API integration test
  T009 Wishlist client DTO/API test coverage

After T005:
  T013 guest-history storage unit tests
  T014 CUSTOMER history API integration tests

After T016:
  T019 account-bound merge/replay integration tests
  T020 pending snapshot/AuthProvider client tests
```

## Implementation Strategy

1. Complete guarded fixture/policy/model foundations.
2. Deliver Wishlist as the first independently testable increment.
3. Deliver guest and account Recently Viewed lists with the exact 20/30-day rule.
4. Add account-bound merge attempts and retry/lost-response semantics; test A→failure→B→A and post-snapshot new views.
5. Add current catalog availability states and run cross-route regression.

**Approval gate**: This plan and task list are for owner review. Do not implement until plan approval.
