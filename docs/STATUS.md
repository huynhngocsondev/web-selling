# Trạng thái và việc tiếp theo

Cập nhật ngày 19 tháng 10 năm 2026.

## Trạng thái công cụ và thông tin xác nhận

- **Chủ dự án xác nhận:** đã sử dụng được OpenCode Launcher và Spec Kit.
- **Agent kiểm chứng trong repo:** `.specify/init-options.json` khai báo Spec Kit 1.1.3; script phân giải `spec-template` chạy thành công; trước khi tạo đặc tả lượt này không có spec trong `specs/`.
- **Chưa kiểm chứng độc lập:** agent không thể xác nhận trạng thái cài đặt hoặc lần sử dụng OpenCode Launcher trên máy/ngữ cảnh của chủ dự án. Thông tin đó được ghi nhận là xác nhận của chủ dự án.

## Đã hoàn thành trong bộ tài liệu

- Đọc toàn bộ TLCN_NghiepVu.docx.
- Ghi nhận ReactJS, NodeJS và MongoDB, ba vai trò và phạm vi nghiệp vụ.
- Ghi các quyết định D-01 đến D-04.
- Soạn yêu cầu, luồng đề xuất, các tình huống nghiệm thu và hướng dẫn OpenCode.
- Phân biệt quy tắc đã được chốt với thiết kế và dữ liệu còn cần lựa chọn.
- Thiết kế cơ sở dữ liệu MongoDB tại `docs/DATABASE.md`: collection, trường, quan hệ, index, validator đề xuất và ví dụ dữ liệu giả.
- Rà soát `docs/DATABASE.md` theo phản hồi: nguồn SYSTEM/USER cho hồ sơ hoàn tiền, khóa/idempotency theo giao dịch thực tế và transaction, dòng kho trùng variant, BSON Long, callback muộn trước tác vụ nền, sơ đồ/địa chỉ/ví dụ/timestamp nhất quán. Không thay đổi D-01 đến D-04.
- Tạo đặc tả nền tảng `specs/001-bootstrap-platform/spec.md` và checklist chất lượng tại `specs/001-bootstrap-platform/checklists/requirements.md`; đặc tả nêu rõ khởi động Windows, trang đầu, frontend/backend, health API/database, MongoDB, lỗi cấu hình/kết nối và hướng dẫn môi trường.
- Đồng bộ `docs/DATABASE.md`: §4 chỉ nhúng payment attempts, các sự kiện nằm trong `paymentEvents`; khóa duy nhất giao dịch thực nhận thống nhất là `(provider, providerTransactionId)`. Không thay đổi D-01 đến D-04.
- Lập kế hoạch feature `001-bootstrap-platform`: `plan.md`, `research.md`, `data-model.md`, `contracts/api-health.md`, `quickstart.md`. Chọn stack Q-02 theo chỉ dẫn của chủ dự án; ghi topology transaction tương lai là điều kiện kỹ thuật, không phải thay đổi D-01 đến D-04.
- Kiểm tra Node/npm cục bộ (`v24.14.1` / `11.11.0`) và đối chiếu ngưỡng tương thích, release/version với tài liệu chính thức Node, Vite, Express, Mongoose, MongoDB và npm registry.
- Chạy `setup-plan.ps1 -Json`: xác nhận feature directory `specs/001-bootstrap-platform`, branch định danh `001-bootstrap-platform` và plan path tương ứng. Rà template placeholders, không còn nội dung chưa điền; không có extension hook `after_plan` được đăng ký.
- Tạo `specs/001-bootstrap-platform/tasks.md` gồm 29 task theo Setup, Foundation, ba user story và Polish/verification; sau triển khai đã đánh dấu hoàn thành T001–T029. D-01 đến D-04 được giữ nguyên.
- Rà soát analyze và cập nhật G1/I1/A1/C1/C2: thêm mapping R-01/R-03/R-05/R-06 dưới dạng prerequisite only; đồng bộ Q-02; phân loại URI missing/invalid/unreachable; đưa env samples và kiểm chứng US1 không MongoDB vào Foundation; kiểm tra API liveness cùng DB readiness khi kết nối thành công.
- Rà format task: 29 dòng checkbox có ID tuần tự, file path, dependencies/điều kiện hoàn thành và FR/SC/R-xx trace; cả 29 task hoàn thành. Không có extension hook `after_tasks` được đăng ký.
- Triển khai nền tảng feature 001: npm workspaces, TypeScript/Vite client, TypeScript/Express server, config/Mongoose lifecycle, API health/demo, React start page, env samples và hướng dẫn Windows trong README. D-01 đến D-04 không thay đổi.
- Đã cài dependencies bằng `npm install` và kiểm tra clean reinstall bằng `npm ci`; audit báo 0 vulnerabilities. `npm run typecheck` và `npm run build` tại root đều thành công cho cả client và server.
- Đã kiểm chứng bằng PowerShell/curl và Chrome headless: trang Vite mở và hiển thị demo response; `/api/health` trả 200; `/api/demo` trả 200; Mongo URI rỗng trả 503 `DATABASE_NOT_CONFIGURED`; URI sai cấu trúc trả 503 `DATABASE_CONFIGURATION_INVALID`; URI hợp lệ tới port không lắng nghe trả `connecting` rồi 503 `DATABASE_UNAVAILABLE`; khi backend dừng, trang hiển thị lỗi gọi API thay vì success giả.
- Hoàn thành T021: kiểm tra `server/.env` khớp cấu hình MongoDB được yêu cầu mà không in giá trị; kiểm tra process/user/machine environment không có biến MongoDB cũ ghi đè; dừng backend/watcher thuộc `D:\webselling`, khởi chạy lại một backend trên cổng 3000; `/api/health` trả HTTP 200 `ok` và `/api/health/database` trả HTTP 200 `connected` sau ping thật. Không ghi URI, host, username hoặc mật khẩu vào status.
- Đã gọi shutdown handler qua sự kiện SIGTERM mô phỏng trên test process; HTTP listener test đóng lại. Chưa kiểm chứng bằng thao tác Ctrl+C thủ công trong cửa sổ người dùng.
- Hoàn thành T030–T031: thêm validation runtime response tại `client/src/api-response.ts` theo field, kiểu, timestamp UTC và HTTP status của contract; response HTTP 200 thiếu/sai dữ liệu không thành công. Thêm 7 test cho response demo/health/database hợp lệ và sai schema. Sắp xếp lại `specs/001-bootstrap-platform/quickstart.md` để tách hướng dẫn chạy lại khỏi kết quả thực tế; ghi nhận MongoDB local đã ping thành công và transaction nhiều document chưa kiểm chứng.
- Kiểm chứng lượt này: `npm run test --workspace=client` (7/7 pass), `npm run typecheck` và `npm run build` (đều thành công). Không chạy lại kết nối MongoDB hoặc transaction trong lượt này; kết quả ping thật được ghi nhận từ T021.
- **Converged — feature `001-bootstrap-platform`:** đã đối chiếu toàn bộ FR-001–FR-011, SC-001–SC-004, acceptance scenarios, edge cases, quyết định plan, constitution và task T001–T031 với source hiện tại. Không còn gap cần xử lý trong phạm vi đã chốt; mọi task đã hoàn thành. `tasks.md` được giữ nguyên trong lần converge này. Bằng chứng kết nối MongoDB local là kết quả T021; transaction nhiều document chưa được kiểm chứng và không thuộc tiêu chí nghiệm thu của feature nền tảng.
- Tạo đặc tả `specs/002-auth-access/spec.md` cho feature **Xác thực và phân quyền** sau khi kiểm tra chỉ có spec `001-bootstrap-platform`, đã Converged. Đặc tả truy vết R-01 trực tiếp; R-03, R-05, R-06 và R-09 chỉ là prerequisite, không tuyên bố hoàn thành nghiệp vụ.
- Chủ dự án xác nhận các quyết định cho feature 002: bootstrap ADMIN đầu tiên một lần rồi ADMIN cấp STAFF; không xác minh email hoặc quên/đặt lại mật khẩu trong feature; tài khoản vô hiệu hóa mất quyền ở request được bảo vệ kế tiếp và phiên hết hạn yêu cầu đăng nhập lại, không tự gia hạn. D-01 đến D-04 giữ nguyên.
- Tạo checklist chất lượng cho spec 002; tất cả 18 tiêu chí đạt. Đây mới là đặc tả, chưa có plan/task implementation hoặc kiểm tra code xác thực.
- Chạy `.specify/scripts/powershell/setup-plan.ps1 -Json`: feature dir `D:\webselling\specs\002-auth-access`, plan `D:\webselling\specs\002-auth-access\plan.md`, branch identifier `002-auth-access`. Không có pre-plan extension hook.
- Hoàn thành Phase 0/1 plan design cho `002-auth-access`: thêm `research.md`, `data-model.md`, `contracts/auth-api.md`, `contracts/auth-ui.md`, `quickstart.md`; plan chọn opaque MongoDB server-side sessions, Argon2id và unique partial index cho ADMIN bootstrap dưới dạng đề xuất kỹ thuật. Tài liệu ánh xạ R-01 trực tiếp; R-03/R-05/R-06/R-09 chỉ prerequisite; D-01 đến D-04 giữ nguyên.
- Đồng bộ `docs/DATABASE.md` theo thiết kế đề xuất: user marker `isInitialAdmin`, unique partial index, collection store-managed `sessions` và TTL chỉ cleanup; authorization vẫn kiểm tra account/absolute expiry ở request. Không chạy hoặc thay đổi code/database trong lượt lập kế hoạch.
- Chủ dự án đã chốt trong lượt cập nhật này: session tuyệt đối 8 giờ không renew; ADMIN nhập initial password STAFF và chuyển ngoài app, không email/change/forgot/reset; ADMIN disable/enable CUSTOMER/STAFF nhưng không thay đổi ADMIN. Đặc tả, API/UI contract và quickstart đã đồng bộ theo các quyết định này.
- Tạo `docs/UI_GUIDELINES.md` với palette, Be Vietnam Pro, spacing, controls, auth split desktop/mobile, admin account list và accessibility. Đã đọc/nạp nội dung skill `.opencode/skills/frontend-design/SKILL.md`; không thêm thư viện UI mới trong plan.
- Cập nhật `docs/DATABASE.md` thêm `authVersion` cho session revocation khi status đổi; index đã có hỗ trợ list CUSTOMER/STAFF. Không cần collection/transaction mới ngoài session store đã thiết kế.
- Đồng bộ acceptance/spec, data model, API/UI contracts, plan và quickstart: 8h absolute, không thay đổi ADMIN status, admin account list/status routes chỉ CUSTOMER/STAFF, reactivation không khôi phục session cũ; D-01–D-04 không đổi.
- Chi tiết vận hành còn để tổ chức tự chọn: kênh ngoài ứng dụng dùng để ADMIN chuyển mật khẩu ban đầu cho STAFF; không có email hoặc credential handoff trong-app.
- Tạo `specs/002-auth-access/tasks.md` gồm 30 task theo Setup, Foundational, US1–US3 và Polish; mỗi task có ID/path/DoD/phụ thuộc trong bảng execution. Phân rã story: US1 8 task, US2 4 task, US3 6 task; tasks dành riêng cho tests/browser verification do chủ dự án yêu cầu. Chưa triển khai hoặc đánh dấu task hoàn thành.
- Tại thời điểm bắt đầu implementation feature 002, phạm vi mới ở tài liệu/spec/design; nội dung này được thay thế bởi phần trạng thái implementation hiện tại bên dưới.

