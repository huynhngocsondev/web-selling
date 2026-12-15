# Tasks: Danh mục, sản phẩm và biến thể SKU

**Bổ sung R-02 ngày 11/12/2026:** [x] editor định dạng + ảnh xen đoạn, [x] server lưu/validate JSON và attach ảnh MongoDB, [x] giữ mô tả chữ cũ và bảng thông số, [x] test unit + tích hợp tập trung, [ ] browser ADMIN edit/save/reload + guest detail desktop/mobile, keyboard/focus/screen reader. Bằng chứng và giới hạn tại `docs/STATUS.md`, không đánh dấu hoàn tất browser nếu chưa chạy.

**Input**: `specs/003-catalog-product-variants/` (spec, plan, research, data model, API/UI contracts, quickstart)

**Tests**: Included because `plan.md` explicitly requires unit, API, transaction/concurrency and browser validation.

**Organization**: Ordered setup/foundation, then P1 user stories from `spec.md`; all tasks begin unchecked.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare existing workspaces for deep links and isolated feature verification.

- [X] T001 Add `react-router` 8.4.0 to `client/package.json` and update the root `package-lock.json` without changing unrelated dependencies.
- [X] T002 Mount `BrowserRouter` in `client/src/main.tsx` while preserving the existing React bootstrap and global styles.
- [X] T003 [P] Add a feature setup link in `README.md` pointing to `specs/003-catalog-product-variants/quickstart.md`, noting the current standalone MongoDB needs a separate replica-set test topology.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish shared persistence, authorization, readiness and error handling before public/Admin story work.

- [X] T004 Add an isolated catalog database helper in `server/test/helpers/catalog-mongo.ts`; accept only `webselling_auth_*_test`, clean only that database, and verify replica-set capability before transaction tests.
- [X] T005 Add `Category` schema/indexes in `server/src/models/Category.ts` with `parentId`, own `isActive`, internal `childCount`/`directProductCount`, timestamps, and nonnegative counter validation.
- [X] T006 Add `Product` schema/indexes in `server/src/models/Product.ts` with unique `productCode`/`slug`, leaf `categoryId`, name/description, ordered `{url, altText}` references and `ACTIVE|DISCONTINUED` status.
- [X] T007 Add `Variant` schema/indexes in `server/src/models/Variant.ts` with globally unique SKU, product reference, string attributes, nonnegative BSON int64 VND price (zero allowed), and `isActive`; include no inventory fields.
- [X] T008 Add catalog index/topology initialization in `server/src/catalog/readiness.ts`; fail catalog writes closed until unique indexes are ready and the connection supports multi-document transactions.
- [X] T009 Add shared catalog request validation and safe error mapping in `server/src/catalog/errors.ts` and `server/src/app.ts`, preserving existing auth error behavior and returning contract error DTOs.
- [X] T010 Mount catalog router modules alongside existing endpoints in `server/src/routes/index.ts` without changing auth/health routes.
- [X] T011 Add unit tests in `server/test/unit/catalog-validation.test.ts` for category depth/leaf/cycle guards, field validation, money parsing/serialization and safe errors.

**Checkpoint**: Catalog models/indexes are ready, internal guard fields stay private, ADMIN authorization can reuse current auth middleware, and unsupported transaction topology cannot accept mutations.

---

## Phase 3: User Story 1 — Khách duyệt danh mục và xem sản phẩm (Priority: P1, MVP)

**Goal**: Public category, product list and detail behavior, including search/filter/sort/page and exact variant prices.

**Independent Test**: Seed eligible and discontinued products across a two-level tree; verify category selection, search by name/productCode/SKU, 12-item pages, hidden ancestor paths, direct unavailable detail, disabled inactive variants, and exact price-from behavior. Verify public DTOs contain no stock data.

### Tests for User Story 1

