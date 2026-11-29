# Feature 013 – Voucher Management: Research

## 1. Source code surveyed

- `server/src/checkout/quote-service.ts`: quote calculation, subtotal, shipping, total, fingerprint.
- `server/src/checkout/checkout-validation.ts`: quote request validation.
- `server/src/orders/order-service.ts`: `createInternalOrder`, idempotency, transaction, order snapshot, payment amount.
- `server/src/payments/payment-intent-service.ts`: order creation wrapper for COD/MoMo.
- `server/src/models/Order.ts`: order schema, item `_id`, total validation.
- `server/src/routes/index.ts`, `server/src/routes/checkout.ts`, admin route patterns.
- `client/src/checkout/CheckoutPage.tsx`, `CheckoutQuoteSummary.tsx`, `client/src/api.ts`.
- `specs/007-checkout-orders`, `specs/008-payment-integration`, `specs/012-cost-profit-reporting`.

## 2. Key findings

1. Order creation recomputes quote inside a MongoDB transaction.
2. Idempotency is handled before transaction using `idempotencyKey` + `requestFingerprint`.
3. Order items have stable `_id` values.
4. Payment amount due is taken from `currentQuote.totalVnd`.
5. Inventory reservation and payment creation are in the same transaction.
6. Admin routes use `requireAuth`, `requireRole('ADMIN')`, and CSRF.
7. Money is stored as BigInt VND.

## 3. OQ-007 resolution: voucher code identity and history

### Decision
Use a stable internal `_id` as the voucher identity. `code` is mutable business identity. Do not rely only on array indexes for cross-field uniqueness.

### Design
- `Voucher.code` stores the current normalized uppercase code.
- `VoucherCodeRegistry` stores every code ever used, current or historical, with a globally unique `code`.
- Each registry document references `voucherId` and status (`CURRENT` or `HISTORICAL`).
- On voucher creation, create the voucher and a `CURRENT` registry document in the same transaction.
- On code change, create a new `CURRENT` registry document for the new code, then mark the old registry document `HISTORICAL`.
- Because `code` is globally unique in the registry, an old code cannot be reused by any voucher.
- Application-level validation also checks `Voucher.code` and registry before writing.
- Order snapshot stores both `voucherId` and `voucherCode` (code at time of order).

### Trade-offs
- Registry adds one collection but gives database-level protection across current and historical codes.
- Unique `code` in registry is stronger than application checks alone.
- Voucher document still keeps `code` for convenient reads, but registry is the authority for code uniqueness/history.

### Migration
- No migration for existing data because voucher feature is new.
- Future implementation must create indexes before writes.

## 4. OQ-008 resolution: strict serialization for NEW_CUSTOMER

### Problem
Two concurrent first-order requests can both observe zero prior orders and both consume a NEW_CUSTOMER voucher.

### Recommended mechanism
Use a dedicated `CustomerFirstOrderVoucherBenefit` document with `_id = customerId`.

- Insert this document inside the order creation transaction before consuming a NEW_CUSTOMER voucher.
- Unique `_id` makes the first transaction succeed and the concurrent transaction fail with duplicate key.
- On failure, the concurrent transaction must revalidate eligibility and reject if the customer is no longer eligible.
- If order creation fails, transaction rollback removes the benefit document and usage is not consumed.
- Idempotent retry returns the existing order without inserting another benefit document.

### Why this works
- MongoDB unique constraint serializes the logical "first order benefit" per customer.
- The benefit insert and voucher usage increment occur in the same transaction.
- Rollback preserves consistency.

### Comparison
- Counting prior orders before creation is insufficient under concurrency.
- Distributed lock is more complex and unnecessary.
- Unique benefit document is simpler and fits existing transaction model.

## 5. Concurrency for usage limits

- Total usage: conditional update `usedCount < usageLimit`.
- Per-customer usage: dedicated `VoucherCustomerUsage` document with atomic conditional increment.
- NEW_CUSTOMER: dedicated `CustomerFirstOrderVoucherBenefit` document.

All consumption occurs inside the order creation transaction.

## 6. Integration with existing order flow

- Quote validates and calculates discount, but does not consume usage.
- Order creation recomputes quote and validates voucher again.
- Voucher usage increment occurs after order is created and before transaction commit.
- Payment amount due uses discounted total.
- If any step fails, transaction rollback prevents partial usage.

## 7. Reporting

- Discount is stored in order snapshot.
- Usage status can be derived from Order/Payment status.
- No usage refund on cancellation, expiration, or payment failure.