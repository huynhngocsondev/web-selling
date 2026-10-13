# Tasks: Nền tảng website bán nội thất

**Input**: Design documents from `specs/001-bootstrap-platform/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/api-health.md`, `quickstart.md`

**Tests**: Không tạo task cho automated test suite/TDD vì spec không yêu cầu quy trình đó. Có task kiểm chứng thủ công trong US1/US2/US3 và Polish vì người dùng yêu cầu chạy ma trận quickstart.

**Task format**: Tất cả task triển khai/kiểm chứng bắt đầu bằng checkbox chưa hoàn thành, ID tuần tự, file path; `[P]` chỉ task song song an toàn; `[USn]` chỉ task thuộc user story.

## Phase 1: Setup — npm workspaces và skeleton

**Purpose**: Khởi tạo hai workspace theo Q-02, chưa thêm nghiệp vụ bán hàng.

- [X] T001 Khởi tạo root npm workspace và tạo thư mục `client/`, `server/` theo `package.json`, `client/`, `server/`.
- [X] T002 [P] Tạo manifest tối thiểu cho workspace frontend tại `client/package.json`.
- [X] T003 [P] Tạo manifest tối thiểu cho workspace backend tại `server/package.json`.
- [X] T004 [P] Bỏ qua `node_modules/`, output build và `.env` thật trong `.gitignore`.

## Phase 2: Foundational — TypeScript, scripts, config, env mẫu và HTTP bootstrap

**Purpose**: Hoàn thiện prerequisite để US1 kiểm tra được trên máy mới kể cả khi chưa có MongoDB.

- [X] T005 [P] Tạo cấu hình TypeScript/Vite của client trong `client/vite.config.ts`, `client/tsconfig.json`, `client/tsconfig.app.json`, `client/tsconfig.node.json`.
- [X] T006 [P] Tạo cấu hình TypeScript build/runtime của server trong `server/tsconfig.json`, `server/tsconfig.build.json`.
- [X] T007 Khai báo dependency ranges, `engines.node`, scripts `dev`, `build`, `typecheck` mỗi workspace và lệnh điều phối root trong `package.json`, `client/package.json`, `server/package.json`.
- [X] T008 Cài dependency theo workspace và sinh lockfile bằng npm tại `package-lock.json`.
- [X] T009 Đọc/kiểm tra cấu hình server trong `server/src/config.ts` theo ràng buộc: `PORT` — “Optional, default `3000`; phải là port hợp lệ.”; `MONGODB_URI` — “Optional cho việc chạy API; nếu trống database state là `not_configured`.”; `CLIENT_ORIGIN` — “Default `http://localhost:5173`; chỉ origin này được phép gọi API trong cấu hình local.”; `NODE_ENV` — “Optional, default `development`.”. Phân loại URI rỗng, sai cấu trúc và URI đúng cấu trúc riêng biệt.
- [X] T010 Tạo Express app, API router, HTTP listener độc lập database và liveness route `GET /api/health` trong `server/src/app.ts`, `server/src/index.ts`, `server/src/routes/index.ts`, `server/src/routes/health.ts`; xử lý CORS từ `CLIENT_ORIGIN` và lỗi HTTP an toàn.
- [X] T011 [P] Tạo `client/.env.example` chỉ với `VITE_API_BASE_URL=http://localhost:3000`; giữ giá trị public và không có secret.
- [X] T012 [P] Tạo `server/.env.example` với `PORT=3000`, `MONGODB_URI=` để trống, `CLIENT_ORIGIN=http://localhost:5173`, `NODE_ENV=development`; không chứa credentials hoặc URI thật.

## Phase 3: User Story 1 — Khởi chạy và xem trang bắt đầu (Priority: P1)

**Goal**: Trang mở được trên trình duyệt, frontend gọi backend thật và hiển thị phản hồi/lỗi request; không cần MongoDB.

**Independent Test**: Dùng env mẫu với `MONGODB_URI` rỗng; khởi chạy hai workspace, mở trang, xác nhận `/api/demo` trả message và `/api/health` báo API `ok`; dừng backend và xác nhận frontend báo lỗi. Database readiness được kiểm tra ở US2 sau khi route đó được triển khai.

### Implementation

