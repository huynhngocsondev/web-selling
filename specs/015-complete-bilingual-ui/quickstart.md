# Quickstart / manual acceptance — Feature 015

## Static checks

1. `npm run typecheck --workspace client`; `npm test --workspace client`; `npm run build --workspace client`.
2. `git -c core.safecrlf=false diff --check`.
3. So hai bộ key JSON, tìm key trần/chuỗi UI còn cứng trong `client/src`, phân biệt comment/regex/API data. Chạy kiểm khi hết từng slice và ở gate cuối.

## Browser route matrix

| Role | Lối vào → route trọng tâm | Trạng thái cần xem |
|---|---|---|
| Guest | `/`, `/products`, `/products/:slug`, `/cart`, `/login`, `/register`, `/recently-viewed` | loading, empty, review, form validation, login guard |
| CUSTOMER | `/account`, `/wishlist`, `/checkout`, `/orders`, `/orders/:id`, `/payments/vnpay/return` | hủy/trả, PAID/CANCELLED/refund tách, hết hạn, error |
| STAFF | `/staff/inventory` + receipts/issues editor, movements, returns | draft/post/validation/dialog, SKU/qty giữ nguyên |
| ADMIN | `/admin`, catalog/categories/products/reviews, orders/:id, payments/:id, refunds/:id, inventory/opening/adjustments/costs/in-transit, shipping, vouchers, reports | reconcile/refund/stock/status, errors, filters, dialogs |

Mỗi vai trò: mở URL trực tiếp, đổi `vi` ↔ `en`, reload, Back, đăng xuất/hết phiên, kiểm `html.lang`, 360px và bàn phím/focus. Dùng fixture guarded `_test` nếu cần trạng thái dữ liệu; không gọi provider hoặc ghi production. Với backend local không chạy, ghi "chưa kiểm" thay vì PASS. Review các màn hình tài chính để đảm bảo dịch không gộp "đã thu" với "đã hoàn".