## Implementation hiện tại — feature `002-auth-access`

- Hoàn thành T001–T043 theo phạm vi đã cập nhật: auth API/session, bootstrap ADMIN, STAFF/status controls và reusable UI system; Tailwind 4/Vite, shadcn source components, Lucide, Be Vietnam Pro, design tokens và tương phản chữ đã được kiểm chứng. T035 được đóng theo yêu cầu mới: giữ SVG, ảnh chụp rút khỏi scope, không bổ sung asset ảnh. D-01 đến D-04 không đổi.
- Test database chỉ dùng tên `_test`; `server/test/helpers/setup-env.ts` sinh URI riêng cho từng process, không in URI, chỉ suy ra từ MongoDB local hoặc nhận `MONGODB_TEST_URI` có database suffix `_test`. Cleanup helper từ chối drop database ngoài `_test`.
- `server/src/models/User.ts` có canonical email, Argon2 hash ẩn, ba role, active/admin marker/authVersion và ba index; `server/src/auth/session.ts` dùng kết nối Mongoose hiện có, mã hóa payload và hash-transform session ID, absolute expiry 8 giờ, non-rolling.
- Nguyên nhân screenshot báo `Dịch vụ tài khoản hiện chưa sẵn sàng`: MongoDB `/api/health/database` trả `200 connected`, nhưng `SESSION_SECRET` và `SESSION_STORE_ENCRYPTION_KEY` trong `server/.env` để trống; config vì vậy không khởi tạo session store và `/api/auth/csrf` trả `503 AUTH_CONFIGURATION_REQUIRED`. Backend log trước sửa chỉ ghi API listener, không log body/URI/secret. Chạy `npm run setup:auth --workspace=server` đã tạo hai secret riêng trong file `.env` bị Git ignore; sau restart, DB readiness vẫn 200 và `/api/auth/csrf` trả 200. Response và logs không in key values.
- Xác minh luồng customer trên dev API/MongoDB thật bằng một email/password ngẫu nhiên tạm thời, không in ra và xóa account sau smoke: CSRF 200 → register 201/CUSTOMER → login 200/session mới → `/api/auth/me` 200/no-store → logout 204 → reuse cookie 401. Dev database hiện có đúng một `role=ADMIN` với `isInitialAdmin=true`; không đọc/in email hoặc mật khẩu và không sửa account này. Việc listener 3000/5173 thay đổi theo phiên; trạng thái cuối T042 được ghi riêng bên dưới.
- Tailwind và shadcn generated Button/Input/Select được dùng bởi form; Lucide icons được dùng cho logo/service/password controls; Be Vietnam Pro WOFF2 subset được bundle local với OFL license. `components.json` dùng Radix; CLI chỉ dùng transiently, không giữ vulnerable CLI dependency trong app.
- Login/register layout hiện giới hạn shell 1160px, form tối đa 440px, input/button 48px, mobile form-first; service errors hiển thị alert block; password có show/hide label/pressed state.
- Đã chạy MongoDB local thật: index readiness; session create/read và kiểm tra payload đã mã hóa/session ID hash/cookie flags; CSRF đúng/sai Origin; `requireAuth` đọc lại user, role, active/authVersion và biên expiry; email duplicate race.
- Đã chạy sau remediation: `npm test` (client 7/7, server unit 2/2, server integration 6/6 với MongoDB local); `npm run typecheck`, `npm run build` pass; `npm audit` báo 0 vulnerabilities.
- Chrome browser smoke `server/test/browser/auth-flow-smoke.mjs`: CUSTOMER registration/duplicate/login, wrong/correct password, loading/network, show/hide, service-alert UI, current-account/logout và expired guidance; CDP mobile viewport kiểm tra document width 360px. `admin-access-smoke.mjs` kiểm tra shadcn Select/filter, ADMIN status flows, role UI, keyboard tab/focus và no overflow.
- T017–T038 đã được kiểm chứng/ghi tài liệu. Admin browser test dùng ADMIN fixture trong `_test`, không phải CLI interactive; service-alert/expired UI response dùng DevTools mock, còn auth configuration 503/200 và API expiry được kiểm tra riêng với MongoDB thật/test clock. T035 chỉ được resolve bằng owner scope change; không có ảnh được thêm.
- Bootstrap CLI typecheck/build và non-TTY refusal đã kiểm tra; chưa chạy bằng terminal TTY tương tác, do đó chưa xác nhận thao tác nhập mật khẩu ẩn thủ công. Không tạo ADMIN mới; dev đã có một initial ADMIN, còn fixture ADMIN test trong `_test` đã được dọn.
- Sau browser smoke ban đầu, test API/Chrome đã được đóng và database `_test` được dọn. T042 sau đó khởi chạy và dọn các tiến trình test riêng; trạng thái listener cuối cùng được ghi ở mục T042.
- Hero tiếp tục dùng illustration SVG theo quyết định chủ dự án; ảnh chụp không thuộc phạm vi feature 002 và không được thêm. Be Vietnam Pro WOFF2 đã được bundle cùng OFL license. Role=status/live region và keyboard focus được kiểm tra trong DOM/browser; screen-reader vật lý chưa chạy.
- Môi trường dev đơn tiến trình, không có distributed rate-limit store; browser automation cần Chrome remote debugging cục bộ. Chưa kiểm thử HTTPS production, nhiều API replica hoặc deployment.