- [X] T012 [P] [US1] Add public catalog service/API integration cases in `server/test/integration/catalog-public.test.ts` for effective category visibility, discontinued list/detail behavior, parent/child filtering, name/productCode/SKU search, sorting, pagination and inactive variants.
- [X] T013 [P] [US1] Add price derivation and catalog DTO unit tests in `server/test/unit/catalog-display.test.ts` for int64 decimal strings, zero, null when no variants, inactive-variant inclusion and minimum-price sorting.

### Implementation for User Story 1

- [X] T014 [US1] Implement category-path and leaf traversal helpers in `server/src/catalog/category-tree.ts`, enforcing at most two levels and deriving effective visibility without mutating stored status.
- [X] T015 [US1] Implement public display DTO, search, category filtering, minimum-price derivation and deterministic pagination in `server/src/catalog/catalog-service.ts`.
- [X] T016 [US1] Add public category/list/detail endpoints in `server/src/routes/catalog.ts` matching `contracts/catalog-api.md`; omit discontinued products from lists, return unavailable direct details only on active category paths, and never return inventory data.
- [X] T017 [US1] Add typed public catalog requests/DTO validation to `client/src/api.ts` while preserving the existing CSRF/auth API behavior.
- [X] T018 [P] [US1] Build the shared storefront shell, loading/error/empty and image-fallback components in `client/src/catalog/CatalogLayout.tsx` and `client/src/catalog/CatalogStates.tsx` using existing tokens and shared UI primitives.
- [X] T019 [US1] Build category navigation, search, sort, page controls and image-led 12-product listing in `client/src/catalog/CustomerCatalogPage.tsx` with accessible Vietnamese labels and no status filter or stock/cart affordance.
- [X] T020 [US1] Build direct product detail, ordered image gallery, alt/fallback and active/inactive variant price selection in `client/src/catalog/ProductDetailPage.tsx`; show “Từ …” where applicable and no purchase action.
- [X] T021 [US1] Add public `/products` and `/products/:slug` routes in `client/src/App.tsx` while preserving existing auth routes/provider and direct-link behavior.

**Checkpoint**: US1 works independently against public API behavior; run its tests and verify desktop/mobile layout before proceeding.

---

## Phase 4: User Story 2 — ADMIN quản lý danh mục và sản phẩm (Priority: P1)

**Goal**: ADMIN-only category tree and product management with transaction-safe leaf invariants, status inheritance and image references.

**Independent Test**: As ADMIN, create/reparent/deactivate categories, create/move/edit products and image references. Verify invalid depth/cycle/parent-with-products is rejected atomically, public visibility follows ancestor state, and STAFF/CUSTOMER writes receive 403.

### Tests for User Story 2

- [X] T022 [P] [US2] Add transaction and concurrent category invariant integration tests in `server/test/integration/catalog-categories.test.ts` for child-vs-product races, reparent/depth/cycle, counter reconciliation and full rollback; require a verified replica set.
- [X] T023 [P] [US2] Add product CRUD, unique productCode/slug, leaf assignment and ADMIN/STAFF/CUSTOMER role-matrix API tests in `server/test/integration/catalog-products.test.ts`.

### Implementation for User Story 2

- [X] T024 [US2] Implement session-bound category create/update/reparent/toggle transactions and counter guards in `server/src/catalog/catalog-service.ts`; reject child creation under direct products and never cascade status changes.
- [X] T025 [US2] Implement transactional product create/update/move and source/target counter maintenance in `server/src/catalog/catalog-service.ts`; map duplicate indexes and stale leaf conflicts to safe 409 errors.
- [X] T026 [US2] Add active-ADMIN category endpoints in `server/src/routes/admin-catalog.ts` for full hidden tree reads and create/update/reparent/status mutations; apply CSRF to writes.
- [X] T027 [US2] Add active-ADMIN product list/detail/create/update endpoints in `server/src/routes/admin-catalog.ts` with category/status filters and 12-item pagination.
- [X] T028 [US2] Build ADMIN category tree management in `client/src/catalog/admin/CategoryManagementPage.tsx` with keyboard operation, depth/parent guards, own-status messaging, and conflict refresh/retry.
- [X] T029 [US2] Build ADMIN product list/editor and image add/reorder/remove controls in `client/src/catalog/admin/ProductManagementPage.tsx` and `client/src/catalog/admin/ProductEditorPage.tsx`; image file upload is covered by the 2026-11-06 follow-up.
- [X] T030 [US2] Add role-aware ADMIN routes and navigation in `client/src/App.tsx`; retain backend authorization as authority and show Vietnamese forbidden/error states.

