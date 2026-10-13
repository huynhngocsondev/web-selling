# Implementation Plan: Nền tảng website bán nội thất

**Branch**: `001-bootstrap-platform` | **Date**: 2026-10-13 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-bootstrap-platform/spec.md`

## Summary

Thiết lập một nền tảng web cục bộ nhỏ, có frontend React và backend Express riêng, chạy trên Windows. Frontend gọi một endpoint thử nghiệm và hiển thị phản hồi thực. Backend cung cấp kiểm tra API độc lập với kiểm tra MongoDB; thiếu cấu hình hoặc kết nối thất bại luôn trả trạng thái lỗi rõ, không tạo kết quả thành công giả. Dùng npm workspaces để cài và quản lý hai phần trong một repo; MongoDB chỉ được cấu hình ở server.

## Technical Context

**Language/Version**: TypeScript 6.0.x cho client/server; Node.js 24 LTS. Môi trường kiểm tra hiện có Node.js `v24.14.1`, npm `11.11.0`; khuyến nghị chuyển sang Node `v24.21.0` LTS (bản LTS mới nhất được kiểm tra ngày 2026-10-13). npm theo bản đi kèm Node.

**Primary Dependencies**: React `19.3.x`, Vite `8.3.x`, `@vitejs/plugin-react` `6.1.x`; Express `5.3.x`; Mongoose `9.11.x`; `tsx` `4.23.x` cho phát triển backend; `dotenv` `18.0.x`. `package-lock.json` khóa các phiên bản patch thực tế khi triển khai. `@types/express`, `@types/node`, `@types/react` và `@types/react-dom` là dev dependencies.

**Storage**: MongoDB qua Mongoose ở server. Phần nền tảng không tạo collection hoặc lưu dữ liệu nghiệp vụ; trạng thái kiểm tra kết nối là trạng thái runtime.

**Testing**: `tsc` typecheck cho từng workspace; build Vite và build TypeScript server; kiểm tra endpoint bằng PowerShell; xác minh gọi frontend–backend trên trình duyệt. Dùng Node.js `node:test` cho kiểm thử server nhỏ nếu cần; kiểm tra kết nối thật cần MongoDB khả dụng. Không dùng mock để tuyên bố đã kết nối MongoDB.

**Target Platform**: Windows với PowerShell và trình duyệt hiện đại; cấu hình/commands dùng npm và đường dẫn tương thích Windows.

**Project Type**: Web application gồm `client/` và `server/` trong npm workspaces.

**Performance Goals**: Spec không đặt SLO hoặc tải đồng thời; giai đoạn này chỉ cần các health check và trang khởi đầu phản hồi trong quá trình phát triển cục bộ.

**Constraints**: CORS chỉ cho phép origin frontend cấu hình; MongoDB URI chỉ tồn tại trong server environment; `.env` không commit. Backend phải khởi động và kiểm tra API riêng khi MongoDB chưa cấu hình hoặc lỗi. Không triển khai nghiệp vụ bán hàng, auth, thanh toán hay kho trong feature này. D-01 đến D-04 giữ nguyên.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Trước nghiên cứu

- **Nguồn yêu cầu và ranh giới**: PASS. Bám FR-001–FR-011; lựa chọn Q-02 lấy từ chỉ dẫn trực tiếp của chủ dự án. `spec.md` ánh xạ R-01, R-03, R-05, R-06 là điều kiện tiên quyết, không phải nghiệp vụ đã hoàn thành. Không suy diễn thêm nghiệp vụ bán hàng.
- **Backend authority / bảo vệ secrets**: PASS. Chỉ server đọc `MONGODB_URI`; không đánh dấu DB sẵn sàng chỉ dựa trên env có giá trị.
- **Tính nhất quán kho/thanh toán**: PASS. Feature chỉ tạo nền tảng và kiểm tra kết nối; ghi rõ transaction là điều kiện cho feature checkout/kho sau này, không tuyên bố standalone hỗ trợ.
- **Feature traceability**: PASS. `spec.md` và ma trận bên dưới liên kết R-01, R-03, R-05, R-06 với FR/SC và task như prerequisite only; không đánh dấu hoàn tất nghiệp vụ R-xx.
- **Verification/reporting**: PASS. Có ma trận quickstart cho thành công và các lỗi; phân biệt dự kiến với đã chạy.

### Sau Phase 1 design

- **Backend authority / secrets**: PASS. Client chỉ nhận URL API không bí mật; không được chứa MongoDB URI.
- **Health accuracy**: PASS. API liveness và MongoDB check là hợp đồng riêng; DB success phải qua kiểm tra kết nối thật.
- **Lifecycle/consistency**: PASS. Kết nối DB không chặn listener API; đóng listener và Mongoose rõ khi dừng. Chưa có ghi dữ liệu nghiệp vụ trong nền tảng.
- **Transaction readiness**: PASS WITH FOLLOW-UP. Order/kho sau này cần deployment MongoDB hỗ trợ transaction (replica set hoặc sharded cluster); standalone chỉ đủ smoke test kết nối, không đủ kiểm thử transaction.
- **Feature scope / D-01–D-04**: PASS. Không thay đổi các quyết định hoặc thêm module bán hàng.

### R-xx traceability — đề xuất prerequisite kỹ thuật, không phải yêu cầu nghiệp vụ mới

| R-xx | Vai trò của nền tảng | FR/SC | Task liên quan | Phạm vi không được hiểu nhầm |
|---|---|---|---|---|
| R-01 | Backend/API là nền để feature xác thực và phân quyền được triển khai sau. | FR-001, FR-004, FR-009; SC-001, SC-002, SC-004 | T001–T010, T013–T016, T018–T020, T025–T026 | Chưa có user, đăng nhập, role enforcement hay phân quyền. |
| R-03 | MongoDB connectivity và prerequisite topology hỗ trợ feature kho tương lai. | FR-005–FR-007; SC-002, SC-003 | T009, T017–T020, T021–T024 | Chưa có balance, reservation, receipt, issue hay stock movement. |
| R-05 | Backend/database foundation hỗ trợ checkout lấy giá/phí và tính tổng sau này. | FR-001, FR-005, FR-006, FR-009; SC-001, SC-002, SC-004 | T001–T010, T017–T020, T021–T026 | Chưa có catalog pricing, shipping rates hay checkout. |
| R-06 | API/database foundation hỗ trợ payment integration sau này. | FR-003–FR-007; SC-001–SC-003 | T010, T013–T024 | Chưa có payment, callback MoMo hoặc xác nhận chuyển khoản. |

Các mã R-xx là liên kết phụ thuộc nền tảng; không được ghi nhận là nghiệm thu hoặc hoàn thành nghiệp vụ trong feature này.

## Project Structure

### Documentation (this feature)

```text
specs/001-bootstrap-platform/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── api-health.md
└── tasks.md                 # Tạo ở bước /speckit.tasks, không thuộc lượt này
```

### Source Code (repository root)

```text
package.json                # npm workspaces và lệnh cấp repo
package-lock.json           # khóa dependency của mọi workspace
.gitignore                  # bỏ node_modules, build và mọi .env thật
README.md                   # hướng dẫn cài đặt, chạy và kiểm tra; link quickstart
client/
├── .env.example             # VITE_API_BASE_URL; không có secret
├── package.json             # dev/build/typecheck cho frontend
├── index.html
├── vite.config.ts
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
└── src/
    ├── main.tsx             # mount React
    ├── App.tsx              # trang khởi đầu và trạng thái hiển thị
    ├── api.ts                # gọi backend, chuẩn hóa lỗi gọi API
    └── styles.css