- [X] T013 [P] [US1] Tạo `GET /api/demo` trả JSON thật không phụ thuộc database trong `server/src/routes/demo.ts` và đăng ký route trong `server/src/routes/index.ts`.
- [X] T014 [P] [US1] Tạo client API adapter trong `client/src/api.ts` áp dụng ràng buộc `VITE_API_BASE_URL`: “Bắt buộc để gọi backend; ví dụ `http://localhost:3000`. Giá trị này được bundle vào client nên không được chứa secret.”; chuyển lỗi network/HTTP thành lỗi hiển thị được.
- [X] T015 [US1] Tạo trang bắt đầu và mount React trong `client/src/App.tsx`, `client/src/main.tsx`, `client/src/styles.css`; hiển thị message thật từ `/api/demo` hoặc thông báo lỗi, không dùng success tĩnh.
- [X] T016 [US1] Chạy kiểm chứng độc lập US1 với `MONGODB_URI` rỗng: mở trang trong browser, gọi `/api/demo` và `/api/health`; xác nhận demo hoạt động mà không cần database; ghi kết quả trong `docs/STATUS.md` và `specs/001-bootstrap-platform/quickstart.md`.

**Checkpoint**: US1 chạy được trên Windows mà không cần MongoDB; `/api/demo` và API liveness hoạt động, DB báo chưa cấu hình, frontend hiển thị message/lỗi đúng.

## Phase 4: User Story 2 — Kiểm tra riêng API và MongoDB (Priority: P1)

**Goal**: API liveness tách khỏi MongoDB readiness; phân biệt URI thiếu, sai cấu trúc và URI hợp lệ nhưng không kết nối được.

**Independent Test**: Dùng PowerShell gọi riêng `/api/health` và `/api/health/database` cho URI hợp lệ có MongoDB thật, URI rỗng, URI sai cấu trúc và URI hợp lệ trỏ tới host không truy cập được.

### Implementation

- [X] T017 [US2] Tạo connector Mongoose và state runtime trong `server/src/database.ts`; dùng enum `connected`, `connecting`, `not_configured`, `configuration_invalid`, `unavailable`, bắt lỗi connect/ping và không báo connected chỉ vì URI có giá trị.
- [X] T018 [US2] Bổ sung `GET /api/health/database` vào health router hiện có trong `server/src/routes/health.ts`; trả các mã `DATABASE_NOT_CONFIGURED`, `DATABASE_CONFIGURATION_INVALID`, `DATABASE_CONNECTING`, `DATABASE_UNAVAILABLE` theo `contracts/api-health.md` và không thay đổi liveness route.
- [X] T019 [US2] Khởi tạo kết nối MongoDB bất đồng bộ sau khi HTTP listener sẵn sàng và thêm graceful shutdown cho SIGINT/SIGTERM trong `server/src/index.ts`; lỗi connect đầu tiên không làm API liveness biến mất, shutdown đóng HTTP và Mongoose connection.
- [X] T020 [US2] Hiển thị riêng API liveness và database readiness cùng thông báo lỗi an toàn trên trang trong `client/src/api.ts`, `client/src/App.tsx`; không hiển thị URI, credential hay stack trace.
- [X] T021 [US2] Kiểm chứng MongoDB kết nối thành công bằng URI thật: gọi cả `/api/health` (HTTP 200, `service=api`, `status=ok`) và `/api/health/database` (HTTP 200, `service=database`, `status=connected` sau ping); ghi kết quả trong `docs/STATUS.md` và `specs/001-bootstrap-platform/quickstart.md`. Backend đã restart, kiểm tra config không bị env override và cả hai endpoint đạt.
- [X] T022 [US2] Kiểm chứng tích hợp US1 khi `MONGODB_URI` rỗng: browser vẫn mở, `/api/demo` và `/api/health` thành công, `/api/health/database` trả HTTP 503 `not_configured`/`DATABASE_NOT_CONFIGURED`; ghi kết quả trong `docs/STATUS.md` và `specs/001-bootstrap-platform/quickstart.md`.
- [X] T023 [US2] Kiểm chứng URI sai cấu trúc bằng `MONGODB_URI=not-a-mongodb-uri`: API liveness vẫn HTTP 200; readiness HTTP 503, `status=configuration_invalid`, `code=DATABASE_CONFIGURATION_INVALID`, không thử kết nối/echo URI; ghi kết quả trong `docs/STATUS.md` và `specs/001-bootstrap-platform/quickstart.md`.
- [X] T024 [US2] Kiểm chứng URI hợp lệ nhưng MongoDB không truy cập được, ví dụ `mongodb://127.0.0.1:27018/furniture_dev`: API liveness HTTP 200; readiness chuyển từ `connecting` sang HTTP 503 `unavailable`/`DATABASE_UNAVAILABLE`; không echo URI/secret; ghi kết quả trong `docs/STATUS.md` và `specs/001-bootstrap-platform/quickstart.md`.

