# Feature 013 – Voucher Management Requirements Checklist

Rà lại 29/11/2026: các mục dưới là kiểm tra **độ đầy đủ của spec** (FR-001…FR-029, NFR-001…NFR-011, BR-001…BR-027, AC-001…AC-025, EC-001…EC-027 đều có trong `spec.md`), không phải bằng chứng implementation. Trạng thái code/test tại `tasks.md` và `docs/STATUS.md`; FR-024/NFR-010 được bổ sung `voucher-rate-limit.ts` cùng integration test.

## Requirement completeness

- [x] FR-001 to FR-029 are defined and testable.
- [x] NFR-001 to NFR-011 are defined.
- [x] BR-001 to BR-021 are defined.
- [x] All actors are identified.
- [x] All integration points are identified.

## Business rules

- [x] One voucher per order is enforced.
- [x] Discount types are limited to percentage and fixed amount.
- [x] Applicability types are defined.
- [x] MIXED scope deduplicates eligible lines.
- [x] Customer eligibility rules are defined.
- [x] NEW_CUSTOMER counts cancelled and expired orders.
- [x] Usage consumption rules are defined.
- [x] No usage refund rules are defined.
- [x] Admin edit immutability rules are defined.
- [x] Fixed discount cap rule is defined.
- [x] Optional per-customer limit rule is defined.
- [x] NEW_CUSTOMER strict serialization rule is defined.
- [x] Eligible line reference snapshot rule is defined.
- [x] Admin future-only edit rule is defined.
- [x] Usage/payment status separation rule is defined.

## Functional requirements

- [x] Admin create voucher.
- [x] Admin edit voucher.
- [x] Admin activate/deactivate voucher.
- [x] Duplicate code rejected.
- [x] Customer applies one voucher.
- [x] Quote validates voucher.
- [x] Order creation validates voucher.
- [x] Discount calculated by backend.
- [x] Usage consumed on successful order only.
- [x] Usage not consumed on quote.
- [x] Usage not consumed on failed order.
- [x] Retry does not duplicate usage.
- [x] Customer eligibility enforced.
- [x] Applicability enforced.
- [x] Usage limit enforced atomically.
- [x] Clear errors returned.
- [x] Admin UI management defined.
- [x] Customer checkout UI defined.
- [x] Quote response includes discount.
- [x] Voucher code format validation defined.
- [x] Voucher status transitions defined.
- [x] Voucher management audit metadata defined.
- [x] Voucher application abuse protection defined.

## Security

- [x] Admin-only management.
- [x] Customer can apply valid voucher only.
- [x] Staff cannot manage vouchers.
- [x] CSRF protection for management endpoints.
- [x] Backend authority for calculation.
- [x] No frontend price authority.

## Concurrency

- [x] Last usage race handled.
- [x] Concurrent same-customer requests handled.
- [x] Admin edit during checkout handled.
- [x] Admin disable after quote handled.
- [x] NEW_CUSTOMER race documented.

## Idempotency

- [x] Retry returns existing order.
- [x] Usage not duplicated on retry.
- [x] Quote fingerprint includes voucher.
- [x] Order fingerprint includes voucher.

## Snapshot consistency

- [x] Order stores voucher code.
- [x] Order stores discount amount.
- [x] Existing orders unchanged by voucher edits.
- [x] Payment amount equals discounted total.

## Acceptance criteria

- [x] AC-001 to AC-012 are defined with Given/When/Then.
- [x] Edge cases EC-001 to EC-022 have expected results.

## UI requirements

- [x] Admin voucher management UI requirements defined.
- [x] Customer voucher entry UI requirements defined.
- [x] Discount display requirements defined.

## Integration requirements

- [x] Checkout quote integration defined.
- [x] Order creation integration defined.
- [x] Payment integration defined.
- [x] Catalog applicability integration defined.
- [x] Admin authorization integration defined.