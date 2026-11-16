# Research: Hiển thị tài chính đơn hàng cho Admin

**Feature**: `010-admin-order-financial-visibility`
**Date**: 2026-11-15

## Decision 1 — Reuse the Admin order detail read path

**Decision**: Extend the existing `GET /api/admin/orders/:orderId` response with a detail-only financial read model. Add a detail-specific projection/wrapper in `order-query-service.ts`; keep the existing `adminOrderDto` path used by `GET /api/admin/orders` unchanged.

**Rationale**: The current route already calls `getAdminOrder`, and the client page already loads through `getAdminOrder`. The router applies `requireAuth` and `requireRole('ADMIN')`; `App.tsx` wraps the Admin route with `RequireAuth`, `RequireRole(ADMIN)` and `AdminLayout`. A single detail read preserves deep links, reload and existing navigation without a new Admin route.

**Alternatives considered**:
- Add a second financial endpoint: rejected for this scoped, read-only detail feature because it creates a second request and partial-data synchronization path.
- Extend the order list DTO: rejected because the request is limited to detail and would increase work/payload for list rows.

**Code-structure constraint**: `adminOrderDto` currently serves both `listAdminOrders` and `getAdminOrder`. The detail-only wrapper must call the existing base projection and attach full refund-source aggregation only for `getAdminOrder`; do not put the new ReturnRefundObligation/event queries directly into the shared list serializer.

## Decision 2 — Authoritative sources and aggregation

**Decision**:
- Receivable uses `Order.subtotalVnd`, `Order.shippingFeeVnd` and `Order.totalVnd` snapshots only.
- Payment method/status and received funds use the existing Payment and associated verified receipt events. Display all verified receipt total separately from the amount allocated to the order (`Payment.verifiedReceivedAmountVnd`) if they differ.
- Refund targets read `RefundCase` and `ReturnRefundObligation` by the order. `targetAmountVnd` represents the record's target; confirmed transfer events represent actual amounts refunded. PENDING/UNKNOWN/SUBMITTING `RefundAttempt` values are not received refunds.
- Amounts use integer VND strings in the DTO and `BigInt` during aggregation; never convert money to floating point.

**Rationale / code evidence**:
- `server/src/orders/order-query-service.ts` currently projects Order snapshots and Payment receipts, but its `refundSummary` only reads `RefundCase`; it does not load `ReturnRefundObligation`.
- `server/src/models/RefundCase.ts` stores target and cumulative refunded values plus `eventIds`, `receiptEventIds`, status and references.
- `server/src/models/ReturnRefundObligation.ts` stores target, cumulative refunded value, request link and `refundEventIds`.
- `server/src/models/PaymentEvent.ts` distinguishes `REFUND_TRANSFER_CONFIRMED`, `RETURN_REFUND_TRANSFER_CONFIRMED`, `PROVIDER_REFUND_CONFIRMED`, `VERIFIED_RECEIPT`, and links events to a refund record with `refundCaseId` or `returnRefundObligationId`.
- The current Admin order detail already sums `VERIFIED_RECEIPT` events and separately renders allocated amount. Payment/refund Admin pages follow the same distinction.

## Decision 3 — Empty, incomplete and failed reads are different

**Decision**:
- Successful reads of both refund sources with zero related records produce `0 ₫` for all three totals and may show “Chưa có hồ sơ hoàn tiền”.
- Missing/invalid required fields or inconsistent source records produce “Chưa có dữ liệu” only for totals that cannot be derived. Other independent totals may remain available if all their inputs are complete.
- If any required query fails, the endpoint fails as a read error; it must not return an empty summary or a successful partial summary. Client displays an error and retry, and must not present stale finance data as the result of the failed reload.

**Rationale**: This is the owner clarification 2026-11-15. It prevents both false zeroes and false empty states. Existing order page already has a loading/error/reload pattern; it needs to ensure the previous OrderSnapshot is not still represented as the newly loaded financial state after a failed retry.

## Decision 4 — Prevent double counting across refund sources

**Decision**:
1. Treat each record as a unique obligation keyed by its source kind and record ID (`CASE:<RefundCaseId>` or `RETURN:<ReturnRefundObligationId>`).
2. For paid-out totals, construct a canonical set of successful refund transfer `PaymentEvent`s. Deduplicate repeated references to the same event by `PaymentEvent._id`. When distinct event rows carry the same strong transaction identity (manual `bankReference`, or provider + account scope + provider transaction identity), count only once if amount/order/payment agree; conflicting identities/amounts make the affected total incomplete instead of guessing.
3. Do not dedupe independent targets merely because their VND amounts happen to be equal. The current return inspection/transfer services reject a `RefundCase` for the same Payment before creating/processing a return obligation, so valid operation normally prevents cross-kind overlap. If both record types are present for one Payment, collapse them only when common refund-event/transaction linkage proves the same obligation and target; otherwise mark aggregate totals “Chưa có dữ liệu” and preserve navigation to both source records.
4. Reconcile each record's `amountRefundedVnd` with its unique confirmed transfer events when event history exists. If a positive recorded refunded value has no usable confirming event, treat that record's “Đã hoàn”/“Còn lại” contribution as incomplete; never use pending attempts as proof of transfer.

**Rationale / code evidence**:
- `server/src/orders/return-request-service.ts` rejects a return allocation when a RefundCase already exists for the Payment.
- `server/src/payments/return-refund-service.ts` also rejects processing a return transfer when a RefundCase exists.
- `server/src/payments/refund-capacity.ts` currently sums both collections directly for capacity checks, so it is not an appropriate display aggregator when investigating overlap.
- `RefundCase.eventIds` and `ReturnRefundObligation.refundEventIds` reference PaymentEvent records; manual refund services prevent reusing the same external transfer reference across case/return refund kinds. Event/reference identity is therefore safer than equality of amount or timestamp.

**Alternatives considered**:
- Sum all record amounts and ignore overlap: rejected because it can overstate money already refunded or still owed.
- Deduplicate only by numeric amount: rejected because two legitimate partial refunds can have equal values.
- Choose one collection whenever both exist: rejected because it silently hides legitimate records and has no source-of-truth rule in the existing data model.

## Decision 5 — Authorization and UI read-only behavior

**Decision**: Preserve current authorization at both layers: Admin route requires authenticated ADMIN in React routing; `/api/admin/orders` router requires authentication and role ADMIN before list/detail reads. Add no role, finance grant, or STAFF order access. No new write action is added.

**Rationale**: `client/src/App.tsx` already has `RequireAuth` + `RequireRole(ADMIN)` around Admin routes, and `server/src/routes/orders.ts` places `requireAuth` + `requireRole('ADMIN')` on the entire Admin order router. Finance fields stay in the same protected response as the existing Admin order detail.

## Decision 6 — No new external dependencies or schema changes

**Decision**: Use existing models, relationships, service patterns, test runner and UI primitives. No Mongo migration, external provider, third-party package or new shared page route is needed.

**Rationale**: The feature only projects and presents data already stored. Existing `FormMessage`, `Button`, status badges, `AdminFinancialMetrics`, currency formatting, and existing detail/refund route destinations are available.
