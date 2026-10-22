---
description: "Task list for feature 005 inventory management"
---

# Tasks: Quản lý kho theo SKU

**Input**: Design documents from `specs/005-inventory-management/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/` and `quickstart.md` are complete.

**Tests**: The owner explicitly requests real-API verification, transaction/concurrency/rollback coverage and browser journeys. Use the existing Node test runner/CDP patterns and a dedicated `webselling_auth_inventory_*_test` database on replica set `rs0`; never seed or clean `furniture_dev`.

**Organization**: Tasks are grouped by the four prioritized user stories in `spec.md`. User-story test tasks precede their implementation tasks. Every task names paths, dependencies and a completion condition.

**UI rule**: Before UI tasks T005, T020, T028, T035 and T041, load `.opencode/skills/frontend-design/SKILL.md` and read `docs/UI_GUIDELINES.md`; reuse `client/src/styles/tokens.css`, `client/src/components/ui/`, shared form/status components and Lucide. Do not add a UI dependency.

## Format: `[ID] [P?] [Story?] Description`

- **[P]** means a task edits separate files and has no dependency on unfinished tasks.
- Story tasks use `[US1]`–`[US4]`; Setup, Foundational and Polish tasks have no story label.
- No task implements checkout holds, order/payment workflows, multi-warehouse, or an unapproved Staff permission.

## Phase 1: Setup — isolated inventory test support

**Purpose**: Prepare safe fixtures without touching development data.

- [X] T001 [P] Create shared inventory MongoDB test guard in `server/test/helpers/inventory-mongo.ts`, per-process integration URI setup in `server/test/helpers/setup-inventory-env.ts`, make `server/test/browser/inventory-fixtures.mjs` reuse the guard, and keep API shutdown non-destructive in `server/src/database.ts` (depends on none; done when every inventory connect/seed/write/cleanup requires `MONGODB_TEST_URI` plus exact `AUTH_TEST_DATABASE` matching `webselling_auth_inventory_*_test`, verifies the connected database name and live `hello.setName=rs0`/writable-primary before any write or drop, refuses mismatches before destructive work, the API shutdown only disconnects and never drops a database itself, cleanup drops only the validated database after API shutdown, and secrets/URIs are never logged).

---

## Phase 2: Foundational — validation, data primitives and access policy

**Purpose**: Establish quantity, model, index, readiness and role-route prerequisites that block the user stories.

