# Feature 013 – Voucher Management

## 1. Overview

Feature 013 introduces voucher management for discounting eligible merchandise in an order. A voucher can be applied by a customer during checkout. The backend is the sole authority for voucher validity, discount calculation, usage consumption, and order total calculation.

This feature is outside the previously confirmed project scope and requires the business decisions recorded in Phase 02.

## 2. Business objectives

- Allow ADMIN to create and manage discount vouchers.
- Allow CUSTOMER to apply one valid voucher to one order.
- Preserve order financial snapshot immutability.
- Prevent duplicate usage, overuse, and inconsistent payment totals.
- Keep voucher changes from affecting existing orders.

## 3. Actors

- ADMIN: creates, edits, activates, deactivates vouchers.
- CUSTOMER: applies a valid voucher during checkout.
- STAFF: no voucher management permission.
- System: validates voucher, calculates discount, consumes usage, stores snapshot.

## 4. Functional requirements

- FR-001: ADMIN can create a voucher with code, name, discount type, discount value, applicability, customer eligibility, minimum order value, maximum discount, usage limit, start date, end date, and status.
- FR-002: ADMIN can edit an existing voucher.
- FR-003: ADMIN can activate or deactivate a voucher.
- FR-004: System must reject creation of a voucher with a duplicate code.
- FR-005: CUSTOMER can apply at most one voucher to one order.
- FR-006: System must validate voucher at quote time and again at order creation time.
- FR-007: System must calculate discount on the backend only.
- FR-008: System must store voucher code and discount amount in the order snapshot.
- FR-009: System must consume voucher usage only when an order is created successfully.
- FR-010: System must not consume voucher usage during quote.
- FR-011: System must not consume voucher usage if order creation fails.
- FR-012: System must prevent duplicate usage when an order creation request is retried.
- FR-013: System must not refund voucher usage when an order is cancelled, expired, or payment fails.
- FR-014: System must enforce customer eligibility before voucher application.
- FR-015: System must enforce product/category applicability and deduplicate eligible order lines.
- FR-016: System must enforce usage limits atomically.
- FR-017: System must return clear, machine-readable errors for invalid voucher usage.
- FR-018: ADMIN UI must allow voucher list, create, edit, activate, and deactivate.
- FR-019: Customer checkout UI must allow voucher code entry and display discount and total.
- FR-020: Quote response must include discount amount, voucher code, voucher reference, and discounted total.
- FR-021: Voucher code must be normalized to uppercase and validated for allowed characters and length.
- FR-022: Voucher status transitions must be explicit: ACTIVE to INACTIVE and INACTIVE to ACTIVE are allowed; EXPIRED is determined by date and cannot be manually set.
- FR-023: Voucher management changes must record actor and timestamp for auditability.
- FR-024: Voucher application endpoints must be protected against excessive code attempts.
- FR-025: System must support an optional per-customer usage limit; null means no per-customer limit, and a non-null value must be a positive integer.
- FR-026: System must evaluate NEW_CUSTOMER eligibility and voucher usage consumption atomically per customer so that concurrent first orders cannot both receive the benefit.
- FR-027: Order voucher snapshot must store voucher code, discount amount, and references to applied order lines, including product reference, quantity, eligible line subtotal, and discount allocation where applicable.
- FR-028: Admin edits must apply only to future voucher usage and must not alter existing order snapshots, usage history, or used count.
- FR-029: System must record voucher usage at order creation and allow reporting to distinguish consumed-unpaid, paid, failed, cancelled, and expired states through Order/Payment status without releasing usage.

## 5. Non-functional requirements

- NFR-001: Voucher validity and discount calculation must be performed by backend.
- NFR-002: Usage consumption must be atomic and transaction-safe.
- NFR-003: Retry must be idempotent.
- NFR-004: Order financial snapshot must remain immutable after voucher edits.
- NFR-005: Unauthorized users must not manage vouchers.
- NFR-006: Concurrent last-usage races must be handled without overuse.
- NFR-007: Admin voucher management must use CSRF protection.
- NFR-008: Money values must use integer VND.
- NFR-009: Voucher management changes must be auditable by actor and timestamp.
- NFR-010: Voucher application attempts must be rate-limited or otherwise protected against abuse.
- NFR-011: NEW_CUSTOMER eligibility and voucher usage consumption must be serialized or otherwise made atomic per customer.

## 6. Business rules