## Chưa thực hiện

- Không tạo thêm tài khoản quản trị trong dev hoặc cấu hình thanh toán; một initial ADMIN đã tồn tại trong dev. Feature 003 đã triển khai catalog; cart, checkout, kho/giữ tồn, đơn hàng và thanh toán vẫn chưa triển khai. Fixture catalog được tạo trong `_test` và database test đã được dọn.
- Auth có unit/integration/browser smoke; chưa có suite bao phủ nghiệp vụ đơn hàng/kho/thanh toán.
- Chưa kết nối MoMo hay tài khoản ngân hàng.
- Chưa triển khai production; mới chạy nền tảng cục bộ của feature 001.

## T042 — Browser verification sau UI refactor

- **UI refactor được xác minh:** palette/font/radius/shadow dùng `client/src/styles/tokens.css`; auth forms/feedback/heading dùng shared components và shadcn primitives; ADMIN list/status dùng Tailwind token utilities; mobile auth art kéo giãn để không để khoảng trắng thừa khi nội dung ngắn. Auth/API/authorization behavior không đổi.
- **Nguyên nhân timeout trước đó:** lúc kiểm tra không có listener ở các cổng 3000 (API), 5173 (Vite), 9222 (Chrome DevTools); kiểm tra fetch trực tiếp trả `ECONNREFUSED`. Có một Chrome người dùng đang chạy nhưng không mở CDP. Không dừng hoặc thay đổi Chrome đó; dùng Chrome headless với `user-data-dir` riêng cho lượt kiểm tra.
- **Tiến trình/test data lượt này:** khởi chạy Vite trên 5173, API trên 3000 và Chrome 155.0.8059.80 với remote debugging ở 9222. API dùng các database `webselling_auth_*_test`, fixture ADMIN/email/password ngẫu nhiên chỉ trong test database. Smoke CUSTOMER tạo các tài khoản kiểm thử trong cùng database. Đóng đúng API qua SIGTERM để cleanup hook drop database; đóng Vite PID thuộc workspace và Chrome bằng CDP. Kết thúc: cổng 3000/5173/9222 không còn listener; không sửa/xóa tài khoản trong dev database hoặc tiến trình Chrome người dùng.
- **Smoke scripts:** `server/test/browser/auth-flow-smoke.mjs` và `admin-access-smoke.mjs` đã bỏ selector theo class CSS cũ, chuyển sang label/accessible name, role, `aria-labelledby` và quan hệ error description. Giữ nguyên assertions luồng; bổ sung kiểm tra geometry và style tokens. Cả hai script chạy thành công trên Chrome thật với API/Vite thật; mock chỉ dùng riêng cho service-alert/expired-session UI như đã nêu trong quickstart.
- **Browser evidence:** login/registration/account/logout và ADMIN management đã được kiểm tra ở viewport desktop 1280×800 và mobile 360×800. Ảnh được lưu ngoài repo tại `C:\Users\Acer\AppData\Local\Temp\opencode\t042-*.png` và đã được xem: login, register, service alert, customer account, ADMIN management ở desktop/mobile. Không tràn ngang; `documentElement.scrollWidth` mobile là 360px; input/button cao 48px, input radius 8px, primary forest token và Be Vietnam Pro được kiểm tra. Các control nằm trong chiều rộng viewport/chiều cao nội dung cuộn được; layout mobile giữ form trước art. ADMIN list/filter/status card hiển thị vừa ở 360px.
- **Luồng và accessibility kiểm tra:** registration validation/success/duplicate, login sai/đúng, loading/network error, password show/hide, customer current-account/logout/expired guidance; ADMIN tạo STAFF, ẩn password ban đầu, filter role/status, xác nhận disable/enable, CUSTOMER/STAFF không có control ADMIN. Keyboard Tab order/focus-visible ở form STAFF và confirmation status được assert trong smoke.
- **Screen reader:** chưa chạy screen reader thực tế. Spec/SC/contracts yêu cầu accessible labels, live regions, keyboard/focus và contrast nhưng không quy định một lượt kiểm thử bằng thiết bị/screen reader vật lý là gate hoàn thành; T037 đã ghi check này là unverified thay vì passed. Đây là giới hạn kiểm chứng được công khai, không phải gap triển khai hiện tại. Keyboard/focus, role, label, live-region DOM/markup không được xem là thay thế cho screen-reader test.
- **Kiểm tra sau refactor/T042:** `npm test` client 7/7, server unit 2/2, server integration 6/6 (MongoDB local); `npm run typecheck` pass; `npm run build` pass; `npm audit` 0 vulnerabilities; hai browser scripts pass `node --check`; `git diff --check` pass (chỉ cảnh báo line-ending LF/CRLF từ Git trên các file thay đổi).
- **Convergence review:** đã kiểm tra 17 FR, 7 SC, 19 acceptance scenarios, 11 edge cases, 9 nhóm quyết định plan, 5 nguyên tắc constitution và toàn bộ T001–T043. T035 được giải quyết theo owner decision giữ SVG, không có ảnh; D-01 đến D-04 giữ nguyên. T043 là gap cuối và đã hoàn tất như kết quả dưới đây; không còn gap triển khai trong phạm vi.
- **T043 — tương phản token:** grep toàn bộ `client/src` cho thấy `--muted-text` có một consumer trực tiếp: `.auth-footnote` ở `client/src/styles.css`; nền thực tế là Surface trắng. Trước sửa `#74827b` đạt 4.02:1. Token dùng chung đổi thành `#65746c` (xanh xám dịu, cùng hướng xanh rừng); Chrome computed style cho foreground `rgb(101, 116, 108)` / background `rgb(255, 255, 255)`, tương phản WCAG **4.92:1** ở desktop login và mobile registration. Assertion mới trong `server/test/browser/auth-flow-smoke.mjs` tính tỷ lệ từ computed foreground và nền ancestor sau compositing alpha, chỉ so với ngưỡng 4.5:1, không so với mã màu cụ thể. Hai viewport và ảnh hưởng giao diện đã kiểm tra; T043 được đánh dấu hoàn tất.
- **Kiểm tra T043:** browser smoke pass trên API `3001`, Vite `5174`, Chrome CDP `9222` với database `_test` riêng; các listener có sẵn ở 3000/5173 được giữ nguyên. `npm test` client 7/7, server unit 2/2, integration 6/6; typecheck/build pass; `npm audit` 0; `node --check server/test/browser/auth-flow-smoke.mjs` pass. API/Vite/Chrome test riêng đã được đóng và test DB được dọn. D-01 đến D-04 không thay đổi.
- **Converged — feature `002-auth-access`:** tất cả task T001–T043 hoàn tất và đánh dấu `[X]`; không còn pending task hoặc gap trong phạm vi đã chốt. Screen-reader thực tế chưa chạy và vẫn là giới hạn kiểm chứng, không phải gate hoàn thành theo spec/SC/contracts; mục này đã được báo rõ, không thay thế bằng kiểm tra keyboard/markup.
- **Final converge recheck sau T043:** đã tái sử dụng bằng chứng kiểm chứng còn phù hợp và xác nhận không còn gap trong phạm vi. `tasks.md` được giữ nguyên trong lượt rà soát này; D-01 đến D-04 giữ nguyên.