- [X] T002 [P] Add failing quantity and opening-state unit tests in `server/test/unit/inventory-validation.test.ts` (depends on none; done when cases cover decimal-string int64 parsing, opening count `>= 0`, ordinary receipt/issue `> 0`, rejection of negative/decimal/overflow quantities, `reserved <= onHand` and `available = onHand - reserved`).
- [X] T003 [P] Add failing Staff return-path policy cases in `client/test/navigation-policy.test.ts` (depends on none; done when `/staff/inventory` is a safe target only for STAFF, normal STAFF landing remains `/account`, CUSTOMER cannot return to Staff inventory, and ADMIN return targets remain Admin-only).
- [X] T004 Add inventory guard unit tests in `server/test/unit/inventory-mongo-guard.test.ts` and readiness/backfill integration tests in `server/test/integration/inventory-readiness.test.ts` using `server/test/helpers/inventory-mongo.ts` (depends on T001; done when controlled stubs cover URI/database mismatch, standalone topology, wrong replica-set name and `isWritablePrimary !== true`, and spies prove seed/write/drop/cleanup are never called for each rejected configuration; these negative cases never connect to a real database. Separately, the integration case connects to the exact dedicated `_test` database on live writable `rs0` before seeding, verifies missing Variant balances start `OPENING_PENDING` without inferring physical stock and retries do not duplicate balances/indexes, then cleans only that validated test database).
- [X] T005 [P] Audit `.opencode/skills/frontend-design/SKILL.md`, `docs/UI_GUIDELINES.md`, `client/src/styles/tokens.css` and current Admin/Account/shared components; update the source mapping in `specs/005-inventory-management/contracts/inventory-ui.md` (depends on none; done when Admin/Staff workspaces, account entry, shared tokens/primitives, table/card behavior and accessible state conventions are mapped without introducing a new design system).
- [X] T006 Implement inventory quantity validation and safe error mapping in `server/src/inventory/inventory-validation.ts` and `server/src/inventory/inventory-errors.ts` (depends on T002; done when int64 parsing and zero-vs-positive rules pass the unit cases and invalid input maps to the documented 400 response without leaking Mongo details).
- [X] T007 [P] Create `InventoryBalance` schema/indexes in `server/src/models/InventoryBalance.ts` (depends on T002; done when `variantId` is unique, `onHand`/`reserved` are int64 nonnegative values, `openingStatus` is `OPENING_PENDING|OPENING_RECORDED`, and committed state enforces `reserved <= onHand`).
- [X] T008 [P] Create immutable `InventoryMovement` schema/indexes in `server/src/models/InventoryMovement.ts` (depends on T006; done when `operationKey` is unique, movement kinds/reference/actor/timestamp are required, deltas and `onHandAfter`/`reservedAfter` preserve int64 precision, and a partial unique constraint permits only one `OPENING_BALANCE` movement per SKU).
- [X] T009 [P] Create receipt and issue schemas in `server/src/models/InventoryReceipt.ts` and `server/src/models/InventoryIssue.ts` (depends on T006; done when `status` is `DRAFT|POSTED|CANCELLED`, voucher codes are unique, every line has stable `_id`/`variantId`/`skuSnapshot`, normal quantities are positive, and opening-count lines allow zero only for `OPENING_BALANCE`).
- [X] T010 [P] Create Admin adjustment/reversal schema in `server/src/models/InventoryAdjustment.ts` (depends on T006/T008; done when kind is `COUNT_ADJUSTMENT|REVERSAL`, reason and actor/posting fields are validated, reversal lines require a source voucher/line and `physicalGoodsConfirmed` for issue reversals, and posted documents are immutable by service policy).
- [X] T011 Initialize inventory indexes and pending balances in `server/src/inventory/readiness.ts` and `server/src/index.ts` (depends on T007-T010/T004; done when startup idempotently creates required indexes and missing balances for existing Variants with `openingStatus=OPENING_PENDING`, reports transaction readiness, and never derives stock from catalog/example data).
- [X] T012 Create the pending balance atomically with a new catalog Variant in `server/src/catalog/catalog-service.ts` (depends on T011; done when Variant creation and its unique `OPENING_PENDING` balance commit together on `rs0`, and failure leaves neither document created).
- [X] T013 Implement Staff-only safe return handling in `client/src/routes/safeReturnTo.ts` using the tests from T003 (depends on T003; done when STAFF can return to `/staff/inventory/**`, ordinary login still lands `/account`, and CUSTOMER/ADMIN cannot use Staff paths as return targets).

**Checkpoint**: Inventory primitives and test isolation are ready; balances are never mistaken for opening counts before initialization.

---

## Phase 3: User Story 1 — Tra cứu tồn và lịch sử (Priority: P1)

**Goal**: ADMIN and STAFF with their respective access can search a SKU and inspect true balances/history; ADMIN can initialize pending SKU counts.

**Independent Test**: On the isolated `rs0` test DB, seed several variants, record an opening count, then search/filter balances and movements as ADMIN and STAFF. Verify pending quantities are not shown as real zeroes, and guest/CUSTOMER cannot read inventory.

### Tests for User Story 1 (owner-requested real API/browser tests; write before read/UI implementation)