server/
├── .env.example             # PORT, MONGODB_URI, CLIENT_ORIGIN
├── package.json             # dev/build/typecheck/start cho backend
├── tsconfig.json
├── tsconfig.build.json
├── src/
│   ├── index.ts              # config, listener, startup/shutdown lifecycle
│   ├── app.ts                # Express app, middleware và routes
│   ├── config.ts             # đọc/validate biến môi trường
│   ├── database.ts           # Mongoose connect, state và close
│   └── routes/
│       ├── health.ts         # API liveness và database readiness riêng
│       └── demo.ts           # phản hồi thử cho frontend, không phụ thuộc DB
└── test/                     # test nhỏ cho health/error mapping nếu cần
```

**Structure Decision**: Dùng một repo npm workspaces với đúng hai application workspace. Client chỉ giữ trang bắt đầu và một hàm gọi API; server chỉ giữ config, lifecycle DB, routes và app. Không thêm shared package, layer service/repository hay container orchestration trong feature nền tảng; chỉ thêm khi một feature cụ thể cần.

## Development & Runtime Design

### Phiên bản và quản lý package

- Đã chạy trên workspace: `node --version` → `v24.14.1`; `npm --version` → `11.11.0`.
- Tài liệu Node.js ghi v24.14.1 là LTS, có Windows x64/ARM64 installer và nâng cấp npm 11.11.0. Trang Node releases hiện ghi v24.21.0 là bản LTS mới nhất (2026-10-13). Giữ `engines.node` ở major 24, dùng patch LTS mới nhất; không cần nâng npm độc lập.
- Vite 8 yêu cầu Node `20.19+` hoặc `22.12+`; React/Vite template chính thức hiện khai báo React/React DOM `^19.3.0`, Vite `^8.3.4`, plugin React `^6.1.2`, TypeScript `~6.0.2`. Node 24 đáp ứng ngưỡng.
- Express 5.x được hỗ trợ và yêu cầu tối thiểu Node 18; đề xuất range `^5.3.0`. Express không đóng gói types; dùng DefinitelyTyped `@types/express` và `@types/node`.
- Mongoose 9 yêu cầu Node `>=20.19.0`; đề xuất range `^9.11.2`, tương thích theo ngưỡng chính thức với Node 24. Exact package resolution được khóa trong lockfile và cần cài/typecheck khi implementation.
- `tsx` `4.23.15` khai báo Node `>=18`, dùng watch TS khi phát triển. `dotenv` `18.0.7` khai báo Node `>=12`, chỉ đọc env server. Vite tự xử lý env phía client.
- Phần về MongoDB server: Mongoose 9 compatibility table hỗ trợ MongoDB Server 8.x. Nền tảng chỉ cần connection/check; khi làm checkout/kho, chốt một phiên bản server cụ thể và topology trước khi test transaction.

### Biến môi trường

| Workspace | Tên biến | Mặc định minh họa | Quy tắc |
|---|---|---|---|
| `client` | `VITE_API_BASE_URL` | `http://localhost:3000` | Public base URL; Vite đưa biến `VITE_` vào client bundle nên tuyệt đối không chứa bí mật. |
| `server` | `PORT` | `3000` | Cổng HTTP backend. |
| `server` | `MONGODB_URI` | rỗng trong `.env.example` | Chỉ server đọc; rỗng nghĩa chưa cấu hình và không được báo connected. |
| `server` | `CLIENT_ORIGIN` | `http://localhost:5173` | Origin được phép gọi API từ trình duyệt khi cấu hình CORS. |
| `server` | `NODE_ENV` | `development` | Phân biệt thông báo/log môi trường; không chứa bí mật. |

