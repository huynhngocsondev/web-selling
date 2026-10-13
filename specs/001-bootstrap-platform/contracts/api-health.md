# API Contract: Health và phản hồi thử nghiệm

Contract nền tảng cho frontend cục bộ. JSON dùng `Content-Type: application/json`; timestamp UTC ISO-8601. Các response không tiết lộ MongoDB URI, credentials, stack trace hoặc lỗi nội bộ chưa lọc.

## `GET /api/health` — API liveness

Không cần MongoDB. Chỉ xác nhận backend HTTP xử lý được request.

**Thành công** — HTTP `200`

```json
{
  "service": "api",
  "status": "ok",
  "checkedAt": "2026-10-13T12:00:00.000Z"
}
```

Nếu backend không chạy/không thể truy cập thì không có JSON thành công giả; client nhận network/HTTP error và hiển thị lỗi gọi backend.

## `GET /api/health/database` — MongoDB readiness

Không suy ra từ `/api/health` hoặc sự tồn tại của `MONGODB_URI`. Khi Mongoose ở trạng thái connected, endpoint thực hiện ping MongoDB trước khi trả connected.

**Sẵn sàng** — HTTP `200`

```json
{
  "service": "database",
  "status": "connected",
  "checkedAt": "2026-10-13T12:00:00.000Z"
}
```

**Chưa có cấu hình** — HTTP `503`

```json
{
  "service": "database",
  "status": "not_configured",
  "checkedAt": "2026-10-13T12:00:00.000Z",
  "error": {
    "code": "DATABASE_NOT_CONFIGURED",
    "message": "Chưa cấu hình MONGODB_URI ở backend."
  }
}
```

**URI sai cấu trúc** — HTTP `503`

```json
{
  "service": "database",
  "status": "configuration_invalid",
  "checkedAt": "2026-10-13T12:00:00.000Z",
  "error": {
    "code": "DATABASE_CONFIGURATION_INVALID",
    "message": "MONGODB_URI sai cấu trúc; kiểm tra cấu hình server."
  }
}
```

Backend phân loại cú pháp URI trước khi bắt đầu kết nối. Không echo URI hoặc credentials trong response.

**Đang kết nối** — HTTP `503`

```json
{
  "service": "database",
  "status": "connecting",
  "checkedAt": "2026-10-13T12:00:00.000Z",
  "error": {
    "code": "DATABASE_CONNECTING",
    "message": "Backend đang kiểm tra kết nối MongoDB."
  }
}
```

**Không kết nối được/ping thất bại** — HTTP `503`

```json
{
  "service": "database",
  "status": "unavailable",
  "checkedAt": "2026-10-13T12:00:00.000Z",
  "error": {
    "code": "DATABASE_UNAVAILABLE",
    "message": "Không thể kết nối MongoDB. Kiểm tra dịch vụ và cấu hình backend."
  }
}
```

`DATABASE_UNAVAILABLE` dành cho URI có cú pháp hợp lệ nhưng không kết nối/ping được host/database. Nó khác `DATABASE_CONFIGURATION_INVALID` (URI sai cấu trúc) và `DATABASE_NOT_CONFIGURED` (URI rỗng).

Trong các trường hợp database lỗi, `/api/health` vẫn có thể trả HTTP 200 nếu API đang hoạt động. Đây là hai phép kiểm tra khác nhau.

## `GET /api/demo` — frontend/backend smoke response

Không truy cập database; trả lời để chứng minh frontend đã gọi backend thật.

**Thành công** — HTTP `200`

```json
{
  "message": "Backend API sẵn sàng.",
  "checkedAt": "2026-10-13T12:00:00.000Z"
}
```

Frontend hiển thị chính `message` nhận được. Nếu backend không truy cập được, frontend hiển thị lỗi request; nếu response không hợp lệ hoặc status không thành công thì không hiển thị nội dung như thể request thành công.

## CORS và lỗi an toàn

- Backend cho phép origin được cấu hình bởi `CLIENT_ORIGIN`; không mở credentials/auth trong feature nền tảng.
- Lỗi khi parse/route xử lý trả JSON lỗi an toàn với HTTP phù hợp; không trả stack trace hay chuỗi kết nối.
- API contract này không tạo quyền truy cập dữ liệu bán hàng và không thay thế xác thực/phân quyền backend của các feature tương lai.