**Checkpoint**: Mỗi tình huống cấu hình có status/code riêng; liveness API không phụ thuộc readiness MongoDB.

## Phase 5: User Story 3 — Cài đặt và kiểm chứng từ hướng dẫn (Priority: P2)

**Goal**: Người phát triển có hướng dẫn Windows đầy đủ, dựa trên env samples đã có từ Foundation.

**Independent Test**: Làm theo README từ cài dependency đến mở trang và kiểm tra riêng health API/database mà không cần kiến thức ngầm.

### Implementation

- [X] T025 [US3] Viết hướng dẫn cài, copy env, mở hai PowerShell terminal, chạy scripts, mở trang và gọi health endpoints trong `README.md`; liên kết các kịch bản chi tiết tại `specs/001-bootstrap-platform/quickstart.md`; nhắc giữ nguyên D-01 đến D-04.
- [X] T026 [US3] Làm theo hướng dẫn trên Windows từ trạng thái chưa cài `node_modules`: cài workspace, khởi chạy client/server, mở browser và kiểm tra API/DB; ghi trở ngại và kết quả thực tế trong `docs/STATUS.md`.

**Checkpoint**: Cấu hình mẫu đã sẵn trước US1; README/quickstart bao phủ cài đặt, cấu hình, chạy và từng loại kết quả health.

## Phase 6: Polish và kiểm chứng chéo

**Purpose**: Hoàn tất build/typecheck, lỗi frontend gọi backend và trạng thái dự án.

- [X] T027 Chạy typecheck/build cho tất cả workspaces; sửa lỗi trong `package.json`, `client/package.json`, `server/package.json`, `client/`, `server/` cho đến khi scripts hoàn tất.
- [X] T028 Dừng backend trong khi client còn chạy; xác nhận trang vẫn mở và hiển thị lỗi gọi API, không success giả; ghi kết quả trong `docs/STATUS.md` theo `specs/001-bootstrap-platform/quickstart.md`.
- [X] T029 Cập nhật `docs/STATUS.md` với checks thực sự đã chạy, checks chưa chạy, quyết định mới, lỗi còn dở và bước tiếp theo; giữ task triển khai/kiểm chứng unchecked cho tới khi thực hiện.

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1**: không phụ thuộc phase khác.
- **Phase 2**: phụ thuộc Phase 1; hoàn tất TypeScript, scripts, env samples và listener trước khi code user story.
- **US1**: phụ thuộc Phase 2; kiểm chứng được khi `MONGODB_URI` rỗng.
- **US2**: phụ thuộc Phase 2 và route foundation; UI status bổ sung dựa trên trang US1.
- **US3**: env samples đã nằm trong Phase 2; README/kiểm tra setup cần behavior của US1/US2.
- **Phase 6**: phụ thuộc các story đã tích hợp.

### Task dependencies