**Checkpoint**: US2 preserves category/product invariants under concurrency and rejects every non-ADMIN write at the backend.

---

## Phase 5: User Story 3 — ADMIN quản lý biến thể và SKU (Priority: P1)

**Goal**: ADMIN manages product variants with global SKU uniqueness, attributes, price and active status; customers see exact prices and disabled inactive choices.

**Independent Test**: Create and update variants, race duplicate SKUs, reject negative prices, accept zero, and verify selected variant prices plus disabled inactive variants in public detail.

### Tests for User Story 3

- [X] T031 [P] [US3] Add SKU uniqueness race, price boundary and variant authorization API tests in `server/test/integration/catalog-variants.test.ts`; verify duplicate requests never create multiple variants.

### Implementation for User Story 3

- [X] T032 [US3] Implement variant create/update and safe DTO conversion in `server/src/catalog/catalog-service.ts`, relying on the global unique SKU index and never mutating inventory.
- [X] T033 [US3] Add ADMIN variant create/update endpoints in `server/src/routes/admin-catalog.ts` with CSRF, price string validation, zero acceptance and duplicate-SKU 409 mapping.
- [X] T034 [US3] Build the variant editor in `client/src/catalog/admin/VariantEditor.tsx` for SKU, material/color/size attributes, nonnegative VND price and active state, with field-associated errors and no stock controls.
- [X] T035 [US3] Integrate variant editing into `client/src/catalog/admin/ProductEditorPage.tsx` and refresh public detail data after successful mutations.

**Checkpoint**: US3 preserves global SKU uniqueness and price/status-by-variant behavior without exposing inventory.

---

## Phase 6: Polish & Cross-Cutting Verification

**Purpose**: Validate the integrated feature against requirements, accessibility and existing behavior.

- [X] T036 [P] Add Chrome CDP customer browse/detail smoke in `server/test/browser/catalog-flow-smoke.mjs` for list/search/category/page/variant selection and desktop/mobile overflow.
- [X] T037 [P] Add ADMIN catalog management browser smoke in `server/test/browser/admin-catalog-smoke.mjs` for category/product/variant/image workflows, forbidden role UI and keyboard/focus behavior.
- [X] T038 Run catalog integration tests on a verified isolated replica set and record topology/result in `docs/STATUS.md`; do not treat standalone MongoDB or mocks as transaction evidence.
- [X] T039 Run `npm test`, `npm run typecheck`, `npm run build`, `npm audit` and browser smokes; fix feature regressions and record real results in `docs/STATUS.md`.
- [X] T040 Reconcile `docs/STATUS.md` and feature documentation with the delivered scope, unresolved limits, D-01–D-04 and actual verification results.

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup (Phase 1) precedes Foundational (Phase 2); foundational models, authorization, readiness and errors block all user stories.
- US1 is the MVP increment and depends on foundational work.
- US2 depends on the shared models/tree helpers; its category/product transactions provide valid ADMIN-managed data for US3.
- US3 depends on the shared Product/Variant models and Admin product editor from US2.
- Polish depends on all three stories.

### Parallel Opportunities

- T001 and T003 are independent; T002 follows T001.
- T005–T007 target separate model files and can proceed in parallel after T004's test contract is established; T008–T010 follow model/error boundaries.
- Within US1, T012/T013 and T018 may proceed independently; service/API tasks precede connected UI tasks.
- Within US2, T022/T023 are separate test files; category/product service tasks touch one service and must be sequential; category/product UI files can proceed separately after API contract stabilizes.
- US3 test and variant API work can proceed after model/index foundation; product editor integration follows US2 editor work.
- Browser scripts T036/T037 are separate files; final verification T038–T040 is sequential.

