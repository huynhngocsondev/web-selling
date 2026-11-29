# Feature 013 – Voucher Management: Technical Plan

## 1. Technical context

Feature 013 adds voucher management and discount application to the existing checkout/order flow. The implementation must preserve backend authority, transactional consistency, idempotency, immutable order snapshots, and existing feature behavior.

## 2. Architecture and integration points

### Backend
- New `Voucher` model.
- New usage tracking models:
  - `VoucherUsage`
  - `VoucherCustomerUsage`
  - `CustomerFirstOrderVoucherBenefit`
- Extend `Order` schema with voucher snapshot fields.
- Extend checkout quote service to validate and calculate discount.
- Extend order creation to consume usage atomically.
- Admin voucher routes and services.

### Frontend
- Admin voucher management page.
- Checkout voucher code input.
- Quote summary discount display.

### Integration
- `quote-service.ts`
- `order-service.ts`
- `payment-intent-service.ts`
- `Order` model
- Admin routes/navigation

## 3. Technical decisions

### OQ-007
- Stable `_id` is voucher identity.
- `code` is mutable but normalized uppercase.
- `previousCodes` prevents reuse.
- Unique indexes on `code` and `previousCodes`.

### OQ-008
- Use unique `CustomerFirstOrderVoucherBenefit` document per customer.
- Insert inside order creation transaction.
- Duplicate key means another request won the benefit.

### Usage limits
- Total: conditional increment on `Voucher.usedCount`.
- Per-customer: conditional increment on `VoucherCustomerUsage.count`.
- NEW_CUSTOMER: unique benefit document.

### Discount
- Backend-only calculation.
- Fixed amount capped to eligible subtotal.
- Percentage capped by maxDiscount.

### Snapshot
- Store voucher code, discount, applied line references.
- Immutable after order creation.

## 4. Security and consistency

- ADMIN-only management.
- CUSTOMER can apply valid voucher only.
- STAFF cannot manage vouchers.
- CSRF for management endpoints.
- Backend revalidates voucher at order creation.
- All consumption inside transaction.
- Rollback prevents partial usage.

## 5. Testing strategy

- Unit tests for discount calculation.
- Integration tests for quote, order creation, idempotency, concurrency.
- Admin auth tests.
- Edge case tests for expired, inactive, min order, no eligible lines, race conditions.
- Regression tests for existing checkout/order/payment.

## 6. Risks and mitigations

- Concurrency: use unique documents and conditional updates.
- Code identity: use stable `_id` and previous code history.
- Report consistency: store discount in order snapshot.
- Scope creep: implement only specified applicability and discount types.

## 7. Requirement mapping

This plan covers FR-001 to FR-029, NFR-001 to NFR-011, BR-001 to BR-027, AC-001 to AC-025, and EC-001 to EC-027.