| Task | Depends on | Điều kiện hoàn thành | Trace |
|---|---|---|---|
| T001 | — | Root package khai báo workspaces `client` và `server`, thư mục tồn tại. | FR-001, FR-009 |
| T002 | T001 | Client manifest được root workspace nhận diện. | FR-001 |
| T003 | T001 | Server manifest được root workspace nhận diện. | FR-001 |
| T004 | — | Env thật, dependencies và build output bị Git ignore. | FR-010 |
| T005 | T002 | Vite/React TypeScript config có thể build/typecheck. | FR-001 |
| T006 | T003 | Server TypeScript config phân biệt source/build/typecheck. | FR-001 |
| T007 | T002, T003, T005, T006 | Dependency ranges và scripts theo plan được khai báo; không có credentials. | FR-001, FR-009 |
| T008 | T007 | npm install thành công và tạo root lockfile. | FR-001 |
| T009 | T003, T006, T007 | URI rỗng/sai cấu trúc/hợp lệ được phân loại riêng; các biến server còn lại được validate. | FR-006, FR-007 |
| T010 | T009 | Listener và `GET /api/health` chạy khi DB chưa cấu hình; app/router sẵn sàng cho feature routes. | FR-001, FR-004, FR-006 |
| T011 | T007 | Client env sample có API base URL public, không có bí mật. | FR-008, FR-010 |
| T012 | T007, T009 | Server env sample có tên config; `MONGODB_URI` trống, không credential. | FR-006, FR-008, FR-010 |
| T013 | T010 | `/api/demo` trả message thật, không phụ thuộc DB. | FR-003, SC-001 |
| T014 | T005, T007, T011 | Client API adapter dùng endpoint contract đã có và chuyển lỗi request thành dữ liệu UI an toàn. | FR-003, FR-006 |
| T015 | T013, T014 | Trang hiển thị response server thật hoặc lỗi, không success tĩnh. | FR-002, FR-003, SC-001 |
| T016 | T010, T012, T015 | Khi URI rỗng, browser/API/demo hoạt động mà không phụ thuộc database. | FR-001–FR-003, SC-001 |
| T017 | T009, T010 | Connector phân loại năm trạng thái, parse URI trước connect, bắt lỗi và ping thật. | FR-005–FR-007, SC-002, SC-003 |
| T018 | T010, T017 | `GET /api/health/database` được thêm; liveness route vẫn độc lập; status/error/code khớp contract. | FR-004–FR-007, SC-002, SC-003 |
| T019 | T017, T018 | Listener không chờ DB; SIGINT/SIGTERM đóng HTTP/Mongoose. | FR-001, FR-005, FR-006 |
| T020 | T015, T018, T019 | Trang thể hiện riêng API/DB statuses và lỗi an toàn. | FR-004, FR-006, FR-007 |
| T021 | T019, T020 và MongoDB thật truy cập được | API 200 `ok` và DB 200 `connected` trong cùng lần kiểm chứng; nếu không có DB thật, để unchecked. | FR-004, FR-005, SC-002 |
| T022 | T016, T019, T020 | Với URI rỗng, trang/demo và liveness vẫn hoạt động; DB trả `not_configured`. | FR-001–FR-007, SC-001–SC-003 |
| T023 | T019, T020 | URI sai cấu trúc trả 503 `configuration_invalid`/`DATABASE_CONFIGURATION_INVALID`; API vẫn 200. | FR-004, FR-006, FR-007, SC-002, SC-003 |
| T024 | T019, T020 | URI hợp lệ tới DB không truy cập được trả 503 `unavailable`/`DATABASE_UNAVAILABLE`; API vẫn 200. | FR-004–FR-007, SC-002, SC-003 |
| T025 | T011, T012, T015, T018–T020, T023, T024 | README hướng dẫn mọi bước, env examples, health codes; D-01–D-04 không đổi. Không bị chặn nếu chưa có MongoDB thật để chạy T021. | FR-008–FR-011, SC-004 |
| T026 | T016, T022–T025 | Người phát triển Windows thực hiện quickstart trên workspace cài mới và kiểm chứng setup/error paths; actual result được ghi. Kết nối thật của T021 là scenario riêng nếu MongoDB khả dụng. | FR-001, FR-002, FR-009, SC-001, SC-004 |
| T027 | T007, T025, T026 | Tất cả workspace qua typecheck/build hoặc lỗi được ghi/sửa. | SC-001, SC-004 |
| T028 | T015, T020, T027 | Backend dừng thì frontend cho thấy lỗi, không success giả. | FR-003, SC-001 |
| T029 | T016, T022–T028 | STATUS ghi kết quả đã chạy và giữ T021 chưa hoàn thành nếu chưa có MongoDB thật; không task nào được đánh dấu khi chưa chạy. | FR-009–FR-011, SC-004 |
| T030 | T014, T015, T020 | Frontend xác nhận cấu trúc và HTTP status theo contract; response sai schema không thành công; có test response hợp lệ và HTTP 200 sai schema. | FR-003–FR-007 |
| T031 | T016, T021–T024, T027–T030 | Quickstart giữ được hướng dẫn chạy lại, tách riêng kết quả có bằng chứng; nêu rõ transaction chưa kiểm chứng. | FR-009, SC-004 |