## Đặc tả — feature `003-catalog-product-variants`

- Đã kiểm tra feature `001-bootstrap-platform` và `002-auth-access`; chọn số tuần tự tiếp theo `003`. Tạo `specs/003-catalog-product-variants/spec.md`, checklist tại `specs/003-catalog-product-variants/checklists/requirements.md`, và cập nhật `.specify/feature.json` tới feature mới.
- Đặc tả liên kết R-02 trực tiếp và R-01 về quyền catalog; không đưa nghiệp vụ cart, checkout, payment hay kho/giữ tồn vào scope. Không có code được viết và không chạy test trong lượt tạo đặc tả.
- Chủ dự án đã xác nhận Q1–Q3: chỉ ADMIN ghi catalog; discontinued ẩn khỏi list nhưng direct detail báo unavailable và variant inactive hiện disabled; category tree tối đa hai cấp theo quy tắc bên dưới; productCode và product slug unique giữa sản phẩm, SKU unique giữa biến thể; search name/code/SKU, filter category/status, sort name/price, 12/trang; ảnh là URL asset được duyệt do ADMIN sắp xếp/gỡ tham chiếu, không upload/lưu file trong feature.
- Bổ sung quy tắc đã chốt: status filter chỉ dành cho quản trị và API công khai chỉ trả dữ liệu cho phép theo status policy; giá/sắp xếp dùng mức thấp nhất trong các biến thể được phép hiển thị và ghi “Từ …” khi giá khác nhau; productCode và slug unique giữa sản phẩm, SKU unique giữa biến thể; ảnh có alt/fallback và gỡ tham chiếu không xóa file nguồn.
- Cập nhật owner mới nhất cho category tree: tối đa hai cấp; product chỉ gắn leaf; không self-parent/cycle/cấp ba hoặc thêm child khi category đang có product; không xóa cứng. Category ancestor bị tắt làm ẩn cả nhánh và direct product URLs mà không sửa status riêng; khi bật lại chỉ mục đủ điều kiện mới hiển thị. ADMIN quản lý cây, quyền STAFF giữ nguyên.
- Đồng bộ `docs/DATABASE.md` để tách các business rules đã chốt khỏi phương án lưu trữ/index kỹ thuật; cập nhật leaf category, ancestor visibility, product slug, image alt/fallback và reference/file-source behavior. Không có `plan.md` cho feature 003 để cập nhật; chưa viết code, không chạy test.
- Proposal không được chọn không được coi là requirement; R-02 vẫn là nguồn nghiệp vụ trực tiếp và DATABASE là đề xuất cho các chi tiết không được owner chốt.
- Requirements checklist 21/21 đạt sau khi cập nhật theo các quyết định mới; spec sẵn sàng cho `/speckit.plan`. `.opencode/skills/frontend-design/SKILL.md` đã được nạp và UI_GUIDELINES đã được đọc; chưa có UI implementation, code hoặc test nào được thực hiện trong lượt này.
- T035 của feature 002 và D-01–D-04 không thay đổi.

