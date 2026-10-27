# Specification Quality Checklist: Giỏ hàng

**Purpose**: Kiểm tra tính đầy đủ và chất lượng của đặc tả trước khi lập kế hoạch
**Created**: 2026-10-22
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] Không biến framework, API hay collection thành yêu cầu nghiệp vụ.
- [x] Tập trung vào lựa chọn của người dùng, quyền sở hữu và hành vi của cart.
- [x] Viết bằng ngôn ngữ người làm nghiệp vụ có thể kiểm tra.
- [x] Các mục bắt buộc của spec đã được điền.

## Requirement Completeness

- [x] Không còn `[NEEDS CLARIFICATION]` trong phạm vi feature đã chốt.
- [x] R-04 được liên kết trực tiếp; quyết định guest, account persistence, merge và role đã ghi rõ.
- [x] Yêu cầu có thể kiểm tra và acceptance scenarios bao phủ add/view/update/remove/merge.
- [x] Success criteria đo được, hướng tới người dùng và không phụ thuộc công nghệ.
- [x] Edge cases bao gồm dữ liệu thay đổi, retry, quyền, lỗi và cạnh tranh.
- [x] Ranh giới cart/checkout/order/payment/inventory và D-01–D-04 được nêu rõ.
- [x] Guest checkout và Q-05 checkout auth được tách khỏi quyết định guest cart.
- [x] Chính sách dòng sau merge khi vượt tồn hoặc catalog không còn khả dụng được owner chốt rõ: giữ nguyên quantity/dòng và gắn status/lý do.
- [x] Cạnh tranh PUT/DELETE với merge có semantics theo thứ tự commit cho cả owner; customer delete trước merge có thể được tiếp nối bởi guest line cùng variant, guest delete trước merge loại đúng guest row, version cũ không ghi đè, và cartId precondition ngăn request của tài khoản cũ ghi vào tài khoản mới.
- [x] Token MERGED/EXPIRED/unknown kể cả sau TTL cleanup không thể rebind; GET reset và mutation stale có kết quả riêng.
- [x] Inactivity timer xác định điểm bắt đầu, renewal/no-op, biên `now >= expiresAt`; thời hạn 30 ngày được owner xác nhận, config default giữ 30.
- [x] Owner decision 2026-10-23 tách rõ add/increase over-stock rejection khỏi khả năng giảm/xóa dòng đang over-stock và merge giữ nguyên quantity.
- [x] Stock failure quantities có nguồn backend, decimal string/null; unknown không bị đổi thành 0; không tạo reservation hoặc inventory write.
- [x] Header drawer phân biệt loading/empty/error/content, mở không đổi URL, chỉ “Xem giỏ hàng” điều hướng `/cart`, và direct/reload giữ nguyên.
- [x] `/cart` summary hai cột desktop/stack mobile nêu exclusions và không hàm ý shipping/final total/checkout.
- [x] `/cart` quantity draft, một batch Save atomic, disabled rules, saved-total notice, errors/conflict and per-line draft preservation on delete are testable.
- [x] Unsaved drafts reuse shared route/history guard and beforeunload warning; no new navigation guard is introduced.
- [x] Batch-save request binds server owner/cart/version, updates all changed lines atomically, increments version once and never writes a partial cart.
- [x] +/-/input/Enter/blur are draft-only; one button saves all dirty lines, and success/error/conflict/delete preserve the specified draft behavior.

## Feature Readiness

- [x] Ma trận guest/CUSTOMER/STAFF/ADMIN đã rõ, backend authorization được yêu cầu.
- [x] User scenarios bao phủ guest, CUSTOMER persistence, merge và giá/trạng thái hiện hành.
- [x] Không tuyên bố cart tạo order, giữ hàng hoặc chốt giá.
- [x] Assumptions/technical choices được phân biệt với quyết định owner.
- [x] Điểm vào `/cart` và StorefrontLayout được ghi nhận để nối vào luồng storefront.

## Notes

- 28/28 tiêu chí chất lượng đạt sau owner clarification ngày 2026-10-23. Implementation evidence và process/baseline limitation được theo dõi riêng trong `tasks.md`/STATUS.
- Guest cart không đồng bộ đa thiết bị; server storage/token được chọn trong plan. `GUEST_CART_INACTIVITY_DAYS` default 30 theo xác nhận owner; 24 giờ giữ tombstone sau merge chỉ là đề xuất cleanup kỹ thuật.
- Guest checkout vẫn chưa được xác nhận và không thuộc feature 006.
