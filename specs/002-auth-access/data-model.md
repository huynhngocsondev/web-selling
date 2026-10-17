# Data Model: Xác thực và phân quyền

Mọi trường/index trong tài liệu này là **đề xuất kỹ thuật** để thực hiện `spec.md`; không làm thay đổi yêu cầu nghiệp vụ đã chốt hoặc D-01 đến D-04. Collection account `users` được mô tả trước đó trong `docs/DATABASE.md`; phần dưới cụ thể hóa auth và bổ sung store-managed `sessions`.

## Account (`users`)

Một document cho một tài khoản. ID là định danh public không nhạy cảm, nhưng backend vẫn phải kiểm tra quyền sở hữu thay vì coi ID bí mật.

| Field | Type | Required / default | Constraint / notes |
|---|---|---|---|
| `_id` | ObjectId | Có / generated | ID account; không dùng làm bearer credential. |
| `email` | String | Có | Canonical form: trim và lowercase; unique index. Không áp dụng quy tắc riêng của Gmail/provider như strip `+tag`. |
| `passwordHash` | String | Có | Argon2id PHC string; không password rõ, không trả về API. |
| `displayName` | String | Có | Tên hiển thị; validate length/control characters. |
| `role` | Enum | Có | `CUSTOMER`, `STAFF`, `ADMIN`. Chỉ server tạo/sửa; public registration ép CUSTOMER. |
| `isActive` | Boolean | Có / `true` | Mọi protected request kiểm tra giá trị hiện hành. Disable không xóa account. |
| `isInitialAdmin` | Boolean | Có / `false` | Marker kỹ thuật bất biến chỉ bootstrap CLI gán cho ADMIN đầu tiên. Không xóa khi account bị disable. |
| `authVersion` | Integer | Có / `0` | Counter không trả ra UI/API. Tăng atomically mỗi khi trạng thái active của CUSTOMER/STAFF đổi; session ghi nhận version lúc login và phải khớp để còn hiệu lực. |
| `createdAt`, `updatedAt` | Date UTC | Có | Create/update timestamps. |

Không đưa `passwordHash`, raw password, session ID, CSRF token hoặc bootstrap credential vào account response. Query/DTO phải allowlist `id`, `email`, `displayName`, `role` và fields UI thực sự cần.

### State and role assignment

```text
Public signup -> CUSTOMER + active
Bootstrap CLI (only while no isInitialAdmin=true) -> ADMIN + isInitialAdmin=true
ADMIN provision STAFF -> STAFF + active
active CUSTOMER/STAFF --ADMIN deactivates--> inactive account + authVersion incremented
inactive CUSTOMER/STAFF --ADMIN reactivates--> active account + authVersion incremented; prior sessions stay invalid
```

Role không thể đổi qua signup/login/profile payload. Không có public operation tạo/đổi thành STAFF hoặc ADMIN. ADMIN có thể đổi active state chỉ cho CUSTOMER/STAFF; ADMIN target bị từ chối. Mỗi status transition tăng `authVersion`; request được bảo vệ tiếp theo với session cũ bị từ chối dù account sau đó đã được bật lại.

## Account indexes

| Index | Purpose |
|---|---|
| Unique `{email: 1}` | Chặn email trùng sau canonicalization; authoritative với request đồng thời. |
| Unique partial `{isInitialAdmin: 1}` với filter `{isInitialAdmin: true}` | Tối đa một ADMIN được đánh dấu initial; bảo vệ bootstrap đồng thời trên standalone MongoDB. |
| `{role: 1, isActive: 1, createdAt: -1}` | Phục vụ danh sách CUSTOMER/STAFF trong UI quản trị và lọc theo role/status; query không trả ADMIN. |

Index unique là ràng buộc ở MongoDB, không phải Mongoose validation. Database phải tạo/verify indexes trước khi acceptance tests phát sinh dữ liệu. Bắt lỗi duplicate-key và map sang lỗi an toàn; không echo email/index/database text ngoài scope response.

## Session store (`sessions`)

**Đề xuất**: collection được `connect-mongo` quản lý, không phải auth credential store ở client. Một document tương ứng một phiên; server chỉ sử dụng phiên chưa hết hạn.

| Store data | Type / meaning | Constraint |
|---|---|---|
| `_id` | String lookup key | Đề xuất áp dụng deterministic hash transform cho session ID thay vì lưu raw cookie ID; unique theo `_id`. |
| `session` | Serialized session payload | Chỉ tối thiểu `userId`, `authVersion`, `csrfToken`, `absoluteExpiresAt` và cookie metadata; không lưu password/hash. Payload được đề xuất mã hóa bằng cryptoAdapter với key riêng từ `SESSION_STORE_ENCRYPTION_KEY`. |
| `expires` | Date | Store cleanup timestamp/TTL; có thể bị store refresh khi touch, vì vậy không dùng để quyết định authorization. |
| `createdAt`, `updatedAt` | Date | Chỉ bật store timestamps nếu cần audit/debug; không log token/session body. |

- Mọi authenticated session có `userId`, `authVersion` và absolute expiry 8 giờ được thiết lập tại login. `role` không phải authority trong session; mỗi request load user hiện hành.
- Session lifecycle: regenerate sau login; destroy ở logout; inactive/missing account, `authVersion` mismatch hoặc expired `absoluteExpiresAt` làm middleware reject và destroy phiên hiện tại. User activity không renew expiry.
- `connect-mongo` có TTL cleanup cho `expires`. MongoDB TTL monitor là background cleanup có thể trễ; middleware phải kiểm tra `absoluteExpiresAt` độc lập.
- Browser giữ session bằng HttpOnly cookie; React không lưu cookie/session ID/credential vào localStorage hoặc sessionStorage.

## CSRF state

Synchronizer token gắn với server-side session; cấp qua API contract, gửi lại trong custom header cho mutations. CSRF token không phải role hoặc authentication credential, không có quyền độc lập và không được log hay đưa vào URL. Đổi/regenerate session làm token cũ mất hiệu lực.

## Data not persisted in this feature

Không lưu email verification tokens, password-reset tokens, payment/order/inventory state hoặc nghiệp vụ business roles/permissions chi tiết. Xác minh email và khôi phục mật khẩu nằm ngoài feature theo owner decision.