### Kế hoạch — feature `003-catalog-product-variants`

- Chạy `.specify/scripts/powershell/setup-plan.ps1 -Json`: feature `specs/003-catalog-product-variants`, branch `003-catalog-product-variants`; `.specify/extensions.yml` không tồn tại nên không có `hooks.after_plan` để chạy.
- Hoàn tất plan và Phase 0/1 artifacts: `plan.md`, `research.md`, `data-model.md`, `contracts/catalog-api.md`, `contracts/catalog-ui.md`, `quickstart.md`. Tài liệu phân biệt yêu cầu đã chốt với đề xuất kỹ thuật, giữ R-02 trực tiếp/R-01 về vai trò; giữ D-01–D-04.
- Rà chéo tìm kiếm theo đúng name/productCode/SKU (không thêm slug vào tìm kiếm), category tree hai cấp, product leaf, visibility kế thừa không ghi đè trạng thái, giá khởi điểm, ảnh URL/alt/fallback, quyền ADMIN-only, DTO không có stock và phạm vi không gồm cart/checkout/payment/inventory.
- Probe chỉ đọc xác nhận MongoDB 8.3.11 tại `127.0.0.1:27017` hiện là standalone; service `MongoDB` dùng `D:\MongoDB\bin\mongod.cfg` và `D:\MongoDB\data`; `mongosh` chưa có trong PATH. Tài liệu hướng dẫn replica set test riêng ở port/data directory độc lập; không sửa service, database, `.env` hay code.
- `quickstart.md` chỉ là hướng dẫn xác minh sau implementation; không chạy lệnh replica set, app/catalog tests, browser checks, typecheck/build/audit cho feature 003 trong lượt lập kế hoạch. Chưa có `tasks.md`; bước kế tiếp là `/speckit.tasks` rồi review task trước implementation.
- `git diff --check` chạy thành công; chỉ có cảnh báo Git về chuyển LF/CRLF trên tài liệu. Chưa có kiểm tra trình duyệt/accessibility cho catalog vì UI chưa được triển khai.

