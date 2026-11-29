# Feature 013 – Voucher Management: Tasks

Trạng thái cập nhật 29/11/2026 sau khi chạy lại gates trên working tree hiện tại. Đây là bản ghi implementation/kiểm tra, không phải owner decision mới. Bằng chứng chi tiết tại `docs/STATUS.md` mục “Feature 013”.

## Phase 1 – Data model and indexes

- [x] T001 Create Voucher model with fields and validation — `server/src/models/Voucher.ts`.
- [x] T002 Create VoucherCodeRegistry model with unique code — `server/src/models/VoucherCodeRegistry.ts`.
- [x] T003 Create VoucherUsage model with unique orderId — `server/src/models/VoucherUsage.ts`.
- [x] T004 Create VoucherCustomerUsage model — `server/src/models/VoucherCustomerUsage.ts`.
- [x] T005 Create CustomerFirstOrderVoucherBenefit model — `server/src/models/CustomerFirstOrderVoucherBenefit.ts`.
- [x] T006 Extend Order schema with voucher snapshot fields — `server/src/models/Order.ts`.
- [x] T007 Add indexes and constraints — `Voucher.init()`/registry/usage/benefit được dựng trong integration lifecycle.

## Phase 2 – Backend domain and services

- [x] T008 Implement voucher normalization and validation service — `server/src/vouchers/voucher-service.ts`.
- [x] T009 Implement voucher CRUD service — `voucher-service.ts` + `voucher-admin-service.ts`.
- [x] T010 Implement code change registry handling — `changeVoucherCode`, registry `CURRENT`/`HISTORICAL`.
- [x] T011 Implement applicability scope matching — ALL/CATEGORY/PRODUCT/MIXED, dedupe line.
- [x] T012 Implement customer eligibility checks — ALL/NEW_CUSTOMER/SPECIFIC_CUSTOMERS.
- [x] T013 Implement discount calculation — `server/test/unit/voucher-discount.test.ts`.
- [x] T014 Implement usage limit enforcement — transaction + unique index, integration concurrency.
- [x] T015 Implement NEW_CUSTOMER atomic benefit handling — benefit unique trong transaction tạo order.

## Phase 3 – Checkout and order integration

- [x] T016 Extend checkout validation with voucherCode — `server/src/checkout/checkout-validation.ts`.
- [x] T017 Extend quote service to validate and calculate voucher discount — `server/src/checkout/quote-service.ts`.
- [x] T018 Include voucher in quote fingerprint — fingerprint khác nhau khi đổi voucher.
- [x] T019 Extend order creation to revalidate voucher — `server/src/orders/order-service.ts`.
- [x] T020 Consume voucher usage in order transaction — rollback khi tạo đơn lỗi.
- [x] T021 Store voucher snapshot in Order — gồm `orderItemId` thật của dòng Order.
- [x] T022 Ensure payment amount uses discounted total — payment `amountDueVnd` = `totalVnd`.
- [x] T023 Handle idempotent retry without duplicate usage — replay cùng fingerprint/key.

## Phase 4 – Admin API and UI

- [x] T024 Create admin voucher routes — `server/src/routes/admin-vouchers.ts`.
- [x] T025 Implement admin voucher list/create/edit/status — CSRF + ADMIN guard, audit `createdBy`/`updatedBy`.
- [x] T026 Add admin navigation and route — `client/src/layouts/admin-navigation.ts`, `/admin/vouchers`.
- [x] T027 Implement AdminVouchersPage — create/edit dùng chung dialog.
- [x] T028 Implement search/filter/pagination — status/type/q, phân trang.

## Phase 5 – Customer UI

- [x] T029 Add voucher input to CheckoutPage — `client/src/checkout/CheckoutPage.tsx`.
- [x] T030 Extend CheckoutQuoteResponse and API client — `client/src/api.ts`.
- [x] T031 Display discount in CheckoutQuoteSummary — `client/src/checkout/CheckoutQuoteSummary.tsx`.
- [x] T032 Handle voucher errors in checkout — live error, không giả báo áp dụng thành công.
- [x] T032a Display voucher snapshot in CUSTOMER order detail summary — `client/src/orders/OrderDetailPage.tsx`.

## Phase 6 – Tests

- [x] T033 Unit tests for discount calculation — server unit **236/236**, trong đó voucher discount PASS.
- [x] T034 Unit tests for scope matching — cùng suite unit voucher.
- [x] T035 Integration tests for voucher CRUD and authorization — `checkout-voucher-lifecycle.test.ts`.
- [x] T036 Integration tests for quote and order creation — cùng file lifecycle.
- [x] T037 Integration tests for usage limits and concurrency — `checkout-voucher-concurrency.test.ts`.
- [x] T038 Integration tests for NEW_CUSTOMER concurrency — concurrent benefit ≥ 1 thắng.
- [x] T039 Integration tests for idempotency and rollback — lifecycle + concurrency.
- [x] T040 Integration tests for code change/history — registry history, snapshot cũ không đổi.
- [x] T041 Frontend tests for checkout and admin UI — client **70/70**, `client/test/voucher-forms.test.ts`.
- [x] T042 Regression tests for checkout/orders/payments — full checkout integration + `order-momo-delivery-resolution.test.ts` 4/4.

## Phase 7 – Quality and documentation

- [x] T043 Run typecheck/build/tests — server/client typecheck, build, unit, integration checkout; `git diff --check`.
- [x] T044 Update docs/STATUS.md — mục Feature 013 ở đầu file.
- [x] T045 Final audit against spec — đối chiếu FR-001…FR-029/NFR-001…NFR-011; FR-024/NFR-010 xử lý ở T046.
- [x] T046 Protect voucher code attempts (FR-024/NFR-010) — `server/src/vouchers/voucher-rate-limit.ts`, 30 lần/15 phút/CUSTOMER cho quote + order; integration test “rate limited per customer” PASS.