## Independent Test Criteria & MVP

- **US1**: Public catalog returns only eligible products, supports the confirmed search/filter/sort/page rules, accurate string prices, disabled inactive variants and zero stock data.
- **US2**: ADMIN alone mutates categories/products; tree/leaf/category visibility invariants survive transaction races and rollback; image-reference removal leaves source files intact.
- **US3**: SKU is globally unique even for concurrent requests; price zero is valid, negative price invalid, variant state/price is independent.
- **MVP**: US1 customer browse/detail after foundational work. Continue US2 and US3 to deliver the complete requested feature.

## Implementation Strategy

Implement setup/foundation first, then deliver US1, US2 and US3 in order with each story's tests. Use only an isolated `_test` database. Preserve current MongoDB service/data; transaction verification waits for an isolated replica-set test topology. Do not implement cart, checkout, payment, stock, reservation, receipt or issue.

## Phase 7: Convergence Follow-up

- [X] T054 (owner decision 2026-11-06) Replace product-image URL entry with validated local file upload, ADMIN-only upload, public serving after product attachment, orphan cleanup and storefront/cart/checkout URL resolution.

## Owner extension — product and SKU images (2026-11-19)

- [X] T084 Keep product images as card/list/default-detail gallery; support optional validated image reference on variants and expose it in Admin/public detail DTOs.
- [X] T085 Add ADMIN SKU image upload/change/clear UI using existing protected asset endpoints; preserve fallback to product image gallery when a selected SKU has no image.
- [X] T086 Protect SKU-attached image assets from orphan deletion/cleanup; add API integration coverage for upload, public detail, clear-reference and retained asset behavior.
- [ ] T087 Verify variant selection changes gallery and product image fallback in authenticated desktop/mobile browser; browser visual/accessibility check remains outstanding.

- [X] T041 Expose public catalog and ADMIN category/product entry links on the existing account screen in `client/src/App.tsx` per the account-screen navigation contract (partial).

## Storefront grouped variant picker — 30/11/2026

- [X] T088 Replace the flat SKU radio list on `/products/:slug` with grouped attribute selection using real catalog attributes only: `client/src/catalog/variant-selection.ts` (grouping, toggle, completeness, resolution) and `client/src/catalog/VariantSelector.tsx` (fieldset/radio, thumbnails, `Check`, reason labels), rewired in `client/src/catalog/ProductDetailPage.tsx`. No default SKU before a complete choice; inactive-only values disabled; out-of-stock selectable but blocked from add; variant-image gallery with preserved product index; shared toast + inline guard through the existing `cart.addItem`. Registered `client/test/variant-selection.test.ts` in `client/package.json`. Follow-ups same day: removed the duplicate “PHIÊN BẢN ĐÃ CHỌN” section and `formatSelectedVariantLabel`, moved exact `priceVnd` into the top price area, and kept only a compact SKU/availability line below the picker; then removed the reset button and changed every group to independent click-toggle without pruning, hiding or reordering options.
- **Evidence:** client test 90/90, root typecheck/build and `diff --check` PASS; CDP mock-browser fixture at 1280/768/360px covered loading/reload, unselected state, all options visible with unchanged order, select/deselect per group, deselect color while keeping material and vice versa, OOS complete selection (`MOCK-OOS-L`/120.000 ₫/“Hết hàng”) blocked without a cart request, valid `PUT /api/cart/items/...` with selected `variantId` and stepped quantity, base variant toggle, gallery switching/preservation, hover/selected/focus-visible/ArrowRight, reduced motion, no alert, no overflow and no console errors. Final layout check confirmed 0 old-card text occurrences, 0 reset buttons, main price 150.000 ₫/`MOCK-PVC` reverting to “Từ 90.000 ₫” with no SKU when color or material is deselected. See `docs/STATUS.md`. T087 remains open because this check used a guest mock fixture, not an authenticated browser with real SKU-image data.
