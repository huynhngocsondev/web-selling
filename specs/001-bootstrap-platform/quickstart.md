# Quickstart và kết quả kiểm chứng: Nền tảng trên Windows

Phần **Hướng dẫn chạy lại** là quy trình có thể thực hiện lại trên Windows. Phần **Kết quả đã thực hiện** ghi riêng các kiểm chứng có bằng chứng trong `docs/STATUS.md`; kết quả cũ không thay thế việc chạy lại trên máy hoặc cấu hình khác.

## Điều kiện trước

- Windows có PowerShell, trình duyệt và Node.js 24 LTS.
- Môi trường đã kiểm tra trong lượt lập kế hoạch: Node `v24.14.1`, npm `11.11.0`. Node `v24.21.0` là bản LTS mới nhất được xác minh ngày 2026-10-13; nên cập nhật theo hướng dẫn Node.js chính thức trước khi triển khai. npm dùng bản đi kèm Node.
- Có thể chạy frontend/backend mà không cần MongoDB để kiểm tra API, trang và nhánh thiếu cấu hình.
- MongoDB URI thật chỉ đi vào `server/.env` ở máy phát triển; không commit file này.

## Cài đặt và cấu hình

Từ thư mục repo trong PowerShell:

```powershell
npm install
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
```

Mở `client/.env`, đặt `VITE_API_BASE_URL=http://localhost:3000`. Mở `server/.env`, giữ `PORT=3000` và `CLIENT_ORIGIN=http://localhost:5173`. Để thử nhánh chưa cấu hình, giữ `MONGODB_URI` rỗng. Để thử MongoDB thật, đặt URI hợp lệ tới database đang chạy.

## Khởi chạy

Mở hai cửa sổ PowerShell ở root repo.

**Cửa sổ backend:**

```powershell
npm run dev:server
```

**Cửa sổ frontend:**

```powershell
npm run dev:client
```

Mở URL local do Vite in ra (mặc định `http://localhost:5173`). Trang hiển thị phản hồi từ `/api/demo`, tình trạng API và tình trạng database riêng.

## Kiểm tra typecheck và build

```powershell
npm run typecheck --workspaces --if-present
npm run build --workspaces --if-present
```

Build/typecheck xác minh mã nguồn; chúng không chứng minh MongoDB đã kết nối.

## Kiểm tra trạng thái API độc lập

```powershell
Invoke-RestMethod http://localhost:3000/api/health
Invoke-RestMethod http://localhost:3000/api/demo
```

Kỳ vọng: endpoint health API và demo trả HTTP 200 cùng JSON; demo có message do backend trả. Đây không phải bằng chứng database sẵn sàng.

## Ma trận kiểm tra MongoDB

### A. Kết nối thành công

1. Đảm bảo MongoDB thật đang chạy và `server/.env` có URI hợp lệ.
2. Restart backend để tạo kết nối ban đầu.
3. Trong cùng lần kiểm tra, gọi cả hai health check:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
Invoke-RestMethod http://localhost:3000/api/health/database
```

Kỳ vọng: API liveness trả HTTP 200, `service=api`, `status=ok`; database readiness trả HTTP 200, `service=database`, `status=connected` chỉ sau khi ping thực tế thành công. Nếu chỉ có mock hoặc URI chưa ping được, không đánh dấu test này đạt.

### B. Thiếu cấu hình

1. Để `MONGODB_URI=` trống trong `server/.env`, restart backend.
2. Mở trang bắt đầu trên trình duyệt; xác nhận frontend vẫn gọi được `/api/demo`.
3. Kiểm tra API liveness và database readiness riêng:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
try { Invoke-RestMethod http://localhost:3000/api/health/database } catch { $_.ErrorDetails.Message }
```

Kỳ vọng: trang mở được và hiển thị message thật từ `/api/demo`; API liveness HTTP 200 (`status=ok`); database HTTP 503 với `status=not_configured`, `code=DATABASE_NOT_CONFIGURED`; không có response connected. Đây là kiểm chứng độc lập US1 khi không có MongoDB.

### C. URI MongoDB sai cấu trúc

1. Đặt `MONGODB_URI=not-a-mongodb-uri` trong `server/.env`, restart backend.
2. Gọi API liveness và database readiness.

Kỳ vọng: API liveness HTTP 200 (`status=ok`); database readiness HTTP 503 với `status=configuration_invalid`, `code=DATABASE_CONFIGURATION_INVALID`; backend không báo connected, không cố kết nối bằng URI lỗi và không echo giá trị URI.

### D. URI hợp lệ nhưng MongoDB không truy cập được

1. Đặt URI có cú pháp hợp lệ nhưng không có listener, ví dụ `mongodb://127.0.0.1:27018/furniture_dev`, rồi restart backend.
2. Chờ selection timeout theo cấu hình Mongoose; không coi thời gian chờ là thành công.
3. Gọi riêng `/api/health` và `/api/health/database`.

Kỳ vọng: API liveness HTTP 200 (`status=ok`); database readiness HTTP 503 với `status=connecting` trong lúc thử kết nối, sau đó `status=unavailable`, `code=DATABASE_UNAVAILABLE`. Không echo URI, credentials hay stack trace. Sau lỗi kết nối ban đầu, sửa URI/database rồi restart backend để thử lại.

### E. Frontend không gọi được API

1. Giữ frontend chạy và dừng backend.
2. Tải lại trang để frontend thực hiện lại lời gọi API.

Kỳ vọng: trang vẫn hiển thị được; vùng phản hồi nêu rõ không lấy được backend response và không ghi thành công. Khi backend chạy lại và tải lại trang, message từ `/api/demo` được hiển thị.

## Đọc kết quả đúng

- Thành công chạy Vite/Express không đồng nghĩa MongoDB đã kết nối.
- `/api/health` chứng minh API phản hồi; chỉ `/api/health/database` sau ping thật mới chứng minh MongoDB sẵn sàng.
- Các kết quả dưới đây là hồ sơ của những lần kiểm tra đã thực hiện; không suy ra rằng transaction nhiều document đã được kiểm tra.

## Kết quả đã thực hiện

Theo kiểm chứng được ghi trong `docs/STATUS.md` ngày 13-10-2026:

- `npm install`, `npm ci`, root `npm run typecheck` và `npm run build` đã chạy thành công; npm audit ghi nhận 0 vulnerabilities. Sau T030, `npm run test --workspace=client` chạy 7 test validation response và cả 7 đều đạt.
- Trình duyệt Chrome headless đã mở trang Vite và hiển thị response `/api/demo`; khi backend dừng, frontend hiển thị lỗi gọi API thay vì success giả.
- `/api/health` và `/api/demo` đã trả HTTP 200. Với MongoDB URI rỗng, database readiness trả HTTP 503 `DATABASE_NOT_CONFIGURED`; URI sai cấu trúc trả HTTP 503 `DATABASE_CONFIGURATION_INVALID`; URI hợp lệ tới cổng không lắng nghe chuyển `connecting` rồi `DATABASE_UNAVAILABLE`.
- MongoDB local đã kết nối và trả lời ping thật: `/api/health` trả HTTP 200 `status=ok`; `/api/health/database` trả HTTP 200 `status=connected`. Đây là kiểm chứng kết nối/readiness, không phải kiểm chứng transaction.
- **Chưa kiểm chứng:** transaction nhiều document trên replica set/sharded cluster, Ctrl+C thủ công trong cửa sổ người dùng và unit/integration suite bao phủ toàn ứng dụng.