- [X] T014 [P] [US1] Add real-API balance/history/opening integration tests in `server/test/integration/inventory-read.test.ts` using `server/test/helpers/inventory-api.ts` and the guarded `server/test/helpers/inventory-mongo.ts` (depends on T001/T007/T011; done when tests assert SKU filters, pending DTOs, recorded `onHand/reserved/available`, movement order/actor/source, one opening per SKU, opening rejection after prior movement, and two distinct opening vouchers racing on one SKU yield exactly one POSTED voucher/movement while the loser remains DRAFT with conflict and no partial writes, Guest 401, CUSTOMER 403, STAFF/ADMIN permitted reads, and opening initializes `reserved=0`).
- [X] T015 [P] [US1] Add the `overview` scenario to `server/test/browser/inventory-smoke.mjs` (depends on T001/T013; done when CDP tests direct/reload Admin and Staff routes, STAFF link from `/account`, role denial, SKU search/filter, opening-pending/empty/error/retry states and no mocked `/api` responses at 1280×800/360×800).

### Implementation for User Story 1

- [X] T016 [US1] Implement balance/history query services and DTOs in `server/src/inventory/inventory-service.ts` (depends on T014/T011; done when server filters by SKU/product name/code, opening status, variant activity, movement kind/date and pagination, returns null quantity fields for OPENING_PENDING, and derives available without trusting client quantities).
- [X] T017 [US1] Implement inventory read and Admin opening-count routes in `server/src/routes/admin-inventory.ts`, `server/src/routes/staff-inventory.ts` and `server/src/routes/index.ts` (depends on T016; done when role middleware is attached to each router, Admin-only opening CRUD/post is enforced, writes use CSRF, and open/post rejects duplicate or previously moved SKUs transactionally).
- [X] T018 [US1] Add runtime-validated inventory read/opening client functions in `client/src/api.ts` (depends on T017; done when int64 values remain decimal strings, OPENING_PENDING nullable quantities validate correctly, and read/opening errors preserve 401/403/409 feedback).
- [X] T019 [US1] Create the limited Staff workspace in `client/src/layouts/StaffInventoryLayout.tsx` (depends on T005/T013; done when it contains only inventory navigation, identity/logout and a return-to-`/account` link, with no Admin shell/menu).
- [X] T020 [US1] Create Admin/Staff balance, movement and opening-count screens in `client/src/inventory/InventoryBalancePage.tsx`, `InventoryMovementPage.tsx` and `InventoryOpeningPage.tsx` (depends on T018/T019; done when Admin can post a physical count per SKU including zero, pending quantities are clearly labeled, STAFF has no opening control, and all screens provide loading/empty/error/retry, labels and desktop/mobile table/card layouts).
- [X] T021 [US1] Wire inventory routes and entry points in `client/src/App.tsx`, `client/src/layouts/AdminLayout.tsx`, `client/src/pages/AdminDashboardPage.tsx` and `client/src/pages/AccountPage.tsx` (depends on T019/T020; done when ADMIN sees `/admin/inventory`, STAFF reaches `/staff/inventory` from `/account`, normal STAFF login still lands `/account`, direct/reload/safe-return behavior is correct, and neither role gains the other's route access).
- [X] T022 [US1] Run and fix the `overview` scenario in `server/test/browser/inventory-smoke.mjs` against the real API and `_test` fixture (depends on T021; done when all T015 browser checks pass at 1280×800/360×800 with keyboard-visible focus and no horizontal overflow).

**Checkpoint**: A user with the correct role can verify a real SKU opening balance and movement trail without exposing stock on the public catalog.

---

## Phase 4: User Story 2 — Phiếu nhập (Priority: P1)

**Goal**: Authorized ADMIN/STAFF can draft, edit, post and cancel receipt vouchers; draft actions never change inventory.

**Independent Test**: With initialized test SKUs, use the real API to create/edit/cancel drafts and post a multi-line receipt. Verify only posting changes each SKU once and the movement history matches.

### Tests for User Story 2 (owner-requested; write before receipt implementation)

- [X] T023 [P] [US2] Add real-API receipt lifecycle/permission/concurrency tests in `server/test/integration/inventory-receipt.test.ts` using `server/test/helpers/inventory-mongo.ts` (depends on T001/T017/T022; done when draft create/edit/cancel leaves balances/movements unchanged, STAFF mutations require draft ownership, ADMIN can manage any draft, posting changes only `onHand` and preserves `reserved` (`deltaReserved=0`), sequential retry of one POSTED voucher returns its stored result without replay, two simultaneous POST requests for the same voucher both resolve to the same POSTED result with one balance effect/one movement per line, two different vouchers posted concurrently each receive their own valid stock effect/movement, and a pending-SKU opening-vs-receipt race yields a committed opening plus either a receipt conflict that leaves the receipt DRAFT with no movement or a later receipt post with its own movement; all observed outcomes have no overwrite, duplicates or partial writes. Posted voucher PATCH/cancel is rejected).
- [X] T024 [P] [US2] Add the `receipts` browser scenario to `server/test/browser/inventory-smoke.mjs` (depends on T015/T021/T022; done when Staff/Admin can create and inspect drafts, see role-specific actions, cancel an unposted draft, and observe no stock change before posting using the real API).

### Implementation for User Story 2

- [X] T025 [US2] Implement receipt draft/post/cancel service operations in `server/src/inventory/inventory-service.ts` (depends on T023/T016; done when DRAFT edits/cancel do not touch balance, post requires OPENING_RECORDED SKU and positive quantity, transaction writes voucher/balance/movement atomically, changes only `onHand` while `reserved` remains unchanged (`deltaReserved=0`), and posted records are immutable).
- [X] T026 [US2] Implement receipt routes in `server/src/routes/admin-inventory.ts` and `server/src/routes/staff-inventory.ts` (depends on T025; done when ADMIN can manage all drafts, STAFF can create/edit/post/cancel only own drafts, CSRF is required, and invalid state/owner returns the contract error).
- [X] T027 [US2] Add receipt DTO validation and client functions in `client/src/api.ts` (depends on T026; done when draft/post/cancel requests preserve string quantities, CSRF/session behavior and 400/403/409 messages).
- [X] T028 [US2] Build receipt list/editor screens in `client/src/inventory/InventoryReceiptListPage.tsx` and `InventoryReceiptEditorPage.tsx` (depends on T027/T005; done when SKU rows are editable only in draft, loading/validation/conflict/success states are distinct, and posted vouchers expose no edit/cancel action).
- [X] T029 [US2] Run and fix the `receipts` browser scenario in `server/test/browser/inventory-smoke.mjs` (depends on T028; done when real-API draft ownership, no-stock-on-draft, posting, history and desktop/mobile keyboard/focus checks pass).

**Checkpoint**: Receipt vouchers are auditable and idempotent; drafts have no physical stock effect.

---

## Phase 5: User Story 3 — Phiếu xuất (Priority: P1)

**Goal**: ADMIN/STAFF can post independent issues only from initialized sellable quantity, without consuming stock held for another need.

**Independent Test**: Seed a SKU with a known physical and held balance. Post an issue exactly equal to available stock, then test over-issue, a competing issue and a multi-line rollback against the real API.

### Tests for User Story 3 (owner-requested concurrency/rollback tests; write before issue implementation)

- [X] T030 [P] [US3] Add real-API availability/concurrency integration tests in `server/test/integration/inventory-issue.test.ts` using `server/test/helpers/inventory-mongo.ts` (depends on T001/T017/T020/T029; done when exact-available issue succeeds, one-above-available fails, held quantity remains unchanged, every posted issue preserves `reserved` (`deltaReserved=0`), two distinct issues competing for the last unit yield at most one success, STAFF cannot read/edit/post/cancel another Staff user's draft while ADMIN can inspect/manage it, and a later failing line leaves all voucher/balance/movement records unchanged).
- [X] T031 [P] [US3] Add the `issues` browser scenario to `server/test/browser/inventory-smoke.mjs` (depends on T024/T028/T029; done when role-appropriate issue drafts, quantity validation, unavailable held units, posting feedback and conflicts use live API responses only; a held-quantity fixture is adjusted only in the guarded `_test` database, never by mocking API responses).

### Implementation for User Story 3

- [X] T032 [US3] Implement issue draft/post/cancel and guarded balance updates in `server/src/inventory/inventory-service.ts` (depends on T030/T025; done when post checks current `onHand - reserved >= quantity` inside the transaction, decreases `onHand` only, preserves `reserved` with `deltaReserved=0`, processes lines sequentially, and never commits partial results).
- [X] T033 [US3] Implement issue routes in `server/src/routes/admin-inventory.ts` and `server/src/routes/staff-inventory.ts` (depends on T032; done when Admin/Staff role and draft ownership rules are enforced, CSRF is checked, and unavailable stock/state conflicts return 409 without success-shaped DTOs).
- [X] T034 [US3] Add issue DTO validation/client functions in `client/src/api.ts` (depends on T033; done when issue list/detail/draft/post/cancel use string quantities and map backend validation/conflict responses accurately).
- [X] T035 [US3] Build issue list/editor screens in `client/src/inventory/InventoryIssueListPage.tsx` and `InventoryIssueEditorPage.tsx` (depends on T034/T005; done when sellable quantity is visible, reserved quantity is distinguished, over-issue is explained, actions are visibly disabled while posting, and mobile uses labeled cards).
- [X] T036 [US3] Run and fix the `issues` browser scenario in `server/test/browser/inventory-smoke.mjs` (depends on T035; done when real-API issue, held-stock preservation, retry/conflict, keyboard/focus and 1280×800/360×800 checks pass).

**Checkpoint**: A normal issue can never consume a held quantity or make physical stock negative.

---

## Phase 6: User Story 4 — Điều chỉnh và đảo phiếu (Priority: P2)

**Goal**: ADMIN can reconcile a physical-count discrepancy or reverse a source voucher without mutating posted history or bypassing current stock constraints.

**Independent Test**: On the isolated API, post an Admin adjustment and a valid reversal; attempt duplicate opening/reversal, adjustment below held stock and a receipt reversal after stock was used. Verify rejected attempts leave source vouchers, balances and movements unchanged.

### Tests for User Story 4 (owner-requested Admin/reversal tests; write before implementation)

- [X] T037 [P] [US4] Add Admin adjustment/opening uniqueness/reversal integration tests in `server/test/integration/inventory-adjustment.test.ts` using `server/test/helpers/inventory-mongo.ts` (depends on T001/T017/T020/T036; done when only ADMIN can create/post adjustments/opening, opening rejects duplicate/prior movement, STAFF is denied, reversal references a posted line, Staff physical flag is not accepted as authority, issue reversal requires Admin physical-goods confirmation, negative inverse requires current availability, ordinary adjustments/reversals preserve `reserved` (`deltaReserved=0`), and failure rolls back atomically).
- [X] T038 [P] [US4] Add the failing `adjustments` browser scenario to `server/test/browser/inventory-smoke.mjs` (depends on T031/T036; done when Admin sees only valid correction/reversal actions, provides reason/source/physical confirmation, and conflicts are announced without false success).

### Implementation for User Story 4

- [X] T039 [US4] Implement Admin-only count-adjustment and reversal service operations in `server/src/inventory/inventory-service.ts` (depends on T037/T032; done when every adjustment records reason/actor/source, ordinary correction/reversal preserves `reserved` with `deltaReserved=0`, reversal is a full inverse at most once per source line, issue reversal requires `physicalGoodsConfirmed`, and current balance/held guards abort invalid transactions).
- [X] T040 [US4] Implement Admin opening/adjustment routes in `server/src/routes/admin-inventory.ts` (depends on T039; done when Staff/Customer/Guest receive 403/401 as appropriate, draft operations use CSRF, opening is one-time per SKU, and no posted voucher is edited/deleted).
- [X] T041 [US4] Add opening/adjustment client contracts and forms in `client/src/api.ts`, `client/src/inventory/InventoryOpeningPage.tsx` and `InventoryAdjustmentPage.tsx` (depends on T040/T020; done when only Admin can initialize/correct stock, zero opening counts are represented, reason/source fields are required where contracted, and reversal confirmation matches the API contract).
- [X] T042 [US4] Run and fix the `adjustments` browser scenario in `server/test/browser/inventory-smoke.mjs` (depends on T041; done when real-API opening-once, Admin-only adjustment/reversal, source linkage, physical confirmation, rollback/conflict feedback and desktop/mobile keyboard checks pass).

**Checkpoint**: Corrections add traceable compensating entries; no posted history is silently overwritten and impossible reversals are rejected.

---

## Phase 7: Polish & Cross-Cutting Verification

**Purpose**: Align project guidance with the implemented warehouse journeys and validate end-to-end behavior.

- [X] T043 Update `docs/UI_GUIDELINES.md` and `docs/WEBSITE_BLUEPRINT.md` for the implemented Admin/Staff inventory layouts/routes, STAFF account entry, opening-pending state, aligned desktop tables/mobile cards and action/alert conventions (depends on T022/T029/T036/T042; done when documentation distinguishes implemented flows from future order/checkout integration and no Staff link implies `/admin`).
- [X] T044 Update `specs/005-inventory-management/quickstart.md` and `docs/STATUS.md` with actual setup commands, test DB guard, browser scenarios, checks run, results, remaining limits and next phase (depends on T043/T045; done when no test/implementation is claimed unless actually observed and D-01–D-04 remain unchanged).
- [X] T045 Run `npm test`, `npm run typecheck`, `npm run build`, `npm audit`, `node --check server/test/browser/inventory-smoke.mjs`, the complete inventory browser journey and auth/catalog regressions (depends on T042; done when all pass on the isolated `rs0` `_test` database, browser/API processes stop, only the named test DB is cleaned, no dev DB/credentials are touched, and any build advisory is reported separately from requirement failures).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 prepares exact `_test` fixtures and guarded cleanup.
- **Foundational (Phase 2)**: T002–T005 create failing validation/route/readiness tests and UI source mapping; T006–T013 implement shared quantity rules, models/indexes/readiness, variant-balance initialization and safe return. User stories wait for this phase.
- **US1 (Phase 3)**: Balance/history read plus Admin opening-count initialization. Required before ordinary receipt/issue posting because each SKU must have an opening state.
- **US2 (Phase 4)**: Starts only after T022 passes the US1 real-API/browser checkpoint; normal receipt voucher lifecycle depends on US1 opening initialization and shared voucher infrastructure.
- **US3 (Phase 5)**: Starts after T029 validates US2; independent issue lifecycle reuses posting/transaction/error patterns from US2.
- **US4 (Phase 6)**: Starts after T036 validates US3; Admin adjustments/reversals depend on balances, voucher state, posting and movement history from US1–US3.
- **Polish (Phase 7)**: Documentation and final regression after all stories.

### User Story Completion Order

1. **US1 P1** — provide balance/history and one-time Admin opening initialization; independently demonstrate a recorded SKU balance.
2. **US2 P1** — receipts; drafts remain stock-neutral and post once.
3. **US3 P1** — issues; reserve-aware quantity checks and concurrent last-unit test.
4. **US4 P2** — Admin adjustment/reversal; immutable source history and physical confirmation.

US3’s API behavior can be independently seeded with the US1 opening test fixture, but this execution plan intentionally waits for T029 before starting US3. US4 similarly waits for T036. These checkpoint dependencies prevent a parallel implementer from advancing beyond the validated story.

### Parallel Opportunities

- T001, T002, T003 and T005 touch separate helper/unit/UI-contract files and can start independently. T004 and all inventory integration tests depend on T001's shared helper; browser fixture commands reuse the same live database/topology guard.
- After T006 tests exist, model files T007–T010 are separate schemas and can be implemented in parallel; T011 readiness waits for all required models.
- Within each story, its real-API integration test and CDP scenario task are separate files and can be authored in parallel after shared fixture setup.
- Do not parallelize edits to `server/src/inventory/inventory-service.ts`, `server/test/browser/inventory-smoke.mjs`, `client/src/App.tsx` or `docs/STATUS.md`; tasks touching each are ordered sequentially.

## Implementation Strategy

### MVP First

1. Complete setup and foundational validation/index/auth prerequisites.
2. Complete US1: open a physical-count baseline, search the SKU and inspect separate physical/held/sellable values plus movement history.
3. Stop and validate US1 on the dedicated `_test` API/database before ordinary receipts/issues are enabled.

### Incremental Delivery

1. Add the inventory read/opening baseline and validate at desktop/mobile.
2. Add ordinary receipts; confirm drafts do not alter stock and posted records are immutable.
3. Add independent issues with available-quantity and held-stock guards.
4. Add Admin-only corrections/reversals with source linkage and current-balance/physical-goods checks.
5. Run full regression, update documentation and clean only the isolated test database.

## Notes

- Every task is unchecked until `/speckit.implement` completes it and verifies the stated condition.
- Tests are intentionally included because the owner explicitly requested real-API, replica-set, `_test` database and concurrency/rollback validation.
- No task adds checkout holds, order/payment operations, a broad Staff workbench, multi-warehouse support or a new dependency. D-01–D-04 remain unchanged.

### Requirement and success-criterion mapping

| Key | Task coverage |
|---|---|
| FR-001 | T007-T008, T014, T016, T020 |
| FR-002 | T002, T007, T014, T016, T020, T030, T035 |
| FR-003 | T009, T023, T025-T029 |
| FR-004 | T009, T030-T036 |
| FR-005 | T008, T014, T023, T025, T030, T032 |
| FR-006 | T002, T006, T014, T023, T030, T032, T037, T039 |
| FR-007 | T003, T013, T017, T019-T021, T023, T026, T033, T037, T040 |
| FR-008 | T004, T007, T011, T014, T017, T020, T037 |
| FR-009 | T008, T010, T023, T025, T032, T037, T039-T042 |
| FR-010 | T014, T016, T018, T020, T022 |
| FR-011 | T005, T015, T019-T022, T028, T035, T041, T043 |
| FR-012 | T023, T030, T032, T043, T045 (scope guard; no checkout reservation lifecycle is implemented) |
| FR-013 | T043-T045 (scope and final regression guard) |
| SC-001 | T014, T016, T020, T022 |
| SC-002 | T023, T025-T029 |
| SC-003 | T002, T014, T023, T030, T032, T037, T039 |
| SC-004 | T008, T014, T023, T030, T037 |
| SC-005 | T003, T013, T015, T017, T021, T023, T026, T033, T037, T040 |
| SC-006 | T015, T020, T022, T028, T029, T035, T036, T041, T042 |
| SC-007 | T023, T030, T032, T043, T045 (reserved invariance and no checkout lifecycle scope) |

## Phase 8: Convergence

- [X] T046 Make DRAFT edits and cancellations atomic/conditional against concurrent posting in `server/src/inventory/inventory-service.ts`; add real-API race tests in `server/test/integration/inventory-receipt.test.ts`, `inventory-issue.test.ts`, and `inventory-adjustment.test.ts` (and opening-count coverage in `inventory-read.test.ts`) per FR-009, US2/AC3, US4/AC4, plan: transaction/state guards (partial). Done when post vs edit/cancel races have one valid terminal outcome: a posted voucher cannot be changed or cancelled, a cancelled voucher has no balance/movement effect, and any successful post has exactly one atomic stock effect and movement set.
- [X] T047 Revalidate the current active ADMIN within the opening-count posting transaction in `server/src/inventory/inventory-service.ts` and cover a stale/inactive actor rejection in `server/test/integration/inventory-read.test.ts` per plan: re-read actor/role inside posting transaction, Constitution II (partial). Done when an actor no longer active or no longer ADMIN cannot commit an opening balance, voucher status or movement.
- [X] T048 Synchronize implementation-state wording in `specs/005-inventory-management/contracts/inventory-ui.md` with completed routes/screens while preserving its behavior and role contract per `contracts/inventory-ui.md` (partial). Done when no statement describes implemented inventory pages/layouts as still planned, and the contract remains explicit about checkout/order holds being out of scope.
