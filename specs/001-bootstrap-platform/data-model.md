# Data Model: Nền tảng website bán nội thất

Tài liệu này chỉ mô tả dữ liệu runtime/configuration cho nền tảng. Nền tảng **không tạo collection nghiệp vụ**. Mô hình user, catalog, inventory, cart, order, payment và refund ở `docs/DATABASE.md` thuộc các feature khác.

## Runtime configuration

### Client configuration

| Thuộc tính | Nguồn | Kiểu | Quy tắc |
|---|---|---|---|
| `VITE_API_BASE_URL` | `client/.env` | URL string | Bắt buộc để gọi backend; ví dụ `http://localhost:3000`. Giá trị này được bundle vào client nên không được chứa secret. |

### Server configuration

| Thuộc tính | Nguồn | Kiểu | Quy tắc |
|---|---|---|---|
| `PORT` | `server/.env` | Integer | Optional, default `3000`; phải là port hợp lệ. |
| `MONGODB_URI` | `server/.env` | URI string | Optional cho việc chạy API; nếu trống database state là `not_configured`. Chỉ server đọc. Không ghi URI có credentials thật vào repo/log/response. |
| `CLIENT_ORIGIN` | `server/.env` | Origin URL (có thể nhiều origin cách dấu phẩy) | Default `http://localhost:5173`; local chỉ cho phép origin này. Mở rộng 30/11/2026: danh sách origin và các URL deployment do Vercel cung cấp được phép, origin lạ vẫn bị từ chối. |
| `NODE_ENV` | `server/.env` | Enum string | Optional, default `development`; dùng phân biệt môi trường/logging. |

Các giá trị này nằm trong process environment, không lưu vào MongoDB. Repo chỉ chứa `.env.example`; `.env` thật bị bỏ qua bởi Git.

## API status representations

Đây là response DTO runtime, không persisted.

### API liveness result

| Field | Type | Required | Meaning |
|---|---|---:|---|
| `service` | Literal `api` | Yes | Xác định đây là kiểm tra backend API. |
| `status` | Literal `ok` | Yes | Backend xử lý được yêu cầu liveness. |
| `checkedAt` | ISO-8601 timestamp | Yes | Mốc kiểm tra UTC. |

### Database readiness result

| Field | Type | Required | Meaning |
|---|---|---:|---|
| `service` | Literal `database` | Yes | Xác định đây là kiểm tra riêng MongoDB. |
| `status` | Enum `connected`, `connecting`, `not_configured`, `configuration_invalid`, `unavailable` | Yes | Kết quả trạng thái hiện tại; chỉ `connected` khi ping thật thành công. |
| `checkedAt` | ISO-8601 timestamp | Yes | Mốc lần kiểm tra gần nhất UTC. |
| `error.code` | String enum | Khi không sẵn sàng | `DATABASE_NOT_CONFIGURED`, `DATABASE_CONFIGURATION_INVALID`, `DATABASE_CONNECTING` hoặc `DATABASE_UNAVAILABLE`. Không chứa URI, credentials, stack trace hoặc thông tin nội bộ. |
| `error.message` | String | Khi không sẵn sàng | Mô tả an toàn, hướng người phát triển tới cấu hình hoặc khả năng truy cập database. |

## State model

```text
not_configured ── (MONGODB_URI set; connection begins) ──> connecting
not_configured ── (MONGODB_URI has invalid syntax) ──> configuration_invalid
connecting ── (connect and ping succeed) ──> connected
connecting ── (initial connect fails) ──> unavailable
configuration_invalid ── (URI corrected and server restarted) ──> connecting
connected ── (connection/ping fails) ──> unavailable
unavailable ── (reconnect after established connection succeeds) ──> connected
```

**Thiết kế đề xuất:** lỗi kết nối ban đầu không tự retry theo Mongoose; restart tiến trình sau khi sửa URI/database. Mất kết nối sau một lần kết nối thành công có thể được Mongoose reconnect; trạng thái theo dõi connection events và ping mới, không giả định database sẵn sàng suốt đời tiến trình.

## Không thuộc data model nền tảng

Không định nghĩa `User`, `Product`, `Variant`, `InventoryBalance`, `Order`, `Payment`, `PaymentEvent` hoặc `RefundCase` tại đây. Chúng được quản lý theo module và thiết kế ở `docs/DATABASE.md` cùng các feature tương ứng.