### Truy vết R-xx — đề xuất điều kiện tiên quyết, không phải hoàn thành nghiệp vụ

| R-xx được hỗ trợ | FR/SC | Task liên quan | Ranh giới |
|---|---|---|---|
| R-01 | FR-001, FR-004, FR-009; SC-001, SC-002, SC-004 | T001–T010, T013–T016, T018–T020, T025–T026 | Chỉ nền backend/API; không triển khai người dùng, vai trò hay phân quyền. |
| R-03 | FR-005–FR-007; SC-002, SC-003 | T009, T017–T020, T021–T024 | Chỉ MongoDB connection và transaction prerequisite; không tạo tồn/giữ/phiếu. |
| R-05 | FR-001, FR-005, FR-006, FR-009; SC-001, SC-002, SC-004 | T001–T010, T017–T020, T021–T026 | Chỉ backend/database base; không tính giá, phí hay checkout. |
| R-06 | FR-003–FR-007; SC-001–SC-003 | T010, T013–T024 | Chỉ API/database base; không triển khai payment hoặc tích hợp MoMo/chuyển khoản. |

Các liên kết R-xx ở trên là quan hệ prerequisite. Không dùng chúng để báo rằng nghiệp vụ tương ứng đã hoàn thành.

## Parallel execution examples

- Sau T001, chạy T002 và T003 song song; T004 `.gitignore` có thể chạy độc lập từ đầu.
- Sau workspace manifests, chạy T005 và T006 song song (cấu hình TypeScript client/server ở hai cây thư mục).
- Sau dependency/config/HTTP foundation, T013 (backend demo route) và T014 (client adapter) có thể làm song song (server route và client file khác nhau).
- Trong Foundation, T011 và T012 có thể làm song song (env examples tách workspace).
- T013 sửa `server/src/routes/index.ts`; T018 chỉ bổ sung handler vào health router đã được mount ở Foundation, nên các task này không cùng sửa route registry.

## Implementation strategy

### MVP First (US1)

1. Hoàn tất Phase 1 và Phase 2, gồm hai env samples.
2. Hoàn tất US1, chạy browser/API/demo với `MONGODB_URI` rỗng.
3. **Dừng và xác nhận** trang chạy, API liveness `ok`, `/api/demo` 200 mà không cần MongoDB.
4. Tích hợp database readiness trong US2; sau đó chạy T022 để xác nhận `not_configured` cùng US1 smoke flow.

### Incremental Delivery

1. Setup + Foundation.
2. US1: browser và backend demo response; kiểm chứng không MongoDB.
3. US2: readiness thật, ba loại lỗi/cấu hình MongoDB, hiển thị status riêng.
4. US3: README/quickstart trên Windows và config samples được dùng lại.
5. Polish: build/typecheck, backend-down scenario, cập nhật STATUS bằng kết quả thật.

**Trạng thái ban đầu**: tất cả task triển khai/kiểm chứng đều chưa hoàn thành. Tạo danh sách task không đánh dấu công việc implementation là đã xong.

## Phase 7: Convergence — sửa gap từ đối chiếu spec/code

**Purpose**: Khép các sai khác được tìm thấy khi đối chiếu triển khai hiện tại với contract API và hồ sơ kiểm chứng. Các task dưới đây được thêm sau review; không thay thế hoặc xóa lịch sử T001–T029.

- [X] T030 [US1] Validate cấu trúc response thành công của `/api/demo`, `/api/health` và `/api/health/database` trong `client/src/api-response.ts` và `client/src/api.ts`; response sai schema hoặc HTTP status không khớp contract không được coi là thành công; thêm test response hợp lệ và HTTP 200 sai schema tại `client/test/api-response.test.ts`.
- [X] T031 Giữ hướng dẫn chạy lại và kết quả kiểm chứng có bằng chứng thành hai phần riêng trong `specs/001-bootstrap-platform/quickstart.md`; ghi rõ MongoDB local ping thành công và transaction nhiều document chưa kiểm chứng.
