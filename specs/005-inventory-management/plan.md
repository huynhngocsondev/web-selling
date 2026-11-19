# Implementation Plan: Quản lý kho theo SKU

**Branch**: `005-inventory-management` | **Date**: 2026-10-20 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/005-inventory-management/spec.md`

## Summary

Add a single-warehouse, per-SKU inventory workflow: balance lookup, physical opening counts, draft/post receipts and issues, Admin-only adjustments/reversals, and immutable movement history. Posting is an atomic MongoDB transaction across voucher state, SKU balances and per-line movements. Admin uses `/admin/inventory`; Staff uses a separate limited `/staff/inventory` workspace while normal Staff login remains `/account`. The feature creates no order, checkout or reservation lifecycle and leaves D-01–D-04 unchanged.

## Technical Context

**Language/Version**: TypeScript 6.0.2; React 19.3; Node.js 24.x (runtime recorded as 24.14.1).

**Primary Dependencies**: Express 5.3; Mongoose 9.11.2; MongoDB Node.js driver 7.7.0; React Router 8.4.0; Tailwind CSS 4.3.3; `radix-ui` 1.8.1; Lucide React 1.57.0. All are already locked; no dependency is added.

**Storage**: MongoDB Server 8.3.11 on the existing replica set `rs0`. Quantities use BSON int64/Mongoose BigInt and decimal-string JSON DTOs. Balance is stored separately from catalog Variant; public catalog DTOs remain stock-free.

**Testing**: Existing Node built-in test runner, MongoDB integration helpers and Chrome CDP browser-smoke patterns. Inventory guard unit tests use controlled stubs and spies to prove invalid database/topology configurations are rejected before seed/write/drop/cleanup; these simulated cases never touch MongoDB. Real inventory integration tests use `server/test/helpers/inventory-mongo.ts` to require the exact isolated `AUTH_TEST_DATABASE` matching `webselling_auth_inventory_*_test`, then verify the connected server reports `hello.setName=rs0` and a writable primary before any seed or cleanup. Never seed/drop `furniture_dev`; browser fixtures reuse this helper.

**Target Platform**: Existing React/Vite SPA and Express API; direct URL/reload; desktop 1280×800, mobile 360×800 and intermediate 768/900 widths.

**Project Type**: npm workspaces web application — `client/` React/Vite and `server/` Express/Mongoose.

**Performance Goals**: No numeric SLA is approved. Balance/voucher/history searches are paginated and filtered server-side. Each transaction is bounded to one voucher and its lines; do not scan the entire movement ledger to compute routine current balances.

**Constraints**: One warehouse. Preserve `0 <= reserved <= onHand`; derive `available = onHand - reserved`. All balance-affecting operations are transactional/idempotent. STAFF cannot access `/admin`. Checkout reservation creation/release and order workflows are out of scope. No supplier, purchase-order, cost, barcode, transfer, low-stock threshold or multi-warehouse feature. Preserve D-01–D-04.

**Scale/Scope**: Balance for each current/new catalog variant; ADMIN and STAFF warehouse surfaces; receipt, issue, opening-count, adjustment/reversal and movement-history screens. No order or payment screens.

## Constitution Check

*Gate before Phase 0: PASS. Re-checked after Phase 1 design: PASS.*

| Principle | Application in feature 005 | Result |
|---|---|---|
| I. Nguồn yêu cầu và minh bạch quyết định | Trace the baseline to R-01/R-02/R-03 and owner decisions Q1–Q3/Q1a; label schema/index/transaction implementation as technical design. Keep future order/hold details out of scope. | PASS |
| II. Backend là nguồn thẩm quyền | API checks active session, role and draft ownership; route/menu visibility is not authorization. | PASS |
| III. Nhất quán kho và thanh toán | Per-SKU balance and transaction invariants prevent negative/overcommitted stock and duplicate movements; checkout holds remain future work. | PASS |
| IV. Triển khai theo tính năng có truy vết | Feature maps to R-01/R-02/R-03 on branch/spec 005; it adds no order, payment or multi-warehouse workflow. | PASS |
| V. Kiểm chứng và báo cáo trung thực | The plan defines isolated `_test` MongoDB tests, role, race, rollback and browser scenarios; this planning step has not run application tests. | PASS |

No constitution violation, new package dependency or extra project layer requires Complexity Tracking.

## Design Decisions and Implementation Approach

### Roles, routes and Staff navigation

| Role | Route/surface | Permissions |
|---|---|---|
| ADMIN | `/admin/inventory/**` in existing AdminLayout | View all balances/vouchers/history; create, edit, post and cancel any draft; post opening-count and adjustment/reversal vouchers. |
| STAFF | `/staff/inventory/**` in a scoped StaffInventoryLayout, never AdminLayout | View balances/history; create/edit/post ordinary receipts/issues; cancel drafts they created. Cannot post opening counts or adjustments/reversals. |
| CUSTOMER / guest | No inventory surface/API | Guest follows login/safe return; CUSTOMER is denied Staff/Admin inventory. |

Staff's ordinary login default remains `/account`. Add a STAFF-only “Quản lý kho” entry from the account area; StaffInventoryLayout links back to `/account`. `/staff/inventory/**` is an allowed `returnTo` only for STAFF. ADMIN visiting a Staff route is replaced to `/admin/inventory`; CUSTOMER receives forbidden/allowed-landing behavior. Update `safeReturnTo.ts` and its unit tests without changing the normal role defaults. No per-user grant model is added; work assignment remains outside the application as owner-confirmed.

Backend routes are separate: Admin inventory routes require `requireAuth` + `requireRole('ADMIN')`; Staff routes require `requireAuth` + `requireRole('STAFF')`. Staff draft reads/edits/posts/cancels verify `createdBy`; an object ID alone never grants access. Every mutation requires the existing CSRF check. Staff can see balances and posted movements across SKUs, but only their own drafts; ADMIN can see/manage all drafts.

In `App.tsx`, register the guarded `/staff/inventory` branch as a sibling of the Storefront routes, not beneath `RequireStorefront` or its wildcard not-found route. This prevents the Storefront catch-all from swallowing the Staff workspace and preserves ADMIN/Storefront isolation.

### Balance initialization and opening stock

- Add one `InventoryBalance` per variant with int64 `onHand`, `reserved` and `openingStatus`. `available` is derived and not stored as a second editable total.
- Existing variants are backfilled idempotently to internal zero balance with `openingStatus=OPENING_PENDING`; the API/UI must present “Chưa ghi nhận tồn đầu kỳ”, not show those zeros as known physical stock. New variants also start pending.
- Post one physical-count opening voucher per SKU before ordinary receipt/issue vouchers. It records the count (zero is valid), source/note, actor and time; posting sets `onHand` to the count, `reserved=0`, and state to `OPENING_RECORDED`.
- An opening post is rejected if that SKU already has an opening movement or any other posted inventory movement. A unique partial movement index plus a transaction state check protects against both duplicate requests and concurrent opening/receipt attempts. Opening cannot overwrite prior activity; ADMIN must use an adjustment after movement has begun.
- Catalog variant creation creates its pending balance in the same transaction. This prevents a Variant without an inventory record while keeping the existing public catalog DTO unchanged.

### Voucher lifecycle and balance effects

Receipts, issues and adjustments use `DRAFT → POSTED` or `DRAFT → CANCELLED`. Draft creation/edit/cancellation has no stock effect. Only POSTED changes a balance. Posted voucher and movement records are immutable; a mistake is represented by a new Admin adjustment/reversal with an actor, timestamp, reason and source voucher/line reference.

| Posting operation | Effect on balance | State/permission guard |
|---|---|---|
| Opening count | Set baseline `onHand` to physical count; initialize `reserved=0`; write one opening movement | ADMIN only; SKU is pending and has no prior posted movement. |
| Ordinary receipt | `onHand += quantity`; `reserved` unchanged | ADMIN or Staff owner of draft; opening recorded; positive quantity. |
| Independent issue | `onHand -= quantity`; `reserved` unchanged | ADMIN or Staff owner of draft; `available >= quantity`. |
| Positive adjustment | `onHand += quantity` | ADMIN only; reason required; movement linked to correction/source when applicable. |
| Negative adjustment/reversal | `onHand -= quantity` | ADMIN only; current `available` must cover the delta; otherwise reject with no changes. |

An independent issue cannot consume any reserved amount. Future order fulfillment is not implemented. When a later order feature creates a hold, it must update `reserved` on the same SKU balance; an order-linked issue must consume only that order line's reservation and decrement `onHand` and `reserved` together.

### Transaction, concurrency and duplicate handling

Posting executes sequentially in one `mongoose.connection.transaction()` callback:

1. Re-read voucher status, role/ownership and all relevant SKU balances inside the transaction.
2. Verify the voucher is a DRAFT, all lines are valid, each SKU is initialized, and each current conditional balance predicate still holds.
3. Apply balance changes with guarded updates; insert one immutable movement per voucher line; update voucher to POSTED with `postedBy`/`postedAt`.
4. Commit only when every line succeeds; otherwise abort the transaction, leaving the voucher draft and all balances/history unchanged.

Every operation uses the same Mongoose session. Do not use `Promise.all` within a transaction. Transactions contain database work only and remain short. A unique `operationKey` derives from voucher ID + line ID and stays stable across transaction retries. Unique movement indexes, voucher state checks and opening-per-SKU constraints prevent duplicate effects. A sequential retry of a POSTED voucher and two concurrent POST requests for the same voucher both return the same stored posted result without replay; a distinct voucher has its own operation keys and must apply its own valid effect. A CANCELLED or invalid transition returns a conflict. Map duplicate-key errors by index/key instead of blanket mapping every duplicate to a generic response.

For multiple lines of the same SKU, process lines sequentially (or aggregate the balance delta while preserving line-specific movements) and validate the cumulative quantity. Conditional updates use the current available stock, not a stale browser value. Concurrent issues competing for the last unit may yield one successful post and one conflict, never a negative balance.

Concurrent opening initialization is one-winner-per-SKU. For an opening post racing an ordinary receipt while a SKU is pending, the receipt may post only after the opening baseline is recorded; if its transaction observes `OPENING_PENDING`, it remains DRAFT and returns a conflict, while a request validated after the opening commit may post as a later atomic movement. In either serial outcome, the opening count never overwrites an ordinary movement, each committed voucher has exactly its own movement set, and no partial state is visible. Ordinary receipt/issue/adjustment/reversal postings keep `reserved` unchanged (`deltaReserved=0`); opening alone initializes it to zero.

### Reversal and adjustment safety

A reversal is a full inverse for a referenced posted line and has a unique link to that source line. It is never an edit/delete/cancel of the original. It can post only if the current balance after the inverse still satisfies `0 <= reserved <= onHand`. In particular, reversing a receipt fails if the quantity has been issued or reserved such that the decrease would cross the available amount. Reversing an issue increases `onHand` only after ADMIN explicitly confirms that the physical goods are still present/returned in the required quantity; without that confirmation, the system rejects the reversal rather than restoring stock on paper. The whole reversal transaction is rejected when any line is invalid; ADMIN may inspect a physical count and use a separate adjustment when appropriate. No reservation is released by the inventory service. Partial reconciliation is represented by an explicit adjustment voucher, not a partial cancel.

### API and errors

Expose equivalent bounded read/write operations under `/api/admin/inventory/**` and the allowed subset under `/api/staff/inventory/**`; do not add inventory to public catalog routes. Use existing JSON error envelopes, CSRF and session behavior. Expected status mapping: 400 malformed/invalid quantities, 401 unauthenticated, 403 forbidden role/draft owner, 404 missing variant/voucher, 409 stale state/insufficient available/duplicate opening or voucher conflict, 503 inventory indexes or transaction topology unavailable.

Detailed request/response fields and route matrix are specified in `contracts/inventory-api.md`; routes are plan proposals and do not change the R-03 business rules.

### Frontend workspaces

- ADMIN: `/admin/inventory` overview; balances, opening counts, receipt/issue lists and forms, movements, and adjustments; add links to AdminLayout sidebar and Admin dashboard.
- STAFF: a limited StaffInventoryLayout for `/staff/inventory` balances, ordinary receipts/issues and movements; add a STAFF-only link from `/account`; link back to account. Keep Staff normal login at `/account` and do not show Admin navigation.
- The Admin overview must expose opening-count initialization for SKUs marked pending; ordinary receipt/issue posting remains unavailable until the physical baseline is recorded. This initialization control is part of the P1 usable-inventory slice, while Admin adjustment/reversal audit flows remain in the later correction slice.
- Search SKU/product name/product code; filter by opening status, variant activity, voucher/movement type and date as relevant. Do not add low-stock thresholds or fabricated quantities.
- Reuse tokens, shadcn shared controls, FormField/FormMessage/LoadingStatus, and Lucide. Desktop tables keep aligned SKU/quantity/status/action columns; mobile uses labeled cards. Loading, empty, retryable error, pending opening, draft, posted, cancelled and conflict states have distinct Vietnamese feedback and live status.
- Preserve keyboard/focus, minimum target sizes, reduced motion, direct URL/reload and responsive checks at 1280×800/360×800 and 768/900.

### Implementation sequence

1. Add inventory model/index/readiness and safe idempotent initialization/backfill for existing Variants; create pending balances with new Variants.
2. Implement shared validation/error helpers, role-scoped balance/history reads and the Admin opening-count endpoint/form required to initialize SKUs before ordinary vouchers.
3. Add Admin/Staff inventory workspaces and navigation; add the Staff account entry without changing Staff login landing or `/admin` access.
4. Implement draft/post/cancel receipt and issue workflows, then Admin-only adjustments/reversals with current-stock guards.
5. Add unit, real-MongoDB integration and CDP browser tests; run regressions and record evidence in STATUS. No checkout reservation code is added.

## Project Structure

### Documentation (this feature)

```text
specs/005-inventory-management/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── inventory-api.md
    └── inventory-ui.md
```

### Source Code (repository root)

```text
client/src/
├── App.tsx
├── api.ts
├── routes/safeReturnTo.ts
├── layouts/
│   ├── AdminLayout.tsx
│   └── StaffInventoryLayout.tsx
├── pages/AccountPage.tsx
├── pages/AdminDashboardPage.tsx
└── inventory/
    ├── InventoryBalancePage.tsx
    ├── InventoryReceiptListPage.tsx
    ├── InventoryReceiptEditorPage.tsx
    ├── InventoryIssueListPage.tsx
    ├── InventoryIssueEditorPage.tsx
    ├── InventoryAdjustmentPage.tsx
    └── InventoryMovementPage.tsx

server/src/
├── models/Variant.ts
├── models/InventoryBalance.ts
├── models/InventoryReceipt.ts
├── models/InventoryIssue.ts
├── models/InventoryAdjustment.ts
├── models/InventoryMovement.ts
├── inventory/
│   ├── inventory-service.ts
│   ├── inventory-validation.ts
│   ├── inventory-errors.ts
│   └── readiness.ts
├── catalog/catalog-service.ts          # create Variant with its pending balance
├── index.ts                             # initialize inventory indexes/readiness
└── routes/
    ├── admin-inventory.ts
    ├── staff-inventory.ts
    └── index.ts

server/test/
├── unit/inventory-validation.test.ts
├── integration/
│   ├── inventory-readiness.test.ts
│   ├── inventory-read.test.ts
│   ├── inventory-receipt.test.ts
│   ├── inventory-issue.test.ts
│   └── inventory-adjustment.test.ts
├── helpers/inventory-mongo.ts           # exact _test target + live rs0 primary guard, reused by integration/browser fixtures
├── helpers/inventory-api.ts             # real API fixtures/sessions; calls the guarded inventory Mongo helper
└── browser/
    ├── inventory-fixtures.mjs           # uses inventory-mongo.ts guard
    └── inventory-smoke.mjs
```

**Structure Decision**: Keep the feature in existing `client/` and `server/` workspaces. Reuse AdminLayout and shared UI primitives; add only a narrow StaffInventoryLayout so STAFF does not enter the Admin workspace. Store balance and movements separately from catalog Variant while integrating Variant creation with pending inventory initialization.

## Complexity Tracking

No constitution violations, new package dependency, external service or multi-warehouse layer is planned.

## Return-goods integration addendum — 2026-11-19

The later order/return feature adds only an inventory handling surface at `/admin/inventory/returns` and `/staff/inventory/returns`; it does not move return approval, refund obligations, financial DTOs or refund actions into inventory. A `ReturnInventoryHandling` record uniquely fences one handled return request and snapshots actual received/sellable/unsellable quantities and notes. `InventoryReceipt.returnHandlingId` distinguishes new posted receipts from the legacy `returnRequestId` link. Existing posted receipts stay immutable and their quantities are deducted from the amount available for new handling. A handling transaction writes its record, optional positive-sellable receipt, balances, movements and order-version fence atomically. All-unsellable results create no receipt/movement; exact replay returns the stored result, altered replay conflicts. ADMIN/STAFF share the warehouse-only routes under their own role namespaces.
