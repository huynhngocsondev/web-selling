# Danh sách API backend

175 cặp method + đường dẫn được đăng ký tường minh trong 27 nhóm Express. Đối chiếu router ngày 15/12/2026. Địa chỉ local mặc định: `http://localhost:3000`; ví dụ: [GET /api/health](http://localhost:3000/api/health).

Thay tham số bắt đầu bằng `:` bằng giá trị thật. Mỗi nhóm có liên kết đến mã xử lý để xem quyền, tham số và dữ liệu gửi lên. Các API có kiểm tra phiên, quyền hoặc cấu hình vẫn yêu cầu đúng điều kiện; danh sách này không gọi thử giao dịch.

## /api — health (2)

[Mã xử lý](../server/src/routes/health.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/health` |
| GET | `/api/health/database` |

## /api/auth (8)

[Mã xử lý](../server/src/routes/auth.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/auth/csrf` |
| POST | `/api/auth/register` |
| POST | `/api/auth/login` |
| GET | `/api/auth/me` |
| POST | `/api/auth/change-password` |
| GET | `/api/auth/customer/default-shipping-address` |
| PUT | `/api/auth/customer/default-shipping-address` |
| POST | `/api/auth/logout` |

## /api/auth/admin (3)

[Mã xử lý](../server/src/routes/admin-users.ts)

| Method | Endpoint |
|---|---|
| POST | `/api/auth/admin/staff` |
| GET | `/api/auth/admin/accounts` |
| PATCH | `/api/auth/admin/accounts/:userId/status` |

## /api/catalog (6)

[Mã xử lý](../server/src/routes/catalog.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/catalog/images/:imageId` |
| GET | `/api/catalog/categories` |
| GET | `/api/catalog/products` |
| GET | `/api/catalog/products/by-id/:productId` |
| GET | `/api/catalog/products/:slug/reviews` |
| GET | `/api/catalog/products/:slug` |

## /api/admin/catalog (22)

[Mã xử lý](../server/src/routes/admin-catalog.ts)

| Method | Endpoint |
|---|---|
| POST | `/api/admin/catalog/images` |
| DELETE | `/api/admin/catalog/images/:imageId` |
| GET | `/api/admin/catalog/categories` |
| GET | `/api/admin/catalog/categories/selectable` |
| GET | `/api/admin/catalog/categories/archived` |
| GET | `/api/admin/catalog/categories/:categoryId/archive-preview` |
| GET | `/api/admin/catalog/lifecycle-events` |
| POST | `/api/admin/catalog/categories` |
| PATCH | `/api/admin/catalog/categories/:categoryId` |
| POST | `/api/admin/catalog/categories/:categoryId/archive` |
| POST | `/api/admin/catalog/categories/:categoryId/restore` |
| GET | `/api/admin/catalog/products` |
| POST | `/api/admin/catalog/products` |
| GET | `/api/admin/catalog/products/:productId` |
| PATCH | `/api/admin/catalog/products/:productId` |
| POST | `/api/admin/catalog/products/:productId/archive` |
| POST | `/api/admin/catalog/products/:productId/restore` |
| GET | `/api/admin/catalog/variants` |
| POST | `/api/admin/catalog/products/:productId/variants` |
| PATCH | `/api/admin/catalog/variants/:variantId` |
| POST | `/api/admin/catalog/variants/:variantId/archive` |
| POST | `/api/admin/catalog/variants/:variantId/restore` |

## /api/admin/inventory (33)

[Mã xử lý](../server/src/routes/admin-inventory.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/inventory/cost-balances` |
| GET | `/api/admin/inventory/cost-valuations` |
| POST | `/api/admin/inventory/cost-valuations` |
| GET | `/api/admin/inventory/in-transit` |
| GET | `/api/admin/inventory/return-handling` |
| POST | `/api/admin/inventory/return-handling/:requestId` |
| GET | `/api/admin/inventory/balances` |
| GET | `/api/admin/inventory/movements` |
| GET | `/api/admin/inventory/receipts` |
| GET | `/api/admin/inventory/issues` |
| GET | `/api/admin/inventory/issues/:issueId` |
| POST | `/api/admin/inventory/issues` |
| PATCH | `/api/admin/inventory/issues/:issueId` |
| POST | `/api/admin/inventory/issues/:issueId/post` |
| POST | `/api/admin/inventory/issues/:issueId/cancel` |
| GET | `/api/admin/inventory/receipts/:receiptId` |
| POST | `/api/admin/inventory/receipts` |
| PATCH | `/api/admin/inventory/receipts/:receiptId` |
| POST | `/api/admin/inventory/receipts/:receiptId/approve-price` |
| POST | `/api/admin/inventory/receipts/:receiptId/post` |
| POST | `/api/admin/inventory/receipts/:receiptId/cancel` |
| GET | `/api/admin/inventory/opening-balances` |
| GET | `/api/admin/inventory/opening-balances/:voucherId` |
| POST | `/api/admin/inventory/opening-balances` |
| PATCH | `/api/admin/inventory/opening-balances/:voucherId` |
| POST | `/api/admin/inventory/opening-balances/:voucherId/post` |
| POST | `/api/admin/inventory/opening-balances/:voucherId/cancel` |
| GET | `/api/admin/inventory/adjustments` |
| GET | `/api/admin/inventory/adjustments/:adjustmentId` |
| POST | `/api/admin/inventory/adjustments` |
| PATCH | `/api/admin/inventory/adjustments/:adjustmentId` |
| POST | `/api/admin/inventory/adjustments/:adjustmentId/post` |
| POST | `/api/admin/inventory/adjustments/:adjustmentId/cancel` |

## /api/admin/reports (2)

[Mã xử lý](../server/src/routes/admin-reports.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/reports/business` |
| GET | `/api/admin/reports/business/missing-cost` |

## /api/admin/dashboard (1)

[Mã xử lý](../server/src/routes/admin-dashboard.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/dashboard` |

## /api/staff/inventory (16)

[Mã xử lý](../server/src/routes/staff-inventory.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/staff/inventory/return-handling` |
| POST | `/api/staff/inventory/return-handling/:requestId` |
| GET | `/api/staff/inventory/balances` |
| GET | `/api/staff/inventory/movements` |
| GET | `/api/staff/inventory/receipts` |
| GET | `/api/staff/inventory/issues` |
| GET | `/api/staff/inventory/issues/:issueId` |
| POST | `/api/staff/inventory/issues` |
| PATCH | `/api/staff/inventory/issues/:issueId` |
| POST | `/api/staff/inventory/issues/:issueId/post` |
| POST | `/api/staff/inventory/issues/:issueId/cancel` |
| GET | `/api/staff/inventory/receipts/:receiptId` |
| POST | `/api/staff/inventory/receipts` |
| PATCH | `/api/staff/inventory/receipts/:receiptId` |
| POST | `/api/staff/inventory/receipts/:receiptId/post` |
| POST | `/api/staff/inventory/receipts/:receiptId/cancel` |

## /api/cart (4)

[Mã xử lý](../server/src/routes/cart.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/cart` |
| PUT | `/api/cart/items` |
| PUT | `/api/cart/items/:variantId` |
| DELETE | `/api/cart/items/:variantId` |

## /api/customer/wishlist (4)

[Mã xử lý](../server/src/routes/customer-wishlist.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/customer/wishlist` |
| GET | `/api/customer/wishlist/status` |
| PUT | `/api/customer/wishlist/:productId` |
| DELETE | `/api/customer/wishlist/:productId` |

## /api/customer/recently-viewed (5)

[Mã xử lý](../server/src/routes/customer-recently-viewed.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/customer/recently-viewed` |
| POST | `/api/customer/recently-viewed/view` |
| DELETE | `/api/customer/recently-viewed` |
| DELETE | `/api/customer/recently-viewed/:productId` |
| POST | `/api/customer/recently-viewed/merge` |

## /api/customer/reviews (7)

[Mã xử lý](../server/src/routes/customer-reviews.ts)

| Method | Endpoint |
|---|---|
| POST | `/api/customer/reviews/images` |
| GET | `/api/customer/reviews/helpful` |
| GET | `/api/customer/reviews/eligibility` |
| GET | `/api/customer/reviews` |
| POST | `/api/customer/reviews/:reviewId/helpful` |
| POST | `/api/customer/reviews` |
| PATCH | `/api/customer/reviews/:reviewId` |

## /api/admin/reviews (2)

[Mã xử lý](../server/src/routes/admin-reviews.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/reviews` |
| PATCH | `/api/admin/reviews/:reviewId/review` |

## /api/checkout (4)

[Mã xử lý](../server/src/routes/checkout.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/checkout/localities` |
| GET | `/api/checkout/wards` |
| GET | `/api/checkout/payment-capabilities` |
| POST | `/api/checkout/quote` |

## /api/admin/shipping (6)

[Mã xử lý](../server/src/routes/admin-shipping.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/shipping/groups` |
| POST | `/api/admin/shipping/groups` |
| PATCH | `/api/admin/shipping/groups/:groupId` |
| GET | `/api/admin/shipping/localities` |
| POST | `/api/admin/shipping/rates` |
| PATCH | `/api/admin/shipping/rates/:rateId` |

## /api/admin/vouchers (4)

[Mã xử lý](../server/src/routes/admin-vouchers.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/vouchers` |
| POST | `/api/admin/vouchers` |
| PATCH | `/api/admin/vouchers/:voucherId` |
| PATCH | `/api/admin/vouchers/:voucherId/status` |

## /api/orders (9)

[Mã xử lý](../server/src/routes/orders.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/orders` |
| POST | `/api/orders` |
| POST | `/api/orders/:orderId/payment-attempts` |
| POST | `/api/orders/:orderId/local-simulator/actions` |
| GET | `/api/orders/:orderId` |
| POST | `/api/orders/:orderId/cancel` |
| GET | `/api/orders/:orderId/payment-link` |
| POST | `/api/orders/:orderId/return-requests` |
| GET | `/api/orders/:orderId/return-requests` |

## /api/return-evidence (2)

[Mã xử lý](../server/src/routes/return-evidence.ts)

| Method | Endpoint |
|---|---|
| POST | `/api/return-evidence` |
| GET | `/api/return-evidence/:id` |

## /api/refund-evidence (1)

[Mã xử lý](../server/src/routes/refund-evidence.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/refund-evidence/:id` |

## /api/admin/orders (11)

[Mã xử lý](../server/src/routes/orders.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/orders` |
| GET | `/api/admin/orders/:orderId` |
| PATCH | `/api/admin/orders/:orderId/status` |
| POST | `/api/admin/orders/:orderId/delivery-failure` |
| GET | `/api/admin/orders/:orderId/failed-delivery-returns` |
| POST | `/api/admin/orders/:orderId/failed-delivery-returns` |
| POST | `/api/admin/orders/:orderId/found-delivery-returns` |
| POST | `/api/admin/orders/:orderId/delivery-losses` |
| GET | `/api/admin/orders/:orderId/cod-delivery-reconciliation` |
| POST | `/api/admin/orders/:orderId/cod-delivery-loss` |
| POST | `/api/admin/orders/:orderId/cod-delivery-found` |

## /api/admin/payments (4)

[Mã xử lý](../server/src/routes/admin-payments.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/payments` |
| GET | `/api/admin/payments/:paymentId` |
| POST | `/api/admin/payments/:paymentId/reconciliations` |
| POST | `/api/admin/payments/:paymentId/vnpay-exception-refunds` |

## /api/admin/refunds (7)

[Mã xử lý](../server/src/routes/admin-refunds.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/refunds` |
| GET | `/api/admin/refunds/records` |
| GET | `/api/admin/refunds/workspace` |
| GET | `/api/admin/refunds/orphan-obligations/:id` |
| POST | `/api/admin/refunds/:refundCaseId/evidence` |
| GET | `/api/admin/refunds/:refundCaseId` |
| POST | `/api/admin/refunds/:refundCaseId/events` |

## /api/admin/refund-attempts (2)

[Mã xử lý](../server/src/routes/admin-refund-attempts.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/refund-attempts/:kind/:id` |
| POST | `/api/admin/refund-attempts/:kind/:id` |

## /api/admin/return-requests (7)

[Mã xử lý](../server/src/routes/admin-return-requests.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/admin/return-requests` |
| GET | `/api/admin/return-requests/:id` |
| POST | `/api/admin/return-requests/:id/refund-evidence` |
| POST | `/api/admin/return-requests/:id/review` |
| POST | `/api/admin/return-requests/:id/inspect` |
| POST | `/api/admin/return-requests/:id/paid-cancellation-review` |
| POST | `/api/admin/return-requests/:id/refund-transfers` |

## /api/payments/vnpay (2)

[Mã xử lý](../server/src/routes/vnpay.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/payments/vnpay/ipn` |
| GET | `/api/payments/vnpay/return-status` |

## /api — demo (1)

[Mã xử lý](../server/src/routes/demo.ts)

| Method | Endpoint |
|---|---|
| GET | `/api/demo` |
