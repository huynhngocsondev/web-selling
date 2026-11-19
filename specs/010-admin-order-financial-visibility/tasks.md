---
description: "Admin order financial visibility and unified refund/return register"
---

# Tasks: Hiển thị tài chính đơn hàng cho Admin

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/admin-order-financial-read.md`, `quickstart.md`.

**Tests**: Included as requested by the project specification and the owner; write the focused tests first and verify the expected failures before implementing the read projection.

**Scope**: Existing Admin order detail plus one unified paginated ADMIN refund/return register and detail presentation across existing workflows. Preserve all existing write/workflow rules; no new permission, migration or provider refund integration.

## Phase 1 — Setup (Shared Infrastructure)

**Purpose**: Reuse existing project infrastructure; no package, environment variable or schema setup is required.

- No setup task is needed: the existing client/server workspaces, guarded MongoDB `_test` harness, Admin routes and design primitives are already available.

## Phase 2 — Foundational (Blocking Prerequisites)

**Purpose**: Keep the existing ADMIN-only authorization and establish the tested financial read boundaries before UI work.

- The Admin detail API and UI already enforce ADMIN access; there is no new authorization infrastructure or database migration to add. Story tests below first lock this behavior and the read-only boundary.

## Phase 3 — User Story 1: Admin rà soát tài chính đơn hàng (Priority: P1) — MVP

**Goal**: On the existing Admin order detail, show snapshot receivable, recorded collection, and complete refund totals/records with distinct empty, missing-history, and query-error states. Preserve Admin-only access.

**Independent Test**: Use guarded `_test` fixtures to call the existing Admin order detail read and visit the rendered page for COD unpaid/paid, partial/full refund, empty refund sources, incomplete history, ambiguous overlapping records, provider/demo data, failed read, and STAFF/CUSTOMER denial. Assert the GET does not change any source record.

### Tests for User Story 1

- [X] T001 [P] [US1] Add focused aggregation tests in `server/test/unit/order-financial-summary.test.ts` for snapshot amounts, verified receipt versus allocated amount, COD UNPAID zero, empty refund sources, pending exclusion, unique transfer-event identity, equal-valued distinct transfers, proven overlap collapse, ambiguous overlap, and incomplete source values (AC-010-01–05, 08–09).
- [X] T002 [P] [US1] Add guarded API integration coverage in `server/test/integration/admin-order-financial-read.test.ts` for GET detail with COD unpaid/paid, CASE and RETURN records, partial/full refunds, successful empty reads, malformed historical values, query errors, no write side effects, and STAFF/CUSTOMER/guest/inactive/expired access denial; assert `GET /api/admin/orders` retains its existing payload and does not query ReturnRefundObligation for list rows (AC-010-01–10).
- [X] T003 [P] [US1] Add client financial-summary DTO validation tests in `client/test/admin-order-financial-summary.test.ts` for decimal VND/null values, empty versus incomplete states, retry errors, demo labels, and record-kind destinations; register the test file in `client/package.json` (AC-010-03–10).

### Implementation for User Story 1

- [X] T004 [US1] Implement the pure read-only aggregation and completeness rules in `server/src/orders/order-financial-summary.ts`; use integer `BigInt`, distinguish NONE/AVAILABLE/INCOMPLETE, exclude pending attempts, deduplicate confirmed transfers by event/strong transaction identity, and fail closed on unresolved overlap without matching by amount alone (AC-010-03–05, 08–10).
- [X] T005 [US1] Add a detail-specific wrapper in `server/src/orders/order-query-service.ts`, used only by `getAdminOrder`, to load `ReturnRefundObligation`, CASE/RETURN transfer events and linked request IDs for one order; do not add these reads to the shared `adminOrderDto` used by `listAdminOrders`. Return zero only after both refund reads succeed empty and propagate required-query failures (AC-010-01–05, 07–10).
- [X] T006 [US1] Extend `AdminOrderFinancialSummary` types and response validation in `client/src/api.ts` for nullable historical money, refund `dataState`, both record kinds and linked return-request IDs; reject malformed numeric values without coercing null/missing to zero (AC-010-05, 08–10).
- [X] T007 [US1] Update `client/src/orders/AdminOrderDetailPage.tsx` to show the Order snapshot under “Phải thu”, method/status/received and allocated totals under “Đã thu”, and aggregate plus per-record “Cần hoàn/Đã hoàn/Còn lại” under “Hoàn tiền”; keep the three statuses distinct and render COD UNPAID as “Chưa thu” + `0 ₫ đã nhận` (AC-010-01–04, 07–09).
- [X] T008 [US1] Add record-specific navigation in `client/src/orders/AdminOrderDetailPage.tsx`: CASE records link to `/admin/refunds/:refundCaseId`, RETURN records link to `/admin/refunds/returns/:returnRequestId`, and existing payment/order context is preserved (AC-010-03–04, 07).
- [X] T009 [US1] Implement explicit per-metric “Chưa có dữ liệu”, confirmed-empty `0 ₫` with optional no-case copy, and failed-load alert with retry in `client/src/orders/AdminOrderDetailPage.tsx`; on failed reload suppress/clear prior order finance data so stale values are not presented as the new response (AC-010-05, 08–10).
- [X] T010 [US1] Add/extend Admin browser smoke coverage in `server/test/browser/admin-order-financial-read-smoke.mjs` for direct URL/reload, CASE/RETURN navigation and return path, empty/missing/error states, STAFF route denial, ADMIN-only finance visibility, and responsive/focus behavior; register `test:browser:admin-order-financial` in `server/package.json`, use TEST_ONLY responses if browser transport is stubbed, and label that evidence accordingly (AC-010-03–10).

**Checkpoint**: The Admin can read all three financial groups, follow each refund record, and distinguish zero, incomplete data, and failed reads; unauthorized roles receive no financial data and no state is mutated.

## Phase 4 — Polish & Cross-Cutting Verification

**Purpose**: Validate the approved plan across acceptance scenarios and preserve project status.

- [X] T011 Run `npm test`, `npm run typecheck`, `npm run build`, and `git diff --check` from the repository root, plus `npm run test:browser:admin-order-financial --workspace=server`; record each actual result and any skips/warnings in `docs/STATUS.md` (AC-010-01–10). Evidence 2026-11-15: root tests pass; focused Admin order financial API 2/2; client 50/50, server unit 167/167, checkout unit 47/47, integration auth 8/8/catalog 6/6/inventory 8/8/cart 22/22/customer-products 19/19 and checkout suites pass; 3 expected environment skips; root typecheck/build and browser smoke pass. Browser smoke used TEST_ONLY API responses, not backend integration evidence.
- [X] T012 Verify `docs/ACCEPTANCE.md` AC-010-01–10 and `specs/010-admin-order-financial-visibility/quickstart.md` match the implemented behavior; update `docs/STATUS.md` with completed work, test evidence, remaining limits, and next step (AC-010-01–10). Evidence: acceptance cases retain empty/missing/error distinction and authorization; STATUS records tests, warnings, limits and review next step.
- [ ] T013 Replace the three summary metric-card groups on the existing Admin order detail with aligned label/value rows. Keep VND amounts unbroken at 360px and preserve the emphasized total due and remaining refund; keep the shared metrics component unchanged for payment/refund workspaces. Add browser assertions for row alignment and narrow-viewport behavior (AC-010-11, FR-013, SC-008). Implementation and assertion are present; final browser smoke remains open because this environment has no Chrome CDP listener at `localhost:9222`.
- [X] T014 [US2] Add guarded ADMIN-only `GET /api/admin/refunds/records` with server-side stable pagination/filtering across `RefundCase` and `ReturnRefundObligation`; return separate kind+ID records, customer display name, order identity, reason/status and nullable amounts for incomplete history. Add `_test` coverage for overlap, page boundaries, filters, missing values and guest/CUSTOMER/STAFF denial (AC-010-12, FR-015/016, SC-009). Evidence 2026-11-19: `admin-order-financial-read.test.ts` 2/2 guarded `_test`.
- [X] T015 [US2] Replace the prior two tabs with one URL-backed unified register. Add ADMIN server-side pagination/filtering across requests, CASE and linked/unlinked obligations; merge only by an exact existing `requestId`, keep CASE independent, preserve incomplete-link history as read-only, and support direct/reload/Back/Forward, draft/apply, clear and pagination.
- [X] T016 [US2] Redesign CASE and return request details with evidence-based financial breakdown, missing/empty/error separation, transfer history and state-gated actions. CASE opens existing refund detail; obligation opens its linked return request. Preserve idempotency, ledger/caps, manual-only provider policy and sellable-only stock receipt (AC-NEW-12, FR-016/017, SC-010).
- [X] T017 [US2] Extend return-request list/detail read DTO for customer display name, return obligation line allocation and transfer metadata; add independent search/date filtering to return queue and preserve CUSTOMER submit validation behavior, 168-hour and ownership/active-request rules (AC-NEW-11/12).
- [ ] T018 [US2] Run relevant CUSTOMER return API regression, root build/typecheck, and browser/API-stub smoke at desktop/mobile 360px including keyboard search/filter, URL/history/direct/reload, error/empty and role navigation. Record exact API-stub vs guarded `_test` evidence (AC-NEW-11/12, AC-010-12). Current blocker: the runner could not connect to Chrome CDP at `localhost:9222`; the updated smoke assertions were syntax-checked but not executed end-to-end.
- [X] T019 [US2] Add backend-owned four-stage workflow states to RETURN/CASE/incomplete obligation detail and render them in the single detail experience; include quantity columns for requested/approved/received/accepted/restocked/refund allocation. Preserve explicit N/A for cancellation-before-delivery and do not fabricate a return request for CASE.

## Dependencies & Execution Order

### Phase Dependencies

- Phase 1 and Phase 2 introduce no project/database foundation tasks; existing guarded test and authorization infrastructure is reused.
- User Story 1 tests T001–T003 precede read-model/UI implementation T004–T010. T001–T003 can be authored independently; implementation order is T004 → T005 → T006 → T007/T008 → T009 → T010.
- Polish T011–T012 follows the completed story.

### User Story Dependencies

- **User Story 1 (P1)** is the only story and is independently testable against the existing Admin detail route.

### Parallel Opportunities

- T001, T002 and T003 touch separate test files and can be developed in parallel.
- T007 and T008 touch the same Admin detail page and must be applied sequentially or as one coordinated change.
- No database or authorization foundation is needed; all mutations and role changes remain out of scope.

## Implementation Strategy

### MVP First

1. Complete T001–T003 and verify they expose missing behaviors.
2. Implement T004–T009 for the existing Admin detail path.
3. Validate the P1 story independently before polish.
4. Run T010–T012 and update STATUS from actual results.

## Notes

- Tasks map to AC-010-01–12 and AC-NEW-11/12; the unified register/detail uses existing return/refund mutation workflows and does not add a payment/refund settlement feature.
- Keep all tests on guarded `_test` databases; do not seed/reset `furniture_dev`.
- Preserve the pre-existing uncommitted documentation changes in the worktree; do not stash, reset, or overwrite them.