- BR-001: One order may use at most one voucher.
- BR-002: Supported discount types are PERCENTAGE and FIXED_AMOUNT.
- BR-003: Applicability types are ALL, CATEGORY, PRODUCT, and MIXED.
- BR-004: MIXED means the union of selected categories and selected products.
- BR-005: An eligible product or line is counted only once.
- BR-006: Customer eligibility types are ALL, NEW_CUSTOMER, and SPECIFIC_CUSTOMERS.
- BR-007: NEW_CUSTOMER means the customer has no order created before the current order creation time.
- BR-008: Cancelled or expired orders count as previously created orders.
- BR-009: Voucher usage is consumed only on successful order creation.
- BR-010: Quote does not consume voucher usage.
- BR-011: Failed order creation does not consume voucher usage.
- BR-012: Retry does not consume voucher usage more than once.
- BR-013: Cancellation does not refund voucher usage.
- BR-014: Expiration does not refund voucher usage.
- BR-015: Payment failure does not refund voucher usage.
- BR-016: Admin edits apply only to future voucher usage.
- BR-017: Existing order snapshots do not change when a voucher is edited.
- BR-018: Discount applies to eligible merchandise subtotal only, not shipping fee.
- BR-019: Discount cannot exceed eligible merchandise subtotal.
- BR-020: Percentage discount is capped by maxDiscount when configured.
- BR-021: Voucher validity is checked at quote time and order creation time.
- BR-022: FIXED_AMOUNT discount is capped to eligible merchandise subtotal.
- BR-023: Per-customer usage limit is optional; null means no per-customer limit.
- BR-024: NEW_CUSTOMER eligibility is granted to at most one first order per customer.
- BR-025: Order voucher snapshot is immutable and includes applied order line references.
- BR-026: Admin edits apply only to future usage and do not change usage history or used count.
- BR-027: Voucher usage status is recorded at order creation; payment status is derived separately from Order/Payment.

## 7. Voucher lifecycle

- A voucher has status ACTIVE, INACTIVE, or EXPIRED.
- A voucher has start and end dates.
- A voucher may be deactivated by ADMIN.
- Expiry is determined by current time compared with end date.
- Editing a voucher does not alter existing orders.

## 8. Discount calculation

- PERCENTAGE: discount = eligibleSubtotal * percentage / 100, capped by maxDiscount if configured.
- FIXED_AMOUNT: discount = fixed value.
- Discount is calculated by backend from official product prices.
- Discount cannot exceed eligible merchandise subtotal.
- Total = subtotal + shippingFee - discount.

## 9. Product applicability

- ALL applies to all merchandise lines.
- CATEGORY applies to lines whose product belongs to a selected category.
- PRODUCT applies to selected products.
- MIXED applies to the union of selected categories and selected products.
- Eligible lines are deduplicated by product/variant.

## 10. Customer eligibility

- ALL allows any customer.
- NEW_CUSTOMER allows only customers with no previously created order.
- SPECIFIC_CUSTOMERS allows only listed customers.
- Cancelled and expired orders count as previously created orders.

## 11. Usage consumption

- Usage is consumed only on successful order creation.
- Quote does not consume usage.
- Failed order creation does not consume usage.
- Retry does not consume usage more than once.
- Cancellation, expiration, and payment failure do not refund usage.

## 12. Usage limits

- usageLimit is the total allowed successful uses.
- Consumption is atomic.
- If usageLimit is reached, voucher application fails.
- Concurrent requests cannot exceed usageLimit.

## 13. Checkout integration

- Checkout quote may include a voucher code.
- Backend validates voucher and calculates discount.
- Quote response includes discount and total.
- Quote does not consume usage.
- Voucher code and discount are included in quote fingerprint.

## 14. Order integration

- Order creation recomputes quote and validates voucher.
- Order stores voucher code and discount amount.
- Order creation consumes voucher usage.
- Retry returns existing order without additional usage consumption.
- Order snapshot remains immutable after voucher edits.

## 15. Payment integration

- Payment amount due equals discounted order total.
- Voucher does not change payment method or deadlines.
- Payment failure does not refund voucher usage.

## 16. Cancellation and expiration

- Cancellation does not refund voucher usage.
- Expiration does not refund voucher usage.
- Payment failure does not refund voucher usage.

## 17. Snapshot and history

- Order stores voucher code, discount amount, and references to applied order lines.
- Applied order line references include product reference, quantity, eligible line subtotal, and discount allocation where applicable.
- Existing orders are not changed by voucher edits.
- Historical reporting uses stored order values.
- Order voucher snapshot is immutable after order creation.

## 18. Authorization

- ADMIN can manage vouchers.
- CUSTOMER can apply valid vouchers.
- STAFF cannot manage vouchers.
- Voucher management endpoints require CSRF protection.

## 19. Edge cases