## Implementation — feature `003-catalog-product-variants`

- Nhánh làm việc `003-catalog-product-variants`; hoàn tất tasks T001–T040 và cập nhật spec thành `Implemented`. `/speckit.converge` đối chiếu spec/plan/tasks với implementation; không còn finding hoặc task bổ sung. `.specify/extensions.yml` không tồn tại nên không có hook sau tasks/analyze/implement/converge.
- Cài `react-router` 8.4.0; thêm route khách `/products`, `/products/:slug` và Admin `/admin/catalog/...`, giữ nguyên AuthProvider/auth flows. Client dùng API DTO validation và các design tokens/shared primitives hiện có.
- Thêm Category/Product/Variant models, unique indexes `productCode`/slug/SKU, VND BigInt serialize dạng chuỗi, public/admin API, Admin-only session/CSRF authorization, category tree transactions/guard counters, effective visibility, search/filter/sort/page và UI quản trị ảnh tham chiếu/biến thể. Không thêm tồn kho, cart, checkout, payment hoặc upload ảnh.
- Public API từ chối `status`, `businessStatus` và `variantActive` filters; product detail ẩn khi bất kỳ category ancestor nào bị disable. Admin DTO có derived `canReceiveChild` để UI chặn tạo sibling khi root còn sản phẩm mà không trả guard counters.
- Kiểm tra transactions trên replica set `rs0` dùng `mongod` tạm tại `127.0.0.1:27018` với data directory riêng trong thư mục temp được phê duyệt. `hello` xác nhận PRIMARY. Chạy `npm test`: client 7/7, server unit 11/11, server integration 10/10; `npm run typecheck`, `npm run build` pass; `npm audit` báo 0 vulnerabilities.
- Chrome CDP smoke trên API `3001`, Vite `5174`, Chrome `9222`: customer catalog/direct detail, discontinued/inactive variant, giá và image fallback; Admin category/product/image-reference/variant create-update, giá 0, keyboard focus; cả 1280×800 và 360×800 không tràn ngang. Regression `auth-flow-smoke.mjs` và `admin-access-smoke.mjs` cũng pass. Auth expiry UI response trong smoke được DevTools mô phỏng; API/session expiry được kiểm tra riêng bằng integration tests. Screen reader thực tế chưa chạy.
- Replica set tạm, API/Vite/Chrome fixture và profile được dừng; test database và temp data được dọn. MongoDB service hiện có tại `127.0.0.1:27017` vẫn là standalone, không sửa service, `dbPath`, `.env` hay dữ liệu dev. D-01–D-04 giữ nguyên.
- Giới hạn còn lại: feature không có danh sách/registry domain asset được chủ dự án phê duyệt; Admin chịu trách nhiệm nhập URL asset đã được duyệt, backend chỉ kiểm tra URL HTTP(S). Không có ảnh sản phẩm thật được cung cấp nên browser fixture dùng URL `.invalid` chỉ để kiểm tra fallback. Chưa triển khai hoặc kiểm thử production/multi-node.