Mỗi workspace có `.env.example`; người phát triển copy thành `.env` cục bộ. `.gitignore` phải loại trừ `client/.env`, `server/.env` và các biến thể env thật. URI MongoDB không đặt ở root env chung hoặc frontend.

### Kết nối MongoDB và dừng ứng dụng

1. Validate `PORT` và origin lúc khởi tạo; đọc `MONGODB_URI` ở server.
2. Khởi động HTTP listener độc lập trước/không chờ DB. Nếu URI trống, giữ trạng thái `not_configured`; nếu URI sai cấu trúc, giữ `configuration_invalid` mà không thử kết nối; nếu URI hợp lệ, mở kết nối Mongoose bất đồng bộ và theo dõi `connecting`, `connected` hoặc `unavailable`.
3. Không để lỗi connect ban đầu làm API liveness biến mất. Bắt Promise reject từ `mongoose.connect()` và cập nhật trạng thái; lỗi chi tiết không đưa URI, credential hoặc stack trace vào response công khai. Mongoose không tự retry sau lỗi connect ban đầu; hướng đơn giản cho nền tảng là sửa cấu hình rồi restart server. Sau khi đã connected, theo dõi event disconnect/reconnect và không báo connected khi đã mất kết nối.
4. Health database kiểm tra trạng thái Mongoose và thực hiện ping thực tế trước khi báo connected. Khi chưa cấu hình, sai cấu trúc, đang connect, disconnected hoặc ping lỗi thì trả trạng thái không sẵn sàng cùng code và thông báo an toàn.
5. Mapping HTTP readiness theo contract: URI rỗng → HTTP 503 `not_configured`/`DATABASE_NOT_CONFIGURED`; URI sai cấu trúc → HTTP 503 `configuration_invalid`/`DATABASE_CONFIGURATION_INVALID`; URI hợp lệ nhưng connect/ping thất bại → HTTP 503 `unavailable`/`DATABASE_UNAVAILABLE`; khi đang kết nối trả HTTP 503 `connecting`/`DATABASE_CONNECTING`; chỉ ping thành công mới trả HTTP 200 `connected`. `/api/health` vẫn HTTP 200 khi API đang chạy, độc lập với mọi trạng thái database chưa sẵn sàng.
6. Khi SIGINT (Ctrl+C trong PowerShell) hoặc SIGTERM: ngừng nhận request mới, chờ HTTP server đóng, rồi `mongoose.disconnect()`/đóng connection; bảo đảm shutdown handler chỉ chạy một lần.
7. **Yêu cầu cho module tương lai**: standalone không hỗ trợ multi-document transaction. Checkout/kho cần replica set hoặc sharded cluster và test integration trên topology tương ứng; không coi smoke test kết nối standalone là test transaction.

## Windows Commands & Scripts

Khởi chạy frontend/backend trong hai PowerShell terminal để thấy log và lỗi của từng phần độc lập. Các npm scripts đặt tại từng workspace, root scripts chỉ chuyển tiếp:

| Script | Vai trò |
|---|---|
| `npm run dev:server` | Chạy `server` ở watch mode qua `tsx`. |
| `npm run dev:client` | Chạy Vite dev server. |
| `npm run build --workspace=server` | Biên dịch TypeScript server vào `dist/`. |
| `npm run build --workspace=client` | TypeScript project build rồi build static bundle. |
| `npm run build --workspaces --if-present` | Build tất cả workspace. |
| `npm run typecheck --workspace=server` | `tsc --noEmit`; không cần chạy server. |
| `npm run typecheck --workspace=client` | TypeScript check client. |
| `npm run typecheck --workspaces --if-present` | Typecheck toàn workspace. |

PowerShell sử dụng cú pháp npm workspace giống Windows/npm; không dựa vào shell script bash, `export`, `rm -rf` hoặc path có dấu `/` làm lệnh thao tác hệ thống.

## Complexity Tracking

Không có vi phạm constitution cần ngoại lệ. Hai workspace là đúng hai phần đã chọn; chưa tạo shared package hoặc abstraction không có use case.