- EC-001: Voucher expired -> reject with expired error.
- EC-002: Voucher not started -> reject with not-started error.
- EC-003: Voucher inactive -> reject.
- EC-004: Duplicate voucher code -> reject on creation.
- EC-005: Order below minimum value -> reject.
- EC-006: No eligible product -> reject.
- EC-007: Product belongs to multiple selected categories -> count once.
- EC-008: MIXED scope contains duplicates -> deduplicate.
- EC-009: Percentage exceeds maxDiscount -> cap discount.
- EC-010: Fixed discount exceeds eligible subtotal -> discount is capped to eligible subtotal.
- EC-011: New customer has cancelled order -> not eligible.
- EC-012: Usage limit reached -> reject.
- EC-013: Race on last usage -> one succeeds, one fails.
- EC-014: Concurrent same-customer requests -> no duplicate usage.
- EC-015: Retry order creation -> no duplicate usage.
- EC-016: Transaction rollback -> usage not consumed.
- EC-017: Admin edits voucher during checkout -> order creation validates latest voucher.
- EC-018: Admin disables voucher after quote -> order creation fails if invalid.
- EC-019: Product or category changes -> eligibility evaluated at order creation; old orders unchanged.
- EC-020: Order expires -> no usage refund.
- EC-021: Payment fails -> no usage refund.
- EC-022: Shipping fee changes -> discount unchanged; total recalculated.
- EC-023: Per-customer limit reached -> reject even if total usage remains.
- EC-024: Concurrent first orders for same customer -> only one receives NEW_CUSTOMER benefit.
- EC-025: Admin changes voucher code -> old code is not reused in a conflicting way.
- EC-026: Usage remains consumed for cancelled, expired, and failed-payment orders.
- EC-027: Reporting classifies usage by Order/Payment status without releasing usage.

## 20. Error scenarios

- Invalid voucher code.
- Voucher not found.
- Voucher expired or not started.
- Voucher inactive.
- Customer not eligible.
- No eligible merchandise.
- Order below minimum value.
- Usage limit reached.
- Discount exceeds eligible subtotal.
- Unauthorized management attempt.
- CSRF failure.

## 21. Acceptance criteria

- AC-001: Given an active valid voucher, when a customer applies it at checkout, then quote shows discount and discounted total.
- AC-002: Given a successful order with a voucher, when the order is created, then usage count increases by exactly one.
- AC-003: Given a retried order creation with the same idempotency key, when the retry succeeds, then usage count does not increase again.
- AC-004: Given a cancelled order with a voucher, when cancellation completes, then voucher usage remains consumed.
- AC-005: Given an expired order with a voucher, when expiration completes, then voucher usage remains consumed.
- AC-006: Given a failed payment for an order with a voucher, when payment fails, then voucher usage remains consumed.
- AC-007: Given an admin edits a voucher, when an existing order using that voucher is viewed, then its discount snapshot remains unchanged.
- AC-008: Given a voucher usage limit of one, when two customers apply concurrently, then only one order succeeds.
- AC-009: Given a voucher with customer eligibility NEW_CUSTOMER, when a customer with a prior cancelled order applies it, then application is rejected.
- AC-010: Given a voucher with percentage discount and maxDiscount, when eligible subtotal is large, then discount is capped.
- AC-011: Given a voucher with applicability MIXED, when a product matches both category and product, then it is discounted only once.
- AC-012: Given a non-admin user, when they attempt voucher management, then the request is rejected.
- AC-013: Given an expired voucher, when a customer applies it, then application is rejected with an expired error.
- AC-014: Given a voucher that has not started, when a customer applies it, then application is rejected with a not-started error.
- AC-015: Given an inactive voucher, when a customer applies it, then application is rejected.
- AC-016: Given an order below the voucher minimum value, when a customer applies it, then application is rejected.
- AC-017: Given a voucher with no eligible merchandise, when a customer applies it, then application is rejected.
- AC-018: Given a transaction rollback after voucher validation, when order creation fails, then voucher usage is not consumed.
- AC-019: Given an admin disables a voucher after a valid quote, when order creation occurs, then order creation fails if the voucher is invalid.
- AC-020: Given a shipping fee change after a valid quote, when order creation occurs, then merchandise discount remains unchanged and total is recalculated.
- AC-021: Given a fixed discount greater than eligible subtotal, when a customer applies the voucher, then discount is capped to eligible subtotal.
- AC-022: Given a per-customer limit, when the same customer exceeds it, then application is rejected.
- AC-023: Given two concurrent first-order requests for the same customer, when both use a NEW_CUSTOMER voucher, then only one order receives the benefit.
- AC-024: Given an order with a voucher, when the order is viewed later, then applied order line references and discount allocation remain unchanged.
- AC-025: Given a cancelled, expired, or failed-payment order with a voucher, when reporting usage, then usage remains consumed and status is derived from Order/Payment.

## 22. Dependencies

- Checkout quote service.
- Order creation transaction.
- Payment amount calculation.
- Inventory reservation transaction.
- Admin authentication and authorization.
- Catalog product/category data.

## 23. Constraints

- Backend is the sole authority for voucher validity and discount.
- One voucher per order.
- No usage refund on cancellation, expiration, or payment failure.
- Order snapshot is immutable.
- Integer VND only.

## 24. Out of scope

- Free shipping voucher type.
- Voucher applying to shipping fee.
- Multi-voucher stacking.
- Automatic voucher generation.
- Customer-specific voucher UI beyond code entry.
- Reporting changes beyond storing order discount.

## 25. Open Questions

- OQ-007: If voucher code is changed, how should code identity and history be represented without reusing the old code in a conflicting way?
- OQ-008: What is the exact technical serialization mechanism for NEW_CUSTOMER and usage limits in the current MongoDB/transaction implementation?