## MongoDB replica set dev — HOÀN TẤT

- Sau khi kiểm tra độc lập thấy service đã restart nhưng chưa có active `replication` block, chủ dự án chạy lại cấu hình bằng PowerShell Administrator. Probe tiếp theo ghi nhận `hello.isreplicaset=true`, `replSetGetStatus` trả `NotYetInitialized` (code 94); chỉ khi đó mới chạy `replSetInitiate` đúng một lần với `_id=rs0`, member `127.0.0.1:27017`.
- Xác minh live sau initiate: MongoDB `8.3.11`, `hello.setName=rs0`, `isWritablePrimary=true`, `replSetGetStatus` là `PRIMARY`, một member. Không chạy lại initiate hoặc reconfigure sau khi set đã tồn tại.
- `mongod.cfg` chỉ thêm `replication.replSetName: rs0`; giữ nguyên `storage.dbPath=D:\MongoDB\data`, `net.port=27017`, `net.bindIp=127.0.0.1`, service `MongoDB` và start type `Automatic`.
- Backup nhất quán trước cấu hình: `C:\Users\Acer\AppData\Local\WebsellingBackups\MongoDB\before-replset-20261019-121957` (103 data files, ~302.4 MB, `mongod.cfg`, bản sao nhạy cảm `server.env`, manifest). Sử dụng MongoDB `fsync` lock (`lockCount=1`) trong lúc copy, xác minh file count/byte total, rồi unlock (`lockCount=0`). Bản sao đầu ở `Documents\WebsellingBackups\MongoDB\before-replset-*` không hoàn chỉnh do file lock; không dùng để restore.
- Chỉ cập nhật `MONGODB_URI` trong `server/.env` để thêm `replicaSet=rs0`; database vẫn `furniture_dev`, session secrets không thay đổi/không in ra. `MONGODB_TEST_URI` không được dùng.
- Restart đúng backend của dự án (`npm run dev:server`); `/api/health/database` trả `connected`. Vite hiện có trên 5173 được giữ nguyên.
- Kiểm chứng transaction trên replica set dev thật bằng các tên `DEV TXN CHECK`/`DEV-TXN` ngẫu nhiên: tạo root/child và product qua catalog services, xác minh counters và product commit; cleanup trong transaction chỉ xóa product/category có ID và mã sinh riêng ở lượt này. Số `furniture_dev.users` là 4 trước/sau; tổng document count category/product trở về baseline. Backend bootstrap các collection/index catalog cần thiết và giữ lại chúng; không giữ fixture documents. Không dùng `_test` database hay mongod test tạm.
- MongoDB service và backend vẫn chạy sau kiểm tra. D-01–D-04 giữ nguyên. `README.md` mô tả xác minh PRIMARY và khởi động lại môi trường dev sau reboot.

## Lối vào catalog từ màn hình account — feature `003`

- Xác nhận frontend tại `localhost:5173` là Vite từ `D:\webselling\node_modules\vite`, trên nhánh `003-catalog-product-variants`; HTTP trả `/src/App.tsx` có route catalog và SPA fallback. Không restart frontend vì process đang phục vụ đúng repo/code.
- Nguyên nhân: route catalog đã tồn tại nhưng `AuthExperience` tại `/` chỉ render account/admin-account components, không có link sang catalog. Thêm nav nhỏ dùng React Router và token styles vào `client/src/App.tsx`: mọi user thấy “Sản phẩm công khai”; chỉ role ADMIN thấy “Quản lý danh mục” và “Quản lý sản phẩm / SKU”. Không đổi backend authorization.
- Browser smoke `server/test/browser/catalog-entry-live-smoke.mjs` chạy trên **frontend thật** `localhost:5173`: từ account screen bấm tới category, product list, product editor/variant SKU và public `/products`; keyboard focus và viewport desktop/mobile được kiểm tra. Để không tạo user/session trong `furniture_dev`, Chrome DevTools mock chỉ `GET /api/auth/me` và các Admin GET DTO; không mock frontend routes, không ghi DB. Các thao tác ghi/quyền backend đã được integration tests feature 003 kiểm tra riêng.
- Kiểm tra sau thay đổi: `npm run typecheck`, `npm run build`, `node --check server/test/browser/catalog-entry-live-smoke.mjs`, browser smoke và `git diff --check` đạt. Chrome test profile tạm đã được dọn.
- Xác minh lại sau khi HMR cập nhật tại `localhost:5173`: browser smoke bấm account → danh mục → sản phẩm → sửa sản phẩm/xem SKU → sản phẩm công khai; desktop/mobile không tràn ngang và focus bàn phím hiện rõ. CDP mock identity ADMIN và Admin GET DTO để tránh ghi vào dev DB; không giả lập frontend routes. Không restart Vite vì process đã phục vụ code mới từ repo.

## Đề xuất ngoài phạm vi feature nền tảng

- Có thể bổ sung kiểm tra Ctrl+C thủ công trong PowerShell và unit/integration suite bao phủ rộng hơn; đây không phải điều kiện để feature 001 hội tụ.
- Kiểm thử transaction nhiều document cần topology replica set hoặc sharded cluster và thuộc feature nghiệp vụ kho/checkout tương lai; ping MongoDB thành công không chứng minh transaction hoạt động.

## Lựa chọn công nghệ đã chốt cho Q-02

| Phần | Lựa chọn |
|---|---|
| Frontend | React + Vite + TypeScript, thư mục `client/`. |
| Backend | Node.js + Express + TypeScript, thư mục `server/`. |
| Database | MongoDB qua Mongoose. |
| Quản lý package | npm workspaces. |
| Runtime đã kiểm tra | Node `v24.14.1`, npm `11.11.0`; khuyến nghị Node 24 LTS patch mới nhất (`v24.21.0` theo tài liệu ngày 2026-10-13). Chưa nâng phiên bản trên môi trường hiện tại. |
| Version library đề xuất | Ghi trong `specs/001-bootstrap-platform/research.md` và `plan.md`; exact resolved versions/lockfile sẽ được tạo khi implementation. |

## Quyết định còn mở

| Mã | Nội dung cần xác định | Khi nào cần chốt | Cách tiếp tục trước lúc chốt |
|---|---|---|---|
| Q-01 | Mức phí và khu vực được giao. | Trước checkout sử dụng dữ liệu thực. | Thiết kế bảng phí; dùng dữ liệu giả có nhãn khi test. |
| Q-03 | Môi trường MoMo thử nghiệm hay thực tế và thông tin tích hợp hợp lệ. | Trước tích hợp cổng thanh toán. | Dùng lớp thanh toán mock rõ ràng cho phát triển; không báo đã tích hợp thật. |
| Q-04 | Thông tin tài khoản ngân hàng nhận tiền và quyền xác nhận/hoàn thủ công. | Trước hoàn thiện luồng chuyển khoản. | Dùng cấu hình mẫu không chứa thông tin thật; phân biệt STAFF có và không có quyền. |
| Q-05 | Đăng nhập bắt buộc khi checkout, giỏ của khách chưa đăng nhập. | Trước xác thực và giỏ hàng. | Đề xuất bắt buộc đăng nhập để checkout, phù hợp kiểm tra quyền sở hữu; đây chưa là quyết định đã chốt. |
| Q-06 | Thiếu tiền, thừa tiền, sai nội dung; thanh toán lại sau lần thất bại. | Trước hoàn thiện thanh toán. | Không tự ghi đủ tiền; ghi nhận cần đối soát. Không tự gia hạn 5 phút. |
| Q-07 | Ai xác nhận đơn đã giao xong; xử lý giao thất bại hoặc hủy ngoại lệ. | Trước quy trình giao đơn. | Triển khai luồng thường; chưa tự thêm đổi trả hoặc hoàn tự động. |
| Q-08 | Chỉ số thống kê cụ thể. | Trước dashboard. | Đề xuất thống kê đơn và tồn; định nghĩa rõ thu tiền, tiền cần hoàn và doanh thu. |
| Q-09 | Khuyến mãi, thuế tách riêng hoặc các khoản phí ngoài phí giao hàng. | Chỉ khi chủ dự án muốn bổ sung. | Không coi là yêu cầu đã xác nhận. |

Các chi tiết trên không cần hỏi hết một lần. Chỉ làm rõ phần liên quan đến tính năng sắp triển khai; không hỏi lại các quyết định D-01 đến D-04.

## Thứ tự triển khai đề xuất

1. Hoàn tất rà soát và đưa feature catalog hiện tại qua quy trình review/merge của dự án trước khi bắt đầu feature phụ thuộc.
2. Chọn feature kế tiếp theo phạm vi đã xác nhận, thứ tự phụ thuộc và trạng thái trong tài liệu dự án.
3. Giữ D-01–D-04; không triển khai nghiệp vụ hoặc số liệu dashboard chưa được xác nhận.

Ghi chú vận hành: chủ dự án yêu cầu chuyển mật khẩu STAFF ban đầu ngoài ứng dụng; kênh cụ thể chưa được chọn và phải được bảo vệ khi vận hành.

Mỗi giai đoạn nên có một spec tính năng và một nhóm tiêu chí nghiệm thu. Không yêu cầu AI sinh toàn bộ website trong một lần.

## Mẫu cập nhật sau mỗi phiên

- Mục tiêu vừa xử lý:
- File hoặc module thay đổi:
- Việc thực sự hoàn thành:
- Quyết định mới và người chốt:
- Kiểm tra đã chạy và kết quả:
- Phần chưa kiểm tra:
- Vướng mắc:
- Bước tiếp theo:

Giữ thông tin ngắn, đúng trạng thái thực tế và đủ để một phiên OpenCode mới tiếp tục công việc.
